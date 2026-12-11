//! Git で「ファイル名と、中身から決まる ID」の一覧だけを受け取る（大きなフォルダ比較を数回の通信で済ませる）。
//!
//! - 受け取るのはコミットとフォルダの一覧（tree）だけ。ファイルの中身（blob）と過去の履歴は受け取らない
//!   （`--filter=blob:none --depth=1`）。サーバーが中身の省略に対応していなければ、すぐ止めて使わない
//! - 接続先は承認済みの GitLab だけ（`Approved` が無いと呼べない）。読み取り（fetch）だけで、書き込みはしない
//! - トークンは Git の環境変数で渡す（コマンドライン・設定ファイル・ログに出さない）。送り先も承認済みの GitLab に限る
//! - 保存先は `%LOCALAPPDATA%\EasyMarkdownReview\git`。設定の「サーバーデータ」からいつでも消せる
//! - 使えないとき（Git が無い・権限が無いなど）は理由を返し、呼ぶ側は今までの API の方式で続ける

use super::api::{check_project, is_full_sha, TreeItem};
use super::{Approved, Auth};
use crate::sources::encode_component;
use std::collections::HashMap;
use std::fs;
use std::io::Read;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, TryLockError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// 使える Git の版（環境変数で設定を渡せる 2.31 以降）
const MIN_VERSION: (u32, u32) = (2, 31);
/// 一覧だけならここまで大きくならない。超えたら中身まで届いているとみなして止める
const MAX_RECEIVE: u64 = 300 * 1024 * 1024;
/// Git から何の知らせも無いまま待つ時間
const STALL: Duration = Duration::from_secs(300);
/// 使えなかったプロジェクトを、次に試すまでの時間
const RETRY: Duration = Duration::from_secs(600);

/// 使えなかった理由
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitError {
    /// ［中止］された
    Cancelled,
    /// 使えない（画面に出す短い理由）
    Unusable(String),
}

fn unusable(s: &str) -> GitError {
    GitError::Unusable(s.to_string())
}

// ------------------------------------------------------------------ 保存先
static DIR: OnceLock<PathBuf> = OnceLock::new();
/// 同時に 1 つだけ動かす（比較と削除がぶつからないように）
static LOCK: Mutex<()> = Mutex::new(());
/// 使えなかった接続先とプロジェクト（キー・いつ・理由）
static FAILED: Mutex<Vec<(String, Instant, String)>> = Mutex::new(Vec::new());

/// 保存先を変える（テスト用）
pub fn use_dir(p: PathBuf) {
    let _ = DIR.set(p);
}

fn root() -> PathBuf {
    DIR.get().cloned().unwrap_or_else(|| crate::paths::data_dir().join("git"))
}

fn key_of(approved: &Approved, project: &str) -> String {
    format!("{}|{}", approved.base().as_str().trim_end_matches('/'), project)
}

fn id_of(key: &str) -> String {
    format!("{:016x}", crate::paths::fnv1a64(key))
}

fn valid_id(id: &str) -> bool {
    id.len() == 16 && id.bytes().all(|b| b.is_ascii_digit() || (b'a'..=b'f').contains(&b))
}

// ------------------------------------------------------------------ Git を探す
#[derive(serde::Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct GitStatus {
    pub installed: bool,
    /// 使える版か（古い版では使わない）
    pub usable: bool,
    pub version: String,
    /// 最後に使えなかった理由（無ければ空）
    pub last_error: String,
}

fn candidates() -> Vec<PathBuf> {
    let exe = if cfg!(windows) { "git.exe" } else { "git" };
    let mut v: Vec<PathBuf> = Vec::new();
    if let Some(p) = std::env::var_os("PATH") {
        v.extend(std::env::split_paths(&p).filter(|d| d.is_absolute()).map(|d| d.join(exe)));
    }
    // アプリの起動後に Git を入れた場合は PATH が古いままなので、決まった場所も探す
    for k in ["ProgramW6432", "ProgramFiles", "ProgramFiles(x86)"] {
        if let Some(d) = std::env::var_os(k) {
            v.push(PathBuf::from(d).join("Git").join("cmd").join(exe));
        }
    }
    if let Some(d) = std::env::var_os("LOCALAPPDATA") {
        v.push(PathBuf::from(d).join("Programs").join("Git").join("cmd").join(exe));
    }
    #[cfg(windows)]
    for hive in [winreg::enums::HKEY_LOCAL_MACHINE, winreg::enums::HKEY_CURRENT_USER] {
        if let Ok(d) = winreg::RegKey::predef(hive).open_subkey("SOFTWARE\\GitForWindows").and_then(|k| k.get_value::<String, _>("InstallPath")) {
            v.push(PathBuf::from(d).join("cmd").join(exe));
        }
    }
    v
}

fn find_git() -> Option<PathBuf> {
    candidates().into_iter().find(|p| p.is_file())
}

fn parse_version(s: &str) -> Option<(u32, u32)> {
    let v = s.trim().strip_prefix("git version ")?;
    let mut it = v.split('.').map(|x| x.parse::<u32>().ok());
    Some((it.next()??, it.next()??))
}

fn version_of(git: &Path) -> Option<String> {
    let out = hidden(Command::new(git)).arg("--version").stdin(Stdio::null()).output().ok()?;
    let s = String::from_utf8_lossy(&out.stdout).trim().to_string();
    parse_version(&s).map(|_| s)
}

fn usable_version(v: Option<&str>) -> bool {
    v.and_then(parse_version).is_some_and(|v| v >= MIN_VERSION)
}

pub fn status() -> GitStatus {
    let version = find_git().and_then(|g| version_of(&g));
    let last_error = FAILED.lock().unwrap_or_else(|e| e.into_inner()).last().map(|f| f.2.clone()).unwrap_or_default();
    GitStatus {
        installed: version.is_some(),
        usable: usable_version(version.as_deref()),
        version: version.unwrap_or_default().replace("git version ", ""),
        last_error,
    }
}

/// 使えなかった記録を消して、次の比較でもう一度試す（トークンを変えたとき・［再確認］）
pub fn forget_failures() {
    FAILED.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

// ------------------------------------------------------------------ Git を動かす
/// 黒い画面を出さない
fn hidden(mut c: Command) -> Command {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        c.creation_flags(0x0800_0000);
    }
    c
}

fn base64(data: &[u8]) -> String {
    const T: &[u8; 64] = b"ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    let mut out = String::new();
    for c in data.chunks(3) {
        let n = (c[0] as u32) << 16 | (*c.get(1).unwrap_or(&0) as u32) << 8 | *c.get(2).unwrap_or(&0) as u32;
        for i in 0..4 {
            out.push(if i <= c.len() { T[(n >> (18 - 6 * i)) as usize & 63] as char } else { '=' });
        }
    }
    out
}

/// プロジェクトの取得先。承認した接続先から組み立てる
fn remote_url(approved: &Approved, project: &str) -> Result<String, GitError> {
    let p = check_project(project).map_err(GitError::Unusable)?;
    // 番号の指定では取得先を作れない
    if !p.contains('/') {
        return Err(unusable("プロジェクトが名前で指定されていない"));
    }
    let path = p.split('/').map(encode_component).collect::<Vec<_>>().join("/");
    Ok(format!("{}/{}.git", approved.base().as_str().trim_end_matches('/'), path))
}

/// 通信するときだけ渡す設定（トークンを含むので環境変数で渡す）
fn net_config(approved: &Approved, auth: &Auth) -> Vec<(String, String)> {
    let token = match auth {
        Auth::Token(t) => t,
        Auth::Bearer { access, .. } => access,
    };
    let base = approved.base().as_str().trim_end_matches('/');
    vec![
        // 承認した GitLab へ送るときだけトークンを付ける
        (format!("http.{}/.extraHeader", base), format!("Authorization: Basic {}", base64(format!("oauth2:{}", token).as_bytes()))),
        // PC に保存された別の Git のログインは使わない・入力画面も出さない
        ("credential.helper".into(), String::new()),
        // 別の場所への転送に従わない
        ("http.followRedirects".into(), "false".into()),
        // 証明書は、アプリの通信と同じく Windows の証明書で確かめる
        ("http.sslVerify".into(), "true".into()),
        ("http.sslBackend".into(), "schannel".into()),
        ("http.schannelCheckRevoke".into(), "false".into()),
        ("protocol.allow".into(), "never".into()),
        (format!("protocol.{}.allow", approved.base().scheme()), "always".into()),
    ]
}

/// PC の中だけで動かすときの設定（足りないものがあっても通信させない）
fn local_config() -> Vec<(String, String)> {
    vec![("protocol.allow".into(), "never".into())]
}

fn command(git: &Path, dir: &Path, config: &[(String, String)]) -> Command {
    let mut c = hidden(Command::new(git));
    // PC の Git の環境変数（別のリポジトリを指す・通信内容を記録するなど）に左右されない
    for (k, _) in std::env::vars_os() {
        if k.to_string_lossy().to_ascii_uppercase().starts_with("GIT_") {
            c.env_remove(&k);
        }
    }
    let common = [("core.hooksPath", "/dev/null"), ("gc.auto", "0"), ("maintenance.auto", "false"), ("fetch.recurseSubmodules", "false"), ("core.longpaths", "true")];
    let all: Vec<(&str, &str)> = common.into_iter().chain(config.iter().map(|(k, v)| (k.as_str(), v.as_str()))).collect();
    c.env("GIT_CONFIG_COUNT", all.len().to_string());
    for (i, (k, v)) in all.iter().enumerate() {
        c.env(format!("GIT_CONFIG_KEY_{}", i), k).env(format!("GIT_CONFIG_VALUE_{}", i), v);
    }
    c.env("GIT_TERMINAL_PROMPT", "0").env("GCM_INTERACTIVE", "never").env("LC_ALL", "C");
    c.current_dir(dir).arg("--git-dir").arg(dir).stdin(Stdio::null());
    c
}

/// Git と、Git が起動した通信用のプログラムをまとめて止める入れもの（捨てると全部止まる）
struct Running {
    child: Child,
    #[cfg(windows)]
    job: Option<windows::Win32::Foundation::HANDLE>,
}

impl Running {
    fn spawn(mut c: Command) -> std::io::Result<Running> {
        let child = c.spawn()?;
        #[cfg(windows)]
        let job = job_for(&child);
        Ok(Running {
            child,
            #[cfg(windows)]
            job,
        })
    }
}

impl Drop for Running {
    fn drop(&mut self) {
        #[cfg(windows)]
        if let Some(j) = self.job.take() {
            unsafe {
                let _ = windows::Win32::System::JobObjects::TerminateJobObject(j, 1);
                let _ = windows::Win32::Foundation::CloseHandle(j);
            }
        }
        let _ = self.child.kill();
        let _ = self.child.wait();
    }
}

#[cfg(windows)]
fn job_for(child: &Child) -> Option<windows::Win32::Foundation::HANDLE> {
    use std::os::windows::io::AsRawHandle;
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{CloseHandle, HANDLE};
    use windows::Win32::System::JobObjects::*;
    unsafe {
        let job = CreateJobObjectW(None, PCWSTR::null()).ok()?;
        let mut info = JOBOBJECT_EXTENDED_LIMIT_INFORMATION::default();
        // アプリが途中で終わっても Git を残さない
        info.BasicLimitInformation.LimitFlags = JOB_OBJECT_LIMIT_KILL_ON_JOB_CLOSE;
        let size = std::mem::size_of_val(&info) as u32;
        let ok = SetInformationJobObject(job, JobObjectExtendedLimitInformation, &info as *const _ as *const _, size).is_ok()
            && AssignProcessToJobObject(job, HANDLE(child.as_raw_handle())).is_ok();
        if !ok {
            let _ = CloseHandle(job);
            return None;
        }
        Some(job)
    }
}

/// PC の中だけの Git の処理
fn local(git: &Path, dir: &Path, args: &[&str]) -> Result<Vec<u8>, String> {
    let out = command(git, dir, &local_config()).args(args).output().map_err(|e| e.to_string())?;
    if out.status.success() {
        Ok(out.stdout)
    } else {
        Err(String::from_utf8_lossy(&out.stderr).trim().to_string())
    }
}

/// Git の進み具合の 1 行から、受け取った割合を読む
fn percent(line: &str) -> Option<u64> {
    line.split("Receiving objects:").nth(1)?.split('%').next()?.trim().parse().ok()
}

/// Git のエラーから、画面に出す短い理由を決める
fn reason(err: &str) -> &'static str {
    let e = err.to_ascii_lowercase();
    let has = |words: &[&str]| words.iter().any(|s| e.contains(s));
    if has(&["authentication failed", "could not read username", "could not read password", "error: 401", "error: 403", "access denied", "not authorized"]) {
        "トークンに read_repository の権限なし"
    } else if has(&["ssl", "certificate", "schannel"]) {
        "証明書を確認できない"
    } else if has(&["could not resolve", "failed to connect", "timed out", "connection", "proxy", "error: 407"]) {
        "Git で GitLab に接続できない"
    } else {
        "Git で受け取れない"
    }
}

/// 一覧を受け取る（refs/emr/<ハッシュ> に記録）
fn fetch(git: &Path, dir: &Path, approved: &Approved, auth: &Auth, shas: &[&str], cancelled: &dyn Fn() -> bool, progress: &dyn Fn(Option<u64>)) -> Result<(), GitError> {
    let mut c = command(git, dir, &net_config(approved, auth));
    c.args(["fetch", "--filter=blob:none", "--depth=1", "--no-tags", "--no-write-fetch-head", "--progress", "origin"]);
    for s in shas {
        c.arg(format!("+{}:refs/emr/{}", s, s));
    }
    c.stdout(Stdio::null()).stderr(Stdio::piped());
    let mut run = Running::spawn(c).map_err(|e| GitError::Unusable(format!("Git を起動できない（{}）", e)))?;
    let mut err = run.child.stderr.take().ok_or_else(|| unusable("Git を起動できない"))?;
    let (tx, rx) = std::sync::mpsc::channel::<Vec<u8>>();
    std::thread::spawn(move || {
        let mut buf = [0u8; 4096];
        while let Ok(n) = err.read(&mut buf) {
            if n == 0 || tx.send(buf[..n].to_vec()).is_err() {
                break;
            }
        }
    });
    let before = size_of(dir);
    let (mut text, mut heard, mut sized) = (String::new(), Instant::now(), Instant::now());
    loop {
        if cancelled() {
            return Err(GitError::Cancelled);
        }
        match rx.recv_timeout(Duration::from_millis(50)) {
            Ok(b) => {
                heard = Instant::now();
                text.push_str(&String::from_utf8_lossy(&b));
                if text.contains("filtering not recognized") {
                    return Err(unusable("GitLab が中身の省略に未対応"));
                }
                progress(text.rsplit(['\r', '\n']).find_map(percent));
                // 進み具合の表示だけが溜まらないようにする
                if text.len() > 64 * 1024 {
                    text = text.chars().skip(text.chars().count() - 4096).collect();
                }
            }
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
        }
        if heard.elapsed() > STALL {
            return Err(unusable("GitLab から応答なし"));
        }
        if sized.elapsed() > Duration::from_secs(2) {
            sized = Instant::now();
            if size_of(dir).saturating_sub(before) > MAX_RECEIVE {
                return Err(unusable("受け取る量が多すぎる"));
            }
        }
    }
    let st = run.child.wait().map_err(|e| GitError::Unusable(e.to_string()))?;
    if st.success() {
        return Ok(());
    }
    let msg = text.split(['\r', '\n']).filter(|l| l.contains("fatal") || l.contains("error") || l.contains("remote:")).collect::<Vec<_>>().join(" / ");
    crate::applog::error("Git での一覧の受け取り", &msg);
    Err(unusable(reason(&msg)))
}

// ------------------------------------------------------------------ 一覧
/// 1 つのコミットの一覧（フォルダ → 直下の項目）
pub type Listing = Arc<HashMap<String, Vec<TreeItem>>>;

fn parse_listing(raw: &[u8], max: usize) -> Result<HashMap<String, Vec<TreeItem>>, GitError> {
    let mut map: HashMap<String, Vec<TreeItem>> = HashMap::new();
    let mut n = 0usize;
    for rec in raw.split(|b| *b == 0).filter(|r| !r.is_empty()) {
        let rec = String::from_utf8_lossy(rec);
        let (head, path) = rec.split_once('\t').ok_or_else(|| unusable("一覧を読めない"))?;
        let mut h = head.split(' ');
        let (_mode, kind, id) = (h.next(), h.next().unwrap_or(""), h.next().unwrap_or(""));
        let (dir, name) = path.rsplit_once('/').unwrap_or(("", path));
        n += 1;
        if n > max {
            return Err(unusable("ファイルが多すぎる"));
        }
        map.entry(dir.to_string()).or_default().push(TreeItem { name: name.to_string(), path: path.to_string(), kind: kind.to_string(), id: id.to_string() });
    }
    Ok(map)
}

fn lock(cancelled: &dyn Fn() -> bool) -> Result<MutexGuard<'static, ()>, GitError> {
    loop {
        match LOCK.try_lock() {
            Ok(g) => return Ok(g),
            Err(TryLockError::Poisoned(e)) => return Ok(e.into_inner()),
            Err(TryLockError::WouldBlock) => {}
        }
        if cancelled() {
            return Err(GitError::Cancelled);
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

/// コミット shas の一覧を用意する。すでに受け取ったコミットは通信しない。
/// turn：通信の直前に呼び、通信が終わるまで持つ（同じ GitLab への要求を 1 つずつにする）
pub fn listings<T>(
    approved: &Approved,
    auth: &Auth,
    project: &str,
    shas: &[&str],
    turn: impl FnOnce() -> T,
    cancelled: &dyn Fn() -> bool,
    progress: &dyn Fn(Option<u64>),
) -> Result<HashMap<String, Listing>, GitError> {
    let project = check_project(project).map_err(GitError::Unusable)?;
    let key = key_of(approved, project);
    if let Some(f) = FAILED.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|f| f.0 == key && f.1.elapsed() < RETRY) {
        return Err(GitError::Unusable(f.2.clone()));
    }
    let r = collect(approved, auth, project, &key, shas, turn, cancelled, progress);
    let mut failed = FAILED.lock().unwrap_or_else(|e| e.into_inner());
    failed.retain(|f| f.0 != key);
    if let Err(GitError::Unusable(why)) = &r {
        // ID・パスワードのログインは期限切れのこともあるので、覚えずに次も試す
        if matches!(auth, Auth::Token(_)) {
            failed.push((key, Instant::now(), why.clone()));
        }
    }
    r
}

#[allow(clippy::too_many_arguments)]
fn collect<T>(
    approved: &Approved,
    auth: &Auth,
    project: &str,
    key: &str,
    shas: &[&str],
    turn: impl FnOnce() -> T,
    cancelled: &dyn Fn() -> bool,
    progress: &dyn Fn(Option<u64>),
) -> Result<HashMap<String, Listing>, GitError> {
    if shas.iter().any(|s| !is_full_sha(s)) {
        return Err(unusable("コミットの指定が正しくない"));
    }
    let git = find_git().ok_or_else(|| unusable("Git が入っていない"))?;
    if !usable_version(version_of(&git).as_deref()) {
        return Err(unusable("Git が古い"));
    }
    let url = remote_url(approved, project)?;
    let _g = lock(cancelled)?;
    let dir = root().join(id_of(key));
    let r = read_all(&git, &dir, &url, approved, auth, project, shas, turn, cancelled, progress);
    // 失敗したときは、壊れた・余計なものを残さない（次は最初から受け取り直す）
    if matches!(&r, Err(GitError::Unusable(_))) {
        let _ = remove_tree(&dir);
    }
    r
}

#[allow(clippy::too_many_arguments)]
fn read_all<T>(
    git: &Path,
    dir: &Path,
    url: &str,
    approved: &Approved,
    auth: &Auth,
    project: &str,
    shas: &[&str],
    turn: impl FnOnce() -> T,
    cancelled: &dyn Fn() -> bool,
    progress: &dyn Fn(Option<u64>),
) -> Result<HashMap<String, Listing>, GitError> {
    prepare(git, dir, url, project).map_err(|e| {
        crate::applog::error("Git の保存先", &e);
        unusable("Git の保存先を作れない")
    })?;
    let have = |s: &str| local(git, dir, &["rev-parse", "-q", "--verify", &format!("refs/emr/{}^{{tree}}", s)]).is_ok();
    let missing: Vec<&str> = shas.iter().copied().filter(|s| !have(s)).collect();
    if !missing.is_empty() {
        let _t = turn();
        progress(None);
        fetch(git, dir, approved, auth, &missing, cancelled, progress)?;
    }
    let mut out = HashMap::new();
    for s in shas {
        if cancelled() {
            return Err(GitError::Cancelled);
        }
        let raw = local(git, dir, &["ls-tree", "-r", "-t", "-z", "--full-tree", s]).map_err(|e| {
            crate::applog::error("Git の一覧", &e);
            unusable("Git の一覧を読めない")
        })?;
        out.insert(s.to_string(), Arc::new(parse_listing(&raw, crate::limits::max_list_items())?));
    }
    Ok(out)
}

/// 保存先を用意する。前に途中で止めたときの残りも片付ける
fn prepare(git: &Path, dir: &Path, url: &str, project: &str) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    if !dir.join("HEAD").is_file() {
        local(git, dir, &["init", "-q", "--bare"])?;
        local(git, dir, &["config", "remote.origin.url", url])?;
    }
    for f in walk(dir) {
        let n = f.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        if n.ends_with(".lock") || n.starts_with("tmp_") {
            remove_file(&f);
        }
    }
    // 一覧に出す名前と、最後に使った時刻
    fs::write(dir.join("emr.txt"), project).map_err(|e| e.to_string())
}

// ------------------------------------------------------------------ 大きさ・削除
fn walk(dir: &Path) -> Vec<PathBuf> {
    let mut out = Vec::new();
    let mut todo = vec![dir.to_path_buf()];
    while let Some(d) = todo.pop() {
        let Ok(rd) = fs::read_dir(&d) else { continue };
        for e in rd.flatten() {
            match e.file_type() {
                Ok(t) if t.is_dir() => todo.push(e.path()),
                Ok(t) if t.is_file() => out.push(e.path()),
                _ => {}
            }
        }
    }
    out
}

fn size_of(dir: &Path) -> u64 {
    walk(dir).iter().filter_map(|p| fs::metadata(p).ok()).map(|m| m.len()).sum()
}

/// Git のファイルは読み取り専用なので、外してから消す
fn remove_file(p: &Path) {
    if let Ok(m) = fs::metadata(p) {
        let mut perm = m.permissions();
        if perm.readonly() {
            #[allow(clippy::permissions_set_readonly_false)]
            perm.set_readonly(false);
            let _ = fs::set_permissions(p, perm);
        }
    }
    let _ = fs::remove_file(p);
}

fn remove_tree(dir: &Path) -> Result<(), String> {
    for f in walk(dir) {
        remove_file(&f);
    }
    match fs::remove_dir_all(dir) {
        Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
        _ => Ok(()),
    }
}

#[derive(serde::Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Stored {
    pub id: String,
    pub project: String,
    pub bytes: u64,
    /// 最後に使った時刻（1970 年からのミリ秒）
    pub used: u64,
}

/// 受け取ったデータの一覧（新しく使った順）
pub fn stored() -> Vec<Stored> {
    let Ok(rd) = fs::read_dir(root()) else { return Vec::new() };
    let mut v: Vec<Stored> = rd
        .flatten()
        .filter_map(|e| {
            let id = e.file_name().to_string_lossy().to_string();
            if !valid_id(&id) || !e.file_type().ok()?.is_dir() {
                return None;
            }
            let dir = e.path();
            let mark = dir.join("emr.txt");
            let used = fs::metadata(&mark).and_then(|m| m.modified()).unwrap_or(SystemTime::UNIX_EPOCH).duration_since(UNIX_EPOCH).map(|d| d.as_millis() as u64).unwrap_or(0);
            let project = fs::read_to_string(&mark).ok().filter(|s| !s.trim().is_empty()).unwrap_or_else(|| "（不明）".into());
            Some(Stored { id, project, bytes: size_of(&dir), used })
        })
        .collect();
    v.sort_by_key(|s| std::cmp::Reverse(s.used));
    v
}

/// 受け取ったデータを消す（id を指定しなければすべて）。戻り値は消した大きさ
pub fn delete(id: Option<&str>) -> Result<u64, String> {
    let _g = match LOCK.try_lock() {
        Ok(g) => g,
        Err(TryLockError::Poisoned(e)) => e.into_inner(),
        Err(TryLockError::WouldBlock) => return Err("比較中は削除できません（中止してから削除してください）".into()),
    };
    let ids: Vec<String> = match id {
        Some(i) if valid_id(i) => vec![i.to_string()],
        Some(_) => return Err("削除するデータの指定が正しくありません".into()),
        None => stored().into_iter().map(|s| s.id).collect(),
    };
    let mut freed = 0;
    for i in ids {
        let d = root().join(i);
        let n = size_of(&d);
        remove_tree(&d).map_err(|e| format!("削除できませんでした: {}", e))?;
        freed += n;
    }
    Ok(freed)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base64_known_values() {
        for (a, b) in [("", ""), ("f", "Zg=="), ("fo", "Zm8="), ("foo", "Zm9v"), ("oauth2:x", "b2F1dGgyOng=")] {
            assert_eq!(base64(a.as_bytes()), b);
        }
    }

    #[test]
    fn versions_and_progress() {
        assert_eq!(parse_version("git version 2.41.0.windows.3"), Some((2, 41)));
        assert_eq!(parse_version("not git"), None);
        assert!(!usable_version(Some("git version 2.30.1")) && usable_version(Some("git version 2.31.0")));
        assert_eq!(percent("Receiving objects:  45% (450/1000), 1.20 MiB"), Some(45));
        assert_eq!(percent("remote: Counting objects: 100%"), None);
    }

    #[test]
    fn reasons_are_short() {
        assert!(reason("fatal: Authentication failed for 'x'").contains("read_repository"));
        assert!(reason("The requested URL returned error: 403").contains("read_repository"));
        assert!(reason("SSL certificate problem").contains("証明書"));
        assert!(reason("Could not resolve host: x").contains("接続"));
    }

    #[test]
    fn listing_is_grouped_by_folder() {
        let raw = "100644 blob aa\tREADME.md\0040000 tree bb\t資料\0100644 blob cc\t資料/a b.md\0";
        let m = parse_listing(raw.as_bytes(), 10).unwrap();
        assert_eq!(m[""].iter().map(|i| (i.name.as_str(), i.kind.as_str(), i.id.as_str())).collect::<Vec<_>>(), vec![("README.md", "blob", "aa"), ("資料", "tree", "bb")]);
        assert_eq!(m["資料"][0].path, "資料/a b.md");
        assert!(parse_listing(b"100644 blob aa\ta\x00100644 blob bb\tb\x00", 1).is_err());
    }

    #[test]
    fn delete_rejects_paths() {
        for bad in ["..", "../x", "", "C:", "0123456789abcdeg", "0123456789ABCDEF"] {
            assert!(delete(Some(bad)).is_err(), "{bad}");
        }
    }
}
