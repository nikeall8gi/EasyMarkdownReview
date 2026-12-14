//! アプリが使うローカル保存先の一元管理。
//!
//! すべて `%LOCALAPPDATA%\EasyMarkdownReview` 配下に保存する（ネットワーク共有やクラウドへは書き込まない）。
//! エクスプローラーの右クリック連携（Tauri 起動前に処理する）からも同じ場所を参照するため、
//! Tauri の PathResolver ではなく環境変数から算出する。

use std::path::PathBuf;

pub const APP_DIR_NAME: &str = "EasyMarkdownReview";

/// データ保存ディレクトリ（存在しなければ作成する）
pub fn data_dir() -> PathBuf {
    let base = std::env::var_os("LOCALAPPDATA")
        .map(PathBuf::from)
        .unwrap_or_else(std::env::temp_dir);
    let dir = base.join(APP_DIR_NAME);
    let _ = std::fs::create_dir_all(&dir);
    dir
}

pub fn settings_file() -> PathBuf {
    data_dir().join("settings.json")
}

pub fn reviews_dir() -> PathBuf {
    let dir = data_dir().join("reviews");
    let _ = std::fs::create_dir_all(&dir);
    dir
}

/// あとから足す、色分け（シンタックス ハイライト）の言語の定義（*.json）を置くフォルダ。
/// 表示言語の言語パック（langpack.rs の languages）とは別。作らない（開くときに作る）
pub fn syntax_dir() -> PathBuf {
    data_dir().join("syntax")
}

/// 「左側として選択」で記憶したパス
pub fn select_left_file() -> PathBuf {
    data_dir().join("select_left.txt")
}

/// エクスプローラーで複数ファイルを選んで「比較」したときの集約キュー
pub fn compare_queue_file() -> PathBuf {
    data_dir().join("compare_queue.txt")
}

pub fn compare_queue_lock() -> PathBuf {
    data_dir().join("compare_queue.lock")
}

/// 64bit FNV-1a。レビューファイル名などの安定したキー生成に使う（Rust の DefaultHasher はバージョン間で安定しないため）。
pub fn fnv1a64(data: &str) -> u64 {
    let mut hash: u64 = 0xcbf2_9ce4_8422_2325;
    for b in data.as_bytes() {
        hash ^= *b as u64;
        hash = hash.wrapping_mul(0x0000_0100_0000_01b3);
    }
    hash
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fnv_is_stable() {
        assert_eq!(fnv1a64(""), 0xcbf29ce484222325);
        assert_eq!(fnv1a64("a"), 0xaf63dc4c8601ec8c);
        assert_ne!(fnv1a64("C:/a.md|C:/b.md"), fnv1a64("C:/b.md|C:/a.md"));
    }
}
