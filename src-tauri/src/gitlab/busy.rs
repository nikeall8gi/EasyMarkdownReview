//! GitLab が「混んでいる」（HTTP 429・503）と答えたら、その接続先への通信を、アプリ全体でしばらく止める。
//! API も Git も、止めている間は送らずに待ち、終わったら続ける。
//! 待つ長さはサーバーの指示（Retry-After）に従う。指示が無ければ 10 秒、2 回目からは 30 秒

use std::sync::Mutex;
use std::time::{Duration, Instant};

/// 自動で待つ長さの上限。これより長く待つよう言われたら、待たずに知らせる（画面を長く止めない）
pub const MAX_WAIT: Duration = Duration::from_secs(60);
/// 止めておく長さの上限。サーバーがもっと長く言っても、ここまでで一度送り直す
/// （アプリを閉じるまで通信できなくならないように。止めている間は送らないので、サーバーの負担は増えない）
pub const MAX_PAUSE: Duration = Duration::from_secs(15 * 60);
/// 混んでいると言われたときに、送り直す回数
pub const RETRIES: u32 = 2;

/// 接続先ごとの、通信を止めておく時刻
static UNTIL: Mutex<Vec<(String, Instant)>> = Mutex::new(Vec::new());

fn until() -> std::sync::MutexGuard<'static, Vec<(String, Instant)>> {
    UNTIL.lock().unwrap_or_else(|e| e.into_inner())
}

/// 混んでいるという応答か
pub fn is_busy(status: u16) -> bool {
    status == 429 || status == 503
}

/// Git のエラーが、混んでいるという応答か（「The requested URL returned error: 429」など）
pub fn is_busy_text(err: &str) -> bool {
    let e = err.to_ascii_lowercase();
    e.contains("returned error: 429") || e.contains("returned error: 503")
}

/// 待つ長さ。Retry-After（秒）があれば従う。無い・読めないときは tries 回目に応じて 10 秒・30 秒
pub fn delay(retry_after: Option<&str>, tries: u32) -> Duration {
    retry_after
        .and_then(|v| v.trim().parse::<u64>().ok())
        .map(|s| Duration::from_secs(s.clamp(1, MAX_PAUSE.as_secs())))
        .unwrap_or(Duration::from_secs(if tries == 0 { 10 } else { 30 }))
}

/// 接続先 base への通信を、今から d の間止める（すでにもっと先まで止めていれば、そのまま）
pub fn pause(base: &str, d: Duration) {
    let at = Instant::now() + d;
    let mut v = until();
    v.retain(|(_, u)| *u > Instant::now());
    match v.iter_mut().find(|(b, _)| b == base) {
        Some(x) => x.1 = x.1.max(at),
        None => v.push((base.to_string(), at)),
    }
}

/// 止めている残りの時間（止めていなければ None）
pub fn left(base: &str) -> Option<Duration> {
    until().iter().find(|(b, _)| b == base).map(|(_, u)| u.saturating_duration_since(Instant::now())).filter(|d| !d.is_zero())
}

/// 待てなかった理由
pub enum Waited {
    /// ［中止］された
    Cancelled,
    /// 待つ時間が MAX_WAIT より長い（残りの時間）
    TooLong(Duration),
}

/// 秒（切り上げ）
pub fn secs(d: Duration) -> u64 {
    d.as_secs() + u64::from(d.subsec_nanos() > 0)
}

/// 止めている間は待つ。note：残りの秒が変わるたびに知らせる
pub fn wait(base: &str, cancelled: &dyn Fn() -> bool, note: &dyn Fn(u64)) -> Result<(), Waited> {
    let mut shown = 0;
    while let Some(d) = left(base) {
        if d > MAX_WAIT {
            return Err(Waited::TooLong(d));
        }
        if cancelled() {
            return Err(Waited::Cancelled);
        }
        if secs(d) != shown {
            shown = secs(d);
            note(shown);
        }
        std::thread::sleep(d.min(Duration::from_millis(200)));
    }
    Ok(())
}

/// 待つのをあきらめたときの文
pub fn message(d: Duration) -> String {
    format!("GitLab が混んでいます。{} 秒ほど待ってからやり直してください", secs(d))
}

/// 待っている間の進み具合の文
pub fn waiting(s: u64) -> String {
    format!("GitLab が混んでいるため、{} 秒待ってから続けます", s)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn delay_follows_retry_after() {
        assert_eq!(delay(Some("3"), 0), Duration::from_secs(3));
        assert_eq!(delay(Some(" 0 "), 0), Duration::from_secs(1));
        assert_eq!(delay(None, 0), Duration::from_secs(10));
        // 長すぎる指示は 15 分まで
        assert_eq!(delay(Some("86400"), 0), MAX_PAUSE);
        assert_eq!(delay(Some("Wed, 21 Oct 2026 07:28:00 GMT"), 1), Duration::from_secs(30));
    }

    #[test]
    fn busy_codes() {
        assert!(is_busy(429) && is_busy(503) && !is_busy(500) && !is_busy(404));
        assert!(is_busy_text("fatal: unable to access 'https://x/': The requested URL returned error: 429"));
        assert!(!is_busy_text("fatal: unable to access 'https://x/': The requested URL returned error: 403"));
    }

    #[test]
    fn pause_is_shared_and_kept_longest() {
        let base = "https://busy-test.example/";
        pause(base, Duration::from_secs(5));
        pause(base, Duration::from_millis(10));
        assert!(left(base).unwrap() > Duration::from_secs(4));
        assert!(left("https://other.example/").is_none());
        // 長すぎる待ちは待たずに知らせる
        pause(base, Duration::from_secs(120));
        assert!(matches!(wait(base, &|| false, &|_| {}), Err(Waited::TooLong(_))));
    }

    #[test]
    fn wait_ends_when_pause_ends() {
        let base = "https://busy-test2.example/";
        pause(base, Duration::from_millis(300));
        let t0 = Instant::now();
        let notes = std::cell::Cell::new(0);
        assert!(wait(base, &|| false, &|_| notes.set(notes.get() + 1)).is_ok());
        assert!(t0.elapsed() >= Duration::from_millis(250));
        assert_eq!(notes.get(), 1);
        pause(base, Duration::from_secs(30));
        assert!(matches!(wait(base, &|| true, &|_| {}), Err(Waited::Cancelled)));
    }
}
