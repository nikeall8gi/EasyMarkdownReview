//! エラーログ（PC 内のファイルにだけ書く。外部へは送らない）。
//!
//! 保存先: `%LOCALAPPDATA%\EasyMarkdownReview\logs\error.log`（1MB を超えたら `error.old.log` に回す）。
//! 書くのは「いつ・どの操作で・何が起きたか」だけ。アクセストークン・パスワード・文書の本文は書かない。

use crate::paths;
use std::io::Write;
use std::path::PathBuf;
use std::sync::{Mutex, OnceLock};

/// 1 ファイルの上限（超えたら 1 世代だけ残して作り直す）
pub const MAX_BYTES: u64 = 1024 * 1024;
/// 1 件の長さの上限（GitLab の応答本文などが長すぎるとき）
pub const MAX_ENTRY: usize = 2000;

static LOCK: Mutex<()> = Mutex::new(());
static DIR: OnceLock<PathBuf> = OnceLock::new();

/// ログの置き場所を変える（テストでユーザーのデータフォルダーに書かないため）
pub fn use_dir(dir: PathBuf) {
    let _ = DIR.set(dir);
}

pub fn log_dir() -> PathBuf {
    let dir = DIR.get().cloned().unwrap_or_else(|| paths::data_dir().join("logs"));
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn log_file() -> PathBuf {
    log_dir().join("error.log")
}

/// 秘密になりうる値を伏せる（`PRIVATE-TOKEN`・`access_token=`・`Bearer`・`password=` など）
pub fn redact(s: &str) -> String {
    let mut out = String::with_capacity(s.len());
    let mut rest = s;
    const KEYS: [&str; 7] = ["private_token=", "access_token=", "refresh_token=", "password=", "client_secret=", "PRIVATE-TOKEN: ", "Bearer "];
    'outer: while !rest.is_empty() {
        for k in KEYS {
            if rest.len() >= k.len() && rest.is_char_boundary(k.len()) && rest[..k.len()].eq_ignore_ascii_case(k) {
                out.push_str(&rest[..k.len()]);
                out.push_str("***");
                let end = rest[k.len()..].find(|c: char| c == '&' || c.is_whitespace() || c == '"' || c == ',').map(|i| i + k.len()).unwrap_or(rest.len());
                rest = &rest[end..];
                continue 'outer;
            }
        }
        let c = rest.chars().next().unwrap();
        out.push(c);
        rest = &rest[c.len_utf8()..];
    }
    // glpat- で始まるトークンが本文に紛れたときも伏せる
    let mut s = out;
    let mut from = 0;
    while let Some(off) = s[from..].find("glpat-") {
        let i = from + off;
        let body = i + "glpat-".len();
        let end = s[body..].find(|c: char| !(c.is_ascii_alphanumeric() || c == '-' || c == '_')).map(|e| body + e).unwrap_or(s.len());
        s.replace_range(body..end, "***");
        from = body + 3;
    }
    s
}

fn shorten(s: &str) -> String {
    if s.len() <= MAX_ENTRY {
        return s.to_string();
    }
    let mut end = MAX_ENTRY;
    while !s.is_char_boundary(end) {
        end -= 1;
    }
    format!("{}…（{} 文字を省略）", &s[..end], s.len() - end)
}

/// 1 行の記録を作る（日時は呼び出し側で渡す。テストしやすくするため）
pub fn format_entry(time: &str, source: &str, message: &str) -> String {
    let msg = shorten(&redact(message)).replace('\r', "").replace('\n', "\n    ");
    format!("{} [{}] {}\n", time, redact(source), msg)
}

#[cfg(windows)]
fn now() -> String {
    #[repr(C)]
    #[derive(Default)]
    struct SystemTime {
        year: u16,
        month: u16,
        dow: u16,
        day: u16,
        hour: u16,
        minute: u16,
        second: u16,
        ms: u16,
    }
    #[link(name = "kernel32")]
    extern "system" {
        fn GetLocalTime(t: *mut SystemTime);
    }
    let mut t = SystemTime::default();
    unsafe { GetLocalTime(&mut t) };
    format!("{:04}-{:02}-{:02} {:02}:{:02}:{:02}.{:03}", t.year, t.month, t.day, t.hour, t.minute, t.second, t.ms)
}

#[cfg(not(windows))]
fn now() -> String {
    let s = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
    format!("unix {}", s)
}

/// エラーを記録する（失敗しても何もしない。ログのせいで操作を止めない）
pub fn error(source: &str, message: &str) {
    let _g = LOCK.lock();
    let file = log_file();
    if std::fs::metadata(&file).map(|m| m.len() > MAX_BYTES).unwrap_or(false) {
        let _ = std::fs::rename(&file, log_dir().join("error.old.log"));
    }
    if let Ok(mut f) = std::fs::OpenOptions::new().create(true).append(true).open(&file) {
        let _ = f.write_all(format_entry(&now(), source, message).as_bytes());
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hides_secrets() {
        let s = redact("GET /api/v4/x?private_token=abc123&ref=main PRIVATE-TOKEN: glpat-XYZ Authorization: Bearer eyJ.a.b password=p@ss");
        assert!(!s.contains("abc123"));
        assert!(!s.contains("glpat-XYZ"));
        assert!(!s.contains("eyJ.a.b"));
        assert!(!s.contains("p@ss"));
        assert!(s.contains("ref=main"));
        assert_eq!(redact("token glpat-AbC_12-x end"), "token glpat-*** end");
    }

    #[test]
    fn one_entry_per_error() {
        let e = format_entry("2026-12-07 10:00:00.000", "gitlab_read_file", "HTTP 500\r\n{\"message\":\"x\"}");
        assert_eq!(e, "2026-12-07 10:00:00.000 [gitlab_read_file] HTTP 500\n    {\"message\":\"x\"}\n");
        let long = format_entry("t", "s", &"あ".repeat(3000));
        assert!(long.contains("文字を省略"));
    }
}
