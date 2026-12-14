//! コマンドライン引数とエクスプローラー右クリックメニューの処理。
//!
//! エクスプローラーから呼ばれる形式:
//!   `emr.exe --select-left <path>`  … 左側として選択（ウィンドウを開かずに記憶だけして終了）
//!   `emr.exe --compare <path>`      … 比較（左が記憶済みならそれと比較。複数選択時は集約）
//!   `emr.exe --preview <path>`      … リーディングモードでプレビュー
//! 内部形式（集約後の再起動で使う）:
//!   `emr.exe --pair <left> <right>` / `emr.exe --wait-right <left>`
//! 通常起動:
//!   `emr.exe` / `emr.exe <file>`（プレビュー）/ `emr.exe <a> <b>`（比較）/ `emr.exe <dir>` / `emr.exe <dirA> <dirB>`

use serde::Serialize;
use std::fs::{self, OpenOptions};
use std::io::Write;
use std::path::{Path, PathBuf};
use std::time::{Duration, SystemTime, UNIX_EPOCH};

#[derive(Serialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub enum LaunchKind {
    #[default]
    None,
    /// 1ファイルをリーディングモードで開く
    Preview,
    /// 2ファイルを比較
    Compare,
    /// 2フォルダを比較
    FolderCompare,
    /// フォルダをツリーのルートとして開く
    OpenFolder,
    /// 左だけ決まっていて右の指定待ち
    WaitRight,
}

#[derive(Serialize, Clone, Debug, PartialEq, Eq, Default)]
#[serde(rename_all = "camelCase")]
pub struct LaunchRequest {
    pub kind: LaunchKind,
    pub paths: Vec<String>,
}

/// Tauri 起動前に行う処理の結果
#[derive(Debug, PartialEq, Eq)]
pub enum PreAction {
    /// 何もせず終了（左側として選択／複数選択の2つ目以降）
    Exit,
    /// そのまま起動
    Continue,
    /// 引数を組み替えて自分自身を起動し直す（単一インスタンスへ正しい引数を渡すため）
    Relaunch(Vec<String>),
}

fn absolutize(p: &str, cwd: &Path) -> String {
    let pb = PathBuf::from(p.trim_matches('"'));
    let abs = if pb.is_absolute() { pb } else { cwd.join(pb) };
    abs.to_string_lossy().to_string()
}

/// 引数（プログラム名を除く）から起動要求を組み立てる
pub fn parse_request(args: &[String], cwd: &Path) -> LaunchRequest {
    let mut it = args.iter().filter(|a| !a.is_empty());
    let first = match it.next() {
        Some(a) => a.as_str(),
        None => return LaunchRequest::default(),
    };
    let rest: Vec<String> = it.map(|a| absolutize(a, cwd)).collect();
    match first {
        "--preview" => match rest.first() {
            Some(p) => LaunchRequest { kind: LaunchKind::Preview, paths: vec![p.clone()] },
            None => LaunchRequest::default(),
        },
        "--wait-right" => match rest.first() {
            Some(p) => LaunchRequest { kind: LaunchKind::WaitRight, paths: vec![p.clone()] },
            None => LaunchRequest::default(),
        },
        "--pair" => pair_request(rest),
        // 単一インスタンスへ転送された生の引数（通常は Relaunch 済みだが念のため）
        "--compare" => match rest.first() {
            Some(p) => LaunchRequest { kind: LaunchKind::WaitRight, paths: vec![p.clone()] },
            None => LaunchRequest::default(),
        },
        "--select-left" => LaunchRequest::default(),
        other if other.starts_with("--") => LaunchRequest::default(),
        other => {
            let mut all = vec![absolutize(other, cwd)];
            all.extend(rest);
            positional_request(all)
        }
    }
}

fn pair_request(paths: Vec<String>) -> LaunchRequest {
    if paths.len() < 2 {
        return match paths.into_iter().next() {
            Some(p) => LaunchRequest { kind: LaunchKind::WaitRight, paths: vec![p] },
            None => LaunchRequest::default(),
        };
    }
    let both_dirs = Path::new(&paths[0]).is_dir() && Path::new(&paths[1]).is_dir();
    LaunchRequest {
        kind: if both_dirs { LaunchKind::FolderCompare } else { LaunchKind::Compare },
        paths: paths.into_iter().take(2).collect(),
    }
}

fn positional_request(paths: Vec<String>) -> LaunchRequest {
    match paths.len() {
        0 => LaunchRequest::default(),
        1 => {
            let p = paths.into_iter().next().unwrap();
            if Path::new(&p).is_dir() {
                LaunchRequest { kind: LaunchKind::OpenFolder, paths: vec![p] }
            } else {
                LaunchRequest { kind: LaunchKind::Preview, paths: vec![p] }
            }
        }
        _ => pair_request(paths),
    }
}

// ---------------------------------------------------------------------------
// 左側として選択
// ---------------------------------------------------------------------------

pub fn store_selected_left(file: &Path, path: &str) -> std::io::Result<()> {
    fs::write(file, path.as_bytes())
}

pub fn read_selected_left(file: &Path) -> Option<String> {
    let s = fs::read_to_string(file).ok()?;
    let s = s.trim().to_string();
    if s.is_empty() {
        None
    } else {
        Some(s)
    }
}

pub fn clear_selected_left(file: &Path) {
    let _ = fs::remove_file(file);
}

// ---------------------------------------------------------------------------
// 複数選択「比較」の集約キュー
// ---------------------------------------------------------------------------

fn now_ms() -> u128 {
    SystemTime::now().duration_since(UNIX_EPOCH).map(|d| d.as_millis()).unwrap_or(0)
}

struct QueueLock {
    path: PathBuf,
}

impl QueueLock {
    fn acquire(path: &Path) -> Option<QueueLock> {
        for _ in 0..200 {
            match OpenOptions::new().write(true).create_new(true).open(path) {
                Ok(_) => return Some(QueueLock { path: path.to_path_buf() }),
                Err(_) => {
                    // 異常終了で残ったロックは 5 秒で破棄
                    if let Ok(meta) = fs::metadata(path) {
                        if let Ok(modified) = meta.modified() {
                            if modified.elapsed().unwrap_or_default() > Duration::from_secs(5) {
                                let _ = fs::remove_file(path);
                                continue;
                            }
                        }
                    }
                    std::thread::sleep(Duration::from_millis(10));
                }
            }
        }
        None
    }
}

impl Drop for QueueLock {
    fn drop(&mut self) {
        let _ = fs::remove_file(&self.path);
    }
}

#[derive(Debug, PartialEq, Eq)]
pub enum QueueOutcome {
    /// このプロセスが代表として処理する（集まったパス一覧）
    Leader(Vec<String>),
    /// 他のプロセスが代表なので終了してよい
    Follower,
}

/// エクスプローラーは選択ファイルごとに別プロセスを起動するため、短時間に届いた要求を1つにまとめる。
pub fn enqueue_and_resolve(queue: &Path, lock: &Path, path: &str, wait: Duration) -> QueueOutcome {
    let pid = std::process::id();
    {
        let _guard = QueueLock::acquire(lock);
        if let Ok(mut f) = OpenOptions::new().create(true).append(true).open(queue) {
            let _ = writeln!(f, "{}\t{}\t{}", pid, now_ms(), path);
        }
    }
    std::thread::sleep(wait);
    let _guard = QueueLock::acquire(lock);
    let content = fs::read_to_string(queue).unwrap_or_default();
    let now = now_ms();
    let entries: Vec<(u32, String)> = content
        .lines()
        .filter_map(|line| {
            let mut parts = line.splitn(3, '\t');
            let pid: u32 = parts.next()?.parse().ok()?;
            let ts: u128 = parts.next()?.parse().ok()?;
            let p = parts.next()?.to_string();
            if now.saturating_sub(ts) <= 5000 {
                Some((pid, p))
            } else {
                None
            }
        })
        .collect();
    match entries.first() {
        Some((first_pid, _)) if *first_pid == pid => {
            let _ = fs::remove_file(queue);
            let mut paths: Vec<String> = Vec::new();
            for (_, p) in entries {
                if !paths.contains(&p) {
                    paths.push(p);
                }
            }
            QueueOutcome::Leader(paths)
        }
        Some(_) => QueueOutcome::Follower,
        // 古いエントリしか無かった（自分の分が期限切れになるほど遅延した）場合は単独で処理
        None => QueueOutcome::Leader(vec![path.to_string()]),
    }
}

/// 代表プロセスが最終的な比較対象を決める
pub fn resolve_compare(paths: &[String], selected_left: Option<String>) -> (Vec<String>, bool) {
    if paths.len() >= 2 {
        return (vec!["--pair".into(), paths[0].clone(), paths[1].clone()], false);
    }
    let Some(p) = paths.first() else {
        return (vec![], false);
    };
    match selected_left {
        Some(left) if &left != p => (vec!["--pair".into(), left, p.clone()], true),
        _ => (vec!["--wait-right".into(), p.clone()], false),
    }
}

/// この起動要求を、起動中のウィンドウへ渡さず新しいウィンドウで開くか。
/// ファイル・フォルダを渡されたとき（右クリックの「プレビュー」「比較」など）だけ、設定に従う。
/// 何も渡されない起動と右側待ちは、起動中のウィンドウへ渡す（右側待ちは続けて選ぶファイルと組にするため）
pub fn opens_new_window(req: &LaunchRequest, new_window_setting: bool) -> bool {
    new_window_setting && !matches!(req.kind, LaunchKind::None | LaunchKind::WaitRight)
}

/// Tauri 起動前の処理
pub fn pre_launch(args: &[String]) -> PreAction {
    let cwd = std::env::current_dir().unwrap_or_default();
    match args.first().map(String::as_str) {
        Some("--select-left") => {
            if let Some(p) = args.get(1) {
                let _ = store_selected_left(&crate::paths::select_left_file(), &absolutize(p, &cwd));
            }
            PreAction::Exit
        }
        Some("--compare") => {
            let Some(p) = args.get(1) else { return PreAction::Exit };
            let p = absolutize(p, &cwd);
            match enqueue_and_resolve(
                &crate::paths::compare_queue_file(),
                &crate::paths::compare_queue_lock(),
                &p,
                Duration::from_millis(350),
            ) {
                QueueOutcome::Follower => PreAction::Exit,
                QueueOutcome::Leader(paths) => {
                    let sel_file = crate::paths::select_left_file();
                    let (new_args, used_selection) = resolve_compare(&paths, read_selected_left(&sel_file));
                    if used_selection {
                        clear_selected_left(&sel_file);
                    }
                    if new_args.is_empty() {
                        PreAction::Exit
                    } else {
                        PreAction::Relaunch(new_args)
                    }
                }
            }
        }
        _ => PreAction::Continue,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmpdir(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("emr-test-{}-{}", name, std::process::id()));
        let _ = fs::remove_dir_all(&d);
        fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn new_window_only_for_files_and_when_enabled() {
        let req = |kind| LaunchRequest { kind, paths: vec!["a.md".into()] };
        for k in [LaunchKind::Preview, LaunchKind::Compare, LaunchKind::FolderCompare, LaunchKind::OpenFolder] {
            assert!(opens_new_window(&req(k.clone()), true), "{k:?}");
            assert!(!opens_new_window(&req(k), false));
        }
        // 何も渡されない起動・右側待ちは、起動中のウィンドウへ
        assert!(!opens_new_window(&LaunchRequest::default(), true));
        assert!(!opens_new_window(&req(LaunchKind::WaitRight), true));
    }

    #[test]
    fn parse_single_file_is_preview() {
        let d = tmpdir("p1");
        let f = d.join("a.md");
        fs::write(&f, "# a").unwrap();
        let r = parse_request(&[f.to_string_lossy().to_string()], &d);
        assert_eq!(r.kind, LaunchKind::Preview);
    }

    #[test]
    fn parse_relative_paths_against_cwd() {
        let d = tmpdir("p2");
        fs::write(d.join("a.md"), "a").unwrap();
        fs::write(d.join("b.md"), "b").unwrap();
        let r = parse_request(&["a.md".into(), "b.md".into()], &d);
        assert_eq!(r.kind, LaunchKind::Compare);
        assert!(r.paths[0].ends_with("a.md") && Path::new(&r.paths[0]).is_absolute());
    }

    #[test]
    fn parse_two_dirs_is_folder_compare() {
        let d = tmpdir("p3");
        fs::create_dir_all(d.join("l")).unwrap();
        fs::create_dir_all(d.join("r")).unwrap();
        let r = parse_request(&["l".into(), "r".into()], &d);
        assert_eq!(r.kind, LaunchKind::FolderCompare);
        let r = parse_request(&["l".into()], &d);
        assert_eq!(r.kind, LaunchKind::OpenFolder);
    }

    #[test]
    fn parse_internal_forms() {
        let d = tmpdir("p4");
        let r = parse_request(&["--wait-right".into(), "x.md".into()], &d);
        assert_eq!(r.kind, LaunchKind::WaitRight);
        let r = parse_request(&["--preview".into(), "x.md".into()], &d);
        assert_eq!(r.kind, LaunchKind::Preview);
        let r = parse_request(&["--pair".into(), "x.md".into(), "y.md".into()], &d);
        assert_eq!(r.kind, LaunchKind::Compare);
        assert_eq!(parse_request(&[], &d), LaunchRequest::default());
        assert_eq!(parse_request(&["--unknown".into()], &d), LaunchRequest::default());
    }

    #[test]
    fn resolve_uses_selected_left() {
        let (a, used) = resolve_compare(&["B".into()], Some("A".into()));
        assert_eq!(a, vec!["--pair", "A", "B"]);
        assert!(used);
        let (a, used) = resolve_compare(&["B".into()], None);
        assert_eq!(a, vec!["--wait-right", "B"]);
        assert!(!used);
        // 同じファイルを左右にしない
        let (a, _) = resolve_compare(&["B".into()], Some("B".into()));
        assert_eq!(a, vec!["--wait-right", "B"]);
        // 複数選択が優先
        let (a, used) = resolve_compare(&["X".into(), "Y".into()], Some("A".into()));
        assert_eq!(a, vec!["--pair", "X", "Y"]);
        assert!(!used);
    }

    #[test]
    fn selected_left_roundtrip() {
        let d = tmpdir("sel");
        let f = d.join("sel.txt");
        assert_eq!(read_selected_left(&f), None);
        store_selected_left(&f, "C:\\docs\\a.md").unwrap();
        assert_eq!(read_selected_left(&f).as_deref(), Some("C:\\docs\\a.md"));
        clear_selected_left(&f);
        assert_eq!(read_selected_left(&f), None);
    }

    #[test]
    fn queue_aggregates_concurrent_requests() {
        let d = tmpdir("queue");
        let q = d.join("q.txt");
        let l = d.join("q.lock");
        // 他プロセスの要求が先に入っているケースを模擬
        fs::write(&q, format!("{}\t{}\t{}\n", 999_999u32, now_ms(), "C:\\first.md")).unwrap();
        let out = enqueue_and_resolve(&q, &l, "C:\\second.md", Duration::from_millis(10));
        assert_eq!(out, QueueOutcome::Follower);

        let _ = fs::remove_file(&q);
        let out = enqueue_and_resolve(&q, &l, "C:\\only.md", Duration::from_millis(10));
        assert_eq!(out, QueueOutcome::Leader(vec!["C:\\only.md".into()]));
        assert!(!q.exists(), "代表プロセスはキューを消去する");
    }

    #[test]
    fn queue_leader_collects_followers() {
        let d = tmpdir("queue2");
        let q = d.join("q.txt");
        let l = d.join("q.lock");
        let q2 = q.clone();
        // 自分が先頭、後から別プロセスが追加
        let handle = std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(30));
            let mut f = OpenOptions::new().create(true).append(true).open(&q2).unwrap();
            writeln!(f, "{}\t{}\t{}", 123_456u32, now_ms(), "C:\\b.md").unwrap();
        });
        let out = enqueue_and_resolve(&q, &l, "C:\\a.md", Duration::from_millis(150));
        handle.join().unwrap();
        assert_eq!(out, QueueOutcome::Leader(vec!["C:\\a.md".into(), "C:\\b.md".into()]));
    }
}
