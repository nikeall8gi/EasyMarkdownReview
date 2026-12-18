//! 設定とレビュー（コメント）の保存。
//!
//! 設定の項目定義はフロントエンド（src/lib/settings.ts）が持ち、Rust 側は JSON をそのまま保存する。
//! ただし「編集モード」だけは Rust 側でも参照し、編集禁止中のファイル書き込みを拒否する（多層防御）。
//!
//! 複数のウィンドウ（別プロセス）が同時に保存しても互いの変更を消さないよう、
//! 保存は「ロック → 読み直す → 変えた分だけ当てる → 書く」で行う（update_settings・merge_review）。

use crate::paths;
use serde_json::{Map, Value};
use std::fs;
use std::path::{Path, PathBuf};
use std::time::{Duration, Instant};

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

/// 読めなかった保存ファイルの知らせ（画面が take_store_warnings で受け取って通知する）
static WARNINGS: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());

pub fn take_warnings() -> Vec<String> {
    std::mem::take(&mut *WARNINGS.lock().unwrap_or_else(|e| e.into_inner()))
}

/// 読めないときに読み直す回数と間隔（ウイルス対策ソフトなどが一瞬だけ開いているときのため）
const READ_TRIES: u32 = 5;
const READ_RETRY_WAIT: Duration = Duration::from_millis(100);

/// 読み直して当てるための読み込み。ファイルが無いときだけ空とする。
/// - 壊れていたら（JSON・UTF-8 として読めない）、黙って空にせず .bak へ移して残し、知らせる（次の保存で上書きして消さないため）
/// - あるのに読めない（ほかのソフトが開いている・権限がないなど）・壊れたファイルを残せないときは Err。
///   空として扱って変えた分だけを書くと、ほかの設定・コメントが消えるため、呼び出し元は保存をやめる
pub fn load_json_checked(path: &Path) -> Result<Value, String> {
    let mut tries = 0;
    let bytes = loop {
        match fs::read(path) {
            Ok(b) => break b,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => return Ok(Value::Object(Map::new())),
            Err(e) => {
                tries += 1;
                if tries >= READ_TRIES {
                    crate::applog::error("保存ファイルの読み込み", &format!("{}：{}", path.display(), e));
                    return Err(format!("保存ファイルを読めません：{}", path.display()));
                }
                std::thread::sleep(READ_RETRY_WAIT);
            }
        }
    };
    let parsed = std::str::from_utf8(&bytes).ok().and_then(|s| serde_json::from_str::<Value>(s).ok());
    match parsed {
        Some(v) if v.is_object() => Ok(v),
        _ => {
            let stamp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_secs()).unwrap_or(0);
            let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
            let bak = path.with_file_name(format!("{name}.{stamp}.bak"));
            if fs::rename(path, &bak).is_err() {
                let msg = format!("保存ファイルが壊れています：{}", path.display());
                crate::applog::error("保存ファイルの読み込み", &msg);
                return Err(msg);
            }
            let msg = format!("保存ファイルが壊れていたため、元のファイルを残して読み直しました：{}", bak.display());
            crate::applog::error("保存ファイルの読み込み", &msg);
            WARNINGS.lock().unwrap_or_else(|e| e.into_inner()).push(msg);
            Ok(Value::Object(Map::new()))
        }
    }
}

/// 表示のための読み込み（保存はしない）。読めないときは知らせて空を返す（保存のときは load_json_checked が断る）
fn load_json_for_view(path: &Path) -> Value {
    load_json_checked(path).unwrap_or_else(|msg| {
        WARNINGS.lock().unwrap_or_else(|e| e.into_inner()).push(msg);
        Value::Object(Map::new())
    })
}

/// 保存の排他（ほかのウィンドウ＝別プロセスとも）。データフォルダの store.lock をロックする。
/// 長く待たない（壊れたロックで止まらないよう、最長 5 秒であきらめて進める）
pub struct StoreLock(Option<fs::File>);

impl Drop for StoreLock {
    fn drop(&mut self) {
        if let Some(f) = &self.0 {
            let _ = f.unlock();
        }
    }
}

pub fn lock_store_in(dir: &Path) -> StoreLock {
    let Ok(f) = fs::OpenOptions::new().create(true).truncate(false).read(true).write(true).open(dir.join("store.lock")) else {
        return StoreLock(None);
    };
    let t0 = Instant::now();
    loop {
        match f.try_lock() {
            Ok(()) => return StoreLock(Some(f)),
            Err(fs::TryLockError::WouldBlock) if t0.elapsed() < Duration::from_secs(5) => std::thread::sleep(Duration::from_millis(15)),
            Err(_) => {
                crate::applog::error("保存の排他", "ロックを取れないまま保存します");
                return StoreLock(None);
            }
        }
    }
}

fn lock_store() -> StoreLock {
    lock_store_in(&paths::data_dir())
}

pub fn save_json(path: &Path, value: &Value) -> Result<(), String> {
    if !value.is_object() {
        return Err("保存データの形式が不正です".into());
    }
    let s = serde_json::to_string_pretty(value).map_err(|e| e.to_string())?;
    if s.len() > MAX_JSON_BYTES {
        return Err("保存データが大きすぎます".into());
    }
    // 一時ファイル名にプロセス番号を入れる（ほかのウィンドウの保存と同じ一時ファイルを使わない）
    let name = path.file_name().map(|n| n.to_string_lossy().to_string()).unwrap_or_default();
    let tmp = path.with_file_name(format!("{name}.{}.tmp", std::process::id()));
    fs::write(&tmp, s).map_err(|e| format!("保存に失敗しました: {}", e))?;
    fs::rename(&tmp, path).map_err(|e| {
        let _ = fs::remove_file(&tmp);
        format!("保存に失敗しました: {}", e)
    })
}

/// 最近使ったファイルの上限（src/lib/settings.ts と同じ）
const RECENT_MAX: usize = 12;

fn recent_key(v: &Value) -> String {
    let kind = v.get("kind").and_then(|k| k.as_str()).unwrap_or("");
    let paths = v.get("paths").and_then(|p| p.as_array()).map(|a| a.iter().filter_map(|x| x.as_str()).collect::<Vec<_>>().join("|")).unwrap_or_default();
    format!("{kind}{paths}")
}

/// 最近使ったファイルは、ほかのウィンドウで開いたものも残す（同じものは新しいほう）
fn merge_recent(mine: &Value, theirs: Option<&Value>) -> Value {
    let mut all: Vec<Value> = mine.as_array().cloned().unwrap_or_default();
    if let Some(t) = theirs.and_then(|t| t.as_array()) {
        all.extend(t.iter().cloned());
    }
    let at = |v: &Value| v.get("at").and_then(|a| a.as_f64()).unwrap_or(0.0);
    all.sort_by(|a, b| at(b).partial_cmp(&at(a)).unwrap_or(std::cmp::Ordering::Equal));
    let mut seen = std::collections::HashSet::new();
    all.retain(|v| seen.insert(recent_key(v)));
    all.truncate(RECENT_MAX);
    Value::Array(all)
}

/// 1 行に 1 語を書く設定（行ごとに合わせる）
const LINE_MERGED: &[&str] = &["notation.dictionary"];

/// 行ごとに合わせる：ほかのウィンドウの行（theirs）から、こちらで消した行を除き、こちらで足した行を後ろに足す
fn merge_lines(base: &str, mine: &str, theirs: &str) -> String {
    let b: std::collections::HashSet<&str> = base.lines().collect();
    let m: std::collections::HashSet<&str> = mine.lines().collect();
    let mut out: Vec<&str> = theirs.lines().filter(|l| m.contains(l) || !b.contains(l)).collect();
    let have: std::collections::HashSet<&str> = out.iter().copied().collect();
    let mut added = std::collections::HashSet::new();
    for l in mine.lines() {
        if !b.contains(l) && !have.contains(l) && added.insert(l) {
            out.push(l);
        }
    }
    out.join("\n")
}

/// 3 者で合わせる（base＝こちらが前に読んだ値、mine＝こちらの今の値、theirs＝保存されている値）。
/// こちらで変えていない所はほかのウィンドウの値、両方で変えた所はこちらの値。None は項目が無いこと
fn merge3(path: &str, base: Option<&Value>, mine: Option<&Value>, theirs: Option<&Value>) -> Option<Value> {
    if mine == base {
        return theirs.cloned();
    }
    if theirs == base || theirs == mine {
        return mine.cloned();
    }
    match (base, mine, theirs) {
        (Some(Value::Object(b)), Some(Value::Object(m)), Some(Value::Object(t))) => {
            let mut out = Map::new();
            let keys: std::collections::BTreeSet<&String> = b.keys().chain(m.keys()).chain(t.keys()).collect();
            for k in keys {
                if let Some(v) = merge3(&format!("{path}.{k}"), b.get(k), m.get(k), t.get(k)) {
                    out.insert(k.clone(), v);
                }
            }
            Some(Value::Object(out))
        }
        (Some(Value::String(b)), Some(Value::String(m)), Some(Value::String(t))) if LINE_MERGED.contains(&path) => {
            Some(Value::String(merge_lines(b, m, t)))
        }
        _ => mine.cloned(),
    }
}

/// 設定のうち、このウィンドウで変えた項目（patch）だけを、保存されている設定に当てる。
/// ほかのウィンドウで変えた項目は消さない。base（変える前にこちらが読んだ値）があれば、項目の中まで 3 者で合わせる
/// （表記の辞書は行ごと、列の幅・拡張子の割り当ては中の項目ごと）
pub fn apply_settings_patch(saved: &mut Value, patch: &Map<String, Value>, base: Option<&Map<String, Value>>) {
    let Some(obj) = saved.as_object_mut() else { return };
    for (k, v) in patch {
        let v = if k == "recent" {
            merge_recent(v, obj.get("recent"))
        } else if let Some(b) = base.and_then(|b| b.get(k)) {
            match merge3(k, Some(b), Some(v), obj.get(k)) {
                Some(v) => v,
                None => continue,
            }
        } else {
            v.clone()
        };
        obj.insert(k.clone(), v);
    }
}

/// 設定の項目のうち、変えたものだけを保存する。保存後の設定（ほかのウィンドウの変更も入る）を返す
pub fn update_settings(patch: &Map<String, Value>, base: Option<&Map<String, Value>>) -> Result<Value, String> {
    update_settings_at(&paths::settings_file(), &paths::data_dir(), patch, base)
}

fn update_settings_at(file: &Path, dir: &Path, patch: &Map<String, Value>, base: Option<&Map<String, Value>>) -> Result<Value, String> {
    let _lock = lock_store_in(dir);
    let mut v = load_json_checked(file)?;
    apply_settings_patch(&mut v, patch, base);
    save_json(file, &v)?;
    Ok(v)
}

pub fn load_settings() -> Value {
    let mut v = {
        let _lock = lock_store();
        load_json_for_view(&paths::settings_file())
    };
    if let Some(obj) = v.as_object_mut() {
        let empty = obj.get("userName").and_then(|u| u.as_str()).map(|s| s.trim().is_empty()).unwrap_or(true);
        if empty {
            obj.insert("userName".into(), Value::String(default_user_name()));
        }
    }
    v
}

/// エクスプローラー（右クリック・ファイルを渡して起動）で開いたとき、新しいウィンドウで開くか（既定）。
/// false なら起動中のウィンドウへ渡してタブで開く
pub fn shell_open_new_window(settings: &Value) -> bool {
    settings.get("shellOpenWindow").and_then(|v| v.as_str()) != Some("tab")
}

pub fn edit_mode_enabled(settings: &Value) -> bool {
    settings.get("editMode").and_then(|v| v.as_bool()).unwrap_or(false)
}

pub fn review_file(key: &str) -> PathBuf {
    review_file_in(&paths::reviews_dir(), key)
}

fn review_file_in(dir: &Path, key: &str) -> PathBuf {
    dir.join(format!("{:016x}.json", paths::fnv1a64(key)))
}

pub fn load_review(key: &str) -> Value {
    let _lock = lock_store();
    load_review_at(&review_file(key), key).unwrap_or_else(|msg| {
        WARNINGS.lock().unwrap_or_else(|e| e.into_inner()).push(msg);
        Value::Object(Map::new())
    })
}

/// 読めないときは Err（保存のときは、ほかのコメントを消さないよう保存をやめる）
fn load_review_at(file: &Path, key: &str) -> Result<Value, String> {
    let v = load_json_checked(file)?;
    // ハッシュ衝突時に別文書のコメントを見せない
    Ok(match v.get("key").and_then(|k| k.as_str()) {
        Some(k) if k == key => v,
        _ => Value::Object(Map::new()),
    })
}

/// コメントの変更（このウィンドウで足した・変えたもの upserts と、消したもの deletes）だけを、
/// 保存されている一覧に当てる。ほかのウィンドウで足したコメントは消さない。保存後の一覧を返す
pub fn merge_review(key: &str, upserts: Vec<Value>, deletes: Vec<String>) -> Result<Vec<Value>, String> {
    merge_review_in(&paths::reviews_dir(), &paths::data_dir(), key, upserts, deletes)
}

fn merge_review_in(dir: &Path, lock_dir: &Path, key: &str, upserts: Vec<Value>, deletes: Vec<String>) -> Result<Vec<Value>, String> {
    let _lock = lock_store_in(lock_dir);
    let file = review_file_in(dir, key);
    let saved = load_review_at(&file, key)?;
    let mut list: Vec<Value> = saved.get("comments").and_then(|c| c.as_array()).cloned().unwrap_or_default();
    let id_of = |v: &Value| v.get("id").and_then(|i| i.as_str()).map(String::from);
    let del: std::collections::HashSet<String> = deletes.into_iter().collect();
    list.retain(|c| id_of(c).is_none_or(|id| !del.contains(&id)));
    for u in upserts {
        let Some(id) = id_of(&u) else { continue };
        if del.contains(&id) {
            continue;
        }
        match list.iter_mut().find(|c| id_of(c).as_deref() == Some(id.as_str())) {
            Some(c) => *c = u,
            None => list.push(u),
        }
    }
    let mut obj = saved.as_object().cloned().unwrap_or_default();
    obj.insert("version".into(), Value::from(1));
    obj.insert("key".into(), Value::String(key.to_string()));
    obj.insert("comments".into(), Value::Array(list.clone()));
    save_json(&file, &Value::Object(obj))?;
    Ok(list)
}

/** 一覧表に読み込む文書の数の上限（壊れたファイルが大量にあっても止まらないように） */
const MAX_REVIEW_FILES: usize = 20_000;

/// この PC に保存したコメントを、文書ごとにすべて読む（コメントの無い文書は除く）
pub fn list_reviews() -> Vec<Value> {
    list_reviews_in(&paths::reviews_dir())
}

fn list_reviews_in(dir: &Path) -> Vec<Value> {
    let Ok(rd) = fs::read_dir(dir) else { return Vec::new() };
    rd.flatten()
        .map(|e| e.path())
        .filter(|p| p.extension().is_some_and(|x| x == "json"))
        .take(MAX_REVIEW_FILES)
        .map(|p| load_json(&p))
        .filter(|v| v.get("key").and_then(|k| k.as_str()).is_some_and(|k| !k.is_empty()))
        .filter(|v| v.get("comments").and_then(|c| c.as_array()).is_some_and(|c| !c.is_empty()))
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn list_reviews_skips_empty_and_broken() {
        let dir = std::env::temp_dir().join(format!("emr-reviews-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        save_json(&dir.join("a.json"), &json!({"key": "doc:C:/a.md", "comments": [{"id": "1"}]})).unwrap();
        save_json(&dir.join("b.json"), &json!({"key": "doc:C:/b.md", "comments": []})).unwrap();
        save_json(&dir.join("c.json"), &json!({"comments": [{"id": "2"}]})).unwrap();
        fs::write(dir.join("d.json"), "{壊れた").unwrap();
        fs::write(dir.join("e.txt"), "{}").unwrap();
        let list = list_reviews_in(&dir);
        assert_eq!(list.len(), 1);
        assert_eq!(list[0]["key"], "doc:C:/a.md");
        assert!(list_reviews_in(&dir.join("none")).is_empty());
        fs::remove_dir_all(&dir).ok();
    }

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
    fn review_merge_keeps_other_windows_comments() {
        let dir = std::env::temp_dir().join(format!("emr-merge-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let key = "doc:C:/a.md";
        // ウィンドウ A が 1 を、B が 2 を足す
        merge_review_in(&dir, &dir, key, vec![json!({"id": "1", "body": "A"})], vec![]).unwrap();
        merge_review_in(&dir, &dir, key, vec![json!({"id": "2", "body": "B"})], vec![]).unwrap();
        // A が 1 を直しても、B の 2 は残る
        let l = merge_review_in(&dir, &dir, key, vec![json!({"id": "1", "body": "A2"})], vec![]).unwrap();
        assert_eq!(l, vec![json!({"id": "1", "body": "A2"}), json!({"id": "2", "body": "B"})]);
        // B が 2 を消すと消える（A の一覧に 2 が無くても、A の保存では消さない）
        let l = merge_review_in(&dir, &dir, key, vec![], vec!["2".into()]).unwrap();
        assert_eq!(l, vec![json!({"id": "1", "body": "A2"})]);
        assert_eq!(load_review_at(&review_file_in(&dir, key), key).unwrap()["comments"], json!([{"id": "1", "body": "A2"}]));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn settings_patch_keeps_other_keys_and_recent() {
        let dir = std::env::temp_dir().join(format!("emr-settings-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("settings.json");
        save_json(&f, &json!({"editMode": true, "gitlabUrl": "https://b", "recent": [{"kind": "preview", "paths": ["B"], "at": 2}]})).unwrap();
        // A が言語と最近使ったファイルだけを変える
        let patch = json!({"language": "en", "recent": [{"kind": "preview", "paths": ["A"], "at": 3}, {"kind": "preview", "paths": ["B"], "at": 1}]});
        let v = update_settings_at(&f, &dir, patch.as_object().unwrap(), None).unwrap();
        assert_eq!(v["editMode"], json!(true));
        assert_eq!(v["gitlabUrl"], json!("https://b"));
        assert_eq!(v["language"], json!("en"));
        assert_eq!(v["recent"], json!([{"kind": "preview", "paths": ["A"], "at": 3}, {"kind": "preview", "paths": ["B"], "at": 2}]));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn settings_merge_inside_items() {
        // A が辞書に語を足し、列の幅を 1 つ変えたあと、B が表記チェックの別の設定と辞書・列の幅を変える
        let base = json!({
            "notation": {"variants": true, "dictionary": "誤1,正1\n誤2,正2"},
            "colWidths": {"a": 10, "b": 20},
            "syntaxMap": {"x": "X", "y": "Y"}
        });
        let mut saved = json!({
            "notation": {"variants": true, "dictionary": "誤1,正1\n誤2,正2\nA語,A正"},
            "colWidths": {"a": 11, "b": 20},
            "syntaxMap": {"x": "X", "y": "Y", "z": "Z"}
        });
        let patch = json!({
            "notation": {"variants": false, "dictionary": "誤2,正2\nB語,B正"},
            "colWidths": {"a": 10, "b": 25},
            "syntaxMap": {"x": "X"}
        });
        apply_settings_patch(&mut saved, patch.as_object().unwrap(), base.as_object());
        assert_eq!(saved["notation"]["variants"], json!(false));
        // A の足した語は残り、B が消した語は消え、B が足した語は後ろに付く
        assert_eq!(saved["notation"]["dictionary"], json!("誤2,正2\nA語,A正\nB語,B正"));
        assert_eq!(saved["colWidths"], json!({"a": 11, "b": 25}));
        // B は y を消した。A が足した z は残る
        assert_eq!(saved["syntaxMap"], json!({"x": "X", "z": "Z"}));
    }

    #[test]
    fn settings_merge_conflict_takes_mine() {
        let base = json!({"notation": {"sentenceLength": 100}, "categories": [{"id": "a"}]});
        let mut saved = json!({"notation": {"sentenceLength": 80}, "categories": [{"id": "b"}]});
        let patch = json!({"notation": {"sentenceLength": 120}, "categories": [{"id": "c"}]});
        apply_settings_patch(&mut saved, patch.as_object().unwrap(), base.as_object());
        assert_eq!(saved["notation"]["sentenceLength"], json!(120));
        assert_eq!(saved["categories"], json!([{"id": "c"}]));
        // base が無ければ、これまでどおり項目ごとに置き換える
        let mut saved = json!({"notation": {"a": 1, "b": 1}});
        apply_settings_patch(&mut saved, json!({"notation": {"a": 2}}).as_object().unwrap(), None);
        assert_eq!(saved["notation"], json!({"a": 2}));
    }

    #[test]
    fn broken_file_is_kept_as_bak() {
        let dir = std::env::temp_dir().join(format!("emr-broken-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("settings.json");
        fs::write(&f, "{壊れた").unwrap();
        assert_eq!(load_json_checked(&f), Ok(json!({})));
        assert!(!f.exists());
        let baks: Vec<_> = fs::read_dir(&dir).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().ends_with(".bak")).collect();
        assert_eq!(baks.len(), 1);
        assert_eq!(fs::read_to_string(baks[0].path()).unwrap(), "{壊れた");
        assert!(!take_warnings().is_empty());
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn file_not_utf8_is_kept_as_bak() {
        let dir = std::env::temp_dir().join(format!("emr-not-utf8-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("settings.json");
        fs::write(&f, b"{\"a\": \"\xff\xfe\"}").unwrap();
        assert_eq!(load_json_checked(&f), Ok(json!({})));
        assert!(!f.exists());
        let baks: Vec<_> = fs::read_dir(&dir).unwrap().flatten().filter(|e| e.file_name().to_string_lossy().ends_with(".bak")).collect();
        assert_eq!(baks.len(), 1);
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn missing_file_is_empty() {
        let dir = std::env::temp_dir().join(format!("emr-missing-{}", std::process::id()));
        assert_eq!(load_json_checked(&dir.join("none.json")), Ok(json!({})));
    }

    /// あるのに読めない保存ファイル（ここではフォルダで代用）では、変えた分だけを書いて残りを消したりせず、保存をやめる
    #[test]
    fn unreadable_file_stops_saving() {
        let dir = std::env::temp_dir().join(format!("emr-unreadable-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("settings.json");
        fs::create_dir_all(&f).unwrap();
        assert!(load_json_checked(&f).is_err());
        assert!(update_settings_at(&f, &dir, json!({"language": "en"}).as_object().unwrap(), None).is_err());
        assert!(f.is_dir());
        fs::remove_dir_all(&dir).ok();
    }

    /// ほかのソフト（ウイルス対策など）が共有なしで開いている間は、設定もコメントも書かない
    #[cfg(windows)]
    #[test]
    fn locked_file_is_not_overwritten() {
        use std::os::windows::fs::OpenOptionsExt;
        let dir = std::env::temp_dir().join(format!("emr-locked-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let f = dir.join("settings.json");
        save_json(&f, &json!({"editMode": true, "gitlabUrl": "https://b"})).unwrap();
        let key = "doc:C:/a.md";
        merge_review_in(&dir, &dir, key, vec![json!({"id": "1", "body": "A"})], vec![]).unwrap();
        let rf = review_file_in(&dir, key);
        {
            let _s = fs::OpenOptions::new().read(true).share_mode(0).open(&f).unwrap();
            let _r = fs::OpenOptions::new().read(true).share_mode(0).open(&rf).unwrap();
            assert!(update_settings_at(&f, &dir, json!({"language": "en"}).as_object().unwrap(), None).is_err());
            assert!(merge_review_in(&dir, &dir, key, vec![json!({"id": "2", "body": "B"})], vec![]).is_err());
        }
        // 開放後は、元の内容が残ったまま
        assert_eq!(load_json_checked(&f).unwrap(), json!({"editMode": true, "gitlabUrl": "https://b"}));
        assert_eq!(load_review_at(&rf, key).unwrap()["comments"], json!([{"id": "1", "body": "A"}]));
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn store_lock_is_exclusive_and_released() {
        let dir = std::env::temp_dir().join(format!("emr-lock-{}", std::process::id()));
        fs::create_dir_all(&dir).unwrap();
        let a = lock_store_in(&dir);
        assert!(a.0.is_some());
        let f = fs::OpenOptions::new().read(true).write(true).open(dir.join("store.lock")).unwrap();
        assert!(matches!(f.try_lock(), Err(fs::TryLockError::WouldBlock)));
        drop(a);
        assert!(f.try_lock().is_ok());
        let _ = f.unlock();
        fs::remove_dir_all(&dir).ok();
    }

    #[test]
    fn default_user_is_not_empty() {
        assert!(!default_user_name().is_empty());
    }
}
