//! フォルダ比較（WinMerge のフォルダ比較に相当）。
//!
//! - 両側を再帰的に走査し、相対パスで突き合わせる
//! - 片側にしか無いフォルダはその1行だけ表示し、中身は走査しない（WinMerge と同じ）
//! - 内容比較はサイズ→バイト単位の順で行い、オプション指定時のみテキストを正規化して比較する
//! - シングルスレッドで逐次処理（事務用ノートPCで他のアプリを重くしない）

use crate::docio::{decode, is_markdown, SKIP_DIRS};
use serde::{Deserialize, Serialize};
use std::collections::{BTreeMap, HashSet};
use std::fs;
use std::io::Read;
use std::path::Path;
use std::time::UNIX_EPOCH;

#[derive(Deserialize, Clone, Debug)]
#[serde(rename_all = "camelCase", default)]
pub struct FolderCompareOptions {
    pub markdown_only: bool,
    pub ignore_eol: bool,
    pub ignore_whitespace: bool,
    pub ignore_case: bool,
    pub recursive: bool,
    /// 比較するファイルの拡張子（大文字小文字は区別しない。空なら markdown_only に従う）。
    /// 「tar.gz」のような複数の拡張子も指定できる
    pub extensions: Vec<String>,
}

impl Default for FolderCompareOptions {
    fn default() -> Self {
        Self { markdown_only: true, ignore_eol: true, ignore_whitespace: false, ignore_case: false, recursive: true, extensions: Vec::new() }
    }
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub enum EntryStatus {
    Identical,
    Different,
    LeftOnly,
    RightOnly,
    Error,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct EntryMeta {
    pub size: u64,
    pub modified: u64,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FolderEntry {
    pub rel_path: String,
    pub name: String,
    pub folder: String,
    pub ext: String,
    pub is_dir: bool,
    pub status: EntryStatus,
    pub left: Option<EntryMeta>,
    pub right: Option<EntryMeta>,
    pub message: Option<String>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct Summary {
    pub identical: usize,
    pub different: usize,
    pub left_only: usize,
    pub right_only: usize,
    pub errors: usize,
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct FolderCompareResult {
    pub left_root: String,
    pub right_root: String,
    pub entries: Vec<FolderEntry>,
    pub summary: Summary,
    /// 片側にしか無いフォルダの中のファイルまで、すべて entries に入っているか
    pub complete: bool,
    /// 中に表示する項目の無いフォルダ（［空フォルダの表示］を選んだときだけ使う。summary には数えない）
    pub empty: Vec<FolderEntry>,
}

/// 片側の項目（フォルダかどうかと、サイズ・更新日時）
#[derive(Clone, Debug)]
pub(crate) struct Item {
    pub is_dir: bool,
    pub meta: EntryMeta,
}

fn meta_of(m: &fs::Metadata) -> EntryMeta {
    EntryMeta {
        size: if m.is_dir() { 0 } else { m.len() },
        modified: m
            .modified()
            .ok()
            .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
            .map(|d| d.as_millis() as u64)
            .unwrap_or(0),
    }
}

/// 拡張子の条件に合うファイルか（extensions の指定があればそちらを優先）
pub(crate) fn file_wanted(name: &str, rel: &Path, opts: &FolderCompareOptions) -> bool {
    if !opts.extensions.is_empty() {
        let lower = name.to_lowercase();
        return opts.extensions.iter().any(|x| {
            let x = x.trim().trim_start_matches('*').trim_start_matches('.').to_lowercase();
            !x.is_empty() && lower.len() > x.len() + 1 && lower.ends_with(&format!(".{}", x))
        });
    }
    !opts.markdown_only || is_markdown(rel)
}

/// 進み具合の受け取り口：（何をしているか、済んだ数、全体の数）。false を返すと中止する
pub type Watch<'a> = &'a mut dyn FnMut(&str, u64, Option<u64>) -> bool;

const LISTING: &str = "ファイルの一覧を取得中";

/// 中止されたら false
pub(crate) fn walk(root: &Path, rel: &Path, opts: &FolderCompareOptions, out: &mut BTreeMap<String, Item>, watch: Watch) -> bool {
    if !watch(LISTING, out.len() as u64, None) {
        return false;
    }
    let Ok(rd) = fs::read_dir(root.join(rel)) else { return true };
    for entry in rd.flatten() {
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(m) = entry.metadata() else { continue };
        if m.is_dir() && SKIP_DIRS.contains(&name.as_str()) {
            continue;
        }
        let rel_child = rel.join(&name);
        if !m.is_dir() && !file_wanted(&name, &rel_child, opts) {
            continue;
        }
        let key = rel_child.to_string_lossy().replace('\\', "/");
        out.insert(key, Item { is_dir: m.is_dir(), meta: meta_of(&m) });
        if m.is_dir() && opts.recursive && !walk(root, &rel_child, opts, out, watch) {
            return false;
        }
    }
    true
}

fn normalize_text(bytes: &[u8], opts: &FolderCompareOptions) -> String {
    let mut t = decode(bytes).text;
    if opts.ignore_eol {
        t = t.replace("\r\n", "\n").replace('\r', "\n");
    }
    if opts.ignore_whitespace {
        t = t.chars().filter(|c| !matches!(c, ' ' | '\t' | '\u{3000}' | '\u{00A0}')).collect();
    }
    if opts.ignore_case {
        t = t.to_lowercase();
    }
    t
}

fn files_equal_bytes(a: &Path, b: &Path) -> std::io::Result<bool> {
    let (mut ra, mut rb) = (fs::File::open(a)?, fs::File::open(b)?);
    let mut ba = vec![0u8; 64 * 1024];
    let mut bb = vec![0u8; 64 * 1024];
    loop {
        let na = read_full(&mut ra, &mut ba)?;
        let nb = read_full(&mut rb, &mut bb)?;
        if na != nb || ba[..na] != bb[..nb] {
            return Ok(false);
        }
        if na == 0 {
            return Ok(true);
        }
    }
}

fn read_full<R: Read>(r: &mut R, buf: &mut [u8]) -> std::io::Result<usize> {
    let mut n = 0;
    while n < buf.len() {
        let k = r.read(&mut buf[n..])?;
        if k == 0 {
            break;
        }
        n += k;
    }
    Ok(n)
}

/// len_a・len_b：一覧で分かっている大きさ（ファイルごとに調べ直さない）
/// 改行・空白・大文字小文字のどれかを無視する（大きさが違っても中身を読んで比べる）
fn text_mode(opts: &FolderCompareOptions) -> bool {
    opts.ignore_eol || opts.ignore_whitespace || opts.ignore_case
}

pub fn compare_files(a: &Path, b: &Path, len_a: u64, len_b: u64, opts: &FolderCompareOptions) -> std::io::Result<bool> {
    let text_mode = text_mode(opts);
    if !text_mode && len_a != len_b {
        return Ok(false);
    }
    // 大きなファイルはテキスト正規化せずバイト比較（メモリ節約）
    if len_a.max(len_b) > 16 * 1024 * 1024 {
        return Ok(len_a == len_b && files_equal_bytes(a, b)?);
    }
    // 1 つのファイルを開くのは 1 回だけ
    let (ba, bb) = (fs::read(a)?, fs::read(b)?);
    Ok(ba == bb || (text_mode && normalize_text(&ba, opts) == normalize_text(&bb, opts)))
}

pub(crate) fn split_rel(rel: &str) -> (String, String, String) {
    let (folder, name) = match rel.rfind('/') {
        Some(i) => (rel[..i].to_string(), rel[i + 1..].to_string()),
        None => (String::new(), rel.to_string()),
    };
    let ext = Path::new(&name).extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_default();
    (folder, name, ext)
}

pub fn compare_folders(left: &Path, right: &Path, opts: &FolderCompareOptions) -> Result<FolderCompareResult, String> {
    compare_folders_with(left, right, opts, &mut |_, _, _| true)
}

/// compare_folders と同じ。進み具合を watch に知らせ、watch が false を返したら中止する
pub fn compare_folders_with(left: &Path, right: &Path, opts: &FolderCompareOptions, watch: Watch) -> Result<FolderCompareResult, String> {
    if !left.is_dir() {
        return Err(format!("左側のフォルダが見つかりません: {}", left.display()));
    }
    if !right.is_dir() {
        return Err(format!("右側のフォルダが見つかりません: {}", right.display()));
    }
    let mut lmap = BTreeMap::new();
    let mut rmap = BTreeMap::new();
    let stopped = || crate::gitlab::api::CANCELLED.to_string();
    let start = std::time::Instant::now();
    if !walk(left, Path::new(""), opts, &mut lmap, watch) || !walk(right, Path::new(""), opts, &mut rmap, watch) {
        return Err(stopped());
    }
    let listed = start.elapsed().as_secs_f64();
    // 読んだ量（時間がかかったときの記録用）
    let read_bytes = std::sync::atomic::AtomicU64::new(0);
    // 両側にあるファイルの中身を、数本のスレッドで同時に比べておく（共有フォルダでは待ち時間が重なるので速い）
    let both: Vec<&String> = lmap.iter().filter(|(k, i)| !i.is_dir && rmap.get(*k).is_some_and(|r| !r.is_dir)).map(|(k, _)| k).collect();
    let total = both.len() as u64;
    let len = |m: &BTreeMap<String, Item>, key: &str| m.get(key).map_or(0, |i| i.meta.size);
    let mut go = true;
    let same = crate::par::map(
        &both,
        |key| {
            let (la, lb) = (len(&lmap, key), len(&rmap, key));
            let r = compare_files(&left.join(key), &right.join(key), la, lb, opts).map_err(|e| e.to_string());
            if r.is_ok() && (la == lb || text_mode(opts)) {
                read_bytes.fetch_add(la + lb, std::sync::atomic::Ordering::Relaxed);
            }
            r
        },
        |done| {
            go = watch("ファイルを比較中", done, Some(total));
            go
        },
    );
    if !go {
        return Err(stopped());
    }
    let took = start.elapsed().as_secs_f64();
    if took >= 3.0 {
        crate::applog::error(
            "所要時間（記録のみ）",
            &format!(
                "フォルダ比較に {:.1} 秒（一覧 {:.1} 秒・左 {} 件・右 {} 件／中身の比較 {:.1} 秒・{} 組・{:.0} MB・同時 {} 本）",
                took,
                listed,
                lmap.len(),
                rmap.len(),
                took - listed,
                total,
                read_bytes.load(std::sync::atomic::Ordering::Relaxed) as f64 / 1_048_576.0,
                crate::par::io_workers()
            ),
        );
    }
    let same: std::collections::HashMap<&str, Result<bool, String>> = both.iter().map(|k| k.as_str()).zip(same).filter_map(|(k, r)| Some((k, r?))).collect();
    let (entries, summary) = merge_entries(&lmap, &rmap, opts.recursive, |key| match same.get(key) {
        Some(r) => r.clone(),
        None => compare_files(&left.join(key), &right.join(key), len(&lmap, key), len(&rmap, key), opts).map_err(|e| e.to_string()),
    });

    // markdown のみ表示時、空フォルダ（片側のみ）でも行は残す。WinMerge と同様に結果順に並べる
    let empty = empty_dirs(&lmap, &rmap, &entries);
    Ok(FolderCompareResult {
        left_root: left.to_string_lossy().to_string(),
        right_root: right.to_string_lossy().to_string(),
        entries,
        summary,
        complete: opts.recursive,
        empty,
    })
}

/// 両側の一覧を相対パスで突き合わせて結果の行を作る（ローカル・GitLab のフォルダ比較で共通）。
/// 両側にあるフォルダは行を出さずに中を比べ、片側にしか無いフォルダは 1 行出す。
/// inside：片側にしか無いフォルダの中のファイルも出すか（中のフォルダの行は出さない）
/// same: 両側にあるファイルの中身が同じか
pub(crate) fn merge_entries(lmap: &BTreeMap<String, Item>, rmap: &BTreeMap<String, Item>, inside: bool, mut same: impl FnMut(&str) -> Result<bool, String>) -> (Vec<FolderEntry>, Summary) {
    let mut keys: Vec<&String> = lmap.keys().chain(rmap.keys()).collect();
    keys.sort();
    keys.dedup();

    let mut entries = Vec::new();
    let mut summary = Summary::default();
    let mut one_side_dirs: HashSet<&str> = HashSet::new();
    // 上のフォルダを 1 つずつたどって調べる（件数が多くても、片側だけのフォルダの数には左右されない）
    let inside_one_side = |key: &str, dirs: &HashSet<&str>| !dirs.is_empty() && key.match_indices('/').any(|(i, _)| dirs.contains(&key[..i]));

    for key in keys {
        let l = lmap.get(key);
        let r = rmap.get(key);
        // 片側のみのフォルダの中：ファイルだけ出す（inside でなければ何も出さない）
        if inside_one_side(key, &one_side_dirs) && (!inside || l.or(r).is_some_and(|i| i.is_dir)) {
            continue;
        }
        let (folder, name, ext) = split_rel(key);
        let is_dir = l.map(|i| i.is_dir).or(r.map(|i| i.is_dir)).unwrap_or(false);
        let mut message = None;
        let status = match (l, r) {
            (Some(li), Some(ri)) if li.is_dir && ri.is_dir => continue, // 両側にあるフォルダは行を出さず中を比較
            (Some(li), Some(ri)) if li.is_dir != ri.is_dir => {
                message = Some("ファイルとフォルダの種類が異なります".into());
                EntryStatus::Different
            }
            (Some(_), Some(_)) => match same(key) {
                Ok(true) => EntryStatus::Identical,
                Ok(false) => EntryStatus::Different,
                Err(e) => {
                    message = Some(e);
                    EntryStatus::Error
                }
            },
            (Some(_), None) => {
                if is_dir {
                    one_side_dirs.insert(key);
                }
                EntryStatus::LeftOnly
            }
            (None, Some(_)) => {
                if is_dir {
                    one_side_dirs.insert(key);
                }
                EntryStatus::RightOnly
            }
            (None, None) => continue,
        };
        match status {
            EntryStatus::Identical => summary.identical += 1,
            EntryStatus::Different => summary.different += 1,
            EntryStatus::LeftOnly => summary.left_only += 1,
            EntryStatus::RightOnly => summary.right_only += 1,
            EntryStatus::Error => summary.errors += 1,
        }
        entries.push(FolderEntry {
            rel_path: key.clone(),
            name,
            folder,
            ext,
            is_dir,
            status,
            left: l.map(|i| i.meta.clone()),
            right: r.map(|i| i.meta.clone()),
            message,
        });
    }
    (entries, summary)
}

/// 中に表示する項目が 1 つも無いフォルダの行（両側にあれば「同一」）
pub(crate) fn empty_dirs(lmap: &BTreeMap<String, Item>, rmap: &BTreeMap<String, Item>, entries: &[FolderEntry]) -> Vec<FolderEntry> {
    // 行のある項目と、その上のフォルダすべて
    let mut used: HashSet<&str> = HashSet::new();
    for e in entries {
        let mut p = e.rel_path.as_str();
        while used.insert(p) {
            match p.rfind('/') {
                Some(i) => p = &p[..i],
                None => break,
            }
        }
    }
    let mut keys: Vec<&String> = lmap.keys().chain(rmap.keys()).filter(|k| !used.contains(k.as_str())).collect();
    keys.sort();
    keys.dedup();
    keys.into_iter()
        .filter_map(|key| {
            let (l, r) = (lmap.get(key), rmap.get(key));
            if !l.or(r)?.is_dir {
                return None;
            }
            let (folder, name, ext) = split_rel(key);
            let status = match (l, r) {
                (Some(_), Some(_)) => EntryStatus::Identical,
                (Some(_), None) => EntryStatus::LeftOnly,
                _ => EntryStatus::RightOnly,
            };
            Some(FolderEntry { rel_path: key.clone(), name, folder, ext, is_dir: true, status, left: l.map(|i| i.meta.clone()), right: r.map(|i| i.meta.clone()), message: None })
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::path::PathBuf;

    fn setup(name: &str) -> (PathBuf, PathBuf) {
        let base = std::env::temp_dir().join(format!("emr-folder-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&base);
        let l = base.join("left");
        let r = base.join("right");
        fs::create_dir_all(l.join("docs")).unwrap();
        fs::create_dir_all(r.join("docs")).unwrap();
        fs::create_dir_all(l.join("only_left")).unwrap();
        fs::write(l.join("only_left/x.md"), "x").unwrap();
        fs::write(l.join("same.md"), "# same\n").unwrap();
        fs::write(r.join("same.md"), "# same\n").unwrap();
        fs::write(l.join("docs/diff.md"), "# a\n").unwrap();
        fs::write(r.join("docs/diff.md"), "# b\n").unwrap();
        fs::write(l.join("eol.md"), "a\r\nb\r\n").unwrap();
        fs::write(r.join("eol.md"), "a\nb\n").unwrap();
        fs::write(r.join("new.md"), "new").unwrap();
        fs::write(l.join("image.png"), "png").unwrap();
        (l, r)
    }

    fn status_of<'a>(res: &'a FolderCompareResult, rel: &str) -> Option<&'a EntryStatus> {
        res.entries.iter().find(|e| e.rel_path == rel).map(|e| &e.status)
    }

    #[test]
    fn compares_markdown_tree() {
        let (l, r) = setup("a");
        let res = compare_folders(&l, &r, &FolderCompareOptions::default()).unwrap();
        assert_eq!(status_of(&res, "same.md"), Some(&EntryStatus::Identical));
        assert_eq!(status_of(&res, "docs/diff.md"), Some(&EntryStatus::Different));
        assert_eq!(status_of(&res, "eol.md"), Some(&EntryStatus::Identical), "改行コードの違いは既定で無視");
        assert_eq!(status_of(&res, "new.md"), Some(&EntryStatus::RightOnly));
        assert_eq!(status_of(&res, "only_left"), Some(&EntryStatus::LeftOnly));
        assert_eq!(status_of(&res, "only_left/x.md"), Some(&EntryStatus::LeftOnly), "片側のみのフォルダの中のファイルも出す");
        assert!(res.complete);
        assert_eq!(status_of(&res, "image.png"), None, "Markdown のみモード");
    }

    #[test]
    fn progress_and_cancel() {
        let (l, r) = setup("w");
        let mut seen: Vec<(String, u64, Option<u64>)> = Vec::new();
        compare_folders_with(&l, &r, &FolderCompareOptions::default(), &mut |s, d, t| {
            seen.push((s.to_string(), d, t));
            true
        })
        .unwrap();
        assert!(seen.iter().any(|(s, _, _)| s == LISTING));
        assert_eq!(seen.last().unwrap(), &("ファイルを比較中".to_string(), 3, Some(3)), "両側にあるファイルは 3 つ（最後は比べ終えた数）");
        // 一覧の途中・比較の途中のどちらでも、すぐ止まる
        for stage in [LISTING, "ファイルを比較中"] {
            let mut after = 0;
            let mut stop = false;
            let e = compare_folders_with(&l, &r, &FolderCompareOptions::default(), &mut |s, _, _| {
                after += stop as u32;
                stop |= s == stage;
                !stop
            });
            assert_eq!(e.unwrap_err(), crate::gitlab::api::CANCELLED);
            assert_eq!(after, 0, "止めたあとも続いた");
        }
    }

    /// 片側だけのフォルダが多くても遅くならない（以前は「件数 × 片側だけのフォルダの数」だけ時間がかかった）
    #[test]
    fn many_one_sided_folders_are_fast() {
        let item = |is_dir| Item { is_dir, meta: EntryMeta { size: 0, modified: 0 } };
        let mut l = BTreeMap::new();
        for d in 0..5000 {
            l.insert(format!("d{:04}", d), item(true));
            for f in 0..10 {
                l.insert(format!("d{:04}/f{}.md", d, f), item(false));
            }
        }
        // 名前の先が同じだけの別のフォルダは、片側だけのフォルダの中とみなさない
        l.insert("d0001-x.md".into(), item(false));
        let t = std::time::Instant::now();
        let (entries, _) = merge_entries(&l, &BTreeMap::new(), false, |_| Ok(true));
        assert_eq!(entries.len(), 5001);
        let (entries, _) = merge_entries(&l, &BTreeMap::new(), true, |_| Ok(true));
        assert_eq!(entries.len(), 55_001, "中のファイルも出す");
        assert!(t.elapsed().as_secs() < 3, "{:?}", t.elapsed());
    }

    /// 中に表示する項目の無いフォルダは、別の一覧で返す
    #[test]
    fn empty_folders_are_listed_apart() {
        let (l, r) = setup("z");
        for p in [&l, &r] {
            fs::create_dir_all(p.join("空/中の空")).unwrap();
            fs::create_dir_all(p.join("画像")).unwrap();
            fs::write(p.join("画像/a.png"), "png").unwrap();
        }
        fs::create_dir_all(l.join("only_left/空")).unwrap();
        let res = compare_folders(&l, &r, &FolderCompareOptions::default()).unwrap();
        let got: Vec<(&str, &EntryStatus)> = res.empty.iter().map(|e| (e.rel_path.as_str(), &e.status)).collect();
        // 拡張子の条件に合うファイルが無いフォルダも「空」。中に差異のある docs は入らない
        assert_eq!(got, vec![("only_left/空", &EntryStatus::LeftOnly), ("画像", &EntryStatus::Identical), ("空", &EntryStatus::Identical), ("空/中の空", &EntryStatus::Identical)]);
        assert!(status_of(&res, "空").is_none());
    }

    #[test]
    fn strict_eol_and_all_files() {
        let (l, r) = setup("b");
        let opts = FolderCompareOptions { markdown_only: false, ignore_eol: false, ..Default::default() };
        let res = compare_folders(&l, &r, &opts).unwrap();
        assert_eq!(status_of(&res, "eol.md"), Some(&EntryStatus::Different));
        assert_eq!(status_of(&res, "image.png"), Some(&EntryStatus::LeftOnly));
        assert_eq!(res.summary.left_only, 3);
    }

    #[test]
    fn extension_list() {
        let (l, r) = setup("e");
        fs::write(l.join("data.csv"), "a,b").unwrap();
        fs::write(r.join("data.csv"), "a,c").unwrap();
        fs::write(l.join("arc.tar.gz"), "x").unwrap();
        let opts = FolderCompareOptions { extensions: vec!["CSV".into(), "png".into(), ".tar.gz".into()], ..Default::default() };
        let res = compare_folders(&l, &r, &opts).unwrap();
        assert_eq!(status_of(&res, "data.csv"), Some(&EntryStatus::Different));
        assert_eq!(status_of(&res, "image.png"), Some(&EntryStatus::LeftOnly));
        assert_eq!(status_of(&res, "arc.tar.gz"), Some(&EntryStatus::LeftOnly));
        assert_eq!(status_of(&res, "same.md"), None, "指定外の拡張子は比較しない");
        assert_eq!(status_of(&res, "only_left"), Some(&EntryStatus::LeftOnly), "フォルダは表示する");
    }

    #[test]
    fn missing_root_is_error() {
        let (l, _) = setup("c");
        assert!(compare_folders(&l, Path::new("Z:/__no_such_dir__"), &FolderCompareOptions::default()).is_err());
    }

    #[test]
    fn whitespace_and_case_options() {
        let base = std::env::temp_dir().join(format!("emr-folder-ws-{}", std::process::id()));
        let _ = fs::remove_dir_all(&base);
        fs::create_dir_all(&base).unwrap();
        fs::write(base.join("a.md"), "Hello  World").unwrap();
        fs::write(base.join("b.md"), "hello world").unwrap();
        let mut o = FolderCompareOptions::default();
        assert!(!compare_files(&base.join("a.md"), &base.join("b.md"), 12, 11, &o).unwrap());
        o.ignore_whitespace = true;
        o.ignore_case = true;
        assert!(compare_files(&base.join("a.md"), &base.join("b.md"), 12, 11, &o).unwrap());
    }
}
