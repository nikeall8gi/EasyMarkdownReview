//! GitLab REST API v4 の呼び出し（読み取りのみ）。
//!
//! 使う API:
//! - プロジェクトの一覧: `GET /projects?membership=true`（参加しているものだけ。［一覧］を押したときに 1 回）
//! - ファイル（特定コミット）: `GET /projects/:id/repository/files/:path/raw?ref=:sha`
//! - ファイルの履歴: `GET /projects/:id/repository/commits?ref_name=&path=`（［このブランチのみ］は `ref_name=基準..ブランチ&first_parent=true`）
//! - フォルダの中身: `GET /projects/:id/repository/tree?ref=&path=`（開いたフォルダの 1 階層だけ。フォルダ比較のときだけ `recursive=true` でサブフォルダまで）
//! - マージリクエスト: `GET /projects/:id/merge_requests`・`/merge_requests/:iid`・`/merge_requests/:iid/diffs`（失敗時は `/changes`・`/repository/compare`）
//! - ログイン（ID・パスワード）: `POST /oauth/token`（grant_type=password）
//!
//! 設定「Git で比較」がオンなら、ブランチ・ブランチ名からコミット・フォルダ・ファイルの中身・ブランチの流れは
//! Git で受け取る（`git.rs`）。API を使うのは、Git を使えないときと、Git では取れないもの
//! （プロジェクト・ファイルの履歴・マージリクエスト）だけ

use super::http::{self, Response};
use super::{Approved, Auth};
use crate::docio::{decode, detect_eol, looks_binary, TextDoc};
use crate::folder::{FolderCompareOptions, FolderCompareResult};
use crate::sources::{encode_component, gitlab_raw_file_api_path};
use serde::de::DeserializeOwned;
use serde::{Deserialize, Serialize};
use tauri::Url;

/// フォルダ比較で、左右で中身が同じフォルダの中まで出すのは、全体でこの件数まで（超えたら 1 行のまま）
const SAME_INSIDE_MAX: usize = 100_000;

/// 1 回の一覧取得でたどるページ数の上限（巨大なフォルダでも際限なく取得しない）
pub const MAX_PAGES: u32 = 50;
/// 「なし」を表すハッシュ（追加・削除されたファイルの反対側）
pub const NULL_SHA: &str = "0000000000000000000000000000000000000000";

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct ApiError {
    pub status: Option<u16>,
    pub message: String,
}

impl std::fmt::Display for ApiError {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(&self.message)
    }
}

impl From<String> for ApiError {
    fn from(message: String) -> Self {
        ApiError { status: None, message }
    }
}

/// GitLab がエラー本文で返す説明（{"message": …} / {"error": …}）。長すぎる本文は切る
pub fn body_detail(body: &[u8]) -> String {
    let text = String::from_utf8_lossy(body);
    let v: Option<serde_json::Value> = serde_json::from_str(&text).ok();
    let d = match v {
        Some(v) => {
            let pick = |k: &str| v.get(k).map(|m| if let Some(s) = m.as_str() { s.to_string() } else { m.to_string() });
            pick("message").or_else(|| pick("error_description")).or_else(|| pick("error")).unwrap_or_default()
        }
        // HTML のエラーページなどは中身を出さない（ログには残す）
        None => String::new(),
    };
    let d = d.trim().replace(['\r', '\n'], " ");
    if d.chars().count() > 200 {
        format!("{}…", d.chars().take(200).collect::<String>())
    } else {
        d
    }
}

/// 失敗した応答の画面向けメッセージ（GitLab の説明があれば添える）
pub fn error_message(r: &Response) -> String {
    let d = body_detail(&r.body);
    if d.is_empty() {
        status_message(r)
    } else {
        format!("{}［GitLab: {}］", status_message(r), d)
    }
}

const NOT_FOUND: &str = "見つかりません（プロジェクト名・パス・ハッシュ・番号を確認してください）";

pub fn status_message(r: &Response) -> String {
    match r.status {
        300..=399 => format!(
            "GitLab から別の場所へ転送されましたが、承認していない接続先には接続しません。URL を確認してください。転送先: {}",
            r.header("location").unwrap_or("不明")
        ),
        400 => "要求が正しくありません（入力内容を確認してください）".into(),
        401 => "認証に失敗しました（アクセストークンの有効期限・権限、またはログインを確認してください）".into(),
        403 => "権限がありません（プロジェクトへのアクセス権、トークンの権限 read_api を確認してください）".into(),
        404 => NOT_FOUND.into(),
        429 => "GitLab への要求が多すぎます。しばらく待ってからやり直してください".into(),
        500..=599 => format!("GitLab サーバーでエラーが発生しました（HTTP {}）", r.status),
        s => format!("GitLab から予期しない応答がありました（HTTP {}）", s),
    }
}

// ------------------------------------------------------------------ 型（画面へは camelCase で返す）

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct Version {
    pub version: String,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct User {
    pub username: String,
    pub name: String,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct Project {
    pub id: u64,
    pub name: String,
    pub path_with_namespace: String,
    pub default_branch: Option<String>,
    pub web_url: String,
}

/// 参加しているプロジェクトの一覧（1 ページ分）
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct ProjectPage {
    pub projects: Vec<Project>,
    pub has_more: bool,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct Branch {
    pub name: String,
    pub default: bool,
    /// ブランチの先頭のコミット（ブランチの流れの図でラベルを付ける位置）
    pub commit: Option<BranchHead>,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(default)]
pub struct BranchHead {
    pub id: String,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct TreeItem {
    pub name: String,
    pub path: String,
    #[serde(rename(deserialize = "type"))]
    pub kind: String,
    /// blob（ファイル）の ID。パスを URL に入れずにファイルを取得するときに使う
    pub id: String,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct Commit {
    pub id: String,
    pub short_id: String,
    pub title: String,
    pub author_name: String,
    pub committed_date: String,
    /// 親コミット（ブランチの流れの図の線を引くのに使う）
    pub parent_ids: Vec<String>,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct CommitPage {
    pub commits: Vec<Commit>,
    pub has_more: bool,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct Person {
    pub name: String,
    pub username: String,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct DiffRefs {
    pub base_sha: Option<String>,
    pub head_sha: Option<String>,
    pub start_sha: Option<String>,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct MergeRequest {
    pub iid: u64,
    pub title: String,
    pub state: String,
    pub source_branch: String,
    pub target_branch: String,
    pub author: Person,
    /// 作成日時（一覧に「作成」として出す）
    pub created_at: String,
    pub updated_at: String,
    /// マージした日時（マージ済みのときだけ）
    pub merged_at: Option<String>,
    pub web_url: String,
    pub diff_refs: Option<DiffRefs>,
    /// 変更ファイルの数（GitLab の差分の上限を超えると "1000+" のように + が付く）
    #[serde(default)]
    pub changes_count: Option<String>,
    /// コメントの数（一覧の応答に入っている。追加の要求なしで一覧に出せる）
    #[serde(default)]
    pub user_notes_count: Option<u64>,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct MrChange {
    pub old_path: String,
    pub new_path: String,
    pub new_file: bool,
    pub renamed_file: bool,
    pub deleted_file: bool,
}

#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct MergeRequestDetail {
    pub mr: MergeRequest,
    /// 比較の左側（マージ先との分岐点）
    pub base_sha: String,
    /// 比較の右側（マージリクエストの最新）
    pub head_sha: String,
    pub changes: Vec<MrChange>,
}

/// 差分の行に付いたコメントの位置（変更前・変更後のどちらの何行目か）
#[derive(Deserialize, Serialize, Clone, Debug, Default, PartialEq, Eq)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct NotePosition {
    pub old_path: Option<String>,
    pub new_path: Option<String>,
    pub old_line: Option<u64>,
    pub new_line: Option<u64>,
    /// コメントを付けたときの MR の最新のコミット（今の最新と違えば、古い版へのコメント）
    pub head_sha: Option<String>,
}

#[derive(Deserialize, Serialize, Clone, Debug, Default)]
#[serde(default, rename_all(serialize = "camelCase"))]
pub struct MrNote {
    pub id: u64,
    pub body: String,
    pub author: Person,
    pub created_at: String,
    pub updated_at: String,
    /// GitLab が自動で付けるメモ（「コミットを追加しました」など）。画面には返さない
    #[serde(skip_serializing)]
    pub system: bool,
    pub resolvable: bool,
    pub resolved: bool,
    pub position: Option<NotePosition>,
}

#[derive(Deserialize, Default)]
#[serde(default)]
struct Discussion {
    id: String,
    notes: Vec<MrNote>,
}

/// MR のスレッド（最初のコメントと返信）
#[derive(Serialize, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct MrThread {
    pub id: String,
    pub notes: Vec<MrNote>,
}

/// GitLab の自動のメモを除き、コメントの無くなったスレッドを捨てる
fn threads_of(list: Vec<Discussion>) -> Vec<MrThread> {
    list.into_iter()
        .map(|d| MrThread { id: d.id, notes: d.notes.into_iter().filter(|n| !n.system).collect() })
        .filter(|t| !t.notes.is_empty())
        .collect()
}

#[derive(Deserialize)]
struct Changes {
    #[serde(default)]
    changes: Vec<MrChange>,
}

#[derive(Deserialize)]
struct TokenResponse {
    access_token: String,
    #[serde(default)]
    refresh_token: Option<String>,
}

// ------------------------------------------------------------------ 入力の検査

pub fn check_project(p: &str) -> Result<&str, String> {
    let p = p.trim().trim_matches('/');
    if p.is_empty() || p.len() > 255 || p.contains("..") || p.chars().any(|c| c.is_control() || c == '?' || c == '#') {
        return Err("プロジェクトの指定が正しくありません（例: group/subgroup/repo）".into());
    }
    Ok(p)
}

/// マージリクエストの GitLab の画面の URL。承認した接続先から組み立てる（GitLab が返す web_url は使わない：別の場所を指していても開かない）
pub fn mr_web_url(base: &Url, project: &str, iid: u64) -> Result<Url, String> {
    let path = check_project(project)?.split('/').map(encode_component).collect::<Vec<_>>().join("/");
    let base = base.as_str().trim_end_matches('/');
    Url::parse(&format!("{}/{}/-/merge_requests/{}", base, path, iid)).map_err(|e| e.to_string())
}

pub fn check_ref(r: &str) -> Result<&str, String> {
    let r = r.trim();
    if r.is_empty() || r.len() > 255 || r.contains("..") || r.chars().any(|c| c.is_control() || c == ' ' || c == '~' || c == '^' || c == ':' || c == '\\') {
        return Err("ブランチ名・ハッシュの指定が正しくありません".into());
    }
    Ok(r)
}

pub fn check_path(p: &str) -> Result<String, String> {
    let p = p.trim().replace('\\', "/");
    let p = p.trim_matches('/').to_string();
    if p.len() > 1024 || p.split('/').any(|s| s == ".." || s == ".") || p.chars().any(|c| c.is_control()) {
        return Err("パスの指定が正しくありません".into());
    }
    Ok(p)
}

pub fn is_full_sha(s: &str) -> bool {
    (s.len() == 40 || s.len() == 64) && s.chars().all(|c| c.is_ascii_hexdigit())
}

/// GitLab 上のファイルを表す画面用のパス（コメントの保存キーにも使う）: `gitlab:{sha}:{project}:{path}`
pub fn doc_path(project: &str, sha: &str, file_path: &str) -> String {
    format!("gitlab:{}:{}:{}", sha, project, file_path)
}

/// ハッシュの先頭 8 文字（文字の境界で切る）
fn short_sha(sha: &str) -> String {
    sha.chars().take(8).collect()
}

/// 画面用の表示名: `ファイル名@短いハッシュ`
pub fn doc_name(sha: &str, file_path: &str) -> String {
    let name = file_path.rsplit('/').next().unwrap_or(file_path);
    if sha == NULL_SHA {
        return format!("{}（なし）", name);
    }
    format!("{}@{}", name, short_sha(sha))
}

/// その版にファイルが無いときの説明
pub fn not_in_version(sha: &str, file_path: &str) -> String {
    format!(
        "このコミット（{}）に「{}」はありません。このコミットで削除・名前変更されたか、このファイルを含まないブランチのコミットです",
        short_sha(sha),
        file_path
    )
}

fn form(pairs: &[(&str, &str)]) -> String {
    pairs.iter().map(|(k, v)| format!("{}={}", k, encode_component(v))).collect::<Vec<_>>().join("&")
}

// ------------------------------------------------------------------ クライアント

/// 進み具合（画面のプログレスバー用。件数は取得済みの数と、分かれば全体の数）
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct Progress {
    pub stage: String,
    pub done: u64,
    pub total: Option<u64>,
    /// 新しくそろった項目の番号（MR の先読み：手元に中身がそろったファイル。ほかは空）
    #[serde(skip_serializing_if = "Vec::is_empty")]
    pub items: Vec<u32>,
}

pub type ProgressFn = std::sync::Arc<dyn Fn(Progress) + Send + Sync>;

/// 中止された取得の番号（画面の［中止］。次のページを取りに行く前に確かめる）。
/// 取得ごとに番号を分けるので、あとから別の取得を始めても、中止した取得が動き出すことはない
static CANCELLED_OPS: std::sync::Mutex<Vec<u64>> = std::sync::Mutex::new(Vec::new());
/// 覚えておく中止の数の上限（終わった取得への中止が溜まり続けないように）
const CANCELLED_MAX: usize = 1000;

/// 番号 op の取得を中止する
pub fn request_cancel(op: u64) {
    let mut v = CANCELLED_OPS.lock().unwrap_or_else(|e| e.into_inner());
    if v.len() >= CANCELLED_MAX {
        v.clear();
    }
    if !v.contains(&op) {
        v.push(op);
    }
}

/// 番号 op の取得が終わった（中止の記録を消す）
pub fn finish_op(op: u64) {
    CANCELLED_OPS.lock().unwrap_or_else(|e| e.into_inner()).retain(|&o| o != op);
}

pub fn is_cancelled(op: u64) -> bool {
    CANCELLED_OPS.lock().unwrap_or_else(|e| e.into_inner()).contains(&op)
}

pub const CANCELLED: &str = "取得を中止しました";

/// 先読みの結果
#[derive(serde::Serialize, Debug, Default, Clone)]
#[serde(rename_all = "camelCase")]
pub struct PrefetchResult {
    /// 中身のあるファイルの数
    pub total: usize,
    /// 前から手元にあった数
    pub had: usize,
    /// 今回受け取った数
    pub fetched: usize,
    /// 途中で止まったときの理由
    pub error: Option<String>,
    /// Git を使えず、先読みしなかった
    pub unused: bool,
}

/// 同じ GitLab へ同時に送る API の要求の数の上限（サーバーに優しく、応答も待たせない）。設定で 1〜3 本から選ぶ
pub const MAX_PARALLEL: u64 = 3;
/// 同時に送る数の既定（いちばんサーバーに軽い 1 本ずつ）
pub const DEFAULT_PARALLEL: u64 = 1;

/// 順番待ち：同じ GitLab への API の要求は、アプリのどこから呼んでも同時に設定の本数まで、頼んだ順に送る。
/// 長い取得の途中でも、次の要求の前に、ほかの画面の要求が割り込める
#[derive(Default)]
struct Line {
    /// （次に配る番号、終わった要求の数）。番号が「終わった数 + 上限」より小さければ送ってよい
    n: std::sync::Mutex<(u64, u64)>,
    moved: std::sync::Condvar,
}

/// 自分の番。捨てると次の人が送れる（途中で失敗しても必ず進む）
struct Turn(std::sync::Arc<Line>);

impl Turn {
    /// limit：同時に送ってよい数（1〜MAX_PARALLEL）
    fn wait(base: &str, limit: u64) -> Turn {
        let limit = limit.clamp(1, MAX_PARALLEL);
        static LINES: std::sync::Mutex<Vec<(String, std::sync::Arc<Line>)>> = std::sync::Mutex::new(Vec::new());
        let line = {
            let mut v = LINES.lock().unwrap_or_else(|e| e.into_inner());
            match v.iter().find(|(b, _)| b == base) {
                Some((_, l)) => l.clone(),
                None => {
                    let l = std::sync::Arc::new(Line::default());
                    v.push((base.to_string(), l.clone()));
                    l
                }
            }
        };
        {
            let mut n = line.n.lock().unwrap_or_else(|e| e.into_inner());
            let mine = n.0;
            n.0 += 1;
            while mine >= n.1 + limit {
                n = line.moved.wait(n).unwrap_or_else(|e| e.into_inner());
            }
        }
        Turn(line)
    }
}

impl Drop for Turn {
    fn drop(&mut self) {
        self.0.n.lock().unwrap_or_else(|e| e.into_inner()).1 += 1;
        self.0.moved.notify_all();
    }
}

/// ページ分割された一覧の取り方
struct Pages<'a> {
    per_page: u32,
    /// たどるページ数の上限（None なら件数の上限まで）
    max_pages: Option<u32>,
    /// 件数の上限（メモリ保護）
    max_items: usize,
    /// 進み具合を知らせるときの表示（None なら知らせない）
    stage: Option<&'a str>,
    /// 全体の数の目安。GitLab が件数を返さないとき（1 万件を超える一覧など）に使う
    hint: Option<u64>,
    /// 位置で次のページを指す方式（keyset）で取る。サーバーが毎回先頭から数え直さないので軽い。
    /// 対応していない古い GitLab では、ふつうのページ番号の方式に切り替える
    keyset: bool,
}

/// 応答の Link ヘッダーから、次のページの page_token を取り出す
fn next_page_token(r: &Response) -> Option<String> {
    let link = r.header("link")?;
    for part in link.split(',') {
        let (target, rest) = part.split_once(';')?;
        if !rest.contains("rel=\"next\"") {
            continue;
        }
        let target = target.trim().trim_start_matches('<').trim_end_matches('>');
        let url = Url::parse(target).ok()?;
        return url.query_pairs().find(|(k, _)| k == "page_token").map(|(_, v)| v.to_string()).filter(|v| !v.is_empty());
    }
    None
}

/// コミットのハッシュで指定したフォルダの一覧は変わらないので覚えておき、同じ要求を GitLab に二度送らない
/// （キー：接続先・プロジェクト・ハッシュ・フォルダ・サブフォルダまでか）
static TREE_CACHE: std::sync::Mutex<Option<std::collections::HashMap<String, std::sync::Arc<Vec<TreeItem>>>>> = std::sync::Mutex::new(None);
/// 起動中に覚えたフォルダの一覧を忘れる（キャッシュの消去）
pub fn clear_memory_cache() {
    *TREE_CACHE.lock().unwrap_or_else(|e| e.into_inner()) = None;
    HEADS.lock().unwrap_or_else(|e| e.into_inner()).clear();
}

/// プロジェクトの既定のブランチ（「接続先|プロジェクト」と名前）。プロジェクトを開いたときに覚える
static DEFAULT_BRANCH: std::sync::Mutex<Vec<(String, String)>> = std::sync::Mutex::new(Vec::new());
/// Git で確かめたブランチの先頭（「接続先|プロジェクト」・確かめた時刻・名前とコミット）
type Heads = std::sync::Arc<Vec<(String, String)>>;
static HEADS: std::sync::Mutex<Vec<(String, std::time::Instant, Heads)>> = std::sync::Mutex::new(Vec::new());
/// ブランチ名からコミットを求めるとき、確かめ直さずに使う時間（フォルダを開くたびに聞かない）。［更新］では確かめ直す
const HEADS_FRESH: std::time::Duration = std::time::Duration::from_secs(60);

/// GitLab のブランチの検索と同じ決まりで、名前が search に合うか（大文字小文字を区別しない。^ は先頭、$ は末尾）
pub fn branch_matches(name: &str, search: &str) -> bool {
    let (n, s) = (name.to_lowercase(), search.trim().to_lowercase());
    let (head, s) = s.strip_prefix('^').map_or((false, s.as_str()), |x| (true, x));
    let (tail, s) = s.strip_suffix('$').map_or((false, s), |x| (true, x));
    match (head, tail) {
        (true, true) => n == s,
        (true, false) => n.starts_with(s),
        (false, true) => n.ends_with(s),
        (false, false) => n.contains(s),
    }
}

fn too_big(max: u64) -> String {
    format!("ファイルが大きすぎます（{}MB 超）", max / 1024 / 1024)
}

/// 中身を入れる前の文書（追加・削除されたファイルの反対側は、このまま空として使う）
fn empty_doc(project: &str, sha: &str, file_path: &str) -> TextDoc {
    TextDoc {
        path: doc_path(project, sha, file_path),
        name: doc_name(sha, file_path),
        text: String::new(),
        encoding: "UTF-8".into(),
        bom: false,
        eol: "None".into(),
        size: 0,
        modified: 0,
        readonly: true,
        binary: false,
    }
}

/// 受け取ったファイルの中身を、文字コードを判定して文書にする
fn text_doc(base: TextDoc, body: &[u8]) -> TextDoc {
    if looks_binary(body) {
        return TextDoc { binary: true, size: body.len() as u64, ..base };
    }
    let d = decode(body);
    let eol = detect_eol(&d.text).to_string();
    TextDoc { size: body.len() as u64, text: d.text, encoding: d.encoding.into(), bom: d.bom, eol, ..base }
}

/// 覚えておく項目数の上限（超えたら忘れる）
const TREE_CACHE_MAX: usize = 400_000;
/// keyset のページ分けが正しく動かない接続先（次のページに同じ項目が返ってくる GitLab の不具合）。
/// ここに入った接続先では、アプリを閉じるまでページ番号の方式で取る
static KEYSET_BROKEN: std::sync::Mutex<Vec<String>> = std::sync::Mutex::new(Vec::new());
/// マージリクエストの変更ファイルがこれより多ければ、/diffs を何ページも読まずに Git で求める
const GIT_CHANGES_MIN: usize = 500;
/// これより時間のかかった要求はログに残す（秒）
const SLOW_SECS: f64 = 3.0;

/// フォルダ比較で読んだもの：直下の項目（左・右）と、中身が同じフォルダ
type Compared = (Vec<TreeItem>, Vec<TreeItem>, Vec<String>);

pub struct Client {
    approved: Approved,
    auth: Auth,
    progress: Option<ProgressFn>,
    /// 中止できる取得の番号（None なら中止しない小さな取得）
    op: Option<u64>,
    /// Git で一覧を受け取ってよいか（設定）
    git: bool,
    /// Git を使えなかった理由（進み具合に出す）
    git_note: std::sync::Mutex<String>,
    /// API の要求を同時に送る数（設定。1〜3）
    parallel: u64,
}

impl Client {
    pub fn new(approved: Approved, auth: Auth) -> Self {
        Self { approved, auth, progress: None, op: None, git: false, git_note: Default::default(), parallel: DEFAULT_PARALLEL }
    }

    /// API の要求を同時に送る数（1〜3）
    pub fn with_parallel(mut self, n: u64) -> Self {
        self.parallel = n.clamp(1, MAX_PARALLEL);
        self
    }

    pub fn with_progress(mut self, f: Option<ProgressFn>) -> Self {
        self.progress = f;
        self
    }

    /// 番号 op で中止できる取得にする（`request_cancel(op)` で次のページの前に止まる）
    pub fn with_op(mut self, op: Option<u64>) -> Self {
        self.op = op;
        self
    }

    /// Git で一覧を受け取る方式を使う（使えないときは API の方式に戻る）
    pub fn with_git(mut self, on: bool) -> Self {
        self.git = on;
        self
    }

    /// コミット shas のフォルダの一覧を Git で読む（使わない・使えないときは None）
    fn read_git<R>(&self, project: &str, shas: &[&str], f: impl FnOnce(&mut super::git::Trees) -> Result<R, super::git::GitError>) -> Result<Option<R>, ApiError> {
        if shas.contains(&NULL_SHA) {
            return Ok(None);
        }
        self.by_git(project, |q| super::git::read(q, shas, f))
    }

    /// Git で読む。使わない・使えないときは None（理由を覚えて、呼ぶ側は API で続ける）
    fn by_git<R>(&self, project: &str, f: impl FnOnce(&super::git::Request) -> Result<R, super::git::GitError>) -> Result<Option<R>, ApiError> {
        self.by_git_as(project, "ファイルの一覧を受け取っています", f)
    }

    /// by_git と同じ。stage：進み具合に出す文
    fn by_git_as<R>(&self, project: &str, stage: &str, f: impl FnOnce(&super::git::Request) -> Result<R, super::git::GitError>) -> Result<Option<R>, ApiError> {
        if !self.git {
            return Ok(None);
        }
        self.report(stage, 0, None);
        let q = super::git::Request {
            approved: &self.approved,
            auth: &self.auth,
            project,
            cancelled: &|| self.cancelled(),
            progress: &|p| self.report(stage, p.unwrap_or(0), p.map(|_| 100)),
        };
        // Git の受け取りは、API の順番待ちに入れない（同時に動かしてよい）
        match f(&q) {
            Ok(v) => Ok(Some(v)),
            Err(super::git::GitError::Cancelled) => Err(ApiError::from(CANCELLED.to_string())),
            Err(super::git::GitError::Failed(m)) => Err(ApiError::from(m)),
            Err(super::git::GitError::Unusable(why)) => {
                *self.git_note.lock().unwrap_or_else(|e| e.into_inner()) = why;
                Ok(None)
            }
        }
    }

    /// 2 つのコミットの間で変わったファイルを Git で求める（使えなければ None）
    fn changes_by_git(&self, project: &str, from: &str, to: &str) -> Result<Option<Vec<MrChange>>, ApiError> {
        let (from, to) = (from.to_lowercase(), to.to_lowercase());
        let got = self.by_git(project, |q| super::git::changed(q, &from, &to))?;
        Ok(got.map(|(before, after)| super::compare::changed_files(&before, &after)))
    }

    /// ある版のファイルのパスの一覧（サブフォルダまで）
    pub fn files(&self, project: &str, git_ref: &str) -> Result<Vec<String>, ApiError> {
        let mut rev = check_ref(git_ref)?.to_string();
        if self.git {
            if !is_full_sha(&rev) {
                rev = self.resolve(project, &rev)?.id;
            }
            rev = rev.to_lowercase();
            let max = crate::limits::max_paths();
            let got = self.read_git(project, &[&rev], |t| {
                let mut out: Vec<String> = Vec::new();
                t.under(&rev, "", "", |i| {
                    if i.kind == "blob" {
                        out.push(i.path);
                    }
                    super::git::too_many(out.len(), max, "ファイル")
                })?;
                Ok(out)
            })?;
            if let Some(v) = got {
                return Ok(v);
            }
        }
        Ok(self.tree_all(project, &rev, "", &self.with_note("ファイルの一覧を取得中"))?.into_iter().filter(|i| i.kind == "blob").map(|i| i.path).collect())
    }

    /// 進み具合の表示に、Git を使えなかった理由を添える（時間がかかる理由が分かるように）
    fn with_note(&self, stage: &str) -> String {
        let why = self.git_note.lock().unwrap_or_else(|e| e.into_inner());
        if why.is_empty() { stage.to_string() } else { format!("{}：{}", why, stage) }
    }

    fn cancelled(&self) -> bool {
        self.op.is_some_and(is_cancelled)
    }

    fn report(&self, stage: &str, done: u64, total: Option<u64>) {
        if let Some(f) = &self.progress {
            f(Progress { stage: stage.to_string(), done, total, items: Vec::new() });
        }
    }

    pub fn auth(&self) -> &Auth {
        &self.auth
    }

    fn url(&self, path_and_query: &str) -> Result<Url, String> {
        let base = self.approved.base().as_str().trim_end_matches('/');
        Url::parse(&format!("{}{}", base, path_and_query)).map_err(|e| e.to_string())
    }

    fn auth_header(&self) -> (&'static str, String) {
        match &self.auth {
            Auth::Token(t) => ("PRIVATE-TOKEN", t.clone()),
            Auth::Bearer { access, .. } => ("Authorization", format!("Bearer {}", access)),
        }
    }

    /// GitLab が混んでいると答えた後なら、指示された時間が過ぎるまで待つ（アプリ全体で、API も Git も）
    fn wait_busy(&self, base: &str) -> Result<(), ApiError> {
        super::busy::wait(base, &|| self.cancelled(), &|s| self.report(&super::busy::waiting(s), 0, None)).map_err(|w| match w {
            super::busy::Waited::Cancelled => ApiError::from(CANCELLED.to_string()),
            super::busy::Waited::TooLong(d) => ApiError { status: Some(429), message: super::busy::message(d) },
        })
    }

    /// 取得要求（GET・本文なし）。GitLab が混んでいる（429・503）と答えたら、指示された時間だけ待って送り直す
    pub fn get(&self, path_and_query: &str) -> Result<Response, ApiError> {
        let url = self.url(path_and_query)?;
        let headers = [self.auth_header(), ("Accept", "application/json".to_string())];
        let base = self.approved.base().as_str();
        let mut tries = 0;
        let r = loop {
            self.wait_busy(base)?;
            let _turn = Turn::wait(base, self.parallel);
            // 順番を待っている間に中止された・混んでいると分かった
            if self.cancelled() {
                return Err(ApiError::from(CANCELLED.to_string()));
            }
            if super::busy::left(base).is_some() {
                continue;
            }
            let t0 = std::time::Instant::now();
            let sent = http::send(&self.approved, "GET", &url, &headers, None);
            let secs = t0.elapsed().as_secs_f64();
            if let (Ok(r), true) = (sent.as_ref(), secs >= SLOW_SECS) {
                // 遅い原因（サーバー・プロキシ・回線）を後で調べられるよう、時間とその内訳を記録する
                crate::applog::error("GitLab 通信が遅い", &format!("GET {} → {:.1} 秒（{}）", path_and_query, secs, r.timing.describe()));
            }
            let r = match sent {
                Ok(r) => r,
                Err(e) => {
                    crate::applog::error("GitLab 通信", &format!("GET {} → {}", path_and_query, e));
                    return Err(e.into());
                }
            };
            if super::busy::is_busy(r.status) {
                let d = super::busy::delay(r.header("retry-after"), tries);
                crate::applog::error("GitLab が混雑", &format!("GET {} → HTTP {}（{} 秒止める）", path_and_query, r.status, super::busy::secs(d)));
                // ほかの要求もこの間は送らない
                super::busy::pause(base, d);
                if tries < super::busy::RETRIES {
                    tries += 1;
                    continue;
                }
                return Err(ApiError { status: Some(r.status), message: super::busy::message(d) });
            }
            break r;
        };
        if (200..300).contains(&r.status) {
            Ok(r)
        } else {
            let body = String::from_utf8_lossy(&r.body[..r.body.len().min(1500)]).to_string();
            crate::applog::error("GitLab 応答", &format!("GET {} → HTTP {}\n{}", path_and_query, r.status, body));
            Err(ApiError { status: Some(r.status), message: error_message(&r) })
        }
    }

    pub fn get_json<T: DeserializeOwned>(&self, path_and_query: &str) -> Result<T, ApiError> {
        let r = self.get(path_and_query)?;
        serde_json::from_slice(&r.body).map_err(|e| ApiError::from(format!("GitLab の応答を解釈できません: {}", e)))
    }

    /// ページ分割された一覧をすべて（上限 MAX_PAGES ページ）取得する（ブランチ・フォルダの 1 階層など、小さな一覧用）
    fn get_all<T: DeserializeOwned>(&self, path_and_query: &str) -> Result<Vec<T>, ApiError> {
        let p = Pages { per_page: 100, max_pages: Some(MAX_PAGES), max_items: usize::MAX, stage: None, hint: None, keyset: false };
        self.get_pages(path_and_query, &p).map(|(items, _)| items)
    }

    /// すべてのページを取得する。上限に達してもまだ続きがあれば、2 つ目の値が true。
    /// 次のページは `x-next-page` で知る。GitLab が付けない場合（件数が多いと省くことがある）は、1 ページ分そろっている限り続ける。
    /// GitLab の不具合で同じページが返り続けても、終わらなくなることはない：
    /// - keyset で同じ項目・同じ位置が返る、位置の指定を受け付けない（400・422）→ ページ番号の方式で最初から取り直す
    /// - ページ番号を無視して同じページが返る → そこで止める（重なった項目は入れない）
    fn get_pages<T: DeserializeOwned>(&self, path_and_query: &str, p: &Pages) -> Result<(Vec<T>, bool), ApiError> {
        use std::hash::{Hash, Hasher};
        let hash = |v: &serde_json::Value| {
            let mut h = std::collections::hash_map::DefaultHasher::new();
            v.to_string().hash(&mut h);
            h.finish()
        };
        let bad = |e: serde_json::Error| ApiError::from(format!("GitLab の応答を解釈できません: {}", e));
        let mut out = Vec::new();
        let sep = if path_and_query.contains('?') { '&' } else { '?' };
        let mut page = 1u32;
        // keyset で取るときの次のページの位置（None なら最初のページ）。サーバーが対応していなければ途中でページ番号に切り替える
        let base = self.approved.base().as_str().to_string();
        let mut keyset = p.keyset && !KEYSET_BROKEN.lock().unwrap_or_else(|e| e.into_inner()).contains(&base);
        let mut token: Option<String> = None;
        // 受け取った項目（中身のハッシュ）。同じ項目が重ねて返ってきたら、繰り返しに気づける
        let mut seen: std::collections::HashSet<u64> = std::collections::HashSet::new();
        // keyset をやめて、ページ番号の方式で最初から取り直す（この接続先では、アプリを閉じるまで keyset を使わない）
        macro_rules! keyset_broken {
            ($why:expr) => {{
                crate::applog::error("GitLab のページ分け", &format!("{}ため、ページ番号の方式に切り替えました: GET {}", $why, path_and_query));
                KEYSET_BROKEN.lock().unwrap_or_else(|e| e.into_inner()).push(base.clone());
                keyset = false;
                token = None;
                page = 1;
                out.clear();
                seen.clear();
                continue;
            }};
        }
        loop {
            if self.cancelled() {
                return Err(ApiError::from(CANCELLED.to_string()));
            }
            let q = match (&token, keyset) {
                (Some(t), true) => format!("{}{}pagination=keyset&per_page={}&page_token={}", path_and_query, sep, p.per_page, encode_component(t)),
                (None, true) => format!("{}{}pagination=keyset&per_page={}", path_and_query, sep, p.per_page),
                _ => format!("{}{}per_page={}&page={}", path_and_query, sep, p.per_page, page),
            };
            let r = match self.get(&q) {
                Err(e) if keyset && matches!(e.status, Some(400) | Some(422)) => keyset_broken!(format!("keyset の指定を受け付けなかった（HTTP {}）", e.status.unwrap_or_default())),
                r => r?,
            };
            let raw: Vec<serde_json::Value> = serde_json::from_slice(&r.body).map_err(bad)?;
            let n = raw.len();
            let hashes: Vec<u64> = raw.iter().map(hash).collect();
            // keyset は位置の続きから返すので、同じ項目が返ることはない。返ってきたら keyset が正しく動いていない
            if keyset && token.is_some() && hashes.iter().any(|h| seen.contains(h)) {
                keyset_broken!("keyset で次のページに同じ項目が返ってきた");
            }
            // ページ番号を無視して同じページを返している：これ以上取っても同じなので止める
            if !keyset && page > 1 && n > 0 && hashes.iter().all(|h| seen.contains(h)) {
                crate::applog::error("GitLab のページ分け", &format!("{} ページ目に前と同じ項目が返ってきたため、取得を止めました: GET {}", page, path_and_query));
                break;
            }
            // 重なった項目は入れない（取得の途中で一覧が変わり、1 件ずれた場合など）
            for (v, h) in raw.into_iter().zip(hashes) {
                if seen.insert(h) {
                    out.push(serde_json::from_value::<T>(v).map_err(bad)?);
                }
            }
            if let Some(stage) = p.stage {
                // 全体の件数（x-total）。無ければページ数から見積もる
                let total = r
                    .header("x-total")
                    .and_then(|v| v.trim().parse::<u64>().ok())
                    .or_else(|| r.header("x-total-pages").and_then(|v| v.trim().parse::<u64>().ok()).map(|t| (t * p.per_page as u64).max(out.len() as u64)))
                    .or(p.hint);
                self.report(stage, out.len() as u64, total.map(|t| t.max(out.len() as u64)));
            }
            if keyset {
                // 次のページは Link ヘッダーの page_token で知る。終わりでは Link が無く、空の一覧が返る（GitLab の資料）
                match next_page_token(&r) {
                    Some(t) if n > 0 && token.as_deref() != Some(t.as_str()) => {
                        if p.max_pages.is_some_and(|m| page >= m) || out.len() >= p.max_items {
                            return Ok((out, true));
                        }
                        token = Some(t);
                        page += 1;
                        continue;
                    }
                    // 同じ位置を指し続ける（GitLab の不具合）：打ち切ると一覧が欠けるので、ページ番号の方式で取り直す
                    Some(_) if n > 0 => keyset_broken!("keyset で次のページの位置が前と同じだった"),
                    Some(_) => break,
                    // keyset に対応していない GitLab は、指定を無視してふつうのページ番号で返す。2 ページ目からはそちらで取る
                    None if token.is_none() && r.header("x-next-page").is_some() => keyset = false,
                    None => break,
                }
            }
            let next = match r.header("x-next-page") {
                Some(v) => v.trim().parse::<u32>().ok().filter(|&x| x > page),
                None => (n as u32 >= p.per_page).then_some(page + 1),
            };
            let Some(next) = next.filter(|_| n > 0) else { break };
            if p.max_pages.is_some_and(|m| page >= m) || out.len() >= p.max_items {
                return Ok((out, true));
            }
            page = next;
        }
        Ok((out, false))
    }

    fn proj(project: &str) -> Result<String, String> {
        Ok(encode_component(check_project(project)?))
    }

    pub fn version(&self) -> Result<Version, ApiError> {
        self.get_json("/api/v4/version")
    }

    pub fn user(&self) -> Result<User, ApiError> {
        self.get_json("/api/v4/user")
    }

    pub fn project(&self, project: &str) -> Result<Project, ApiError> {
        let p: Project = self.get_json(&format!("/api/v4/projects/{}", Self::proj(project)?))?;
        if let Some(d) = &p.default_branch {
            let mut v = DEFAULT_BRANCH.lock().unwrap_or_else(|e| e.into_inner());
            for name in [project, p.path_with_namespace.as_str()] {
                let k = self.key(name);
                v.retain(|x| x.0 != k);
                v.push((k, d.clone()));
            }
        }
        Ok(p)
    }

    /// 接続先とプロジェクトのキー
    fn key(&self, project: &str) -> String {
        format!("{}|{}", self.approved.base().as_str(), project)
    }

    /// 既定のブランチ（覚えていなければ GitLab に聞く。分からなければ None）
    fn default_branch(&self, project: &str) -> Option<String> {
        let k = self.key(project);
        if let Some(d) = DEFAULT_BRANCH.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|x| x.0 == k) {
            return Some(d.1.clone());
        }
        self.project(project).ok()?.default_branch
    }

    /// Git で確かめたブランチの先頭。fresh より前に確かめたものは使わずに聞き直す（Git を使えないときは None）
    fn heads(&self, project: &str, fresh: std::time::Duration) -> Result<Option<Heads>, ApiError> {
        if !self.git {
            return Ok(None);
        }
        let k = self.key(project);
        if let Some(h) = HEADS.lock().unwrap_or_else(|e| e.into_inner()).iter().find(|h| h.0 == k && h.1.elapsed() < fresh) {
            return Ok(Some(h.2.clone()));
        }
        let Some(v) = self.by_git_as(project, "ブランチを確認しています", |q| super::git::remote_refs(q, false))? else { return Ok(None) };
        let v: Heads = std::sync::Arc::new(v);
        let mut all = HEADS.lock().unwrap_or_else(|e| e.into_inner());
        all.retain(|h| h.0 != k);
        all.push((k, std::time::Instant::now(), v.clone()));
        Ok(Some(v))
    }

    /// ブランチ名・タグを Git で完全なハッシュにする（短いハッシュ・見つからない・Git を使えないときは None）
    fn resolve_by_git(&self, project: &str, r: &str) -> Result<Option<String>, ApiError> {
        if !self.git {
            return Ok(None);
        }
        if is_full_sha(r) {
            return Ok(Some(r.to_lowercase()));
        }
        let Some(heads) = self.heads(project, HEADS_FRESH)? else { return Ok(None) };
        if let Some((_, id)) = heads.iter().find(|(n, _)| n == r) {
            return Ok(Some(id.clone()));
        }
        // 短いハッシュらしいものは、タグを聞かずに API で求める
        if r.len() >= 7 && r.chars().all(|c| c.is_ascii_hexdigit()) {
            return Ok(None);
        }
        let Some(tags) = self.by_git_as(project, "タグを確認しています", |q| super::git::remote_refs(q, true))? else { return Ok(None) };
        let peeled = format!("{}^{{}}", r);
        Ok(tags.iter().find(|(n, _)| *n == peeled).or_else(|| tags.iter().find(|(n, _)| n == r)).map(|(_, id)| id.clone()))
    }

    /// 参加しているプロジェクト（最近動きのあった順に 100 件まで。要求は 1 回だけ）。search を指定すると名前で絞り込む
    pub fn projects(&self, search: &str) -> Result<ProjectPage, ApiError> {
        let mut q = "/api/v4/projects?membership=true&archived=false&simple=true&order_by=last_activity_at&sort=desc&per_page=100".to_string();
        if !search.trim().is_empty() {
            q.push_str(&format!("&search_namespaces=true&search={}", encode_component(search.trim())));
        }
        let r = self.get(&q)?;
        let projects: Vec<Project> = serde_json::from_slice(&r.body).map_err(|e| ApiError::from(format!("GitLab の応答を解釈できません: {}", e)))?;
        let has_more = r.header("x-next-page").map(|s| !s.trim().is_empty()).unwrap_or(false);
        Ok(ProjectPage { projects, has_more })
    }

    /// ブランチの一覧（すべてのページ。上限 MAX_PAGES × 100 件）。search を指定すると名前で絞り込む
    pub fn branches(&self, project: &str, search: &str) -> Result<Vec<Branch>, ApiError> {
        // Git なら 1 回で全部取れる。すべてを読み込むとき（開いたとき・［更新］）は確かめ直し、検索は確かめたものの中から探す
        let fresh = if search.trim().is_empty() { std::time::Duration::ZERO } else { HEADS_FRESH };
        if let Some(heads) = self.heads(project, fresh)? {
            let default = self.default_branch(project);
            let mut list: Vec<Branch> = heads
                .iter()
                .filter(|(n, _)| branch_matches(n, search))
                .map(|(n, id)| Branch { name: n.clone(), default: default.as_deref() == Some(n.as_str()), commit: Some(BranchHead { id: id.clone() }) })
                .collect();
            list.sort_by(|a, b| b.default.cmp(&a.default).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
            list.truncate(MAX_PAGES as usize * 100);
            return Ok(list);
        }
        let q = if search.trim().is_empty() { String::new() } else { format!("?search={}", encode_component(search.trim())) };
        let mut list: Vec<Branch> = self.get_all(&format!("/api/v4/projects/{}/repository/branches{}", Self::proj(project)?, q))?;
        // 既定のブランチを先頭に、あとは名前順
        list.sort_by(|a, b| b.default.cmp(&a.default).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        Ok(list)
    }

    /// 覚えておいたフォルダの一覧のキー（ハッシュで指定したときだけ。ブランチ名は中身が変わるので覚えない）
    fn cache_key(&self, project: &str, git_ref: &str, path: &str, recursive: bool) -> Option<String> {
        is_full_sha(git_ref).then(|| format!("{}|{}|{}|{}|{}", self.approved.base().as_str(), project, git_ref.to_lowercase(), path, recursive))
    }

    /// 覚えておいたフォルダの一覧（起動中はメモリ、無ければ PC に保存したもの。壊れていたら使わない）
    fn cached(key: &Option<String>) -> Option<Vec<TreeItem>> {
        let k = key.as_ref()?;
        {
            let c = TREE_CACHE.lock().unwrap_or_else(|e| e.into_inner());
            if let Some(v) = c.as_ref().and_then(|m| m.get(k)) {
                return Some(v.as_ref().clone());
            }
        }
        let dk = format!("tree|{}", k);
        let raw = super::diskcache::get(&dk)?;
        match serde_json::from_slice::<Vec<(String, String, String, String)>>(&raw) {
            Ok(v) => {
                let items: Vec<TreeItem> = v.into_iter().map(|(name, path, kind, id)| TreeItem { name, path, kind, id }).collect();
                Self::remember_mem(k.clone(), &items);
                Some(items)
            }
            Err(_) => {
                super::diskcache::invalidate(&dk);
                None
            }
        }
    }

    /// 覚えておく（メモリと、PC への保存）
    fn remember(key: Option<String>, items: &[TreeItem]) {
        let Some(k) = key else { return };
        let packed: Vec<(&str, &str, &str, &str)> = items.iter().map(|i| (i.name.as_str(), i.path.as_str(), i.kind.as_str(), i.id.as_str())).collect();
        if let Ok(b) = serde_json::to_vec(&packed) {
            super::diskcache::put(&format!("tree|{}", k), &b);
        }
        Self::remember_mem(k, items);
    }

    fn remember_mem(k: String, items: &[TreeItem]) {
        let mut c = TREE_CACHE.lock().unwrap_or_else(|e| e.into_inner());
        let map = c.get_or_insert_with(Default::default);
        let held: usize = map.values().map(|v| v.len()).sum();
        if held + items.len() > TREE_CACHE_MAX {
            map.clear();
        }
        if items.len() <= TREE_CACHE_MAX {
            map.insert(k, std::sync::Arc::new(items.to_vec()));
        }
    }

    /// フォルダの 1 階層だけを、GitLab の返したまま取得する（その版に無いフォルダは 404）
    fn tree_level(&self, project: &str, git_ref: &str, path: &str) -> Result<Vec<TreeItem>, ApiError> {
        let path = check_path(path)?;
        let key = self.cache_key(project, git_ref, &path, false);
        if let Some(v) = Self::cached(&key) {
            return Ok(v);
        }
        let mut q = format!("/api/v4/projects/{}/repository/tree?ref={}", Self::proj(project)?, encode_component(check_ref(git_ref)?));
        if !path.is_empty() {
            q.push_str(&format!("&path={}", encode_component(&path)));
        }
        let p = Pages { per_page: 100, max_pages: Some(MAX_PAGES), max_items: usize::MAX, stage: None, hint: None, keyset: true };
        let (items, _) = self.get_pages::<TreeItem>(&q, &p)?;
        Self::remember(key, &items);
        Ok(items)
    }

    /// 版 git_ref のフォルダ dir の直下の項目（その版に無いフォルダは空）。id：そのフォルダの ID（分からなければ空）。
    /// フォルダの ID は中身から決まるので、ID が同じなら別のコミットで読んだ一覧をそのまま使う
    /// （新しいコミットが入ったあとの比べ直しでも、変わっていないフォルダは取り直さない）
    fn tree_by_id(&self, project: &str, git_ref: &str, dir: &str, id: &str) -> Result<Vec<TreeItem>, ApiError> {
        let key = (!id.is_empty()).then(|| format!("{}|{}|id:{}", self.approved.base().as_str(), project, id));
        if let Some(mut v) = Self::cached(&key) {
            for i in v.iter_mut() {
                i.path = if dir.is_empty() { i.name.clone() } else { format!("{}/{}", dir, i.name) };
            }
            return Ok(v);
        }
        let mut v = match self.tree_level(project, git_ref, dir) {
            Err(e) if e.status == Some(404) => Vec::new(),
            x => x?,
        };
        // そのフォルダの直下の項目だけを見る（パスが合わない項目は GitLab の誤り）
        v.retain(|i| i.path.rsplit_once('/').map(|(p, _)| p).unwrap_or("") == dir);
        if !v.is_empty() {
            Self::remember(key, &v);
        }
        Ok(v)
    }

    /// フォルダの 1 階層を Git で読む。コミットのフォルダの一覧を一度受け取れば、ほかのフォルダは通信せずに読める
    /// （Git を使えないときは None。その版に無いフォルダは API と同じく 404）
    fn tree_by_git(&self, project: &str, git_ref: &str, path: &str) -> Result<Option<Vec<TreeItem>>, ApiError> {
        let path = check_path(path)?;
        let Some(rev) = self.resolve_by_git(project, check_ref(git_ref)?)? else { return Ok(None) };
        match self.read_git(project, &[&rev], |t| t.dir(&rev, &path))? {
            Some(Some(v)) => Ok(Some(v)),
            Some(None) => Err(ApiError { status: Some(404), message: NOT_FOUND.into() }),
            None => Ok(None),
        }
    }

    /// フォルダの 1 階層だけを取得（フォルダが先、名前順）
    pub fn tree(&self, project: &str, git_ref: &str, path: &str) -> Result<Vec<TreeItem>, ApiError> {
        let mut items = match self.tree_by_git(project, git_ref, path)? {
            Some(v) => v,
            None => self.tree_level(project, git_ref, path)?,
        };
        items.retain(|i| i.kind == "tree" || i.kind == "blob");
        items.sort_by(|a, b| (a.kind != "tree").cmp(&(b.kind != "tree")).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
        Ok(items)
    }

    /// ブランチ名・タグ・短いハッシュを完全なコミットに解決する（Git で求めたときは id と short_id だけ）
    pub fn resolve(&self, project: &str, git_ref: &str) -> Result<Commit, ApiError> {
        if let Some(id) = self.resolve_by_git(project, check_ref(git_ref)?)? {
            return Ok(Commit { short_id: id.chars().take(8).collect(), id, ..Default::default() });
        }
        self.get_json(&format!("/api/v4/projects/{}/repository/commits/{}", Self::proj(project)?, encode_component(check_ref(git_ref)?)))
    }

    /// フォルダ以下をサブフォルダまですべて取得する（フォルダ比較用）。
    /// 取り切れないほど多いときは、途中までの一覧で比べない（消えたと誤って出さない）ようエラーにする。その版に無いフォルダは空
    pub fn tree_all(&self, project: &str, git_ref: &str, path: &str, stage: &str) -> Result<Vec<TreeItem>, ApiError> {
        self.tree_all_hint(project, git_ref, path, Some(stage), None)
    }

    /// tree_all と同じ。stage が None なら進み具合を知らせない。hint は全体の数の目安（もう片方の版の件数など）で、GitLab が件数を返さないときの進み具合に使う
    fn tree_all_hint(&self, project: &str, git_ref: &str, path: &str, stage: Option<&str>, hint: Option<u64>) -> Result<Vec<TreeItem>, ApiError> {
        let path = check_path(path)?;
        let key = self.cache_key(project, git_ref, &path, true);
        if let Some(v) = Self::cached(&key) {
            return Ok(v);
        }
        let mut q = format!("/api/v4/projects/{}/repository/tree?ref={}&recursive=true", Self::proj(project)?, encode_component(check_ref(git_ref)?));
        if !path.is_empty() {
            q.push_str(&format!("&path={}", encode_component(&path)));
        }
        // 件数の上限はアプリのメモリ保護のため（GitLab 側の上限ではない）。大容量モードでは大きくなる
        let max = crate::limits::max_list_items();
        let pages = Pages { per_page: 100, max_pages: None, max_items: max, stage, hint, keyset: true };
        match self.get_pages::<TreeItem>(&q, &pages) {
            Ok((_, true)) => Err(ApiError::from(format!(
                "ファイルとフォルダが多すぎて取得できません。取得できるのは {} 件までです{}。比べるフォルダを絞ってください",
                max,
                if crate::limits::large() || !crate::limits::large_available() { "" } else { "。設定の「メモリ」を大容量にすると増やせます" }
            ))),
            Ok((items, false)) => {
                Self::remember(key, &items);
                Ok(items)
            }
            Err(e) if e.status == Some(404) => Ok(Vec::new()),
            Err(e) => Err(e),
        }
    }

    /// 2 つの版（ブランチ・タグ・ハッシュ）のフォルダを比べる。ファイルの中身は blob の ID で比べる（中身は取得しない）。
    /// right_path を指定すると、右は別のフォルダと比べる（左右個別指定。None なら左と同じフォルダ）
    pub fn compare_folders(&self, project: &str, left_ref: &str, right_ref: &str, path: &str, right_path: Option<&str>, opts: &FolderCompareOptions) -> Result<FolderCompareResult, ApiError> {
        let path = check_path(path)?;
        let rpath = match right_path {
            Some(p) => check_path(p)?,
            None => path.clone(),
        };
        let sha = |r: &str| -> Result<String, ApiError> {
            let r = check_ref(r)?;
            Ok(if is_full_sha(r) { r.to_lowercase() } else { self.resolve(project, r)?.id })
        };
        let (l, r) = (sha(left_ref)?, sha(right_ref)?);
        let stage = "変わったフォルダを調べています";
        let got = self.read_git(project, &[&l, &r], |t| {
            let found = self.folders_changed(stage, 100, &path, &rpath, |left, dir, id| t.level(if left { &l } else { &r }, dir, id))?;
            // 片側にしか無いフォルダの中も、通信せずに読めるのでまとめて読む
            let mut inside = (Vec::new(), Vec::new());
            let mut n = found.0.len().max(found.1.len());
            let mut full = true;
            let dirs = [(super::compare::one_side_dirs(&found.0, &found.1, (&path, &rpath)), &l, &mut inside.0), (super::compare::one_side_dirs(&found.1, &found.0, (&rpath, &path)), &r, &mut inside.1)];
            'read: for (dirs, rev, out) in dirs {
                for d in dirs {
                    let r = t.under(rev, &d.path, &d.id, |i| {
                        n += 1;
                        out.push(i);
                        super::git::too_many(n, crate::limits::max_list_items(), "ファイルとフォルダ")
                    });
                    match r {
                        // 多すぎるときは中を出さず、フォルダの 1 行だけにする（押したときに読む）
                        Err(super::git::GitError::Failed(_)) => {
                            full = false;
                            break 'read;
                        }
                        r => r?,
                    }
                }
            }
            // 左右で中身が同じフォルダの中も、開いて見られるように読む（多すぎるときは 1 行のまま）
            let mut same = Vec::new();
            let mut same_full = full;
            if full {
                let ids: std::collections::HashMap<&str, &str> = found.0.iter().map(|i| (i.path.as_str(), i.id.as_str())).collect();
                for rel in &found.2 {
                    let p = if path.is_empty() { rel.clone() } else { format!("{}/{}", path, rel) };
                    let r = t.under(&l, &p, ids.get(p.as_str()).copied().unwrap_or(""), |i| {
                        n += 1;
                        same.push(i);
                        super::git::too_many(n, SAME_INSIDE_MAX, "ファイルとフォルダ")
                    });
                    match r {
                        Err(super::git::GitError::Failed(_)) => {
                            same.clear();
                            same_full = false;
                            break;
                        }
                        r => r?,
                    }
                }
            }
            Ok((found, full.then_some((inside.0, inside.1, same_full.then_some(same)))))
        })?;
        let ((mut lt, mut rt, same), inside) = match got {
            Some(v) => v,
            None => (self.folders_changed(&self.with_note(stage), 1, &path, &rpath, |left, dir, id| self.tree_by_id(project, if left { &l } else { &r }, dir, id))?, None),
        };
        if lt.is_empty() && rt.is_empty() {
            return Err(ApiError::from(match (path.is_empty(), path == rpath) {
                (true, true) => "左右どちらにもファイルがありません".to_string(),
                (_, true) => format!("左右どちらにもフォルダ「{}」がありません", path),
                _ => format!("左のフォルダ「{}」・右のフォルダ「{}」のどちらにもファイルがありません", if path.is_empty() { "/" } else { &path }, if rpath.is_empty() { "/" } else { &rpath }),
            }));
        }
        let project = check_project(project)?;
        let roots = (doc_path(project, &l, &path), doc_path(project, &r, &rpath));
        let mut loaded = super::compare::Loaded::default();
        if let Some((li, ri, si)) = inside {
            loaded.one_side = true;
            lt.extend(li);
            rt.extend(ri);
            if let Some(si) = si {
                loaded.same = true;
                // 左の一覧で読んだので、右の分は右の比べるフォルダのパスにして入れる
                rt.extend(si.iter().map(|i| {
                    let rel = i.path.strip_prefix(path.as_str()).unwrap_or(&i.path).trim_start_matches('/');
                    TreeItem { path: if rpath.is_empty() { rel.to_string() } else { format!("{}/{}", rpath, rel) }, ..i.clone() }
                }));
                lt.extend(si);
            }
        }
        Ok(super::compare::compare_trees(&lt, &rt, &same, (&path, &rpath), opts, roots, loaded))
    }

    /// フォルダ比較で片側にしか無いフォルダの中のファイル（押したときだけ取る）。
    /// そのフォルダ以下だけをまとめて取る（要求はおおよそ「中のファイル数 ÷ 100」回。読んだ一覧はコミットごとに覚える）。
    /// base：比べているフォルダ、rel：その中の、片側にしか無いフォルダ。left：左（旧）にだけあるか
    pub fn folder_files(&self, project: &str, sha: &str, base: &str, rel: &str, left: bool, opts: &FolderCompareOptions) -> Result<Vec<crate::folder::FolderEntry>, ApiError> {
        let base = check_path(base)?;
        let rel = check_path(rel)?;
        if rel.is_empty() {
            return Err(ApiError::from("フォルダを指定してください".to_string()));
        }
        let full = if base.is_empty() { rel.clone() } else { format!("{}/{}", base, rel) };
        if is_full_sha(sha) {
            let sha = sha.to_lowercase();
            let got = self.read_git(project, &[&sha], |t| {
                let mut out: Vec<TreeItem> = Vec::new();
                t.under(&sha, &full, "", |i| {
                    out.push(i);
                    super::git::too_many(out.len(), crate::limits::max_list_items(), "ファイルとフォルダ")
                })?;
                Ok(out)
            })?;
            if let Some(items) = got {
                return Ok(super::compare::one_side_files(&items, &base, opts, left));
            }
        }
        let items = self.tree_all_hint(project, sha, &full, Some(&self.with_note("フォルダ内のファイルを取得中")), None)?;
        let under = |i: &TreeItem| i.path.len() > full.len() + 1 && i.path.starts_with(&full) && i.path.as_bytes()[full.len()] == b'/';
        let items: Vec<TreeItem> = items.into_iter().filter(under).collect();
        Ok(super::compare::one_side_files(&items, &base, opts, left))
    }

    /// フォルダ比較のための、左右のフォルダの突き合わせ（サブフォルダまで全部は読まない）。
    /// GitLab はフォルダにも中身から決まる ID を付けるので、左右で ID が同じフォルダは中身もすべて同じ。
    /// そのフォルダは中を読まずに「同じフォルダ」として返し、ID が違うフォルダだけ中へ進む。
    /// 要求は「変わったフォルダの数」くらいで済む（1 つずつ順番に送る。読んだ一覧はコミットごとに覚える）。
    /// 左右で別のフォルダ（lbase・rbase）を比べるときは、それぞれのフォルダからの相対パスで突き合わせる。
    /// 返すもの：読んだフォルダの直下の項目（左・右）と、中身が同じフォルダ（lbase からの相対パス）
    /// read：フォルダの直下を読む（左か・パス・ID）。every：何フォルダごとに進み具合を知らせるか
    fn folders_changed<E: From<ApiError>>(&self, stage: &str, every: u64, lbase: &str, rbase: &str, mut read: impl FnMut(bool, &str, &str) -> Result<Vec<TreeItem>, E>) -> Result<Compared, E> {
        let (mut lt, mut rt, mut same) = (Vec::new(), Vec::new(), Vec::new());
        let join = |b: &str, rel: &str| match (b.is_empty(), rel.is_empty()) {
            (true, _) => rel.to_string(),
            (_, true) => b.to_string(),
            _ => format!("{}/{}", b, rel),
        };
        // lbase・rbase からの相対パスで、読むフォルダを順にたどる（左右のフォルダの ID も。一番上は分からない）
        let mut todo = vec![(String::new(), String::new(), String::new())];
        // 調べたフォルダ。同じフォルダを二度調べない（GitLab がフォルダの指定を無視して同じ一覧を返しても、終わらなくなることはない）
        let mut visited: std::collections::HashSet<String> = std::collections::HashSet::new();
        let mut done = 0u64;
        self.report(stage, 0, None);
        while let Some((dir, lid, rid)) = todo.pop() {
            if self.cancelled() {
                return Err(E::from(ApiError::from(CANCELLED.to_string())));
            }
            if !visited.insert(dir.clone()) {
                continue;
            }
            let l = read(true, &join(lbase, &dir), &lid)?;
            let r = read(false, &join(rbase, &dir), &rid)?;
            let rm: std::collections::HashMap<&str, &TreeItem> = r.iter().map(|i| (i.name.as_str(), i)).collect();
            for li in l.iter().filter(|i| i.kind == "tree") {
                // 比べないフォルダ（node_modules など）は中を読まない
                if crate::docio::SKIP_DIRS.contains(&li.name.as_str()) {
                    continue;
                }
                let rel = join(&dir, &li.name);
                match rm.get(li.name.as_str()) {
                    Some(o) if o.kind == "tree" && !li.id.is_empty() && o.id == li.id => same.push(rel),
                    Some(o) if o.kind == "tree" => todo.push((rel, li.id.clone(), o.id.clone())),
                    // 片側にしか無いフォルダは 1 行で出すので、中は読まない
                    _ => {}
                }
            }
            lt.extend(l);
            rt.extend(r);
            // 件数の上限はアプリのメモリ保護のため（GitLab 側の上限ではない）。途中までで比べると「消えた」と誤って出るので比べない
            let max = crate::limits::max_list_items();
            if lt.len().max(rt.len()) > max {
                return Err(E::from(ApiError::from(format!(
                    "変わったファイルとフォルダが多すぎて比べられません。比べられるのは {} 件までです{}。比べるフォルダを絞ってください",
                    max,
                    if crate::limits::large() || !crate::limits::large_available() { "" } else { "。設定の「メモリ」を大容量にすると増やせます" }
                ))));
            }
            done += 1;
            if done % every == 0 {
                self.report(stage, done, None);
            }
        }
        Ok((lt, rt, same))
    }

    /// ファイルを変更したコミットの一覧（新しい順・1 ページ 50 件）。
    /// base を指定すると、そのブランチに入っていないコミットだけ（［このブランチのみ］）。
    /// 範囲の指定だけでは、base を取り込んで同じ内容になったファイルの履歴が空になるので、マージは 1 つ目の親（自分のブランチ側）だけをたどる
    pub fn file_commits(&self, project: &str, git_ref: &str, path: &str, page: u32, base: Option<&str>) -> Result<CommitPage, ApiError> {
        let path = check_path(path)?;
        if path.is_empty() {
            return Err(ApiError::from("ファイルのパスを指定してください".to_string()));
        }
        let (range, own) = match base.map(check_ref).transpose()? {
            Some(b) if b != git_ref.trim() => (format!("{}..{}", encode_component(b), encode_component(check_ref(git_ref)?)), "&first_parent=true"),
            _ => (encode_component(check_ref(git_ref)?), ""),
        };
        let r = self.get(&format!(
            "/api/v4/projects/{}/repository/commits?ref_name={}&path={}{}&per_page=50&page={}",
            Self::proj(project)?,
            range,
            encode_component(&path),
            own,
            page.max(1)
        ))?;
        let commits: Vec<Commit> = serde_json::from_slice(&r.body).map_err(|e| ApiError::from(format!("GitLab の応答を解釈できません: {}", e)))?;
        let has_more = r.header("x-next-page").map(|s| !s.trim().is_empty()).unwrap_or(false);
        Ok(CommitPage { commits, has_more })
    }

    /// すべてのブランチのコミット（新しい順・1 ページ 100 件）。ブランチの流れの図に使う
    pub fn all_commits(&self, project: &str, page: u32) -> Result<CommitPage, ApiError> {
        if let Some((commits, has_more)) = self.by_git_as(project, "コミットを受け取っています", |q| super::git::log(q, page, 100))? {
            return Ok(CommitPage { commits, has_more });
        }
        let r = self.get(&format!("/api/v4/projects/{}/repository/commits?all=true&per_page=100&page={}", Self::proj(project)?, page.max(1)))?;
        let commits: Vec<Commit> = serde_json::from_slice(&r.body).map_err(|e| ApiError::from(format!("GitLab の応答を解釈できません: {}", e)))?;
        let has_more = r.header("x-next-page").map(|s| !s.trim().is_empty()).unwrap_or(false);
        Ok(CommitPage { commits, has_more })
    }

    /// 2 つのコミットの範囲（from..to）のコミットと、ファイルごとの最後のコミット（コミットメッセージの表示用）。
    /// Git だけで求める（API で求めるとコミットの数だけ要求が増えるので）。Git が使えなければ None
    pub fn range_log(&self, project: &str, from: &str, to: &str) -> Result<Option<super::git::RangeLog>, ApiError> {
        let project = check_project(project)?;
        let (from, to) = (from.to_lowercase(), to.to_lowercase());
        if !is_full_sha(&from) || !is_full_sha(&to) || from == NULL_SHA || to == NULL_SHA {
            return Err(ApiError::from("コミットの指定が正しくありません".to_string()));
        }
        self.by_git_as(project, "コミットを受け取っています", |q| super::git::range_log(q, &from, &to))
    }

    /// to の版のファイルの、行ごとの「範囲（from..to）の中で最後に変えたコミット」。Git が使えなければ None
    pub fn blame(&self, project: &str, from: &str, to: &str, path: &str, old_path: Option<&str>) -> Result<Option<super::git::Blame>, ApiError> {
        let project = check_project(project)?;
        let (from, to) = (from.to_lowercase(), to.to_lowercase());
        if !is_full_sha(&from) || !is_full_sha(&to) || from == NULL_SHA || to == NULL_SHA {
            return Err(ApiError::from("コミットの指定が正しくありません".to_string()));
        }
        let path = check_path(path)?;
        let old = old_path.map(check_path).transpose()?;
        self.by_git_as(project, "行のコミットを調べています", |q| super::git::blame(q, &from, &to, &path, old.as_deref()))
    }

    /// from の版のファイルの、行ごとの「from から過去 depth コミットの中で最後に変えたコミット」（比較の左に出す）。Git が使えなければ None
    pub fn blame_old(&self, project: &str, from: &str, path: &str, depth: usize) -> Result<Option<super::git::Blame>, ApiError> {
        let project = check_project(project)?;
        let from = from.to_lowercase();
        if !is_full_sha(&from) || from == NULL_SHA {
            return Err(ApiError::from("コミットの指定が正しくありません".to_string()));
        }
        if depth == 0 || depth > super::git::OLD_DEPTH_MAX {
            return Err(ApiError::from("さかのぼる数の指定が正しくありません".to_string()));
        }
        let path = check_path(path)?;
        self.by_git_as(project, "行のコミットを調べています", |q| super::git::blame_old(q, &from, &path, depth))
    }

    /// 複数のファイル（比較の左右など）をまとめて取得する。Git が使えれば 1〜2 回の受け取りで済ませ、
    /// 使えなければ 1 つずつ read_file で取る。items：(コミット, ファイルのパス)
    pub fn read_files(&self, project: &str, items: &[(String, String)]) -> Result<Vec<TextDoc>, ApiError> {
        self.read_files_as(project, items, true)
    }

    /// read_files と同じ。fetch が false なら、手元（Git の保存先）にある中身だけを読み、無ければ取りに行かずに git::NOT_HERE を返す
    /// （選んだファイルの下を裏で読んでおくとき。先読みや画面で選んだファイルの受け取りを邪魔しない）
    pub fn read_files_as(&self, project: &str, items: &[(String, String)], fetch: bool) -> Result<Vec<TextDoc>, ApiError> {
        let project = check_project(project)?;
        let mut checked = Vec::with_capacity(items.len());
        for (sha, path) in items {
            checked.push((sha.clone(), check_path(path)?));
        }
        // 追加・削除されたファイルの反対側（NULL_SHA）は受け取らない
        let want: Vec<(String, String)> = checked.iter().filter(|(s, _)| s != NULL_SHA).map(|(s, p)| (s.to_lowercase(), p.clone())).collect();
        if !want.is_empty() && want.iter().all(|(s, _)| is_full_sha(s)) {
            let max = crate::limits::max_text_bytes();
            if let Some(got) = self.by_git_as(project, "ファイルを受け取っています", |q| super::git::blobs(q, &want, max, &too_big(max), fetch))? {
                let mut got = got.into_iter();
                let mut out = Vec::with_capacity(checked.len());
                for (sha, path) in &checked {
                    let base = empty_doc(project, sha, path);
                    if sha == NULL_SHA {
                        out.push(base);
                        continue;
                    }
                    match got.next().flatten() {
                        Some(body) => out.push(text_doc(base, &body)),
                        None => return Err(ApiError { status: Some(404), message: not_in_version(sha, path) }),
                    }
                }
                return Ok(out);
            }
        }
        if !fetch {
            return Err(ApiError::from(super::git::NOT_HERE.to_string()));
        }
        checked.iter().map(|(s, p)| self.read_file(project, s, p)).collect()
    }

    /// ファイルの中身を、手元に無いものだけ並びの順に先に受け取っておく（MR の変更ファイルの先読み）。
    /// Git を使えるときだけ行う（API で 1 つずつ取るとサーバーの負担が大きいので、使えなければ何もしない）。items：(コミット, ファイルのパス)
    pub fn prefetch_files(&self, project: &str, items: &[(String, String)]) -> Result<PrefetchResult, ApiError> {
        let project = check_project(project)?;
        let mut want = Vec::with_capacity(items.len());
        // want の各項目が、items の何番目か
        let mut want_at = Vec::with_capacity(items.len());
        for (n, (sha, path)) in items.iter().enumerate() {
            let sha = sha.to_lowercase();
            if sha == NULL_SHA {
                continue;
            }
            if !is_full_sha(&sha) {
                return Err(ApiError::from("コミットの指定が正しくありません".to_string()));
            }
            want.push((sha, check_path(path)?));
            want_at.push(n);
        }
        if want.is_empty() {
            return Ok(PrefetchResult::default());
        }
        let stage = "ファイルを先読み中";
        let got = self.by_git_as(project, stage, |q| {
            super::git::prefetch(q, &want, crate::par::workers(), &|d, t, now| {
                if let Some(f) = &self.progress {
                    // 番号は、画面から渡された items の並びの番号に直す
                    f(Progress { stage: stage.to_string(), done: d as u64, total: Some(t as u64), items: now.iter().map(|&i| want_at[i] as u32).collect() });
                }
            })
        })?;
        Ok(match got {
            Some(p) => PrefetchResult { total: p.total, had: p.had, fetched: p.fetched, error: p.error, unused: false },
            None => PrefetchResult { unused: true, ..Default::default() },
        })
    }

    /// MR の変更ファイルの「行ごとのコミット」に要る中身を、まとめて先に受け取っておく（コミットメッセージの先読み）。
    /// Git を使えるときだけ行う。files：(新しい側のパス, 古い側のパス)。depth：左をさかのぼる数（0 で左は求めない）。
    /// 進み具合の items は、そろった files の番号
    pub fn prefetch_notes(&self, project: &str, from: &str, to: &str, files: &[(Option<String>, Option<String>)], depth: usize) -> Result<PrefetchResult, ApiError> {
        let project = check_project(project)?;
        let (from, to) = (from.to_lowercase(), to.to_lowercase());
        if !is_full_sha(&from) || !is_full_sha(&to) || from == NULL_SHA || to == NULL_SHA {
            return Err(ApiError::from("コミットの指定が正しくありません".to_string()));
        }
        if depth > super::git::OLD_DEPTH_MAX {
            return Err(ApiError::from("さかのぼる数の指定が正しくありません".to_string()));
        }
        let mut checked = Vec::with_capacity(files.len());
        for (n, o) in files {
            checked.push((n.as_deref().map(check_path).transpose()?, o.as_deref().map(check_path).transpose()?));
        }
        if checked.is_empty() {
            return Ok(PrefetchResult::default());
        }
        let stage = "コミットメッセージを先読み中";
        let got = self.by_git_as(project, stage, |q| {
            super::git::blame_prefetch(q, &from, &to, &checked, depth, &|d, t, now| {
                if let Some(f) = &self.progress {
                    f(Progress { stage: stage.to_string(), done: d as u64, total: Some(t as u64), items: now.iter().map(|&i| i as u32).collect() });
                }
            })
        })?;
        Ok(match got {
            Some(p) => PrefetchResult { total: p.total, had: p.had, fetched: p.fetched, error: p.error, unused: false },
            None => PrefetchResult { unused: true, ..Default::default() },
        })
    }

    /// 特定コミットのファイルを取得して文字コードを判定する
    pub fn read_file(&self, project: &str, sha: &str, file_path: &str) -> Result<TextDoc, ApiError> {
        let project = check_project(project)?;
        let file_path = check_path(file_path)?;
        let base = empty_doc(project, sha, &file_path);
        // 追加・削除されたファイルの反対側は空として扱う（通信しない）
        if sha == NULL_SHA {
            return Ok(base);
        }
        let max = crate::limits::max_text_bytes();
        // Git なら、そのファイルの中身だけを受け取る
        if is_full_sha(sha) {
            let s = sha.to_lowercase();
            if let Some(got) = self.by_git_as(project, "ファイルを受け取っています", |q| super::git::blob(q, &s, &file_path, max, &too_big(max)))? {
                return match got {
                    Some(body) => Ok(text_doc(base, &body)),
                    None => Err(ApiError { status: Some(404), message: not_in_version(sha, &file_path) }),
                };
            }
        }
        let api_path = gitlab_raw_file_api_path(project, &file_path, sha)?;
        let r = match self.get(&api_path) {
            Ok(r) => r,
            // 見つからない・サーバーエラーのときは、パスを URL に入れない方法（フォルダの一覧 → blob）で取り直す。
            // 社内のプロキシが %2F を解釈してしまう環境や、ファイル取得 API だけが失敗する GitLab でも開けるようにする
            Err(e) if matches!(e.status, Some(404) | Some(500..=599)) => match self.read_blob(project, sha, &file_path)? {
                Some(r) => r,
                // フォルダの一覧で確かめても無い＝その版にファイルが無い
                None => return Err(ApiError { status: Some(404), message: not_in_version(sha, &file_path) }),
            },
            Err(e) => return Err(e),
        };
        if r.body.len() as u64 > max {
            return Err(ApiError::from(too_big(max)));
        }
        Ok(text_doc(base, &r.body))
    }

    /// フォルダの一覧から blob の ID を探して取得する。フォルダやファイルがその版に無ければ None
    fn read_blob(&self, project: &str, sha: &str, file_path: &str) -> Result<Option<Response>, ApiError> {
        let (dir, name) = match file_path.rsplit_once('/') {
            Some((d, n)) => (d, n),
            None => ("", file_path),
        };
        let items = match self.tree(project, sha, dir) {
            Ok(i) => i,
            Err(e) if e.status == Some(404) => return Ok(None),
            Err(e) => return Err(e),
        };
        let Some(blob) = items.iter().find(|i| i.kind == "blob" && i.name == name && !i.id.is_empty()) else {
            return Ok(None);
        };
        if !blob.id.chars().all(|c| c.is_ascii_hexdigit()) {
            return Ok(None);
        }
        self.get(&format!("/api/v4/projects/{}/repository/blobs/{}/raw", Self::proj(project)?, blob.id)).map(Some)
    }

    pub fn merge_requests(&self, project: &str, state: &str, search: &str) -> Result<Vec<MergeRequest>, ApiError> {
        let state = match state {
            "opened" | "merged" | "closed" | "all" => state,
            _ => "opened",
        };
        let mut q = format!("/api/v4/projects/{}/merge_requests?state={}&order_by=updated_at&per_page=50", Self::proj(project)?, state);
        if !search.trim().is_empty() {
            q.push_str(&format!("&search={}", encode_component(search.trim())));
        }
        let r = self.get(&q)?;
        serde_json::from_slice(&r.body).map_err(|e| ApiError::from(format!("GitLab の応答を解釈できません: {}", e)))
    }

    /// マージリクエストの比較元・比較先と、変更されたファイルの一覧
    pub fn merge_request(&self, project: &str, iid: u64) -> Result<MergeRequestDetail, ApiError> {
        let p = Self::proj(project)?;
        let mr: MergeRequest = self.get_json(&format!("/api/v4/projects/{}/merge_requests/{}", p, iid))?;
        let refs = mr.diff_refs.clone().unwrap_or_default();
        let (Some(base), Some(head)) = (refs.base_sha.clone().or(refs.start_sha.clone()), refs.head_sha.clone()) else {
            return Err(ApiError::from("このマージリクエストの差分はまだ準備できていません（GitLab 側で処理中の可能性があります）".to_string()));
        };
        if !is_full_sha(&base) || !is_full_sha(&head) {
            return Err(ApiError::from("マージリクエストのハッシュが正しくありません".to_string()));
        }
        // 2 つのコミットが前と同じなら、変更ファイルの一覧も同じ。PC に保存したものを使い、GitLab に取りに行かない
        let ck = format!("mrchanges|{}|{}|{}|{}", self.approved.base().as_str(), p, base, head);
        if let Some(raw) = super::diskcache::get(&ck) {
            match serde_json::from_slice::<Vec<(String, String, bool, bool, bool)>>(&raw) {
                Ok(v) => {
                    let changes = v.into_iter().map(|(old_path, new_path, new_file, renamed_file, deleted_file)| MrChange { old_path, new_path, new_file, renamed_file, deleted_file }).collect();
                    return Ok(MergeRequestDetail { mr, base_sha: base, head_sha: head, changes });
                }
                Err(_) => super::diskcache::invalidate(&ck),
            }
        }
        // 変更ファイルの一覧。差分の計算でサーバーが失敗する（大きな MR・タイムアウトなど）ことがあるため、
        // 1) /diffs（15.7 以降。1 ページを小さく）→ 2) /changes（15.7 より前）→ 3) 分岐点 ⇔ 最新 の compare の順に試す
        //    /diffs は 1 ページ 100 件で取り、古い GitLab（30 件を超えると HTTP 500）なら 20 件で取り直す
        // 4) GitLab の差分の上限（既定 1000 ファイル・5 万行など。changes_count が "1000+"）を超えた MR は 1)〜3) を呼ばず、
        //    両方の版のファイル一覧（blob の ID）を突き合わせて、すべての変更ファイルを求める
        let retry = |e: &ApiError| matches!(e.status, Some(404) | Some(500..=599));
        let diffs = format!("/api/v4/projects/{}/merge_requests/{}/diffs", p, iid);
        let max = crate::limits::max_list_items();
        let page = |per_page| Pages { per_page, max_pages: None, max_items: max, stage: Some("変更ファイルを取得中"), hint: None, keyset: false };
        // MR の情報の changes_count に「+」が付いている（GitLab の差分の上限を超えた）ときは、差分 API を呼ばない。
        // GitLab に重い差分の計算をさせても途中までしか返らないので、最初からフォルダの一覧（ID）を突き合わせる（フォルダ比較と同じ）
        let over_limit = mr.changes_count.as_deref().is_some_and(|c| c.trim().ends_with('+'));
        // 変更が多いときも、/diffs を何ページも読むより Git の方が速い（中身を変えて移動したファイルは、削除と追加になる）
        let many = mr.changes_count.as_deref().and_then(|c| c.trim().parse::<usize>().ok()).is_some_and(|n| n > GIT_CHANGES_MIN);
        let fast = if many { self.changes_by_git(project, &base, &head)? } else { None };
        let changes = if let Some(c) = fast {
            c
        } else if over_limit {
            self.changes_by_tree(project, &base, &head)?
        } else {
            let got = match self.get_pages::<MrChange>(&diffs, &page(100)) {
                Err(e) if e.status.is_some_and(|s| s >= 500) => self.get_pages::<MrChange>(&diffs, &page(20)),
                r => r,
            };
            let changes = match got {
                Ok((c, _)) => c,
                Err(e) if retry(&e) => match self.get_json::<Changes>(&format!("/api/v4/projects/{}/merge_requests/{}/changes", p, iid)) {
                    Ok(c) => c.changes,
                    Err(e) if retry(&e) => self.compare_files(&p, &base, &head)?,
                    Err(e) => return Err(e),
                },
                Err(e) => return Err(e),
            };
            if mr_truncated(mr.changes_count.as_deref(), changes.len()) { self.changes_by_tree(project, &base, &head)? } else { changes }
        };
        let packed: Vec<(&str, &str, bool, bool, bool)> = changes.iter().map(|c| (c.old_path.as_str(), c.new_path.as_str(), c.new_file, c.renamed_file, c.deleted_file)).collect();
        if let Ok(b) = serde_json::to_vec(&packed) {
            super::diskcache::put(&ck, &b);
        }
        Ok(MergeRequestDetail { mr, base_sha: base, head_sha: head, changes })
    }

    /// マージリクエストのコメント（スレッドごと）。読み取りだけで、1 ページ 100 件を順に取る
    pub fn merge_request_discussions(&self, project: &str, iid: u64) -> Result<Vec<MrThread>, ApiError> {
        let p = Self::proj(project)?;
        let list: Vec<Discussion> = self.get_all(&format!("/api/v4/projects/{}/merge_requests/{}/discussions", p, iid))?;
        Ok(threads_of(list))
    }

    /// 2 つのコミットのフォルダを突き合わせて、変わったファイルを求める（GitLab の差分の上限を受けない）。
    /// GitLab はフォルダにも中身から決まる ID を付けるので、ID が同じフォルダ（中身が何も変わっていない）は中を読まない。
    /// 読むのは中身の変わったフォルダだけで、要求は 1 つずつ順番に送る（サーバーに負担をかけない）。
    /// フォルダごと増えた・消えたフォルダは、たどり終えてから中のファイルをまとめて読む
    pub fn changes_by_tree(&self, project: &str, from: &str, to: &str) -> Result<Vec<MrChange>, ApiError> {
        if let Some(v) = self.changes_by_git(project, from, to)? {
            return Ok(v);
        }
        let stage = &self.with_note("変わったフォルダを調べています");
        let (mut before, mut after): (Vec<TreeItem>, Vec<TreeItem>) = (Vec::new(), Vec::new());
        // フォルダごと消えた・増えたフォルダ
        let (mut gone_dirs, mut new_dirs): (Vec<TreeItem>, Vec<TreeItem>) = (Vec::new(), Vec::new());
        let mut todo = vec![(String::new(), String::new(), String::new())];
        // 調べたフォルダ。同じフォルダを二度調べない（GitLab がフォルダの指定を無視して同じ一覧を返しても、終わらなくなることはない）
        let mut visited: std::collections::HashSet<String> = std::collections::HashSet::new();
        let mut done = 0u64;
        self.report(stage, 0, None);
        while let Some((dir, lid, rid)) = todo.pop() {
            if self.cancelled() {
                return Err(ApiError::from(CANCELLED.to_string()));
            }
            if !visited.insert(dir.clone()) {
                continue;
            }
            let (l, r) = (self.tree_by_id(project, from, &dir, &lid)?, self.tree_by_id(project, to, &dir, &rid)?);
            let by_name = |list: &[TreeItem]| list.iter().map(|i| (i.name.clone(), i.clone())).collect::<std::collections::HashMap<String, TreeItem>>();
            let (lm, rm) = (by_name(&l), by_name(&r));
            for li in &l {
                let other = rm.get(&li.name);
                match li.kind.as_str() {
                    "tree" => match other {
                        // 中身が同じフォルダは読まない
                        Some(o) if o.kind == "tree" && !li.id.is_empty() && o.id == li.id => {}
                        Some(o) if o.kind == "tree" => todo.push((li.path.clone(), li.id.clone(), o.id.clone())),
                        // 変更後には無いフォルダ：中のファイルはすべて消えた（または移動した）
                        _ => gone_dirs.push(li.clone()),
                    },
                    "blob" => {
                        if !other.is_some_and(|o| o.kind == "blob" && o.id == li.id) {
                            before.push(li.clone());
                        }
                    }
                    _ => {}
                }
            }
            for ri in &r {
                let other = lm.get(&ri.name);
                match ri.kind.as_str() {
                    "tree" if !other.is_some_and(|o| o.kind == "tree") => new_dirs.push(ri.clone()),
                    "blob" => {
                        if !other.is_some_and(|o| o.kind == "blob" && o.id == ri.id) {
                            after.push(ri.clone());
                        }
                    }
                    _ => {}
                }
            }
            done += 1;
            self.report(stage, done, None);
        }
        // フォルダごと消えた・増えたフォルダは、中のファイルもすべて読む（すべて変更ファイルとして一覧に出す）。
        // 数が多いと時間がかかるので、進み具合を知らせて中止できるようにする
        let under = |d: &str, i: &TreeItem| i.path.len() > d.len() + 1 && i.path.starts_with(d) && i.path.as_bytes()[d.len()] == b'/';
        let all = gone_dirs.len() + new_dirs.len();
        let mut k = 0;
        for (dirs, rev, out) in [(&gone_dirs, from, &mut before), (&new_dirs, to, &mut after)] {
            for d in dirs {
                if self.cancelled() {
                    return Err(ApiError::from(CANCELLED.to_string()));
                }
                k += 1;
                let stage = self.with_note(&format!("フォルダごと追加・削除されたファイルを取得中（{} / {} フォルダ）", k, all));
                out.extend(self.tree_all_hint(project, rev, &d.path, Some(&stage), None)?.into_iter().filter(|i| under(&d.path, i)));
            }
        }
        Ok(super::compare::changed_files(&before, &after))
    }

    /// 2 つのコミットの間で変わったファイル（straight=true: from ⇔ to をそのまま比べる）
    fn compare_files(&self, p: &str, from: &str, to: &str) -> Result<Vec<MrChange>, ApiError> {
        #[derive(Deserialize)]
        struct Compare {
            #[serde(default)]
            diffs: Vec<MrChange>,
        }
        let c: Compare = self.get_json(&format!("/api/v4/projects/{}/repository/compare?from={}&to={}&straight=true", p, from, to))?;
        Ok(c.diffs)
    }
}

/// GitLab の差分の上限で変更ファイルが途中までしか返っていないか（changes_count が "1000+" など、または取れた数より多い）
pub fn mr_truncated(changes_count: Option<&str>, got: usize) -> bool {
    let Some(c) = changes_count.map(str::trim).filter(|c| !c.is_empty()) else { return false };
    if c.ends_with('+') {
        return true;
    }
    c.parse::<usize>().map(|n| n > got).unwrap_or(false)
}

/// ID・パスワードでログインし、OAuth のアクセストークンを得る（ID・パスワードは保存しない）。
/// 2 要素認証を有効にしているアカウントでは使えない（GitLab の仕様）。
pub fn login_password(approved: &Approved, username: &str, password: &str, client_id: &str, client_secret: &str) -> Result<Auth, ApiError> {
    if username.trim().is_empty() || password.is_empty() {
        return Err(ApiError::from("ID とパスワードを入力してください".to_string()));
    }
    let mut pairs = vec![("grant_type", "password"), ("username", username.trim()), ("password", password)];
    if !client_id.trim().is_empty() {
        pairs.push(("client_id", client_id.trim()));
        pairs.push(("client_secret", client_secret));
    }
    token_request(approved, &form(&pairs)).map_err(|e| match e.status {
        Some(400) | Some(401) => ApiError {
            status: e.status,
            message: "ログインできません。ID・パスワードを確認してください。2 要素認証を使っている場合や、管理者が ID・パスワードでのログインを無効にしている場合は、アクセストークンを使ってください".into(),
        },
        _ => e,
    })
}

/// ログインで得たトークンの有効期限切れ時に更新する
pub fn refresh(approved: &Approved, refresh_token: &str) -> Result<Auth, ApiError> {
    token_request(approved, &form(&[("grant_type", "refresh_token"), ("refresh_token", refresh_token)]))
}

fn token_request(approved: &Approved, body: &str) -> Result<Auth, ApiError> {
    let base = approved.base().as_str().trim_end_matches('/');
    let url = Url::parse(&format!("{}/oauth/token", base)).map_err(|e| e.to_string())?;
    let headers = [("Content-Type", "application/x-www-form-urlencoded".to_string()), ("Accept", "application/json".to_string())];
    let r = match http::send(approved, "POST", &url, &headers, Some(body.as_bytes())) {
        Ok(r) => r,
        Err(e) => {
            crate::applog::error("GitLab 通信", &format!("POST /oauth/token → {}", e));
            return Err(e.into());
        }
    };
    if !(200..300).contains(&r.status) {
        // 送った内容（ID・パスワード）は記録しない
        crate::applog::error("GitLab 応答", &format!("POST /oauth/token → HTTP {}: {}", r.status, body_detail(&r.body)));
        return Err(ApiError { status: Some(r.status), message: status_message(&r) });
    }
    let t: TokenResponse = serde_json::from_slice(&r.body).map_err(|_| ApiError::from("ログインの応答を解釈できません".to_string()))?;
    Ok(Auth::Bearer { access: t.access_token, refresh: t.refresh_token })
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Git で取ったブランチの検索は、GitLab の検索と同じ決まり
    #[test]
    fn branch_search_like_gitlab() {
        let hit = |s: &str| ["main", "feature/Main-fix", "release"].into_iter().filter(|n| branch_matches(n, s)).collect::<Vec<_>>();
        assert_eq!(hit("main"), vec!["main", "feature/Main-fix"]);
        assert_eq!(hit("^MAIN"), vec!["main"]);
        assert_eq!(hit("fix$"), vec!["feature/Main-fix"]);
        assert_eq!(hit("^release$"), vec!["release"]);
        assert_eq!(hit(" "), vec!["main", "feature/Main-fix", "release"]);
    }

    /// 同じ GitLab へ同時に送る数の最大（8 本を同時に頼んだとき）
    fn most_at_once(base: &'static str, limit: u64) -> usize {
        use std::sync::atomic::{AtomicUsize, Ordering};
        use std::sync::Arc;
        let (now, most) = (Arc::new(AtomicUsize::new(0)), Arc::new(AtomicUsize::new(0)));
        let hs: Vec<_> = (0..8)
            .map(|_| {
                let (now, most) = (now.clone(), most.clone());
                std::thread::spawn(move || {
                    let _t = Turn::wait(base, limit);
                    let n = now.fetch_add(1, Ordering::SeqCst) + 1;
                    most.fetch_max(n, Ordering::SeqCst);
                    std::thread::sleep(std::time::Duration::from_millis(60));
                    now.fetch_sub(1, Ordering::SeqCst);
                })
            })
            .collect();
        for h in hs {
            h.join().unwrap();
        }
        most.load(Ordering::SeqCst)
    }

    /// 同じ GitLab への要求は同時に設定の本数まで（既定 1 本、3 本まで増やせる、3 本より増やせない）
    #[test]
    fn turns_follow_the_setting() {
        assert_eq!(most_at_once("https://turn-test3.example/", MAX_PARALLEL), 3);
        assert_eq!(most_at_once("https://turn-test1.example/", 1), 1);
        assert_eq!(most_at_once("https://turn-test9.example/", 9), 3);
    }

    #[test]
    fn mr_web_url_is_built_from_approved_base() {
        let base = Url::parse("https://git.example.test/gitlab/").unwrap();
        assert_eq!(mr_web_url(&base, "g/sub/repo", 12).unwrap().as_str(), "https://git.example.test/gitlab/g/sub/repo/-/merge_requests/12");
        assert_eq!(mr_web_url(&base, "g/a b", 3).unwrap().as_str(), "https://git.example.test/gitlab/g/a%20b/-/merge_requests/3");
        assert!(mr_web_url(&base, "g/../x", 1).is_err());
        assert!(mr_web_url(&base, "g/x?y", 1).is_err());
    }

    #[test]
    fn input_checks() {
        assert_eq!(check_project(" /g/sub/repo/ ").unwrap(), "g/sub/repo");
        assert!(check_project("").is_err());
        assert!(check_project("g/../x").is_err());
        assert_eq!(check_path("\\docs\\a.md").unwrap(), "docs/a.md");
        assert!(check_path("docs/../../etc").is_err());
        assert_eq!(check_ref("feature/x").unwrap(), "feature/x");
        for bad in ["", "a b", "a..b", "a:b", "HEAD~1", "x^"] {
            assert!(check_ref(bad).is_err(), "{bad}");
        }
        assert!(is_full_sha(NULL_SHA));
        assert!(!is_full_sha("abc1234"));
    }

    #[test]
    fn doc_path_and_name() {
        let sha = "0123456789abcdef0123456789abcdef01234567";
        assert_eq!(doc_path("g/r", sha, "docs/a.md"), format!("gitlab:{}:g/r:docs/a.md", sha));
        assert_eq!(doc_name(sha, "docs/a.md"), "a.md@01234567");
        assert_eq!(doc_name(NULL_SHA, "docs/a.md"), "a.md（なし）");
        // 16 進でない値・多バイト文字でも落ちない
        assert_eq!(doc_name("ああああああああああ", "a.md"), "a.md@ああああああああ");
        assert!(not_in_version("é1234567890", "a.md").contains("é1234567"));
    }

    #[test]
    fn truncated_mr_is_detected() {
        assert!(mr_truncated(Some("1000+"), 1000));
        assert!(mr_truncated(Some("1500"), 1000));
        assert!(!mr_truncated(Some("12"), 12));
        assert!(!mr_truncated(None, 1000));
        assert!(!mr_truncated(Some(""), 0));
    }

    #[test]
    fn mr_list_carries_comment_count() {
        let list: Vec<MergeRequest> = serde_json::from_str(r#"[{"iid":1,"title":"a","user_notes_count":3},{"iid":2,"title":"b"}]"#).unwrap();
        assert_eq!(list[0].user_notes_count, Some(3));
        assert_eq!(list[1].user_notes_count, None, "古い GitLab で無くても読める");
        assert_eq!(serde_json::to_value(&list[0]).unwrap()["userNotesCount"], 3);
    }

    #[test]
    fn form_encoding() {
        assert_eq!(form(&[("a", "x y&z"), ("b", "日")]), "a=x%20y%26z&b=%E6%97%A5");
    }

    #[test]
    fn status_messages() {
        let mk = |s| Response { status: s, headers: vec![("Location".into(), "https://evil.example/".into())], body: vec![], timing: Default::default() };
        assert!(status_message(&mk(302)).contains("evil.example"));
        assert!(status_message(&mk(401)).contains("認証"));
        assert!(status_message(&mk(404)).contains("見つかりません"));
    }
}
