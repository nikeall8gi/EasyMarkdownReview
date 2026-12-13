//! フォルダの中の全文検索（PC の中のファイルを読むだけ。書き換えない・どこへも送らない）。
//!
//! - フォルダ比較と同じ走査（SKIP_DIRS を飛ばす・拡張子で絞る）で、ファイルを数本のスレッドで同時に読む（結果の順は同じ）
//! - 文字コードは開くときと同じ自動判定（UTF-8 / Shift_JIS / UTF-16 など）
//! - 一致は行ごとに探し、位置は画面（JavaScript）と同じ UTF-16 の桁で返す
//! - 件数が多すぎるときは、上限で止めて truncated で知らせる（低スペックの PC で重くしない）

use crate::docio::{decode, looks_binary};
use crate::folder::{walk, FolderCompareOptions, Watch};
use regex::{Regex, RegexBuilder};
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::fs;
use std::path::Path;

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct SearchOptions {
    pub query: String,
    pub case_sensitive: bool,
    pub whole_word: bool,
    pub regexp: bool,
    pub markdown_only: bool,
    /// 探すファイルの拡張子（空なら markdown_only に従う）
    pub extensions: Vec<String>,
    pub recursive: bool,
}

impl Default for SearchOptions {
    fn default() -> Self {
        Self { query: String::new(), case_sensitive: false, whole_word: false, regexp: false, markdown_only: true, extensions: Vec::new(), recursive: true }
    }
}

/// 一致した 1 か所（行の前後は短く切って返す）
#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SearchHit {
    /// 行番号（1 から）
    pub line: u32,
    /// 行の中の位置と長さ（UTF-16 の桁）
    pub col: u32,
    pub len: u32,
    pub pre: String,
    pub hit: String,
    pub post: String,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct SearchFile {
    pub rel_path: String,
    pub path: String,
    /// このファイルで一致した数（hits に入れなかった分も数える）
    pub count: u32,
    pub hits: Vec<SearchHit>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct SearchResult {
    pub root: String,
    pub files: Vec<SearchFile>,
    /// 読んだファイルの数
    pub scanned: u64,
    /// 一致した数の合計
    pub total: u64,
    /// 上限に達して、途中で探すのをやめた
    pub truncated: bool,
    /// 大きすぎる・バイナリ・読めないために飛ばしたファイルの数
    pub skipped: u64,
}

/// 1 ファイルで hits に入れる数
pub const MAX_HITS_PER_FILE: usize = 200;
/// 全体で hits に入れる数（超えたら探すのをやめる）
pub const MAX_HITS: usize = 5000;
/// 行の前後に付ける文字数
const PRE_CHARS: usize = 40;
const POST_CHARS: usize = 120;

/// 探す語から正規表現を作る（正規表現でなければ文字どおりに探す）
pub fn build_regex(o: &SearchOptions) -> Result<Regex, String> {
    let q = o.query.trim_end_matches(['\r', '\n']);
    if q.is_empty() {
        return Err("探す文字を入れてください".into());
    }
    let body = if o.regexp { q.to_string() } else { regex::escape(q) };
    let pat = if o.whole_word { format!(r"\b(?:{})\b", body) } else { body };
    RegexBuilder::new(&pat)
        .case_insensitive(!o.case_sensitive)
        .size_limit(2 * 1024 * 1024)
        .build()
        .map_err(|e| format!("正規表現が正しくありません：{}", first_line(&e.to_string())))
}

fn first_line(s: &str) -> &str {
    s.lines().rev().find(|l| l.trim_start().starts_with("error:")).map(|l| l.trim()).unwrap_or_else(|| s.lines().next().unwrap_or(""))
}

fn utf16_len(s: &str) -> u32 {
    s.encode_utf16().count() as u32
}

/// 末尾から n 文字
fn tail_chars(s: &str, n: usize) -> String {
    let count = s.chars().count();
    if count <= n {
        return s.to_string();
    }
    let mut out: String = s.chars().skip(count - n).collect();
    out.insert(0, '…');
    out
}

fn head_chars(s: &str, n: usize) -> String {
    let mut it = s.chars();
    let mut out: String = it.by_ref().take(n).collect();
    if it.next().is_some() {
        out.push('…');
    }
    out
}

/// 文字列の中を探す。limit を超えた分は数えるだけ
pub fn search_text(text: &str, re: &Regex, limit: usize, hits: &mut Vec<SearchHit>) -> u32 {
    let mut count = 0u32;
    for (i, raw) in text.split('\n').enumerate() {
        let line = raw.strip_suffix('\r').unwrap_or(raw);
        for m in re.find_iter(line) {
            if m.start() == m.end() {
                continue;
            }
            count += 1;
            if hits.len() < limit {
                let hit = &line[m.start()..m.end()];
                hits.push(SearchHit {
                    line: i as u32 + 1,
                    col: utf16_len(&line[..m.start()]),
                    len: utf16_len(hit),
                    pre: tail_chars(line[..m.start()].trim_start(), PRE_CHARS),
                    hit: head_chars(hit, POST_CHARS),
                    post: head_chars(&line[m.end()..], POST_CHARS),
                });
            }
        }
    }
    count
}

/// フォルダの中を探す。watch が false を返したら中止する
pub fn search_folder(root: &Path, o: &SearchOptions, watch: Watch) -> Result<SearchResult, String> {
    if !root.is_dir() {
        return Err(format!("フォルダが見つかりません: {}", root.display()));
    }
    let re = build_regex(o)?;
    let fopts = FolderCompareOptions { markdown_only: o.markdown_only, extensions: o.extensions.clone(), recursive: o.recursive, ..Default::default() };
    let mut map = BTreeMap::new();
    if !walk(root, Path::new(""), &fopts, &mut map, watch) {
        return Err(crate::gitlab::api::CANCELLED.to_string());
    }
    let files: Vec<&String> = map.iter().filter(|(_, i)| !i.is_dir).map(|(k, _)| k).collect();
    let total_files = files.len() as u64;
    let max_bytes = crate::limits::max_text_bytes();
    let mut res = SearchResult { root: root.to_string_lossy().to_string(), ..Default::default() };
    // 1 ファイルを読んで探す（None は読めない・バイナリ）。一致の数は 1 ファイルの上限まで
    let one = |rel: &&String| -> Option<(u32, Vec<SearchHit>)> {
        let path = root.join(rel);
        let bytes = match fs::metadata(&path) {
            Ok(m) if m.len() <= max_bytes => fs::read(&path).ok(),
            _ => None,
        }?;
        if looks_binary(&bytes) {
            return None;
        }
        let mut hits = Vec::new();
        let count = search_text(&decode(&bytes).text, &re, MAX_HITS_PER_FILE, &mut hits);
        Some((count, hits))
    };
    // 一致が全体の上限に届いたら、先のファイルは読まない（読んだ分は先頭からとぎれずに並ぶので、結果は 1 つずつ読んだときと同じ）
    let found = std::sync::atomic::AtomicUsize::new(0);
    let mut cancelled = false;
    let done = crate::par::map(
        &files,
        |rel| {
            let r = one(rel);
            if let Some((_, h)) = &r {
                found.fetch_add(h.len(), std::sync::atomic::Ordering::Relaxed);
            }
            r
        },
        |n| {
            cancelled = !watch("ファイルを検索中", n, Some(total_files));
            !cancelled && found.load(std::sync::atomic::Ordering::Relaxed) < MAX_HITS
        },
    );
    if cancelled {
        return Err(crate::gitlab::api::CANCELLED.to_string());
    }
    let mut kept = 0usize;
    for (rel, r) in files.iter().zip(done) {
        // 上限で止めた先（読んでいないファイル）
        let Some(r) = r else { break };
        let Some((count, mut hits)) = r else {
            res.skipped += 1;
            continue;
        };
        res.scanned += 1;
        if count == 0 {
            continue;
        }
        // 1 つずつ読んだときと同じく、一致は全体の残りの分だけ残す（数はそのファイルのすべて）
        hits.truncate(MAX_HITS_PER_FILE.min(MAX_HITS - kept));
        kept += hits.len();
        res.total += count as u64;
        res.files.push(SearchFile { rel_path: (*rel).clone(), path: root.join(rel).to_string_lossy().to_string(), count, hits });
        if kept >= MAX_HITS {
            res.truncated = true;
            break;
        }
    }
    Ok(res)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn opts(q: &str) -> SearchOptions {
        SearchOptions { query: q.into(), ..Default::default() }
    }

    fn setup(name: &str) -> std::path::PathBuf {
        let dir = std::env::temp_dir().join(format!("emr-search-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::create_dir_all(dir.join(".git")).unwrap();
        fs::write(dir.join("a.md"), "# 手順\r\nサーバーに接続します。\r\nサーバー名は srv01\r\n").unwrap();
        // Shift_JIS の「サーバー」
        let (sjis, _, _) = encoding_rs::SHIFT_JIS.encode("古い資料\nサーバーの場所\n");
        fs::write(dir.join("sub").join("b.md"), &sjis).unwrap();
        fs::write(dir.join("sub").join("c.txt"), "サーバー").unwrap();
        fs::write(dir.join(".git").join("x.md"), "サーバー").unwrap();
        fs::write(dir.join("bin.md"), b"\x00\x01").unwrap();
        dir
    }

    #[test]
    fn stops_at_the_limit_in_file_order() {
        // 同時に読んでも、上限で止めた結果は 1 つずつ読んだときと同じ（名前の順に 200 件ずつ 25 ファイル）
        let dir = std::env::temp_dir().join(format!("emr-search-limit-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(&dir).unwrap();
        for i in 0..40 {
            fs::write(dir.join(format!("f{i:02}.md")), "hit\n".repeat(250)).unwrap();
        }
        let r = search_folder(&dir, &opts("hit"), &mut |_, _, _| true).unwrap();
        assert!(r.truncated);
        assert_eq!(r.files.len(), MAX_HITS / MAX_HITS_PER_FILE);
        assert!(r.files.iter().enumerate().all(|(i, f)| f.rel_path == format!("f{i:02}.md") && f.count == 250 && f.hits.len() == MAX_HITS_PER_FILE));
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn finds_in_markdown_files() {
        let dir = setup("md");
        let r = search_folder(&dir, &opts("サーバー"), &mut |_, _, _| true).unwrap();
        let names: Vec<&str> = r.files.iter().map(|f| f.rel_path.as_str()).collect();
        assert_eq!(names, vec!["a.md", "sub/b.md"]);
        assert_eq!(r.total, 3);
        assert_eq!(r.skipped, 1);
        let h = &r.files[0].hits[0];
        assert_eq!((h.line, h.col, h.len), (2, 0, 4));
        assert_eq!(h.post, "に接続します。");
        assert_eq!(r.files[1].hits[0].line, 2);
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn all_files_and_options() {
        let dir = setup("all");
        let o = SearchOptions { markdown_only: false, ..opts("SRV\\d+") };
        assert_eq!(search_folder(&dir, &o, &mut |_, _, _| true).unwrap().total, 0, "正規表現でなければ文字どおり");
        let o = SearchOptions { regexp: true, ..o };
        let r = search_folder(&dir, &o, &mut |_, _, _| true).unwrap();
        assert_eq!(r.total, 1);
        assert_eq!(r.files[0].hits[0].hit, "srv01");
        let o = SearchOptions { case_sensitive: true, ..o };
        assert_eq!(search_folder(&dir, &o, &mut |_, _, _| true).unwrap().total, 0);
        let o = SearchOptions { markdown_only: false, ..opts("サーバー") };
        assert_eq!(search_folder(&dir, &o, &mut |_, _, _| true).unwrap().files.len(), 3, "txt も探す");
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn bad_regex_and_cancel() {
        let dir = setup("err");
        let o = SearchOptions { regexp: true, ..opts("(abc") };
        assert!(search_folder(&dir, &o, &mut |_, _, _| true).unwrap_err().contains("正規表現"));
        assert!(search_folder(&dir, &opts(""), &mut |_, _, _| true).is_err());
        assert!(search_folder(&dir, &opts("a"), &mut |_, _, _| false).is_err());
        let _ = fs::remove_dir_all(&dir);
    }

    #[test]
    fn columns_are_utf16_and_long_lines_are_cut() {
        let re = build_regex(&opts("x")).unwrap();
        let mut hits = Vec::new();
        let line = format!("😀あ{}x{}", "い".repeat(60), "う".repeat(200));
        assert_eq!(search_text(&line, &re, 10, &mut hits), 1);
        assert_eq!(hits[0].col, 2 + 1 + 60);
        assert!(hits[0].pre.starts_with('…') && hits[0].pre.chars().count() == PRE_CHARS + 1);
        assert!(hits[0].post.ends_with('…'));
        // 上限を超えた分は数えるだけ
        let mut few = Vec::new();
        assert_eq!(search_text("x x x\nx", &re, 2, &mut few), 4);
        assert_eq!(few.len(), 2);
        // 単語単位
        let w = build_regex(&SearchOptions { whole_word: true, ..opts("cat") }).unwrap();
        let mut h = Vec::new();
        assert_eq!(search_text("cat category cat.", &w, 10, &mut h), 2);
    }
}
