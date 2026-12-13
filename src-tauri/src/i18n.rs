//! Rust が自分で出す文言（保存ダイアログ・接続の承認・右クリックメニューなど）の言語。
//!
//! 画面と同じく、キーは日本語の原文。英語は画面の言語パック（src/locales/en.json）を埋め込んで使い、
//! ほかの言語は追加した言語パックを読む。訳が無ければ英語、英語にも無ければ日本語のまま。
//! エラーなど画面に返す文言は日本語のまま返し、画面側で訳す。

use serde_json::Value;
use std::collections::HashMap;
use std::sync::{Mutex, OnceLock};
#[cfg(not(test))]
use std::sync::RwLock;

const EN_JSON: &str = include_str!("../../src/locales/en.json");

#[cfg(not(test))]
fn lang_cell() -> &'static RwLock<String> {
    static LANG: OnceLock<RwLock<String>> = OnceLock::new();
    LANG.get_or_init(|| RwLock::new("ja".into()))
}

// テストは並んで動くので、言語はテストごと（スレッドごと）に持つ
#[cfg(test)]
thread_local! {
    static TEST_LANG: std::cell::RefCell<String> = std::cell::RefCell::new("ja".into());
}

#[cfg(not(test))]
fn store_lang(code: String) {
    if let Ok(mut l) = lang_cell().write() {
        *l = code;
    }
}

#[cfg(test)]
fn store_lang(code: String) {
    TEST_LANG.with(|l| *l.borrow_mut() = code);
}

fn messages_of(v: &Value) -> HashMap<String, String> {
    v.get("messages")
        .and_then(Value::as_object)
        .map(|m| m.iter().filter_map(|(k, v)| v.as_str().filter(|s| !s.is_empty()).map(|s| (k.clone(), s.to_string()))).collect())
        .unwrap_or_default()
}

fn english() -> &'static HashMap<String, String> {
    static EN: OnceLock<HashMap<String, String>> = OnceLock::new();
    EN.get_or_init(|| serde_json::from_str::<Value>(EN_JSON).map(|v| messages_of(&v)).unwrap_or_default())
}

/// 追加した言語パックの訳（言語を変えたときに読み直す）
fn added() -> &'static Mutex<(String, HashMap<String, String>)> {
    static ADDED: OnceLock<Mutex<(String, HashMap<String, String>)>> = OnceLock::new();
    ADDED.get_or_init(|| Mutex::new((String::new(), HashMap::new())))
}

/// 画面の言語を知らせてもらう（ja・en・追加した言語パックの記号）
pub fn set_lang(code: &str) {
    let code = if crate::langpack::valid_code(code) { code.to_string() } else { "ja".into() };
    if code != "ja" && code != "en" {
        let pack = crate::langpack::list_in(&crate::langpack::languages_dir())
            .into_iter()
            .find(|v| v.get("code").and_then(Value::as_str) == Some(code.as_str()));
        if let Ok(mut a) = added().lock() {
            *a = (code.clone(), pack.map(|v| messages_of(&v)).unwrap_or_default());
        }
    }
    store_lang(code);
}

#[cfg(not(test))]
pub fn lang() -> String {
    lang_cell().read().map(|l| l.clone()).unwrap_or_else(|_| "ja".into())
}

#[cfg(test)]
pub fn lang() -> String {
    TEST_LANG.with(|l| l.borrow().clone())
}

/// 文言を今の言語に訳す
pub fn t(ja: &str) -> String {
    let lang = lang();
    if lang == "ja" {
        return ja.to_string();
    }
    if lang != "en" {
        if let Ok(a) = added().lock() {
            if a.0 == lang {
                if let Some(s) = a.1.get(ja) {
                    return s.clone();
                }
            }
        }
    }
    english().get(ja).cloned().unwrap_or_else(|| ja.to_string())
}

/// 訳してから {p0}・{p1}… を値に置き換える
pub fn f(ja: &str, args: &[&dyn std::fmt::Display]) -> String {
    let mut s = t(ja);
    for (i, a) in args.iter().enumerate() {
        s = s.replace(&format!("{{p{i}}}"), &a.to_string());
    }
    s
}

/// 画面から言語を知らせる
#[tauri::command]
pub fn set_ui_language(code: String) {
    set_lang(&code);
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn translate_and_fill() {
        set_lang("ja");
        assert_eq!(t("キャンセル"), "キャンセル");
        assert_eq!(f("保存に失敗しました: {p0}", &[&"x"]), "保存に失敗しました: x");
        set_lang("en");
        assert_eq!(t("キャンセル"), "Cancel");
        assert_eq!(t("訳の無い文言"), "訳の無い文言");
        set_lang("../bad");
        assert_eq!(lang(), "ja");
    }
}
