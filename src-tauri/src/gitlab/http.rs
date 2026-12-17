//! GitLab 連携専用の HTTP 通信（Windows 標準の WinHTTP を使用。HTTP クレートは使わない）。
//!
//! このアプリで外部と通信するのはこのファイルだけ（tests/no_network.rs で検査）。
//! - 送信できるのは `Approved`（ユーザーが承認した接続先）と同じホスト・ポート・スキームの URL だけ
//! - 転送（リダイレクト）には従わない（承認していない接続先へ行かない）
//! - Windows のプロキシ設定（自動構成スクリプトを含む）と、Windows に登録された証明書をそのまま使う
//! - 社内プロキシの認証は Windows のログオン資格情報（NTLM / Negotiate）で行う

use super::Approved;
use std::time::{Duration, Instant};
use tauri::Url;

/// 前の通信からこれ以上あいたら、使い回していた接続を捨てて新しくつなぐ。
/// 社内のプロキシ・ファイアウォールは、しばらく通信のない接続を知らせずに切ることがあり、
/// 切れた接続で送ると返事が来ないまま待ち続ける（ときどき 1〜2 分かかる原因）
pub const IDLE_RENEW: Duration = Duration::from_secs(60);

/// 使い回している接続を捨てて、新しくつなぐか
pub fn should_renew(last_used: Option<Instant>, now: Instant, force: bool) -> bool {
    force || last_used.is_some_and(|t| now.saturating_duration_since(t) >= IDLE_RENEW)
}

/// 失敗した要求を、新しい接続で 1 回だけやり直すか。
/// 使い回した接続での「応答なし」「切断」だけが対象（切れた接続の可能性が高い）。取得（GET）だけで、POST はやり直さない
pub fn should_retry(method: &str, code: u32, reused: bool, retried: bool) -> bool {
    method == "GET" && reused && !retried && matches!(code, 12002 | 12030 | 12152)
}

/// プロキシの決め方（Windows の「プロキシ」の設定から）
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum ProxyPlan {
    /// 自動構成スクリプト・自動検出（WPAD）で探す。見つからなければ手動設定、それも無ければ直接
    Auto,
    /// 手動で設定したプロキシ
    Manual,
    /// プロキシなし（WinHTTP の設定にプロキシがあればそれを使う）
    Direct,
}

/// ブラウザーと同じ順で決める：自動構成スクリプト・自動検出 → 手動設定 → 直接
pub fn proxy_plan(auto_detect: bool, pac_url: bool, manual: bool) -> ProxyPlan {
    if auto_detect || pac_url {
        ProxyPlan::Auto
    } else if manual {
        ProxyPlan::Manual
    } else {
        ProxyPlan::Direct
    }
}

/// プロキシを探すときの待ち時間の上限（ミリ秒。名前の解決・接続・送信・受信）。
/// 探し先が返事をしないと、通常の上限（60 秒）を探し方ごとに待ってしまうため、短くする
pub const PROXY_DETECT_TIMEOUTS: [i32; 4] = [3_000, 3_000, 3_000, 5_000];

/// 前回つながった経路が無いとき、プロキシを探すのを待つ上限（これを過ぎたら直接つなぐ。探し終わったら次の通信からその結果を使う）。
/// プロキシ経由でしかつながらない会社もあるので、すぐには直接へ逃げない
pub const PROXY_DETECT_LIMIT: Duration = Duration::from_secs(45);

/// 前回つながった経路（接続先ごと）。次に起動したとき、プロキシを探さずにすぐ使う。
/// 書くのはプロキシのアドレスと除外の一覧だけ（認証情報は書かない）
#[derive(serde::Serialize, serde::Deserialize, Clone, Debug, Default, PartialEq, Eq)]
pub struct SavedRoute {
    pub origin: String,
    /// プロキシ（None なら直接）
    pub proxy: Option<String>,
    pub bypass: String,
    /// どう決めたか（ログ用）
    pub how: String,
}

static ROUTE_FILE: std::sync::OnceLock<std::path::PathBuf> = std::sync::OnceLock::new();

/// 経路を覚えるファイルの場所を変える（テストでユーザーのデータフォルダに書かないため）
pub fn use_route_file(p: std::path::PathBuf) {
    let _ = ROUTE_FILE.set(p);
}

fn route_file() -> std::path::PathBuf {
    ROUTE_FILE.get().cloned().unwrap_or_else(|| crate::paths::data_dir().join("gitlab-route.json"))
}

/// 覚えておく接続先の数（GitLab の URL を変えたときのため、少しだけ）
const SAVED_ROUTES_MAX: usize = 5;
static ROUTE_FILE_LOCK: std::sync::Mutex<()> = std::sync::Mutex::new(());

fn read_routes() -> Vec<SavedRoute> {
    std::fs::read_to_string(route_file()).ok().and_then(|s| serde_json::from_str(&s).ok()).unwrap_or_default()
}

pub fn load_saved_route(origin: &str) -> Option<SavedRoute> {
    let _g = ROUTE_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    read_routes().into_iter().find(|r| r.origin == origin)
}

pub fn save_route(r: &SavedRoute) {
    let _g = ROUTE_FILE_LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut list = read_routes();
    if list.first() == Some(r) {
        return;
    }
    list.retain(|x| x.origin != r.origin);
    list.insert(0, r.clone());
    list.truncate(SAVED_ROUTES_MAX);
    if let Ok(s) = serde_json::to_string_pretty(&list) {
        let _ = std::fs::write(route_file(), s);
    }
}

/// テスト用：プロキシの判定結果を固定する（Some((プロキシ, 確かな結果か))。None なら実際に判定する）。
/// 社内の自動構成スクリプトの有無など、テストを動かす PC の設定に結果を左右されないため
static FAKE_DETECT: std::sync::Mutex<Option<(Option<String>, bool)>> = std::sync::Mutex::new(None);

pub fn fake_proxy_detection(r: Option<(Option<String>, bool)>) {
    *FAKE_DETECT.lock().unwrap_or_else(|e| e.into_inner()) = r;
}

#[cfg_attr(not(windows), allow(dead_code))]
fn fake_detect() -> Option<(Option<String>, bool)> {
    FAKE_DETECT.lock().unwrap_or_else(|e| e.into_inner()).clone()
}

/// 覚えた経路（前回の経路・この起動で決めた経路）で失敗したとき、プロキシを探し直して 1 回だけ送り直すか。
/// 名前が引けない・接続できない・応答がない・切れた、のときだけ（経路が変わった可能性がある）
pub fn should_redetect(method: &str, code: u32, from_memory: bool, retried: bool) -> bool {
    method == "GET" && from_memory && !retried && matches!(code, 12002 | 12007 | 12029 | 12030 | 12152)
}

/// 1 回の要求の内訳（遅いときにログへ書く）
#[derive(Debug, Clone, Default)]
pub struct Timing {
    /// プロキシの判定・接続・送信にかかった時間
    pub send: Duration,
    /// サーバーの応答を待った時間
    pub wait: Duration,
    /// 本文の受信にかかった時間
    pub body: Duration,
    /// 使い回した接続で送ったか（false なら新しい接続）
    pub reused: bool,
    /// 新しい接続でやり直したか
    pub retried: bool,
    /// 社内プロキシの認証で送り直したか
    pub proxy_auth: bool,
    /// この要求でプロキシを探したときの時間（起動して最初の 1 回だけ。2 回目からは覚えた結果を使う）
    pub proxy_detect: Option<Duration>,
    /// 通信の経路（直接・どのプロキシ経由か・どう決めたか）
    pub route: String,
}

impl Timing {
    pub fn describe(&self) -> String {
        let s = |d: Duration| format!("{:.1} 秒", d.as_secs_f64());
        let mut t = String::new();
        if let Some(d) = self.proxy_detect {
            t.push_str(&format!("プロキシの判定 {}・", s(d)));
        }
        t.push_str(&format!("接続・送信 {}・応答待ち {}・本文 {}・{}", s(self.send), s(self.wait), s(self.body), if self.reused { "接続を使い回し" } else { "新しい接続" }));
        if self.retried {
            t.push_str("・切れた接続のため新しい接続でやり直し");
        }
        if self.proxy_auth {
            t.push_str("・プロキシの認証で送り直し");
        }
        if !self.route.is_empty() {
            t.push_str(&format!("・経路：{}", self.route));
        }
        t
    }
}


#[derive(Debug, Clone)]
pub struct Response {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
    pub timing: Timing,
}

impl Response {
    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers.iter().find(|(k, _)| k.eq_ignore_ascii_case(name)).map(|(_, v)| v.as_str())
    }
}

/// 承認済みの接続先と URL が一致するか（ホスト・ポート・スキーム・パスの先頭）
pub fn check_target(approved: &Approved, url: &Url) -> Result<(), String> {
    let base = approved.base();
    let same = url.scheme() == base.scheme()
        && url.host_str().map(|h| h.to_ascii_lowercase()) == base.host_str().map(|h| h.to_ascii_lowercase())
        && url.port_or_known_default() == base.port_or_known_default()
        && url.path().starts_with(base.path().trim_end_matches('/'));
    if !same || !url.username().is_empty() || url.password().is_some() {
        return Err(format!("承認していない接続先には接続しません: {}", url.host_str().unwrap_or("")));
    }
    Ok(())
}

/// 1 回の HTTP 要求を送る。`approved` が無ければ呼び出せない（承認なしの通信を型で防ぐ）。
pub fn send(approved: &Approved, method: &str, url: &Url, headers: &[(&str, String)], body: Option<&[u8]>) -> Result<Response, String> {
    if method != "GET" && method != "POST" {
        return Err("GET / POST 以外の要求は送りません".into());
    }
    if method == "GET" && body.is_some() {
        return Err("取得要求に本文は付けません".into());
    }
    check_target(approved, url)?;
    platform::send(method, url, headers, body)
}

/// Git に渡すプロキシ（http.proxy の値）。アプリの通信で決めた経路と同じにする。
/// 経路が分かっていなければ None（Git に任せる）。直接なら空（Git も直接つなぐ）
pub fn git_proxy(url: &Url) -> Option<String> {
    let (proxy, bypass) = known_route(url)?;
    Some(match proxy {
        Some(list) if !bypassed(url, &bypass) => proxy_url(&list, url.scheme()),
        _ => String::new(),
    })
}

#[cfg(windows)]
fn known_route(url: &Url) -> Option<(Option<String>, String)> {
    platform::known_route(url)
}

#[cfg(not(windows))]
fn known_route(_: &Url) -> Option<(Option<String>, String)> {
    None
}

/// WinHTTP のプロキシの一覧（「host:port」や「http=a:1;https=b:2」）から、scheme に使うものを Git の形（http スキーム付きの host:port）で返す
pub fn proxy_url(list: &str, scheme: &str) -> String {
    let items: Vec<&str> = list.split([';', ' ']).map(str::trim).filter(|s| !s.is_empty()).collect();
    let pick = items
        .iter()
        .find_map(|i| i.strip_prefix(&format!("{scheme}=")))
        .or_else(|| items.iter().find(|i| !i.contains('=')).copied())
        .or_else(|| items.first().and_then(|i| i.split_once('=').map(|x| x.1)))
        .unwrap_or("");
    let host = pick.split_once("://").map_or(pick, |x| x.1);
    if host.is_empty() { String::new() } else { format!("{}://{host}", "http") }
}

/// プロキシを通さない接続先か（WinHTTP の除外の一覧：「<local>」「*.example.com」「10.*」など）
pub fn bypassed(url: &Url, bypass: &str) -> bool {
    let host = url.host_str().unwrap_or("").to_ascii_lowercase();
    bypass.split([';', ' ', ',']).map(|s| s.trim().to_ascii_lowercase()).filter(|s| !s.is_empty()).any(|b| {
        if b == "<local>" {
            return !host.contains('.');
        }
        let b = b.split_once("://").map_or(b.as_str(), |x| x.1);
        match (b.strip_prefix('*'), b.strip_suffix('*')) {
            (Some(rest), _) => host.ends_with(rest),
            (_, Some(head)) => host.starts_with(head),
            _ => host == b,
        }
    })
}

#[cfg(windows)]
mod platform {
    use super::Response;
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
    use std::time::Instant;
    use tauri::Url;

    type H = *mut c_void;

    #[link(name = "winhttp")]
    extern "system" {
        fn WinHttpOpen(agent: *const u16, access: u32, proxy: *const u16, bypass: *const u16, flags: u32) -> H;
        fn WinHttpConnect(s: H, server: *const u16, port: u16, reserved: u32) -> H;
        fn WinHttpOpenRequest(c: H, verb: *const u16, obj: *const u16, ver: *const u16, referrer: *const u16, accept: *const *const u16, flags: u32) -> H;
        fn WinHttpSetOption(h: H, opt: u32, buf: *const c_void, len: u32) -> i32;
        fn WinHttpSetTimeouts(h: H, resolve: i32, connect: i32, send: i32, recv: i32) -> i32;
        fn WinHttpSendRequest(h: H, headers: *const u16, hlen: u32, opt: *const c_void, optlen: u32, total: u32, ctx: usize) -> i32;
        fn WinHttpReceiveResponse(h: H, reserved: *mut c_void) -> i32;
        fn WinHttpQueryHeaders(h: H, level: u32, name: *const u16, buf: *mut c_void, len: *mut u32, index: *mut u32) -> i32;
        fn WinHttpQueryDataAvailable(h: H, avail: *mut u32) -> i32;
        fn WinHttpReadData(h: H, buf: *mut c_void, toread: u32, read: *mut u32) -> i32;
        fn WinHttpQueryAuthSchemes(h: H, supported: *mut u32, first: *mut u32, target: *mut u32) -> i32;
        fn WinHttpSetCredentials(h: H, target: u32, scheme: u32, user: *const u16, pass: *const u16, params: *mut c_void) -> i32;
        fn WinHttpCloseHandle(h: H) -> i32;
        fn WinHttpGetIEProxyConfigForCurrentUser(cfg: *mut IeProxyConfig) -> i32;
        fn WinHttpGetProxyForUrl(s: H, url: *const u16, opts: *mut AutoProxyOptions, info: *mut ProxyInfo) -> i32;
        fn WinHttpGetDefaultProxyConfiguration(info: *mut ProxyInfo) -> i32;
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetLastError() -> u32;
        fn GlobalFree(p: *mut c_void) -> *mut c_void;
    }

    /// Windows の「プロキシ」の設定（ユーザーごと）
    #[repr(C)]
    struct IeProxyConfig {
        auto_detect: i32,
        auto_config_url: *mut u16,
        proxy: *mut u16,
        bypass: *mut u16,
    }
    #[repr(C)]
    struct AutoProxyOptions {
        flags: u32,
        auto_detect_flags: u32,
        auto_config_url: *const u16,
        reserved1: *mut c_void,
        reserved2: u32,
        auto_logon: i32,
    }
    #[repr(C)]
    struct ProxyInfo {
        access_type: u32,
        proxy: *mut u16,
        bypass: *mut u16,
    }
    const ACCESS_TYPE_NO_PROXY: u32 = 1;
    const ACCESS_TYPE_NAMED_PROXY: u32 = 3;
    const OPTION_PROXY: u32 = 38;
    const AUTOPROXY_AUTO_DETECT: u32 = 1;
    const AUTOPROXY_CONFIG_URL: u32 = 2;
    const AUTO_DETECT_TYPE_DHCP: u32 = 1;
    const AUTO_DETECT_TYPE_DNS_A: u32 = 2;

    /// Windows が確保した文字列を受け取って解放する（空なら None）
    unsafe fn take(p: *mut u16) -> Option<String> {
        if p.is_null() {
            return None;
        }
        let mut n = 0;
        while *p.add(n) != 0 {
            n += 1;
        }
        let s = String::from_utf16_lossy(std::slice::from_raw_parts(p, n));
        GlobalFree(p as *mut c_void);
        Some(s.trim().to_string()).filter(|s| !s.is_empty())
    }

    /// 通信の経路：プロキシ（と除外の一覧）か直接か、とその決め方
    #[derive(Clone)]
    struct Route {
        proxy: Option<(String, String)>,
        how: String,
        /// 設定・自動構成スクリプト・自動検出で決まった経路か（false なら、探しきれずに選んだ仮の経路）
        certain: bool,
    }

    /// 決めた経路（接続先ごと）。プロキシを探すのは起動して最初の 1 回だけ
    static ROUTE: std::sync::Mutex<Vec<(String, Route)>> = std::sync::Mutex::new(Vec::new());
    /// 裏で探した結果・上限までに探し終わらなかった結果（次の通信から使う）
    static LATE: std::sync::Mutex<Vec<(String, Route)>> = std::sync::Mutex::new(Vec::new());

    fn put(list: &mut Vec<(String, Route)>, origin: String, r: Route) {
        list.retain(|(o, _)| *o != origin);
        list.push((origin, r));
    }

    fn origin_of(url: &Url) -> String {
        format!("{}://{}:{}", url.scheme(), url.host_str().unwrap_or(""), url.port_or_known_default().unwrap_or(0))
    }

    /// プロキシを裏で探し、結果を LATE に置く（次の通信から使う）
    fn detect_in_background(url: &Url) {
        let (u, o) = (url.clone(), origin_of(url));
        std::thread::spawn(move || {
            let r = unsafe { detect_route(&u) };
            put(&mut LATE.lock().unwrap_or_else(|e| e.into_inner()), o, r);
        });
    }

    /// この要求の経路。2 つ目の値は、覚えた経路（前回の経路・この起動で決めた経路）かどうか。
    /// redetect なら、覚えた経路を使わずに探し直す
    fn route_for(url: &Url, timing: &mut super::Timing, redetect: bool) -> (Route, bool) {
        let origin = origin_of(url);
        if !redetect {
            let mut g = ROUTE.lock().unwrap_or_else(|e| e.into_inner());
            let late = {
                let mut l = LATE.lock().unwrap_or_else(|e| e.into_inner());
                let i = l.iter().position(|(o, _)| *o == origin);
                i.map(|i| l.remove(i).1)
            };
            // 探しきれなかった仮の経路で、いま使えている経路を置き換えない
            if let Some(r) = late.filter(|r| r.certain) {
                put(&mut g, origin.clone(), Route { how: format!("{}（裏で判定）", r.how), ..r });
            }
            if let Some((_, r)) = g.iter().find(|(o, _)| *o == origin) {
                timing.route = r.how.clone();
                return (r.clone(), true);
            }
            // 起動して最初の通信：前回つながった経路があれば、探さずにすぐ使う（新しい結果は裏で探しておく）
            if let Some(s) = super::load_saved_route(&origin) {
                let r = Route { proxy: s.proxy.map(|p| (p, s.bypass)), how: format!("前回の経路（{}）", s.how), certain: true };
                timing.route = r.how.clone();
                put(&mut g, origin, r.clone());
                detect_in_background(url);
                return (r, true);
            }
        }
        // 探している間（最長で PROXY_DETECT_LIMIT）は ROUTE を握らない（ほかの要求を待たせない）
        let t = Instant::now();
        let (tx, rx) = std::sync::mpsc::channel();
        let (u, o) = (url.clone(), origin.clone());
        std::thread::spawn(move || {
            let r = unsafe { detect_route(&u) };
            if let Err(e) = tx.send(r) {
                put(&mut LATE.lock().unwrap_or_else(|e| e.into_inner()), o, e.0);
            }
        });
        let got = rx.recv_timeout(super::PROXY_DETECT_LIMIT);
        drop(rx);
        let r = got.unwrap_or_else(|_| Route {
            certain: false,
            proxy: None,
            how: format!("プロキシの判定が {} 秒で終わらないため直接接続", super::PROXY_DETECT_LIMIT.as_secs()),
        });
        timing.proxy_detect = Some(t.elapsed());
        timing.route = r.how.clone();
        put(&mut ROUTE.lock().unwrap_or_else(|e| e.into_inner()), origin, r.clone());
        (r, false)
    }

    /// 決めた経路（この起動で決めたもの、無ければ前回の経路）。分からなければ None
    pub fn known_route(url: &Url) -> Option<(Option<String>, String)> {
        let origin = origin_of(url);
        if let Some((_, r)) = ROUTE.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|(o, _)| *o == origin) {
            return Some(match &r.proxy {
                Some((p, b)) => (Some(p.clone()), b.clone()),
                None => (None, String::new()),
            });
        }
        super::load_saved_route(&origin).map(|s| (s.proxy, s.bypass))
    }

    /// つながった経路を覚えておく（次に起動したとき、探さずにすぐ使う）
    fn remember(url: &Url, r: &Route) {
        let how = r.how.trim_start_matches("前回の経路（").trim_end_matches('）').to_string();
        let (proxy, bypass) = match &r.proxy {
            Some((p, b)) => (Some(p.clone()), b.clone()),
            None => (None, String::new()),
        };
        super::save_route(&super::SavedRoute { origin: origin_of(url), proxy, bypass, how });
    }

    /// Windows のプロキシの設定から経路を決める（ブラウザーと同じ順）。
    /// 自動構成スクリプト・自動検出は待ち時間を短くして探し、見つからなければ手動設定・直接にする
    unsafe fn detect_route(url: &Url) -> Route {
        if let Some((proxy, certain)) = super::fake_detect() {
            return Route { proxy: proxy.map(|p| (p, String::new())), how: "テスト用の判定".into(), certain };
        }
        let mut cfg = IeProxyConfig { auto_detect: 0, auto_config_url: null_mut(), proxy: null_mut(), bypass: null_mut() };
        let have = WinHttpGetIEProxyConfigForCurrentUser(&mut cfg) != 0;
        let (auto, pac, manual, bypass) = if have {
            (cfg.auto_detect != 0, take(cfg.auto_config_url), take(cfg.proxy), take(cfg.bypass))
        } else {
            (false, None, None, None)
        };
        let manual_route = |how: &str| manual.clone().map(|m| Route { how: format!("{}：{} 経由", how, m), proxy: Some((m, bypass.clone().unwrap_or_default())), certain: true });
        match super::proxy_plan(auto, pac.is_some(), manual.is_some()) {
            super::ProxyPlan::Auto => {
                let mut tried = Vec::new();
                if let Some(p) = &pac {
                    match ask_proxy(url, AUTOPROXY_CONFIG_URL, Some(p)) {
                        Ok(r) => return Route { how: format!("自動構成スクリプト（{}）で{}", p, r.how), ..r },
                        Err(code) => tried.push(format!("自動構成スクリプトで見つからず（コード {}）", code)),
                    }
                }
                if auto {
                    match ask_proxy(url, AUTOPROXY_AUTO_DETECT, None) {
                        Ok(r) => return Route { how: format!("自動検出で{}", r.how), ..r },
                        Err(code) => tried.push(format!("自動検出で見つからず（コード {}）", code)),
                    }
                }
                let note = tried.join("・");
                let r = manual_route(&format!("{}、手動設定", note)).unwrap_or(Route { proxy: None, how: format!("{}、直接接続", note), certain: false });
                Route { certain: false, ..r }
            }
            super::ProxyPlan::Manual => manual_route("手動設定").unwrap_or(Route { proxy: None, how: "直接接続".into(), certain: true }),
            super::ProxyPlan::Direct => {
                // netsh winhttp set proxy で設定したプロキシ
                let mut info = ProxyInfo { access_type: 0, proxy: null_mut(), bypass: null_mut() };
                if WinHttpGetDefaultProxyConfiguration(&mut info) != 0 {
                    let (p, b) = (take(info.proxy), take(info.bypass));
                    if let (ACCESS_TYPE_NAMED_PROXY, Some(p)) = (info.access_type, p) {
                        return Route { how: format!("WinHTTP の設定：{} 経由", p), proxy: Some((p, b.unwrap_or_default())), certain: true };
                    }
                }
                Route { proxy: None, how: "直接接続（プロキシの設定なし）".into(), certain: true }
            }
        }
    }

    /// 自動構成スクリプト・自動検出でプロキシを探す（待ち時間を短くした専用のセッションで）
    unsafe fn ask_proxy(url: &Url, flags: u32, pac: Option<&str>) -> Result<Route, u32> {
        let agent = w("EasyMarkdownReview");
        let ds = Handle(WinHttpOpen(agent.as_ptr(), ACCESS_TYPE_NO_PROXY, null(), null(), 0));
        if ds.0.is_null() {
            return Err(GetLastError());
        }
        let [a, b, c, d] = super::PROXY_DETECT_TIMEOUTS;
        WinHttpSetTimeouts(ds.0, a, b, c, d);
        let wpac = pac.map(w);
        let mut opts = AutoProxyOptions {
            flags,
            auto_detect_flags: if flags & AUTOPROXY_AUTO_DETECT != 0 { AUTO_DETECT_TYPE_DHCP | AUTO_DETECT_TYPE_DNS_A } else { 0 },
            auto_config_url: wpac.as_ref().map_or(null(), |v| v.as_ptr()),
            reserved1: null_mut(),
            reserved2: 0,
            auto_logon: 1,
        };
        let mut info = ProxyInfo { access_type: 0, proxy: null_mut(), bypass: null_mut() };
        let wurl = w(url.as_str());
        if WinHttpGetProxyForUrl(ds.0, wurl.as_ptr(), &mut opts, &mut info) == 0 {
            return Err(GetLastError());
        }
        let (p, b) = (take(info.proxy), take(info.bypass));
        Ok(match (info.access_type, p) {
            (ACCESS_TYPE_NAMED_PROXY, Some(p)) => Route { how: format!("{} 経由", p), proxy: Some((p, b.unwrap_or_default())), certain: true },
            _ => Route { proxy: None, how: "直接接続".into(), certain: true },
        })
    }

    /// 要求に経路を設定する
    unsafe fn apply_route(req: H, r: &Route) {
        let (wp, wb) = match &r.proxy {
            Some((p, b)) => (Some(w(p)), Some(w(b))),
            None => (None, None),
        };
        let info = ProxyInfo {
            access_type: if wp.is_some() { ACCESS_TYPE_NAMED_PROXY } else { ACCESS_TYPE_NO_PROXY },
            proxy: wp.as_ref().map_or(null_mut(), |v| v.as_ptr() as *mut u16),
            bypass: wb.as_ref().filter(|v| v.len() > 1).map_or(null_mut(), |v| v.as_ptr() as *mut u16),
        };
        WinHttpSetOption(req, OPTION_PROXY, &info as *const ProxyInfo as *const c_void, std::mem::size_of::<ProxyInfo>() as u32);
    }

    const FLAG_SECURE: u32 = 0x0080_0000;
    const FLAG_ESCAPE_DISABLE: u32 = 0x40;
    const FLAG_ESCAPE_DISABLE_QUERY: u32 = 0x80;
    const OPTION_REDIRECT_POLICY: u32 = 88;
    const REDIRECT_POLICY_NEVER: u32 = 0;
    const OPTION_SECURE_PROTOCOLS: u32 = 84;
    const PROTOCOL_TLS1_2: u32 = 0x800;
    const PROTOCOL_TLS1_3: u32 = 0x2000;
    const OPTION_AUTOLOGON_POLICY: u32 = 77;
    const AUTOLOGON_LOW: u32 = 0;
    const OPTION_DISABLE_FEATURE: u32 = 63;
    const DISABLE_COOKIES: u32 = 0x1;
    const QUERY_STATUS_CODE: u32 = 19;
    const QUERY_RAW_HEADERS_CRLF: u32 = 22;
    const QUERY_FLAG_NUMBER: u32 = 0x2000_0000;
    const AUTH_TARGET_PROXY: u32 = 1;
    const AUTH_SCHEME_NTLM: u32 = 0x2;
    const AUTH_SCHEME_NEGOTIATE: u32 = 0x10;

    fn w(s: &str) -> Vec<u16> {
        s.encode_utf16().chain(std::iter::once(0)).collect()
    }

    struct Handle(H);
    impl Drop for Handle {
        fn drop(&mut self) {
            if !self.0.is_null() {
                unsafe { WinHttpCloseHandle(self.0) };
            }
        }
    }

    fn last_error(what: &str) -> String {
        describe(unsafe { GetLastError() }, what)
    }

    fn describe(code: u32, what: &str) -> String {
        let msg = match code {
            12002 => "応答がありません（タイムアウト）",
            12007 => "サーバー名を解決できません（URL・ネットワーク接続を確認してください）",
            12029 => "サーバーに接続できません（URL・プロキシ設定を確認してください）",
            12030 | 12152 => "接続が切断されました",
            12175 | 12045 | 12038 | 12037 | 12044 => {
                "サーバー証明書を確認できません（社内の証明書が Windows に登録されているか確認してください）"
            }
            12180 => "プロキシの自動構成スクリプトを取得できません",
            12167 => "プロキシの自動構成スクリプトを実行できません",
            _ => "通信に失敗しました",
        };
        format!("{}（{}、コード {}）", msg, what, code)
    }

    fn set_u32(h: H, opt: u32, v: u32) -> bool {
        unsafe { WinHttpSetOption(h, opt, &v as *const u32 as *const c_void, 4) != 0 }
    }

    /// アプリ全体で 1 つの通信セッション。
    /// プロキシの判定と、サーバーとの接続（TLS を含む）を要求ごとにやり直さないので、サーバーにも負担が少ない。
    /// ただし前の通信から IDLE_RENEW 以上あいたら、切れているかもしれない接続を捨てて新しくする
    struct Sess {
        h: usize,
        last: Option<Instant>,
        /// 通信中の要求の数（0 になるまで、捨てたセッションを閉じない）
        busy: usize,
        retired: Vec<usize>,
    }
    static SESSION: std::sync::Mutex<Sess> = std::sync::Mutex::new(Sess { h: 0, last: None, busy: 0, retired: Vec::new() });

    /// 要求に使うセッションを借りる。2 つ目の値は、使い回しかどうか
    unsafe fn acquire(force_new: bool) -> Result<(H, bool), String> {
        let mut s = SESSION.lock().unwrap_or_else(|e| e.into_inner());
        if s.h != 0 && super::should_renew(s.last, Instant::now(), force_new) {
            let old = s.h;
            s.retired.push(old);
            s.h = 0;
        }
        let reused = s.h != 0;
        if s.h == 0 {
            s.h = open_session()? as usize;
        }
        s.busy += 1;
        Ok((s.h as H, reused))
    }

    /// 借りたセッションを返す。通信中の要求が無くなったら、捨てたセッションを閉じる
    fn release() {
        let mut s = SESSION.lock().unwrap_or_else(|e| e.into_inner());
        s.busy = s.busy.saturating_sub(1);
        s.last = Some(Instant::now());
        if s.busy == 0 {
            for h in s.retired.drain(..) {
                unsafe { WinHttpCloseHandle(h as H) };
            }
        }
    }

    unsafe fn open_session() -> Result<H, String> {
        let agent = w("EasyMarkdownReview");
        // プロキシは要求ごとに route_for で決めて設定する（Windows の自動検出に任せると、起動して最初の要求で長く待つことがある）
        let h = WinHttpOpen(agent.as_ptr(), ACCESS_TYPE_NO_PROXY, null(), null(), 0);
        if h.is_null() {
            return Err(last_error("初期化"));
        }
        WinHttpSetTimeouts(h, 15_000, 15_000, 30_000, 60_000);
        if !set_u32(h, OPTION_SECURE_PROTOCOLS, PROTOCOL_TLS1_2 | PROTOCOL_TLS1_3) {
            set_u32(h, OPTION_SECURE_PROTOCOLS, PROTOCOL_TLS1_2);
        }
        Ok(h)
    }

    /// 失敗の内容（画面に出す文）と、Windows のエラーコード
    struct Fail {
        message: String,
        code: u32,
    }

    fn fail(what: &str) -> Fail {
        let code = unsafe { GetLastError() };
        Fail { message: describe(code, what), code }
    }

    pub fn send(method: &str, url: &Url, headers: &[(&str, String)], body: Option<&[u8]>) -> Result<Response, String> {
        let t0 = Instant::now();
        let mut timing = super::Timing::default();
        let mut retried = false;
        let mut redetect = false;
        loop {
            let (route, from_memory) = route_for(url, &mut timing, redetect);
            let (session, reused) = unsafe { acquire(retried)? };
            timing.reused = reused;
            timing.retried = retried;
            let r = unsafe { send_once(session, method, url, headers, body, &route, &mut timing) };
            release();
            match r {
                Ok(mut resp) => {
                    // 返事が来た経路を覚える。遅かったときは、呼び出し側（api.rs）がこの内訳つきで記録する
                    remember(url, &route);
                    resp.timing = timing;
                    return Ok(resp);
                }
                Err(f) if super::should_redetect(method, f.code, from_memory, retried) => {
                    log_failure(method, url, t0, &timing, &f.message);
                    retried = true;
                    redetect = true;
                }
                Err(f) if super::should_retry(method, f.code, reused, retried) => {
                    log_failure(method, url, t0, &timing, &f.message);
                    retried = true;
                }
                Err(f) => {
                    log_failure(method, url, t0, &timing, &f.message);
                    return Err(f.message);
                }
            }
        }
    }

    /// 失敗した通信は、どこで待ったかを記録する（遅い原因がサーバー・プロキシ・回線のどこかを調べるため）
    fn log_failure(method: &str, url: &Url, t0: Instant, t: &super::Timing, err: &str) {
        let total = t0.elapsed().as_secs_f64();
        crate::applog::error("GitLab 通信の内訳", &format!("{} {} → {:.1} 秒で失敗：{}（{}）", method, url.path(), total, err, t.describe()));
    }

    unsafe fn send_once(session: H, method: &str, url: &Url, headers: &[(&str, String)], body: Option<&[u8]>, route: &Route, timing: &mut super::Timing) -> Result<Response, Fail> {
        let failed = |m: &str| Fail { message: m.to_string(), code: 0 };
        let host = url.host_str().ok_or_else(|| failed("ホスト名がありません"))?;
        let https = url.scheme() == "https";
        let port = url.port_or_known_default().unwrap_or(if https { 443 } else { 80 });
        let mut object = url.path().to_string();
        if let Some(q) = url.query() {
            object.push('?');
            object.push_str(q);
        }
        {
            let whost = w(host);
            let conn = Handle(WinHttpConnect(session, whost.as_ptr(), port, 0));
            if conn.0.is_null() {
                return Err(fail("接続"));
            }
            let verb = w(method);
            let wobj = w(&object);
            let mut flags = FLAG_ESCAPE_DISABLE | FLAG_ESCAPE_DISABLE_QUERY;
            if https {
                flags |= FLAG_SECURE;
            }
            let req = Handle(WinHttpOpenRequest(conn.0, verb.as_ptr(), wobj.as_ptr(), null(), null(), null(), flags));
            if req.0.is_null() {
                return Err(fail("要求の作成"));
            }
            // 経路（プロキシか直接か）。Windows の設定から決め、2 回目からは覚えた結果を使う
            apply_route(req.0, route);
            // 転送には従わない・Cookie を保存しない・社内プロキシにはログオン資格情報で認証
            set_u32(req.0, OPTION_REDIRECT_POLICY, REDIRECT_POLICY_NEVER);
            set_u32(req.0, OPTION_DISABLE_FEATURE, DISABLE_COOKIES);
            set_u32(req.0, OPTION_AUTOLOGON_POLICY, AUTOLOGON_LOW);

            let mut hdr = String::new();
            for (k, v) in headers {
                if k.contains(['\r', '\n', ':']) || v.contains(['\r', '\n']) {
                    return Err(failed("ヘッダーが不正です"));
                }
                hdr.push_str(&format!("{}: {}\r\n", k, v));
            }
            let whdr: Vec<u16> = hdr.encode_utf16().collect();
            let (bptr, blen) = match body {
                Some(b) => (b.as_ptr() as *const c_void, b.len() as u32),
                None => (null(), 0),
            };
            let mut proxy_auth_tried = false;
            loop {
                let hp = if whdr.is_empty() { null() } else { whdr.as_ptr() };
                let t = Instant::now();
                let sent = WinHttpSendRequest(req.0, hp, whdr.len() as u32, bptr, blen, blen, 0);
                timing.send += t.elapsed();
                if sent == 0 {
                    return Err(fail("送信"));
                }
                let t = Instant::now();
                let got = WinHttpReceiveResponse(req.0, null_mut());
                timing.wait += t.elapsed();
                if got == 0 {
                    return Err(fail("受信"));
                }
                let mut status: u32 = 0;
                let mut len: u32 = 4;
                if WinHttpQueryHeaders(req.0, QUERY_STATUS_CODE | QUERY_FLAG_NUMBER, null(), &mut status as *mut u32 as *mut c_void, &mut len, null_mut()) == 0 {
                    return Err(fail("応答の解析"));
                }
                if status == 407 && !proxy_auth_tried {
                    proxy_auth_tried = true;
                    timing.proxy_auth = true;
                    let (mut sup, mut first, mut target) = (0u32, 0u32, 0u32);
                    if WinHttpQueryAuthSchemes(req.0, &mut sup, &mut first, &mut target) != 0 {
                        let scheme = if sup & AUTH_SCHEME_NEGOTIATE != 0 {
                            AUTH_SCHEME_NEGOTIATE
                        } else if sup & AUTH_SCHEME_NTLM != 0 {
                            AUTH_SCHEME_NTLM
                        } else {
                            0
                        };
                        if scheme != 0 && WinHttpSetCredentials(req.0, AUTH_TARGET_PROXY, scheme, null(), null(), null_mut()) != 0 {
                            drain(req.0);
                            continue;
                        }
                    }
                }
                let headers = raw_headers(req.0);
                let t = Instant::now();
                let body = read_body(req.0);
                timing.body += t.elapsed();
                return Ok(Response { status: status as u16, headers, body: body?, timing: super::Timing::default() });
            }
        }
    }

    unsafe fn drain(h: H) {
        let _ = read_body(h);
    }

    unsafe fn raw_headers(h: H) -> Vec<(String, String)> {
        let mut len: u32 = 0;
        WinHttpQueryHeaders(h, QUERY_RAW_HEADERS_CRLF, null(), null_mut(), &mut len, null_mut());
        if len == 0 {
            return vec![];
        }
        let mut buf = vec![0u16; (len as usize) / 2 + 1];
        if WinHttpQueryHeaders(h, QUERY_RAW_HEADERS_CRLF, null(), buf.as_mut_ptr() as *mut c_void, &mut len, null_mut()) == 0 {
            return vec![];
        }
        let s = String::from_utf16_lossy(&buf[..(len as usize) / 2]);
        s.lines()
            .skip(1)
            .filter_map(|l| l.split_once(':').map(|(k, v)| (k.trim().to_string(), v.trim().to_string())))
            .collect()
    }

    unsafe fn read_body(h: H) -> Result<Vec<u8>, Fail> {
        let mut out = Vec::new();
        loop {
            let mut avail: u32 = 0;
            if WinHttpQueryDataAvailable(h, &mut avail) == 0 {
                return Err(fail("受信"));
            }
            if avail == 0 {
                break;
            }
            let max = crate::limits::max_body_bytes();
            if out.len() + avail as usize > max {
                return Err(Fail { message: format!("応答が大きすぎます（{}MB 超）", max / 1024 / 1024), code: 0 });
            }
            let start = out.len();
            out.resize(start + avail as usize, 0);
            let mut read: u32 = 0;
            if WinHttpReadData(h, out[start..].as_mut_ptr() as *mut c_void, avail, &mut read) == 0 {
                return Err(fail("受信"));
            }
            out.truncate(start + read as usize);
            if read == 0 {
                break;
            }
        }
        Ok(out)
    }
}

#[cfg(not(windows))]
mod platform {
    use super::Response;
    use tauri::Url;
    pub fn send(_: &str, _: &Url, _: &[(&str, String)], _: Option<&[u8]>) -> Result<Response, String> {
        Err("GitLab 連携は Windows でのみ利用できます".into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn git_proxy_follows_winhttp_lists() {
        assert_eq!(proxy_url("proxy.corp:8080", "https"), "http://proxy.corp:8080");
        assert_eq!(proxy_url("http=a:1;https=b:2", "https"), "http://b:2");
        assert_eq!(proxy_url("http=a:1", "https"), "http://a:1");
        let u = Url::parse("https://gitlab.corp.example/").unwrap();
        assert!(bypassed(&u, "<local>;*.corp.example"));
        assert!(!bypassed(&u, "<local>;*.other"));
        assert!(bypassed(&Url::parse("http://gitlab/").unwrap(), "<local>"));
        assert!(bypassed(&Url::parse("http://10.1.2.3/").unwrap(), "10.*"));
    }

    #[test]
    fn renew_after_idle() {
        let now = Instant::now();
        // 初めての通信・続けての通信は使い回す
        assert!(!should_renew(None, now, false));
        assert!(!should_renew(Some(now), now + Duration::from_secs(59), false));
        // 1 分以上あいたら新しくつなぐ。やり直しのときはいつも新しく
        assert!(should_renew(Some(now), now + IDLE_RENEW, false));
        assert!(should_renew(Some(now), now, true));
    }

    #[test]
    fn retry_only_stale_get_once() {
        // 使い回した接続での「応答なし」「切断」は、新しい接続で 1 回だけやり直す
        for code in [12002, 12030, 12152] {
            assert!(should_retry("GET", code, true, false), "{code}");
        }
        assert!(!should_retry("GET", 12002, true, true), "2 回目はやり直さない");
        assert!(!should_retry("GET", 12002, false, false), "新しい接続での失敗は、やり直しても同じ");
        assert!(!should_retry("POST", 12002, true, false), "ログイン（POST）は送り直さない");
        assert!(!should_retry("GET", 12007, true, false), "名前が引けないのは接続の切れではない");
        assert!(!should_retry("GET", 12175, true, false), "証明書のエラーはやり直さない");
    }

    #[test]
    fn redetect_only_when_remembered_route_fails() {
        // 覚えた経路で、名前が引けない・接続できない・応答がない・切れたときは、探し直して 1 回だけ送り直す
        for code in [12002, 12007, 12029, 12030, 12152] {
            assert!(should_redetect("GET", code, true, false), "{code}");
        }
        assert!(!should_redetect("GET", 12029, false, false), "いま探した経路なら、探し直しても同じ");
        assert!(!should_redetect("GET", 12029, true, true), "送り直しは 1 回だけ");
        assert!(!should_redetect("POST", 12029, true, false), "ログインは送り直さない");
        assert!(!should_redetect("GET", 12175, true, false), "証明書のエラーは経路の問題ではない");
    }

    #[test]
    fn saved_route_round_trip() {
        let dir = std::env::temp_dir().join(format!("emr-route-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        use_route_file(dir.join("gitlab-route.json"));
        let r = SavedRoute { origin: "https://gitlab.example.test:443".into(), proxy: Some("proxy.example.test:8080".into()), bypass: "<local>".into(), how: "自動検出で proxy.example.test:8080 経由".into() };
        save_route(&r);
        assert_eq!(load_saved_route("https://gitlab.example.test:443"), Some(r));
        assert_eq!(load_saved_route("https://other.example.test:443"), None, "別の接続先には使わない");
        let s = std::fs::read_to_string(dir.join("gitlab-route.json")).unwrap();
        assert!(!s.to_lowercase().contains("token") && !s.to_lowercase().contains("password"), "認証情報は書かない");
    }

    #[test]
    fn proxy_is_chosen_like_browsers() {
        // 自動構成スクリプト・自動検出が先、次に手動設定、何もなければ直接
        assert_eq!(proxy_plan(true, false, false), ProxyPlan::Auto);
        assert_eq!(proxy_plan(false, true, true), ProxyPlan::Auto);
        assert_eq!(proxy_plan(false, false, true), ProxyPlan::Manual);
        assert_eq!(proxy_plan(false, false, false), ProxyPlan::Direct);
        // 探すときの待ち時間は、通常の上限（60 秒）よりずっと短い
        assert!(PROXY_DETECT_TIMEOUTS.iter().all(|&ms| ms <= 5_000));
        assert!(PROXY_DETECT_LIMIT <= Duration::from_secs(60), "探すのを待つのは、通常の応答待ちの上限まで");
    }

    #[test]
    fn timing_is_described_in_japanese() {
        let t = Timing { send: Duration::from_millis(100), wait: Duration::from_secs(60), body: Duration::ZERO, reused: true, retried: true, proxy_auth: false, ..Default::default() };
        let s = t.describe();
        assert!(s.contains("接続・送信 0.1 秒") && s.contains("応答待ち 60.0 秒") && s.contains("接続を使い回し") && s.contains("新しい接続でやり直し"), "{s}");
        assert!(Timing::default().describe().contains("新しい接続"));
        let first = Timing { proxy_detect: Some(Duration::from_millis(3200)), route: "自動検出で見つからず（コード 12180）、直接接続".into(), ..Default::default() };
        let s = first.describe();
        assert!(s.starts_with("プロキシの判定 3.2 秒・") && s.ends_with("経路：自動検出で見つからず（コード 12180）、直接接続"), "{s}");
    }
}
