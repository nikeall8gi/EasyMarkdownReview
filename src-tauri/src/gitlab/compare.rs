//! GitLab の 2 つの版のフォルダー比較（ローカルのフォルダー比較と同じ形の結果を返す）。
//!
//! - 両側のツリー一覧（サブフォルダーまで）を相対パスで突き合わせる。規則はローカルと同じ（folder::merge_entries）
//! - ファイルの中身は blob の ID（中身のハッシュ）で比べる。ファイルの中身は取得しない
//! - 片側にしか無いフォルダーは 1 行だけ出す（そのフォルダーが消えた・増えたことが分かる）

use super::api::TreeItem;
use crate::docio::SKIP_DIRS;
use crate::folder::{file_wanted, merge_entries, EntryMeta, FolderCompareOptions, FolderCompareResult, Item};
use std::collections::{BTreeMap, HashMap};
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

/// 両側のツリー一覧を比べる。base は比べるフォルダー（リポジトリの先頭なら空）
pub fn compare_trees(left: &[TreeItem], right: &[TreeItem], base: &str, opts: &FolderCompareOptions, roots: (String, String), elapsed_ms: u64) -> FolderCompareResult {
    let (lmap, lids) = side(left, base, opts);
    let (rmap, rids) = side(right, base, opts);
    let (entries, summary) = merge_entries(&lmap, &rmap, |key| Ok(lids.get(key) == rids.get(key)));
    FolderCompareResult { left_root: roots.0, right_root: roots.1, entries, summary, elapsed_ms }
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
        let r = compare_trees(&left, &right, "docs", &FolderCompareOptions::default(), ("L".into(), "R".into()), 0);
        assert_eq!(
            rows(&r),
            vec![
                ("a.md".into(), false, EntryStatus::Different),
                ("new".into(), true, EntryStatus::RightOnly),
                ("same.md".into(), false, EntryStatus::Identical),
                ("z".into(), true, EntryStatus::LeftOnly),
            ],
            "消えたフォルダー z は 1 行だけ（中身は出さない）。Markdown 以外は既定で比べない"
        );
        assert_eq!((r.summary.different, r.summary.identical, r.summary.left_only, r.summary.right_only), (1, 1, 1, 1));
        assert_eq!((r.left_root.as_str(), r.right_root.as_str()), ("L", "R"));
    }

    #[test]
    fn root_extensions_and_skipped_folders() {
        let left = vec![blob("README.md", "r"), blob("data.csv", "d1"), tree("node_modules"), blob("node_modules/x.md", "x")];
        let right = vec![blob("README.md", "r"), blob("data.csv", "d2"), tree("docs"), blob("docs/a.md", "a")];
        let opts = FolderCompareOptions { extensions: vec!["csv".into()], ..Default::default() };
        let r = compare_trees(&left, &right, "", &opts, (String::new(), String::new()), 0);
        // node_modules は比べない・拡張子の指定（csv）に従う・フォルダーは拡張子に関係なく出す
        assert_eq!(rows(&r), vec![("data.csv".into(), false, EntryStatus::Different), ("docs".into(), true, EntryStatus::RightOnly)]);
    }
}
