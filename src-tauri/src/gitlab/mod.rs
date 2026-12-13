//! GitLab 連携（社内 GitLab の特定コミットのファイル・マージリクエストの差分を比較する）。
//!
//! 外部通信の決まり（tests/no_network.rs・tests/gitlab_mock.rs で検査）:
//! - 接続先は設定に登録した GitLab の 1 か所だけ。初回の通信の前に Rust 側のネイティブダイアログで
//!   ユーザーの承認を得る（承認はアプリを閉じるまで、その接続先に限り有効）。
//! - 送るのは取得要求（GET）だけ。例外はログイン（ID・パスワードからアクセストークンを得る POST）のみ。
//! - 送る内容はプロジェクト名・ファイルのパス・コミットのハッシュ・ブランチ名と認証情報だけ。
//!   開いている文書の内容やコメントは送らない。
//! - ファイルの中身や履歴をまとめて取らない（10GB 超のリポジトリでも必要なファイルだけを取得する）。
//!   フォルダ比較では Git で「ファイル名と ID の一覧」だけを受け取る（git.rs）。
//! - アクセストークンは Windows 資格情報マネージャーに保存し、設定ファイルには書かない。
//!   ID・パスワードでのログインは保存せず、得たトークンもメモリ上にだけ置く。

pub mod api;
pub mod busy;
pub mod cmd;
pub mod compare;
pub mod cred;
pub mod diskcache;
pub mod git;
pub mod http;

use tauri::Url;

/// ユーザーが承認した接続先。`approve_with` でしか作れない（承認なしの通信を型で防ぐ）。
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Approved {
    base: Url,
}

impl Approved {
    pub fn base(&self) -> &Url {
        &self.base
    }
}

/// 設定の GitLab の URL を検査して正規化する（末尾の / を除く。http / https のみ）
pub fn parse_base_url(s: &str) -> Result<Url, String> {
    let t = s.trim().trim_end_matches('/');
    if t.is_empty() {
        return Err("GitLab の URL を設定してください".into());
    }
    let u = Url::parse(t).map_err(|_| format!("URL として解釈できません: {}", t))?;
    if u.scheme() != "http" && u.scheme() != "https" {
        return Err("GitLab の URL は http または https で指定してください".into());
    }
    if u.host_str().unwrap_or("").is_empty() {
        return Err("GitLab の URL にホスト名がありません".into());
    }
    if !u.username().is_empty() || u.password().is_some() || u.query().is_some() || u.fragment().is_some() {
        return Err("GitLab の URL にはユーザー名・? 以降・# 以降を含めないでください".into());
    }
    Ok(u)
}

/// 承認ダイアログの文面
pub fn approval_message(base: &Url) -> String {
    let warn = if base.scheme() == "http" { crate::i18n::t("\n※ 暗号化されていない http で接続します。\n") } else { String::new() };
    crate::i18n::f(
        "GitLab への接続の確認\n\n接続先:\n{p0}\n{p1}\n目的: リポジトリのファイル・履歴・マージリクエストを読み取ります（変更はしません）\n\n送信する内容:\n・プロジェクト名、ファイルやフォルダのパス、コミットのハッシュ、ブランチ名\n・認証情報（アクセストークン、またはログイン時の ID とパスワード）\n\n・開いている文書の内容やコメントは送信しません\n・許可はこのアプリを閉じるまで、この接続先に限り有効です\n\n許可しますか？",
        &[&base, &warn],
    )
}

/// 接続先の承認を求める。`ask` が true を返したときだけ `Approved` を返す。
pub fn approve_with<A: FnOnce(&str) -> bool>(base_url: &str, ask: A) -> Result<Option<Approved>, String> {
    let base = parse_base_url(base_url)?;
    if !ask(&approval_message(&base)) {
        return Ok(None);
    }
    Ok(Some(Approved { base }))
}

/// 認証情報（トークンは画面側へ返さない）
#[derive(Clone)]
pub enum Auth {
    /// 個人用アクセストークン（PRIVATE-TOKEN ヘッダー）
    Token(String),
    /// ID・パスワードのログインで得た OAuth トークン（Authorization: Bearer）
    Bearer { access: String, refresh: Option<String> },
}

impl std::fmt::Debug for Auth {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        // トークンをログ等に出さない
        match self {
            Auth::Token(_) => write!(f, "Auth::Token(***)"),
            Auth::Bearer { .. } => write!(f, "Auth::Bearer(***)"),
        }
    }
}

/// アプリ起動中の GitLab 接続状態
#[derive(Default)]
pub struct Session {
    pub approved: Option<Approved>,
    /// ID・パスワードでログインした場合のトークン（保存しない）
    pub login: Option<(Url, Auth, String)>,
    /// 承認を拒否した接続先（同じ操作で何度もダイアログを出さない）
    pub denied: Option<Url>,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn base_url_validation() {
        assert_eq!(parse_base_url("https://gitlab.example.co.jp/").unwrap().as_str(), "https://gitlab.example.co.jp/");
        assert_eq!(parse_base_url(" http://git.local/gitlab/ ").unwrap().path(), "/gitlab");
        for bad in ["", "gitlab.example", "ftp://x", "https://u:p@x", "https://x/?a=1", "file:///C:/x", "javascript:alert(1)"] {
            assert!(parse_base_url(bad).is_err(), "{bad}");
        }
    }

    #[test]
    fn approval_requires_yes() {
        assert!(approve_with("https://gitlab.example", |_| false).unwrap().is_none());
        let a = approve_with("https://gitlab.example", |m| {
            assert!(m.contains("https://gitlab.example"));
            assert!(m.contains("文書の内容やコメントは送信しません"));
            true
        })
        .unwrap()
        .unwrap();
        assert_eq!(a.base().host_str(), Some("gitlab.example"));
        let m = approval_message(&parse_base_url("http://g.local").unwrap());
        assert!(m.contains("暗号化されていない"));
    }

    #[test]
    fn auth_debug_hides_secret() {
        let s = format!("{:?} {:?}", Auth::Token("glpat-secret".into()), Auth::Bearer { access: "abc".into(), refresh: Some("def".into()) });
        assert!(!s.contains("secret") && !s.contains("abc") && !s.contains("def"));
    }
}
