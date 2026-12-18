//! フロントエンドから呼ばれる Tauri コマンド。
//!
//! ファイルダイアログ・外部アクセス承認ダイアログは Rust 側で表示し、
//! WebView 側からは保存先や承認結果を偽装できないようにしている。

use crate::cli::{self, LaunchRequest};
use crate::docio::{self, DirEntryInfo, TextDoc};
use crate::folder::{self, FolderCompareOptions, FolderCompareResult};
use crate::netpolicy::{self, NetworkStatus};
use crate::{paths, shell, store};
use serde::Serialize;
use serde_json::Value;
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use tauri::{AppHandle, Emitter, Manager, State, WebviewUrl, WebviewWindowBuilder, WindowEvent};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// すべての WebView で共通にする WebView2 起動引数。
/// ウィンドウごとに異なると WebView2 環境の作成に失敗するため、tauri.conf.json と一致させる（テストで検査）。
/// - msSmartScreenProtection 無効化: 閲覧 URL を Microsoft へ送信させない
/// - msOneAuthWAM・msForceOneAuthWAM 無効化: WebView2 が Windows のサインイン アカウントの名前と写真を
///   substrate.office.com へ取りに行くのを止める（oneauth.dll を読み込ませない）。片方だけでは止まらない
/// - バックグラウンド通信・コンポーネント更新・ドメイン信頼性レポートを無効化
/// - プロキシを使わない: 画面はネットワークを使わないため。Windows のプロキシ自動構成スクリプト（PAC）を取りに行かせない
///   （GitLab 連携は Rust 側の WinHTTP が Windows のプロキシ設定をそのまま使うので影響しない）
pub const BROWSER_ARGS: &str = "--disable-features=msWebOOUI,msPdfOOUI,msSmartScreenProtection,msOneAuthWAM,msForceOneAuthWAM --disable-background-networking --disable-component-update --disable-domain-reliability --no-pings --no-proxy-server";

pub struct AppState {
    pub settings: Mutex<Value>,
    pub launch: Mutex<Option<LaunchRequest>>,
    /// GitLab の接続状態（承認・ログイン。保存しない）
    pub gitlab: Mutex<crate::gitlab::Session>,
}

fn exe_path() -> PathBuf {
    std::env::current_exe().unwrap_or_default()
}

#[tauri::command]
pub fn take_launch_request(state: State<'_, AppState>) -> Option<LaunchRequest> {
    state.launch.lock().ok().and_then(|mut l| l.take())
}

#[tauri::command]
pub fn read_text_file(app: AppHandle, path: String) -> Result<TextDoc, String> {
    let p = PathBuf::from(&path);
    let doc = docio::read_text_file(&p)?;
    // 文書と同じフォルダの画像だけをプレビューに表示できるようにする（最小権限）
    if let Some(dir) = p.parent() {
        // ドライブ直下・ユーザーのフォルダ直下の文書では、サブフォルダまで広げない
        let _ = app.asset_protocol_scope().allow_directory(dir, !broad_dir(dir));
    }
    Ok(doc)
}

/// サブフォルダまで画像の表示範囲に入れると広すぎるフォルダ（ドライブ直下・ユーザーのフォルダ・その親）
fn broad_dir(dir: &Path) -> bool {
    if dir.parent().is_none() {
        return true;
    }
    match std::env::var_os("USERPROFILE").map(PathBuf::from) {
        Some(home) => {
            let same = |a: &Path, b: &Path| a.to_string_lossy().to_lowercase() == b.to_string_lossy().to_lowercase();
            same(dir, &home) || home.parent().is_some_and(|h| same(dir, h))
        }
        None => false,
    }
}

#[tauri::command]
pub fn write_text_file(
    state: State<'_, AppState>,
    path: String,
    text: String,
    encoding: String,
    bom: bool,
    eol: String,
) -> Result<u64, String> {
    let edit = state.settings.lock().map(|s| store::edit_mode_enabled(&s)).unwrap_or(false);
    if !edit {
        return Err("編集モードが無効のため保存できません（設定 → 編集モード）".into());
    }
    docio::write_text_file(Path::new(&path), &text, &encoding, bom, &eol)
}

#[tauri::command]
pub fn list_dir(path: String, show_all: bool) -> Result<Vec<DirEntryInfo>, String> {
    docio::list_dir(Path::new(&path), show_all)
}

/// ファイルの更新日時（ミリ秒。無ければ 0）。保存の前に、ほかのアプリで変わっていないか確かめる
#[tauri::command]
pub fn file_modified(path: String) -> u64 {
    docio::file_modified(Path::new(&path))
}

#[tauri::command]
pub fn path_kind(path: String) -> String {
    let p = Path::new(&path);
    if p.is_dir() {
        "dir".into()
    } else if p.is_file() {
        "file".into()
    } else {
        "none".into()
    }
}

#[tauri::command]
pub async fn compare_folders(left: String, right: String, options: FolderCompareOptions, op: u64, on_progress: tauri::ipc::Channel<crate::gitlab::api::Progress>) -> Result<FolderCompareResult, String> {
    use crate::gitlab::api;
    let r = tauri::async_runtime::spawn_blocking(move || {
        // 進み具合は 0.2 秒おきに知らせる（中止は毎回確かめる）
        let mut last = std::time::Instant::now();
        folder::compare_folders_with(Path::new(&left), Path::new(&right), &options, &mut |stage, done, total| {
            if last.elapsed().as_millis() >= 200 {
                last = std::time::Instant::now();
                let _ = on_progress.send(api::Progress { stage: stage.to_string(), done, total, items: Vec::new() });
            }
            !api::is_cancelled(op)
        })
    })
    .await
    .map_err(|e| e.to_string());
    api::finish_op(op);
    r?
}

/// フォルダの中を全文検索する（読むだけ。op で中止できる）
#[tauri::command]
pub async fn search_folder(root: String, options: crate::search::SearchOptions, op: u64, on_progress: tauri::ipc::Channel<crate::gitlab::api::Progress>) -> Result<crate::search::SearchResult, String> {
    use crate::gitlab::api;
    let r = tauri::async_runtime::spawn_blocking(move || {
        let mut last = std::time::Instant::now();
        crate::search::search_folder(Path::new(&root), &options, &mut |stage, done, total| {
            if last.elapsed().as_millis() >= 200 {
                last = std::time::Instant::now();
                let _ = on_progress.send(api::Progress { stage: stage.to_string(), done, total, items: Vec::new() });
            }
            !api::is_cancelled(op)
        })
    })
    .await
    .map_err(|e| e.to_string());
    api::finish_op(op);
    r?
}

/// 用語集（CSV）を読む。文書と違い、そのフォルダの画像をプレビューに出す許可は与えない
#[tauri::command]
pub fn read_glossary(path: String) -> Result<String, String> {
    let d = docio::read_text_file(&PathBuf::from(&path))?;
    if d.binary {
        return Err("テキストのファイルではありません。CSV かタブ区切りのファイルを指定してください".into());
    }
    Ok(d.text)
}

/// ファイル・フォルダを選ぶ。kind が "csv" なら CSV・タブ区切りを先に出す（既定は Markdown）
#[tauri::command]
pub async fn pick_paths(app: AppHandle, folder: bool, multiple: bool, title: Option<String>, kind: Option<String>) -> Vec<String> {
    let mut d = app.dialog().file();
    if let Some(t) = title {
        d = d.set_title(t);
    }
    if !folder {
        d = if kind.as_deref() == Some("csv") {
            d.add_filter(crate::i18n::t("CSV・タブ区切り"), &["csv", "tsv", "txt"])
        } else if kind.as_deref() == Some("json") {
            d.add_filter("JSON", &["json"])
        } else {
            d.add_filter("Markdown", docio::MARKDOWN_EXTS)
        }
        .add_filter(crate::i18n::t("すべてのファイル"), &["*"]);
    }
    let picked = match (folder, multiple) {
        (true, true) => d.blocking_pick_folders().unwrap_or_default(),
        (true, false) => d.blocking_pick_folder().into_iter().collect(),
        (false, true) => d.blocking_pick_files().unwrap_or_default(),
        (false, false) => d.blocking_pick_file().into_iter().collect(),
    };
    picked.into_iter().filter_map(|p| p.into_path().ok()).map(|p| p.to_string_lossy().to_string()).collect()
}

#[tauri::command]
pub fn load_settings(state: State<'_, AppState>) -> Value {
    let v = store::load_settings();
    crate::limits::apply_settings(&v);
    crate::par::apply_settings(&v);
    crate::gitlab::diskcache::apply_settings(&v);
    if let Ok(mut s) = state.settings.lock() {
        *s = v.clone();
    }
    v
}

/// 変えた設定の項目だけを保存する（ほかのウィンドウで変えた項目は消さない）。保存後の設定を返す
#[tauri::command]
pub fn update_settings(
    state: State<'_, AppState>,
    patch: serde_json::Map<String, Value>,
    base: Option<serde_json::Map<String, Value>>,
) -> Result<Value, String> {
    let settings = store::update_settings(&patch, base.as_ref())?;
    crate::limits::apply_settings(&settings);
    crate::par::apply_settings(&settings);
    crate::gitlab::diskcache::apply_settings(&settings);
    if let Ok(mut s) = state.settings.lock() {
        *s = settings.clone();
    }
    Ok(settings)
}

/// 読めなかった保存ファイルの知らせ（画面で通知する）
#[tauri::command]
pub fn take_store_warnings() -> Vec<String> {
    store::take_warnings()
}

#[tauri::command]
pub fn default_user_name() -> String {
    store::default_user_name()
}

#[tauri::command]
pub fn load_review(key: String) -> Value {
    store::load_review(&key)
}

/// レビュー結果の一覧表：この PC に保存したコメントを、文書ごとにすべて読む
#[tauri::command]
pub fn list_reviews() -> Vec<Value> {
    store::list_reviews()
}

/// コメントの変更（足した・変えたもの upserts、消したもの deletes）だけを保存する。保存後の一覧を返す
#[tauri::command]
pub fn merge_review(key: String, upserts: Vec<Value>, deletes: Vec<String>) -> Result<Vec<Value>, String> {
    store::merge_review(&key, upserts, deletes)
}

/// コメント一覧を Markdown として保存（保存先は Rust 側のダイアログでユーザーが選ぶ）
#[tauri::command]
pub async fn export_markdown(app: AppHandle, default_name: String, content: String, default_dir: Option<String>) -> Result<Option<String>, String> {
    let mut dlg = app
        .dialog()
        .file()
        .set_title(crate::i18n::t("コメント一覧を Markdown で保存"))
        .set_file_name(&default_name)
        .add_filter("Markdown", &["md"]);
    // 保存先フォルダ（設定、または文書と同じフォルダ）があれば、そこを最初に開く
    if let Some(dir) = default_dir.filter(|d| Path::new(d).is_dir()) {
        dlg = dlg.set_directory(dir);
    }
    let picked = dlg.blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, content.as_bytes()).map_err(|e| format!("保存に失敗しました: {}", e))?;
    Ok(Some(path.to_string_lossy().to_string()))
}

/// 一覧を CSV として保存（保存先は Rust 側のダイアログでユーザーが選ぶ。内容は画面側で作った BOM 付き UTF-8）
#[tauri::command]
pub async fn export_csv(app: AppHandle, default_name: String, content: String, title: Option<String>) -> Result<Option<String>, String> {
    let picked = app
        .dialog()
        .file()
        .set_title(title.unwrap_or_else(|| crate::i18n::t("一覧を CSV で保存")))
        .set_file_name(&default_name)
        .add_filter(crate::i18n::t("CSV（カンマ区切り）"), &["csv"])
        .blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, content.as_bytes()).map_err(|e| {
        crate::applog::error("CSV の保存", &format!("{} → {}", path.display(), e));
        format!("保存に失敗しました: {}", e)
    })?;
    Ok(Some(path.to_string_lossy().to_string()))
}

/// 文書を名前を付けて保存する（3 者比較のマージ結果など。保存先は Rust 側のダイアログでユーザーが選ぶ）。
/// 文字コード・BOM・改行は元の文書に合わせる
#[tauri::command]
pub async fn save_text_as(app: AppHandle, default_name: String, text: String, encoding: String, bom: bool, eol: String, default_dir: Option<String>) -> Result<Option<String>, String> {
    let bytes = docio::encode(&text, &encoding, bom, &eol)?;
    let mut dlg = app.dialog().file().set_title(crate::i18n::t("マージ結果を保存")).set_file_name(&default_name).add_filter("Markdown", &["md"]).add_filter(crate::i18n::t("すべてのファイル"), &["*"]);
    if let Some(dir) = default_dir.filter(|d| Path::new(d).is_dir()) {
        dlg = dlg.set_directory(dir);
    }
    let Some(fp) = dlg.blocking_save_file() else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, bytes).map_err(|e| {
        crate::applog::error("マージ結果の保存", &format!("{} → {}", path.display(), e));
        format!("保存に失敗しました: {}", e)
    })?;
    Ok(Some(path.to_string_lossy().to_string()))
}

/// patch の 1 つの部分（見出しは UTF-8、本文はそのファイルの文字コード。git と同じくファイルのバイトのまま書く）
#[derive(serde::Deserialize)]
pub struct PatchPart {
    pub text: String,
    pub encoding: String,
}

/// 差分を patch（unified diff）として保存（保存先は Rust 側のダイアログでユーザーが選ぶ）
#[tauri::command]
pub async fn export_patch(app: AppHandle, default_name: String, parts: Vec<PatchPart>) -> Result<Option<String>, String> {
    let mut bytes = Vec::new();
    for p in &parts {
        bytes.extend(docio::encode_raw(&p.text, &p.encoding, false).map_err(|e| format!("patch を作れません: {}", e))?);
    }
    let picked = app
        .dialog()
        .file()
        .set_title(crate::i18n::t("差分を patch で保存"))
        .set_file_name(&default_name)
        .add_filter(crate::i18n::t("patch（差分）"), &["patch", "diff"])
        .blocking_save_file();
    let Some(fp) = picked else { return Ok(None) };
    let path = fp.into_path().map_err(|e| e.to_string())?;
    std::fs::write(&path, &bytes).map_err(|e| {
        crate::applog::error("patch の保存", &format!("{} → {}", path.display(), e));
        format!("保存に失敗しました: {}", e)
    })?;
    Ok(Some(path.to_string_lossy().to_string()))
}

/// ファイルの中身をそのまま返す（patch の git のハッシュ・バイナリの差分に使う）
#[tauri::command]
pub fn read_file_bytes(path: String) -> Result<tauri::ipc::Response, String> {
    docio::read_bytes(Path::new(&path)).map(tauri::ipc::Response::new)
}

/// 文字列をその文字コードのバイトにする（改行はそのまま。GitLab のファイル・編集中の文書の git のハッシュに使う）
#[tauri::command]
pub fn encode_text(text: String, encoding: String, bom: bool) -> Result<tauri::ipc::Response, String> {
    docio::encode_raw(&text, &encoding, bom).map(tauri::ipc::Response::new)
}

#[tauri::command]
pub fn get_selected_left() -> Option<String> {
    cli::read_selected_left(&paths::select_left_file())
}

#[tauri::command]
pub fn set_selected_left(path: Option<String>) -> Result<(), String> {
    match path {
        Some(p) => cli::store_selected_left(&paths::select_left_file(), &p).map_err(|e| e.to_string()),
        None => {
            cli::clear_selected_left(&paths::select_left_file());
            Ok(())
        }
    }
}

/// 外部 URL を開く。必ずネイティブの確認ダイアログでユーザーの承認を得る。
#[tauri::command]
pub async fn open_external(app: AppHandle, url: String) -> Result<bool, String> {
    // 承認ダイアログは Rust 側で表示する（JavaScript から承認を省略できない）
    netpolicy::open_external_with(
        &url,
        |u| {
            app.dialog()
                .message(netpolicy::approval_message(u, &crate::i18n::t("次のページを既定のブラウザーで開こうとしています。")))
                .title(crate::i18n::t("外部アクセスの承認"))
                .kind(MessageDialogKind::Warning)
                .buttons(MessageDialogButtons::OkCancelCustom(crate::i18n::t("許可して開く"), crate::i18n::t("キャンセル")))
                .blocking_show()
        },
        shell::shell_open,
    )
}

#[tauri::command]
pub fn network_status() -> NetworkStatus {
    netpolicy::status()
}

#[tauri::command]
pub fn reveal_in_explorer(path: String) -> Result<(), String> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err("ファイルが見つかりません".into());
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        std::process::Command::new("explorer.exe")
            .raw_arg(format!("/select,\"{}\"", p.display()))
            .spawn()
            .map_err(|e| e.to_string())?;
    }
    Ok(())
}

/// あとから足す言語の定義ファイル 1 つ（ファイル名と中身）
#[derive(serde::Serialize)]
pub struct UserLanguageFile {
    pub file: String,
    pub text: String,
}

const MAX_LANG_FILES: usize = 200;
const MAX_LANG_BYTES: u64 = 512 * 1024;

/// 言語の定義フォルダの *.json を読む（中身の解釈は画面側）。大きすぎるもの・読めないものは飛ばす
pub fn read_language_files(dir: &std::path::Path) -> Vec<UserLanguageFile> {
    let Ok(rd) = std::fs::read_dir(dir) else { return Vec::new() };
    let mut files: Vec<_> = rd
        .flatten()
        .map(|e| e.path())
        .filter(|p| p.is_file() && p.extension().and_then(|e| e.to_str()).is_some_and(|e| e.eq_ignore_ascii_case("json")))
        .filter(|p| p.metadata().map(|m| m.len() <= MAX_LANG_BYTES).unwrap_or(false))
        .collect();
    files.sort();
    files
        .into_iter()
        .take(MAX_LANG_FILES)
        .filter_map(|p| {
            let text = std::fs::read_to_string(&p).ok()?;
            Some(UserLanguageFile { file: p.file_name()?.to_string_lossy().into_owned(), text: text.trim_start_matches('\u{feff}').to_string() })
        })
        .collect()
}

#[tauri::command]
pub fn user_languages() -> Vec<UserLanguageFile> {
    read_language_files(&paths::syntax_dir())
}

/// 言語の定義の見本（.txt なので読み込まれない。名前を .json に変えると使われる）
const LANGUAGE_SAMPLE: &str = include_str!("../resources/language-sample.json");

/// 言語の定義フォルダを作り（見本も置き）、エクスプローラーで開く
#[tauri::command]
pub fn open_syntax_dir() -> Result<String, String> {
    let dir = paths::syntax_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let sample = dir.join("_見本.json.txt");
    if !sample.exists() {
        let _ = std::fs::write(&sample, LANGUAGE_SAMPLE);
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe").arg(&dir).spawn().map_err(|e| e.to_string())?;
    }
    Ok(dir.display().to_string())
}

#[tauri::command]
pub fn integration_status() -> shell::IntegrationStatus {
    shell::status(&exe_path())
}

#[tauri::command]
pub fn set_context_menu(enabled: bool) -> Result<shell::IntegrationStatus, String> {
    if enabled {
        shell::register_context_menu(&exe_path())?;
    } else {
        shell::unregister_context_menu()?;
    }
    Ok(shell::status(&exe_path()))
}

#[tauri::command]
pub async fn set_start_menu(enabled: bool) -> Result<shell::IntegrationStatus, String> {
    shell::set_shortcut(shell::start_menu_dir(), &exe_path(), enabled)?;
    Ok(shell::status(&exe_path()))
}

#[tauri::command]
pub async fn set_desktop_shortcut(enabled: bool) -> Result<shell::IntegrationStatus, String> {
    shell::set_shortcut(shell::desktop_dir(), &exe_path(), enabled)?;
    Ok(shell::status(&exe_path()))
}

#[tauri::command]
pub async fn pin_taskbar() -> Result<String, String> {
    shell::pin_to_taskbar(&exe_path())
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub app_version: String,
    pub tauri_version: String,
    pub webview_version: String,
    pub os: String,
    pub data_dir: String,
    pub exe_path: String,
    pub log_file: String,
    /// PC のメモリ（GB。取得できなければ 0）
    pub memory_gb: f64,
    /// 大容量モードを使えるか（メモリ 16GB 以上）
    pub large_memory_available: bool,
    /// いま大容量モードで動いているか
    pub large_memory: bool,
    /// この PC の論理 CPU の数（設定「使用 Core」の上限）
    pub cpu_count: usize,
}

#[tauri::command]
pub fn app_info(app: AppHandle) -> AppInfo {
    AppInfo {
        app_version: app.package_info().version.to_string(),
        tauri_version: tauri::VERSION.to_string(),
        webview_version: tauri::webview_version().unwrap_or_else(|_| "不明".into()),
        os: format!("{} {}", std::env::consts::OS, std::env::consts::ARCH),
        data_dir: paths::data_dir().display().to_string(),
        exe_path: exe_path().display().to_string(),
        log_file: crate::applog::log_file().display().to_string(),
        memory_gb: crate::limits::total_memory_bytes().map(|b| (b as f64 / 1073741824.0 * 10.0).round() / 10.0).unwrap_or(0.0),
        large_memory_available: crate::limits::large_available(),
        large_memory: crate::limits::large(),
        cpu_count: crate::par::cpu_count(),
    }
}

/// 画面側で起きたエラーをログに書く（PC 内のファイルだけ）
#[tauri::command]
pub fn write_log(source: String, message: String) {
    let source: String = source.chars().take(80).collect();
    crate::applog::error(&format!("画面:{}", source), &message);
}

/// エラーログのフォルダ（target = "folder"）か、ログファイル（"file"、既定のアプリで開く）を開く
#[tauri::command]
pub fn open_log(target: String) -> Result<(), String> {
    let file = crate::applog::log_file();
    if !file.exists() {
        std::fs::write(&file, "# EasyMarkdownReview のエラーログ（エラーが起きたときだけ記録します）\r\n").map_err(|e| e.to_string())?;
    }
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        let arg = match target.as_str() {
            "folder" => format!("\"{}\"", crate::applog::log_dir().display()),
            "file" => format!("\"{}\"", file.display()),
            _ => return Err("開く対象の指定が正しくありません".into()),
        };
        std::process::Command::new("explorer.exe").raw_arg(arg).spawn().map_err(|e| e.to_string())?;
    }
    #[cfg(not(windows))]
    let _ = target;
    Ok(())
}

/// ポップアップのプレビューウィンドウを開く（既にあれば前面へ）
#[tauri::command]
pub async fn open_popup_preview(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("popup") {
        let _ = w.unminimize();
        let _ = w.set_focus();
        return Ok(());
    }
    let w = WebviewWindowBuilder::new(&app, "popup", WebviewUrl::App("index.html?view=popup".into()))
        .title(crate::i18n::t("プレビュー - EasyMarkdownReview"))
        .inner_size(960.0, 1000.0)
        .min_inner_size(420.0, 320.0)
        .additional_browser_args(BROWSER_ARGS)
        .build()
        .map_err(|e| e.to_string())?;
    // 閉じたことをアプリ本体のウィンドウに知らせる（下のプレビュー差分を元に戻す）。
    // ページ側の通知（beforeunload）は閉じ方によって届かないことがあるため、ウィンドウの破棄で確実に知らせる
    let handle = app.clone();
    w.on_window_event(move |e| {
        if let WindowEvent::Destroyed = e {
            let _ = handle.emit("popup-closed", ());
        }
    });
    Ok(())
}

/// ポップアップのプレビューウィンドウを閉じる（アプリ本体の「ここに戻す」）
#[tauri::command]
pub async fn close_popup_preview(app: AppHandle) -> Result<(), String> {
    if let Some(w) = app.get_webview_window("popup") {
        w.close().map_err(|e| e.to_string())?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::broad_dir;
    use std::path::Path;

    #[test]
    fn drive_root_is_not_opened_recursively() {
        assert!(broad_dir(Path::new("C:\\")));
        assert!(!broad_dir(Path::new("C:\\docs\\spec")));
    }
}
