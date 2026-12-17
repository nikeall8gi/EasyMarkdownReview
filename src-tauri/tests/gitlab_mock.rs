//! GitLab 連携のテスト（実際の GitLab の代わりに、このテストの中だけで動く偽の GitLab サーバーを使う）。
//!
//! - 偽サーバーは 127.0.0.1 だけで待ち受け、外部とは通信しない
//! - 応答の中身は、テスト中に git コマンドで作った本物のリポジトリから返す（ハッシュ・ファイル・差分が本物）
//! - アプリ側は本番と同じ WinHTTP の通信部分を使う
#![cfg(windows)]

use emr_lib::folder::{EntryStatus, FolderCompareOptions, FolderCompareResult};
use emr_lib::gitlab::api::{self, Client, Progress, NULL_SHA};
use emr_lib::gitlab::{approve_with, http, Approved, Auth};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::process::Command;
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::{Arc, Mutex, OnceLock};
use tauri::Url;

const TOKEN: &str = "glpat-test-token";
const PROJECT: &str = "grp/sub/docs";

#[derive(Clone, Debug)]
struct Seen {
    method: String,
    target: String,
    /// プロキシとして受けた要求（GET http://ホスト/パス の形）だったか
    proxied: bool,
    headers: Vec<(String, String)>,
    body: Vec<u8>,
}

// ------------------------------------------------------------------ テスト用リポジトリ

struct Repo {
    dir: PathBuf,
    base: String,
    head: String,
    first: String,
}

/// この PC の git の設定（safe.bareRepository=explicit など）に左右されないよう、テストの git にだけ設定を足す
fn git_env() {
    static ONCE: OnceLock<()> = OnceLock::new();
    ONCE.get_or_init(|| {
        std::env::set_var("GIT_CONFIG_COUNT", "1");
        std::env::set_var("GIT_CONFIG_KEY_0", "safe.bareRepository");
        std::env::set_var("GIT_CONFIG_VALUE_0", "all");
    });
}

fn git(dir: &Path, args: &[&str]) -> Vec<u8> {
    git_env();
    let out = Command::new("git")
        .args(["-c", "user.name=Tester", "-c", "user.email=tester@example.invalid", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false"])
        .args(args)
        .current_dir(dir)
        .output()
        .expect("git を実行できません");
    assert!(out.status.success(), "git {:?}: {}", args, String::from_utf8_lossy(&out.stderr));
    out.stdout
}

fn git_s(dir: &Path, args: &[&str]) -> String {
    String::from_utf8_lossy(&git(dir, args)).trim().to_string()
}

fn write(dir: &Path, rel: &str, bytes: &[u8]) {
    let p = dir.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, bytes).unwrap();
}

fn repo() -> &'static Repo {
    static R: OnceLock<Repo> = OnceLock::new();
    R.get_or_init(|| {
        let dir = std::env::temp_dir().join(format!("emr-gitlab-mock-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        git(&dir, &["init", "-q", "-b", "main"]);
        write(&dir, "README.md", "# 資料\n".as_bytes());
        write(&dir, "docs/a.md", "# 仕様書\n\n第1版\n".as_bytes());
        write(&dir, "docs/old.md", "# 旧名\n\n内容\n".as_bytes());
        // Shift_JIS の文書（「経費精算」）
        write(&dir, "docs/sjis.md", &[0x8C, 0x6F, 0x94, 0xEF, 0x90, 0xB8, 0x8E, 0x5A, 0x0D, 0x0A]);
        write(&dir, "docs/z/b.md", b"b\n");
        write(&dir, "docs/img.png", &[0x89, b'P', b'N', b'G', 0, 0, 0, 0]);
        git(&dir, &["add", "-A"]);
        git(&dir, &["commit", "-q", "-m", "初版"]);
        let first = git_s(&dir, &["rev-parse", "HEAD"]);
        write(&dir, "docs/a.md", "# 仕様書\n\n第2版\n".as_bytes());
        git(&dir, &["commit", "-q", "-am", "第2版"]);
        let base = git_s(&dir, &["rev-parse", "HEAD"]);
        git(&dir, &["checkout", "-q", "-b", "feature/review"]);
        write(&dir, "docs/a.md", "# 仕様書\n\n第3版（レビュー中）\n".as_bytes());
        git(&dir, &["mv", "docs/old.md", "docs/new.md"]);
        write(&dir, "docs/added.md", "# 追加\n".as_bytes());
        git(&dir, &["rm", "-q", "docs/z/b.md"]);
        git(&dir, &["add", "-A"]);
        git(&dir, &["commit", "-q", "-m", "レビュー用の変更"]);
        let head = git_s(&dir, &["rev-parse", "HEAD"]);
        git(&dir, &["checkout", "-q", "main"]);
        Repo { dir, base, head, first }
    })
}

const SQUASH_PROJECT: &str = "grp/squash";

/// feature の変更を main にスカッシュマージし、main でさらに変更したあと、feature に main を取り込んだリポジトリ。
/// noown は main にすべて入っているブランチ
fn squash_repo() -> &'static Repo {
    static R: OnceLock<Repo> = OnceLock::new();
    R.get_or_init(|| {
        let dir = std::env::temp_dir().join(format!("emr-gitlab-squash-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        git(&dir, &["init", "-q", "-b", "main"]);
        let mut lines: Vec<String> = (1..=30).map(|i| format!("{}", i)).collect();
        let mut save = |at: usize, msg: &str| {
            lines[at].push('x');
            write(&dir, "docs/a.md", (lines.join("\n") + "\n").as_bytes());
            git(&dir, &["add", "-A"]);
            git(&dir, &["commit", "-q", "-m", msg]);
        };
        save(0, "初版");
        git(&dir, &["checkout", "-q", "-b", "feature"]);
        save(5, "F1");
        save(10, "F2");
        git(&dir, &["checkout", "-q", "main"]);
        git(&dir, &["merge", "-q", "--squash", "feature"]);
        git(&dir, &["commit", "-q", "-m", "スカッシュ"]);
        save(25, "main の変更");
        git(&dir, &["branch", "noown"]);
        git(&dir, &["checkout", "-q", "feature"]);
        git(&dir, &["merge", "-q", "-m", "main を取り込み", "main"]);
        Repo { dir, base: String::new(), head: String::new(), first: String::new() }
    })
}

// ------------------------------------------------------------------ 偽の GitLab サーバー

struct Server {
    port: u16,
    seen: Arc<Mutex<Vec<Seen>>>,
    /// 同時に処理していた要求の数の最大
    peak: Arc<AtomicUsize>,
}

fn decode(s: &str) -> String {
    let b = s.as_bytes();
    let mut out = Vec::new();
    let mut i = 0;
    while i < b.len() {
        if b[i] == b'%' && i + 2 < b.len() + 0 && i + 2 <= b.len() - 1 {
            out.push(u8::from_str_radix(&s[i + 1..i + 3], 16).unwrap());
            i += 3;
        } else {
            out.push(if b[i] == b'+' { b' ' } else { b[i] });
            i += 1;
        }
    }
    String::from_utf8(out).unwrap()
}

fn json(v: serde_json::Value) -> (u16, Vec<(String, String)>, Vec<u8>) {
    (200, vec![("Content-Type".into(), "application/json".into())], v.to_string().into_bytes())
}

fn status(code: u16) -> (u16, Vec<(String, String)>, Vec<u8>) {
    (code, vec![("Content-Type".into(), "application/json".into())], br#"{"message":"error"}"#.to_vec())
}

fn commit_json(r: &Repo, sha: &str) -> serde_json::Value {
    let line = git_s(&r.dir, &["log", "-1", "--format=%H%x1f%h%x1f%s%x1f%an%x1f%cI%x1f%P", sha]);
    let f: Vec<&str> = line.split('\x1f').collect();
    let parents: Vec<&str> = f.get(5).map(|p| p.split_whitespace().collect()).unwrap_or_default();
    serde_json::json!({"id": f[0], "short_id": f[1], "title": f[2], "author_name": f[3], "committed_date": f[4], "parent_ids": parents})
}

/// ページ分割（偽サーバーは 1 ページ 2 件にして、ページ送りを確かめる）
fn paged(items: Vec<serde_json::Value>, page: usize) -> (u16, Vec<(String, String)>, Vec<u8>) {
    let per = 2;
    let chunk: Vec<_> = items.iter().skip((page - 1) * per).take(per).cloned().collect();
    let next = if page * per < items.len() { (page + 1).to_string() } else { String::new() };
    let (c, mut h, b) = json(serde_json::Value::Array(chunk));
    h.push(("X-Next-Page".into(), next));
    (c, h, b)
}

fn route(old_gitlab: bool, redirect_port: u16, req: &Seen) -> (u16, Vec<(String, String)>, Vec<u8>) {
    let r = repo();
    let url = Url::parse(&format!("http://x{}", req.target)).unwrap();
    let q = |k: &str| url.query_pairs().find(|(a, _)| a == k).map(|(_, v)| v.to_string());
    let page: usize = q("page").and_then(|p| p.parse().ok()).unwrap_or(1);
    let path = url.path().to_string();

    if path == "/oauth/token" {
        let body = String::from_utf8_lossy(&req.body).to_string();
        let form: Vec<(String, String)> = body.split('&').filter_map(|kv| kv.split_once('=').map(|(k, v)| (k.to_string(), decode(v)))).collect();
        let f = |k: &str| form.iter().find(|(a, _)| a == k).map(|(_, v)| v.clone()).unwrap_or_default();
        return match (f("grant_type").as_str(), f("username").as_str(), f("password").as_str()) {
            ("password", "alice", "p@ss word&日本") => json(serde_json::json!({"access_token": "acc-1", "refresh_token": "ref-1", "token_type": "Bearer"})),
            ("refresh_token", _, _) if f("refresh_token") == "ref-1" => json(serde_json::json!({"access_token": "acc-2", "refresh_token": "ref-2"})),
            _ => status(400),
        };
    }
    let authed = req.headers.iter().any(|(k, v)| {
        (k.eq_ignore_ascii_case("private-token") && v == TOKEN) || (k.eq_ignore_ascii_case("authorization") && (v == "Bearer acc-1" || v == "Bearer acc-2"))
    });
    if !authed {
        return status(401);
    }
    let Some(rest) = path.strip_prefix("/api/v4/") else { return status(404) };
    if rest == "version" {
        return json(serde_json::json!({"version": "16.3.8-ee", "revision": "abc"}));
    }
    // 混んでいる GitLab：最初の 1 回は 429（1 秒後にと指示）、次は答える
    if rest == "busy-once" {
        return if BUSY_ONCE.fetch_add(1, Ordering::SeqCst) == 0 {
            (429, vec![("Retry-After".into(), "1".into())], b"{}".to_vec())
        } else {
            json(serde_json::json!({"version": "ok"}))
        };
    }
    // 長く待つよう指示する GitLab
    if rest == "busy-long" {
        return (503, vec![("Retry-After".into(), "600".into())], b"{}".to_vec());
    }
    if rest == "user" {
        return json(serde_json::json!({"username": "alice", "name": "テスト 太郎"}));
    }
    if rest == "projects" {
        // 参加しているプロジェクトだけを返す（membership を付けずに全件を求めたら失敗させる）
        if q("membership").as_deref() != Some("true") || q("simple").as_deref() != Some("true") {
            return status(400);
        }
        let s = q("search").unwrap_or_default();
        let all = [PROJECT, "grp/文書", "other/app"].iter().enumerate().filter(|(_, p)| p.contains(&s));
        return paged(all.map(|(i, p)| serde_json::json!({"id": i + 1, "name": p.rsplit('/').next().unwrap(), "path_with_namespace": p, "web_url": ""})).collect(), page);
    }
    let Some(rest) = rest.strip_prefix("projects/") else { return status(404) };
    let (proj, sub) = rest.split_once('/').unwrap_or((rest, ""));
    let proj = decode(proj);
    if [BIG_PROJECT, BIG_OLD_PROJECT, BIG_DUP_PROJECT, BIG_SAME_TOKEN_PROJECT, BIG_BAD_TOKEN_PROJECT, BIG_NO_PATH_PROJECT].contains(&proj.as_str()) {
        return route_big(&url, sub, &proj);
    }
    if proj == SQUASH_PROJECT && sub == "repository/commits" {
        let r = squash_repo();
        let (rf, p) = (q("ref_name").unwrap_or_default(), q("path").unwrap_or_default());
        let mut a = vec!["log", "--format=%H"];
        if q("first_parent").as_deref() == Some("true") {
            a.push("--first-parent");
        }
        a.extend([rf.as_str(), "--", p.as_str()]);
        return json(serde_json::Value::Array(git_s(&r.dir, &a).lines().map(|s| commit_json(r, s)).collect()));
    }
    match proj.as_str() {
        // 混んでいる GitLab（待つよう 1 秒と指示。送り直しても混んだまま）
        "grp/busy" => return (429, vec![("Retry-After".into(), "1".into())], br#"{"message":"error"}"#.to_vec()),
        // ページ番号を無視して、いつも同じ 100 件を返す（x-next-page も付けない）GitLab
        IGNORE_PAGE_PROJECT if sub == "repository/branches" => {
            return json(serde_json::Value::Array((0..100).map(|i| serde_json::json!({"name": format!("b{:03}", i), "default": i == 0, "commit": {"id": "0"}})).collect()));
        }
        "grp/moved" => {
            return (302, vec![("Location".into(), format!("http://127.0.0.1:{}/api/v4/projects/1", redirect_port))], vec![]);
        }
        PROJECT => {}
        _ => return status(404),
    }
    let segs: Vec<&str> = sub.split('/').collect();
    match segs.as_slice() {
        [""] => json(serde_json::json!({"id": 7, "name": "docs", "path_with_namespace": PROJECT, "default_branch": "main", "web_url": "http://gitlab.invalid/grp/sub/docs"})),
        ["repository", "branches"] => {
            // 実際の GitLab と同じくページに分けて返す（1 ページ 2 件）。search で名前を絞り込む
            let mut all = vec![
                serde_json::json!({"name": "feature/review", "default": false, "commit": {"id": r.head}}),
                serde_json::json!({"name": "main", "default": true, "commit": {"id": r.base}}),
            ];
            for i in 1..=5 {
                all.push(serde_json::json!({"name": format!("release/1.{}", i), "default": false, "commit": {"id": r.base}}));
            }
            let s = q("search").unwrap_or_default();
            all.retain(|b| b["name"].as_str().unwrap().contains(&s));
            paged(all, page)
        }
        ["repository", "tree"] => {
            let rf = q("ref").unwrap_or_default();
            let dir = if proj == BIG_NO_PATH_PROJECT { String::new() } else { q("path").unwrap_or_default() };
            let spec = if dir.is_empty() { rf.clone() } else { format!("{}:{}", rf, dir) };
            // recursive=true はサブフォルダまで（フォルダの行も含める）
            let mut args = vec!["ls-tree"];
            if q("recursive").as_deref() == Some("true") {
                args.extend(["-r", "-t"]);
            }
            args.push(&spec);
            // 無いフォルダは本物の GitLab と同じく 404
            let o = Command::new("git").args(&args).current_dir(&r.dir).output().unwrap();
            if !o.status.success() {
                return status(404);
            }
            let out = String::from_utf8_lossy(&o.stdout).trim().to_string();
            let items = out
                .lines()
                .map(|l| {
                    let (meta, name) = l.split_once('\t').unwrap();
                    let kind = meta.split_whitespace().nth(1).unwrap();
                    let id = meta.split_whitespace().nth(2).unwrap();
                    let p = if dir.is_empty() { name.to_string() } else { format!("{}/{}", dir, name) };
                    let leaf = name.rsplit('/').next().unwrap();
                    serde_json::json!({"id": id, "name": leaf, "type": kind, "path": p, "mode": "100644"})
                })
                .collect();
            paged(items, page)
        }
        ["repository", "commits"] => {
            let rf = q("ref_name").unwrap_or_default();
            let p = q("path").unwrap_or_default();
            let shas = if q("all").as_deref() == Some("true") {
                // すべてのブランチ（path・since・until があれば、そのファイルを変更した、その期間のコミットだけ）
                let mut a = vec!["log".to_string(), "--all".into(), "--date-order".into(), "--format=%H".into()];
                for k in ["since", "until"] {
                    if let Some(v) = q(k).filter(|v| !v.is_empty()) {
                        a.push(format!("--{}={}", k, v));
                    }
                }
                if !p.is_empty() {
                    a.push("--".into());
                    a.push(p.clone());
                }
                git_s(&r.dir, &a.iter().map(|x| x.as_str()).collect::<Vec<_>>())
            } else {
                git_s(&r.dir, &["log", "--format=%H", &rf, "--", &p])
            };
            let items: Vec<_> = shas.lines().map(|s| commit_json(r, s)).collect();
            let (c, mut h, b) = json(serde_json::Value::Array(items));
            h.push(("X-Next-Page".into(), String::new()));
            (c, h, b)
        }
        ["repository", "commits", rf] => {
            let rf = decode(rf);
            match Command::new("git").args(["rev-parse", "--verify", "-q", &format!("{}^{{commit}}", rf)]).current_dir(&r.dir).output() {
                Ok(o) if o.status.success() => json(commit_json(r, String::from_utf8_lossy(&o.stdout).trim())),
                _ => status(404),
            }
        }
        // ファイル取得 API が失敗する GitLab（プロキシの %2F の扱いなど）の代わり：docs/new.md だけ 500 を返す
        ["repository", "files", fp, "raw"] if decode(fp) == "docs/new.md" => status(500),
        ["repository", "blobs", id, "raw"] => match Command::new("git").args(["cat-file", "blob", id]).current_dir(&r.dir).output() {
            Ok(o) if o.status.success() => (200, vec![("Content-Type".into(), "text/plain".into())], o.stdout),
            _ => status(404),
        },
        ["repository", "files", fp, "raw"] => {
            let fp = decode(fp);
            let sha = q("ref").unwrap_or_default();
            let o = Command::new("git").args(["show", &format!("{}:{}", sha, fp)]).current_dir(&r.dir).output().unwrap();
            if o.status.success() {
                (200, vec![("Content-Type".into(), "text/plain".into())], o.stdout)
            } else {
                status(404)
            }
        }
        ["merge_requests"] => json(serde_json::json!([{"iid": 1, "title": "仕様書の第3版", "state": "opened", "source_branch": "feature/review", "target_branch": "main", "author": {"name": "テスト 太郎", "username": "alice"}, "created_at": "2026-11-20T01:02:03Z", "updated_at": "2026-12-01T00:00:00Z", "merged_at": null, "web_url": "http://gitlab.invalid/mr/1"}])),
        ["merge_requests", "1"] => json(serde_json::json!({"iid": 1, "title": "仕様書の第3版", "state": "opened", "source_branch": "feature/review", "target_branch": "main", "author": {"name": "テスト 太郎", "username": "alice"}, "diff_refs": {"base_sha": r.base, "head_sha": r.head, "start_sha": r.base}})),
        ["merge_requests", "2"] => json(serde_json::json!({"iid": 2, "title": "準備中", "diff_refs": null})),
        // 差分の計算でサーバーが失敗する MR（大きすぎる差分など）
        ["merge_requests", "3"] => json(serde_json::json!({"iid": 3, "title": "大きな変更", "state": "opened", "diff_refs": {"base_sha": r.base, "head_sha": r.head, "start_sha": r.base}})),
        ["merge_requests", "3", _] => status(500),
        // GitLab の差分の上限を超えた MR：changes_count が "1000+" で、/diffs は途中まで（次のページの見出しも無い）
        ["merge_requests", "4"] => json(serde_json::json!({"iid": 4, "title": "とても大きな変更", "state": "opened", "changes_count": "1000+", "diff_refs": {"base_sha": r.base, "head_sha": r.head, "start_sha": r.base}})),
        ["merge_requests", "4", "diffs"] => json(serde_json::Value::Array(mr_items(r).into_iter().take(1).collect())),
        ["repository", "compare"] => {
            if q("from").as_deref() != Some(r.base.as_str()) || q("to").as_deref() != Some(r.head.as_str()) || q("straight").as_deref() != Some("true") {
                return status(400);
            }
            json(serde_json::json!({"diffs": mr_items(r)}))
        }
        // MR のコメント（2 件ずつのページ送り）。GitLab の自動のメモ・返信・解決済み・行のないコメントを含む
        ["merge_requests", "1", "discussions"] => {
            let note = |id: u64, body: &str, system: bool, pos: serde_json::Value| {
                serde_json::json!({"id": id, "body": body, "author": {"name": "レビュー 花子", "username": "hanako"}, "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-01T00:00:00Z", "system": system, "resolvable": !pos.is_null(), "resolved": id == 20, "position": pos})
            };
            let at = |old: Option<u64>, new: Option<u64>| serde_json::json!({"old_path": "docs/a.md", "new_path": "docs/a.md", "old_line": old, "new_line": new, "head_sha": r.head, "position_type": "text"});
            paged(
                vec![
                    serde_json::json!({"id": "d1", "notes": [note(10, "第3版の根拠は？", false, at(None, Some(1))), note(11, "議事録に追記しました", false, serde_json::Value::Null)]}),
                    serde_json::json!({"id": "d2", "notes": [note(20, "旧版の表現", false, at(Some(1), None))]}),
                    serde_json::json!({"id": "d3", "notes": [note(30, "added 1 commit", true, serde_json::Value::Null)]}),
                    serde_json::json!({"id": "d4", "notes": [note(40, "全体的に OK です", false, serde_json::Value::Null)]}),
                ],
                page,
            )
        }
        ["merge_requests", "1", which] if (*which == "diffs" && !old_gitlab) || (*which == "changes" && old_gitlab) => {
            let items = mr_items(r);
            if old_gitlab {
                json(serde_json::json!({"iid": 1, "changes": items}))
            } else {
                paged(items, page)
            }
        }
        _ => status(404),
    }
}

/// base → head で変わったファイル（GitLab の差分の形）
fn mr_items(r: &Repo) -> Vec<serde_json::Value> {
    git_s(&r.dir, &["diff", "--name-status", "-M", &r.base, &r.head])
        .lines()
        .map(|l| {
            let f: Vec<&str> = l.split('\t').collect();
            let st = f[0];
            let (old, new) = if f.len() == 3 { (f[1], f[2]) } else { (f[1], f[1]) };
            serde_json::json!({"old_path": old, "new_path": new, "new_file": st == "A", "deleted_file": st == "D", "renamed_file": st.starts_with('R'), "diff": "@@ -1 +1 @@"})
        })
        .collect()
}

// ------------------------------------------------------------------ 大きなプロジェクト（1 万件を超える変更）

/// 1 万件を超える変更を持つプロジェクト。GitLab の差分の上限（1000 件）を超え、ファイル一覧も 1 万件を超える
const BIG_PROJECT: &str = "grp/big";
/// 同じリポジトリを、位置で次のページを指す方式（keyset）に対応していない古い GitLab として返す
const BIG_OLD_PROJECT: &str = "grp/big-old";
/// 同じリポジトリを、keyset の次のページでも同じ一覧を返す GitLab（不具合 gitlab-org/gitlab#351443 の再現）として返す
const BIG_DUP_PROJECT: &str = "grp/big-dup";
/// keyset の次のページの位置が、いつも同じ値を指す GitLab
const BIG_SAME_TOKEN_PROJECT: &str = "grp/big-same-token";
/// keyset の位置の指定（page_token）を受け付けず 400 を返す GitLab
const BIG_BAD_TOKEN_PROJECT: &str = "grp/big-bad-token";
/// フォルダの一覧でフォルダの指定（path）を無視して、いつも先頭の一覧を返す GitLab
const BIG_NO_PATH_PROJECT: &str = "grp/big-no-path";
/// ページ番号を無視して同じページを返す GitLab（ブランチの一覧）
const IGNORE_PAGE_PROJECT: &str = "grp/ignore-page";
/// 一度も変わらないフォルダ archive/ のファイル数（中身の変わらないフォルダは読まないことを確かめる）
const BIG_ARCHIVE: usize = 20_000;
/// 変更前のファイル数
const BIG_FILES: usize = 12_000;
/// 変更：0..11000、削除：11000..11300、名前変更（中身そのまま）：11300..11500、追加：500 件
const BIG_MODIFIED: usize = 11_000;
const BIG_DELETED: usize = 300;
const BIG_RENAMED: usize = 200;
const BIG_ADDED: usize = 500;

struct Big {
    dir: PathBuf,
    base: String,
    head: String,
    /// ls-tree の結果（同じ要求に何度も git を起動しないよう覚えておく）
    trees: Mutex<std::collections::HashMap<String, Arc<Vec<serde_json::Value>>>>,
}

fn big_path(i: usize) -> String {
    format!("docs/d{:02}/f{:05}.md", i / 500, i)
}

/// fast-import の「ファイルを置く」命令
fn fi_put(st: &mut Vec<u8>, path: &str, content: &str) {
    st.extend_from_slice(format!("M 100644 inline {}\ndata {}\n", path, content.len()).as_bytes());
    st.extend_from_slice(content.as_bytes());
    st.push(b'\n');
}

/// 大きなプロジェクトの code/ に置く、Markdown 以外のファイル（言語ごとの色分けの確認用）。
/// (パス, 変更前, 変更後)。すべて変更されたファイルとして MR !5 に並ぶ
fn big_code() -> Vec<(&'static str, &'static str, &'static str)> {
    vec![
        (
            "code/python/report.py",
            "#!/usr/bin/env python3\n\"\"\"経費の集計\"\"\"\nimport csv\n\n\ndef total(rows):\n    s = 0\n    for r in rows:\n        s += int(r[\"amount\"])\n    return s\n\n\nif __name__ == \"__main__\":\n    with open(\"expense.csv\", encoding=\"utf-8\") as f:\n        print(total(csv.DictReader(f)))\n",
            "#!/usr/bin/env python3\n\"\"\"経費の集計（部門ごと）\"\"\"\nimport csv\nfrom collections import defaultdict\n\n\ndef total(rows, by=\"dept\"):\n    s = defaultdict(int)\n    for r in rows:\n        s[r[by]] += int(r[\"amount\"])  # 部門ごとに足す\n    return dict(s)\n\n\nclass Report:\n    def __init__(self, path: str) -> None:\n        self.path = path\n\n\nif __name__ == \"__main__\":\n    with open(\"expense.csv\", encoding=\"utf-8\") as f:\n        print(total(csv.DictReader(f)))\n",
        ),
        (
            "code/cpp/calc.h",
            "#pragma once\n#include <vector>\n\nint total(const std::vector<int>& v);\n",
            "#pragma once\n#include <vector>\n#include <string>\n\nnamespace keihi {\nint total(const std::vector<int>& v);\nstd::string format(int yen);\n}  // namespace keihi\n",
        ),
        (
            "code/cpp/calc.cpp",
            "#include \"calc.h\"\n\nint total(const std::vector<int>& v) {\n    int s = 0;\n    for (int x : v) s += x;\n    return s;\n}\n",
            "#include \"calc.h\"\n#include <numeric>\n\nnamespace keihi {\nint total(const std::vector<int>& v) {\n    // 合計（空なら 0）\n    return std::accumulate(v.begin(), v.end(), 0);\n}\n\nstd::string format(int yen) {\n    return std::to_string(yen) + \" 円\";\n}\n}  // namespace keihi\n",
        ),
        (
            "code/scripts/build.sh",
            "#!/bin/sh\nset -e\ncd \"$(dirname \"$0\")/..\"\nmake all\necho done\n",
            "#!/bin/bash\nset -euo pipefail\ncd \"$(dirname \"$0\")/..\"\nfor t in all test; do\n  make \"$t\"  # 順に作る\ndone\necho \"done: $(date +%F)\"\n",
        ),
        (
            "code/scripts/deploy.ps1",
            "param([string]$Target = 'staging')\nWrite-Host \"Deploy to $Target\"\nCopy-Item .\\dist\\* \\\\server\\share\\$Target -Recurse\n",
            "param(\n    [ValidateSet('staging', 'production')]\n    [string]$Target = 'staging'\n)\n$ErrorActionPreference = 'Stop'\n# 配置先へコピー\nWrite-Host \"Deploy to $Target\"\nGet-ChildItem .\\dist | ForEach-Object { Copy-Item $_.FullName \"\\\\server\\share\\$Target\" -Recurse -Force }\n",
        ),
        (
            "code/scripts/setup.bat",
            "@echo off\nset APP=keihi\necho Setup %APP%\ncall npm install\n",
            "@echo off\nsetlocal\nrem 初期設定\nset APP=keihi\nif not exist node_modules (\n  call npm install\n)\necho Setup %APP% done\nendlocal\n",
        ),
        (
            "code/config/app.yaml",
            "app:\n  name: keihi\n  port: 8080\n",
            "app:\n  name: keihi\n  port: 8443\n  tls: true  # 社内証明書\n",
        ),
        (
            "code/config/settings.toml",
            "[approval]\ndays = 3\n",
            "[approval]\ndays = 5\nnotify = [\"manager\", \"accounting\"]\n",
        ),
        (
            "code/config/app.ini",
            "[db]\nhost=localhost\nport=5432\n",
            "; 本番は環境変数で上書き\n[db]\nhost=db.internal\nport=5432\n",
        ),
        ("code/web/app.js", "function total(a) {\n  return a.reduce((s, x) => s + x, 0);\n}\n", "export function total(a) {\n  // 空なら 0\n  return a.reduce((s, x) => s + x, 0);\n}\nconst yen = (n) => `${n} 円`;\n"),
        ("code/web/api.ts", "export interface Item { id: number }\n", "export interface Item {\n  id: number;\n  name?: string;\n}\nexport type Status = 'draft' | 'done';\n"),
        ("code/web/index.html", "<!DOCTYPE html>\n<html>\n<body>\n<h1>経費</h1>\n</body>\n</html>\n", "<!DOCTYPE html>\n<html lang=\"ja\">\n<body>\n<h1 class=\"title\">経費精算</h1>\n<script src=\"app.js\"></script>\n</body>\n</html>\n"),
        ("code/web/style.css", "h1 { color: black; }\n", "h1.title {\n  color: #0050a0;\n  font-weight: bold;\n}\n"),
        ("code/java/Report.java", "public class Report {\n    int total;\n}\n", "package keihi;\n\npublic class Report {\n    private int total;\n    public int getTotal() { return total; }\n}\n"),
        ("code/csharp/Report.cs", "class Report { }\n", "namespace Keihi;\n\npublic sealed class Report\n{\n    public int Total { get; init; }\n}\n"),
        ("code/go/main.go", "package main\n\nfunc main() {}\n", "package main\n\nimport \"fmt\"\n\nfunc main() {\n\tfmt.Println(\"経費\")\n}\n"),
        ("code/rust/lib.rs", "pub fn total(v: &[i32]) -> i32 { v.iter().sum() }\n", "/// 合計\npub fn total(v: &[i32]) -> i64 {\n    v.iter().map(|&x| x as i64).sum()\n}\n"),
        ("code/c/util.c", "#include <stdio.h>\nint main(void) { return 0; }\n", "#include <stdio.h>\n/* 表示 */\nint main(void) {\n    printf(\"%d\\n\", 42);\n    return 0;\n}\n"),
        ("code/vb/Module1.vb", "Module Module1\nEnd Module\n", "Module Module1\n    ' 起動\n    Sub Main()\n        Console.WriteLine(\"経費\")\n    End Sub\nEnd Module\n"),
        ("code/sql/schema.sql", "CREATE TABLE expense (id INT);\n", "-- 経費\nCREATE TABLE expense (\n  id INT PRIMARY KEY,\n  amount INT NOT NULL\n);\nSELECT dept, SUM(amount) FROM expense GROUP BY dept;\n"),
        ("code/data/sample.json", "{\"name\": \"keihi\"}\n", "{\n  \"name\": \"keihi\",\n  \"version\": 2,\n  \"tags\": [\"a\", \"b\"]\n}\n"),
        ("code/data/layout.xml", "<root/>\n", "<?xml version=\"1.0\"?>\n<root>\n  <item id=\"1\">経費</item>\n</root>\n"),
        ("code/build/Makefile", "all:\n\tcc util.c\n", "CC ?= cc\nall: util\nutil: util.c\n\t$(CC) -O2 -o $@ $<\n"),
        ("code/build/Dockerfile", "FROM alpine\n", "FROM alpine:3.20\nRUN apk add --no-cache git\nCMD [\"sh\"]\n"),
        ("code/build/CMakeLists.txt", "project(keihi)\n", "cmake_minimum_required(VERSION 3.20)\nproject(keihi CXX)\nadd_executable(calc cpp/calc.cpp)\n"),
        ("code/scripts/tool.pl", "print \"hi\\n\";\n", "use strict;\n# 表示\nmy $n = 42;\nprint \"n=$n\\n\";\n"),
        ("code/scripts/task.rb", "puts 'hi'\n", "# 表示\ndef total(a) = a.sum\nputs total([1, 2])\n"),
        ("code/scripts/run.lua", "print('hi')\n", "-- 表示\nlocal n = 42\nprint('n=' .. n)\n"),
        ("code/patch/fix.diff", "--- a/x\n+++ b/x\n@@ -1 +1 @@\n-a\n+b\n", "--- a/x\n+++ b/x\n@@ -1,2 +1,2 @@\n-a\n+b\n c\n"),
        ("code/notes/readme.txt", "経費のメモ\n", "経費のメモ（第2版）\n承認は 5 日以内\n"),
    ]
}

fn big() -> &'static Big {
    static B: OnceLock<Big> = OnceLock::new();
    git_env();
    B.get_or_init(|| {
        let dir = std::env::temp_dir().join(format!("emr-gitlab-big-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        git(&dir, &["init", "-q", "--bare"]);
        // git fast-import で、ファイルを書き出さずに 2 つのコミットを作る
        let v1 = |i: usize| format!("# 資料 {}\n\n第1版\n", i);
        let mut st: Vec<u8> = Vec::new();
        st.extend_from_slice(b"commit refs/heads/main\ncommitter Tester <tester@example.invalid> 1700000000 +0900\ndata 4\nbase\n");
        for i in 0..BIG_FILES {
            fi_put(&mut st, &big_path(i), &v1(i));
        }
        for i in 0..BIG_ARCHIVE {
            fi_put(&mut st, &format!("archive/a{:02}/x{:05}.md", i / 1000, i), &format!("# 保管 {}
", i));
        }
        for (path, before, _) in big_code() {
            fi_put(&mut st, path, before);
        }
        st.extend_from_slice(b"\ncommit refs/heads/main\ncommitter Tester <tester@example.invalid> 1700000100 +0900\ndata 4\nhead\n");
        for (path, _, after) in big_code() {
            fi_put(&mut st, path, after);
        }
        for i in 0..BIG_MODIFIED {
            fi_put(&mut st, &big_path(i), &format!("# 資料 {}\n\n第2版（変更）\n", i));
        }
        for i in BIG_MODIFIED..BIG_MODIFIED + BIG_DELETED + BIG_RENAMED {
            st.extend_from_slice(format!("D {}\n", big_path(i)).as_bytes());
        }
        for i in BIG_MODIFIED + BIG_DELETED..BIG_MODIFIED + BIG_DELETED + BIG_RENAMED {
            fi_put(&mut st, &format!("moved/f{:05}.md", i), &v1(i));
        }
        for j in 0..BIG_ADDED {
            fi_put(&mut st, &format!("new/n{:04}.md", j), &format!("# 追加 {}\n", j));
        }
        st.push(b'\n');
        let mut child = Command::new("git").args(["fast-import", "--quiet"]).current_dir(&dir).stdin(std::process::Stdio::piped()).spawn().expect("git fast-import");
        child.stdin.take().unwrap().write_all(&st).unwrap();
        assert!(child.wait().unwrap().success(), "git fast-import に失敗しました");
        let base = git_s(&dir, &["rev-parse", "main~1"]);
        let head = git_s(&dir, &["rev-parse", "main"]);
        Big { dir, base, head, trees: Mutex::default() }
    })
}

/// 本物の GitLab と同じページ分割（per_page は 100 まで、x-next-page で次を知らせる）。
/// 1 万件を超える一覧では、GitLab と同じく全体の件数（x-total・x-total-pages）を返さない
fn paged_like_gitlab(items: &[serde_json::Value], page: usize, per_page: Option<usize>) -> (u16, Vec<(String, String)>, Vec<u8>) {
    let per = per_page.unwrap_or(20).clamp(1, 100);
    let chunk: Vec<_> = items.iter().skip((page - 1) * per).take(per).cloned().collect();
    let next = if page * per < items.len() { (page + 1).to_string() } else { String::new() };
    let (c, mut h, b) = json(serde_json::Value::Array(chunk));
    h.push(("X-Next-Page".into(), next));
    h.push(("X-Per-Page".into(), per.to_string()));
    if items.len() <= 10_000 {
        h.push(("X-Total".into(), items.len().to_string()));
        h.push(("X-Total-Pages".into(), items.len().div_ceil(per).to_string()));
    }
    (c, h, b)
}

fn route_big(url: &Url, sub: &str, proj: &str) -> (u16, Vec<(String, String)>, Vec<u8>) {
    let (old, dup) = (proj == BIG_OLD_PROJECT, proj == BIG_DUP_PROJECT);
    let b = big();
    let q = |k: &str| url.query_pairs().find(|(a, _)| a == k).map(|(_, v)| v.to_string());
    let page: usize = q("page").and_then(|p| p.parse().ok()).unwrap_or(1);
    let per_page: Option<usize> = q("per_page").and_then(|p| p.parse().ok());
    let segs: Vec<&str> = sub.split('/').collect();
    match segs.as_slice() {
        // 画面から開くとき（manual_server）に使う：プロジェクト・ブランチ・MR の一覧
        [""] => json(serde_json::json!({"id": 8, "name": "big", "path_with_namespace": proj, "default_branch": "main", "web_url": "http://gitlab.invalid/grp/big"})),
        ["repository", "branches"] => json(serde_json::json!([{"name": "main", "default": true, "commit": {"id": b.head}}])),
        ["repository", "commits", rf] => {
            let rf = decode(rf);
            let o = Command::new("git").args(["log", "-1", "--format=%H%x1f%h%x1f%s%x1f%an%x1f%cI%x1f%P", &rf]).current_dir(&b.dir).output().unwrap();
            if !o.status.success() {
                return status(404);
            }
            let line = String::from_utf8_lossy(&o.stdout).trim().to_string();
            let f: Vec<&str> = line.split('\x1f').collect();
            let parents: Vec<&str> = f.get(5).map(|p| p.split_whitespace().collect()).unwrap_or_default();
            json(serde_json::json!({"id": f[0], "short_id": f[1], "title": f[2], "author_name": f[3], "committed_date": f[4], "parent_ids": parents}))
        }
        // ファイルを変更したコミット（左右を個別に指定・ファイルの履歴で使う）
        ["repository", "commits"] => {
            let rf = q("ref_name").unwrap_or_default();
            let mut args = vec!["log".to_string(), "--format=%H%x1f%h%x1f%s%x1f%an%x1f%cI%x1f%P".to_string(), rf];
            if let Some(p) = q("path") {
                args.extend(["--".to_string(), p]);
            }
            let o = Command::new("git").args(&args).current_dir(&b.dir).output().unwrap();
            if !o.status.success() {
                return status(404);
            }
            let list: Vec<_> = String::from_utf8_lossy(&o.stdout)
                .lines()
                .map(|l| {
                    let f: Vec<&str> = l.split('').collect();
                    serde_json::json!({"id": f[0], "short_id": f[1], "title": f[2], "author_name": f[3], "committed_date": f[4], "parent_ids": f.get(5).map(|p| p.split_whitespace().collect::<Vec<_>>()).unwrap_or_default()})
                })
                .collect();
            let (c, mut h, body) = json(serde_json::Value::Array(list));
            h.push(("X-Next-Page".into(), String::new()));
            (c, h, body)
        }
        ["merge_requests"] => json(serde_json::json!([{"iid": 5, "title": "1 万件を超える変更", "state": "opened", "source_branch": "feature/big", "target_branch": "main", "author": {"name": "テスト 太郎", "username": "alice"}, "created_at": "2026-12-01T00:00:00Z", "updated_at": "2026-12-08T00:00:00Z", "merged_at": null, "web_url": "http://gitlab.invalid/mr/5"}])),
        ["merge_requests", "5"] => json(serde_json::json!({"iid": 5, "title": "1 万件を超える変更", "state": "opened", "changes_count": "1000+", "diff_refs": {"base_sha": b.base, "head_sha": b.head, "start_sha": b.base}})),
        // 差分は GitLab の上限（1000 ファイル）で打ち切る
        ["merge_requests", "5", "diffs"] => {
            let items: Vec<_> = (0..1000).map(|i| serde_json::json!({"old_path": big_path(i), "new_path": big_path(i), "new_file": false, "deleted_file": false, "renamed_file": false, "diff": "@@ -1 +1 @@"})).collect();
            paged_like_gitlab(&items, page, per_page)
        }
        ["repository", "tree"] => {
            let rf = q("ref").unwrap_or_default();
            let dir = if proj == BIG_NO_PATH_PROJECT { String::new() } else { q("path").unwrap_or_default() };
            let rec = q("recursive").as_deref() == Some("true");
            let key = format!("{}|{}|{}", rf, dir, rec);
            let cached = b.trees.lock().unwrap().get(&key).cloned();
            let items = match cached {
                Some(v) => v,
                None => {
                    let spec = if dir.is_empty() { rf.clone() } else { format!("{}:{}", rf, dir) };
                    let mut args = vec!["ls-tree"];
                    if rec {
                        args.extend(["-r", "-t"]);
                    }
                    args.push(&spec);
                    let o = Command::new("git").args(&args).current_dir(&b.dir).output().unwrap();
                    if !o.status.success() {
                        return status(404);
                    }
                    let v: Vec<_> = String::from_utf8_lossy(&o.stdout)
                        .lines()
                        .map(|l| {
                            let (meta, name) = l.split_once('\t').unwrap();
                            let mut m = meta.split_whitespace();
                            let (kind, id) = (m.nth(1).unwrap(), m.next().unwrap());
                            let p = if dir.is_empty() { name.to_string() } else { format!("{}/{}", dir, name) };
                            serde_json::json!({"id": id, "name": name.rsplit('/').next().unwrap(), "type": kind, "path": p, "mode": "100644"})
                        })
                        .collect();
                    let v = Arc::new(v);
                    b.trees.lock().unwrap().insert(key, v.clone());
                    v
                }
            };
            // 位置で次のページを指す方式（keyset）。次のページは Link ヘッダーの page_token で知らせる（古い GitLab は無視してページ番号で返す）
            if !old && q("pagination").as_deref() == Some("keyset") {
                let per = per_page.unwrap_or(20).clamp(1, 100);
                if proj == BIG_BAD_TOKEN_PROJECT && q("page_token").is_some() {
                    return status(400);
                }
                let from: usize = q("page_token").and_then(|t| t.strip_prefix('i').and_then(|n| n.parse().ok())).unwrap_or(0);
                // 不具合のある GitLab：位置を無視して、いつも最初のページを返す（次のページの位置だけは進む）
                let chunk: Vec<_> = items.iter().skip(if dup { 0 } else { from }).take(per).cloned().collect();
                let (c, mut h, body) = json(serde_json::Value::Array(chunk));
                if from + per < items.len() {
                    let mut next = url.clone();
                    let kept: Vec<(String, String)> = url.query_pairs().filter(|(k, _)| k != "page_token").map(|(k, v)| (k.to_string(), v.to_string())).collect();
                    let tok = if proj == BIG_SAME_TOKEN_PROJECT { "i100".to_string() } else { format!("i{}", from + per) };
                    next.query_pairs_mut().clear().extend_pairs(kept).append_pair("page_token", &tok);
                    h.push(("Link".into(), format!("<{}>; rel=\"next\"", next)));
                }
                return (c, h, body);
            }
            paged_like_gitlab(&items, page, per_page)
        }
        ["repository", "files", fp, "raw"] => {
            let o = Command::new("git").args(["show", &format!("{}:{}", q("ref").unwrap_or_default(), decode(fp))]).current_dir(&b.dir).output().unwrap();
            if o.status.success() {
                (200, vec![("Content-Type".into(), "text/plain".into())], o.stdout)
            } else {
                status(404)
            }
        }
        _ => status(404),
    }
}

fn read_request(s: &mut TcpStream) -> Option<Seen> {
    let mut rd = BufReader::new(s.try_clone().ok()?);
    let mut line = String::new();
    rd.read_line(&mut line).ok()?;
    let mut parts = line.split_whitespace();
    let method = parts.next()?.to_string();
    let raw = parts.next()?.to_string();
    // プロキシとして受けたときは、URL の先頭（http://ホスト:ポート）を外してパスだけにする
    let proxied = raw.starts_with("http://");
    let target = if proxied { raw.splitn(4, '/').nth(3).map(|p| format!("/{p}")).unwrap_or_else(|| "/".into()) } else { raw };
    let mut headers = Vec::new();
    loop {
        let mut h = String::new();
        rd.read_line(&mut h).ok()?;
        let h = h.trim_end();
        if h.is_empty() {
            break;
        }
        if let Some((k, v)) = h.split_once(':') {
            headers.push((k.trim().to_string(), v.trim().to_string()));
        }
    }
    let len: usize = headers.iter().find(|(k, _)| k.eq_ignore_ascii_case("content-length")).and_then(|(_, v)| v.parse().ok()).unwrap_or(0);
    let mut body = vec![0u8; len];
    rd.read_exact(&mut body).ok()?;
    Some(Seen { method, target, proxied, headers, body })
}

/// 手動確認用：フォルダの一覧の応答を遅らせる（ミリ秒。遅い GitLab で［中止］の効き方を見る）
static TREE_DELAY_MS: std::sync::atomic::AtomicU64 = std::sync::atomic::AtomicU64::new(0);
/// busy-once に答えた回数
static BUSY_ONCE: AtomicUsize = AtomicUsize::new(0);

fn start(old_gitlab: bool, redirect_port: u16) -> Server {
    start_with(TcpListener::bind("127.0.0.1:0").unwrap(), old_gitlab, redirect_port)
}

fn start_on(port: u16, old_gitlab: bool) -> Server {
    start_with(TcpListener::bind(("127.0.0.1", port)).unwrap(), old_gitlab, 0)
}

fn start_with(l: TcpListener, old_gitlab: bool, redirect_port: u16) -> Server {
    // エラーログはテスト用の場所へ（ユーザーのデータフォルダに書かない）
    emr_lib::applog::use_dir(std::env::temp_dir().join(format!("emr-gitlab-mock-log-{}", std::process::id())));
    no_disk_cache();
    git_env();
    let port = l.local_addr().unwrap().port();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let seen2 = seen.clone();
    let peak = Arc::new(AtomicUsize::new(0));
    let (peak2, busy) = (peak.clone(), Arc::new(AtomicUsize::new(0)));
    std::thread::spawn(move || {
        for s in l.incoming() {
            let Ok(mut s) = s else { continue };
            let seen3 = seen2.clone();
            let (peak3, busy3) = (peak2.clone(), busy.clone());
            // 本物の GitLab と同じく複数の接続を同時に処理する（1 接続で複数の要求 keep-alive にも答える）
            std::thread::spawn(move || {
                while let Some(req) = read_request(&mut s) {
                    seen3.lock().unwrap().push(req.clone());
                    let now = busy3.fetch_add(1, Ordering::SeqCst) + 1;
                    peak3.fetch_max(now, Ordering::SeqCst);
                    // 同時に取っていれば分かるよう、ページ番号で取る一覧は少し遅らせる
                    if req.target.contains("big-dup") && req.target.contains("&page=") {
                        std::thread::sleep(std::time::Duration::from_millis(20));
                    }
                    let delay = TREE_DELAY_MS.load(Ordering::Relaxed);
                    if delay > 0 && req.target.contains("repository/tree") {
                        std::thread::sleep(std::time::Duration::from_millis(delay));
                    }
                    let (code, headers, body) = route(old_gitlab, redirect_port, &req);
                    busy3.fetch_sub(1, Ordering::SeqCst);
                    let mut resp = format!("HTTP/1.1 {} X\r\nContent-Length: {}\r\n", code, body.len());
                    for (k, v) in headers {
                        resp.push_str(&format!("{}: {}\r\n", k, v));
                    }
                    resp.push_str("\r\n");
                    if s.write_all(resp.as_bytes()).and_then(|_| s.write_all(&body)).is_err() {
                        break;
                    }
                }
            });
        }
    });
    Server { port, seen, peak }
}

/// 接続されたら数えるだけのサーバー（転送先・承認していない接続先の代わり）
fn counter() -> (u16, Arc<AtomicUsize>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    let n = Arc::new(AtomicUsize::new(0));
    let n2 = n.clone();
    std::thread::spawn(move || {
        for s in l.incoming() {
            n2.fetch_add(1, Ordering::SeqCst);
            drop(s);
        }
    });
    (port, n)
}

/// ディスクのキャッシュは使わない（要求の回数を数えるテストがあるため。キャッシュそのものは diskcache.rs のテストで確かめる）。
/// 念のため保存先もユーザーのデータフォルダではなく一時フォルダに
fn no_disk_cache() {
    emr_lib::gitlab::diskcache::use_dir(std::env::temp_dir().join(format!("emr-gitlab-mock-cache-{}", std::process::id())));
    emr_lib::gitlab::diskcache::apply_settings(&serde_json::json!({ "gitlabCache": false }));
}

fn approved(port: u16) -> Approved {
    approve_with(&format!("http://127.0.0.1:{}", port), |_| true).unwrap().unwrap()
}

fn client(port: u16) -> Client {
    // ログと覚えた経路は、ユーザーのデータフォルダではなく一時フォルダへ
    let tmp = std::env::temp_dir().join(format!("emr-gitlab-mock-log-{}", std::process::id()));
    let _ = std::fs::create_dir_all(&tmp);
    emr_lib::applog::use_dir(tmp.clone());
    http::use_route_file(tmp.join("gitlab-route.json"));
    // プロキシの判定は「この PC では見つからない（仮の直接）」に固定する。
    // 社内の自動構成スクリプトがある PC でも、結果が変わらないように
    http::fake_proxy_detection(Some((None, false)));
    no_disk_cache();
    Client::new(approved(port), Auth::Token(TOKEN.into()))
}

// ------------------------------------------------------------------ テスト

#[test]
fn no_request_without_approval() {
    let srv = start(false, 0);
    let asked = AtomicUsize::new(0);
    let r = approve_with(&format!("http://127.0.0.1:{}", srv.port), |m| {
        asked.fetch_add(1, Ordering::SeqCst);
        assert!(m.contains(&format!("127.0.0.1:{}", srv.port)), "承認ダイアログに接続先が表示されていません");
        false
    })
    .unwrap();
    assert!(r.is_none(), "拒否したのに承認扱いになっています");
    assert_eq!(asked.load(Ordering::SeqCst), 1);
    std::thread::sleep(std::time::Duration::from_millis(100));
    assert!(srv.seen.lock().unwrap().is_empty(), "承認していないのに通信しました");
}

#[test]
fn only_approved_host_is_contacted() {
    let srv = start(false, 0);
    let (other, hits) = counter();
    let a = approved(srv.port);
    for url in [
        format!("http://127.0.0.1:{}/api/v4/version", other),
        format!("http://localhost:{}/api/v4/version", srv.port),
        format!("https://127.0.0.1:{}/api/v4/version", srv.port),
        format!("http://user:pw@127.0.0.1:{}/api/v4/version", srv.port),
    ] {
        let u = Url::parse(&url).unwrap();
        assert!(http::send(&a, "GET", &u, &[], None).is_err(), "{url} へ送れてしまいました");
    }
    // GET に本文を付けない・GET/POST 以外は送らない
    let ok = Url::parse(&format!("http://127.0.0.1:{}/api/v4/version", srv.port)).unwrap();
    assert!(http::send(&a, "GET", &ok, &[], Some(b"secret")).is_err());
    assert!(http::send(&a, "PUT", &ok, &[], None).is_err());
    assert!(http::send(&a, "DELETE", &ok, &[], None).is_err());
    std::thread::sleep(std::time::Duration::from_millis(100));
    assert_eq!(hits.load(Ordering::SeqCst), 0, "承認していない接続先に接続しました");
    assert!(srv.seen.lock().unwrap().is_empty());
}

#[test]
fn redirects_are_not_followed() {
    let (other, hits) = counter();
    let srv = start(false, other);
    let e = client(srv.port).project("grp/moved").unwrap_err();
    assert!(e.message.contains("転送"), "{}", e.message);
    std::thread::sleep(std::time::Duration::from_millis(100));
    assert_eq!(hits.load(Ordering::SeqCst), 0, "転送先に接続しました");
}

/// GitLab が混んでいる（429・503）と答えたら、指示された時間だけ待って送り直す。
/// 長く待つよう指示されたら待たずに知らせ、その間はほかの要求も送らない
#[test]
fn busy_gitlab_is_waited_for() {
    let srv = start(false, 0);
    let c = client(srv.port);
    let t0 = std::time::Instant::now();
    let v: api::Version = c.get_json("/api/v4/busy-once").unwrap();
    assert_eq!(v.version, "ok");
    assert!(t0.elapsed() >= std::time::Duration::from_millis(900), "指示された 1 秒を待たずに送り直しました");
    assert_eq!(BUSY_ONCE.load(Ordering::SeqCst), 2);

    let e = c.version().map(|_| ()).and_then(|_| c.get("/api/v4/busy-long").map(|_| ())).unwrap_err();
    assert!(e.message.contains("混んでいます") && e.message.contains("600"), "{}", e.message);
    let sent = srv.seen.lock().unwrap().len();
    // 止めている間は、ほかの要求も送らずに知らせる
    let e = client(srv.port).version().unwrap_err();
    assert!(e.message.contains("混んでいます"), "{}", e.message);
    assert_eq!(srv.seen.lock().unwrap().len(), sent, "止めている間に送りました");
}

/// ［このブランチのみ］：スカッシュマージのあとに main を取り込んでいても、main の変更は出さず、ブランチの変更だけを 1 回の要求で求める
#[test]
fn own_history_leaves_out_the_base_branch() {
    let srv = start(false, 0);
    let c = client(srv.port);
    let titles = |r: &str, base: Option<&str>| -> Vec<String> { c.file_commits(SQUASH_PROJECT, r, "docs/a.md", 1, base).unwrap().commits.into_iter().map(|c| c.title).collect() };
    // 絞り込まないと、main の変更が並び、ブランチの元の変更は消える
    let all = titles("feature", None);
    assert!(all.contains(&"main の変更".to_string()) && all.contains(&"スカッシュ".to_string()), "{all:?}");

    let n = srv.seen.lock().unwrap().len();
    assert_eq!(titles("feature", Some("main")), vec!["main を取り込み", "F2", "F1"]);
    {
        let seen = srv.seen.lock().unwrap();
        assert_eq!(seen.len(), n + 1, "要求は 1 回だけ");
        let t = &seen.last().unwrap().target;
        assert!(t.contains("ref_name=main..feature&") && t.contains("first_parent=true"), "{t}");
    }
    // main にすべて入っているブランチは 0 件
    assert!(titles("noown", Some("main")).is_empty());
    // 基準のブランチそのものは絞り込まない
    assert_eq!(titles("main", Some("main")), titles("main", None));
    // 基準の名前も検査する
    assert!(c.file_commits(SQUASH_PROJECT, "feature", "docs/a.md", 1, Some("a..b")).is_err());
}

/// 別々の画面から同時に頼んでも、GitLab へ同時に送るのは設定の本数まで。
/// 既定は 1 本ずつ、3 本にすると同時に送れる所は同時に送る
#[test]
fn requests_overlap_up_to_the_setting() {
    let busy = |parallel: Option<u64>| {
        let srv = start(false, 0);
        std::thread::scope(|s| {
            for _ in 0..6 {
                s.spawn(|| {
                    let c = match parallel {
                        Some(n) => client(srv.port).with_parallel(n),
                        None => client(srv.port),
                    };
                    for _ in 0..5 {
                        c.resolve(PROJECT, "main").unwrap();
                    }
                });
            }
        });
        assert_eq!(srv.seen.lock().unwrap().len(), 30);
        srv.peak.load(Ordering::SeqCst)
    };
    assert_eq!(busy(None), 1, "既定なのに同時に送りました");
    let peak = busy(Some(3));
    assert!(peak as u64 <= emr_lib::gitlab::api::MAX_PARALLEL, "同時に {} 本", peak);
    assert!(peak >= 2, "同時に送っていない（{} 本）", peak);
}

/// 中止した取得は、順番が来ても GitLab へ送らない
#[test]
fn cancelled_op_sends_nothing() {
    let srv = start(false, 0);
    let op = 987_654;
    emr_lib::gitlab::api::request_cancel(op);
    let c = client(srv.port).with_op(Some(op));
    assert_eq!(c.resolve(PROJECT, "main").unwrap_err().message, emr_lib::gitlab::api::CANCELLED);
    assert!(srv.seen.lock().unwrap().is_empty());
    emr_lib::gitlab::api::finish_op(op);
    assert!(c.resolve(PROJECT, "main").is_ok());
}

/// 新しいコミットが入って比べ直すとき、中身の変わっていないフォルダ（ID が同じ）は取り直さない
#[test]
fn unchanged_folders_are_not_fetched_again() {
    let r = repo();
    let srv = start(false, 0);
    let c = client(srv.port);
    let opts = FolderCompareOptions { markdown_only: false, ..Default::default() };
    let first = c.compare_folders(PROJECT, &r.base, &r.head, "", None, &opts).unwrap();
    // 中身は head と同じで、ハッシュだけ違うコミット
    let twin = git_s(&r.dir, &["commit-tree", "-p", &r.head, "-m", "同じ中身", &format!("{}^{{tree}}", r.head)]);
    let twin = twin.trim();
    let before = srv.seen.lock().unwrap().len();
    let again = c.compare_folders(PROJECT, &r.base, twin, "", None, &opts).unwrap();
    let asked: Vec<String> = srv.seen.lock().unwrap()[before..].iter().map(|s| s.target.clone()).collect();
    assert!(asked.iter().all(|t| !t.contains("path=")), "一番上のフォルダだけを読む: {:?}", asked);
    let rows = |x: &emr_lib::folder::FolderCompareResult| x.entries.iter().map(|e| (e.rel_path.clone(), e.is_dir, e.status.clone())).collect::<Vec<_>>();
    assert!(first.entries.len() > 2);
    assert_eq!(rows(&first), rows(&again));
}

/// プロジェクトの一覧：要求は 1 回だけ（続きがあっても取りに行かない）。名前で絞り込める
#[test]
fn project_list_is_one_request() {
    let srv = start(false, 0);
    let c = client(srv.port);
    let p = c.projects("").unwrap();
    assert_eq!(p.projects.iter().map(|x| x.path_with_namespace.as_str()).collect::<Vec<_>>(), vec![PROJECT, "grp/文書"]);
    assert!(p.has_more);
    assert_eq!(srv.seen.lock().unwrap().len(), 1);
    let p = c.projects(" 文書 ").unwrap();
    assert_eq!(p.projects.iter().map(|x| x.path_with_namespace.as_str()).collect::<Vec<_>>(), vec!["grp/文書"]);
    assert!(!p.has_more);
    assert!(c.projects("無い").unwrap().projects.is_empty());
}

#[test]
fn file_at_commit_and_history() {
    let r = repo();
    let srv = start(false, 0);
    let c = client(srv.port);
    assert_eq!(c.version().unwrap().version, "16.3.8-ee");
    assert_eq!(c.project(PROJECT).unwrap().default_branch.as_deref(), Some("main"));

    // ブランチ名・短いハッシュを完全なハッシュに解決
    assert_eq!(c.resolve(PROJECT, "main").unwrap().id, r.base);
    assert_eq!(c.resolve(PROJECT, &r.first[..8]).unwrap().id, r.first);
    assert_eq!(c.resolve(PROJECT, "nothing").unwrap_err().status, Some(404));

    // ファイルの履歴（新しい順）
    let h = c.file_commits(PROJECT, "main", "docs/a.md", 1, None).unwrap();
    assert_eq!(h.commits.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), vec![r.base.as_str(), r.first.as_str()]);
    assert_eq!(h.commits[0].title, "第2版");
    assert_eq!(h.commits[0].parent_ids, vec![r.first.clone()]);
    assert!(h.commits[1].parent_ids.is_empty());
    assert!(!h.has_more);

    // ブランチの流れ：すべてのブランチのコミットと親・ブランチの先頭
    let all = c.all_commits(PROJECT, 1).unwrap();
    assert_eq!(all.commits.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), vec![r.head.as_str(), r.base.as_str(), r.first.as_str()]);
    assert_eq!(all.commits[0].parent_ids, vec![r.base.clone()]);
    // ブランチはすべてのページを取得し、既定のブランチを先頭に名前順
    let b = c.branches(PROJECT, "").unwrap();
    assert_eq!(b.len(), 7);
    assert_eq!(
        b.iter().take(2).map(|x| (x.name.as_str(), x.commit.as_ref().unwrap().id.as_str())).collect::<Vec<_>>(),
        vec![("main", r.base.as_str()), ("feature/review", r.head.as_str())]
    );
    assert_eq!(b.last().unwrap().name, "release/1.5");
    assert_eq!(c.branches(PROJECT, "release").unwrap().len(), 5);

    // 特定コミットのファイル
    let d = c.read_file(PROJECT, &r.first, "docs/a.md").unwrap();
    assert_eq!(d.text, "# 仕様書\n\n第1版\n");
    assert_eq!(d.name, format!("a.md@{}", &r.first[..8]));
    assert_eq!(d.path, format!("gitlab:{}:{}:docs/a.md", r.first, PROJECT));
    assert!(d.readonly);
    let d2 = c.read_file(PROJECT, &r.base, "docs/a.md").unwrap();
    assert_eq!(d2.text, "# 仕様書\n\n第2版\n");

    // Shift_JIS・CRLF も判定できる
    let s = c.read_file(PROJECT, &r.first, "docs/sjis.md").unwrap();
    assert_eq!(s.text.trim_end(), "経費精算");
    assert_eq!(s.encoding, "Shift_JIS");
    assert_eq!(s.eol, "CRLF");

    // 画像などはバイナリとして返す・存在しないファイルは 404
    assert!(c.read_file(PROJECT, &r.first, "docs/img.png").unwrap().binary);
    let e = c.read_file(PROJECT, &r.first, "docs/none.md").unwrap_err();
    assert_eq!(e.status, Some(404));
    assert!(e.message.contains("このコミット") && e.message.contains("docs/none.md"), "{}", e.message);
    // フォルダごと無いコミット
    assert_eq!(c.read_file(PROJECT, &r.first, "docs/zz/none.md").unwrap_err().status, Some(404));
    // ファイル取得 API が 500 を返しても、フォルダの一覧 → blob で取得できる
    assert_eq!(c.read_file(PROJECT, &r.head, "docs/new.md").unwrap().text, "# 旧名\n\n内容\n");
    // そのコミットに無いファイル（名前変更前）は 500 ではなく「このコミットにありません」
    let e = c.read_file(PROJECT, &r.base, "docs/new.md").unwrap_err();
    assert!(e.message.contains("このコミット"), "{}", e.message);
    // ハッシュ以外（ブランチ名）は取得前に拒否
    assert!(c.read_file(PROJECT, "main", "docs/a.md").is_err());
    // 追加・削除の反対側は通信せずに空
    let before = srv.seen.lock().unwrap().len();
    assert_eq!(c.read_file(PROJECT, NULL_SHA, "docs/added.md").unwrap().text, "");
    assert_eq!(srv.seen.lock().unwrap().len(), before);
}

#[test]
fn folder_tree_is_loaded_one_level_with_paging() {
    let srv = start(false, 0);
    let c = client(srv.port);
    let root = c.tree(PROJECT, "main", "").unwrap();
    let names: Vec<_> = root.iter().map(|i| (i.kind.as_str(), i.name.as_str())).collect();
    assert_eq!(names, vec![("tree", "docs"), ("blob", "README.md")]);
    let docs = c.tree(PROJECT, "main", "docs").unwrap();
    let names: Vec<_> = docs.iter().map(|i| i.path.as_str()).collect();
    // 1 ページ 2 件なので 3 ページにまたがる。フォルダが先
    assert_eq!(names, vec!["docs/z", "docs/a.md", "docs/img.png", "docs/old.md", "docs/sjis.md"]);
    let pages: Vec<_> = srv.seen.lock().unwrap().iter().filter(|s| s.target.contains("path=docs&")).map(|s| s.target.clone()).collect();
    assert_eq!(pages.len(), 3, "{:?}", pages);
}

#[test]
fn folder_compare_shows_removed_folder() {
    let r = repo();
    let srv = start(false, 0);
    let c = client(srv.port);
    let opts = FolderCompareOptions::default();
    let rows = |res: &FolderCompareResult| res.entries.iter().map(|e| (e.rel_path.clone(), e.is_dir, e.status.clone())).collect::<Vec<_>>();
    // main → feature/review：docs/z/b.md を消したので docs/z フォルダごと無くなる
    let res = c.compare_folders(PROJECT, "main", "feature/review", "docs", None, &opts).unwrap();
    assert_eq!(
        rows(&res),
        vec![
            ("a.md".to_string(), false, EntryStatus::Different),
            ("added.md".to_string(), false, EntryStatus::RightOnly),
            ("new.md".to_string(), false, EntryStatus::RightOnly),
            ("old.md".to_string(), false, EntryStatus::LeftOnly),
            ("sjis.md".to_string(), false, EntryStatus::Identical),
            ("z".to_string(), true, EntryStatus::LeftOnly),
        ]
    );
    // 開くときのパス（gitlab:ハッシュ:プロジェクト:フォルダ）
    assert_eq!(res.left_root, format!("gitlab:{}:{}:docs", r.base, PROJECT));
    assert_eq!(res.right_root, format!("gitlab:{}:{}:docs", r.head, PROJECT));
    // サブフォルダまで全部は読まない（フォルダを 1 階層ずつ、中身の変わったフォルダだけ読む）
    assert!(!srv.seen.lock().unwrap().iter().any(|s| s.target.contains("recursive=true")));
    // 片側にしか無いフォルダの中身を、押したときだけ 1 件ずつ取る（比べているフォルダからの相対パス）
    let n = srv.seen.lock().unwrap().len();
    let files = c.folder_files(PROJECT, &r.base, "docs", "z", true, &opts).unwrap();
    assert_eq!(files.iter().map(|e| (e.rel_path.clone(), e.status.clone())).collect::<Vec<_>>(), vec![("z/b.md".to_string(), EntryStatus::LeftOnly)]);
    let more: Vec<_> = srv.seen.lock().unwrap()[n..].iter().map(|s| s.target.clone()).collect();
    assert!(more.iter().all(|t| t.contains("recursive=true") && t.contains("path=docs%2Fz")), "{:?}", more);
    assert!(c.folder_files(PROJECT, &r.base, "docs", "", true, &opts).is_err());
    assert!(c.folder_files(PROJECT, &r.base, "docs", "../x", true, &opts).is_err());
    // 片側にしか無いフォルダを比べると、中身は片側だけ
    let z = c.compare_folders(PROJECT, &r.base, &r.head, "docs/z", None, &opts).unwrap();
    assert_eq!(rows(&z), vec![("b.md".to_string(), false, EntryStatus::LeftOnly)]);
    // どちらにも無いフォルダ・不正な指定
    assert!(c.compare_folders(PROJECT, "main", "feature/review", "nothing", None, &opts).unwrap_err().message.contains("左右どちらにも"));
    assert!(c.compare_folders(PROJECT, "main", "feature/review", "../x", None, &opts).is_err());

    // 左右個別指定：左右で別のフォルダを比べる（それぞれのフォルダからの相対パスで突き合わせる）
    let x = c.compare_folders(PROJECT, "main", "main", "docs/z", Some("docs"), &opts).unwrap();
    let got = rows(&x);
    assert!(got.contains(&("b.md".to_string(), false, EntryStatus::LeftOnly)), "{:?}", got);
    assert!(got.contains(&("a.md".to_string(), false, EntryStatus::RightOnly)), "{:?}", got);
    assert!(got.contains(&("z".to_string(), true, EntryStatus::RightOnly)), "{:?}", got);
    assert_eq!(x.left_root, format!("gitlab:{}:{}:docs/z", r.base, PROJECT));
    assert_eq!(x.right_root, format!("gitlab:{}:{}:docs", r.base, PROJECT));
    // 同じ版の同じフォルダどうしなら、中を読まずにすべて同一
    let same = c.compare_folders(PROJECT, "main", "main", "docs", Some("docs"), &opts).unwrap();
    assert!(same.entries.iter().all(|e| e.status == EntryStatus::Identical));
    assert!(c.compare_folders(PROJECT, "main", "main", "docs", Some("../x"), &opts).is_err());
}

#[test]
fn merge_request_changes() {
    let r = repo();
    for old in [false, true] {
        let srv = start(old, 0);
        let c = client(srv.port);
        let list = c.merge_requests(PROJECT, "opened", "").unwrap();
        assert_eq!(list[0].iid, 1);
        assert_eq!(list[0].source_branch, "feature/review");
        assert_eq!(list[0].author.username, "alice");
        assert_eq!(list[0].created_at, "2026-11-20T01:02:03Z");
        assert_eq!(list[0].merged_at, None);
        let d = c.merge_request(PROJECT, 1).unwrap();
        assert_eq!(d.base_sha, r.base);
        assert_eq!(d.head_sha, r.head);
        let mut ch: Vec<_> = d.changes.iter().map(|c| (c.old_path.as_str(), c.new_path.as_str(), c.new_file, c.deleted_file, c.renamed_file)).collect();
        ch.sort();
        assert_eq!(
            ch,
            vec![
                ("docs/a.md", "docs/a.md", false, false, false),
                ("docs/added.md", "docs/added.md", true, false, false),
                ("docs/old.md", "docs/new.md", false, false, true),
                ("docs/z/b.md", "docs/z/b.md", false, true, false),
            ],
            "GitLab {}",
            if old { "15.7 より前（/changes）" } else { "15.7 以降（/diffs）" }
        );
        // 変更前後の内容を取得できる
        assert!(c.read_file(PROJECT, &d.head_sha, "docs/a.md").unwrap().text.contains("第3版"));
        assert!(c.read_file(PROJECT, &d.base_sha, "docs/a.md").unwrap().text.contains("第2版"));
        assert_eq!(c.read_file(PROJECT, &d.head_sha, "docs/new.md").unwrap().text, "# 旧名\n\n内容\n");
        // 差分の準備ができていない MR
        assert!(c.merge_request(PROJECT, 2).unwrap_err().message.contains("準備"));
        // /diffs・/changes がサーバーエラーでも、ブランチ比較 API（compare）で変更ファイルを取れる
        let d3 = c.merge_request(PROJECT, 3).unwrap();
        let mut ch3: Vec<_> = d3.changes.iter().map(|c| (c.old_path.as_str(), c.new_path.as_str(), c.new_file, c.deleted_file, c.renamed_file)).collect();
        ch3.sort();
        assert_eq!(ch3, ch, "MR の差分 API が 500 のときの代わり");
        // 差分の上限（1000+）で途中までしか返らないときは、変わったフォルダを調べて全件を求める。進み具合も知らせる
        let seen: Arc<Mutex<Vec<Progress>>> = Arc::default();
        let s2 = seen.clone();
        let c4 = client(srv.port).with_progress(Some(Arc::new(move |p| s2.lock().unwrap().push(p))));
        let d4 = c4.merge_request(PROJECT, 4).unwrap();
        let mut ch4: Vec<_> = d4.changes.iter().map(|c| (c.old_path.as_str(), c.new_path.as_str(), c.new_file, c.deleted_file, c.renamed_file)).collect();
        ch4.sort();
        assert_eq!(ch4, ch, "差分の上限を超えた MR でも全件（フォルダごと消えた docs/z の中のファイルも、名前変更も分かる）");
        // 上限を超えた MR（changes_count に +）は、GitLab に差分を計算させない（/diffs・/changes を呼ばない）
        let diff_api = srv.seen.lock().unwrap().iter().filter(|s| s.target.contains("/merge_requests/4/")).count();
        assert_eq!(diff_api, 0, "差分 API を呼んだ");
        let seen = seen.lock().unwrap();
        assert!(seen.iter().any(|p| p.stage.contains("変わったフォルダ") && p.done > 0), "{:?}", *seen);
        assert!(seen.windows(2).all(|w| w[0].stage != w[1].stage || w[0].done <= w[1].done), "件数は増えていく");
    }
}

#[test]
fn merge_request_comments() {
    let r = repo();
    let srv = start(false, 0);
    let c = client(srv.port);
    let t = c.merge_request_discussions(PROJECT, 1).unwrap();
    // GitLab の自動のメモ（d3）は除き、ページ送りで 4 件目まで取る
    assert_eq!(t.iter().map(|x| x.id.as_str()).collect::<Vec<_>>(), vec!["d1", "d2", "d4"]);
    let first = &t[0].notes[0];
    assert_eq!(first.body, "第3版の根拠は？");
    assert_eq!(first.author.name, "レビュー 花子");
    let p = first.position.clone().unwrap();
    assert_eq!((p.new_path.as_deref(), p.new_line, p.old_line), (Some("docs/a.md"), Some(1), None));
    assert_eq!(p.head_sha.as_deref(), Some(r.head.as_str()));
    assert_eq!(t[0].notes[1].body, "議事録に追記しました", "返信もスレッドに入る");
    assert!(t[1].notes[0].resolved);
    assert_eq!(t[1].notes[0].position.as_ref().unwrap().old_line, Some(1));
    assert!(t[2].notes[0].position.is_none(), "行のないコメント");
    // 読み取りだけ：GET で、ページ送りの 2 回だけ
    let seen = srv.seen.lock().unwrap();
    let reqs: Vec<_> = seen.iter().filter(|s| s.target.contains("/discussions")).collect();
    assert_eq!(reqs.len(), 2);
    assert!(reqs.iter().all(|s| s.method == "GET" && s.body.is_empty()));
}

#[test]
fn auth_and_errors() {
    let srv = start(false, 0);
    // トークンはヘッダーで送り、URL には入れない
    let c = client(srv.port);
    c.user().unwrap();
    let wrong = Client::new(approved(srv.port), Auth::Token("bad".into()));
    let e = wrong.user().unwrap_err();
    assert_eq!(e.status, Some(401));
    assert!(e.message.contains("認証"));
    let e = c.project("grp/busy").unwrap_err();
    assert_eq!(e.status, Some(429));
    assert!(e.message.contains("混んでいます"), "{}", e.message);
    // 送り直すのは 2 回まで（合わせて 3 回）
    assert_eq!(srv.seen.lock().unwrap().iter().filter(|r| r.target.contains("grp%2Fbusy")).count(), 3);
    assert_eq!(c.project("grp/none").unwrap_err().status, Some(404));

    // ID・パスワードでのログイン（記号・日本語を含むパスワード）
    let a = approved(srv.port);
    assert!(api::login_password(&a, "alice", "wrong", "", "").unwrap_err().message.contains("ログインできません"));
    let auth = api::login_password(&a, "alice", "p@ss word&日本", "", "").unwrap();
    let bc = Client::new(a.clone(), auth.clone());
    assert_eq!(bc.user().unwrap().username, "alice");
    let Auth::Bearer { refresh: Some(rt), .. } = auth else { panic!("refresh token がありません") };
    let fresh = api::refresh(&a, &rt).unwrap();
    Client::new(a, fresh).user().unwrap();

    let seen = srv.seen.lock().unwrap().clone();
    for s in &seen {
        assert!(!s.target.contains(TOKEN) && !s.target.contains("acc-") && !s.target.contains("p%40ss"), "URL に認証情報があります: {}", s.target);
        if s.method == "GET" {
            assert!(s.body.is_empty(), "GET に本文があります");
        } else {
            assert_eq!(s.method, "POST");
            assert_eq!(s.target, "/oauth/token", "POST はログインのみ");
        }
        assert!(s.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("user-agent") && v == "EasyMarkdownReview"));
    }
    assert!(seen.iter().any(|s| s.headers.iter().any(|(k, v)| k.eq_ignore_ascii_case("private-token") && v == TOKEN)));
    assert!(seen.iter().any(|s| s.method == "POST"));
}

/// 実際のアプリで確認するための偽 GitLab サーバー（通常のテストでは実行しない）。
/// `cargo test --test gitlab_mock manual_server -- --ignored --nocapture` で起動し、
/// アプリの GitLab の URL に `http://127.0.0.1:18080`、トークンに `glpat-test-token` を設定する。
#[test]
#[ignore]
fn manual_server() {
    let r = repo();
    let srv = start_on(18080, false);
    println!("偽 GitLab: http://127.0.0.1:{} プロジェクト {} MR !1（base {} / head {}）", srv.port, PROJECT, &r.base[..8], &r.head[..8]);
    let b = big();
    println!("大きなプロジェクト {} MR !5：変更ファイル {} 件（base {} / head {}）", BIG_PROJECT, BIG_MODIFIED + big_code().len() + BIG_DELETED + BIG_RENAMED + BIG_ADDED, &b.base[..8], &b.head[..8]);
    TREE_DELAY_MS.store(std::env::var("EMR_MOCK_DELAY_MS").ok().and_then(|s| s.parse().ok()).unwrap_or(0), Ordering::Relaxed);
    let secs: u64 = std::env::var("EMR_MOCK_SECS").ok().and_then(|s| s.parse().ok()).unwrap_or(600);
    let mut last = 0;
    for _ in 0..secs {
        std::thread::sleep(std::time::Duration::from_secs(1));
        let seen = srv.seen.lock().unwrap();
        for s in seen.iter().skip(last) {
            println!("{} {}", s.method, s.target);
        }
        last = seen.len();
    }
}

/// 比較の左右など、同時に出した要求がそれぞれ正しく返ること
#[test]
fn parallel_requests() {
    let r = repo();
    let srv = start(false, 0);
    let port = srv.port;
    let hs: Vec<_> = [r.first.clone(), r.base.clone(), r.head.clone()]
        .into_iter()
        .map(|sha| std::thread::spawn(move || client(port).read_file(PROJECT, &sha, "docs/a.md").map(|d| d.text)))
        .collect();
    let texts: Vec<String> = hs.into_iter().map(|h| h.join().unwrap().unwrap()).collect();
    assert!(texts[0].contains("第1版") && texts[1].contains("第2版") && texts[2].contains("第3版"));
}

/// 1 万件を超える変更：GitLab の差分の上限（1000 件）で打ち切られても、すべての変更ファイルを取得できる。
/// サーバーに負担をかけないよう、中身の変わったフォルダだけを 1 つずつ読む（変わらない archive/ の 2 万件は読まない）
#[test]
fn over_ten_thousand_changes() {
    let b = big();
    let srv = start(false, 0);
    let seen: Arc<Mutex<Vec<Progress>>> = Arc::default();
    let s2 = seen.clone();
    let c = client(srv.port).with_progress(Some(Arc::new(move |p| s2.lock().unwrap().push(p))));
    let t0 = std::time::Instant::now();
    let d = c.merge_request(BIG_PROJECT, 5).unwrap();
    let elapsed = t0.elapsed();
    let reqs = srv.seen.lock().unwrap().clone();
    let trees: Vec<_> = reqs.iter().filter(|s| s.target.contains("repository/tree")).collect();
    println!("変更ファイル {} 件を {:.1} 秒で取得（フォルダの要求 {} 回）", d.changes.len(), elapsed.as_secs_f64(), trees.len());

    // すべての変更ファイル（1000 件で止まらない）。フォルダごと消えた docs/d22・増えた moved/ new/ の中のファイルもすべて入る
    assert_eq!(d.changes.len(), BIG_MODIFIED + big_code().len() + BIG_DELETED + BIG_RENAMED + BIG_ADDED);
    let count = |f: &dyn Fn(&api::MrChange) -> bool| d.changes.iter().filter(|c| f(c)).count();
    assert_eq!(count(&|c| c.new_file), BIG_ADDED, "追加");
    assert_eq!(count(&|c| c.deleted_file), BIG_DELETED, "削除");
    assert_eq!(count(&|c| c.renamed_file), BIG_RENAMED, "名前変更");
    assert_eq!(count(&|c| !c.new_file && !c.deleted_file && !c.renamed_file), BIG_MODIFIED + big_code().len(), "変更");
    assert!(d.changes.iter().any(|c| c.renamed_file && c.old_path == big_path(11_300) && c.new_path == "moved/f11300.md"));
    assert!(d.changes.iter().any(|c| c.new_path == big_path(10_999) && !c.new_file), "1000 件目より後の変更も入る");
    assert!(d.changes.iter().all(|c| !c.new_path.starts_with("archive/")), "変わらないファイルは入らない");
    // 変更後の内容も読める
    assert!(c.read_file(BIG_PROJECT, &d.head_sha, &big_path(10_999)).unwrap().text.contains("第2版"));

    // 上限を超えた MR は差分 API を呼ばない
    assert!(reqs.iter().all(|s| !s.target.contains("/merge_requests/5/")), "差分 API を呼んだ");
    // 中身の変わらないフォルダ（archive/ の 2 万件、docs/d23 の 500 件）は読まない
    assert!(trees.iter().all(|s| !s.target.contains("path=archive") && !s.target.contains("path=docs%2Fd23")), "変わらないフォルダを読んだ");
    // ページは位置で次を指す方式（keyset）。ページ番号で数え直させない
    assert!(trees.iter().all(|s| s.target.contains("pagination=keyset") && !s.target.contains("&page=")), "keyset で取っていない");
    // リポジトリ全体（3 万 2 千件）を丸ごと取ると 2 × 320 回を超える。変わったフォルダだけなら、その半分もかからない
    assert!(trees.len() < 300, "フォルダの要求が多すぎる：{} 回", trees.len());

    // 進み具合：調べたフォルダの数が増えていく
    let seen = seen.lock().unwrap();
    let dirs: Vec<_> = seen.iter().filter(|p| p.stage.contains("変わったフォルダ")).collect();
    assert!(dirs.last().unwrap().done >= 20, "{:?}", dirs.last());
    assert!(seen.windows(2).all(|w| w[0].stage != w[1].stage || w[0].done <= w[1].done), "件数は増えていく");
    drop(seen);

    // もう一度開いても、コミットのハッシュで決まるフォルダの一覧は覚えているので GitLab に取りに行かない
    let n = srv.seen.lock().unwrap().len();
    let again = c.merge_request(BIG_PROJECT, 5).unwrap();
    assert_eq!(again.changes.len(), d.changes.len());
    let more = srv.seen.lock().unwrap()[n..].iter().filter(|s| s.target.contains("repository/tree")).count();
    assert_eq!(more, 0, "2 回目もフォルダを取りに行った");

    // フォルダ比較も 1 万件を超えて比べられる（消えたフォルダ d22 は 1 行）
    let res = c.compare_folders(BIG_PROJECT, &b.base, &b.head, "docs", None, &FolderCompareOptions::default()).unwrap();
    assert_eq!(res.summary.different, BIG_MODIFIED);
    assert!(res.entries.iter().any(|e| e.rel_path == "d22" && e.is_dir && e.status == EntryStatus::LeftOnly));
    // d23 の 500 件は中身がすべて同じなので、中を読まずに 1 行
    assert!(res.entries.iter().any(|e| e.rel_path == "d23" && e.is_dir && e.status == EntryStatus::Identical));
    assert!(!res.entries.iter().any(|e| e.rel_path.starts_with("d23/")));
    assert_eq!(res.summary.identical, 1);

    // リポジトリ全体のフォルダ比較：一度も変わらない archive/（2 万件）は中を読まず 1 行。サブフォルダまで全部は読まない
    let srv2 = start(false, 0);
    let c2 = client(srv2.port);
    let all = c2.compare_folders(BIG_PROJECT, &b.base, &b.head, "", None, &FolderCompareOptions::default()).unwrap();
    assert!(all.entries.iter().any(|e| e.rel_path == "archive" && e.is_dir && e.status == EntryStatus::Identical));
    assert!(all.entries.iter().any(|e| e.rel_path == "new" && e.is_dir && e.status == EntryStatus::RightOnly));
    assert!(all.entries.iter().any(|e| e.rel_path == "moved" && e.is_dir && e.status == EntryStatus::RightOnly));
    assert_eq!(all.summary.different, BIG_MODIFIED);
    // code/（Markdown 以外の見本）は、既定の絞り込み（Markdown のみ）では数えない
    let seen = srv2.seen.lock().unwrap();
    let trees: Vec<_> = seen.iter().filter(|s| s.target.contains("repository/tree")).collect();
    assert!(trees.iter().all(|s| !s.target.contains("recursive=true") && !s.target.contains("archive")), "読まなくてよいフォルダを読んだ");
    // 変わったフォルダ（先頭・docs・d00〜d21）を左右で 1 回ずつ。1 フォルダ 500 件なら 5 ページ
    assert!(!trees.is_empty() && trees.len() < 300, "要求の回数：{} 回", trees.len());
    drop(seen);
}

/// 中止は取得ごとに分かれている：
/// - 中止すると、次のページを取りに行かない
/// - あとから別の取得を始めても、中止した取得は中止のまま（1.1 では別の取得を始めると中止が取り消され、裏で取得が続いた）
/// - 番号のない小さな取得（フォルダの 1 階層など）は中止の影響を受けない
#[test]
fn cancel_is_per_operation() {
    let b = big();
    let srv = start(false, 0);
    // コミットの覚え（完全なハッシュだけ）を使わないよう、短いハッシュで指す
    let short = b.head[..12].to_string();
    let trees = || srv.seen.lock().unwrap().iter().filter(|s| s.target.contains("repository/tree")).count();

    // 1) 1 ページ目が届いたところで［中止］：2 ページ目は取りに行かない
    let c1 = client(srv.port).with_op(Some(9001)).with_progress(Some(Arc::new(|_p: Progress| api::request_cancel(9001))));
    let n0 = trees();
    let e = c1.tree_all(BIG_PROJECT, &short, "", "ファイルの一覧を取得中").unwrap_err();
    assert_eq!(e.message, api::CANCELLED);
    assert_eq!(trees() - n0, 1, "中止したあとも次のページを取りに行った");

    // 2) 別の取得（番号 9002）を始めて最後まで取っても、中止した 9001 は動き出さない
    let c2 = client(srv.port).with_op(Some(9002));
    assert!(!c2.tree_all(BIG_PROJECT, &short, "docs/d00", "ファイルの一覧を取得中").unwrap().is_empty());
    let n1 = trees();
    let e = c1.tree_all(BIG_PROJECT, &short, "", "ファイルの一覧を取得中").unwrap_err();
    assert_eq!(e.message, api::CANCELLED);
    assert_eq!(trees(), n1, "中止した取得が別の取得のあとで動き出した");

    // 3) 番号のない取得は中止の影響を受けない
    assert!(!client(srv.port).tree(BIG_PROJECT, &short, "").unwrap().is_empty());

    // 4) 取得が終わったら中止の記録は消える（同じ番号を使い回しても止まらない）
    api::finish_op(9001);
    assert!(!client(srv.port).with_op(Some(9001)).tree(BIG_PROJECT, &short, "docs").unwrap().is_empty());
}

/// keyset の次のページに同じ一覧が返ってくる GitLab でも、取り続けて終わらなくなることはない。
/// 同じ項目が返ってきたらページ番号の方式で最初から取り直し、その接続先ではそれ以降ページ番号で取る
#[test]
fn keyset_returning_same_page_falls_back() {
    let b = big();
    let srv = start(false, 0);
    let c = client(srv.port);
    let short = b.head[..12].to_string();
    // 正しい一覧（別の接続先として、ふつうの GitLab から取る）
    let good = start(false, 0);
    let want = client(good.port).tree_all(BIG_PROJECT, &short, "docs", "ファイルの一覧を取得中").unwrap();
    assert!(want.len() > 100, "2 ページ以上ある一覧で確かめる");

    let got = c.tree_all(BIG_DUP_PROJECT, &short, "docs", "ファイルの一覧を取得中").unwrap();
    assert_eq!(got.len(), want.len(), "同じ項目を重ねずに全件");
    let reqs: Vec<_> = srv.seen.lock().unwrap().iter().filter(|s| s.target.contains("repository/tree")).map(|s| s.target.clone()).collect();
    assert_eq!(reqs.iter().filter(|t| t.contains("pagination=keyset")).count(), 2, "keyset は 2 ページ目で見切る：{:?}", &reqs[..reqs.len().min(4)]);
    assert!(reqs.iter().any(|t| t.contains("&page=2")), "ページ番号の方式で取り直す");

    // この接続先では、以後 keyset を使わない（1 階層の一覧も最初からページ番号）
    let n = srv.seen.lock().unwrap().len();
    assert!(!c.tree(BIG_DUP_PROJECT, &short, "").unwrap().is_empty());
    assert!(srv.seen.lock().unwrap()[n..].iter().all(|s| !s.target.contains("pagination=keyset")));
}

/// そのほかの GitLab の不具合でも、同じ要求を繰り返して終わらなくなることはない（一覧が欠けることもない）
#[test]
fn buggy_gitlab_never_loops() {
    let b = big();
    let short = b.head[..12].to_string();
    let good = start(false, 0);
    let want = client(good.port).tree_all(BIG_PROJECT, &short, "docs", "ファイルの一覧を取得中").unwrap();
    let trees = |s: &Server| s.seen.lock().unwrap().iter().filter(|x| x.target.contains("repository/tree")).map(|x| x.target.clone()).collect::<Vec<_>>();

    // 1) keyset の次の位置がいつも同じ：打ち切らずに、ページ番号の方式で全件を取り直す
    let srv = start(false, 0);
    let got = client(srv.port).tree_all(BIG_SAME_TOKEN_PROJECT, &short, "docs", "ファイルの一覧を取得中").unwrap();
    assert_eq!(got.len(), want.len(), "位置が同じ");
    assert!(trees(&srv).len() < want.len() / 100 + 10, "要求が多すぎる：{}", trees(&srv).len());

    // 2) keyset の位置を受け付けない（400）：エラーにせず、ページ番号の方式で全件を取り直す
    let srv = start(false, 0);
    let got = client(srv.port).tree_all(BIG_BAD_TOKEN_PROJECT, &short, "docs", "ファイルの一覧を取得中").unwrap();
    assert_eq!(got.len(), want.len(), "400");

    // 3) ページ番号を無視して同じ 100 件を返す：2 回目で気づいて止め、重ねない
    let srv = start(false, 0);
    let list = client(srv.port).branches(IGNORE_PAGE_PROJECT, "").unwrap();
    assert_eq!(list.len(), 100);
    assert_eq!(srv.seen.lock().unwrap().iter().filter(|x| x.target.contains("branches")).count(), 2, "同じページを取り続けた");

    // 4) フォルダの指定を無視する：1000 件超の MR で、同じフォルダを調べ続けない
    let srv = start(false, 0);
    let _ = client(srv.port).merge_request(BIG_NO_PATH_PROJECT, 5);
    let docs = trees(&srv).iter().filter(|t| t.contains("path=docs&") && !t.contains("recursive")).count();
    assert!(docs <= 2, "同じフォルダを調べ続けた：{} 回", docs);
}

/// keyset に対応していない古い GitLab でも、ページ番号の方式に切り替えて同じ結果を取れる
#[test]
fn over_ten_thousand_changes_on_old_gitlab() {
    big();
    let srv = start(false, 0);
    let c = client(srv.port);
    let d = c.merge_request(BIG_OLD_PROJECT, 5).unwrap();
    assert_eq!(d.changes.len(), BIG_MODIFIED + big_code().len() + BIG_DELETED + BIG_RENAMED + BIG_ADDED);
    assert_eq!(d.changes.iter().filter(|c| c.renamed_file).count(), BIG_RENAMED);
    let reqs = srv.seen.lock().unwrap().clone();
    assert!(reqs.iter().any(|s| s.target.contains("repository/tree") && s.target.contains("&page=2")), "ページ番号に切り替えていない");
    assert!(reqs.iter().all(|s| !s.target.contains("page_token")));
}

/// 使い回した接続が知らないうちに切れていた（返事が来ない）とき、新しい接続で 1 回だけやり直して取れる。
/// 応答待ちの上限（60 秒）まで待つので、手動で実行する：cargo test --release --test gitlab_mock stale -- --ignored
#[test]
#[ignore]
fn stale_connection_is_retried_on_new_connection() {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    let conns = Arc::new(AtomicUsize::new(0));
    let c2 = conns.clone();
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            c2.fetch_add(1, Ordering::SeqCst);
            std::thread::spawn(move || {
                let mut s = s;
                // 1 つ目の要求には答え、同じ接続の 2 つ目には黙る（ファイアウォールに切られた接続のふり）
                if read_request(&mut s).is_some() {
                    let body = br#"{"version":"16.0.0"}"#;
                    let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: keep-alive\r\n\r\n", body.len());
                    let _ = s.write_all(body);
                    let _ = s.flush();
                }
                let _ = read_request(&mut s);
                std::thread::sleep(std::time::Duration::from_secs(600));
            });
        }
    });
    let c = client(port);
    assert_eq!(c.version().unwrap().version, "16.0.0");
    let t = std::time::Instant::now();
    let v = c.version();
    let secs = t.elapsed().as_secs();
    assert_eq!(v.unwrap().version, "16.0.0", "新しい接続でやり直して取れる");
    assert!((55..100).contains(&secs), "応答待ちの上限 1 回分だけ待つ: {secs} 秒");
    assert_eq!(conns.load(Ordering::SeqCst), 2, "やり直しは 1 回だけ");
}

/// しばらく（1 分以上）通信しなかったあとは、切れているかもしれない接続を使わず新しくつなぐので、待たずに取れる。
/// 1 分待つので、手動で実行する：cargo test --release --test gitlab_mock idle -- --ignored
#[test]
#[ignore]
fn idle_connection_is_renewed_without_waiting() {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    let conns = Arc::new(AtomicUsize::new(0));
    let c2 = conns.clone();
    std::thread::spawn(move || {
        for s in l.incoming().flatten() {
            c2.fetch_add(1, Ordering::SeqCst);
            std::thread::spawn(move || {
                let mut s = s;
                if read_request(&mut s).is_some() {
                    let body = br#"{"version":"16.0.0"}"#;
                    let _ = write!(s, "HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: keep-alive\r\n\r\n", body.len());
                    let _ = s.write_all(body);
                    let _ = s.flush();
                }
                // 同じ接続の 2 つ目には黙る（しばらく放っておいた接続が切られたふり）
                let _ = read_request(&mut s);
                std::thread::sleep(std::time::Duration::from_secs(600));
            });
        }
    });
    let c = client(port);
    c.version().unwrap();
    std::thread::sleep(emr_lib::gitlab::http::IDLE_RENEW + std::time::Duration::from_secs(1));
    let t = std::time::Instant::now();
    assert_eq!(c.version().unwrap().version, "16.0.0");
    assert!(t.elapsed().as_secs() < 5, "新しい接続ですぐ取れる: {:?}", t.elapsed());
    assert_eq!(conns.load(Ordering::SeqCst), 2);
}

/// この PC のプロキシの設定で、どの経路に決まり、探すのに何秒かかったかを表示する（手動で実行）：
/// cargo test --release --test gitlab_mock route -- --ignored --nocapture
#[test]
#[ignore]
fn show_route_and_first_request_timing() {
    let srv = start(false, 0);
    let c = client(srv.port);
    // この PC の実際の判定を見る（--ignored で単独で動かす）
    http::fake_proxy_detection(None);
    let first = c.get("/api/v4/version").unwrap().timing;
    let second = c.get("/api/v4/version").unwrap().timing;
    println!("1 回目: {}", first.describe());
    println!("2 回目: {}", second.describe());
    assert!(first.proxy_detect.is_some(), "起動して最初の要求で経路を決める");
    assert!(second.proxy_detect.is_none(), "2 回目からは覚えた経路を使う");
    assert!(first.proxy_detect.unwrap().as_secs() <= 20, "探す時間は短く抑える");
}

/// 社内の GitLab（プロキシ経由でしかつながらない名前）に、前回の経路のプロキシで送る
fn proxied_client(gitlab_port: u16) -> (Client, String) {
    let _ = client(gitlab_port);
    let base = format!("http://gitlab.invalid:{gitlab_port}");
    (Client::new(approve_with(&base, |_| true).unwrap().unwrap(), Auth::Token(TOKEN.into())), base)
}

/// 前回つながった経路（プロキシ）を、次の起動ではプロキシを探さずにすぐ使う
#[test]
fn saved_proxy_route_is_used_without_detecting() {
    let srv = start(false, 0);
    let (c, origin) = proxied_client(srv.port);
    http::save_route(&http::SavedRoute { origin: origin.clone(), proxy: Some(format!("127.0.0.1:{}", srv.port)), bypass: String::new(), how: "テスト".into() });
    let r = c.get("/api/v4/version").unwrap();
    assert!(r.timing.proxy_detect.is_none() && !r.timing.retried, "探さずに送る: {}", r.timing.describe());
    assert!(r.timing.route.starts_with("前回の経路"), "{}", r.timing.describe());
    assert!(srv.seen.lock().unwrap().iter().any(|s| s.proxied && s.target == "/api/v4/version"), "プロキシ経由で届く");
    // 裏で探した結果（この PC ではプロキシが見つからない＝仮の経路）で、使えているプロキシを置き換えない
    std::thread::sleep(std::time::Duration::from_secs(2));
    let r2 = c.get("/api/v4/version").unwrap();
    assert!(r2.timing.route.starts_with("前回の経路"), "{}", r2.timing.describe());
    // 覚える接続先は 5 件までで、同時に動くほかのテストの接続先に押し出されることがある。残っていれば、置き換わっていないこと
    if let Some(r) = http::load_saved_route(&origin) {
        assert_eq!(r.proxy, Some(format!("127.0.0.1:{}", srv.port)));
    }
}

/// 前回の経路のプロキシが止まっていたら、探し直した経路で 1 回だけ送り直す（この PC は直接になり、名前が引けずに失敗する）
#[test]
fn dead_saved_proxy_is_redetected_once() {
    let srv = start(false, 0);
    let (c, origin) = proxied_client(srv.port);
    let dead = TcpListener::bind("127.0.0.1:0").unwrap();
    let dead_port = dead.local_addr().unwrap().port();
    drop(dead);
    http::save_route(&http::SavedRoute { origin: origin.clone(), proxy: Some(format!("127.0.0.1:{dead_port}")), bypass: String::new(), how: "テスト".into() });
    let e = c.get("/api/v4/version").unwrap_err();
    assert!(e.message.contains("サーバー名を解決できません"), "探し直して直接つなぎ、名前が引けない: {}", e.message);
    let log = std::fs::read_to_string(emr_lib::applog::log_file()).unwrap_or_default();
    assert!(log.contains("経路：前回の経路（テスト）"), "1 回目は前回の経路");
    assert!(srv.seen.lock().unwrap().iter().all(|s| !s.target.contains("version") || !s.proxied), "止まったプロキシには届かない");
}

/// 一覧は 1 本ずつ順番に取る（GitLab のサーバーに負担をかけない）。keyset でも、ページ番号の方式に切り替わっても同じ一覧になる
#[test]
fn long_lists_are_fetched_one_request_at_a_time() {
    let b = big();
    let short = b.head[..12].to_string();
    let paths = |v: &[api::TreeItem]| v.iter().map(|i| i.path.clone()).collect::<Vec<_>>();
    let good = start(false, 0);
    let want = client(good.port).tree_all(BIG_PROJECT, &short, "docs", "ファイルの一覧を取得中").unwrap();
    assert!(want.len() > 1000, "ページの多い一覧で確かめる");
    assert_eq!(good.peak.load(Ordering::SeqCst), 1, "keyset");

    let srv = start(false, 0);
    let got = client(srv.port).tree_all(BIG_DUP_PROJECT, &short, "docs", "ファイルの一覧を取得中").unwrap();
    assert_eq!(paths(&got), paths(&want), "同じ一覧");
    assert_eq!(srv.peak.load(Ordering::SeqCst), 1, "ページ番号");
}
