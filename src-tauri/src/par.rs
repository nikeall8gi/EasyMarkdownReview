//! ファイルを読む処理を、数本のスレッドで同時に進める（フォルダ内の検索・フォルダ比較）。
//!
//! - 項目は先頭から順に取り、結果は元の順で返す
//! - 進み具合は呼び出したスレッドで知らせ、false が返ったら新しい項目を取らずに止める
//! - 止めたときも、取った項目は最後まで処理するので、処理済みは先頭からとぎれずに並ぶ
//! - ネットワーク上の共有フォルダでは待ち時間が重なるため、本数を増やすほど速くなる

use std::sync::atomic::{AtomicBool, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::time::Duration;

/// 設定「使用 Core」の既定
pub const DEFAULT_CORES: usize = 4;
static CORES: AtomicUsize = AtomicUsize::new(DEFAULT_CORES);

/// この PC の論理 CPU の数（設定で選べる上限）
pub fn cpu_count() -> usize {
    std::thread::available_parallelism().map_or(1, |n| n.get())
}

/// 設定の値（`cores`）から、同時に動かす本数を決める（1〜CPU の数）
pub fn apply_settings(settings: &serde_json::Value) {
    let want = settings.get("cores").and_then(|v| v.as_u64()).map_or(DEFAULT_CORES, |n| n as usize);
    CORES.store(want.clamp(1, cpu_count()), Ordering::Relaxed);
}

/// 同時に動かす本数（設定「使用 Core」。既定 4・CPU の数まで）
pub fn workers() -> usize {
    CORES.load(Ordering::Relaxed).clamp(1, cpu_count())
}

/// ファイルを読む処理の本数（Core の 2 倍）。読む間はディスクやネットワークを待っていて Core をほとんど使わないので、
/// 多めに同時に読むほうが速い（既定 4 なら 8 本＝前の版と同じ）
pub fn io_workers() -> usize {
    workers() * 2
}

/// items を f で処理し、元の順の結果を返す。tick(処理済みの数) が false を返したら新しい項目を取らずに止め、
/// 処理しなかった項目は None にする
pub fn map<T: Sync, R: Send>(items: &[T], f: impl Fn(&T) -> R + Sync, mut tick: impl FnMut(u64) -> bool) -> Vec<Option<R>> {
    let mut out: Vec<Option<R>> = (0..items.len()).map(|_| None).collect();
    if items.is_empty() {
        return out;
    }
    let next = AtomicUsize::new(0);
    let stop = AtomicBool::new(false);
    let (tx, rx) = mpsc::channel::<(usize, R)>();
    std::thread::scope(|s| {
        for _ in 0..io_workers().min(items.len()) {
            let tx = tx.clone();
            let (next, stop, f) = (&next, &stop, &f);
            s.spawn(move || {
                while !stop.load(Ordering::Relaxed) {
                    let i = next.fetch_add(1, Ordering::Relaxed);
                    let Some(item) = items.get(i) else { break };
                    if tx.send((i, f(item))).is_err() {
                        break;
                    }
                }
            });
        }
        drop(tx);
        let mut done = 0u64;
        if !tick(0) {
            stop.store(true, Ordering::Relaxed);
        }
        loop {
            match rx.recv_timeout(Duration::from_millis(100)) {
                Ok((i, r)) => {
                    out[i] = Some(r);
                    done += 1;
                }
                Err(mpsc::RecvTimeoutError::Timeout) => {}
                Err(mpsc::RecvTimeoutError::Disconnected) => break,
            }
            if !stop.load(Ordering::Relaxed) && !tick(done) {
                stop.store(true, Ordering::Relaxed);
            }
        }
    });
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn keeps_order() {
        let items: Vec<u32> = (0..500).collect();
        let r = map(&items, |x| x * 2, |_| true);
        assert!(r.iter().enumerate().all(|(i, v)| *v == Some(i as u32 * 2)));
    }

    #[test]
    fn stop_leaves_a_done_prefix() {
        let items: Vec<u32> = (0..2000).collect();
        let r = map(
            &items,
            |x| {
                std::thread::sleep(Duration::from_micros(200));
                *x
            },
            |done| done < 50,
        );
        let n = r.iter().take_while(|v| v.is_some()).count();
        assert!(n >= 50 && n < 2000, "{n}");
        assert!(r[n..].iter().all(|v| v.is_none()), "処理済みは先頭からとぎれずに並ぶ");
    }

    #[test]
    fn empty() {
        let r: Vec<Option<u8>> = map(&[] as &[u8], |x| *x, |_| true);
        assert!(r.is_empty());
    }
}
