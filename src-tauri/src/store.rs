//! 設定とレビュー（コメント）の保存。
//!
//! 設定の項目定義はフロントエンド（src/lib/settings.ts）が持ち、Rust 側は JSON をそのまま保存する。
//! ただし「編集モード」だけは Rust 側でも参照し、編集禁止中のファイル書き込みを拒否する（多層防御）。

use crate::paths;
use serde_json::{Map, Value};
use std::fs;
use std::path::Path;

const MAX_JSON_BYTES: usize = 8 * 1024 * 1024;

pub fn default_user_name() -> String {
    std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_else(|_| "reviewer".into())
}

pub fn load_json(path: &Path) -> Value {
    fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str::<Value>(&s).ok())
        .filter(|v| v.is_object())
        .unwrap_or_else(|| Value::Object(Map::new()))
}

pub fn save_json(path: &Path, value: &Value) -> Result<(), String> {
    if !value.is_object() {
        return Err("保存データの形式が不正です".into());
    }
    let s = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    if s.len() > MAX_JSON_BYTES {
        return Err("保存データが大きすぎます".into());
    }
    let tmp = path.with_extension("json.tmp");
    fs::write(&tmp, s).map_err(|e| format!("保存に失敗しました: {}", e))?;
    fs::rename(&tmp, path).map_err(|e| format!("保存に失敗しました: {}", e))
}

pub fn load_settings() -> Value {
    let mut v = load_json(&paths::settings_file());
    if let Some(obj) = v.as_object_mut() {
        let empty = obj.get("userName").and_then(|u| u.as_str()).map(|s| s.trim().is_empty()).unwrap_or(true);
        if empty {
            obj.insert("userName".into(), Value::String(default_user_name()));
        }
    }
    v
}

pub fn edit_mode_enabled(settings: &Value) -> bool {
    settings.get("editMode").and_then(|v| v.as_bool()).unwrap_or(false)
}

pub fn review_file(key: &str) -> std::path::PathBuf {
    paths::reviews_dir().join(format!("{:016x}.json", paths::fnv1a64(key)))
}

pub fn load_review(key: &str) -> Value {
    let v = load_json(&review_file(key));
    // ハッシュ衝突時に別文書のコメントを見せない
    match v.get("key").and_then(|k| k.as_str()) {
        Some(k) if k == key => v,
        _ => Value::Object(Map::new()),
    }
}

pub fn save_review(key: &str, mut value: Value) -> Result<(), String> {
    if let Some(obj) = value.as_object_mut() {
        obj.insert("key".into(), Value::String(key.to_string()));
    }
    save_json(&review_file(key), &value)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn edit_mode_default_off() {
        assert!(!edit_mode_enabled(&json!({})));
        assert!(!edit_mode_enabled(&json!({"editMode": "yes"})));
        assert!(edit_mode_enabled(&json!({"editMode": true})));
    }

    #[test]
    fn json_roundtrip_and_validation() {
        let dir = std::env::temp_dir().join(format!("emr-store-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let p = dir.join("s.json");
        save_json(&p, &json!({"a": 1})).unwrap();
        assert_eq!(load_json(&p), json!({"a": 1}));
        assert!(save_json(&p, &json!([1, 2])).is_err());
        fs::write(&p, "{broken").unwrap();
        assert_eq!(load_json(&p), json!({}));
    }

    #[test]
    fn default_user_is_not_empty() {
        assert!(!default_user_name().is_empty());
    }
}
