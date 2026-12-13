//! 言語パック（画面の文言の訳）の読み込みと追加。
//!
//! 言語パックは JSON（{ "code": "fr", "name": "Français", "messages": { "日本語の原文": "訳" } }）。
//! `%LOCALAPPDATA%\EasyMarkdownReview\languages` に置いたものを起動時に読む。英語は画面側に同梱している。

use serde_json::Value;
use std::path::{Path, PathBuf};
use tauri::AppHandle;
use tauri_plugin_dialog::DialogExt;

/// 1 つの言語パックの大きさの上限（訳は数千件でも 1MB に届かない）
const MAX_BYTES: u64 = 4 * 1024 * 1024;

pub fn languages_dir() -> PathBuf {
    crate::paths::data_dir().join("languages")
}

/// 言語の記号として正しいか（ja・en・pt-BR・zh-Hant など）
pub fn valid_code(code: &str) -> bool {
    let mut parts = code.split('-');
    let first = parts.next().unwrap_or("");
    (2..=3).contains(&first.len())
        && first.chars().all(|c| c.is_ascii_alphabetic())
        && parts.all(|p| (2..=8).contains(&p.len()) && p.chars().all(|c| c.is_ascii_alphanumeric()))
}

/// JSON が言語パックの形をしているか確かめ、記号を返す
pub fn check_pack(v: &Value) -> Result<String, String> {
    let code = v.get("code").and_then(Value::as_str).unwrap_or("");
    if !valid_code(code) {
        return Err("言語パックの code が正しくありません（例：fr、pt-BR）".into());
    }
    if v.get("name").and_then(Value::as_str).map(str::trim).unwrap_or("").is_empty() {
        return Err("言語パックに name がありません".into());
    }
    if !v.get("messages").map(Value::is_object).unwrap_or(false) {
        return Err("言語パックに messages がありません".into());
    }
    if code == "ja" || code == "en" {
        return Err("日本語と英語は最初から入っています".into());
    }
    Ok(code.to_string())
}

fn read_pack(path: &Path) -> Result<Value, String> {
    let meta = std::fs::metadata(path).map_err(|e| e.to_string())?;
    if meta.len() > MAX_BYTES {
        return Err("言語パックが大きすぎます（4MB まで）".into());
    }
    let text = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    let v: Value = serde_json::from_str(text.trim_start_matches('\u{feff}')).map_err(|e| format!("JSON として読めません：{e}"))?;
    check_pack(&v)?;
    Ok(v)
}

/// 置いてある言語パックをすべて読む（壊れたものは飛ばしてログに残す）
pub fn list_in(dir: &Path) -> Vec<Value> {
    let Ok(rd) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut files: Vec<PathBuf> = rd
        .filter_map(|e| e.ok().map(|e| e.path()))
        .filter(|p| p.extension().map(|x| x.eq_ignore_ascii_case("json")).unwrap_or(false))
        .collect();
    files.sort();
    files
        .into_iter()
        .filter_map(|p| match read_pack(&p) {
            Ok(v) => Some(v),
            Err(e) => {
                crate::applog::error("言語パックの読み込み", &format!("{} → {}", p.display(), e));
                None
            }
        })
        .collect()
}

#[tauri::command]
pub fn list_language_packs() -> Vec<Value> {
    list_in(&languages_dir())
}

/// 選んだ JSON を確かめて言語パックのフォルダへ写す（同じ記号のものは置き換える）
pub fn add_from(path: &Path, dir: &Path) -> Result<Value, String> {
    let v = read_pack(path)?;
    let code = check_pack(&v)?;
    std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    let text = serde_json::to_string_pretty(&v).map_err(|e| e.to_string())?;
    std::fs::write(dir.join(format!("{code}.json")), text).map_err(|e| format!("言語パックを保存できません：{e}"))?;
    Ok(v)
}

#[tauri::command]
pub fn add_language_pack(path: String) -> Result<Value, String> {
    add_from(Path::new(&path), &languages_dir())
}

/// 言語パックのひな形を保存する（保存先はダイアログで選ぶ）
#[tauri::command]
pub async fn save_language_template(app: AppHandle, content: String, title: String) -> Result<Option<String>, String> {
    let picked = app.dialog().file().set_title(title).set_file_name("language.json").add_filter("JSON", &["json"]).blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, content.as_bytes()).map_err(|e| format!("保存に失敗しました: {e}"))?;
    Ok(Some(path.to_string_lossy().to_string()))
}

/// 言語パックのフォルダをエクスプローラーで開く（無ければ作る）
#[tauri::command]
pub fn open_languages_dir() -> Result<(), String> {
    let dir = languages_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe").raw_arg(format!("\"{}\"", dir.display())).spawn().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn codes() {
        for ok in ["fr", "pt-BR", "zh-Hant", "fil"] {
            assert!(valid_code(ok), "{ok}");
        }
        for ng in ["", "f", "french", "fr_FR", "../x", "fr-"] {
            assert!(!valid_code(ng), "{ng}");
        }
    }

    #[test]
    fn pack_shape() {
        assert!(check_pack(&json!({ "code": "fr", "name": "Français", "messages": {} })).is_ok());
        assert!(check_pack(&json!({ "code": "fr", "name": "", "messages": {} })).is_err());
        assert!(check_pack(&json!({ "code": "fr", "name": "x" })).is_err());
        assert!(check_pack(&json!({ "code": "en", "name": "x", "messages": {} })).is_err());
    }

    #[test]
    fn add_and_list() {
        let tmp = std::env::temp_dir().join(format!("emr-lang-{}", std::process::id()));
        let src = tmp.join("src");
        let dir = tmp.join("languages");
        std::fs::create_dir_all(&src).unwrap();
        let file = src.join("mine.json");
        std::fs::write(&file, "\u{feff}{\"code\":\"fr\",\"name\":\"Français\",\"messages\":{\"保存\":\"Enregistrer\"}}").unwrap();
        add_from(&file, &dir).unwrap();
        std::fs::write(dir.join("broken.json"), "{").unwrap();
        let list = list_in(&dir);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["messages"]["保存"], "Enregistrer");
        let _ = std::fs::remove_dir_all(&tmp);
    }
}
