//! 文書ソースの抽象化。
//!
//! 比較対象をローカルファイル／GitLab の特定コミットのファイルとして `DocumentRef` で表現する。
//! GitLab のファイルの取得は承認フローを通す `gitlab::cmd` だけで行い、ここからは通信しない。
//!
//! GitLab 連携の設計（実装は src/gitlab/）:
//! - 対象リポジトリは巨大（10GB 超）なので clone は行わない。
//! - REST API の単一ファイル取得のみを使う:
//!   `GET {base}/api/v4/projects/{url-encoded project}/repository/files/{url-encoded path}/raw?ref={sha}`
//! - 通信前に必ず `netpolicy` の承認ダイアログを通す（接続先・目的・送信内容を明示）。
//! - アクセストークンは Windows 資格情報マネージャーに保存し、設定ファイルには平文で保存しない。
//! - 送信するのはプロジェクト名・ファイルパス・コミットハッシュのみ。開いている文書の内容は送らない。

use crate::docio::{read_text_file, TextDoc};
use serde::{Deserialize, Serialize};
use std::path::PathBuf;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum DocumentRef {
    Local { path: PathBuf },
    #[serde(rename_all = "camelCase")]
    GitLab { base_url: String, project: String, sha: String, file_path: String },
}

impl DocumentRef {
    pub fn requires_network(&self) -> bool {
        matches!(self, DocumentRef::GitLab { .. })
    }

    pub fn display_name(&self) -> String {
        match self {
            DocumentRef::Local { path } => path.to_string_lossy().to_string(),
            DocumentRef::GitLab { project, sha, file_path, .. } => {
                let short: String = sha.chars().take(8).collect();
                format!("{}@{}:{}", project, short, file_path)
            }
        }
    }

    pub fn load(&self) -> Result<TextDoc, String> {
        match self {
            DocumentRef::Local { path } => read_text_file(path),
            DocumentRef::GitLab { .. } => Err("GitLab のファイルは GitLab 画面から（接続の承認後に）取得してください".into()),
        }
    }
}

/// RFC 3986 の非予約文字以外をパーセントエンコード（GitLab API はパス中の `/` も `%2F` にする必要がある）
pub fn encode_component(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    for b in s.as_bytes() {
        match *b {
            b'A'..=b'Z' | b'a'..=b'z' | b'0'..=b'9' | b'-' | b'_' | b'.' | b'~' => out.push(*b as char),
            other => out.push_str(&format!("%{:02X}", other)),
        }
    }
    out
}

/// GitLab のファイル取得 API のパス（ホストを含まない）。通信は行わない純粋関数。
pub fn gitlab_raw_file_api_path(project: &str, file_path: &str, sha: &str) -> Result<String, String> {
    if sha.is_empty() || !sha.chars().all(|c| c.is_ascii_hexdigit()) || sha.len() < 7 || sha.len() > 64 {
        return Err("コミットハッシュの形式が正しくありません".into());
    }
    if project.trim().is_empty() || file_path.trim().is_empty() {
        return Err("プロジェクトとファイルパスを指定してください".into());
    }
    Ok(format!(
        "/api/v4/projects/{}/repository/files/{}/raw?ref={}",
        encode_component(project.trim()),
        encode_component(file_path.trim().trim_start_matches('/')),
        sha
    ))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn gitlab_path_is_encoded() {
        let p = gitlab_raw_file_api_path("group/sub/repo", "docs/仕様 書.md", "0123abcd").unwrap();
        assert_eq!(
            p,
            "/api/v4/projects/group%2Fsub%2Frepo/repository/files/docs%2F%E4%BB%95%E6%A7%98%20%E6%9B%B8.md/raw?ref=0123abcd"
        );
    }

    #[test]
    fn gitlab_rejects_bad_sha() {
        assert!(gitlab_raw_file_api_path("g/r", "a.md", "main").is_err());
        assert!(gitlab_raw_file_api_path("g/r", "a.md", "12").is_err());
        assert!(gitlab_raw_file_api_path("", "a.md", "0123abcd").is_err());
    }

    #[test]
    fn gitlab_ref_is_not_loaded_without_implementation() {
        let r = DocumentRef::GitLab {
            base_url: "https://gitlab.example.com".into(),
            project: "g/r".into(),
            sha: "0123abcd".into(),
            file_path: "a.md".into(),
        };
        assert!(r.requires_network());
        assert!(r.load().is_err(), "DocumentRef からは勝手に外部へ出ない");
        assert_eq!(r.display_name(), "g/r@0123abcd:a.md");
    }

    #[test]
    fn local_ref_roundtrip_json() {
        let r = DocumentRef::Local { path: PathBuf::from("C:/a.md") };
        let s = serde_json::to_string(&r).unwrap();
        assert!(s.contains("\"kind\":\"local\""));
        let back: DocumentRef = serde_json::from_str(&s).unwrap();
        assert_eq!(back, r);
        assert!(!r.requires_network());
    }
}
