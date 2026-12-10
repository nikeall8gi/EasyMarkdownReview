//! GitLab から取得した一覧を PC に保存しておき、次に同じものを開くときは GitLab に取りに行かない（ディスクのキャッシュ）。
//!
//! - 保存するのは、コミットのハッシュで決まる（あとから中身が変わらない）ものだけ：
//!   ハッシュを指定したフォルダの一覧、MR の 2 つのコミット（分岐点・最新）の間の変更ファイルの一覧
//! - 保存先は `%LOCALAPPDATA%\EasyMarkdownReview\cache\gitlab`。PC の中だけで、外へは送らない
//! - 1 ファイルに 1 件。頭に「印・キー・長さ・CRC32」を書き、読むときにすべて確かめる。
//!   合わない（壊れている・途中まで・別のもの）ときはそのファイルを消して、GitLab から取り直す
//! - 書くときは一時ファイルに書いてから置き換える（途中で止まっても壊れたファイルを残さない）
//! - 合計の大きさに上限を設け、超えたら使っていない（古い）ものから消す。設定から全部消せる

use std::fs;
use std::io::Write;
use std::path::PathBuf;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Mutex, OnceLock};
use std::time::SystemTime;

const MAGIC: &str = "EMRC1";
const MB: u64 = 1024 * 1024;

static ENABLED: AtomicBool = AtomicBool::new(true);
static DIR: OnceLock<PathBuf> = OnceLock::new();
/// 今の合計の大きさ（最初に使うときに数える。u64::MAX はまだ数えていない）
static TOTAL: AtomicU64 = AtomicU64::new(u64::MAX);
static LOCK: Mutex<()> = Mutex::new(());

/// 保存先を変える（テストでユーザーのデータフォルダに書かないため）
pub fn use_dir(p: PathBuf) {
    let _ = DIR.set(p);
}

fn dir() -> PathBuf {
    DIR.get().cloned().unwrap_or_else(|| crate::paths::data_dir().join("cache").join("gitlab"))
}

/// 設定の値（`gitlabCache`。既定はオン）
pub fn apply_settings(settings: &serde_json::Value) {
    ENABLED.store(settings.get("gitlabCache").and_then(|v| v.as_bool()).unwrap_or(true), Ordering::Relaxed);
}

pub fn enabled() -> bool {
    ENABLED.load(Ordering::Relaxed)
}

/// 合計の大きさの上限（メモリのモードと同じく、大容量なら大きく）
pub fn max_bytes() -> u64 {
    if crate::limits::large() { 1024 * MB } else { 256 * MB }
}

// ------------------------------------------------------------------ 検査値
fn crc32(data: &[u8]) -> u32 {
    static TABLE: OnceLock<[u32; 256]> = OnceLock::new();
    let t = TABLE.get_or_init(|| {
        let mut t = [0u32; 256];
        for (i, v) in t.iter_mut().enumerate() {
            let mut c = i as u32;
            for _ in 0..8 {
                c = if c & 1 != 0 { 0xEDB8_8320 ^ (c >> 1) } else { c >> 1 };
            }
            *v = c;
        }
        t
    });
    let mut c = 0xFFFF_FFFFu32;
    for b in data {
        c = t[((c ^ *b as u32) & 0xFF) as usize] ^ (c >> 8);
    }
    c ^ 0xFFFF_FFFF
}

/// キーからファイル名を作る（FNV-1a。同じ名前になっても、中のキーを確かめるので取り違えない）
fn file_of(key: &str) -> PathBuf {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    for b in key.as_bytes() {
        h ^= *b as u64;
        h = h.wrapping_mul(0x0100_0000_01b3);
    }
    dir().join(format!("{:016x}.emrc", h))
}

fn encode(key: &str, payload: &[u8]) -> Vec<u8> {
    let mut out = format!("{}\n{}\n{} {:08x}\n", MAGIC, key.replace('\n', " "), payload.len(), crc32(payload)).into_bytes();
    out.extend_from_slice(payload);
    out
}

/// ファイルの中身を確かめて、中身（payload）を返す。合わなければ理由
fn decode(key: &str, bytes: &[u8]) -> Result<Vec<u8>, &'static str> {
    let mut lines = bytes.splitn(4, |b| *b == b'\n');
    if lines.next() != Some(MAGIC.as_bytes()) {
        return Err("印が違う");
    }
    if lines.next() != Some(key.replace('\n', " ").as_bytes()) {
        return Err("キーが違う");
    }
    let head = std::str::from_utf8(lines.next().ok_or("見出しが無い")?).map_err(|_| "見出しが読めない")?;
    let (len, crc) = head.split_once(' ').ok_or("見出しが読めない")?;
    let len: usize = len.parse().map_err(|_| "長さが読めない")?;
    let crc = u32::from_str_radix(crc, 16).map_err(|_| "検査値が読めない")?;
    let payload = lines.next().unwrap_or_default();
    if payload.len() != len {
        return Err("長さが違う（途中までしか無い）");
    }
    if crc32(payload) != crc {
        return Err("検査値が違う（中身が壊れている）");
    }
    Ok(payload.to_vec())
}

// ------------------------------------------------------------------ 読み書き
fn total() -> u64 {
    let t = TOTAL.load(Ordering::Relaxed);
    if t != u64::MAX {
        return t;
    }
    let sum = entries().iter().map(|(_, len, _)| *len).sum();
    TOTAL.store(sum, Ordering::Relaxed);
    sum
}

fn add_total(delta: i64) {
    let t = total();
    TOTAL.store(if delta >= 0 { t.saturating_add(delta as u64) } else { t.saturating_sub(delta.unsigned_abs()) }, Ordering::Relaxed);
}

fn entries() -> Vec<(PathBuf, u64, SystemTime)> {
    let Ok(rd) = fs::read_dir(dir()) else { return Vec::new() };
    rd.flatten()
        .filter(|e| e.path().extension().is_some_and(|x| x == "emrc"))
        .filter_map(|e| {
            let m = e.metadata().ok()?;
            Some((e.path(), m.len(), m.modified().unwrap_or(SystemTime::UNIX_EPOCH)))
        })
        .collect()
}

fn remove_file(p: &PathBuf) {
    if let Ok(m) = fs::metadata(p) {
        if fs::remove_file(p).is_ok() {
            add_total(-(m.len() as i64));
        }
    }
}

/// 保存したものを読む。無い・無効・壊れているときは None（壊れていたらそのファイルを消す）
pub fn get(key: &str) -> Option<Vec<u8>> {
    if !enabled() {
        return None;
    }
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let p = file_of(key);
    let bytes = fs::read(&p).ok()?;
    match decode(key, &bytes) {
        Ok(v) => {
            // 使った時刻を新しくする（古いものから消すときに残す）
            if let Ok(f) = fs::File::options().write(true).open(&p) {
                let _ = f.set_modified(SystemTime::now());
            }
            Some(v)
        }
        Err(why) => {
            // 別のキーと同じファイル名になっただけなら消さない（上書きされるだけ）
            if why != "キーが違う" {
                crate::applog::error("GitLab のキャッシュ", &format!("壊れていたため削除し、GitLab から取り直します（{}）: {}", why, p.display()));
                remove_file(&p);
            }
            None
        }
    }
}

/// 中身を読めなかった（形が合わない）ものを消す
pub fn invalidate(key: &str) {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let p = file_of(key);
    crate::applog::error("GitLab のキャッシュ", &format!("中身を読めなかったため削除し、GitLab から取り直します: {}", p.display()));
    remove_file(&p);
}

/// 保存する（失敗しても何もしない。次は GitLab から取るだけ）
pub fn put(key: &str, payload: &[u8]) {
    if !enabled() {
        return;
    }
    let data = encode(key, payload);
    let max = max_bytes();
    if data.len() as u64 > max / 4 {
        return;
    }
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let d = dir();
    if fs::create_dir_all(&d).is_err() {
        return;
    }
    let p = file_of(key);
    let old = fs::metadata(&p).map(|m| m.len()).unwrap_or(0);
    let tmp = p.with_extension("tmp");
    let ok = fs::File::create(&tmp).and_then(|mut f| f.write_all(&data).and_then(|_| f.sync_all())).is_ok() && fs::rename(&tmp, &p).is_ok();
    if !ok {
        let _ = fs::remove_file(&tmp);
        return;
    }
    add_total(data.len() as i64 - old as i64);
    if total() > max {
        evict(max * 8 / 10);
    }
}

/// 使っていない（古い）ものから消して、合計を goal 以下にする
fn evict(goal: u64) {
    let mut list = entries();
    list.sort_by_key(|(_, _, t)| *t);
    let mut sum: u64 = list.iter().map(|(_, l, _)| *l).sum();
    for (p, len, _) in list {
        if sum <= goal {
            break;
        }
        if fs::remove_file(&p).is_ok() {
            sum = sum.saturating_sub(len);
        }
    }
    TOTAL.store(sum, Ordering::Relaxed);
}

#[derive(serde::Serialize, Clone, Debug, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct CacheInfo {
    pub bytes: u64,
    pub files: u64,
    pub enabled: bool,
    pub max_bytes: u64,
}

pub fn info() -> CacheInfo {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let list = entries();
    let bytes = list.iter().map(|(_, l, _)| *l).sum();
    TOTAL.store(bytes, Ordering::Relaxed);
    CacheInfo { bytes, files: list.len() as u64, enabled: enabled(), max_bytes: max_bytes() }
}

/// すべて消す（書きかけの一時ファイルも）。戻り値は消した大きさ
pub fn clear() -> u64 {
    let _g = LOCK.lock().unwrap_or_else(|e| e.into_inner());
    let mut freed = 0;
    if let Ok(rd) = fs::read_dir(dir()) {
        for e in rd.flatten() {
            let p = e.path();
            if p.extension().is_some_and(|x| x == "emrc" || x == "tmp") {
                let len = e.metadata().map(|m| m.len()).unwrap_or(0);
                if fs::remove_file(&p).is_ok() {
                    freed += len;
                }
            }
        }
    }
    TOTAL.store(0, Ordering::Relaxed);
    freed
}

#[cfg(test)]
mod tests {
    use super::*;

    /// 同じフォルダを使うテストを 1 つずつ動かす
    static SERIAL: Mutex<()> = Mutex::new(());

    fn setup() -> std::sync::MutexGuard<'static, ()> {
        let g = SERIAL.lock().unwrap_or_else(|e| e.into_inner());
        let d = std::env::temp_dir().join(format!("emr-cache-test-{}", std::process::id()));
        use_dir(d);
        crate::applog::use_dir(std::env::temp_dir().join(format!("emr-cache-log-{}", std::process::id())));
        g
    }

    #[test]
    fn crc32_matches_known_value() {
        assert_eq!(crc32(b"123456789"), 0xCBF4_3926);
    }

    #[test]
    fn round_trip_and_detect_damage() {
        let _g = setup();
        put("t|a", b"hello");
        assert_eq!(get("t|a").as_deref(), Some(&b"hello"[..]));
        // 中身を 1 バイト壊すと読まず、ファイルを消す
        let p = file_of("t|a");
        let mut b = fs::read(&p).unwrap();
        let n = b.len();
        b[n - 1] ^= 0xFF;
        fs::write(&p, &b).unwrap();
        assert_eq!(get("t|a"), None);
        assert!(!p.exists(), "壊れたファイルは消す");
        // 途中までしか無い
        put("t|b", b"0123456789");
        let p = file_of("t|b");
        let b = fs::read(&p).unwrap();
        fs::write(&p, &b[..b.len() - 3]).unwrap();
        assert_eq!(get("t|b"), None);
        assert!(!p.exists());
    }

    #[test]
    fn decode_checks_every_part() {
        let e = encode("k", b"data");
        assert_eq!(decode("k", &e).unwrap(), b"data");
        assert_eq!(decode("other", &e), Err("キーが違う"));
        assert_eq!(decode("k", b"XXXX\nk\n4 00000000\ndata"), Err("印が違う"));
        assert!(decode("k", b"EMRC1\nk\nx y\ndata").is_err());
    }

    #[test]
    fn clear_removes_everything() {
        let _g = setup();
        put("t|c1", b"x");
        put("t|c2", b"y");
        assert!(info().files >= 2);
        assert!(clear() > 0);
        assert_eq!(info().files, 0);
        assert_eq!(get("t|c1"), None);
    }
}
