//! GitLab 連携の Tauri コマンド。
//!
//! 接続先は設定の `gitlabUrl` だけ（画面側から任意の URL を渡せない）。
//! 承認ダイアログ・トークンの読み出しは Rust 側で行い、トークンは画面側へ返さない。

use super::api::{self, ApiError, Branch, Client, CommitPage, Commit, MergeRequest, MergeRequestDetail, MrThread, Progress, ProgressFn, Project, ProjectPage, TreeItem};
use super::{approve_with, cred, parse_base_url, Approved, Auth};
use crate::commands::AppState;
use crate::docio::TextDoc;
use crate::folder::{FolderCompareOptions, FolderCompareResult};
use serde::Serialize;
use std::sync::Mutex;
use std::time::{Duration, Instant};
use tauri::ipc::Channel;
use tauri::{AppHandle, Manager, State, Url};
use tauri_plugin_dialog::{DialogExt, MessageDialogButtons, MessageDialogKind};

/// 承認ダイアログを同時に複数出さないためのロック
static ASKING: Mutex<Option<Instant>> = Mutex::new(None);

fn base_url(state: &AppState) -> Result<Url, String> {
    let s = state.settings.lock().map_err(|e| e.to_string())?;
    parse_base_url(s.get("gitlabUrl").and_then(|v| v.as_str()).unwrap_or(""))
}

/// 承認済みの接続先を返す。まだなら Rust 側のネイティブダイアログで承認を求める。
fn ensure_approved(app: &AppHandle, base: &Url) -> Result<Approved, String> {
    let state = app.state::<AppState>();
    if let Some(a) = state.gitlab.lock().map_err(|e| e.to_string())?.approved.clone().filter(|a| a.base() == base) {
        return Ok(a);
    }
    let mut denied = ASKING.lock().map_err(|e| e.to_string())?;
    // 待っている間に別の要求で承認された場合
    if let Some(a) = state.gitlab.lock().map_err(|e| e.to_string())?.approved.clone().filter(|a| a.base() == base) {
        return Ok(a);
    }
    // 直前に拒否された場合は、同時に出た要求でダイアログを繰り返さない
    if denied.map(|t| t.elapsed() < Duration::from_secs(3)).unwrap_or(false) {
        return Err("GitLab への接続を許可しなかったため、取得しませんでした".into());
    }
    let approved = approve_with(base.as_str(), |msg| {
        app.dialog()
            .message(msg)
            .title(crate::i18n::t("GitLab への接続の承認"))
            .kind(MessageDialogKind::Warning)
            .buttons(MessageDialogButtons::OkCancelCustom(crate::i18n::t("許可して接続"), crate::i18n::t("キャンセル")))
            .blocking_show()
    })?;
    match approved {
        Some(a) => {
            *denied = None;
            state.gitlab.lock().map_err(|e| e.to_string())?.approved = Some(a.clone());
            Ok(a)
        }
        None => {
            *denied = Some(Instant::now());
            Err("GitLab への接続を許可しなかったため、取得しませんでした".into())
        }
    }
}

fn current_auth(state: &AppState, base: &Url) -> Result<Auth, String> {
    if let Some((b, auth, _)) = &state.gitlab.lock().map_err(|e| e.to_string())?.login {
        if b == base {
            return Ok(auth.clone());
        }
    }
    cred::load_token(base).map(Auth::Token).ok_or_else(|| {
        "GitLab にログインしていません（GitLab 画面の「接続設定」で、アクセストークンを保存するか ID・パスワードでログインしてください）".into()
    })
}

/// 承認・認証を済ませてから GitLab API を呼ぶ。ログインのトークンが期限切れなら 1 回だけ更新して再試行する。
fn with_client<T: Send + 'static>(app: AppHandle, progress: Option<ProgressFn>, cancel_op: Option<u64>, f: impl Fn(&Client) -> Result<T, ApiError> + Send + 'static) -> Result<T, String> {
    let state = app.state::<AppState>();
    let base = base_url(&state)?;
    let auth = current_auth(&state, &base)?;
    let approved = ensure_approved(&app, &base)?;
    // 設定「Git で受け取る」（既定はオン）と「同時に送る要求」（既定は 1 本）
    let (git, parallel) = {
        let s = state.settings.lock().map_err(|e| e.to_string())?;
        (s.get("gitCompare").and_then(|v| v.as_bool()).unwrap_or(true), s.get("gitlabParallel").and_then(|v| v.as_u64()).unwrap_or(api::DEFAULT_PARALLEL))
    };
    let client = Client::new(approved.clone(), auth.clone()).with_progress(progress.clone()).with_op(cancel_op).with_git(git).with_parallel(parallel);
    match f(&client) {
        Err(e) if e.status == Some(401) => {
            if let Auth::Bearer { refresh: Some(rt), .. } = &auth {
                let fresh = api::refresh(&approved, rt).map_err(|_| "ログインの有効期限が切れました。もう一度ログインしてください".to_string())?;
                if let Ok(mut s) = state.gitlab.lock() {
                    if let Some(l) = s.login.as_mut() {
                        l.1 = fresh.clone();
                    }
                }
                return f(&Client::new(approved, fresh).with_progress(progress).with_op(cancel_op).with_git(git).with_parallel(parallel)).map_err(|e| e.message);
            }
            Err(e.message)
        }
        r => r.map_err(|e| e.message),
    }
}

async fn run<T: Send + 'static>(app: AppHandle, op: &'static str, f: impl Fn(&Client) -> Result<T, ApiError> + Send + 'static) -> Result<T, String> {
    run_with(app, op, None, None, f).await
}

/// 進み具合を画面へ知らせながら取得する（大きな一覧用。画面の［中止］で番号 cancel_op を指定して止める）
async fn run_progress<T: Send + 'static>(app: AppHandle, op: &'static str, cancel_op: u64, ch: Channel<Progress>, f: impl Fn(&Client) -> Result<T, ApiError> + Send + 'static) -> Result<T, String> {
    let progress: ProgressFn = std::sync::Arc::new(move |p: Progress| {
        let _ = ch.send(p);
    });
    let r = run_with(app, op, Some(progress), Some(cancel_op), f).await;
    api::finish_op(cancel_op);
    r
}

async fn run_with<T: Send + 'static>(app: AppHandle, op: &'static str, progress: Option<ProgressFn>, cancel_op: Option<u64>, f: impl Fn(&Client) -> Result<T, ApiError> + Send + 'static) -> Result<T, String> {
    let r = tauri::async_runtime::spawn_blocking(move || with_client(app, progress, cancel_op, f)).await.map_err(|e| e.to_string())?;
    // 中止はエラーではないので記録しない
    // 手元だけを読むときの「まだ手元にありません」も記録しない
    if let Some(e) = r.as_ref().err().filter(|e| e.as_str() != api::CANCELLED && e.as_str() != super::git::NOT_HERE) {
        crate::applog::error(op, e);
    }
    r
}

/// 番号 op の進み具合つきの取得を中止する（通信中の 1 回分が返ったあと、次のページを取りに行く前に止まる）。
/// ほかの取得には影響しない
#[tauri::command]
pub fn gitlab_cancel(op: u64) {
    api::request_cancel(op);
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct GitLabStatus {
    pub url: String,
    pub configured: bool,
    pub approved: bool,
    pub token_saved: bool,
    pub logged_in: bool,
    pub login_user: String,
    pub error: String,
}

fn status_of(state: &AppState) -> GitLabStatus {
    let mut st = GitLabStatus { url: String::new(), configured: false, approved: false, token_saved: false, logged_in: false, login_user: String::new(), error: String::new() };
    match base_url(state) {
        Ok(base) => {
            st.url = base.as_str().trim_end_matches('/').to_string();
            st.configured = true;
            st.token_saved = cred::load_token(&base).is_some();
            if let Ok(s) = state.gitlab.lock() {
                st.approved = s.approved.as_ref().map(|a| a.base() == &base).unwrap_or(false);
                if let Some((b, _, user)) = &s.login {
                    if b == &base {
                        st.logged_in = true;
                        st.login_user = user.clone();
                    }
                }
            }
        }
        Err(e) => st.error = e,
    }
    st
}

#[tauri::command]
pub fn gitlab_status(state: State<'_, AppState>) -> GitLabStatus {
    status_of(&state)
}

/// アクセストークンを資格情報マネージャーに保存する（通信しない）
#[tauri::command]
pub fn gitlab_save_token(state: State<'_, AppState>, token: String) -> Result<GitLabStatus, String> {
    let base = base_url(&state)?;
    super::git::forget_failures();
    cred::save_token(&base, &token)?;
    Ok(status_of(&state))
}

#[tauri::command]
pub fn gitlab_delete_token(state: State<'_, AppState>) -> Result<GitLabStatus, String> {
    let base = base_url(&state)?;
    cred::delete_token(&base);
    Ok(status_of(&state))
}

/// ID・パスワードでログインする（ID・パスワード・得たトークンは保存しない。アプリを閉じると無効）
#[tauri::command]
pub async fn gitlab_login(app: AppHandle, username: String, password: String, client_id: String, client_secret: String) -> Result<GitLabStatus, String> {
    tauri::async_runtime::spawn_blocking(move || {
        let state = app.state::<AppState>();
        let base = base_url(&state)?;
        let approved = ensure_approved(&app, &base)?;
        let auth = api::login_password(&approved, &username, &password, &client_id, &client_secret).map_err(|e| e.message)?;
        let user = Client::new(approved, auth.clone()).user().map(|u| u.username).unwrap_or_else(|_| username.trim().to_string());
        state.gitlab.lock().map_err(|e| e.to_string())?.login = Some((base, auth, user));
        super::git::forget_failures();
        Ok(status_of(&state))
    })
    .await
    .map_err(|e| e.to_string())?
}

#[tauri::command]
pub fn gitlab_logout(state: State<'_, AppState>) -> GitLabStatus {
    if let Ok(mut s) = state.gitlab.lock() {
        s.login = None;
    }
    status_of(&state)
}

#[derive(Serialize)]
#[serde(rename_all = "camelCase")]
pub struct CheckResult {
    pub version: String,
    pub username: String,
    pub name: String,
}

/// 接続の確認（GitLab のバージョンとログイン中のユーザー）
#[tauri::command]
pub async fn gitlab_check(app: AppHandle) -> Result<CheckResult, String> {
    run(app, "gitlab_check", |c| {
        let u = c.user()?;
        let v = c.version().map(|v| v.version).unwrap_or_default();
        Ok(CheckResult { version: v, username: u.username, name: u.name })
    })
    .await
}

/// 参加しているプロジェクトの一覧（［一覧］を押したときだけ）
#[tauri::command]
pub async fn gitlab_projects(app: AppHandle, search: String) -> Result<ProjectPage, String> {
    run(app, "gitlab_projects", move |c| c.projects(&search)).await
}

#[tauri::command]
pub async fn gitlab_project(app: AppHandle, project: String) -> Result<Project, String> {
    run(app, "gitlab_project", move |c| c.project(&project)).await
}

#[tauri::command]
pub async fn gitlab_branches(app: AppHandle, project: String, search: String) -> Result<Vec<Branch>, String> {
    run(app, "gitlab_branches", move |c| c.branches(&project, &search)).await
}

#[tauri::command]
pub async fn gitlab_tree(app: AppHandle, project: String, git_ref: String, path: String) -> Result<Vec<TreeItem>, String> {
    run(app, "gitlab_tree", move |c| c.tree(&project, &git_ref, &path)).await
}

#[tauri::command]
pub async fn gitlab_resolve(app: AppHandle, project: String, git_ref: String) -> Result<Commit, String> {
    run(app, "gitlab_resolve", move |c| c.resolve(&project, &git_ref)).await
}

#[tauri::command]
pub async fn gitlab_file_commits(app: AppHandle, project: String, git_ref: String, path: String, page: u32, base: Option<String>) -> Result<CommitPage, String> {
    run(app, "gitlab_file_commits", move |c| c.file_commits(&project, &git_ref, &path, page, base.as_deref())).await
}

#[tauri::command]
pub async fn gitlab_all_commits(app: AppHandle, project: String, page: u32) -> Result<CommitPage, String> {
    run(app, "gitlab_all_commits", move |c| c.all_commits(&project, page)).await
}

/// 範囲（from..to）のコミットと、ファイルごとの最後のコミット。Git が使えなければ null
#[tauri::command]
pub async fn gitlab_range_log(app: AppHandle, project: String, from: String, to: String) -> Result<Option<super::git::RangeLog>, String> {
    run(app, "gitlab_range_log", move |c| c.range_log(&project, &from, &to)).await
}

/// to の版のファイルの、行ごとの「範囲の中で最後に変えたコミット」。Git が使えなければ null
#[tauri::command]
pub async fn gitlab_blame(app: AppHandle, project: String, from: String, to: String, path: String, old_path: Option<String>) -> Result<Option<super::git::Blame>, String> {
    run(app, "gitlab_blame", move |c| c.blame(&project, &from, &to, &path, old_path.as_deref())).await
}

/// from の版のファイルの、行ごとの「from から過去 depth コミットの中で最後に変えたコミット」。Git が使えなければ null
#[tauri::command]
pub async fn gitlab_blame_old(app: AppHandle, project: String, from: String, path: String, depth: usize) -> Result<Option<super::git::Blame>, String> {
    run(app, "gitlab_blame_old", move |c| c.blame_old(&project, &from, &path, depth)).await
}

#[tauri::command]
pub async fn gitlab_read_file(app: AppHandle, project: String, sha: String, path: String) -> Result<TextDoc, String> {
    run(app, "gitlab_read_file", move |c| c.read_file(&project, &sha, &path)).await
}

/// 複数のファイル（比較の左右など）をまとめて取得する。items：[コミット, パス] の並び
#[tauri::command]
pub async fn gitlab_read_files(app: AppHandle, project: String, items: Vec<(String, String)>, local_only: Option<bool>) -> Result<Vec<TextDoc>, String> {
    if items.is_empty() || items.len() > 8 {
        return Err("一度に取得できるファイルは 8 個までです".into());
    }
    let fetch = !local_only.unwrap_or(false);
    run(app, "gitlab_read_files", move |c| c.read_files_as(&project, &items, fetch)).await
}

/// ファイルの中身を、手元に無いものだけ並びの順に先に受け取っておく（MR を選んだときの先読み）。
/// items：[コミット, パス] の並び。画面の［中止］・別の MR を選んだときは番号 op で止める
#[tauri::command]
pub async fn gitlab_prefetch_files(app: AppHandle, project: String, items: Vec<(String, String)>, op: u64, on_progress: Channel<Progress>) -> Result<api::PrefetchResult, String> {
    if items.len() > crate::limits::max_list_items() * 2 {
        return Err("先読みするファイルが多すぎます".into());
    }
    run_progress(app, "gitlab_prefetch_files", op, on_progress, move |c| c.prefetch_files(&project, &items)).await
}

/// MR の変更ファイルの行ごとのコミットに要る中身を、まとめて先に受け取る（コミットメッセージの先読み。op で中止できる）
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn gitlab_prefetch_notes(app: AppHandle, project: String, from: String, to: String, files: Vec<(Option<String>, Option<String>)>, depth: usize, op: u64, on_progress: Channel<Progress>) -> Result<api::PrefetchResult, String> {
    if files.len() > crate::limits::max_list_items() {
        return Err("先読みするファイルが多すぎます".into());
    }
    run_progress(app, "gitlab_prefetch_notes", op, on_progress, move |c| c.prefetch_notes(&project, &from, &to, &files, depth)).await
}

#[tauri::command]
pub async fn gitlab_merge_requests(app: AppHandle, project: String, state: String, search: String) -> Result<Vec<MergeRequest>, String> {
    run(app, "gitlab_merge_requests", move |c| c.merge_requests(&project, &state, &search)).await
}

#[tauri::command]
pub async fn gitlab_merge_request(app: AppHandle, project: String, iid: u64, op: u64, on_progress: Channel<Progress>) -> Result<MergeRequestDetail, String> {
    run_progress(app, "gitlab_merge_request", op, on_progress, move |c| c.merge_request(&project, iid)).await
}

/// マージリクエストのコメント。［コメント取得］を押したときだけ取る
#[tauri::command]
pub async fn gitlab_mr_discussions(app: AppHandle, project: String, iid: u64) -> Result<Vec<MrThread>, String> {
    run(app, "gitlab_mr_discussions", move |c| c.merge_request_discussions(&project, iid)).await
}

/// マージリクエストの GitLab の画面を既定のブラウザーで開く。
/// 開くのは承認済みの GitLab だけ（URL は接続先・プロジェクト・番号から組み立てる）。このアプリ自身は通信しない
#[tauri::command]
pub async fn gitlab_open_mr(app: AppHandle, project: String, iid: u64) -> Result<(), String> {
    tauri::async_runtime::spawn_blocking(move || {
        let base = base_url(&app.state::<AppState>())?;
        let approved = ensure_approved(&app, &base)?;
        let url = api::mr_web_url(approved.base(), &project, iid)?;
        crate::shell::shell_open(url.as_str())
    })
    .await
    .map_err(|e| e.to_string())?
}

/// ある版のファイルの一覧（サブフォルダまで。パスだけ）。左右別々のファイルを選ぶ比較で使う
#[tauri::command]
pub async fn gitlab_files(app: AppHandle, project: String, git_ref: String, op: u64, on_progress: Channel<Progress>) -> Result<Vec<String>, String> {
    run_progress(app, "gitlab_files", op, on_progress, move |c| c.files(&project, &git_ref)).await
}

/// フォルダ比較で片側にしか無いフォルダの中のファイル（押したときだけ取る）
#[tauri::command]
#[allow(clippy::too_many_arguments)]
pub async fn gitlab_folder_files(
    app: AppHandle,
    project: String,
    sha: String,
    base: String,
    rel: String,
    left: bool,
    options: FolderCompareOptions,
    op: u64,
    on_progress: Channel<Progress>,
) -> Result<Vec<crate::folder::FolderEntry>, String> {
    run_progress(app, "gitlab_folder_files", op, on_progress, move |c| c.folder_files(&project, &sha, &base, &rel, left, &options)).await
}

/// 2 つの版の同じフォルダを比べる（消えたフォルダ・増えたフォルダも 1 行で分かる）
#[tauri::command]
pub async fn gitlab_compare_folders(
    app: AppHandle,
    project: String,
    left_ref: String,
    right_ref: String,
    path: String,
    right_path: Option<String>,
    options: FolderCompareOptions,
    op: u64,
    on_progress: Channel<Progress>,
) -> Result<FolderCompareResult, String> {
    run_progress(app, "gitlab_compare_folders", op, on_progress, move |c| c.compare_folders(&project, &left_ref, &right_ref, &path, right_path.as_deref(), &options)).await
}

/// Git が入っているか（入っていれば版も）。retry：使えなかった記録を消して、次の比較でもう一度試す
#[tauri::command]
pub async fn gitlab_git_status(retry: bool) -> super::git::GitStatus {
    tauri::async_runtime::spawn_blocking(move || {
        if retry {
            super::git::forget_failures();
        }
        super::git::status()
    })
    .await
    .unwrap_or_default()
}

/// Git で受け取って PC に残しているデータの一覧（設定の「サーバーデータ」）
#[tauri::command]
pub async fn gitlab_server_data() -> Vec<super::git::Stored> {
    tauri::async_runtime::spawn_blocking(super::git::stored).await.unwrap_or_default()
}

/// Git で受け取ったデータを消す（id を指定しなければすべて）。戻り値は消した大きさ（バイト）
#[tauri::command]
pub async fn gitlab_server_data_delete(id: Option<String>) -> Result<u64, String> {
    tauri::async_runtime::spawn_blocking(move || super::git::delete(id.as_deref())).await.map_err(|e| e.to_string())?
}

/// PC に保存した GitLab の一覧（キャッシュ）の大きさ・件数
#[tauri::command]
pub async fn gitlab_cache_info() -> Result<super::diskcache::CacheInfo, String> {
    // 数万ファイルあると時間がかかるので、画面のスレッドでは数えない
    tauri::async_runtime::spawn_blocking(super::diskcache::info).await.map_err(|e| e.to_string())
}

/// PC に保存した GitLab の一覧（キャッシュ）をすべて消す。戻り値は消した大きさ（バイト）
#[tauri::command]
pub async fn gitlab_cache_clear() -> Result<u64, String> {
    api::clear_memory_cache();
    tauri::async_runtime::spawn_blocking(super::diskcache::clear).await.map_err(|e| e.to_string())
}
