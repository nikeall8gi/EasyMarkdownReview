//! 外部通信ポリシー。
//!
//! 方針:
//! 1. 汎用の HTTP クライアントを内蔵しない（Cargo 依存に含めない。tests/no_network.rs で検査）。
//!    例外は GitLab 連携のみ（Windows 標準の WinHTTP を src/gitlab/http.rs から、Git を src/gitlab/git.rs からだけ使う）。
//! 2. WebView 側は CSP で `connect-src` を IPC のみに制限し、外部画像・外部スクリプトも読み込まない。
//! 3. 開いた文書の内容をアプリが外部へ送信する経路は存在しない。
//! 4. どうしても外部へ出る操作（文書内リンクを既定ブラウザで開く、GitLab 連携）は、
//!    必ず Rust 側のネイティブ確認ダイアログでユーザーの承認を得てから行う。
//!    （JavaScript から確認を省略できないよう、承認ダイアログは Rust 側で表示する）

use tauri::Url;

#[derive(Debug, PartialEq, Eq, Clone)]
pub enum Target {
    /// アプリ内部（IPC / asset プロトコル / ローカルファイル）
    Local,
    /// 外部（ユーザー承認が必要）
    External { scheme: String, host: String },
    /// 不正・未対応（常に拒否）
    Rejected(String),
}

const LOCAL_HOSTS: &[&str] = &["ipc.localhost", "asset.localhost", "tauri.localhost"];
const EXTERNAL_SCHEMES: &[&str] = &["http", "https", "mailto"];

/// URL を分類する。ここで External と判定されたものは承認なしに開いてはならない。
pub fn classify(url: &str) -> Target {
    let trimmed = url.trim();
    if trimmed.is_empty() {
        return Target::Rejected("URL が空です".into());
    }
    let Ok(u) = Url::parse(trimmed) else {
        return Target::Rejected(format!("URL として解釈できません: {}", trimmed));
    };
    let scheme = u.scheme().to_ascii_lowercase();
    match scheme.as_str() {
        "ipc" | "asset" | "tauri" => Target::Local,
        "http" | "https" => {
            let host = u.host_str().unwrap_or("").to_ascii_lowercase();
            if host.is_empty() {
                Target::Rejected("ホスト名がありません".into())
            } else if LOCAL_HOSTS.contains(&host.as_str()) {
                Target::Local
            } else {
                Target::External { scheme, host }
            }
        }
        "mailto" => Target::External { scheme, host: u.path().to_string() },
        // javascript: / file: / data: / vbscript: / ms-* などのプロトコルハンドラは開かない
        other => Target::Rejected(format!("このスキームは開けません: {}", other)),
    }
}

/// 外部 URL を開く前にユーザーへ見せる確認文
pub fn approval_message(url: &str, purpose: &str) -> String {
    crate::i18n::f(
        "外部へのアクセスの確認\n\n{p0}\n\n接続先:\n{p1}\n\n・既定のブラウザで開きます（このアプリ自身は通信しません）\n・開いている文書の内容は送信されません\n\n許可しますか？",
        &[&purpose, &url],
    )
}

pub fn is_external_scheme_allowed(scheme: &str) -> bool {
    EXTERNAL_SCHEMES.contains(&scheme)
}

/// 外部 URL を開く手順：分類 → ユーザー承認 → 実行。
///
/// `approve` が true を返さない限り `open` は決して呼ばれない（承認なしの外部アクセスを構造的に防ぐ）。
/// 戻り値: Ok(true)=承認されて開いた / Ok(false)=ユーザーが拒否 / Err=開けない URL
pub fn open_external_with<A, O>(url: &str, approve: A, open: O) -> Result<bool, String>
where
    A: FnOnce(&str) -> bool,
    O: FnOnce(&str) -> Result<(), String>,
{
    match classify(url) {
        Target::Local => Err("アプリ内部の URL です".into()),
        Target::Rejected(reason) => Err(reason),
        Target::External { scheme, .. } => {
            if !is_external_scheme_allowed(&scheme) {
                return Err("このスキームは開けません".into());
            }
            if !approve(url) {
                return Ok(false);
            }
            open(url)?;
            Ok(true)
        }
    }
}

/// アプリの通信状態（設定画面に表示する）
#[derive(serde::Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct NetworkStatus {
    /// アプリ内蔵の通信機能の範囲
    pub http_client: String,
    /// 自動通信の有無（常に false）
    pub automatic_network_access: bool,
    /// 外部アクセス時の承認必須（常に true）
    pub approval_required: bool,
    pub csp_connect_src: String,
}

pub fn status() -> NetworkStatus {
    NetworkStatus {
        http_client: "GitLab 連携のみ（Windows 標準の WinHTTP と、入っていれば Git・接続先ごとに承認）".into(),
        automatic_network_access: false,
        approval_required: true,
        csp_connect_src: "ipc: http://ipc.localhost".into(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn local_targets() {
        assert_eq!(classify("http://ipc.localhost/plugin:x"), Target::Local);
        assert_eq!(classify("http://asset.localhost/C%3A/a.png"), Target::Local);
        assert_eq!(classify("ipc://localhost/cmd"), Target::Local);
    }

    #[test]
    fn external_targets_require_approval() {
        assert_eq!(
            classify("https://example.com/a?b=c"),
            Target::External { scheme: "https".into(), host: "example.com".into() }
        );
        assert!(matches!(classify("HTTP://Example.COM"), Target::External { .. }));
        assert!(matches!(classify("mailto:someone@example.com"), Target::External { .. }));
        // ループバック以外の localhost 風ドメインも外部扱い
        assert!(matches!(classify("http://ipc.localhost.evil.com/"), Target::External { .. }));
    }

    #[test]
    fn dangerous_schemes_rejected() {
        for u in ["javascript:alert(1)", "file:///C:/Windows/win.ini", "data:text/html,hi", "vbscript:x", "ms-settings:", "", "not a url", "\\\\server\\share"] {
            assert!(matches!(classify(u), Target::Rejected(_)), "{} は拒否されるべき", u);
        }
    }

    #[test]
    fn message_shows_url_and_purpose() {
        let m = approval_message("https://example.com", "文書内のリンクを開きます");
        assert!(m.contains("https://example.com"));
        assert!(m.contains("文書の内容は送信されません"));
    }

    #[test]
    fn status_is_locked_down() {
        let s = status();
        assert!(s.http_client.starts_with("GitLab 連携のみ"));
        assert!(!s.automatic_network_access);
        assert!(s.approval_required);
    }
}
