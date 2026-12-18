//! Git で一覧だけを受け取るフォルダ比較を、この PC の中だけで動く Git サーバー（git http-backend）で確かめる。
//! 127.0.0.1 だけで待ち受け、外部とは通信しない。
#![cfg(windows)]

use emr_lib::folder::{EntryStatus, FolderCompareOptions};
use emr_lib::gitlab::api::{self, Client};
use emr_lib::gitlab::{approve_with, diskcache, git, http, Auth};
use std::io::{BufRead, BufReader, Read, Write};
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Command, Stdio};
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

const PROJECT: &str = "grp/sub/docs";
const OK: u8 = 0;
const FORBIDDEN: u8 = 1;
const HANG: u8 = 2;

fn run(dir: &Path, args: &[&str]) -> String {
    let out = Command::new("git")
        .args(["-c", "user.name=Tester", "-c", "user.email=tester@example.invalid", "-c", "core.autocrlf=false", "-c", "commit.gpgsign=false", "-c", "safe.bareRepository=all"])
        .args(args)
        .current_dir(dir)
        .output()
        .unwrap();
    assert!(out.status.success(), "git {:?}: {}", args, String::from_utf8_lossy(&out.stderr));
    String::from_utf8_lossy(&out.stdout).trim().to_string()
}

fn write(dir: &Path, rel: &str, text: &str) {
    let p = dir.join(rel);
    std::fs::create_dir_all(p.parent().unwrap()).unwrap();
    std::fs::write(p, text).unwrap();
}

struct Server {
    port: u16,
    seen: Arc<Mutex<Vec<(String, String)>>>,
    mode: Arc<AtomicU8>,
    /// 応答しないままの接続を、相手（Git）が切った回数
    dropped: Arc<AtomicU8>,
    /// マージリクエスト 1 の（分岐点, 最新）
    mr: Arc<Mutex<(String, String)>>,
}

fn serve(root: PathBuf) -> Server {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let mode = Arc::new(AtomicU8::new(OK));
    let dropped = Arc::new(AtomicU8::new(0));
    let mr = Arc::new(Mutex::new((String::new(), String::new())));
    let (seen2, mode2, dropped2, mr2) = (seen.clone(), mode.clone(), dropped.clone(), mr.clone());
    std::thread::spawn(move || {
        for s in l.incoming() {
            let Ok(mut s) = s else { continue };
            let (seen, mode, dropped, root, mr) = (seen2.clone(), mode2.clone(), dropped2.clone(), root.clone(), mr2.clone());
            std::thread::spawn(move || {
                let mut rd = BufReader::new(s.try_clone().unwrap());
                let mut line = String::new();
                if rd.read_line(&mut line).unwrap_or(0) == 0 {
                    return;
                }
                let mut it = line.split_whitespace();
                let (method, target) = (it.next().unwrap_or("").to_string(), it.next().unwrap_or("").to_string());
                let mut headers: Vec<(String, String)> = Vec::new();
                loop {
                    let mut h = String::new();
                    if rd.read_line(&mut h).unwrap_or(0) == 0 || h.trim().is_empty() {
                        break;
                    }
                    if let Some((k, v)) = h.split_once(':') {
                        headers.push((k.trim().to_ascii_lowercase(), v.trim().to_string()));
                    }
                }
                let get = |k: &str| headers.iter().find(|h| h.0 == k).map(|h| h.1.clone()).unwrap_or_default();
                seen.lock().unwrap().push((target.clone(), get("authorization")));
                if get("expect").eq_ignore_ascii_case("100-continue") {
                    let _ = s.write_all(b"HTTP/1.1 100 Continue\r\n\r\n");
                }
                let mut body = Vec::new();
                if get("transfer-encoding").contains("chunked") {
                    loop {
                        let mut n = String::new();
                        rd.read_line(&mut n).unwrap();
                        let n = usize::from_str_radix(n.trim(), 16).unwrap();
                        let mut b = vec![0; n + 2];
                        rd.read_exact(&mut b).unwrap();
                        if n == 0 {
                            break;
                        }
                        body.extend_from_slice(&b[..n]);
                    }
                } else {
                    body = vec![0; get("content-length").parse().unwrap_or(0)];
                    rd.read_exact(&mut body).unwrap();
                }
                let (path, query) = target.split_once('?').unwrap_or((&target, ""));
                let git_path = path.contains(".git/");
                let reply = |s: &mut std::net::TcpStream, status: &str, kind: &str, b: &[u8]| {
                    let _ = s.write_all(format!("HTTP/1.1 {status}\r\nContent-Type: {kind}\r\nContent-Length: {}\r\nConnection: close\r\n\r\n", b.len()).as_bytes());
                    let _ = s.write_all(b);
                };
                if path.ends_with("/merge_requests/1") {
                    let (b, h) = mr.lock().unwrap().clone();
                    return reply(&mut s, "200 OK", "application/json", format!(r#"{{"iid":1,"title":"t","diff_refs":{{"base_sha":"{b}","head_sha":"{h}"}},"changes_count":"1000+"}}"#).as_bytes());
                }
                // プロジェクト（既定のブランチ）
                if path.ends_with("/projects/grp%2Fsub%2Fdocs") {
                    return reply(&mut s, "200 OK", "application/json", br#"{"id":1,"name":"docs","path_with_namespace":"grp/sub/docs","default_branch":"main","web_url":""}"#);
                }
                if !git_path {
                    return reply(&mut s, "200 OK", "application/json", b"[]");
                }
                match mode.load(Ordering::SeqCst) {
                    FORBIDDEN => return reply(&mut s, "403 Forbidden", "text/plain", b"Access denied"),
                    HANG => {
                        let mut b = [0u8; 1];
                        let _ = rd.read(&mut b);
                        dropped.fetch_add(1, Ordering::SeqCst);
                        return;
                    }
                    _ => {}
                }
                let mut c = Command::new("git")
                    .args(["-c", "safe.bareRepository=all", "-c", "safe.directory=*", "http-backend"])
                    .env("GIT_PROJECT_ROOT", &root)
                    .env("GIT_HTTP_EXPORT_ALL", "1")
                    .env("PATH_INFO", path)
                    .env("QUERY_STRING", query)
                    .env("REQUEST_METHOD", &method)
                    .env("CONTENT_TYPE", get("content-type"))
                    .env("CONTENT_LENGTH", body.len().to_string())
                    .env("HTTP_CONTENT_ENCODING", get("content-encoding"))
                    .env("GIT_PROTOCOL", get("git-protocol"))
                    .stdin(Stdio::piped())
                    .stdout(Stdio::piped())
                    .spawn()
                    .unwrap();
                let mut stdin = c.stdin.take().unwrap();
                let w = std::thread::spawn(move || {
                    let _ = stdin.write_all(&body);
                });
                let out = c.wait_with_output().unwrap().stdout;
                let _ = w.join();
                let cut = out.windows(4).position(|w| w == b"\r\n\r\n").expect("http-backend の応答");
                let head = String::from_utf8_lossy(&out[..cut]).to_string();
                let pick = |k: &str| head.lines().find_map(|l| l.strip_prefix(k).map(|v| v.trim().to_string()));
                reply(&mut s, &pick("Status:").unwrap_or("200 OK".into()), &pick("Content-Type:").unwrap_or("text/plain".into()), &out[cut + 4..]);
            });
        }
    });
    Server { port, seen, mode, dropped, mr }
}

#[test]
fn folder_compare_by_git_listing() {
    let tmp = std::env::temp_dir().join(format!("emr-gitlab-git-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    let work = tmp.join("work");
    std::fs::create_dir_all(&work).unwrap();
    emr_lib::applog::use_dir(tmp.clone());
    http::use_route_file(tmp.join("route.json"));
    diskcache::use_dir(tmp.join("cache"));
    git::use_dir(tmp.join("git"));

    // フォルダの数（大きな規模で測るときは EMR_FOLDERS=12500 など）
    let n: usize = std::env::var("EMR_FOLDERS").ok().and_then(|v| v.parse().ok()).unwrap_or(300);
    // 左：300 フォルダ × 4 ファイル。右：全フォルダの 1 ファイルを変え、フォルダを 1 つ消して 1 つ足す
    run(&work, &["init", "-q", "-b", "main"]);
    for d in 0..n {
        for f in 0..4 {
            write(&work, &format!("資料/章{d:03}/節 {f}.md"), &format!("本文 {d}-{f}"));
        }
    }
    write(&work, "同じ/a.md", "same");
    write(&work, "消す/深い/b.md", "gone");
    run(&work, &["add", "-A"]);
    run(&work, &["commit", "-q", "-m", "left"]);
    let left = run(&work, &["rev-parse", "HEAD"]);
    run(&work, &["tag", "-a", "-m", "注釈付き", "v1", &left]);
    for d in 0..n {
        write(&work, &format!("資料/章{d:03}/節 0.md"), "変更後");
    }
    std::fs::remove_dir_all(work.join("消す")).unwrap();
    write(&work, "増えた/c.md", "new");
    run(&work, &["add", "-A"]);
    run(&work, &["commit", "-q", "-m", "right"]);
    let right = run(&work, &["rev-parse", "HEAD"]);
    // コピー：資料フォルダをまるごと増やす
    run(&work, &["read-tree", "--prefix=コピー/", "HEAD:資料"]);
    let tree = run(&work, &["write-tree"]);
    let copied = run(&work, &["commit-tree", &tree, "-p", "HEAD", "-m", "copy"]);
    run(&work, &["update-ref", "refs/heads/copy", &copied]);
    let bare = tmp.join("srv").join("grp").join("sub").join("docs.git");
    std::fs::create_dir_all(bare.parent().unwrap()).unwrap();
    run(&tmp, &["clone", "-q", "--bare", work.to_str().unwrap(), bare.to_str().unwrap()]);
    run(&bare, &["--git-dir", ".", "config", "uploadpack.allowFilter", "true"]);
    run(&bare, &["--git-dir", ".", "config", "uploadpack.allowAnySHA1InWant", "true"]);

    let sv = serve(tmp.join("srv"));
    let approved = approve_with(&format!("http://127.0.0.1:{}", sv.port), |_| true).unwrap().unwrap();
    let client = || Client::new(approved.clone(), Auth::Token("glpat-secret".into())).with_git(true);
    let opts = FolderCompareOptions::default();
    let take = || std::mem::take(&mut *sv.seen.lock().unwrap());

    // 1. Git だけで比べる（API は呼ばない）
    let t0 = Instant::now();
    let r = client().compare_folders(PROJECT, &left, &right, "", None, &opts).unwrap();
    println!("受け取りと比較: {:?}", t0.elapsed());
    assert_eq!(r.summary.different as usize, n);
    let row = |p: &str| r.entries.iter().find(|e| e.rel_path == p).map(|e| (e.is_dir, e.status.clone()));
    // 同じフォルダの中も出す（全体で 10 万件まで）
    let shown = n * 5 < 90_000;
    assert_eq!(row("同じ/a.md"), shown.then_some((false, EntryStatus::Identical)));
    assert_eq!(r.summary.identical as usize, n * 3 + 1 + shown as usize, "変わらないファイルと、同じフォルダ 1 つ");
    assert_eq!(row("消す"), Some((true, EntryStatus::LeftOnly)));
    assert_eq!(row("増えた"), Some((true, EntryStatus::RightOnly)));
    assert_eq!(row("同じ"), Some((true, EntryStatus::Identical)));
    // 片側にしか無いフォルダの中のファイルも、一度に出す
    assert!(r.complete);
    assert_eq!(row("消す/深い/b.md"), Some((false, EntryStatus::LeftOnly)));
    assert_eq!(row("増えた/c.md"), Some((false, EntryStatus::RightOnly)));
    assert_eq!((r.summary.left_only, r.summary.right_only), (2, 2));
    let s = take();
    assert!(s.iter().all(|x| x.0.starts_with("/grp/sub/docs.git/")), "Git 以外の要求: {s:?}");
    assert!(s.len() <= 4, "要求が多い: {s:?}");
    assert!(s.iter().all(|x| x.1.starts_with("Basic ")), "トークンを渡していない");

    // 2. ファイルの中身は受け取っていない・トークンを書き残していない
    let saved = git::stored();
    println!("保存した大きさ: {} KB・要求 {} 回", saved[0].bytes / 1024, s.len());
    assert_eq!(saved.len(), 1);
    assert_eq!(saved[0].project, PROJECT);
    let dir = tmp.join("git").join(&saved[0].id);
    let objects = run(&tmp, &["--git-dir", dir.to_str().unwrap(), "cat-file", "--batch-all-objects", "--batch-check"]);
    assert!(objects.contains(" tree ") && !objects.contains(" blob "), "中身まで受け取っている");
    let config = std::fs::read_to_string(dir.join("config")).unwrap();
    assert!(!config.contains("glpat") && !config.contains("Basic"), "{config}");

    // 3. 2 回目と、片側だけのフォルダの中は通信しない。MR の変更ファイルも同じ一覧から求める
    client().compare_folders(PROJECT, &left, &right, "資料", None, &opts).unwrap();
    let inside = client().folder_files(PROJECT, &left, "", "消す", true, &opts).unwrap();
    assert_eq!(inside.iter().map(|e| e.rel_path.as_str()).collect::<Vec<_>>(), vec!["消す/深い/b.md"]);
    assert_eq!(client().changes_by_tree(PROJECT, &left, &right).unwrap().len(), n + 2);
    // マージリクエストから：変更したフォルダが左（マージ先）にまだ無い・右（変更後）でもう無い
    let names = |r: &emr_lib::folder::FolderCompareResult, st: EntryStatus| r.entries.iter().filter(|e| e.status == st).map(|e| e.rel_path.clone()).collect::<Vec<_>>();
    let a = client().compare_folders(PROJECT, &left, &right, "増えた", None, &opts).unwrap();
    assert_eq!((names(&a, EntryStatus::RightOnly), a.entries.len()), (vec!["c.md".to_string()], 1));
    assert!(a.complete && a.left_root.ends_with(":増えた"), "{}", a.left_root);
    let a = client().compare_folders(PROJECT, &left, &right, "消す", None, &opts).unwrap();
    assert_eq!((names(&a, EntryStatus::LeftOnly), a.entries.len()), (vec!["深い".to_string(), "深い/b.md".to_string()], 2));
    // 左右個別指定から：左右で別のフォルダ・別の版。行はそれぞれのフォルダからの相対パス
    let a = client().compare_folders(PROJECT, &left, &right, "消す", Some("増えた"), &opts).unwrap();
    assert_eq!(names(&a, EntryStatus::LeftOnly), vec!["深い", "深い/b.md"]);
    assert_eq!(names(&a, EntryStatus::RightOnly), vec!["c.md"]);
    assert!(a.left_root.ends_with(":消す") && a.right_root.ends_with(":増えた"), "{} {}", a.left_root, a.right_root);
    // 左はリポジトリ全体、右はその中のフォルダ
    let a = client().compare_folders(PROJECT, &left, &right, "", Some("同じ"), &opts).unwrap();
    assert_eq!(names(&a, EntryStatus::RightOnly), vec!["a.md"]);
    assert_eq!(a.summary.left_only as usize, 3 + n * 4 + 2, "フォルダ 3 つとその中のファイル");
    // 左右で同じフォルダを選んだとき
    let a = client().compare_folders(PROJECT, &left, &right, "同じ", Some("同じ"), &opts).unwrap();
    assert_eq!((names(&a, EntryStatus::Identical), a.entries.len()), (vec!["a.md".to_string()], 1));
    assert!(take().is_empty(), "2 回目は通信しない");

    // 4. 消すと、次はまた受け取る
    assert!(git::delete(Some(&saved[0].id)).unwrap() > 0);
    assert!(git::stored().is_empty() && !dir.exists());
    client().compare_folders(PROJECT, &left, &right, "", None, &opts).unwrap();
    assert!(!take().is_empty());
    assert!(git::delete(None).unwrap() > 0);
    assert!(git::stored().is_empty());

    // フォルダをまるごとコピーした MR も、変更ファイルを Git だけで求める
    *sv.mr.lock().unwrap() = (right.clone(), copied.clone());
    take();
    let t0 = Instant::now();
    let mr = client().merge_request(PROJECT, 1).unwrap();
    println!("コピーした MR（{} 件）: {:?}", mr.changes.len(), t0.elapsed());
    assert_eq!(mr.changes.len(), n * 4);
    assert!(mr.changes.iter().all(|c| c.new_file && c.new_path.starts_with("コピー/")));
    let s = take();
    assert!(s.iter().all(|x| x.0.contains(".git/") || x.0.ends_with("/merge_requests/1")) && s.len() <= 4, "{s:?}");
    // フォルダ比較と、片側だけのフォルダの中身も通信せずに出す
    let t0 = Instant::now();
    let r = client().compare_folders(PROJECT, &right, &copied, "", None, &opts).unwrap();
    println!("コピーのフォルダ比較: {:?}", t0.elapsed());
    assert_eq!((r.summary.different, r.summary.right_only), (0, 1 + n * 4));
    // 別の名前のフォルダへコピーしたもの（左右個別指定）：中身が同じなら、中のファイルまで同一で出る
    let r = client().compare_folders(PROJECT, &right, &copied, "資料", Some("コピー"), &opts).unwrap();
    assert_eq!((r.summary.different, r.summary.left_only, r.summary.right_only), (0, 0, 0));
    let file = r.entries.iter().find(|e| e.rel_path == "章000/節 0.md");
    assert_eq!(file.map(|e| e.status.clone()), shown.then_some(EntryStatus::Identical));
    assert_eq!(r.summary.identical as usize, if shown { n * 5 } else { n });
    let t0 = Instant::now();
    assert_eq!(client().folder_files(PROJECT, &copied, "", "コピー", false, &opts).unwrap().len(), n * 4);
    println!("コピーしたフォルダの中: {:?}", t0.elapsed());
    let t0 = Instant::now();
    assert_eq!(client().files(PROJECT, &copied).unwrap().len(), n * 8 + 2);
    println!("ファイルの一覧: {:?}", t0.elapsed());
    assert!(take().is_empty());
    // フォルダを開くときも、受け取った一覧を読む（通信しない）
    let level = client().tree(PROJECT, &copied, "資料").unwrap();
    assert_eq!((level.len(), level[0].path.as_str(), level[0].kind.as_str()), (n, "資料/章000", "tree"));
    assert!(take().is_empty());
    // 無いフォルダ・上限（API には戻らない）
    assert!(client().folder_files(PROJECT, &copied, "", "無い", false, &opts).unwrap().is_empty());

    // ブランチ：Git で 1 回で全部。既定のブランチは、プロジェクトの情報から（API 1 回）
    let b = client().branches(PROJECT, "").unwrap();
    assert_eq!(b.iter().map(|x| (x.name.as_str(), x.default)).collect::<Vec<_>>(), vec![("main", true), ("copy", false)]);
    assert_eq!(b[0].commit.as_ref().map(|c| c.id.as_str()), Some(right.as_str()));
    let s = take();
    assert!(s.iter().all(|x| x.0.contains(".git/") || x.0.ends_with("/projects/grp%2Fsub%2Fdocs")), "{s:?}");
    assert_eq!(s.iter().filter(|x| x.0.starts_with("/api/")).count(), 1, "{s:?}");
    // 検索とブランチ名からコミットは、確かめたものから（通信しない）。［更新］（すべて読み込む）では確かめ直す
    assert_eq!(client().branches(PROJECT, "^CO").unwrap().iter().map(|x| x.name.as_str()).collect::<Vec<_>>(), vec!["copy"]);
    assert_eq!(client().resolve(PROJECT, "main").unwrap().id, right);
    assert!(take().is_empty());
    client().branches(PROJECT, "").unwrap();
    assert_eq!(take().iter().filter(|x| x.0.starts_with("/api/")).count(), 0, "既定のブランチは覚えている");
    // タグ（注釈付きはコミットにする）
    assert_eq!(client().resolve(PROJECT, "v1").unwrap().id, left);
    assert!(take().iter().all(|x| x.0.contains(".git/")));
    // ブランチ名のフォルダ・無いフォルダ
    let top = client().tree(PROJECT, "main", "").unwrap();
    assert_eq!(top.iter().map(|i| i.name.as_str()).collect::<Vec<_>>(), vec!["同じ", "増えた", "資料"]);
    assert_eq!(client().tree(PROJECT, "main", "無い").unwrap_err().status, Some(404));
    assert!(take().is_empty());
    // ファイルの中身：開くファイルの分だけ受け取る。2 回目は通信しない
    let d = client().read_file(PROJECT, &right, "増えた/c.md").unwrap();
    assert_eq!((d.text.as_str(), d.readonly), ("new", true));
    let s = take();
    assert!(!s.is_empty() && s.iter().all(|x| x.0.contains(".git/")), "{s:?}");
    assert_eq!(client().read_file(PROJECT, &right, "増えた/c.md").unwrap().text, "new");
    assert_eq!(client().read_file(PROJECT, &right, "増えた/無い.md").unwrap_err().status, Some(404));
    assert!(take().is_empty());
    let lists = git::stored().into_iter().find(|x| x.project == PROJECT).unwrap();
    let objects = run(&tmp, &["--git-dir", tmp.join("git").join(&lists.id).to_str().unwrap(), "cat-file", "--batch-all-objects", "--batch-check"]);
    assert_eq!(objects.matches(" blob ").count(), 1, "開いたファイルの中身だけ");
    // 比較の左右をまとめて受け取る。追加されたファイルの反対側（NULL_SHA）は空。2 回目は通信しない
    let items = vec![(left.clone(), "同じ/a.md".to_string()), (right.clone(), "同じ/a.md".to_string()), (api::NULL_SHA.to_string(), "増えた/c.md".to_string()), (right.clone(), "増えた/c.md".to_string())];
    let docs = client().read_files(PROJECT, &items).unwrap();
    assert_eq!(docs.iter().map(|d| d.text.as_str()).collect::<Vec<_>>(), vec!["same", "same", "", "new"]);
    assert!(take().iter().all(|x| x.0.contains(".git/")));
    assert_eq!(client().read_files(PROJECT, &items).unwrap().len(), 4);
    assert!(take().is_empty());
    // 先読み（MR の変更ファイル）：手元に無い中身だけを、まとめて少ない要求で受け取る。そのあと開くときは通信しない
    let mut items: Vec<(String, String)> = Vec::new();
    for d in 0..n {
        let p = format!("資料/章{d:03}/節 0.md");
        items.push((left.clone(), p.clone()));
        items.push((right.clone(), p));
    }
    items.push((right.clone(), "同じ/a.md".to_string()));
    items.push((api::NULL_SHA.to_string(), "増えた/c.md".to_string()));
    // 手元だけを読む読み方：まだ受け取っていない中身は取りに行かずに失敗する
    let not_yet = vec![(left.clone(), "資料/章005/節 0.md".to_string())];
    assert_eq!(client().read_files_as(PROJECT, &not_yet, false).unwrap_err().message, git::NOT_HERE);
    take();
    let t0 = Instant::now();
    let seen = std::sync::Arc::new(std::sync::Mutex::new(Vec::<u32>::new()));
    let sink = seen.clone();
    let p = client()
        .with_progress(Some(std::sync::Arc::new(move |pr: api::Progress| sink.lock().unwrap().extend(pr.items))))
        .prefetch_files(PROJECT, &items)
        .unwrap();
    // そろったファイルの番号は、追加・削除の反対側（NULL_SHA）以外のすべてを 1 回ずつ知らせる
    let mut got = seen.lock().unwrap().clone();
    got.sort_unstable();
    let want: Vec<u32> = (0..items.len() as u32).filter(|&i| items[i as usize].0 != api::NULL_SHA).collect();
    assert_eq!(got, want);
    println!("先読み {} 件: {:?}", p.fetched, t0.elapsed());
    // 右の「変更後」は全フォルダで同じ中身（1 つに数える）。同じ/a.md は受け取り済み
    assert_eq!((p.total, p.had, p.fetched, p.error.as_deref(), p.unused), (n + 2, 1, n + 1, None, false));
    let s = take();
    assert!(s.iter().all(|x| x.0.contains(".git/")), "{s:?}");
    println!("先読みの要求: {} 回", s.len());
    // 先読みのあと、pack をまとめて引ける索引ができている
    let store = git::stored().into_iter().find(|x| !x.project.ends_with("（ブランチの流れ）")).unwrap();
    assert!(tmp.join("git").join(&store.id).join("objects").join("pack").join("multi-pack-index").is_file(), "索引が無い");
    assert!(s.len() <= 16, "要求が多い（{} 回）", s.len());
    assert_eq!(client().read_file(PROJECT, &left, "資料/章005/節 0.md").unwrap().text, "本文 5-0");
    assert_eq!(client().read_file(PROJECT, &right, "資料/章007/節 0.md").unwrap().text, "変更後");
    assert!(take().is_empty(), "先読みした中身を取りに行っている");
    // 先読み済みなら、手元だけを読む読み方でも読める
    assert_eq!(client().read_files_as(PROJECT, &not_yet, false).unwrap()[0].text, "本文 5-0");
    // もう一度：すべて手元にあるので通信しない
    let p = client().prefetch_files(PROJECT, &items).unwrap();
    assert_eq!((p.had, p.fetched), (n + 2, 0));
    assert!(take().iter().all(|x| !x.0.contains("git-upload-pack") || x.0.contains("info/refs")), "中身を受け取り直している");
    // 中身の違う 2 つのファイル：まとめれば Git の受け取りは 1 回（1 つずつなら 2 回）
    let pair = vec![(left.clone(), "資料/章001/節 0.md".to_string()), (right.clone(), "資料/章001/節 0.md".to_string())];
    for _ in 0..3 {
        let t0 = Instant::now();
        client().read_files(PROJECT, &pair).unwrap();
        println!("先読み済みの 2 ファイルを開く: {:?}", t0.elapsed());
    }
    assert_eq!(client().read_files(PROJECT, &pair).unwrap().iter().map(|d| d.text.as_str()).collect::<Vec<_>>(), vec!["本文 1-0", "変更後"]);
    let batch = take();
    client().read_file(PROJECT, &left, "資料/章002/節 0.md").unwrap();
    client().read_file(PROJECT, &left, "資料/章003/節 0.md").unwrap();
    let singles = take();
    assert_eq!(batch.len() * 2, singles.len(), "{batch:?} / {singles:?}");
    assert_eq!(client().read_files(PROJECT, &[(right.clone(), "増えた/無い.md".to_string())]).unwrap_err().status, Some(404));
    // ブランチの流れ：コミットだけを、別の保存先に受け取る
    let g = client().all_commits(PROJECT, 1).unwrap();
    assert_eq!(g.commits.iter().map(|c| c.id.as_str()).collect::<Vec<_>>(), vec![copied.as_str(), right.as_str(), left.as_str()]);
    assert_eq!((g.commits[0].parent_ids.clone(), g.commits[0].short_id.len(), g.has_more), (vec![right.clone()], 8, false));
    assert_eq!((g.commits[0].title.as_str(), g.commits[0].author_name.as_str()), ("copy", "Tester"));
    assert!(take().iter().all(|x| x.0.contains(".git/")));
    let log = git::stored().into_iter().find(|x| x.project.ends_with("（ブランチの流れ）")).unwrap();
    let objects = run(&tmp, &["--git-dir", tmp.join("git").join(&log.id).to_str().unwrap(), "cat-file", "--batch-all-objects", "--batch-check"]);
    assert!(objects.contains(" commit ") && !objects.contains(" tree ") && !objects.contains(" blob "), "コミットだけ: {objects}");
    assert!(client().all_commits(PROJECT, 2).unwrap().commits.is_empty());
    git::delete(None).unwrap();

    // コミットメッセージ：MR の範囲のコミットと、行ごとのコミット（Git だけで求め、ファイルの中身は要る版だけ受け取る）
    let commit = |msg: &str| {
        run(&work, &["add", "-A"]);
        run(&work, &["commit", "-q", "-m", msg]);
        run(&work, &["rev-parse", "HEAD"])
    };
    run(&work, &["checkout", "-q", "-b", "mr", &right]);
    write(&work, "mr/a.md", "1\n2\n3\n");
    write(&work, "mr/old.md", "x\ny\nz\n");
    let mr_base = commit("土台");
    write(&work, "mr/a.md", "1\n二\n3\n");
    commit("二行目を直す");
    // 1 つのコミットでファイルを消して、別のファイルを足す（blame は名前の変更かどうかを、消したファイルの中身と比べて確かめる）
    std::fs::remove_file(work.join("mr/old.md")).unwrap();
    write(&work, "mr/new.md", "p\nq\n");
    commit("置き換え");
    // 最初に受け取る深さ（64）では分岐点に届かない数
    for i in 0..70 {
        write(&work, "mr/b.md", &format!("{i}\n"));
        commit(&format!("b {i}"));
    }
    write(&work, "mr/a.md", "1\n二\n3\n四\n");
    let mr_head = commit("四行目を足す");
    run(&work, &["push", "-q", bare.to_str().unwrap(), "mr"]);
    take();
    let t0 = Instant::now();
    let log = client().range_log(PROJECT, &mr_base, &mr_head).unwrap().expect("Git で求める");
    println!("範囲のコミット {} 件: {:?}", log.commits.len(), t0.elapsed());
    assert_eq!(log.commits.len(), 73);
    assert_eq!(log.commits[0].id, mr_head);
    let latest = |p: &str| log.files.iter().find(|f| f.0 == p).map(|f| log.commits[f.1].title.clone());
    assert_eq!(latest("mr/a.md").as_deref(), Some("四行目を足す"));
    assert_eq!(latest("mr/b.md").as_deref(), Some("b 69"));
    assert_eq!(latest("mr/old.md").as_deref(), Some("置き換え"), "消したファイルは、消したコミット");
    assert_eq!(latest("増えた/c.md"), None, "範囲の外");
    let s = take();
    assert!(s.iter().all(|x| x.0.contains(".git/")) && s.len() <= 10, "{s:?}");
    let b = client().blame(PROJECT, &mr_base, &mr_head, "mr/a.md", None).unwrap().expect("Git で求める");
    let titles: Vec<Option<&str>> = b.lines.iter().map(|&i| (i >= 0).then(|| b.commits[i as usize].title.as_str())).collect();
    assert_eq!(titles, vec![None, Some("二行目を直す"), None, Some("四行目を足す")]);
    assert_eq!(b.commits[0].author_name, "Tester");
    let s = take();
    assert!(s.iter().all(|x| x.0.contains(".git/")) && s.len() <= 4, "{s:?}");
    let lists = git::stored().into_iter().find(|x| x.project == PROJECT).unwrap();
    let objects = run(&tmp, &["--git-dir", tmp.join("git").join(&lists.id).to_str().unwrap(), "cat-file", "--batch-all-objects", "--batch-check"]);
    assert_eq!(objects.matches(" blob ").count(), 3, "a.md の 3 つの版だけ: {objects}");
    // 足したファイル：同じコミットで消したファイルの中身もまとめて受け取り、blame が止まらない
    let nb = client().blame(PROJECT, &mr_base, &mr_head, "mr/new.md", None).unwrap().expect("Git で求める");
    assert_eq!(nb.lines.iter().map(|&i| nb.commits[i as usize].title.as_str()).collect::<Vec<_>>(), vec!["置き換え", "置き換え"]);
    take();
    // 2 回目は通信しない
    assert_eq!(client().range_log(PROJECT, &mr_base, &mr_head).unwrap().unwrap(), log);
    assert_eq!(client().blame(PROJECT, &mr_base, &mr_head, "mr/a.md", None).unwrap().unwrap(), b);
    assert!(take().is_empty(), "2 回目に通信している");
    // 古い側（左）：その版の行ごとの、過去 256 コミットの中で最後に変えたコミット（MR の範囲より前のコミットも出す）
    let ob = client().blame_old(PROJECT, &mr_head, "mr/a.md", 256).unwrap().expect("Git で求める");
    assert_eq!(ob.lines.iter().map(|&i| ob.commits[i as usize].title.as_str()).collect::<Vec<_>>(), vec!["土台", "二行目を直す", "土台", "四行目を足す"]);
    let s = take();
    assert!(s.iter().all(|x| x.0.contains(".git/")) && s.len() <= 4, "{s:?}");
    assert_eq!(client().blame_old(PROJECT, &mr_head, "mr/a.md", 256).unwrap().unwrap(), ob);
    assert!(take().is_empty(), "2 回目に通信している");
    // さかのぼる数を減らすと、それより前に変えた行には出さない（四行目を足すから 2 個前までなら、b 68・b 69・四行目を足す）
    let near = client().blame_old(PROJECT, &mr_head, "mr/a.md", 3).unwrap().unwrap();
    assert_eq!(near.lines, vec![-1, -1, -1, 0]);
    assert_eq!(near.commits[0].title, "四行目を足す");
    assert!(client().blame_old(PROJECT, &mr_head, "mr/a.md", 0).is_err());
    take();
    // 分かれたブランチどうし（左が右の祖先でない）は、分岐点からの範囲
    let side = client().range_log(PROJECT, &copied, &mr_head).unwrap().unwrap();
    assert_eq!(side.commits.len(), 74);
    git::delete(None).unwrap();
    take();
    // 古い側だけを、何も受け取っていない状態から：歴史（過去 256 コミット）と、要る版の中身だけ
    let t0 = Instant::now();
    assert_eq!(client().blame_old(PROJECT, &mr_head, "mr/a.md", 256).unwrap().unwrap(), ob);
    let s = take();
    println!("古い側の blame（初回）: {:?} 要求 {} 回", t0.elapsed(), s.len());
    assert!(s.iter().all(|x| x.0.contains(".git/")) && s.len() <= 8, "{s:?}");
    let lists = git::stored().into_iter().find(|x| x.project == PROJECT).unwrap();
    let objects = run(&tmp, &["--git-dir", tmp.join("git").join(&lists.id).to_str().unwrap(), "cat-file", "--batch-all-objects", "--batch-check"]);
    assert_eq!(objects.matches(" blob ").count(), 3, "a.md の 3 つの版だけ: {objects}");
    git::delete(None).unwrap();
    take();
    // コミットメッセージの先読み：MR の変更ファイルの左右に要る中身をまとめて受け取り、あとで開くときは通信しない
    let files = vec![(Some("mr/a.md".to_string()), Some("mr/a.md".to_string())), (Some("mr/new.md".to_string()), None), (None, Some("mr/old.md".to_string()))];
    let t0 = Instant::now();
    let pf = client().prefetch_notes(PROJECT, &mr_base, &mr_head, &files, 256).unwrap();
    let s = take();
    println!("コミットメッセージの先読み（3 ファイル）: {:?} 要求 {} 回", t0.elapsed(), s.len());
    assert_eq!((pf.total, pf.error.as_deref(), pf.unused), (3, None, false));
    assert!(s.iter().all(|x| x.0.contains(".git/")) && s.len() <= 10, "{s:?}");
    assert_eq!(client().blame(PROJECT, &mr_base, &mr_head, "mr/a.md", None).unwrap().unwrap(), b);
    assert_eq!(client().blame(PROJECT, &mr_base, &mr_head, "mr/new.md", None).unwrap().unwrap(), nb);
    let ob_base = client().blame_old(PROJECT, &mr_base, "mr/a.md", 256).unwrap().unwrap();
    assert_eq!(ob_base.lines.iter().map(|&i| ob_base.commits[i as usize].title.as_str()).collect::<Vec<_>>(), vec!["土台", "土台", "土台"]);
    let s = take();
    assert!(s.is_empty(), "先読みのあとに通信している: {s:?}");
    // 2 回目の先読みは、要る中身がそろっているので受け取らない
    let again = client().prefetch_notes(PROJECT, &mr_base, &mr_head, &files, 256).unwrap();
    assert_eq!((again.had, again.fetched), (3, 0));
    assert!(take().is_empty(), "2 回目の先読みで通信している");
    git::delete(None).unwrap();
    take();
    // 中身の先読みとコミットメッセージの先読みを同時に動かしても、どちらも終わり、あとで開くときは通信しない
    let items: Vec<(String, String)> = vec![(mr_head.clone(), "mr/a.md".into()), (mr_base.clone(), "mr/a.md".into()), (mr_head.clone(), "mr/new.md".into())];
    let t0 = Instant::now();
    let (pa, pb) = std::thread::scope(|sc| {
        let a = sc.spawn(|| client().prefetch_files(PROJECT, &items).unwrap());
        let b = sc.spawn(|| client().prefetch_notes(PROJECT, &mr_base, &mr_head, &files, 256).unwrap());
        (a.join().unwrap(), b.join().unwrap())
    });
    let s = take();
    println!("中身とコミットメッセージの先読み（同時）: {:?} 要求 {} 回", t0.elapsed(), s.len());
    assert_eq!((pa.error.as_deref(), pb.error.as_deref(), pb.total), (None, None, 3));
    assert!(s.iter().all(|x| x.0.contains(".git/")) && s.len() <= 14, "{s:?}");
    assert_eq!(client().blame(PROJECT, &mr_base, &mr_head, "mr/a.md", None).unwrap().unwrap(), b);
    assert_eq!(client().blame_old(PROJECT, &mr_head, "mr/a.md", 256).unwrap().unwrap(), ob);
    assert!(take().is_empty(), "同時の先読みのあとに通信している");
    git::delete(None).unwrap();
    take();

    // 5. ［中止］ですぐ止まり、Git も残らない。止めたあとは使える
    sv.mode.store(HANG, Ordering::SeqCst);
    let op = 7_700_001;
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_secs(2));
        api::request_cancel(op);
    });
    let t0 = Instant::now();
    let e = client().with_op(Some(op)).compare_folders(PROJECT, &left, &right, "", None, &opts).unwrap_err();
    assert_eq!(e.message, api::CANCELLED);
    assert!(t0.elapsed() < Duration::from_secs(4), "中止が遅い: {:?}", t0.elapsed());
    std::thread::sleep(Duration::from_millis(500));
    assert_eq!(sv.dropped.load(Ordering::SeqCst), 1, "Git の通信が残っている");
    api::finish_op(op);
    sv.mode.store(OK, Ordering::SeqCst);
    client().compare_folders(PROJECT, &left, &right, "", None, &opts).unwrap();
    git::delete(None).unwrap();
    take();

    // 6. 権限が無ければ API に戻り、しばらく Git を試さない
    sv.mode.store(FORBIDDEN, Ordering::SeqCst);
    let _ = client().compare_folders(PROJECT, &left, &right, "", None, &opts);
    assert!(take().iter().any(|x| x.0.starts_with("/api/v4/")), "API に戻っていない");
    assert!(git::status().last_error.contains("read_repository"));
    let _ = client().compare_folders(PROJECT, &left, &right, "", None, &opts);
    assert!(take().iter().all(|x| x.0.starts_with("/api/v4/")), "断られたのに Git を試している");
    assert!(git::stored().is_empty(), "使えなかったデータを残さない");

    // 7. 中身の省略に対応していないサーバーでは使わない
    sv.mode.store(OK, Ordering::SeqCst);
    git::forget_failures();
    run(&bare, &["--git-dir", ".", "config", "uploadpack.allowFilter", "false"]);
    let _ = client().compare_folders(PROJECT, &left, &right, "", None, &opts);
    assert!(git::status().last_error.contains("未対応"), "{}", git::status().last_error);

    // 8. 設定がオフなら Git を使わない
    git::forget_failures();
    take();
    let _ = client().with_git(false).compare_folders(PROJECT, &left, &right, "", None, &opts);
    assert!(take().iter().all(|x| x.0.starts_with("/api/v4/")));
    let log = std::fs::read_dir(&tmp).unwrap().flatten().filter(|e| e.path().is_file()).map(|e| std::fs::read_to_string(e.path()).unwrap_or_default()).collect::<String>();
    assert!(!log.contains("glpat-secret") && !log.contains("Basic "), "ログにトークンがある");
}
