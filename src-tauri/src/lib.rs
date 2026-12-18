//! EasyMarkdownReview バックエンド
//!
//! 重い処理（ファイル IO・文字コード判定・フォルダ比較）は Rust 側、
//! 表示（差分ビュー・プレビュー・Mermaid）は WebView 側で行う。

pub mod applog;
pub mod cli;
pub mod commands;
pub mod docio;
pub mod folder;
pub mod gitlab;
pub mod i18n;
pub mod langpack;
pub mod limits;
pub mod netpolicy;
pub mod par;
pub mod paths;
pub mod search;
pub mod shell;
pub mod sources;
pub mod store;

use commands::AppState;
use std::sync::Mutex;
use tauri::{Emitter, Manager};

fn focus_main(app: &tauri::AppHandle) {
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

pub fn run() {
    let args: Vec<String> = std::env::args().skip(1).collect();

    // エクスプローラー右クリックからの呼び出しは WebView を起動する前に処理する（高速・省メモリ）
    match cli::pre_launch(&args) {
        cli::PreAction::Exit => return,
        cli::PreAction::Relaunch(new_args) => {
            if let Ok(exe) = std::env::current_exe() {
                let _ = std::process::Command::new(exe).args(new_args).spawn();
            }
            return;
        }
        cli::PreAction::Continue => {}
    }

    let cwd = std::env::current_dir().unwrap_or_default();
    let initial = cli::parse_request(&args, &cwd);
    let settings = store::load_settings();
    limits::apply_settings(&settings);
    par::apply_settings(&settings);
    gitlab::diskcache::apply_settings(&settings);

    let mut builder = tauri::Builder::default();
    // 2つ目以降の起動は既存ウィンドウへ転送（WebView2 を複数起動しない＝メモリ節約）。
    // ただしエクスプローラーからファイルを渡されたときは、設定（既定）に従って新しいウィンドウで開く。
    // 右側待ち（「比較」を 1 つだけ選んだ）は、続けて選ぶファイルを受け取れるよう、起動中のウィンドウへ渡す
    if !cli::opens_new_window(&initial, store::shell_open_new_window(&settings)) {
        builder = builder.plugin(tauri_plugin_single_instance::init(|app, argv, cwd| {
            let rest: Vec<String> = argv.into_iter().skip(1).collect();
            let req = cli::parse_request(&rest, std::path::Path::new(&cwd));
            let _ = app.emit_to("main", "launch-request", req);
            focus_main(app);
        }));
    }
    builder
        .plugin(tauri_plugin_dialog::init())
        .manage(AppState { settings: Mutex::new(settings), launch: Mutex::new(Some(initial)), gitlab: Mutex::new(Default::default()) })
        .on_window_event(|window, event| {
            // メインウィンドウを閉じたらポップアップも閉じてプロセスを終了
            if window.label() == "main" {
                if let tauri::WindowEvent::Destroyed = event {
                    window.app_handle().exit(0);
                }
            }
        })
        .invoke_handler(tauri::generate_handler![
            commands::take_launch_request,
            commands::read_text_file,
            commands::write_text_file,
            commands::list_dir,
            commands::path_kind,
            commands::file_modified,
            commands::compare_folders,
            commands::search_folder,
            commands::pick_paths,
            commands::load_settings,
            commands::update_settings,
            commands::take_store_warnings,
            commands::default_user_name,
            commands::load_review,
            commands::list_reviews,
            commands::merge_review,
            commands::export_markdown,
            commands::export_csv,
            commands::export_patch,
            commands::save_text_as,
            commands::read_glossary,
            commands::read_file_bytes,
            commands::encode_text,
            commands::get_selected_left,
            commands::set_selected_left,
            commands::open_external,
            commands::network_status,
            commands::reveal_in_explorer,
            commands::user_languages,
            commands::open_syntax_dir,
            commands::integration_status,
            commands::set_context_menu,
            commands::set_start_menu,
            commands::set_desktop_shortcut,
            commands::pin_taskbar,
            commands::app_info,
            commands::write_log,
            commands::open_log,
            commands::open_popup_preview,
            commands::close_popup_preview,
            langpack::list_language_packs,
            i18n::set_ui_language,
            langpack::add_language_pack,
            langpack::save_language_template,
            langpack::open_languages_dir,
            gitlab::cmd::gitlab_status,
            gitlab::cmd::gitlab_save_token,
            gitlab::cmd::gitlab_delete_token,
            gitlab::cmd::gitlab_login,
            gitlab::cmd::gitlab_logout,
            gitlab::cmd::gitlab_check,
            gitlab::cmd::gitlab_projects,
            gitlab::cmd::gitlab_project,
            gitlab::cmd::gitlab_branches,
            gitlab::cmd::gitlab_tree,
            gitlab::cmd::gitlab_resolve,
            gitlab::cmd::gitlab_file_commits,
            gitlab::cmd::gitlab_all_commits,
            gitlab::cmd::gitlab_range_log,
            gitlab::cmd::gitlab_blame,
            gitlab::cmd::gitlab_blame_old,
            gitlab::cmd::gitlab_prefetch_notes,
            gitlab::cmd::gitlab_folder_files,
            gitlab::cmd::gitlab_read_file,
            gitlab::cmd::gitlab_read_files,
            gitlab::cmd::gitlab_prefetch_files,
            gitlab::cmd::gitlab_merge_requests,
            gitlab::cmd::gitlab_merge_request,
            gitlab::cmd::gitlab_mr_discussions,
            gitlab::cmd::gitlab_open_mr,
            gitlab::cmd::gitlab_compare_folders,
            gitlab::cmd::gitlab_files,
            gitlab::cmd::gitlab_cancel,
            gitlab::cmd::gitlab_cache_info,
            gitlab::cmd::gitlab_cache_clear,
            gitlab::cmd::gitlab_git_status,
            gitlab::cmd::gitlab_server_data,
            gitlab::cmd::gitlab_server_data_delete,
        ])
        .run(tauri::generate_context!())
        .expect("EasyMarkdownReview の起動に失敗しました");
}
