//! GitLab 連携専用の HTTP 通信（Windows 標準の WinHTTP を使用。HTTP クレートは使わない）。
//!
//! このアプリで外部と通信するのはこのファイルだけ（tests/no_network.rs で検査）。
//! - 送信できるのは `Approved`（ユーザーが承認した接続先）と同じホスト・ポート・スキームの URL だけ
//! - 転送（リダイレクト）には従わない（承認していない接続先へ行かない）
//! - Windows のプロキシ設定（自動構成スクリプトを含む）と、Windows に登録された証明書をそのまま使う
//! - 社内プロキシの認証は Windows のログオン資格情報（NTLM / Negotiate）で行う

use super::Approved;
use tauri::Url;


#[derive(Debug, Clone)]
pub struct Response {
    pub status: u16,
    pub headers: Vec<(String, String)>,
    pub body: Vec<u8>,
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

#[cfg(windows)]
mod platform {
    use super::Response;
    use std::ffi::c_void;
    use std::ptr::{null, null_mut};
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
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetLastError() -> u32;
    }

    const ACCESS_TYPE_AUTOMATIC_PROXY: u32 = 4;
    const ACCESS_TYPE_DEFAULT_PROXY: u32 = 0;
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
        let code = unsafe { GetLastError() };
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

    /// アプリ全体で 1 つの通信セッション（アプリを閉じるまで使い回す）。
    /// プロキシの判定と、サーバーとの接続（TLS を含む）を要求ごとにやり直さないので、サーバーにも負担が少ない
    static SESSION: std::sync::Mutex<usize> = std::sync::Mutex::new(0);

    unsafe fn session() -> Result<H, String> {
        let mut s = SESSION.lock().unwrap_or_else(|e| e.into_inner());
        if *s != 0 {
            return Ok(*s as H);
        }
        let agent = w("EasyMarkdownReview");
        // Windows 8.1 以降は自動プロキシ（WPAD / 自動構成スクリプト / 手動設定）を使う
        let mut h = WinHttpOpen(agent.as_ptr(), ACCESS_TYPE_AUTOMATIC_PROXY, null(), null(), 0);
        if h.is_null() {
            h = WinHttpOpen(agent.as_ptr(), ACCESS_TYPE_DEFAULT_PROXY, null(), null(), 0);
        }
        if h.is_null() {
            return Err(last_error("初期化"));
        }
        WinHttpSetTimeouts(h, 15_000, 15_000, 30_000, 60_000);
        if !set_u32(h, OPTION_SECURE_PROTOCOLS, PROTOCOL_TLS1_2 | PROTOCOL_TLS1_3) {
            set_u32(h, OPTION_SECURE_PROTOCOLS, PROTOCOL_TLS1_2);
        }
        *s = h as usize;
        Ok(h)
    }

    pub fn send(method: &str, url: &Url, headers: &[(&str, String)], body: Option<&[u8]>) -> Result<Response, String> {
        let host = url.host_str().ok_or("ホスト名がありません")?;
        let https = url.scheme() == "https";
        let port = url.port_or_known_default().unwrap_or(if https { 443 } else { 80 });
        let mut object = url.path().to_string();
        if let Some(q) = url.query() {
            object.push('?');
            object.push_str(q);
        }
        unsafe {
            let session = session()?;
            let whost = w(host);
            let conn = Handle(WinHttpConnect(session, whost.as_ptr(), port, 0));
            if conn.0.is_null() {
                return Err(last_error("接続"));
            }
            let verb = w(method);
            let wobj = w(&object);
            let mut flags = FLAG_ESCAPE_DISABLE | FLAG_ESCAPE_DISABLE_QUERY;
            if https {
                flags |= FLAG_SECURE;
            }
            let req = Handle(WinHttpOpenRequest(conn.0, verb.as_ptr(), wobj.as_ptr(), null(), null(), null(), flags));
            if req.0.is_null() {
                return Err(last_error("要求の作成"));
            }
            // 転送には従わない・Cookie を保存しない・社内プロキシにはログオン資格情報で認証
            set_u32(req.0, OPTION_REDIRECT_POLICY, REDIRECT_POLICY_NEVER);
            set_u32(req.0, OPTION_DISABLE_FEATURE, DISABLE_COOKIES);
            set_u32(req.0, OPTION_AUTOLOGON_POLICY, AUTOLOGON_LOW);

            let mut hdr = String::new();
            for (k, v) in headers {
                if k.contains(['\r', '\n', ':']) || v.contains(['\r', '\n']) {
                    return Err("ヘッダーが不正です".into());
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
                if WinHttpSendRequest(req.0, hp, whdr.len() as u32, bptr, blen, blen, 0) == 0 {
                    return Err(last_error("送信"));
                }
                if WinHttpReceiveResponse(req.0, null_mut()) == 0 {
                    return Err(last_error("受信"));
                }
                let mut status: u32 = 0;
                let mut len: u32 = 4;
                if WinHttpQueryHeaders(req.0, QUERY_STATUS_CODE | QUERY_FLAG_NUMBER, null(), &mut status as *mut u32 as *mut c_void, &mut len, null_mut()) == 0 {
                    return Err(last_error("応答の解析"));
                }
                if status == 407 && !proxy_auth_tried {
                    proxy_auth_tried = true;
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
                let body = read_body(req.0)?;
                return Ok(Response { status: status as u16, headers, body });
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

    unsafe fn read_body(h: H) -> Result<Vec<u8>, String> {
        let mut out = Vec::new();
        loop {
            let mut avail: u32 = 0;
            if WinHttpQueryDataAvailable(h, &mut avail) == 0 {
                return Err(last_error("受信"));
            }
            if avail == 0 {
                break;
            }
            let max = crate::limits::max_body_bytes();
            if out.len() + avail as usize > max {
                return Err(format!("応答が大きすぎます（{}MB 超）", max / 1024 / 1024));
            }
            let start = out.len();
            out.resize(start + avail as usize, 0);
            let mut read: u32 = 0;
            if WinHttpReadData(h, out[start..].as_mut_ptr() as *mut c_void, avail, &mut read) == 0 {
                return Err(last_error("受信"));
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
