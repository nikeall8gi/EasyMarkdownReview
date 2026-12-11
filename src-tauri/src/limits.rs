//! メモリのモードと、それに応じた上限。
//!
//! - 既定は「標準（8GB）」：メモリ 8GB の PC でも安全に動く上限
//! - 「大容量」：設定 `memoryMode = "large"` で、かつ PC のメモリが 16GB 以上のときだけ有効（上限を大きくする）
//!   メモリが足りない PC で選ばれていても標準のまま動く

use std::sync::atomic::{AtomicBool, Ordering};

static LARGE: AtomicBool = AtomicBool::new(false);

/// 大容量モードに必要なメモリ（16GB の PC は OS から 15.x GB と見えるため少し下げる）
pub const LARGE_MIN_BYTES: u64 = 15 * 1024 * 1024 * 1024;

const MB: u64 = 1024 * 1024;

/// 設定の値から、モードを決める（メモリが足りなければ標準）
pub fn apply_settings(settings: &serde_json::Value) {
    let want = settings.get("memoryMode").and_then(|v| v.as_str()) == Some("large");
    LARGE.store(want && large_available(), Ordering::Relaxed);
}

pub fn large() -> bool {
    LARGE.load(Ordering::Relaxed)
}

/// この PC で大容量モードを使えるか
pub fn large_available() -> bool {
    total_memory_bytes().map(|b| b >= LARGE_MIN_BYTES).unwrap_or(false)
}

/// テキストとして開くファイルの大きさの上限
pub fn max_text_bytes() -> u64 {
    if large() { 256 * MB } else { 64 * MB }
}

/// GitLab の応答 1 回の大きさの上限
pub fn max_body_bytes() -> usize {
    (max_text_bytes() + 8 * MB) as usize
}

/// GitLab の一覧（フォルダ以下のファイル・MR の変更ファイル）を取得する件数の上限。
/// 1 件はおよそ 200〜300 バイトなので、標準でも 100MB 程度に収まる
pub fn max_list_items() -> usize {
    if large() { 2_000_000 } else { 300_000 }
}

/// ファイルのパスだけの一覧（［サブフォルダも検索］）の件数の上限。1 件が小さいので多めにできる
pub fn max_paths() -> usize {
    if large() { 2_000_000 } else { 1_000_000 }
}

/// PC に載っているメモリ（取得できなければ None）
pub fn total_memory_bytes() -> Option<u64> {
    #[cfg(windows)]
    {
        use windows::Win32::System::SystemInformation::{GlobalMemoryStatusEx, MEMORYSTATUSEX};
        let mut m = MEMORYSTATUSEX { dwLength: std::mem::size_of::<MEMORYSTATUSEX>() as u32, ..Default::default() };
        // SAFETY: 大きさを設定した構造体を渡すだけ
        unsafe { GlobalMemoryStatusEx(&mut m) }.ok()?;
        Some(m.ullTotalPhys)
    }
    #[cfg(not(windows))]
    {
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn standard_by_default_and_large_only_when_asked() {
        apply_settings(&serde_json::json!({}));
        assert!(!large());
        assert_eq!(max_text_bytes(), 64 * MB);
        apply_settings(&serde_json::json!({ "memoryMode": "large" }));
        assert_eq!(large(), large_available(), "メモリが 16GB 未満なら標準のまま");
        apply_settings(&serde_json::json!({ "memoryMode": "standard" }));
        assert!(!large());
        assert!(max_list_items() >= 300_000);
    }
}
