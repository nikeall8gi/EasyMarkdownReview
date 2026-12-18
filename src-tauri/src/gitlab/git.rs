//! GitLab の API の代わりに Git で受け取る（API より速く、サーバーの負担も小さい）。
//!
//! - フォルダ：コミットとフォルダの一覧（tree）だけを受け取る（`--filter=blob:none --depth=1`）。
//!   一度受け取れば、どのフォルダも通信せずに読める。サーバーが中身の省略に対応していなければ、すぐ止めて使わない
//! - ファイルの中身：開くファイルの分だけ、ID を指定して受け取る
//! - ブランチ・タグ：`ls-remote --heads`・`--tags` で名前とコミットだけを聞く（MR などのほかの参照は受け取らない）
//! - ブランチの流れ：コミットだけを、見る数だけ受け取る（`--filter=tree:0 --depth=N`）。フォルダとは別の保存先に置く
//! - 接続先は承認済みの GitLab だけ（`Approved` が無いと呼べない）。読み取り（fetch）だけで、書き込みはしない
//! - トークンは Git の環境変数で渡す（コマンドライン・設定ファイル・ログに出さない）。送り先も承認済みの GitLab に限る
//! - 保存先は `%LOCALAPPDATA%\EasyMarkdownReview\git`。設定の「サーバーデータ」からいつでも消せる
//! - 使えないとき（Git が無い・権限が無いなど）は理由を返し、呼ぶ側は今までの API の方式で続ける

use super::api::{check_project, is_full_sha, ApiError, Commit, TreeItem, CANCELLED};
use super::{Approved, Auth};
use crate::sources::encode_component;
use std::fs;
use std::io::{BufRead, BufReader, Read, Write};
use std::path::{Path, PathBuf};
use std::process::{Child, ChildStdin, ChildStdout, Command, Stdio};
use std::collections::{HashMap, HashSet};
use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, MutexGuard, OnceLock, RwLock, TryLockError};
use std::time::{Duration, Instant, SystemTime, UNIX_EPOCH};

/// 使える Git の版（環境変数で設定を渡せて、利用者の設定ファイルを読ませない GIT_CONFIG_GLOBAL がある 2.32 以降）
const MIN_VERSION: (u32, u32) = (2, 32);
/// 一覧だけならここまで大きくならない。超えたら中身まで届いているとみなして止める
const MAX_RECEIVE: u64 = 300 * 1024 * 1024;
/// Git から何の知らせも無いまま待つ時間（通信が細ったときは、Git 自身が http.lowSpeedTime で先にやめる）
const STALL: Duration = Duration::from_secs(120);
/// 受け取りが 1 秒あたりこのバイト数を下回ったまま LOW_SPEED_SECS 秒続いたら、Git がやめる
const LOW_SPEED_BYTES: u32 = 1000;
const LOW_SPEED_SECS: u32 = 60;
/// 1 回の先読みで受け取る量の上限（大きな MR で PC の空きを使い切らない）
const PREFETCH_BUDGET: u64 = 512 * 1024 * 1024;
/// 受け取ったデータ（保存先すべて）の合計の上限。超えたら、長く使っていないものから消す
fn store_max() -> u64 {
    if crate::limits::large() { 8 * 1024 * 1024 * 1024 } else { 2 * 1024 * 1024 * 1024 }
}
/// 合計の大きさを確かめる間隔（保存先をすべて数えるので、毎回はしない）
const TRIM_EVERY: Duration = Duration::from_secs(600);
/// 使えなかったプロジェクトを、次に試すまでの時間
const RETRY: Duration = Duration::from_secs(600);

/// 使えなかった理由
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum GitError {
    /// ［中止］された
    Cancelled,
    /// 使えない（画面に出す短い理由）。呼ぶ側は API の方式で続ける
    Unusable(String),
    /// 続けられない（画面に出す文）。API の方式にも戻らない
    Failed(String),
}

impl From<ApiError> for GitError {
    fn from(e: ApiError) -> Self {
        if e.message == CANCELLED { GitError::Cancelled } else { GitError::Failed(e.message) }
    }
}

/// 受け取る量が上限を超えたときの理由
const TOO_MUCH: &str = "受け取る量が多すぎる";
/// 歴史（コミットメッセージ用）の受け取りで、量が上限を超えたとき
const HISTORY_TOO_BIG: &str = "歴史が大きすぎてコミットメッセージを出せない";

fn unusable(s: &str) -> GitError {
    GitError::Unusable(s.to_string())
}

// ------------------------------------------------------------------ 保存先
static DIR: OnceLock<PathBuf> = OnceLock::new();
/// Git の操作どうしは同時に動かしてよい（数の制約なし）。削除だけは、動いている操作が無いときに行う
static USE: RwLock<()> = RwLock::new(());
/// 保存先（プロジェクト）ごとの状態。受け取り（fetch）は同じ保存先へ同時に書けないので、そこだけ順番にする
#[derive(Default)]
struct Repo {
    /// この保存先を使っている操作の数
    users: Mutex<usize>,
    /// 保存先の用意と受け取りの間だけ持つ
    write: Mutex<()>,
    /// 画面で選んだファイルを受け取っている数（その間、先読みは次を受け取らずに待つ）
    urgent: AtomicUsize,
    /// 先読み以外で受け取った中身の ID（先読みは飛ばす）
    fetched: Mutex<HashSet<String>>,
    /// 動かしたままの Git（中身を読むたびに Git を起動しない）
    batch: Mutex<Option<Batch>>,
}

/// 保存先ごとに動かしたままの Git（cat-file --batch）。ファイルを読むたびに Git を起動すると、
/// 起動だけで 1 回 0.5〜1.5 秒かかる PC がある（ウイルス対策の検査など）ので、1 つを使い回す。
/// 後から受け取った中身も、見つからないときに Git が探し直すので読める
struct Batch {
    stdin: ChildStdin,
    out: BufReader<ChildStdout>,
    _run: Running,
}
// Running は Windows のジョブのハンドルを持つだけ（捨てるときに閉じる）なので、別のスレッドで使ってよい
unsafe impl Send for Batch {}

/// 読んだ結果
enum Obj {
    Found(Vec<u8>),
    TooBig,
    Missing,
}

impl Batch {
    fn spawn(git: &Path, dir: &Path) -> std::io::Result<Batch> {
        let mut c = local_command(git, dir);
        c.args(["cat-file", "--batch"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        let mut run = Running::spawn(c)?;
        let (Some(stdin), Some(out)) = (run.child.stdin.take(), run.child.stdout.take()) else {
            return Err(std::io::Error::other("Git を起動できない"));
        };
        Ok(Batch { stdin, out: BufReader::with_capacity(256 * 1024, out), _run: run })
    }

    /// spec（ID など）の中身。kind の種類でなければ Missing。max バイトを超えるときは読み捨てて TooBig
    fn get(&mut self, spec: &str, kind: &str, max: u64) -> std::io::Result<Obj> {
        self.stdin.write_all(format!("{}\n", spec).as_bytes())?;
        self.stdin.flush()?;
        let mut head = String::new();
        if self.out.read_line(&mut head)? == 0 {
            return Err(std::io::Error::new(std::io::ErrorKind::UnexpectedEof, "Git が止まった"));
        }
        let mut h = head.trim_end().split(' ');
        let (_, k, size) = (h.next(), h.next(), h.next());
        let Some(size) = size.and_then(|n| n.parse::<u64>().ok()) else { return Ok(Obj::Missing) }; // missing・ambiguous
        // 中身のあとに改行が 1 つ付く
        if size > max || k != Some(kind) {
            std::io::copy(&mut (&mut self.out).take(size + 1), &mut std::io::sink())?;
            return Ok(if k == Some(kind) { Obj::TooBig } else { Obj::Missing });
        }
        let mut body = vec![0u8; size as usize + 1];
        self.out.read_exact(&mut body)?;
        body.truncate(size as usize);
        Ok(Obj::Found(body))
    }
}

/// 動かしたままの Git をすべて止める（保存先を消す前に。開いたままのファイルは Windows では消せない）
fn stop_batches() {
    for (_, r) in REPOS.lock().unwrap_or_else(|e| e.into_inner()).iter() {
        *r.batch.lock().unwrap_or_else(|e| e.into_inner()) = None;
    }
}

/// 画面で選んだファイルを受け取っている間の印（捨てると先読みを再開する）
struct Urgent<'a>(&'a AtomicUsize);
impl<'a> Urgent<'a> {
    fn new(n: &'a AtomicUsize) -> Self {
        n.fetch_add(1, Ordering::SeqCst);
        Urgent(n)
    }
}
impl Drop for Urgent<'_> {
    fn drop(&mut self) {
        self.0.fetch_sub(1, Ordering::SeqCst);
    }
}
static REPOS: Mutex<Vec<(String, Arc<Repo>)>> = Mutex::new(Vec::new());

/// 保存先を使う間の印。捨てると使っている数を減らす
struct Using(Arc<Repo>);

impl Using {
    fn new(key: &str) -> Using {
        let repo = {
            let mut v = REPOS.lock().unwrap_or_else(|e| e.into_inner());
            match v.iter().find(|(k, _)| k == key) {
                Some((_, r)) => r.clone(),
                None => {
                    let r = Arc::new(Repo::default());
                    v.push((key.to_string(), r.clone()));
                    r
                }
            }
        };
        *repo.users.lock().unwrap_or_else(|e| e.into_inner()) += 1;
        Using(repo)
    }
    /// ほかの操作がこの保存先を使っていないか
    fn alone(&self) -> bool {
        *self.0.users.lock().unwrap_or_else(|e| e.into_inner()) <= 1
    }
}

impl Drop for Using {
    fn drop(&mut self) {
        let mut n = self.0.users.lock().unwrap_or_else(|e| e.into_inner());
        *n = n.saturating_sub(1);
    }
}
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
    let mut v = vec![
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
        // 通信が細ったまま止まったら、長く待たずにやめる
        ("http.lowSpeedLimit".into(), LOW_SPEED_BYTES.to_string()),
        ("http.lowSpeedTime".into(), LOW_SPEED_SECS.to_string()),
    ];
    // 利用者の Git の設定は読まないので、プロキシはアプリの通信と同じ経路を渡す（分かっているときだけ。空なら直接）
    if let Some(p) = super::http::git_proxy(approved.base()) {
        v.push(("http.proxy".into(), p));
    }
    v
}

/// PC の中だけで動かすときの設定（足りないものがあっても通信させない）
fn local_config() -> Vec<(String, String)> {
    vec![("protocol.allow".into(), "never".into())]
}

/// PC の中だけで動かす Git（無い中身を取りに行かない。Git 2.45 より前は protocol.allow=never で止まる）
fn local_command(git: &Path, dir: &Path) -> Command {
    let mut c = command(git, dir, &local_config());
    c.env("GIT_NO_LAZY_FETCH", "1");
    c
}

fn command(git: &Path, dir: &Path, config: &[(String, String)]) -> Command {
    let mut c = hidden(Command::new(git));
    // PC の Git の環境変数（別のリポジトリを指す・通信内容を記録するなど）に左右されない
    for (k, _) in std::env::vars_os() {
        if k.to_string_lossy().to_ascii_uppercase().starts_with("GIT_") {
            c.env_remove(&k);
        }
    }
    // 利用者・PC 全体の Git の設定（gitconfig）も読まない。insteadOf で承認していない接続先へ行ったり、
    // sslVerify = false で証明書を確かめなかったりしないように
    c.env("GIT_CONFIG_NOSYSTEM", "1").env("GIT_CONFIG_GLOBAL", if cfg!(windows) { "NUL" } else { "/dev/null" });
    let common = [("core.hooksPath", "/dev/null"), ("gc.auto", "0"), ("maintenance.auto", "false"), ("fetch.recurseSubmodules", "false"), ("core.longpaths", "true")];
    let all: Vec<(&str, &str)> = common.into_iter().chain(config.iter().map(|(k, v)| (k.as_str(), v.as_str()))).collect();
    c.env("GIT_CONFIG_COUNT", all.len().to_string());
    for (i, (k, v)) in all.iter().enumerate() {
        c.env(format!("GIT_CONFIG_KEY_{}", i), k).env(format!("GIT_CONFIG_VALUE_{}", i), v);
    }
    c.env("GIT_TERMINAL_PROMPT", "0").env("GCM_INTERACTIVE", "never").env("LC_ALL", "C");
    // パス（-- の後ろ）の [ * ? をパターンにしない（[最新]設計書.md などで、ほかのファイルのコミットまで拾わない）
    c.env("GIT_LITERAL_PATHSPECS", "1");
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
    let out = local_command(git, dir).args(args).output().map_err(|e| e.to_string())?;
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

/// GitLab と通信する。GitLab が混んでいる（429・503）と答えたら、アプリ全体で少し止めてから送り直す
/// （API と同じ待ち。止めている間は送らない）。once：1 回分。混んでいたら引数を true にする
fn polite<T>(q: &Request, mut once: impl FnMut(&mut bool) -> Result<T, GitError>) -> Result<T, GitError> {
    let base = q.approved.base().as_str();
    let mut tries = 0;
    loop {
        super::busy::wait(base, q.cancelled, &|_| (q.progress)(None)).map_err(|w| match w {
            super::busy::Waited::Cancelled => GitError::Cancelled,
            super::busy::Waited::TooLong(d) => GitError::Failed(super::busy::message(d)),
        })?;
        let mut busy = false;
        match once(&mut busy) {
            Err(_) if busy => {
                // Git は待つ長さの指示を教えてくれないので、決まった長さだけ止める
                let d = super::busy::delay(None, tries);
                super::busy::pause(base, d);
                if tries >= super::busy::RETRIES {
                    // API に切り替えると、混んでいるサーバーにさらに送ることになるので、ここで止める
                    return Err(GitError::Failed(super::busy::message(d)));
                }
                tries += 1;
            }
            r => return r,
        }
    }
}

/// GitLab から受け取る。args：受け取り方と「origin 受け取るもの…」。extra：通信の設定に足すもの
fn fetch(git: &Path, dir: &Path, q: &Request, extra: &[(String, String)], args: &[String]) -> Result<(), GitError> {
    fetch_with(git, dir, q, extra, args, MAX_RECEIVE)
}

/// fetch と同じ。cap：受け取る量の上限（u64::MAX なら量を調べない。ファイルの中身を ID で指定して受け取るとき）
fn fetch_with(git: &Path, dir: &Path, q: &Request, extra: &[(String, String)], args: &[String], cap: u64) -> Result<(), GitError> {
    polite(q, |busy| fetch_once(git, dir, q, extra, args, cap, busy))
}

fn fetch_once(git: &Path, dir: &Path, q: &Request, extra: &[(String, String)], args: &[String], cap: u64, busy: &mut bool) -> Result<(), GitError> {
    let (cancelled, progress) = (q.cancelled, q.progress);
    let mut config = net_config(q.approved, q.auth);
    config.extend_from_slice(extra);
    let mut c = command(git, dir, &config);
    c.args(["fetch", "--no-tags", "--no-write-fetch-head", "--progress"]).args(args);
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
    let before = if cap == u64::MAX { 0 } else { size_of(dir) };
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
        if cap != u64::MAX && sized.elapsed() > Duration::from_secs(2) {
            sized = Instant::now();
            if size_of(dir).saturating_sub(before) > cap {
                return Err(unusable(TOO_MUCH));
            }
        }
    }
    let st = run.child.wait().map_err(|e| GitError::Unusable(e.to_string()))?;
    if st.success() {
        return Ok(());
    }
    let msg = text.split(['\r', '\n']).filter(|l| l.contains("fatal") || l.contains("error") || l.contains("remote:")).collect::<Vec<_>>().join(" / ");
    crate::applog::error("Git での一覧の受け取り", &msg);
    *busy = super::busy::is_busy_text(&msg);
    Err(unusable(reason(&msg)))
}

/// GitLab に聞いて、答え（標準出力）を受け取る（ls-remote など。中止できる）
fn net_output(git: &Path, dir: &Path, q: &Request, args: &[&str]) -> Result<Vec<u8>, GitError> {
    polite(q, |busy| net_output_once(git, dir, q, args, busy))
}

fn net_output_once(git: &Path, dir: &Path, q: &Request, args: &[&str], busy: &mut bool) -> Result<Vec<u8>, GitError> {
    let mut c = command(git, dir, &net_config(q.approved, q.auth));
    c.args(args).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut run = Running::spawn(c).map_err(|e| GitError::Unusable(format!("Git を起動できない（{}）", e)))?;
    let (Some(mut out), Some(mut err)) = (run.child.stdout.take(), run.child.stderr.take()) else {
        return Err(unusable("Git を起動できない"));
    };
    let out = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = out.read_to_end(&mut b);
        b
    });
    let err = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = err.read_to_end(&mut b);
        b
    });
    let t0 = Instant::now();
    loop {
        if (q.cancelled)() {
            return Err(GitError::Cancelled);
        }
        if let Some(st) = run.child.try_wait().map_err(|e| GitError::Unusable(e.to_string()))? {
            let (out, err) = (out.join().unwrap_or_default(), err.join().unwrap_or_default());
            if st.success() {
                return Ok(out);
            }
            let msg = String::from_utf8_lossy(&err).trim().to_string();
            crate::applog::error("Git での確認", &msg);
            *busy = super::busy::is_busy_text(&msg);
            return Err(unusable(reason(&msg)));
        }
        if t0.elapsed() > STALL {
            return Err(unusable("GitLab から応答なし"));
        }
        std::thread::sleep(Duration::from_millis(30));
    }
}

// ------------------------------------------------------------------ 一覧
/// 保存先へ書く番を待つ（待っている間も中止できる）
fn lock<'a>(m: &'a Mutex<()>, cancelled: &dyn Fn() -> bool) -> Result<MutexGuard<'a, ()>, GitError> {
    loop {
        match m.try_lock() {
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

/// 呼ぶ側の事情：接続先・認証・中止・進み具合
pub struct Request<'a> {
    pub approved: &'a Approved,
    pub auth: &'a Auth,
    pub project: &'a str,
    pub cancelled: &'a dyn Fn() -> bool,
    pub progress: &'a dyn Fn(Option<u64>),
}

/// 受け取ったフォルダの一覧（tree）を、読みたいフォルダだけ読む。
/// Git を 1 つ動かしたまま（cat-file --batch）ID で順に聞くので、リポジトリ全体が大きくても、読む量は増えない
pub struct Trees<'a> {
    stdin: ChildStdin,
    out: BufReader<ChildStdout>,
    _run: Running,
    cancelled: &'a dyn Fn() -> bool,
}

/// フォルダの直下の 1 項目（種類・名前・ID）
type Entry = (&'static str, String, String);

/// Git のフォルダの中身（「種類 名前 \0 ID 20 バイト」の繰り返し）を読む
fn parse_tree(raw: &[u8]) -> Option<Vec<Entry>> {
    let mut out = Vec::new();
    let mut p = raw;
    while !p.is_empty() {
        let nul = p.iter().position(|b| *b == 0)?;
        let sp = p[..nul].iter().position(|b| *b == b' ')?;
        let id = p.get(nul + 1..nul + 21)?;
        let kind = match &p[..sp] {
            b"40000" => "tree",
            b"160000" => "commit",
            _ => "blob",
        };
        out.push((kind, String::from_utf8_lossy(&p[sp + 1..nul]).to_string(), id.iter().map(|b| format!("{:02x}", b)).collect()));
        p = &p[nul + 21..];
    }
    Some(out)
}

impl<'a> Trees<'a> {
    fn open(git: &Path, dir: &Path, cancelled: &'a dyn Fn() -> bool) -> Result<Self, GitError> {
        let mut c = local_command(git, dir);
        c.args(["cat-file", "--batch"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::null());
        let mut run = Running::spawn(c).map_err(|e| GitError::Unusable(format!("Git を起動できない（{}）", e)))?;
        let (Some(stdin), Some(out)) = (run.child.stdin.take(), run.child.stdout.take()) else {
            return Err(unusable("Git を起動できない"));
        };
        Ok(Self { stdin, out: BufReader::with_capacity(256 * 1024, out), _run: run, cancelled })
    }

    /// フォルダ 1 つを読む（spec は 16 進の ID だけから作る）
    fn read(&mut self, spec: &str) -> Result<Vec<Entry>, GitError> {
        if (self.cancelled)() {
            return Err(GitError::Cancelled);
        }
        let broken = |e: &dyn std::fmt::Display| {
            crate::applog::error("Git の一覧", &e.to_string());
            unusable("Git の一覧を読めない")
        };
        self.stdin.write_all(format!("{}\n", spec).as_bytes()).map_err(|e| broken(&e))?;
        let mut head = String::new();
        self.out.read_line(&mut head).map_err(|e| broken(&e))?;
        let mut h = head.trim_end().split(' ');
        let (_, kind, size) = (h.next(), h.next(), h.next().and_then(|n| n.parse::<usize>().ok()));
        let (Some("tree"), Some(size)) = (kind, size) else { return Err(broken(&head.trim_end())) };
        // 中身のあとに改行が 1 つ付く
        let mut body = vec![0u8; size + 1];
        self.out.read_exact(&mut body).map_err(|e| broken(&e))?;
        parse_tree(&body[..size]).ok_or_else(|| broken(&"フォルダの形式が違う"))
    }

    /// コミット rev のフォルダ dir の ID（その版に無ければ None）
    fn find(&mut self, rev: &str, dir: &str) -> Result<Option<String>, GitError> {
        let mut spec = format!("{}^{{tree}}", rev);
        for seg in dir.split('/').filter(|s| !s.is_empty()) {
            match self.read(&spec)?.into_iter().find(|e| e.0 == "tree" && e.1 == seg) {
                Some(e) => spec = e.2,
                None => return Ok(None),
            }
        }
        Ok(Some(spec))
    }

    /// コミット rev のフォルダ dir の直下の項目（その版に無ければ空）。id：そのフォルダの ID（分からなければ空）
    pub fn level(&mut self, rev: &str, dir: &str, id: &str) -> Result<Vec<TreeItem>, GitError> {
        let spec = if is_full_sha(id) { Some(id.to_string()) } else { self.find(rev, dir)? };
        let Some(spec) = spec else { return Ok(Vec::new()) };
        Ok(self.read(&spec)?.into_iter().map(|(kind, name, id)| TreeItem { path: join(dir, &name), name, kind: kind.into(), id }).collect())
    }

    /// コミット rev のフォルダ dir の直下の項目（その版にフォルダが無ければ None）
    pub fn dir(&mut self, rev: &str, dir: &str) -> Result<Option<Vec<TreeItem>>, GitError> {
        let Some(spec) = self.find(rev, dir)? else { return Ok(None) };
        Ok(Some(self.read(&spec)?.into_iter().map(|(kind, name, id)| TreeItem { path: join(dir, &name), name, kind: kind.into(), id }).collect()))
    }

    /// コミット rev のフォルダ dir の中を、サブフォルダまで読む（フォルダは、その中のファイルより先に渡す）
    /// id：そのフォルダの ID（分からなければ空）
    pub fn under(&mut self, rev: &str, dir: &str, id: &str, mut each: impl FnMut(TreeItem) -> Result<(), GitError>) -> Result<(), GitError> {
        let top = if is_full_sha(id) { Some(id.to_string()) } else { self.find(rev, dir)? };
        let Some(top) = top else { return Ok(()) };
        let mut todo = vec![(top, dir.to_string())];
        while let Some((id, dir)) = todo.pop() {
            for (kind, name, id) in self.read(&id)? {
                let path = join(&dir, &name);
                if kind == "tree" {
                    todo.push((id.clone(), path.clone()));
                }
                each(TreeItem { name, path, kind: kind.into(), id })?;
            }
        }
        Ok(())
    }
}

fn join(dir: &str, name: &str) -> String {
    if dir.is_empty() { name.to_string() } else { format!("{}/{}", dir, name) }
}

/// コミット shas のフォルダの一覧を読む（まだ受け取っていなければ受け取る）。
pub fn read<R>(q: &Request, shas: &[&str], f: impl FnOnce(&mut Trees) -> Result<R, GitError>) -> Result<R, GitError> {
    with_repo(q, shas, |c| f(&mut Trees::open(c.git, c.dir, q.cancelled)?))
}

/// 2 つのコミットの間で変わったファイルの、変更前と変更後（片側だけなら、もう片側には入らない）。
/// 変わったファイルだけを Git に出させるので、リポジトリ全体が大きくても速い
pub fn changed(q: &Request, from: &str, to: &str) -> Result<(Vec<TreeItem>, Vec<TreeItem>), GitError> {
    with_repo(q, &[from, to], |r| {
        let mut c = Changed::default();
        each_record(r.git, r.dir, &["diff-tree", "-r", "-z", "--raw", "--no-renames", "--no-abbrev", from, to], q.cancelled, |x| c.push(x))?;
        Ok((c.before, c.after))
    })
}

/// GitLab のブランチ（tags が false）またはタグの、名前と ID（注釈付きタグは「名前^{}」にコミットの ID も入る）。
/// 名前の頭（refs/heads/ など）で絞って聞くので、MR などのほかの参照は受け取らない
pub fn remote_refs(q: &Request, tags: bool) -> Result<Vec<(String, String)>, GitError> {
    with_repo(q, &[], |c| {
        let (flag, head) = if tags { ("--tags", "refs/tags/") } else { ("--heads", "refs/heads/") };
        let out = net_output(c.git, c.dir, q, &["ls-remote", flag, "origin"])?;
        Ok(String::from_utf8_lossy(&out)
            .lines()
            .filter_map(|l| {
                let (id, name) = l.split_once('\t')?;
                Some((name.strip_prefix(head)?.to_string(), id.to_ascii_lowercase()))
            })
            .filter(|(_, id)| is_full_sha(id))
            .collect())
    })
}

/// コミット sha のファイル path の中身（その版に無ければ None）。中身は、このファイルの分だけ受け取る。
/// max バイトを超えるときは too_big を返す
pub fn blob(q: &Request, sha: &str, path: &str, max: u64, too_big: &str) -> Result<Option<Vec<u8>>, GitError> {
    Ok(blobs(q, &[(sha.to_string(), path.to_string())], max, too_big, true)?.pop().flatten())
}

/// 手元に中身が無いとき（取りに行かない読み方で）
pub const NOT_HERE: &str = "まだ手元にありません";

/// 複数のファイル（コミット sha のファイル path）の中身。その版に無いファイルは None。
/// コミットの一覧も中身も、まとめて 1 回ずつ受け取る（比較の左右を順番に受け取るより、GitLab への要求が少なく速い）。
/// どれかが max バイトを超えるときは too_big を返す。
/// fetch：手元に無い中身を受け取るか（受け取る間、先読みは次を受け取らずに待つ。false なら NOT_HERE を返す）
pub fn blobs(q: &Request, items: &[(String, String)], max: u64, too_big: &str, fetch: bool) -> Result<Vec<Option<Vec<u8>>>, GitError> {
    let mut shas: Vec<&str> = items.iter().map(|i| i.0.as_str()).collect();
    shas.sort_unstable();
    shas.dedup();
    // 時間がかかったときは内訳をログに残す（用意＝保存先とコミットの一覧の受け取り・探す・読む＝手元の中身・受け取り＝無い中身の受け取りと読み直し）
    let start = Instant::now();
    let mut lap = [0f64; 4];
    let r = with_repo(q, &shas, |c| {
        lap[0] = start.elapsed().as_secs_f64();
        // Git は動かしたままのものを使い回す（読むたびに起動しない）
        let mut ids: Vec<Option<String>> = Vec::with_capacity(items.len());
        for (sha, path) in items {
            ids.push(c.blob_id(sha, path)?);
        }
        lap[1] = start.elapsed().as_secs_f64();
        let mut out: Vec<Option<Vec<u8>>> = vec![None; ids.len()];
        let mut missing: Vec<String> = Vec::new();
        let read = |out: &mut Vec<Option<Vec<u8>>>, missing: &mut Vec<String>| -> Result<(), GitError> {
            missing.clear();
            for (i, id) in ids.iter().enumerate() {
                let Some(id) = id else { continue };
                if out[i].is_some() {
                    continue;
                }
                match c.object(id, "blob", max)? {
                    Obj::Found(b) => out[i] = Some(b),
                    Obj::TooBig => return Err(GitError::Failed(too_big.to_string())),
                    Obj::Missing => missing.push(id.clone()),
                }
            }
            missing.sort_unstable();
            missing.dedup();
            Ok(())
        };
        read(&mut out, &mut missing)?;
        lap[2] = start.elapsed().as_secs_f64();
        if !missing.is_empty() {
            if !fetch {
                return Err(GitError::Failed(NOT_HERE.to_string()));
            }
            // 画面で選んだファイルを最優先にする：受け取る間、先読みは次を受け取らない
            let _urgent = Urgent::new(&c.using.0.urgent);
            let _w = c.write(q.cancelled)?;
            // ID を指定して、その中身だけを受け取る（Git が足りない中身を取りに行くときと同じ方法）
            let mut args: Vec<String> = vec!["--filter=blob:none".into(), "origin".into()];
            args.extend(missing.iter().cloned());
            self::fetch(c.git, c.dir, q, &[("fetch.negotiationAlgorithm".into(), "noop".into())], &args)?;
            c.using.0.fetched.lock().unwrap_or_else(|e| e.into_inner()).extend(missing.iter().cloned());
            read(&mut out, &mut missing)?;
            if !missing.is_empty() {
                crate::applog::error("Git でのファイルの読み込み", &format!("受け取った中身が見つからない: {}", missing.join(" ")));
                return Err(unusable("Git でファイルを読めない"));
            }
        }
        Ok(out)
    });
    lap[3] = start.elapsed().as_secs_f64();
    if lap[3] >= 3.0 && r.is_ok() {
        let t = |a: f64, b: f64| format!("{:.1}", (b - a).max(0.0));
        crate::applog::error(
            "所要時間（記録のみ）",
            &format!("ファイル {} 個の取得に {:.1} 秒（用意 {}・探す {}・読む {}・受け取り {}）", items.len(), lap[3], t(0.0, lap[0]), t(lap[0], lap[1]), t(lap[1], lap[2]), t(lap[2], lap[3])),
        );
    }
    r
}

/// 先読みで 1 回に受け取る数（最初は少なくして、一覧の上のファイルをすぐ見られるように。
/// あとは多めにまとめて、GitLab への要求を減らす。ID を並べてもコマンドラインの長さに収まる数）
const PREFETCH_CHUNKS: [usize; 3] = [8, 40, 150];
const PREFETCH_MAX_CHUNK: usize = 300;

/// 先読みの結果
#[derive(Debug, Default, Clone, PartialEq, Eq)]
pub struct Prefetched {
    /// 中身のあるファイルの数（重なりは 1 つに数える）
    pub total: usize,
    /// 前から手元にあった数
    pub had: usize,
    /// 今回受け取った数
    pub fetched: usize,
    /// 途中で止まったときの理由
    pub error: Option<String>,
}

/// 複数のファイル（コミット sha のファイル path）の中身を、手元に無いものだけ、並びの順に受け取っておく（MR の変更ファイルの先読み）。
/// - 最初は少しずつ、あとはまとめて受け取る（GitLab への要求を減らす）
/// - workers 本まで同時に受け取る。中身だけを受け取り参照は書き換えないので、同じ保存先へ同時に受け取ってよい
///   （保存先への書き込みの順番待ちに入らないので、先読みの間もプレビューは待たされない）
/// - 画面で選んだファイルを受け取っている間は、次を受け取らずに待つ（受け取り中の分はそのまま）。
///   先読みより先に受け取られた中身は飛ばす
/// - 途中で失敗しても、受け取れた分は残して止める（error に理由。保存先は消さない）
/// - done(手元にある数, 全体, 新しく手元にそろった items の番号) で進み具合を知らせる
pub fn prefetch(q: &Request, items: &[(String, String)], workers: usize, done: &dyn Fn(usize, usize, &[usize])) -> Result<Prefetched, GitError> {
    let mut shas: Vec<&str> = items.iter().map(|i| i.0.as_str()).collect();
    shas.sort_unstable();
    shas.dedup();
    with_repo(q, &shas, |c| {
        // 中身の ID（並びの順・重なりなし）と、それぞれの ID を持つ items の番号。同じフォルダは 1 回だけ読む
        let mut owners: HashMap<String, Vec<usize>> = HashMap::new();
        let ids = {
            let mut trees = Trees::open(c.git, c.dir, q.cancelled)?;
            let mut lists: HashMap<String, Vec<Entry>> = HashMap::new();
            let mut dirs: HashMap<String, Option<String>> = HashMap::new();
            let mut seen: HashSet<String> = HashSet::new();
            let mut ids = Vec::new();
            for (n, (sha, path)) in items.iter().enumerate() {
                let (dir, name) = path.rsplit_once('/').unwrap_or(("", path.as_str()));
                let Some(tid) = tree_of(&mut trees, &mut lists, &mut dirs, sha, dir)? else { continue };
                let Some(id) = listing(&mut trees, &mut lists, &tid)?.iter().find(|e| e.0 == "blob" && e.1 == name).map(|e| e.2.clone()) else { continue };
                owners.entry(id.clone()).or_default().push(n);
                if seen.insert(id.clone()) {
                    ids.push(id);
                }
            }
            ids
        };
        let missing = absent(c.git, c.dir, &ids)?;
        let (total, had) = (ids.len(), ids.len() - missing.len());
        let lacking: HashSet<&String> = missing.iter().collect();
        let mut ready: Vec<usize> = ids.iter().filter(|id| !lacking.contains(id)).flat_map(|id| owners[id].iter().copied()).collect();
        ready.sort_unstable();
        done(had, total, &ready);
        let mut chunks: Vec<&[String]> = Vec::new();
        let mut rest = &missing[..];
        while !rest.is_empty() {
            let n = PREFETCH_CHUNKS.get(chunks.len()).copied().unwrap_or(PREFETCH_MAX_CHUNK).min(rest.len());
            chunks.push(&rest[..n]);
            rest = &rest[n..];
        }
        let stop = AtomicBool::new(false);
        let next = AtomicUsize::new(0);
        // 受け取り終えたまとまりの番号
        let (tx, rx) = std::sync::mpsc::channel::<Result<usize, GitError>>();
        let (approved, auth, project, git, dir) = (q.approved, q.auth, q.project, c.git, c.dir);
        let size_before = size_of(dir);
        let repo = &c.using.0;
        let (mut got, mut error, mut cancelled) = (0usize, None, false);
        std::thread::scope(|s| {
            for _ in 0..workers.max(1).min(chunks.len()) {
                let tx = tx.clone();
                let (stop, next, chunks) = (&stop, &next, &chunks);
                s.spawn(move || {
                    let halted = || stop.load(Ordering::Relaxed);
                    let quiet = |_: Option<u64>| {};
                    let wq = Request { approved, auth, project, cancelled: &halted, progress: &quiet };
                    while !halted() {
                        // 画面で選んだファイルを受け取っている間は待つ
                        while repo.urgent.load(Ordering::SeqCst) > 0 && !halted() {
                            std::thread::sleep(Duration::from_millis(50));
                        }
                        if halted() {
                            break;
                        }
                        let k = next.fetch_add(1, Ordering::Relaxed);
                        let Some(ch) = chunks.get(k) else { break };
                        // 先読みより先に受け取られた中身は飛ばす
                        let want: Vec<String> = {
                            let got = repo.fetched.lock().unwrap_or_else(|e| e.into_inner());
                            ch.iter().filter(|id| !got.contains(*id)).cloned().collect()
                        };
                        if want.is_empty() {
                            if tx.send(Ok(k)).is_err() {
                                break;
                            }
                            continue;
                        }
                        let mut args: Vec<String> = vec!["origin".into()];
                        args.extend(want);
                        // 受け取り方（中身の省略）は保存先の設定のまま。--filter を付けると設定を書き直すので、同時に動かすときは付けない
                        let r = fetch_with(git, dir, &wq, &[("fetch.negotiationAlgorithm".into(), "noop".into())], &args, u64::MAX).map(|_| k);
                        if tx.send(r).is_err() {
                            break;
                        }
                    }
                });
            }
            drop(tx);
            loop {
                match rx.recv_timeout(Duration::from_millis(100)) {
                    Ok(Ok(k)) => {
                        got += chunks[k].len();
                        let mut now: Vec<usize> = chunks[k].iter().flat_map(|id| owners[id].iter().copied()).collect();
                        now.sort_unstable();
                        done(had + got, total, &now);
                        // 受け取った量が上限に達したら、残りは先読みしない（開いたときに受け取る）
                        if error.is_none() && size_of(dir).saturating_sub(size_before) > PREFETCH_BUDGET {
                            error = Some("先読みの受け取り量が上限に達した".to_string());
                            stop.store(true, Ordering::Relaxed);
                        }
                    }
                    Ok(Err(GitError::Cancelled)) => {}
                    Ok(Err(GitError::Unusable(m) | GitError::Failed(m))) => {
                        error.get_or_insert(m);
                        stop.store(true, Ordering::Relaxed);
                    }
                    Err(std::sync::mpsc::RecvTimeoutError::Timeout) => {}
                    Err(std::sync::mpsc::RecvTimeoutError::Disconnected) => break,
                }
                if !cancelled && (q.cancelled)() {
                    cancelled = true;
                    stop.store(true, Ordering::Relaxed);
                }
            }
        });
        if cancelled {
            return Err(GitError::Cancelled);
        }
        // 受け取るたびに中身のまとまり（pack）が増え、探すのが遅くなるので、まとめて引ける索引を作り直す
        // （中身は書き換えないので速く安全。gc は止めているため、ここで作る）
        if got > 0 {
            let _w = c.write(q.cancelled)?;
            if let Err(e) = local(c.git, c.dir, &["multi-pack-index", "write"]) {
                crate::applog::error("Git の索引", &e);
            }
        }
        Ok(Prefetched { total, had, fetched: got, error })
    })
}

/// コミット sha のフォルダ dir の ID（その版に無ければ None）。読んだフォルダは覚えておく
fn tree_of(t: &mut Trees, lists: &mut HashMap<String, Vec<Entry>>, dirs: &mut HashMap<String, Option<String>>, sha: &str, dir: &str) -> Result<Option<String>, GitError> {
    let key = format!("{}:{}", sha, dir);
    if let Some(v) = dirs.get(&key) {
        return Ok(v.clone());
    }
    let v = if dir.is_empty() {
        Some(format!("{}^{{tree}}", sha))
    } else {
        let (parent, name) = dir.rsplit_once('/').unwrap_or(("", dir));
        match tree_of(t, lists, dirs, sha, parent)? {
            Some(p) => listing(t, lists, &p)?.iter().find(|e| e.0 == "tree" && e.1 == name).map(|e| e.2.clone()),
            None => None,
        }
    };
    dirs.insert(key, v.clone());
    Ok(v)
}

/// フォルダ spec の中身（一度読んだら覚えておく）
fn listing<'m>(t: &mut Trees, lists: &'m mut HashMap<String, Vec<Entry>>, spec: &str) -> Result<&'m Vec<Entry>, GitError> {
    if !lists.contains_key(spec) {
        let v = t.read(spec)?;
        lists.insert(spec.to_string(), v);
    }
    Ok(&lists[spec])
}

/// ids のうち、手元に中身が無いもの（並びはそのまま）。GitLab へは取りに行かない。
/// ids だけを聞く（保存先の全部を並べると、大きなリポジトリでは数秒かかる）。
/// 保存先にそのまま聞くと、古い Git（2.45 より前）は無い中身を 1 つずつ取りに行こうとするので、
/// 取りに行く設定の無い空の保存先（probe）から、保存先の中身を参照先として見て聞く
fn absent(git: &Path, dir: &Path, ids: &[String]) -> Result<Vec<String>, GitError> {
    if ids.is_empty() {
        return Ok(Vec::new());
    }
    let fail = |e: String| {
        crate::applog::error("Git の中身の確認", &e);
        unusable("Git で中身を確かめられない")
    };
    let probe = probe_dir(git).map_err(fail)?;
    let mut c = command(git, &probe, &local_config());
    c.env("GIT_NO_LAZY_FETCH", "1").env("GIT_ALTERNATE_OBJECT_DIRECTORIES", dir.join("objects"));
    c.args(["cat-file", "--batch-check=%(objecttype) %(objectname)"]).stdin(Stdio::piped()).stdout(Stdio::piped()).stderr(Stdio::piped());
    let mut run = Running::spawn(c).map_err(|e| fail(e.to_string()))?;
    let (Some(mut stdin), Some(mut out), Some(mut err)) = (run.child.stdin.take(), run.child.stdout.take(), run.child.stderr.take()) else {
        return Err(fail("Git を起動できない".into()));
    };
    // 書き込みと読み出しを同時に（ID が多いと、片方ずつでは Git の出力が詰まって止まる）
    let input: String = ids.iter().map(|i| format!("{}\n", i)).collect();
    let writer = std::thread::spawn(move || {
        let _ = stdin.write_all(input.as_bytes());
    });
    let errs = std::thread::spawn(move || {
        let mut b = Vec::new();
        let _ = err.read_to_end(&mut b);
        b
    });
    let mut text = String::new();
    let _ = out.read_to_string(&mut text);
    let _ = writer.join();
    let errs = errs.join().unwrap_or_default();
    let st = run.child.wait().map_err(|e| fail(e.to_string()))?;
    if !st.success() {
        return Err(fail(String::from_utf8_lossy(&errs).trim().to_string()));
    }
    let have: HashSet<&str> = text.lines().filter_map(|l| l.strip_prefix("blob ")).map(str::trim).collect();
    Ok(ids.iter().filter(|i| !have.contains(i.as_str())).cloned().collect())
}

/// absent で使う、空の保存先（中身を持たず、取りに行く設定も無い）。保存先の一覧には出ない名前にする
fn probe_dir(git: &Path) -> Result<PathBuf, String> {
    static MAKING: Mutex<()> = Mutex::new(());
    let dir = root().join("probe");
    if dir.join("HEAD").is_file() {
        return Ok(dir);
    }
    let _g = MAKING.lock().unwrap_or_else(|e| e.into_inner());
    if !dir.join("HEAD").is_file() {
        fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
        local(git, &dir, &["init", "-q", "--bare"])?;
    }
    Ok(dir)
}

/// すべてのブランチのコミット（新しい順に per 件ずつの page ページ目）と、続きがあるか。
/// コミットだけを、このページまでに要る数だけ受け取る（フォルダの一覧と中身は受け取らない）
pub fn log(q: &Request, page: u32, per: usize) -> Result<(Vec<Commit>, bool), GitError> {
    let page = page.max(1) as usize;
    with_store(q, Store::Log, &[], |c| {
        {
            let _w = c.write(q.cancelled)?;
            (q.progress)(None);
            // 親は子より古いので、新しい順で n 番目までのコミットは、どれかのブランチの先頭から n 個以内にある
            let depth = format!("--depth={}", page * per + 1);
            fetch(c.git, c.dir, q, &[], &["--filter=tree:0".into(), depth, "--prune".into(), "origin".into(), "+refs/heads/*:refs/heads/*".into()])?;
        }
        if (q.cancelled)() {
            return Err(GitError::Cancelled);
        }
        let (skip, count) = (format!("--skip={}", (page - 1) * per), format!("--max-count={}", per + 1));
        let args = ["log", "--branches", "--date-order", "--abbrev=8", &skip, &count, "--format=%H%x1f%h%x1f%s%x1f%an%x1f%cI%x1f%P%x1e"];
        let out = local(c.git, c.dir, &args).map_err(|e| {
            crate::applog::error("Git でのブランチの流れ", &e);
            unusable("Git でコミットを読めない")
        })?;
        let mut v: Vec<Commit> = String::from_utf8_lossy(&out)
            .split('\x1e')
            .filter_map(|r| {
                let f: Vec<&str> = r.trim_start().split('\x1f').collect();
                if f.len() != 6 || !is_full_sha(f[0]) {
                    return None;
                }
                let parent_ids = f[5].split_whitespace().map(String::from).collect();
                Some(Commit { id: f[0].into(), short_id: f[1].into(), title: f[2].into(), author_name: f[3].into(), committed_date: f[4].into(), parent_ids })
            })
            .collect();
        let more = v.len() > per;
        v.truncate(per);
        Ok((v, more))
    })
}

// ------------------------------------------------------------------ コミットメッセージ（比べる範囲の中だけ）

/// 範囲のコミットを受け取る深さ（届かなければ次へ。最後でも届かなければ使わない）
const RANGE_DEPTHS: [usize; 3] = [64, 512, 4096];
/// 歴史（コミットメッセージ用）を受け取る。量が上限を超えたときは、保存先を消さない失敗にして
/// コミットメッセージだけをあきらめる（保存先が壊れたわけではないので、消しても同じことが起きる）
fn fetch_history(c: &Ctx, q: &Request, args: &[String]) -> Result<(), GitError> {
    fetch(c.git, c.dir, q, &[], args).map_err(history_error)
}

fn history_error(e: GitError) -> GitError {
    match e {
        GitError::Unusable(m) if m == TOO_MUCH => GitError::Failed(HISTORY_TOO_BIG.into()),
        e => e,
    }
}

/// 範囲に入れてよいコミットの数（多すぎると blame が重くなる）
const RANGE_MAX: usize = 5000;
/// 1 つのファイルの blame で受け取ってよい中身の数（範囲の中でそのファイルを変えたコミットと、その親の分）
const BLAME_MAX_VERSIONS: usize = 400;

/// 範囲の中のコミットの一覧（新しい順）と、ファイルごとの最後のコミット（commits の番号）
#[derive(serde::Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct RangeLog {
    pub commits: Vec<Commit>,
    pub files: Vec<(String, usize)>,
}

/// ファイルの行ごとの、範囲の中で最後に変えたコミット（commits の番号。範囲より前からある行は -1）
#[derive(serde::Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Blame {
    pub commits: Vec<Commit>,
    pub lines: Vec<i32>,
}

/// コミットの情報の書式（parse_commits で読む）
const COMMIT_FORMAT: &str = "--format=%x1e%H%x1f%h%x1f%s%x1f%an%x1f%aI%x1f%P%x1f";

/// COMMIT_FORMAT の 1 件（\x1e の後ろ）を読む。残り（--name-only のファイル名）も返す
fn parse_commit(rec: &str) -> Option<(Commit, &str)> {
    let mut f = rec.splitn(7, '\x1f');
    let (id, short, title, author, date, parents) = (f.next()?, f.next()?, f.next()?, f.next()?, f.next()?, f.next()?);
    if !is_full_sha(id) {
        return None;
    }
    let commit = Commit {
        id: id.into(),
        short_id: short.into(),
        title: title.into(),
        author_name: author.into(),
        committed_date: date.into(),
        parent_ids: parents.split_whitespace().map(String::from).collect(),
    };
    Some((commit, f.next().unwrap_or("")))
}

/// 浅く受け取った保存先で、親を持たないことにしているコミット
fn shallow_set(dir: &Path) -> HashSet<String> {
    fs::read_to_string(dir.join("shallow")).map(|s| s.lines().map(|l| l.trim().to_string()).filter(|l| is_full_sha(l)).collect()).unwrap_or_default()
}

/// from と to の分岐点（範囲の手前）。範囲のコミットがすべて親までそろっていなければ None
fn range_start(c: &Ctx, from: &str, to: &str) -> Option<String> {
    let out = local(c.git, c.dir, &["merge-base", from, to]).ok()?;
    let base = String::from_utf8_lossy(&out).trim().to_string();
    if !is_full_sha(&base) {
        return None;
    }
    // 途中で親が切れている（浅い）コミットが範囲に入っていると、そこより前の変更までそのコミットのものに見えるので、もっと受け取る
    let shallow = shallow_set(c.dir);
    if !shallow.is_empty() {
        let list = local(c.git, c.dir, &["rev-list", &format!("{}..{}", base, to)]).ok()?;
        if String::from_utf8_lossy(&list).lines().any(|l| shallow.contains(l.trim())) {
            return None;
        }
    }
    Some(base)
}

/// to の歴史を from との分岐点まで受け取って、分岐点を返す（フォルダの一覧も受け取り、中身は受け取らない）。
/// 前に受け取っていれば通信しない。MR の分岐点は to の祖先なので、まず to だけを深くする
fn ensure_range(c: &Ctx, q: &Request, from: &str, to: &str) -> Result<String, GitError> {
    if let Some(b) = range_start(c, from, to) {
        return Ok(b);
    }
    for (i, d) in RANGE_DEPTHS.iter().enumerate() {
        {
            let _w = c.write(q.cancelled)?;
            // 待っている間に、ほかの操作が受け取っていれば受け取らない
            if let Some(b) = range_start(c, from, to) {
                return Ok(b);
            }
            (q.progress)(None);
            let mut args: Vec<String> = vec!["--filter=blob:none".into(), format!("--depth={}", d), "origin".into(), format!("+{}:refs/emr/{}", to, to)];
            // 分かれたブランチどうしを比べるときは、from の歴史も要る（2 回目から）
            if i > 0 {
                args.push(format!("+{}:refs/emr/{}", from, from));
            }
            fetch_history(c, q, &args)?;
        }
        if (q.cancelled)() {
            return Err(GitError::Cancelled);
        }
        if let Some(b) = range_start(c, from, to) {
            return Ok(b);
        }
    }
    Err(GitError::Failed("範囲のコミットが多すぎる".into()))
}

/// 範囲のコミットの数を確かめる
fn check_range_size(c: &Ctx, range: &str) -> Result<(), GitError> {
    let out = local(c.git, c.dir, &["rev-list", "--count", range]).map_err(|e| {
        crate::applog::error("Git でのコミットの数", &e);
        GitError::Failed("Git でコミットを読めない".into())
    })?;
    let n: usize = String::from_utf8_lossy(&out).trim().parse().unwrap_or(0);
    if n > RANGE_MAX {
        return Err(GitError::Failed("範囲のコミットが多すぎる".into()));
    }
    Ok(())
}

/// from..to（from が to の祖先でなければ分岐点..to）のコミットと、ファイルごとの最後のコミット。
/// コミットとフォルダの一覧だけを受け取り、ファイルの中身は受け取らない
pub fn range_log(q: &Request, from: &str, to: &str) -> Result<RangeLog, GitError> {
    with_repo(q, &[from, to], |c| {
        let base = ensure_range(c, q, from, to)?;
        let range = format!("{}..{}", base, to);
        check_range_size(c, &range)?;
        // 名前の変更は探さない（探すと中身が要る）。マージはファイルを出さない（取り込んだ側のコミットに出る）
        let out = local(c.git, c.dir, &["-c", "core.quotePath=false", "log", "--no-renames", "--name-only", COMMIT_FORMAT, &range, "--"]).map_err(|e| {
            crate::applog::error("Git での範囲のコミット", &e);
            GitError::Failed("Git でコミットを読めない".into())
        })?;
        let text = String::from_utf8_lossy(&out);
        let mut log = RangeLog::default();
        let mut seen: HashSet<String> = HashSet::new();
        for rec in text.split('\x1e') {
            let Some((commit, names)) = parse_commit(rec) else { continue };
            let n = log.commits.len();
            log.commits.push(commit);
            for name in names.lines().map(str::trim).filter(|s| !s.is_empty()) {
                // 新しい順なので、最初に出たものが最後のコミット
                if seen.insert(name.to_string()) {
                    log.files.push((name.to_string(), n));
                }
            }
        }
        Ok(log)
    })
}

/// to の版のファイル path の、行ごとの「範囲の中で最後に変えたコミット」。
/// 範囲の中でこのファイルを変えた版の中身だけを、まとめて 1 回で受け取ってから、PC の中で git blame を動かす。
/// old_path：範囲の中で名前が変わったときの、変更前の名前
pub fn blame(q: &Request, from: &str, to: &str, path: &str, old_path: Option<&str>) -> Result<Blame, GitError> {
    with_repo(q, &[from, to], |c| {
        // 画面で開いたファイル：歴史の受け取りから blame まで、先読みは次を受け取らずに待つ
        let _urgent = Urgent::new(&c.using.0.urgent);
        let base = ensure_range(c, q, from, to)?;
        let range = format!("{}..{}", base, to);
        check_range_size(c, &range)?;
        let mut paths = vec![path];
        if let Some(o) = old_path.filter(|o| *o != path && !o.is_empty()) {
            paths.push(o);
        }
        blame_in(c, q, to, &range, false, &paths)
    })
}

/// 古い側（左）の blame で見てよい深さの上限（設定［GitLens］の「左の件名をさかのぼる数」）
pub const OLD_DEPTH_MAX: usize = 4096;

/// from の版のファイル path の、行ごとの「from から過去 depth コミット（既定 256）の中で最後に変えたコミット」。
/// それより前からある行は -1。歴史は from から depth コミット分だけを受け取り（前に受け取っていれば通信しない）、
/// 中身はその中でこのファイルを変えた版だけを、まとめて 1 回で受け取る
pub fn blame_old(q: &Request, from: &str, path: &str, depth: usize) -> Result<Blame, GitError> {
    let depth = depth.clamp(1, OLD_DEPTH_MAX);
    with_repo(q, &[from], |c| {
        // 画面で開いたファイル：歴史の受け取りから blame まで、先読みは次を受け取らずに待つ
        let _urgent = Urgent::new(&c.using.0.urgent);
        let (range, root) = ensure_old(c, q, from, depth)?;
        blame_in(c, q, from, &range, root, &[path])
    })
}

/// from から過去 depth コミットの blame の範囲と、最初のコミットまで届いているか（--root を付けるか）。
/// 歴史が足りなければ None
fn old_window(c: &Ctx, from: &str, depth: usize) -> Option<(String, bool)> {
    // 最初の親をたどって depth 個さかのぼったコミット（from が 0 個目）。それ（とそれより前）は範囲の外
    let edge = format!("{}~{}^{{commit}}", from, depth);
    if let Ok(out) = local(c.git, c.dir, &["rev-parse", "--verify", "-q", &edge]) {
        let x = String::from_utf8_lossy(&out).trim().to_string();
        if is_full_sha(&x) {
            return Some((format!("{}..{}", x, from), false));
        }
    }
    // 届かない：歴史が短く最初のコミットまである（途中で切れていない）なら、最初のコミットも範囲に入れる
    let shallow = shallow_set(c.dir);
    let list = local(c.git, c.dir, &["rev-list", from]).ok()?;
    if String::from_utf8_lossy(&list).lines().any(|l| shallow.contains(l.trim())) {
        return None;
    }
    Some((from.to_string(), true))
}

/// from の歴史を過去 depth コミットまで受け取り（フォルダの一覧も。中身は受け取らない）、blame の範囲を返す
fn ensure_old(c: &Ctx, q: &Request, from: &str, depth: usize) -> Result<(String, bool), GitError> {
    if let Some(w) = old_window(c, from, depth) {
        return Ok(w);
    }
    {
        let _w = c.write(q.cancelled)?;
        // 待っている間に、ほかの操作が受け取っていれば受け取らない
        if let Some(w) = old_window(c, from, depth) {
            return Ok(w);
        }
        (q.progress)(None);
        let args: Vec<String> = vec!["--filter=blob:none".into(), format!("--depth={}", depth + 1), "origin".into(), format!("+{}:refs/emr/{}", from, from)];
        fetch_history(c, q, &args)?;
    }
    if (q.cancelled)() {
        return Err(GitError::Cancelled);
    }
    // それでも途中で切れている（枝分かれの先が深い）ときは、切れた所を範囲の端とみなす（--root を付けない）
    Ok(old_window(c, from, depth).unwrap_or_else(|| (from.to_string(), false)))
}

/// tip の版のファイル paths[0] の、行ごとの「range の中で最後に変えたコミット」。
/// range の中でこのファイルを変えた版の中身だけを、まとめて 1 回で受け取ってから、PC の中で git blame を動かす。
/// paths[1]：範囲の中で名前が変わったときの、変更前の名前。root：最初のコミットも範囲に入れる
fn blame_in(c: &Ctx, q: &Request, tip: &str, range: &str, root: bool, paths: &[&str]) -> Result<Blame, GitError> {
    let path = paths[0];
    {
        // このファイルを変えたコミットと、その親（変更前）の版
        let mut args = vec!["log", "--full-history", "--no-renames", "--format=%H %P", range, "--"];
        args.extend(paths.iter().copied());
        let out = local(c.git, c.dir, &args).map_err(|e| {
            crate::applog::error("Git でのファイルのコミット", &e);
            GitError::Failed("Git でコミットを読めない".into())
        })?;
        let mut shas: Vec<String> = vec![tip.to_string()];
        let mut edges: Vec<(String, Vec<String>)> = Vec::new();
        for l in String::from_utf8_lossy(&out).lines() {
            let mut it = l.split_whitespace().filter(|s| is_full_sha(s)).map(String::from);
            let Some(commit) = it.next() else { continue };
            let parents: Vec<String> = it.collect();
            shas.push(commit.clone());
            shas.extend(parents.iter().cloned());
            edges.push((commit, parents));
        }
        shas.sort_unstable();
        shas.dedup();
        let mut ids: Vec<String> = Vec::new();
        let mut has: HashMap<&str, bool> = HashMap::new();
        for sha in &shas {
            let mut any = false;
            for p in paths {
                if let Some(id) = c.blob_id(sha, p)? {
                    ids.push(id);
                    any = true;
                }
            }
            has.insert(sha.as_str(), any);
        }
        // ファイルを足したコミットでは、git blame が名前の変更を探して、同じコミットで消したファイルの中身と比べる。
        // その中身も一緒に受け取る（足りないと blame が止まる。Git が 1 つずつ取りに行くこともしない）
        for (commit, parents) in &edges {
            if !has.get(commit.as_str()).copied().unwrap_or(false) {
                continue;
            }
            for parent in parents.iter().filter(|p| !has.get(p.as_str()).copied().unwrap_or(false)) {
                let out = local(c.git, c.dir, &["diff-tree", "-r", "--no-renames", "--diff-filter=D", "--no-abbrev", parent, commit]).map_err(|e| {
                    crate::applog::error("Git でのファイルのコミット", &e);
                    GitError::Failed("Git でコミットを読めない".into())
                })?;
                for l in String::from_utf8_lossy(&out).lines() {
                    // :100644 000000 消したファイルの ID 0000… D\tパス
                    if let Some(id) = l.split_whitespace().nth(2).filter(|s| is_full_sha(s)) {
                        ids.push(id.to_string());
                    }
                }
            }
        }
        ids.sort_unstable();
        ids.dedup();
        if ids.len() > BLAME_MAX_VERSIONS {
            return Err(GitError::Failed("ファイルを変えたコミットが多すぎる".into()));
        }
        let missing = absent(c.git, c.dir, &ids)?;
        if !missing.is_empty() {
            let _urgent = Urgent::new(&c.using.0.urgent);
            let _w = c.write(q.cancelled)?;
            let mut args: Vec<String> = vec!["--filter=blob:none".into(), "origin".into()];
            args.extend(missing.iter().cloned());
            fetch(c.git, c.dir, q, &[("fetch.negotiationAlgorithm".into(), "noop".into())], &args)?;
            c.using.0.fetched.lock().unwrap_or_else(|e| e.into_inner()).extend(missing.iter().cloned());
        }
        if (q.cancelled)() {
            return Err(GitError::Cancelled);
        }
        // 足りない中身があっても取りに行かない（local は通信を止めてある）。名前の変更は、ファイルごと移したときだけたどる
        let mut args = vec!["blame", "--porcelain"];
        if root {
            args.push("--root");
        }
        args.extend([range, "--", path]);
        let out = local(c.git, c.dir, &args).map_err(|e| {
            crate::applog::error("Git での blame", &e);
            GitError::Failed("Git で行のコミットを読めない".into())
        })?;
        let (shas, lines) = parse_blame(&String::from_utf8_lossy(&out));
        let mut b = Blame { commits: Vec::new(), lines };
        if !shas.is_empty() {
            let mut args = vec!["log", "--no-walk=unsorted", COMMIT_FORMAT];
            args.extend(shas.iter().map(String::as_str));
            let out = local(c.git, c.dir, &args).map_err(|e| {
                crate::applog::error("Git でのコミットの情報", &e);
                GitError::Failed("Git でコミットを読めない".into())
            })?;
            let text = String::from_utf8_lossy(&out);
            let got: HashMap<String, Commit> = text.split('\x1e').filter_map(parse_commit).map(|(c, _)| (c.id.clone(), c)).collect();
            b.commits = shas.iter().map(|s| got.get(s).cloned().unwrap_or_else(|| Commit { id: s.clone(), short_id: s[..8].to_string(), ..Default::default() })).collect();
        }
        Ok(b)
    }
}

/// コミットメッセージの先読みで 1 回に受け取る中身の数（最初は少なく、あとはまとめて）
const NOTES_CHUNKS: [usize; 2] = [40, 150];

/// ファイルのパス → それを変えた (コミット, 親たち)
type Touched = HashMap<String, Vec<(String, Vec<String>)>>;

/// 範囲 range の中のコミットごとの「変えたファイル」と親（マージは親ごとに比べる）。
/// 戻り値：ファイルのパス → それを変えた (コミット, 親たち)
fn touched_files(c: &Ctx, range: &str) -> Result<Touched, GitError> {
    let out = local(c.git, c.dir, &["-c", "core.quotePath=false", "log", "-m", "--no-renames", "--name-only", "--format=%x1e%H %P", range, "--"]).map_err(|e| {
        crate::applog::error("Git でのファイルのコミット", &e);
        GitError::Failed("Git でコミットを読めない".into())
    })?;
    let text = String::from_utf8_lossy(&out);
    let mut map: Touched = HashMap::new();
    for rec in text.split('\x1e') {
        let mut lines = rec.lines();
        let Some(head) = lines.next() else { continue };
        let mut it = head.split_whitespace().filter(|s| is_full_sha(s)).map(String::from);
        let Some(commit) = it.next() else { continue };
        let parents: Vec<String> = it.collect();
        for name in lines.map(str::trim).filter(|s| !s.is_empty()) {
            let v = map.entry(name.to_string()).or_default();
            if !v.iter().any(|(c0, _)| *c0 == commit) {
                v.push((commit.clone(), parents.clone()));
            }
        }
    }
    Ok(map)
}

/// 1 つのファイルの blame に要る中身の ID を ids に足す（blame_in と同じ考え：変えたコミットと親の版、足したコミットで消したファイル）
#[allow(clippy::too_many_arguments)]
fn blame_needs(c: &Ctx, t: &mut Trees, lists: &mut HashMap<String, Vec<Entry>>, dirs: &mut HashMap<String, Option<String>>, deleted: &mut HashMap<(String, String), Vec<String>>, tip: &str, touched: &Touched, paths: &[&str], ids: &mut Vec<String>) -> Result<(), GitError> {
    let mut shas: Vec<String> = vec![tip.to_string()];
    let mut edges: Vec<(String, Vec<String>)> = Vec::new();
    for p in paths {
        for (commit, parents) in touched.get(*p).map(|v| v.as_slice()).unwrap_or(&[]) {
            shas.push(commit.clone());
            shas.extend(parents.iter().cloned());
            edges.push((commit.clone(), parents.clone()));
        }
    }
    shas.sort_unstable();
    shas.dedup();
    let mut has: HashMap<&str, bool> = HashMap::new();
    for sha in &shas {
        let mut any = false;
        for p in paths {
            let (dir, name) = p.rsplit_once('/').unwrap_or(("", p));
            let Some(tid) = tree_of(t, lists, dirs, sha, dir)? else { continue };
            if let Some(id) = listing(t, lists, &tid)?.iter().find(|e| e.0 == "blob" && e.1 == name).map(|e| e.2.clone()) {
                ids.push(id);
                any = true;
            }
        }
        has.insert(sha.as_str(), any);
    }
    for (commit, parents) in &edges {
        if !has.get(commit.as_str()).copied().unwrap_or(false) {
            continue;
        }
        for parent in parents.iter().filter(|p| !has.get(p.as_str()).copied().unwrap_or(false)) {
            let key = (parent.clone(), commit.clone());
            if !deleted.contains_key(&key) {
                let out = local(c.git, c.dir, &["diff-tree", "-r", "--no-renames", "--diff-filter=D", "--no-abbrev", parent, commit]).map_err(|e| {
                    crate::applog::error("Git でのファイルのコミット", &e);
                    GitError::Failed("Git でコミットを読めない".into())
                })?;
                let v = String::from_utf8_lossy(&out).lines().filter_map(|l| l.split_whitespace().nth(2).filter(|s| is_full_sha(s)).map(String::from)).collect();
                deleted.insert(key.clone(), v);
            }
            ids.extend(deleted[&key].iter().cloned());
        }
    }
    Ok(())
}

/// MR の変更ファイルの「行ごとのコミット」を求めるのに要る中身を、手元に無いものだけ、並びの順にまとめて受け取っておく
/// （コミットメッセージの先読み。受け取ったあとの blame・blame_old は通信しない）。
/// - files：(新しい側のパス（消したファイルは None）, 古い側のパス（足したファイルは None）)
/// - depth：古い側（左）をさかのぼる数。0 なら左は求めない
/// - 最初は少しずつ、あとはまとめて受け取る。画面で選んだファイルを受け取っている間は待つ
/// - done(そろった数, 全体, 新しくそろった files の番号) で進み具合を知らせる
pub fn blame_prefetch(q: &Request, from: &str, to: &str, files: &[(Option<String>, Option<String>)], depth: usize, done: &dyn Fn(usize, usize, &[usize])) -> Result<Prefetched, GitError> {
    with_repo(q, &[from, to], |c| {
        let base = ensure_range(c, q, from, to)?;
        let range = format!("{}..{}", base, to);
        check_range_size(c, &range)?;
        let old = if depth > 0 { Some(ensure_old(c, q, from, depth.clamp(1, OLD_DEPTH_MAX))?) } else { None };
        let right = touched_files(c, &range)?;
        let left = match &old {
            Some((r, _)) => Some(touched_files(c, r)?),
            None => None,
        };
        // ファイルごとに要る中身
        let mut need: Vec<Vec<String>> = Vec::with_capacity(files.len());
        {
            let mut t = Trees::open(c.git, c.dir, q.cancelled)?;
            let (mut lists, mut dirs, mut deleted) = (HashMap::new(), HashMap::new(), HashMap::new());
            for (new_path, old_path) in files {
                if (q.cancelled)() {
                    return Err(GitError::Cancelled);
                }
                let mut ids = Vec::new();
                if let Some(np) = new_path {
                    let mut paths = vec![np.as_str()];
                    if let Some(op) = old_path.as_deref().filter(|o| *o != np) {
                        paths.push(op);
                    }
                    blame_needs(c, &mut t, &mut lists, &mut dirs, &mut deleted, to, &right, &paths, &mut ids)?;
                }
                if let (Some(lt), Some(op)) = (&left, old_path) {
                    blame_needs(c, &mut t, &mut lists, &mut dirs, &mut deleted, from, lt, &[op.as_str()], &mut ids)?;
                }
                ids.sort_unstable();
                ids.dedup();
                // 多すぎるファイルは先読みしない（開いたときに求める。blame も同じ上限で止まる）
                if ids.len() > BLAME_MAX_VERSIONS {
                    ids.clear();
                }
                need.push(ids);
            }
        }
        let all: Vec<String> = {
            let mut seen: HashSet<&String> = HashSet::new();
            need.iter().flatten().filter(|id| seen.insert(id)).cloned().collect()
        };
        let missing = absent(c.git, c.dir, &all)?;
        let mut lacking: HashSet<String> = missing.iter().cloned().collect();
        let total = files.len();
        let mut ready = vec![false; total];
        let mut count = 0usize;
        let report = |lacking: &HashSet<String>, ready: &mut Vec<bool>, count: &mut usize| {
            let now: Vec<usize> = (0..total).filter(|&i| !ready[i] && need[i].iter().all(|id| !lacking.contains(id))).collect();
            for &i in &now {
                ready[i] = true;
            }
            *count += now.len();
            done(*count, total, &now);
        };
        report(&lacking, &mut ready, &mut count);
        let had = count;
        let size_before = size_of(c.dir);
        let repo = &c.using.0;
        let (mut rest, mut k, mut got, mut error) = (&missing[..], 0usize, 0usize, None);
        while !rest.is_empty() {
            // 画面で選んだファイルを受け取っている間は待つ
            while repo.urgent.load(Ordering::SeqCst) > 0 && !(q.cancelled)() {
                std::thread::sleep(Duration::from_millis(50));
            }
            if (q.cancelled)() {
                return Err(GitError::Cancelled);
            }
            let n = NOTES_CHUNKS.get(k).copied().unwrap_or(PREFETCH_MAX_CHUNK).min(rest.len());
            let (chunk, next) = rest.split_at(n);
            rest = next;
            k += 1;
            // 同時に動く中身の先読みや、画面で開いたファイルが受け取った分は飛ばす（手元を確かめ直す。
            // 覚えている「受け取った中身」は、保存先を消しても残るので使わない）
            let want = absent(c.git, c.dir, chunk)?;
            if !want.is_empty() {
                let mut args: Vec<String> = vec!["origin".into()];
                args.extend(want.iter().cloned());
                match fetch_with(c.git, c.dir, q, &[("fetch.negotiationAlgorithm".into(), "noop".into())], &args, u64::MAX) {
                    Ok(()) => {
                        got += want.len();
                        repo.fetched.lock().unwrap_or_else(|e| e.into_inner()).extend(want.iter().cloned());
                    }
                    Err(GitError::Cancelled) => return Err(GitError::Cancelled),
                    Err(GitError::Unusable(m) | GitError::Failed(m)) => {
                        error = Some(m);
                        break;
                    }
                }
            }
            for id in chunk {
                lacking.remove(id);
            }
            report(&lacking, &mut ready, &mut count);
            if size_of(c.dir).saturating_sub(size_before) > PREFETCH_BUDGET {
                error = Some("先読みの受け取り量が上限に達した".to_string());
                break;
            }
        }
        if got > 0 {
            let _w = c.write(q.cancelled)?;
            if let Err(e) = local(c.git, c.dir, &["multi-pack-index", "write"]) {
                crate::applog::error("Git の索引", &e);
            }
        }
        Ok(Prefetched { total, had, fetched: got, error })
    })
}

/// `git blame --porcelain` の出力を読む。返すのは、出てきたコミット（範囲の手前＝boundary は除く）と、
/// 行ごとのコミットの番号（範囲の手前からある行は -1）
fn parse_blame(text: &str) -> (Vec<String>, Vec<i32>) {
    let mut order: Vec<String> = Vec::new();
    let mut index: HashMap<String, i32> = HashMap::new();
    let mut boundary: HashSet<String> = HashSet::new();
    // 行の番号（1 から）と、その行のコミット。boundary は行の後ろに出ることがあるので、最後に決める
    let mut rows: Vec<(usize, String)> = Vec::new();
    let mut current = String::new();
    for line in text.lines() {
        if line.starts_with('\t') {
            continue;
        }
        let mut t = line.split(' ');
        let first = t.next().unwrap_or("");
        if is_full_sha(first) {
            if let (Some(_orig), Some(fin)) = (t.next(), t.next()) {
                if let Ok(n) = fin.parse::<usize>() {
                    current = first.to_string();
                    rows.push((n, current.clone()));
                    continue;
                }
            }
        }
        if first == "boundary" && !current.is_empty() {
            boundary.insert(current.clone());
        }
    }
    let max = rows.iter().map(|r| r.0).max().unwrap_or(0);
    let mut lines = vec![-1i32; max];
    for (n, sha) in rows {
        if n == 0 || boundary.contains(&sha) {
            continue;
        }
        let i = *index.entry(sha.clone()).or_insert_with(|| {
            order.push(sha.clone());
            (order.len() - 1) as i32
        });
        lines[n - 1] = i;
    }
    (order, lines)
}

/// PC の中の Git の出力（\0 区切り）を、1 件ずつ渡す
fn each_record(git: &Path, dir: &Path, args: &[&str], cancelled: &dyn Fn() -> bool, mut each: impl FnMut(&[u8]) -> Result<(), GitError>) -> Result<(), GitError> {
    let broken = |e: &dyn std::fmt::Display| {
        crate::applog::error("Git の一覧", &e.to_string());
        unusable("Git の一覧を読めない")
    };
    let mut c = local_command(git, dir);
    c.args(args).stdout(Stdio::piped()).stderr(Stdio::null());
    let mut run = Running::spawn(c).map_err(|e| broken(&e))?;
    let mut out = BufReader::with_capacity(256 * 1024, run.child.stdout.take().ok_or_else(|| unusable("Git を起動できない"))?);
    let (mut buf, mut n) = (Vec::new(), 0usize);
    loop {
        buf.clear();
        if out.read_until(0, &mut buf).map_err(|e| broken(&e))? == 0 {
            break;
        }
        n += 1;
        if n % 4096 == 1 && cancelled() {
            return Err(GitError::Cancelled);
        }
        if buf.last() == Some(&0) {
            buf.pop();
        }
        if !buf.is_empty() {
            each(&buf)?;
        }
    }
    let st = run.child.wait().map_err(|e| broken(&e))?;
    if st.success() { Ok(()) } else { Err(broken(&st)) }
}

/// `diff-tree --raw -z` の出力（「:変更前の種類 変更後の種類 変更前の ID 変更後の ID 状態」「パス」の繰り返し）を読む
#[derive(Default)]
struct Changed {
    head: Option<String>,
    before: Vec<TreeItem>,
    after: Vec<TreeItem>,
}

impl Changed {
    fn push(&mut self, rec: &[u8]) -> Result<(), GitError> {
        let rec = String::from_utf8_lossy(rec).to_string();
        let Some(head) = self.head.take() else {
            if rec.split(' ').count() < 5 || !rec.starts_with(':') {
                return Err(unusable("一覧を読めない"));
            }
            self.head = Some(rec);
            return Ok(());
        };
        let f: Vec<&str> = head[1..].split(' ').collect();
        let name = rec.rsplit('/').next().unwrap_or("").to_string();
        for (mode, id, out) in [(f[0], f[2], &mut self.before), (f[1], f[3], &mut self.after)] {
            // 000000 はその側に無い、160000 はサブモジュール
            if mode != "000000" && mode != "160000" {
                out.push(TreeItem { name: name.clone(), path: rec.clone(), kind: "blob".into(), id: id.to_string() });
            }
        }
        too_many(self.before.len().max(self.after.len()), crate::limits::max_list_items(), "変わったファイル")
    }
}

/// メモリを守るための上限。API の方式に戻しても同じ件数を読むことになるので、戻さずに知らせる
pub fn too_many(n: usize, max: usize, what: &str) -> Result<(), GitError> {
    if n <= max {
        return Ok(());
    }
    let hint = if crate::limits::large() || !crate::limits::large_available() { "" } else { "。設定の「メモリ」を大容量にすると増やせます" };
    Err(GitError::Failed(format!("{}が多すぎます。扱えるのは {} 件までです{}", what, max, hint)))
}

/// 保存先の種類
#[derive(Clone, Copy, PartialEq, Eq)]
enum Store {
    /// フォルダの一覧とファイルの中身
    Lists,
    /// ブランチの流れ（コミットだけ）
    Log,
}

/// 保存先を使う処理に渡すもの
struct Ctx<'a> {
    git: &'a Path,
    dir: &'a Path,
    using: &'a Using,
}

impl Ctx<'_> {
    /// 動かしたままの Git で spec の中身を読む。Git が止まったら（無い中身を聞くと止まる版がある）起動し直して 1 回だけ聞き直し、
    /// それでも読めなければ Missing
    fn object(&self, spec: &str, kind: &str, max: u64) -> Result<Obj, GitError> {
        let mut g = self.using.0.batch.lock().unwrap_or_else(|e| e.into_inner());
        for _ in 0..2 {
            if g.is_none() {
                *g = Some(Batch::spawn(self.git, self.dir).map_err(|e| GitError::Unusable(format!("Git を起動できない（{}）", e)))?);
            }
            match g.as_mut().map(|b| b.get(spec, kind, max)) {
                Some(Ok(o)) => return Ok(o),
                _ => *g = None,
            }
        }
        Ok(Obj::Missing)
    }

    /// コミット sha のファイル path の中身の ID（その版に無ければ None）
    fn blob_id(&self, sha: &str, path: &str) -> Result<Option<String>, GitError> {
        let mut spec = format!("{}^{{tree}}", sha);
        let segs: Vec<&str> = path.split('/').filter(|s| !s.is_empty()).collect();
        for (i, seg) in segs.iter().enumerate() {
            let Obj::Found(raw) = self.object(&spec, "tree", u64::MAX)? else { return Ok(None) };
            let entries = parse_tree(&raw).ok_or_else(|| unusable("Git の一覧を読めない"))?;
            let want = if i + 1 == segs.len() { "blob" } else { "tree" };
            match entries.into_iter().find(|e| e.0 == want && e.1 == *seg) {
                Some(e) => spec = e.2,
                None => return Ok(None),
            }
        }
        Ok(if segs.is_empty() { None } else { Some(spec) })
    }

    /// 保存先へ書く（受け取る）間だけ持つ
    fn write(&self, cancelled: &dyn Fn() -> bool) -> Result<MutexGuard<'_, ()>, GitError> {
        lock(&self.using.0.write, cancelled)
    }
}

/// コミット shas を手元に用意して、use_repo を呼ぶ。使えなかったときは、しばらく試さないように覚える
fn with_repo<R>(q: &Request, shas: &[&str], use_repo: impl FnOnce(&Ctx) -> Result<R, GitError>) -> Result<R, GitError> {
    with_store(q, Store::Lists, shas, use_repo)
}

fn with_store<R>(q: &Request, store: Store, shas: &[&str], use_repo: impl FnOnce(&Ctx) -> Result<R, GitError>) -> Result<R, GitError> {
    let project = check_project(q.project).map_err(GitError::Unusable)?;
    let key = match store {
        Store::Lists => key_of(q.approved, project),
        Store::Log => format!("{}|log", key_of(q.approved, project)),
    };
    if let Some(f) = FAILED.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|f| f.0 == key && f.1.elapsed() < RETRY) {
        return Err(GitError::Unusable(f.2.clone()));
    }
    let r = run(q, project, &key, store, shas, use_repo);
    if r.is_ok() {
        trim_stored(&id_of(&key));
    }
    let mut failed = FAILED.lock().unwrap_or_else(|e| e.into_inner());
    match &r {
        Err(GitError::Cancelled) => {}
        // ID・パスワードのログインは期限切れのこともあるので、覚えずに次も試す
        Err(GitError::Unusable(why)) if matches!(q.auth, Auth::Token(_)) => {
            failed.retain(|f| f.0 != key);
            failed.push((key, Instant::now(), why.clone()));
        }
        _ => failed.retain(|f| f.0 != key),
    }
    r
}

fn run<R>(q: &Request, project: &str, key: &str, store: Store, shas: &[&str], use_repo: impl FnOnce(&Ctx) -> Result<R, GitError>) -> Result<R, GitError> {
    if shas.iter().any(|s| !is_full_sha(s)) {
        return Err(unusable("コミットの指定が正しくない"));
    }
    let git = find_git().ok_or_else(|| unusable("Git が入っていない"))?;
    // 確かめた Git は、アプリを閉じるまで確かめ直さない
    static CHECKED: Mutex<Option<PathBuf>> = Mutex::new(None);
    if CHECKED.lock().unwrap_or_else(|e| e.into_inner()).as_ref() != Some(&git) {
        if !usable_version(version_of(&git).as_deref()) {
            return Err(unusable("Git が古い"));
        }
        *CHECKED.lock().unwrap_or_else(|e| e.into_inner()) = Some(git.clone());
    }
    let url = remote_url(q.approved, project)?;
    // 操作どうしは待たない。削除の最中だけ、終わるまで待つ
    let _use = USE.read().unwrap_or_else(|e| e.into_inner());
    let using = Using::new(key);
    let dir = root().join(id_of(key));
    let r = (|| {
        {
            // 用意と受け取りは保存先へ書くので、同じ保存先では順番に（読むだけの操作は待たない）
            let _w = lock(&using.0.write, q.cancelled)?;
            let label = match store {
                Store::Lists => project.to_string(),
                Store::Log => format!("{}（ブランチの流れ）", project),
            };
            prepare(&git, &dir, &url, &label, using.alone()).map_err(|e| {
                crate::applog::error("Git の保存先", &e);
                unusable("Git の保存先を作れない")
            })?;
            let have = |s: &str| dir.join("refs").join("emr").join(s).is_file() || local(&git, &dir, &["rev-parse", "-q", "--verify", &format!("refs/emr/{}^{{tree}}", s)]).is_ok();
            let missing: Vec<&str> = shas.iter().copied().filter(|s| !have(s)).collect();
            if !missing.is_empty() {
                (q.progress)(None);
                let mut args: Vec<String> = vec!["--filter=blob:none".into(), "--depth=1".into(), "origin".into()];
                args.extend(missing.iter().map(|s| format!("+{}:refs/emr/{}", s, s)));
                fetch(&git, &dir, q, &[], &args)?;
            }
        }
        if (q.cancelled)() {
            return Err(GitError::Cancelled);
        }
        use_repo(&Ctx { git: &git, dir: &dir, using: &using })
    })();
    // 壊れた疑いがあるときは、残さない（次は最初から受け取り直す）。ほかの操作が使っている間は消さない。
    // 通信の失敗（VPN につながっていない・応答なしなど）では、受け取り済みのデータは消さない（まだ何も受け取っていなければ消す）
    let failed = matches!(&r, Err(GitError::Unusable(_)));
    if failed && (r.as_ref().err().is_some_and(suspect_broken) || !has_data(&dir)) && using.alone() {
        let _w = using.0.write.lock().unwrap_or_else(|e| e.into_inner());
        *using.0.batch.lock().unwrap_or_else(|e| e.into_inner()) = None;
        let _ = remove_tree(&dir);
    }
    r
}

/// 保存先が壊れた疑いのある失敗か。通信・権限・Git の有無など、保存先の中身と関係ない失敗では false
fn suspect_broken(e: &GitError) -> bool {
    const NOT_BROKEN: [&str; 10] = [
        "GitLab から応答なし",
        "Git で GitLab に接続できない",
        "証明書を確認できない",
        "トークンに read_repository の権限なし",
        "Git を起動できない",
        "Git が入っていない",
        "Git が古い",
        "プロジェクトが名前で指定されていない",
        "コミットの指定が正しくない",
        "GitLab が中身の省略に未対応",
    ];
    match e {
        GitError::Unusable(m) => !NOT_BROKEN.iter().any(|s| m.starts_with(s)),
        _ => false,
    }
}

/// 保存先に受け取ったデータがあるか（受け取った版の印があるか）
fn has_data(dir: &Path) -> bool {
    dir.join("packed-refs").is_file() || fs::read_dir(dir.join("refs").join("emr")).is_ok_and(|mut d| d.next().is_some())
}

/// 受け取ったデータの合計が上限を超えていたら、長く使っていないものから消す（使っている最中のものと keep は消さない）。
/// 間隔を空けて確かめる。ほかの操作が動いている間はしない
fn trim_stored(keep: &str) {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    {
        let mut last = LAST.lock().unwrap_or_else(|e| e.into_inner());
        if last.is_some_and(|t| t.elapsed() < TRIM_EVERY) {
            return;
        }
        *last = Some(Instant::now());
    }
    let Ok(_g) = USE.try_write() else { return };
    let mut list = stored();
    let mut total: u64 = list.iter().map(|s| s.bytes).sum();
    let max = store_max();
    if total <= max {
        return;
    }
    // 古い順に消す
    list.sort_by_key(|s| s.used);
    stop_batches();
    for s in list {
        if total <= max {
            break;
        }
        if s.id == keep {
            continue;
        }
        if remove_tree(&root().join(&s.id)).is_ok() {
            crate::applog::error("Git の保存先の整理", &format!("合計が上限を超えたため、長く使っていないデータを消しました：{}（{} バイト）", s.project, s.bytes));
            total = total.saturating_sub(s.bytes);
        }
    }
}

/// 保存先を用意する。ほかに使っている操作が無ければ、前に途中で止めたときの残りも片付ける
fn prepare(git: &Path, dir: &Path, url: &str, label: &str, alone: bool) -> Result<(), String> {
    fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    if !dir.join("HEAD").is_file() {
        local(git, dir, &["init", "-q", "--bare"])?;
        local(git, dir, &["config", "remote.origin.url", url])?;
    }
    for f in if alone { walk(dir) } else { Vec::new() } {
        let n = f.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
        if n.ends_with(".lock") || n.starts_with("tmp_") {
            remove_file(&f);
        }
    }
    // 一覧に出す名前と、最後に使った時刻
    fs::write(dir.join("emr.txt"), label).map_err(|e| e.to_string())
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
    let _g = match USE.try_write() {
        Ok(g) => g,
        Err(TryLockError::Poisoned(e)) => e.into_inner(),
        Err(TryLockError::WouldBlock) => return Err("比較中は削除できません（中止してから削除してください）".into()),
    };
    let ids: Vec<String> = match id {
        Some(i) if valid_id(i) => vec![i.to_string()],
        Some(_) => return Err("削除するデータの指定が正しくありません".into()),
        None => stored().into_iter().map(|s| s.id).collect(),
    };
    stop_batches();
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
        assert!(!usable_version(Some("git version 2.31.1")) && usable_version(Some("git version 2.32.0")));
        assert_eq!(percent("Receiving objects:  45% (450/1000), 1.20 MiB"), Some(45));
        assert_eq!(percent("remote: Counting objects: 100%"), None);
    }

    #[test]
    fn only_suspicious_failures_remove_the_store() {
        // 通信の失敗では、受け取り済みのデータを消さない
        for m in ["GitLab から応答なし", "Git で GitLab に接続できない", "証明書を確認できない", "Git を起動できない（x）"] {
            assert!(!suspect_broken(&GitError::Unusable(m.into())), "{m}");
        }
        assert!(!suspect_broken(&GitError::Cancelled));
        assert!(!suspect_broken(&GitError::Failed("x".into())));
        for m in ["Git でファイルを読めない", "Git の一覧を読めない", "Git で受け取れない", "受け取る量が多すぎる"] {
            assert!(suspect_broken(&GitError::Unusable(m.into())), "{m}");
        }
    }

    #[test]
    fn history_too_big_keeps_the_store() {
        // 歴史の受け取りで量が上限を超えても、保存先を消さず、10 分止めない（Failed は消さない・覚えない）
        let e = history_error(GitError::Unusable(TOO_MUCH.into()));
        assert_eq!(e, GitError::Failed(HISTORY_TOO_BIG.into()));
        assert!(!suspect_broken(&e));
        // ほかの失敗はそのまま
        assert_eq!(history_error(GitError::Unusable("GitLab から応答なし".into())), GitError::Unusable("GitLab から応答なし".into()));
    }

    #[test]
    fn literal_pathspecs() {
        // ファイル名の [ * ? を、パターンではなく文字として扱う
        let c = command(Path::new("git"), Path::new("."), &[]);
        let env: HashMap<String, String> = c.get_envs().filter_map(|(k, v)| Some((k.to_string_lossy().to_string(), v?.to_string_lossy().to_string()))).collect();
        assert_eq!(env.get("GIT_LITERAL_PATHSPECS").map(String::as_str), Some("1"));
    }

    #[test]
    fn user_git_config_is_not_read() {
        let c = command(Path::new("git"), Path::new("."), &[]);
        let env: HashMap<String, String> = c.get_envs().filter_map(|(k, v)| Some((k.to_string_lossy().to_string(), v?.to_string_lossy().to_string()))).collect();
        assert_eq!(env.get("GIT_CONFIG_NOSYSTEM").map(String::as_str), Some("1"));
        assert!(env.get("GIT_CONFIG_GLOBAL").is_some_and(|v| v == "NUL" || v == "/dev/null"));
    }

    #[test]
    fn reasons_are_short() {
        assert!(reason("fatal: Authentication failed for 'x'").contains("read_repository"));
        assert!(reason("The requested URL returned error: 403").contains("read_repository"));
        assert!(reason("SSL certificate problem").contains("証明書"));
        assert!(reason("Could not resolve host: x").contains("接続"));
    }

    #[test]
    fn tree_objects_are_read() {
        let mut raw = Vec::new();
        for (head, id) in [("100644 README.md", 0xaau8), ("40000 資料 1", 0xbb), ("160000 sub", 0xcc), ("120000 link", 0xdd)] {
            raw.extend_from_slice(head.as_bytes());
            raw.push(0);
            raw.extend_from_slice(&[id; 20]);
        }
        let v = parse_tree(&raw).unwrap();
        assert_eq!(v.iter().map(|e| (e.0, e.1.as_str(), &e.2[..4])).collect::<Vec<_>>(), vec![("blob", "README.md", "aaaa"), ("tree", "資料 1", "bbbb"), ("commit", "sub", "cccc"), ("blob", "link", "dddd")]);
        assert!(v.iter().all(|e| is_full_sha(&e.2)));
        assert_eq!(parse_tree(b"").unwrap().len(), 0);
        assert!(parse_tree(&raw[..raw.len() - 1]).is_none(), "途中で切れている");
    }

    #[test]
    fn limit_is_told_without_falling_back() {
        assert!(too_many(10, 10, "ファイル").is_ok());
        assert!(matches!(too_many(11, 10, "ファイル"), Err(GitError::Failed(m)) if m.contains("10 件まで")));
        assert_eq!(GitError::from(ApiError::from(CANCELLED.to_string())), GitError::Cancelled);
    }

    #[test]
    fn changed_files_are_split_into_both_sides() {
        let (a, b) = ("1".repeat(40), "2".repeat(40));
        let z = "0".repeat(40);
        let raw = format!(":100644 100644 {a} {b} M\0変.md\0:000000 100644 {z} {b} A\0新/ア.md\0:100644 000000 {a} {z} D\0旧.md\0:160000 160000 {a} {b} M\0sub\0");
        let read = |raw: &[u8]| {
            let mut c = Changed::default();
            raw.split(|b| *b == 0).filter(|r| !r.is_empty()).try_for_each(|r| c.push(r)).map(|_| c)
        };
        let Changed { before, after, .. } = read(raw.as_bytes()).unwrap();
        let names = |v: &[TreeItem]| v.iter().map(|i| format!("{}:{}:{}", i.path, i.name, &i.id[..1])).collect::<Vec<_>>();
        assert_eq!(names(&before), vec!["変.md:変.md:1", "旧.md:旧.md:1"]);
        assert_eq!(names(&after), vec!["変.md:変.md:2", "新/ア.md:ア.md:2"]);
        assert!(read(b"").unwrap().before.is_empty());
        assert!(read(b"broken\0x\0").is_err());
    }

    #[test]
    fn delete_rejects_paths() {
        for bad in ["..", "../x", "", "C:", "0123456789abcdeg", "0123456789ABCDEF"] {
            assert!(delete(Some(bad)).is_err(), "{bad}");
        }
    }
}
