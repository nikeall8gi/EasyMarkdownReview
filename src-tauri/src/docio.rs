//! テキストファイルの読み書き（文字コード・改行コードの判定と保持）。
//!
//! 事務文書では UTF-8 / UTF-8(BOM) / Shift_JIS / UTF-16 が混在するため自動判定する。
//! 保存時は読み込んだときの文字コード・BOM・改行コードを維持する。

use serde::Serialize;
use std::fs;
use std::io::Read;
use std::path::Path;
use std::time::UNIX_EPOCH;


#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct TextDoc {
    pub path: String,
    pub name: String,
    pub text: String,
    pub encoding: String,
    pub bom: bool,
    pub eol: String,
    pub size: u64,
    pub modified: u64,
    pub readonly: bool,
    pub binary: bool,
}

#[derive(Debug, PartialEq, Eq)]
pub struct Decoded {
    pub text: String,
    pub encoding: &'static str,
    pub bom: bool,
}

pub fn looks_binary(bytes: &[u8]) -> bool {
    if bytes.starts_with(&[0xFF, 0xFE]) || bytes.starts_with(&[0xFE, 0xFF]) {
        return false;
    }
    bytes.iter().take(8192).any(|b| *b == 0)
}

pub fn decode(bytes: &[u8]) -> Decoded {
    if let Some(rest) = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]) {
        return Decoded { text: String::from_utf8_lossy(rest).into_owned(), encoding: "UTF-8", bom: true };
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFF, 0xFE]) {
        let (t, _) = encoding_rs::UTF_16LE.decode_without_bom_handling(rest);
        return Decoded { text: t.into_owned(), encoding: "UTF-16LE", bom: true };
    }
    if let Some(rest) = bytes.strip_prefix(&[0xFE, 0xFF]) {
        let (t, _) = encoding_rs::UTF_16BE.decode_without_bom_handling(rest);
        return Decoded { text: t.into_owned(), encoding: "UTF-16BE", bom: true };
    }
    if let Ok(s) = std::str::from_utf8(bytes) {
        return Decoded { text: s.to_string(), encoding: "UTF-8", bom: false };
    }
    let (sjis, _, sjis_err) = encoding_rs::SHIFT_JIS.decode(bytes);
    if !sjis_err {
        return Decoded { text: sjis.into_owned(), encoding: "Shift_JIS", bom: false };
    }
    let (euc, _, euc_err) = encoding_rs::EUC_JP.decode(bytes);
    if !euc_err {
        return Decoded { text: euc.into_owned(), encoding: "EUC-JP", bom: false };
    }
    // どれにも当てはまらない場合は UTF-8 として置換文字で読む
    Decoded { text: String::from_utf8_lossy(bytes).into_owned(), encoding: "UTF-8", bom: false }
}

pub fn detect_eol(text: &str) -> &'static str {
    let crlf = text.matches("\r\n").count();
    let lf = text.matches('\n').count() - crlf;
    let cr = text.matches('\r').count() - crlf;
    match (crlf > 0, lf > 0, cr > 0) {
        (false, false, false) => "None",
        (true, false, false) => "CRLF",
        (false, true, false) => "LF",
        (false, false, true) => "CR",
        _ => "Mixed",
    }
}

pub fn encode(text: &str, encoding: &str, bom: bool, eol: &str) -> Result<Vec<u8>, String> {
    // エディタ内部は LF なので保存時に元の改行へ戻す（Mixed/None は LF→CRLF にしない）
    let normalized = text.replace("\r\n", "\n");
    let text = match eol {
        "CRLF" => normalized.replace('\n', "\r\n"),
        "CR" => normalized.replace('\n', "\r"),
        _ => normalized,
    };
    encode_raw(&text, encoding, bom)
}

/// 改行コードに手を加えずに、文字コードだけを変える（patch の書き出し・git のハッシュの計算に使う）
pub fn encode_raw(text: &str, encoding: &str, bom: bool) -> Result<Vec<u8>, String> {
    let mut out = Vec::with_capacity(text.len() + 3);
    match encoding {
        "UTF-8" => {
            if bom {
                out.extend_from_slice(&[0xEF, 0xBB, 0xBF]);
            }
            out.extend_from_slice(text.as_bytes());
        }
        "UTF-16LE" => {
            out.extend_from_slice(&[0xFF, 0xFE]);
            for u in text.encode_utf16() {
                out.extend_from_slice(&u.to_le_bytes());
            }
        }
        "UTF-16BE" => {
            out.extend_from_slice(&[0xFE, 0xFF]);
            for u in text.encode_utf16() {
                out.extend_from_slice(&u.to_be_bytes());
            }
        }
        "Shift_JIS" | "EUC-JP" => {
            let enc = if encoding == "Shift_JIS" { encoding_rs::SHIFT_JIS } else { encoding_rs::EUC_JP };
            let (bytes, _, had_errors) = enc.encode(&text);
            if had_errors {
                return Err(format!("{} で表現できない文字が含まれているため保存できません", encoding));
            }
            out.extend_from_slice(&bytes);
        }
        other => return Err(format!("未対応の文字コードです: {}", other)),
    }
    Ok(out)
}

/// ファイルの更新日時（ミリ秒。無ければ 0）
pub fn file_modified(path: &Path) -> u64 {
    fs::metadata(path).map(|m| modified_ms(&m)).unwrap_or(0)
}

fn modified_ms(meta: &fs::Metadata) -> u64 {
    meta.modified()
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// ファイルの中身をそのまま読む（patch の git のハッシュ・バイナリの差分に使う。上限は文書と同じ）
pub fn read_bytes(path: &Path) -> Result<Vec<u8>, String> {
    let meta = fs::metadata(path).map_err(|e| format!("ファイルを開けません: {} ({})", path.display(), e))?;
    if meta.is_dir() {
        return Err(format!("フォルダはファイルとして開けません: {}", path.display()));
    }
    let max = crate::limits::max_text_bytes();
    if meta.len() > max {
        return Err(format!("ファイルが大きすぎます：{} MB", meta.len() / 1024 / 1024));
    }
    fs::read(path).map_err(|e| format!("読み込みに失敗しました: {}", e))
}

pub fn read_text_file(path: &Path) -> Result<TextDoc, String> {
    let meta = fs::metadata(path).map_err(|e| format!("ファイルを開けません: {} ({})", path.display(), e))?;
    if meta.is_dir() {
        return Err(format!("フォルダはファイルとして開けません: {}", path.display()));
    }
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let base = TextDoc {
        path: path.to_string_lossy().to_string(),
        name,
        text: String::new(),
        encoding: "UTF-8".into(),
        bom: false,
        eol: "None".into(),
        size: meta.len(),
        modified: modified_ms(&meta),
        readonly: meta.permissions().readonly(),
        binary: false,
    };
    // これより大きいファイルはテキストとして開かない（メモリ保護。上限はメモリのモードで変わる）
    let max = crate::limits::max_text_bytes();
    if meta.len() > max {
        return Err(format!(
            "ファイルが大きすぎます：{} MB。{} MB 以下のファイルを指定してください",
            meta.len() / 1024 / 1024,
            max / 1024 / 1024
        ));
    }
    let mut bytes = Vec::with_capacity(meta.len() as usize);
    fs::File::open(path)
        .and_then(|mut f| f.read_to_end(&mut bytes))
        .map_err(|e| format!("読み込みに失敗しました: {}", e))?;
    if looks_binary(&bytes) {
        return Ok(TextDoc { binary: true, ..base });
    }
    let d = decode(&bytes);
    let eol = detect_eol(&d.text).to_string();
    Ok(TextDoc { text: d.text, encoding: d.encoding.into(), bom: d.bom, eol, ..base })
}

pub fn write_text_file(path: &Path, text: &str, encoding: &str, bom: bool, eol: &str) -> Result<u64, String> {
    let bytes = encode(text, encoding, bom, eol)?;
    // 一時ファイルに書いてから置き換え（途中で失敗しても元ファイルを壊さない）
    let tmp = path.with_extension(format!(
        "{}.emr-tmp",
        path.extension().map(|e| e.to_string_lossy().to_string()).unwrap_or_default()
    ));
    fs::write(&tmp, &bytes).map_err(|e| format!("保存に失敗しました: {}", e))?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("保存に失敗しました: {}", e)
    })?;
    let meta = fs::metadata(path).map_err(|e| e.to_string())?;
    Ok(modified_ms(&meta))
}

#[derive(Serialize, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DirEntryInfo {
    pub name: String,
    pub path: String,
    pub is_dir: bool,
    pub is_markdown: bool,
    pub size: u64,
    pub modified: u64,
}

pub const MARKDOWN_EXTS: &[&str] = &["md", "markdown", "mdown", "mkd", "mkdn", "mdx"];
pub const SKIP_DIRS: &[&str] = &[".git", ".svn", ".hg", "node_modules", "$RECYCLE.BIN", "System Volume Information"];

pub fn is_markdown(path: &Path) -> bool {
    path.extension()
        .map(|e| MARKDOWN_EXTS.contains(&e.to_string_lossy().to_ascii_lowercase().as_str()))
        .unwrap_or(false)
}

/// フォルダツリー用の一覧（1階層のみ。遅延読み込みでメモリを節約）
pub fn list_dir(path: &Path, show_all: bool) -> Result<Vec<DirEntryInfo>, String> {
    let rd = fs::read_dir(path).map_err(|e| format!("フォルダを開けません: {} ({})", path.display(), e))?;
    let mut out = Vec::new();
    for entry in rd.flatten() {
        let p = entry.path();
        let name = entry.file_name().to_string_lossy().to_string();
        let Ok(meta) = entry.metadata() else { continue };
        let is_dir = meta.is_dir();
        if is_dir && SKIP_DIRS.contains(&name.as_str()) {
            continue;
        }
        if name.starts_with('.') && !show_all {
            continue;
        }
        let md = !is_dir && is_markdown(&p);
        if !is_dir && !md && !show_all {
            continue;
        }
        out.push(DirEntryInfo {
            name,
            path: p.to_string_lossy().to_string(),
            is_dir,
            is_markdown: md,
            size: if is_dir { 0 } else { meta.len() },
            modified: modified_ms(&meta),
        });
    }
    out.sort_by(|a, b| b.is_dir.cmp(&a.is_dir).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    Ok(out)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn decode_utf8_and_bom() {
        let d = decode("こんにちは".as_bytes());
        assert_eq!(d.encoding, "UTF-8");
        assert!(!d.bom);
        let mut b = vec![0xEF, 0xBB, 0xBF];
        b.extend_from_slice("# 見出し".as_bytes());
        let d = decode(&b);
        assert!(d.bom);
        assert_eq!(d.text, "# 見出し");
    }

    #[test]
    fn decode_shift_jis() {
        let (bytes, _, _) = encoding_rs::SHIFT_JIS.encode("# 仕様書\r\n本文です。");
        let d = decode(&bytes);
        assert_eq!(d.encoding, "Shift_JIS");
        assert_eq!(d.text, "# 仕様書\r\n本文です。");
    }

    #[test]
    fn utf16_roundtrip() {
        let bytes = encode("a\nあ", "UTF-16LE", true, "CRLF").unwrap();
        let d = decode(&bytes);
        assert_eq!(d.encoding, "UTF-16LE");
        assert_eq!(d.text, "a\r\nあ");
    }

    #[test]
    fn eol_detection_and_restore() {
        assert_eq!(detect_eol("a\r\nb\r\n"), "CRLF");
        assert_eq!(detect_eol("a\nb"), "LF");
        assert_eq!(detect_eol("a\r\nb\n"), "Mixed");
        assert_eq!(detect_eol("ab"), "None");
        let bytes = encode("a\nb\n", "UTF-8", false, "CRLF").unwrap();
        assert_eq!(bytes, b"a\r\nb\r\n");
    }

    #[test]
    fn encode_raw_keeps_line_endings() {
        assert_eq!(encode_raw("a\r\nb\nc\r", "UTF-8", false).unwrap(), b"a\r\nb\nc\r");
        let (sjis, _, _) = encoding_rs::SHIFT_JIS.encode("一\r\n二\n");
        assert_eq!(encode_raw("一\r\n二\n", "Shift_JIS", false).unwrap(), sjis.into_owned());
        assert_eq!(encode_raw("x", "UTF-8", true).unwrap(), b"\xEF\xBB\xBFx");
    }

    #[test]
    fn shift_jis_unencodable_is_error() {
        assert!(encode("絵文字😀", "Shift_JIS", false, "LF").is_err());
    }

    #[test]
    fn binary_detection() {
        assert!(looks_binary(&[0x89, 0x50, 0x4E, 0x47, 0x00, 0x01]));
        assert!(!looks_binary("text".as_bytes()));
    }

    #[test]
    fn read_write_file_preserves_format() {
        let dir = std::env::temp_dir().join(format!("emr-docio-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let p = dir.join("doc.md");
        let (sjis, _, _) = encoding_rs::SHIFT_JIS.encode("一行目\r\n二行目\r\n");
        fs::write(&p, &sjis).unwrap();
        let doc = read_text_file(&p).unwrap();
        assert_eq!(doc.encoding, "Shift_JIS");
        assert_eq!(doc.eol, "CRLF");
        write_text_file(&p, "一行目\n変更\n", &doc.encoding, doc.bom, &doc.eol).unwrap();
        let (expected, _, _) = encoding_rs::SHIFT_JIS.encode("一行目\r\n変更\r\n");
        assert_eq!(fs::read(&p).unwrap(), expected.to_vec());
    }

    #[test]
    fn list_dir_filters_markdown() {
        let dir = std::env::temp_dir().join(format!("emr-list-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        fs::create_dir_all(dir.join("sub")).unwrap();
        fs::create_dir_all(dir.join(".git")).unwrap();
        fs::write(dir.join("a.md"), "a").unwrap();
        fs::write(dir.join("b.png"), "b").unwrap();
        let l = list_dir(&dir, false).unwrap();
        let names: Vec<_> = l.iter().map(|e| e.name.as_str()).collect();
        assert_eq!(names, vec!["sub", "a.md"]);
        let l = list_dir(&dir, true).unwrap();
        assert_eq!(l.len(), 3, ".git は常に除外");
    }
}
