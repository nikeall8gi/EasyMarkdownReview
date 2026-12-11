//! GitLab の 2 つの版のフォルダ比較（ローカルのフォルダ比較と同じ形の結果を返す）。
//!
//! - 両側の、中身の変わったフォルダの一覧を相対パスで突き合わせる。規則はローカルと同じ（folder::merge_entries）
//! - ファイルの中身は blob の ID（中身のハッシュ）で比べる。ファイルの中身は取得しない
//! - 片側にしか無いフォルダと、左右で中身がすべて同じフォルダ（ID が同じ）は 1 行で出す
//! - Git で読めるときは、その中のファイルも出す（Loaded）

use super::api::{MrChange, TreeItem};
use crate::docio::SKIP_DIRS;
use crate::folder::{empty_dirs, file_wanted, merge_entries, split_rel, EntryMeta, EntryStatus, FolderCompareOptions, FolderCompareResult, FolderEntry, Item};
use std::collections::{BTreeMap, HashMap, HashSet};
use std::path::Path;

/// 片側の一覧：相対パス → 項目、相対パス → blob の ID
fn side(items: &[TreeItem], base: &str, opts: &FolderCompareOptions) -> (BTreeMap<String, Item>, HashMap<String, String>) {
    let prefix = if base.is_empty() { String::new() } else { format!("{}/", base) };
    let mut map = BTreeMap::new();
    let mut ids = HashMap::new();
    let mut skipped: Vec<String> = Vec::new();
    for it in items {
        let Some(rel) = it.path.strip_prefix(&prefix) else { continue };
        if rel.is_empty() || skipped.iter().any(|d| rel.starts_with(&format!("{}/", d))) {
            continue;
        }
        let is_dir = it.kind == "tree";
        // サブモジュール（commit）などは比べない
        if !is_dir && it.kind != "blob" {
            continue;
        }
        if is_dir && SKIP_DIRS.contains(&it.name.as_str()) {
            skipped.push(rel.to_string());
            continue;
        }
        if !is_dir && !file_wanted(&it.name, Path::new(rel), opts) {
            continue;
        }
        // GitLab のツリーにはサイズ・更新日時がない（画面では出さない）
        map.insert(rel.to_string(), Item { is_dir, meta: EntryMeta { size: 0, modified: 0 } });
        if !is_dir {
            ids.insert(rel.to_string(), it.id.clone());
        }
    }
    (map, ids)
}

/// 一覧に中まで入っているフォルダ
#[derive(Clone, Copy, Default)]
pub struct Loaded {
    /// 片側にしか無いフォルダ
    pub one_side: bool,
    /// 左右で中身が同じフォルダ
    pub same: bool,
}

/// 両側のツリー一覧を比べる。base は比べるフォルダ（リポジトリの先頭なら空）。
/// same：左右で中身がすべて同じフォルダ（中は読んでいない）。「同じフォルダ」として 1 行ずつ出す
/// bases：左右それぞれの比べるフォルダ（左右個別指定では別のフォルダ）。same：中身が同じフォルダ（比べるフォルダからの相対パス）
/// loaded：左右の一覧に、どこまで入っているか
pub fn compare_trees(left: &[TreeItem], right: &[TreeItem], same: &[String], bases: (&str, &str), opts: &FolderCompareOptions, roots: (String, String), loaded: Loaded) -> FolderCompareResult {
    let (lmap, lids) = side(left, bases.0, opts);
    let (rmap, rids) = side(right, bases.1, opts);
    let (mut entries, mut summary) = merge_entries(&lmap, &rmap, loaded.one_side, |key| Ok(lids.get(key) == rids.get(key)));
    // 中に比べるファイルのある、中身が同じフォルダ（中を読んでいるときだけ分かる）
    let mut has_files: HashSet<&str> = HashSet::new();
    if loaded.same {
        for key in lids.keys() {
            let mut p = key.as_str();
            while let Some(i) = p.rfind('/') {
                p = &p[..i];
                if !has_files.insert(p) {
                    break;
                }
            }
        }
    }
    let mut added = false;
    for rel in same {
        let rel = rel.as_str();
        if rel.is_empty() {
            continue;
        }
        // 中に比べるファイルが無ければ「空フォルダ」
        if loaded.same && !has_files.contains(rel) {
            continue;
        }
        // 比べないフォルダ（node_modules など）の中は出さない
        if rel.split('/').any(|seg| SKIP_DIRS.contains(&seg)) {
            continue;
        }
        let (folder, name, ext) = split_rel(rel);
        let meta = Some(EntryMeta { size: 0, modified: 0 });
        entries.push(FolderEntry { rel_path: rel.to_string(), name, folder, ext, is_dir: true, status: EntryStatus::Identical, left: meta.clone(), right: meta, message: None });
        summary.identical += 1;
        added = true;
    }
    if added {
        entries.sort_by(|a, b| a.rel_path.cmp(&b.rel_path));
    }
    let empty = empty_dirs(&lmap, &rmap, &entries);
    FolderCompareResult { left_root: roots.0, right_root: roots.1, entries, summary, complete: loaded.one_side, empty }
}

/// a にだけあるフォルダ（いちばん外側だけ。比べないフォルダは除く）。bases：a・b それぞれの比べるフォルダ
pub fn one_side_dirs<'a>(a: &'a [TreeItem], b: &[TreeItem], bases: (&str, &str)) -> Vec<&'a TreeItem> {
    fn rel<'p>(path: &'p str, base: &str) -> &'p str {
        path.strip_prefix(base).map(|p| p.trim_start_matches('/')).unwrap_or(path)
    }
    let has: HashSet<&str> = b.iter().map(|i| rel(&i.path, bases.1)).collect();
    a.iter().filter(|i| i.kind == "tree" && !SKIP_DIRS.contains(&i.name.as_str()) && !has.contains(rel(&i.path, bases.0))).collect()
}

/// 片側にしか無いフォルダの中のファイルを、1 件ずつ「左のみ」「右のみ」の行にする（フォルダの行は出さない）。
/// 比べるファイルの条件（拡張子・node_modules などを除く）はフォルダ比較と同じ
pub fn one_side_files(items: &[TreeItem], base: &str, opts: &FolderCompareOptions, left: bool) -> Vec<FolderEntry> {
    let (map, _) = side(items, base, opts);
    let meta = Some(EntryMeta { size: 0, modified: 0 });
    map.into_iter()
        .filter(|(_, it)| !it.is_dir)
        .map(|(rel, _)| {
            let (folder, name, ext) = split_rel(&rel);
            FolderEntry {
                rel_path: rel,
                name,
                folder,
                ext,
                is_dir: false,
                status: if left { EntryStatus::LeftOnly } else { EntryStatus::RightOnly },
                left: if left { meta.clone() } else { None },
                right: if left { None } else { meta.clone() },
                message: None,
            }
        })
        .collect()
}

/// 2 つの版のファイル一覧（リポジトリ全体）から、変わったファイルを求める（MR の変更ファイル一覧と同じ形）。
/// 中身が同じまま場所だけ変わったファイル（同じ blob の ID が 1 対 1 で消えて増えた）は「名前変更」にする
pub fn changed_files(before: &[TreeItem], after: &[TreeItem]) -> Vec<MrChange> {
    let blobs = |items: &[TreeItem]| items.iter().filter(|i| i.kind == "blob").map(|i| (i.path.clone(), i.id.clone())).collect::<BTreeMap<String, String>>();
    let (a, b) = (blobs(before), blobs(after));
    let mut out = Vec::new();
    let mut gone: Vec<(&String, &String)> = Vec::new();
    let mut added: Vec<(&String, &String)> = Vec::new();
    for (path, id) in &a {
        match b.get(path) {
            Some(nid) if nid != id => out.push(MrChange { old_path: path.clone(), new_path: path.clone(), ..Default::default() }),
            Some(_) => {}
            None => gone.push((path, id)),
        }
    }
    for (path, id) in &b {
        if !a.contains_key(path) {
            added.push((path, id));
        }
    }
    // 中身（blob の ID）ごとの数。1 対 1 のときだけ名前変更とみなす
    fn count<'a>(list: &[(&String, &'a String)]) -> HashMap<&'a String, usize> {
        let mut m: HashMap<&'a String, usize> = HashMap::new();
        for (_, id) in list {
            *m.entry(*id).or_default() += 1;
        }
        m
    }
    let (gc, ac) = (count(&gone), count(&added));
    let renamed_to: HashMap<&String, &String> = added.iter().filter(|(_, id)| ac.get(id) == Some(&1) && gc.get(id) == Some(&1)).map(|(p, id)| (*id, *p)).collect();
    for (path, id) in &gone {
        match renamed_to.get(id) {
            Some(np) => out.push(MrChange { old_path: (*path).clone(), new_path: (*np).clone(), renamed_file: true, ..Default::default() }),
            None => out.push(MrChange { old_path: (*path).clone(), new_path: (*path).clone(), deleted_file: true, ..Default::default() }),
        }
    }
    for (path, id) in &added {
        if !renamed_to.contains_key(id) {
            out.push(MrChange { old_path: (*path).clone(), new_path: (*path).clone(), new_file: true, ..Default::default() });
        }
    }
    out.sort_by(|x, y| x.new_path.cmp(&y.new_path));
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::folder::EntryStatus;

    fn tree(path: &str) -> TreeItem {
        TreeItem { name: path.rsplit('/').next().unwrap().into(), path: path.into(), kind: "tree".into(), id: String::new() }
    }
    fn blob(path: &str, id: &str) -> TreeItem {
        TreeItem { name: path.rsplit('/').next().unwrap().into(), path: path.into(), kind: "blob".into(), id: id.into() }
    }
    fn rows(r: &FolderCompareResult) -> Vec<(String, bool, EntryStatus)> {
        r.entries.iter().map(|e| (e.rel_path.clone(), e.is_dir, e.status.clone())).collect()
    }

    #[test]
    fn removed_and_added_folders_are_one_row_each() {
        let left = vec![
            tree("docs"),
            blob("docs/a.md", "a1"),
            blob("docs/same.md", "s"),
            tree("docs/z"),
            blob("docs/z/b.md", "b"),
            tree("docs/z/zz"),
            blob("docs/z/zz/c.md", "c"),
            blob("docs/img.png", "p"),
        ];
        let right = vec![
            tree("docs"),
            blob("docs/a.md", "a2"),
            blob("docs/same.md", "s"),
            tree("docs/new"),
            blob("docs/new/n.md", "n"),
            blob("docs/img.png", "p2"),
        ];
        let r = compare_trees(&left, &right, &[], ("docs", "docs"), &FolderCompareOptions::default(), ("L".into(), "R".into()), Loaded::default());
        assert_eq!(
            rows(&r),
            vec![
                ("a.md".into(), false, EntryStatus::Different),
                ("new".into(), true, EntryStatus::RightOnly),
                ("same.md".into(), false, EntryStatus::Identical),
                ("z".into(), true, EntryStatus::LeftOnly),
            ],
            "消えたフォルダ z は 1 行だけで中身は出さない。Markdown 以外は既定で比べない"
        );
        assert_eq!((r.summary.different, r.summary.identical, r.summary.left_only, r.summary.right_only), (1, 1, 1, 1));
        assert_eq!((r.left_root.as_str(), r.right_root.as_str()), ("L", "R"));
    }

    #[test]
    fn same_folders_are_one_row_each() {
        // 中身の変わったフォルダ docs と、中身がすべて同じフォルダ docs/keep・docs/keep/deep（中は読んでいない）
        let left = vec![tree("docs"), blob("docs/a.md", "a1"), tree("docs/keep")];
        let right = vec![tree("docs"), blob("docs/a.md", "a2"), tree("docs/keep")];
        let same = vec!["keep".to_string(), "node_modules/x".to_string(), String::new()];
        let r = compare_trees(&left, &right, &same, ("docs", "docs"), &FolderCompareOptions::default(), (String::new(), String::new()), Loaded::default());
        assert_eq!(rows(&r), vec![("a.md".into(), false, EntryStatus::Different), ("keep".into(), true, EntryStatus::Identical)]);
        assert_eq!((r.summary.different, r.summary.identical), (1, 1));
    }

    /// 左右個別指定：左は docs/v1、右は manual/v2 のように別のフォルダを、それぞれからの相対パスで比べる
    #[test]
    fn different_folders_on_each_side() {
        let left = vec![tree("docs/v1"), blob("docs/v1/a.md", "a1"), blob("docs/v1/same.md", "s"), blob("docs/v1/old.md", "o"), tree("docs/v1/keep")];
        let right = vec![tree("manual/v2"), blob("manual/v2/a.md", "a2"), blob("manual/v2/same.md", "s"), blob("manual/v2/new.md", "n"), tree("manual/v2/keep")];
        let r = compare_trees(&left, &right, &["keep".to_string()], ("docs/v1", "manual/v2"), &FolderCompareOptions::default(), (String::new(), String::new()), Loaded::default());
        assert_eq!(
            rows(&r),
            vec![
                ("a.md".into(), false, EntryStatus::Different),
                ("keep".into(), true, EntryStatus::Identical),
                ("new.md".into(), false, EntryStatus::RightOnly),
                ("old.md".into(), false, EntryStatus::LeftOnly),
                ("same.md".into(), false, EntryStatus::Identical),
            ]
        );
    }

    #[test]
    fn one_side_folder_files() {
        let items = vec![tree("docs/old"), blob("docs/old/a.md", "a"), tree("docs/old/sub"), blob("docs/old/sub/b.md", "b"), blob("docs/old/img.png", "p"), tree("docs/old/node_modules"), blob("docs/old/node_modules/x.md", "x")];
        let got: Vec<_> = one_side_files(&items, "docs", &FolderCompareOptions::default(), true).into_iter().map(|e| (e.rel_path, e.folder, e.status, e.left.is_some(), e.right.is_some())).collect();
        // ファイルだけを 1 件ずつ。Markdown 以外・node_modules の中は出さない
        assert_eq!(
            got,
            vec![("old/a.md".into(), "old".into(), EntryStatus::LeftOnly, true, false), ("old/sub/b.md".into(), "old/sub".into(), EntryStatus::LeftOnly, true, false)]
        );
        let right = one_side_files(&items, "docs", &FolderCompareOptions::default(), false);
        assert!(right.iter().all(|e| e.status == EntryStatus::RightOnly && e.left.is_none() && e.right.is_some()));
    }

    #[test]
    fn changed_files_with_renames() {
        let before = vec![tree("d"), blob("d/a.md", "a1"), blob("d/same.md", "s"), blob("d/old.md", "o"), blob("d/moved.md", "m"), blob("x.md", "dup"), blob("y.md", "dup")];
        let after = vec![tree("e"), blob("d/a.md", "a2"), blob("d/same.md", "s"), blob("e/moved.md", "m"), blob("d/new.md", "n"), blob("z.md", "dup")];
        let got: Vec<(String, String, &str)> = changed_files(&before, &after)
            .into_iter()
            .map(|c| (c.old_path, c.new_path, if c.new_file { "追加" } else if c.deleted_file { "削除" } else if c.renamed_file { "名前変更" } else { "変更" }))
            .collect();
        let s = |a: &str, b: &str, k| (a.to_string(), b.to_string(), k);
        assert_eq!(
            got,
            vec![
                s("d/a.md", "d/a.md", "変更"),
                s("d/new.md", "d/new.md", "追加"),
                s("d/old.md", "d/old.md", "削除"),
                s("d/moved.md", "e/moved.md", "名前変更"),
                s("x.md", "x.md", "削除"),
                s("y.md", "y.md", "削除"),
                s("z.md", "z.md", "追加"),
            ],
            "同じ中身が複数あるとき（dup）は名前変更とみなさない"
        );
    }

    #[test]
    fn root_extensions_and_skipped_folders() {
        let left = vec![blob("README.md", "r"), blob("data.csv", "d1"), tree("node_modules"), blob("node_modules/x.md", "x")];
        let right = vec![blob("README.md", "r"), blob("data.csv", "d2"), tree("docs"), blob("docs/a.md", "a")];
        let opts = FolderCompareOptions { extensions: vec!["csv".into()], ..Default::default() };
        let r = compare_trees(&left, &right, &[], ("", ""), &opts, (String::new(), String::new()), Loaded::default());
        // node_modules は比べない・拡張子の指定（csv）に従う・フォルダは拡張子に関係なく出す
        assert_eq!(rows(&r), vec![("data.csv".into(), false, EntryStatus::Different), ("docs".into(), true, EntryStatus::RightOnly)]);
    }
}
