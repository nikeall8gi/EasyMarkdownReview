//! GitLab のディスクのキャッシュを、偽の GitLab（127.0.0.1 だけ）に実際に通信して確かめる。
//! キャッシュのオン・オフはアプリ全体で 1 つなので、ほかのテスト（要求の回数を数える）とは別のテスト（別のプロセス）にする。
#![cfg(windows)]

use emr_lib::gitlab::api::{self, Client};
use emr_lib::gitlab::{approve_with, diskcache, http, Auth};
use std::io::{BufRead, BufReader, Write};
use std::net::TcpListener;
use std::sync::{Arc, Mutex};

const P: &str = "grp%2Fdocs";
const BASE: &str = "1111111111111111111111111111111111111111";
const HEAD: &str = "2222222222222222222222222222222222222222";

/// 受けた要求のパスを記録し、決まった JSON を返す偽の GitLab
fn server() -> (u16, Arc<Mutex<Vec<String>>>) {
    let l = TcpListener::bind("127.0.0.1:0").unwrap();
    let port = l.local_addr().unwrap().port();
    let seen = Arc::new(Mutex::new(Vec::new()));
    let seen2 = seen.clone();
    std::thread::spawn(move || {
        for s in l.incoming() {
            let Ok(mut s) = s else { continue };
            let seen3 = seen2.clone();
            std::thread::spawn(move || loop {
                let mut rd = BufReader::new(s.try_clone().unwrap());
                let mut line = String::new();
                if rd.read_line(&mut line).unwrap_or(0) == 0 {
                    break;
                }
                let target = line.split_whitespace().nth(1).unwrap_or("").to_string();
                loop {
                    let mut h = String::new();
                    if rd.read_line(&mut h).unwrap_or(0) == 0 || h.trim().is_empty() {
                        break;
                    }
                }
                seen3.lock().unwrap().push(target.clone());
                let path = target.split('?').next().unwrap_or("");
                let body = if path == format!("/api/v4/projects/{P}/merge_requests/1") {
                    format!(r#"{{"iid":1,"title":"t","diff_refs":{{"base_sha":"{BASE}","head_sha":"{HEAD}"}},"changes_count":"2"}}"#)
                } else if path == format!("/api/v4/projects/{P}/merge_requests/1/diffs") {
                    r#"[{"old_path":"a.md","new_path":"a.md"},{"old_path":"b.md","new_path":"c.md","renamed_file":true}]"#.to_string()
                } else if path == format!("/api/v4/projects/{P}/repository/tree") {
                    r#"[{"name":"x.md","path":"docs/x.md","type":"blob","id":"abc"}]"#.to_string()
                } else {
                    "[]".to_string()
                };
                let resp = format!("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\n\r\n{}", body.len(), body);
                if s.write_all(resp.as_bytes()).is_err() {
                    break;
                }
            });
        }
    });
    (port, seen)
}

fn count(seen: &Arc<Mutex<Vec<String>>>, part: &str) -> usize {
    seen.lock().unwrap().iter().filter(|t| t.contains(part)).count()
}

#[test]
fn saved_lists_are_used_next_time_and_damage_is_refetched() {
    let tmp = std::env::temp_dir().join(format!("emr-gitlab-cache-it-{}", std::process::id()));
    let _ = std::fs::remove_dir_all(&tmp);
    std::fs::create_dir_all(&tmp).unwrap();
    emr_lib::applog::use_dir(tmp.clone());
    http::use_route_file(tmp.join("gitlab-route.json"));
    diskcache::use_dir(tmp.join("cache"));
    diskcache::apply_settings(&serde_json::json!({}));
    assert!(diskcache::enabled(), "既定はオン");

    let (port, seen) = server();
    let approved = approve_with(&format!("http://127.0.0.1:{port}"), |_| true).unwrap().unwrap();
    let c = Client::new(approved, Auth::Token("t".into()));

    // 1 回目：GitLab から取って保存する
    let d1 = c.merge_request("grp/docs", 1).unwrap();
    assert_eq!(d1.changes.len(), 2);
    assert_eq!(count(&seen, "/diffs"), 1);
    let t1 = c.tree("grp/docs", HEAD, "docs").unwrap();
    assert_eq!(count(&seen, "/repository/tree"), 1);

    // アプリを起動し直した（メモリは空）：MR の情報だけ取り、変更ファイル・フォルダの一覧は PC から
    api::clear_memory_cache();
    let d2 = c.merge_request("grp/docs", 1).unwrap();
    assert_eq!(d2.changes, d1.changes, "保存したものと同じ");
    assert_eq!(count(&seen, "/diffs"), 1, "変更ファイルは取りに行かない");
    let mr_info = seen.lock().unwrap().iter().filter(|t| t.split('?').next() == Some(format!("/api/v4/projects/{P}/merge_requests/1").as_str())).count();
    assert_eq!(mr_info, 2, "MR の情報は毎回取る（新しいコミットに気づくため）");
    assert_eq!(c.tree("grp/docs", HEAD, "docs").unwrap(), t1);
    assert_eq!(count(&seen, "/repository/tree"), 1, "フォルダの一覧は取りに行かない");

    // 保存したファイルを壊すと、使わずに消して GitLab から取り直す
    let dir = tmp.join("cache");
    for e in std::fs::read_dir(&dir).unwrap().flatten() {
        let mut b = std::fs::read(e.path()).unwrap();
        let n = b.len();
        b[n - 2] ^= 0x55;
        std::fs::write(e.path(), b).unwrap();
    }
    api::clear_memory_cache();
    assert_eq!(c.merge_request("grp/docs", 1).unwrap().changes, d1.changes);
    assert_eq!(count(&seen, "/diffs"), 2, "壊れていたので取り直す");
    assert_eq!(c.tree("grp/docs", HEAD, "docs").unwrap(), t1);
    assert_eq!(count(&seen, "/repository/tree"), 2);

    // ブランチ名で指定したフォルダの一覧は保存しない（中身が変わるため）
    c.tree("grp/docs", "main", "docs").unwrap();
    c.tree("grp/docs", "main", "docs").unwrap();
    assert_eq!(count(&seen, "ref=main"), 2);

    // 消去すると、次はまた取りに行く
    assert!(diskcache::clear() > 0);
    assert_eq!(diskcache::info().files, 0);
    api::clear_memory_cache();
    c.merge_request("grp/docs", 1).unwrap();
    assert_eq!(count(&seen, "/diffs"), 3);
    let _ = std::fs::remove_dir_all(&tmp);
}
