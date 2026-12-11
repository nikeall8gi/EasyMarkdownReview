//! 外部通信禁止の検査（必須テスト）。
//!
//! 「ユーザーの承認なしに外部へアクセスしない」「開いた情報を外部へ送らない」ことを、
//! 依存関係・ソースコード・WebView の設定・承認フローの各層で確認する。
//!
//! 例外は GitLab 連携だけ。Windows 標準の WinHTTP を src/gitlab/http.rs の 1 か所からだけ使い、
//! 接続先の承認（Approved）なしには呼び出せない。実際の通信の検査は tests/gitlab_mock.rs。

use emr_lib::netpolicy::{self, Target};
use std::cell::Cell;
use std::fs;
use std::path::{Path, PathBuf};
use std::process::Command;

fn crate_dir() -> PathBuf {
    PathBuf::from(env!("CARGO_MANIFEST_DIR"))
}

fn read(rel: &str) -> String {
    let p = crate_dir().join(rel);
    fs::read_to_string(&p).unwrap_or_else(|e| panic!("{} を読めません: {}", p.display(), e))
}

/// 通信機能を持つクレート（1 つでも依存ツリーに入ったら失敗）
const FORBIDDEN_CRATES: &[&str] = &[
    "reqwest",
    "ureq",
    "hyper",
    "hyper-util",
    "isahc",
    "curl",
    "curl-sys",
    "attohttpc",
    "minreq",
    "surf",
    "http-client",
    "awc",
    "tungstenite",
    "tokio-tungstenite",
    "websocket",
    "tauri-plugin-http",
    "tauri-plugin-updater",
    "tauri-plugin-websocket",
    "tauri-plugin-upload",
    "tauri-plugin-shell",
    "tauri-plugin-opener",
    // tauri-plugin-fs は dialog の依存として入るが通信機能はない（WebView への fs 権限付与は capabilities テストで禁止）
    "sentry",
    "opentelemetry",
];

/// 実際に配布する Windows 向けビルドの依存関係ツリーに通信クレートが含まれないこと
#[test]
fn dependency_tree_has_no_network_client() {
    let cargo = std::env::var("CARGO").unwrap_or_else(|_| "cargo".into());
    let out = Command::new(cargo)
        .args([
            "tree",
            "--manifest-path",
            crate_dir().join("Cargo.toml").to_str().unwrap(),
            "--target",
            "x86_64-pc-windows-msvc",
            "-e",
            "normal",
            "--prefix",
            "none",
            "--offline",
        ])
        .output()
        .expect("cargo tree を実行できません");
    assert!(out.status.success(), "cargo tree が失敗しました: {}", String::from_utf8_lossy(&out.stderr));
    let tree = String::from_utf8_lossy(&out.stdout);
    let names: Vec<&str> = tree.lines().filter_map(|l| l.split_whitespace().next()).collect();
    assert!(names.len() > 10, "依存関係ツリーが取得できていません");
    for bad in FORBIDDEN_CRATES {
        assert!(!names.iter().any(|n| n == bad), "通信機能を持つクレート {bad} が依存関係に含まれています");
    }
}

/// Cargo.toml の直接依存にも通信系のクレート・プラグインを書かないこと
#[test]
fn manifest_declares_no_network_dependency() {
    let toml = read("Cargo.toml");
    for line in toml.lines().map(str::trim).filter(|l| !l.starts_with('#')) {
        let name = line.split(['=', ' ']).next().unwrap_or("");
        assert!(!FORBIDDEN_CRATES.contains(&name), "Cargo.toml に {name} が指定されています");
    }
}

/// テストコード（#[cfg(test)] 以降）を除いたソース本文
fn production_source(path: &Path) -> String {
    // Git の改行コード変換（CRLF で取り出す設定）に左右されないよう、LF にそろえて調べる
    let s = fs::read_to_string(path).unwrap().replace("\r\n", "\n");
    match s.find("#[cfg(test)]") {
        Some(i) => s[..i].to_string(),
        None => s,
    }
}

fn rust_files(dir: &Path, out: &mut Vec<PathBuf>) {
    for entry in fs::read_dir(dir).unwrap() {
        let p = entry.unwrap().path();
        if p.is_dir() {
            rust_files(&p, out);
        } else if p.extension().and_then(|e| e.to_str()) == Some("rs") {
            out.push(p);
        }
    }
}

/// 通信を許すファイル（GitLab 連携の通信部分）
const HTTP_FILE: &str = "gitlab/http.rs";

fn rel(p: &Path) -> String {
    p.strip_prefix(crate_dir().join("src")).unwrap().to_string_lossy().replace('\\', "/")
}

/// Rust ソースでソケットや HTTP を直接使っていないこと（GitLab 連携の通信部分を除く）
#[test]
fn rust_sources_do_not_open_sockets() {
    let forbidden = [
        "TcpStream",
        "TcpListener",
        "UdpSocket",
        "std::net",
        "tokio::net",
        "reqwest",
        "ureq",
        "hyper::",
        "WinHttp",
        "URLDownloadToFile",
        "InternetOpen",
    ];
    let mut files = Vec::new();
    rust_files(&crate_dir().join("src"), &mut files);
    let mut checked = 0;
    for p in files {
        let src = production_source(&p);
        for f in forbidden {
            if rel(&p) == HTTP_FILE && (f == "WinHttp") {
                continue;
            }
            assert!(!src.contains(f), "{} で通信 API `{}` が使われています", p.display(), f);
        }
        if rel(&p) != HTTP_FILE {
            assert!(!src.to_lowercase().contains("\"winhttp"), "{} で WinHTTP が使われています（通信は {} だけ）", p.display(), HTTP_FILE);
            assert!(!src.contains("wininet") && !src.contains("urlmon"), "{} で通信用 DLL が使われています", p.display());
        }
        // 本番コードに外部 URL を埋め込まない（アプリ内部の ipc.localhost のみ可）
        for (i, line) in src.lines().enumerate() {
            for scheme in ["http://", "https://", "ws://", "wss://", "ftp://"] {
                if let Some(pos) = line.find(scheme) {
                    let rest = &line[pos + scheme.len()..];
                    assert!(
                        rest.starts_with("ipc.localhost") || rest.starts_with("asset.localhost") || rest.starts_with("tauri.localhost"),
                        "{}:{} に外部 URL があります: {}",
                        p.display(),
                        i + 1,
                        line.trim()
                    );
                }
            }
        }
        checked += 1;
    }
    assert!(checked >= 10);
}

/// GitLab の通信は「承認済みの接続先」を必要とし、送る要求は読み取り（GET）とログイン（POST）だけであること
#[test]
fn gitlab_network_is_confined() {
    let http = production_source(&crate_dir().join("src/gitlab/http.rs"));
    assert!(http.contains("pub fn send(approved: &Approved,"), "通信関数が承認済みの接続先を受け取っていません");
    assert!(http.contains("check_target(approved, url)?;"), "接続先の照合がありません");
    assert!(http.contains("REDIRECT_POLICY_NEVER"), "転送に従わない設定がありません");
    assert!(!http.contains("SECURITY_FLAG_IGNORE"), "証明書の検証を無効にしてはいけません");
    // Approved は承認関数以外で作れない（フィールドが非公開）
    let m = production_source(&crate_dir().join("src/gitlab/mod.rs"));
    assert!(m.contains("pub struct Approved {\n    base: Url,\n}"), "Approved のフィールドが公開されています");
    assert_eq!(m.matches("Approved { base }").count(), 1, "Approved を作る場所は approve_with だけ");
    // 通信関数を呼ぶのは GitLab API の部分だけ。POST はログインだけ
    let mut files = Vec::new();
    rust_files(&crate_dir().join("src"), &mut files);
    for p in &files {
        let src = production_source(p);
        let r = rel(p);
        if r != "gitlab/api.rs" && r != HTTP_FILE {
            assert!(!src.contains("http::send"), "{r} から通信関数が呼ばれています");
        }
        if r != HTTP_FILE {
            let posts = src.matches("\"POST\"").count();
            assert_eq!(posts, if r == "gitlab/api.rs" { 1 } else { 0 }, "{r} で POST が使われています");
        }
    }
    // 接続先は設定の gitlabUrl だけ（画面側から URL を渡すコマンドがない）
    let cmd = production_source(&crate_dir().join("src/gitlab/cmd.rs"));
    for sig in cmd.lines().filter(|l| l.contains("fn gitlab_")) {
        assert!(!sig.to_lowercase().contains("url"), "画面から接続先 URL を受け取るコマンドがあります: {sig}");
    }
    assert!(cmd.contains(".get(\"gitlabUrl\")"));
    assert!(cmd.contains("blocking_show()"), "承認はネイティブダイアログで行うこと");
    // トークンを設定ファイルに書かない・画面へ返さない
    assert!(!cmd.contains("-> Result<String") && !cmd.contains("-> String"), "トークンを返すコマンドがないこと");
    let store = production_source(&crate_dir().join("src/store.rs"));
    assert!(!store.to_lowercase().contains("token"));
}

/// Git を動かすのは git.rs だけで、承認済みの GitLab から読み取る（fetch）だけであること
#[test]
fn git_is_confined_to_reading_from_approved_gitlab() {
    let mut files = Vec::new();
    rust_files(&crate_dir().join("src"), &mut files);
    for p in &files {
        let src = production_source(p);
        if rel(p) != "gitlab/git.rs" {
            assert!(!src.contains("Command::new(git)") && !src.contains("git.exe"), "{} から Git を動かしています", rel(p));
        }
    }
    let src = production_source(&crate_dir().join("src/gitlab/git.rs"));
    // 取得先は承認済みの接続先から組み立て、転送・ほかの通信方式・保存された別のログインを使わない
    assert!(src.contains("fn remote_url(approved: &Approved,"));
    for need in ["\"http.followRedirects\".into(), \"false\".into()", "\"protocol.allow\".into(), \"never\".into()", "\"credential.helper\".into(), String::new()", "\"http.sslVerify\".into(), \"true\".into()", "--filter=blob:none"] {
        assert!(src.contains(need), "{need} がありません");
    }
    for bad in ["\"push\"", "send-pack", "\"clone\"", "\"pull\"", "\"checkout\"", "sslVerify\".into(), \"false\""] {
        assert!(!src.contains(bad), "git.rs に {bad} があります");
    }
    assert_eq!(src.matches("\"fetch\"").count(), 1);
}

fn config() -> serde_json::Value {
    serde_json::from_str(&read("tauri.conf.json")).expect("tauri.conf.json が不正です")
}

fn csp_tokens(csp: &serde_json::Value, key: &str) -> Vec<String> {
    csp.get(key)
        .and_then(|v| v.as_str())
        .unwrap_or_else(|| panic!("CSP に {key} がありません"))
        .split_whitespace()
        .map(str::to_string)
        .collect()
}

fn check_csp(csp: &serde_json::Value, dev: bool) {
    // 画面からの通信先は IPC のみ（開発時は Vite 開発サーバーのみ追加）
    let mut allowed_connect = vec!["ipc:", "http://ipc.localhost"];
    if dev {
        allowed_connect.extend(["http://localhost:1420", "ws://localhost:1420"]);
    }
    for t in csp_tokens(csp, "connect-src") {
        assert!(allowed_connect.contains(&t.as_str()), "connect-src に {t} が許可されています");
    }
    // 外部画像・メディア・フォントを読み込まない
    for key in ["img-src", "media-src", "font-src", "default-src", "script-src", "style-src", "worker-src"] {
        for t in csp_tokens(csp, key) {
            assert!(!t.contains('*'), "{key} にワイルドカード {t} があります");
            assert!(t != "https:" && t != "http:" && t != "ws:" && t != "wss:", "{key} にスキーム全体 {t} が許可されています");
            if t.starts_with("http://") || t.starts_with("https://") || t.starts_with("ws://") {
                let ok = t == "http://asset.localhost" || t == "http://ipc.localhost" || (dev && t.contains("localhost:1420"));
                assert!(ok, "{key} に外部の {t} が許可されています");
            }
        }
    }
    assert!(!csp_tokens(csp, "script-src").iter().any(|t| t == "'unsafe-eval'"), "script-src に unsafe-eval があります");
    for (key, want) in [("object-src", "'none'"), ("frame-src", "'none'"), ("form-action", "'none'"), ("base-uri", "'none'")] {
        assert_eq!(csp_tokens(csp, key), vec![want.to_string()], "{key} は {want} であること");
    }
}

/// WebView のコンテンツセキュリティポリシーが外部への通信を許可していないこと
#[test]
fn webview_csp_blocks_external_access() {
    let c = config();
    let sec = &c["app"]["security"];
    check_csp(&sec["csp"], false);
    check_csp(&sec["devCsp"], true);
    // 読み込めるローカルファイルは実行時に開いた文書のフォルダだけ（既定は空）
    assert_eq!(sec["assetProtocol"]["scope"], serde_json::json!([]));
    assert_eq!(c["app"]["withGlobalTauri"], serde_json::json!(false));
    // 自動更新などのプラグイン設定がないこと
    if let Some(plugins) = c.get("plugins").and_then(|p| p.as_object()) {
        for k in plugins.keys() {
            assert!(!["updater", "http", "shell", "opener", "fs"].contains(&k.as_str()), "plugins.{k} が設定されています");
        }
    }
    assert_ne!(c["bundle"]["createUpdaterArtifacts"], serde_json::json!(true));
}

/// 画面に与える権限に HTTP・シェル・ファイルシステムなどのプラグイン権限がないこと
#[test]
fn capabilities_grant_no_network_or_shell() {
    let cap: serde_json::Value = serde_json::from_str(&read("capabilities/default.json")).unwrap();
    let perms = cap["permissions"].as_array().expect("permissions が配列ではありません");
    for p in perms {
        let id = p.as_str().map(str::to_string).unwrap_or_else(|| p["identifier"].as_str().unwrap_or("").to_string());
        assert!(id.starts_with("core:"), "core 以外の権限 {id} が付与されています");
        for bad in ["http", "shell", "fs:", "opener", "updater", "process", "websocket", "upload"] {
            assert!(!id.contains(bad), "権限 {id} は外部アクセス・任意実行につながります");
        }
    }
    // capabilities ディレクトリに他のファイルを置いていないこと（権限の追加漏れ防止）
    let files: Vec<_> = fs::read_dir(crate_dir().join("capabilities")).unwrap().collect();
    assert_eq!(files.len(), 1, "capabilities/ には default.json のみ置くこと");
}

/// メイン・ポップアップ両方の WebView2 に、バックグラウンド通信とプロキシ設定の取得を止める起動オプションが同じく指定されていること
#[test]
fn webview_background_networking_disabled_for_all_windows() {
    let c = config();
    let windows = c["app"]["windows"].as_array().unwrap();
    assert!(!windows.is_empty());
    let src = read("src/commands.rs");
    let start = src.find("pub const BROWSER_ARGS: &str = \"").expect("BROWSER_ARGS がありません") + "pub const BROWSER_ARGS: &str = \"".len();
    let popup_args = &src[start..start + src[start..].find('"').unwrap()];
    for w in windows {
        let main_args = w["additionalBrowserArgs"].as_str().expect("additionalBrowserArgs がありません");
        // WebView2 は同じ引数のウィンドウ同士でしか環境を共有できないため、完全一致が必要
        assert_eq!(main_args, popup_args, "メインとポップアップの WebView 起動オプションが異なります");
    }
    for flag in [
        "--disable-background-networking",
        "--disable-component-update",
        "--disable-domain-reliability",
        "--no-pings",
        // Windows のプロキシ自動構成スクリプト（PAC）を社内サーバーへ取りに行かない
        "--no-proxy-server",
        "msSmartScreenProtection",
        // Windows のアカウント情報を Microsoft 365 へ取りに行かない（2 つとも無効にしないと止まらない）
        "msOneAuthWAM",
        "msForceOneAuthWAM",
    ] {
        assert!(popup_args.contains(flag), "WebView 起動オプションに {flag} がありません");
    }
    assert!(src.contains(".additional_browser_args(BROWSER_ARGS)"), "ポップアップに BROWSER_ARGS が渡されていません");
}

/// 外部 URL は承認されない限り開かれないこと（承認フローの検査）
#[test]
fn external_url_requires_approval() {
    // 拒否された場合は開かない
    let opened = Cell::new(0);
    let asked = Cell::new(0);
    let r = netpolicy::open_external_with(
        "https://example.com/page",
        |_| {
            asked.set(asked.get() + 1);
            false
        },
        |_| {
            opened.set(opened.get() + 1);
            Ok(())
        },
    );
    assert_eq!(r, Ok(false));
    assert_eq!(asked.get(), 1, "承認ダイアログが表示されていません");
    assert_eq!(opened.get(), 0, "承認なしに外部 URL が開かれました");

    // 承認された場合だけ 1 回開く
    let r = netpolicy::open_external_with("https://example.com/page", |_| true, |_| {
        opened.set(opened.get() + 1);
        Ok(())
    });
    assert_eq!(r, Ok(true));
    assert_eq!(opened.get(), 1);

    // 危険なスキーム・内部 URL は承認を求めることもなく拒否
    for url in [
        "javascript:alert(1)",
        "file:///C:/Windows/System32/calc.exe",
        "vbscript:msgbox",
        "ms-settings:privacy",
        "data:text/html,<script>",
        "\\\\server\\share\\x.exe",
        "",
    ] {
        let r = netpolicy::open_external_with(url, |_| panic!("{url} で承認が求められました"), |_| panic!("{url} が開かれました"));
        assert!(r.is_err(), "{url} が拒否されていません");
    }
    let r = netpolicy::open_external_with("http://ipc.localhost/x", |_| panic!(), |_| panic!());
    assert!(r.is_err());
}

#[test]
fn classify_external_hosts() {
    assert!(matches!(netpolicy::classify("https://gitlab.example.com/a"), Target::External { .. }));
    assert!(matches!(netpolicy::classify("http://asset.localhost.evil.example/"), Target::External { .. }));
    assert_eq!(netpolicy::classify("http://asset.localhost/C%3A/a.png"), Target::Local);
    let s = netpolicy::status();
    assert!(!s.automatic_network_access && s.approval_required);
    assert!(s.http_client.contains("GitLab"));
}

/// GitLab のファイルは「通信が必要」と判定され、DocumentRef からは勝手に取得しないこと（取得は承認後の GitLab コマンドのみ）
#[test]
fn gitlab_source_requires_network_and_is_not_fetched_silently() {
    use emr_lib::sources::DocumentRef;
    let r = DocumentRef::GitLab {
        base_url: "https://gitlab.example.com".into(),
        project: "group/repo".into(),
        sha: "0123456789abcdef".into(),
        file_path: "docs/a.md".into(),
    };
    assert!(r.requires_network());
    assert!(r.load().is_err(), "GitLab からの取得は承認フローを通すこと");
    let local = DocumentRef::Local { path: "C:/a.md".into() };
    assert!(!local.requires_network());
}
