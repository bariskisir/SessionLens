use crate::{
    foundation::Settings,
    net::Cycle,
    providers::{Card, api_key, oauth},
};
use std::time::{Duration, Instant};
pub fn collect(s: &Settings, cycle: Cycle) -> Vec<Card> {
    let (tx, rx) = std::sync::mpsc::channel();
    for (i, a) in s.providers.iter().enumerate().filter(|(_, a)| a.enabled) {
        let Some(d) = a.descriptor() else { continue };
        let a = a.clone();
        let sender = tx.clone();
        let http = cycle.clone();
        std::thread::spawn(move || {
            if http.cancelled() {
                return;
            }
            let result = if d.auth_kind == "oauth" {
                oauth::run(&http, &a, None).ok()
            } else {
                a.key().and_then(|key| api_key::query(&http, d, &key).ok())
            };
            let _ = sender.send((i, result));
        });
    }
    drop(tx);
    gather(rx, Duration::from_secs(45), &cycle)
}
pub(crate) fn gather(
    rx: std::sync::mpsc::Receiver<(usize, Option<Card>)>,
    timeout: Duration,
    cycle: &Cycle,
) -> Vec<Card> {
    let deadline = Instant::now() + timeout;
    let mut rows = vec![];
    while !cycle.cancelled() {
        let remaining = deadline.saturating_duration_since(Instant::now());
        match rx.recv_timeout(remaining.min(Duration::from_millis(100))) {
            Ok((i, Some(c))) => rows.push((i, c)),
            Ok((_, None)) => {}
            Err(std::sync::mpsc::RecvTimeoutError::Timeout) if Instant::now() < deadline => {}
            Err(_) => break,
        }
    }
    rows.sort_by_key(|(i, c)| (!c.balance.is_empty(), *i));
    rows.into_iter().map(|(_, c)| c).collect()
}
pub fn duration(seconds: i64) -> String {
    if seconds <= 0 {
        return "now".into();
    }
    let total = seconds.saturating_add(59) / 60;
    let (d, h, m) = (total / 1440, total / 60 % 24, total % 60);
    if seconds >= 86400 {
        if h > 0 {
            format!("{d}d {h}h")
        } else if m > 0 {
            format!("{d}d {m}m")
        } else {
            format!("{d}d")
        }
    } else if total >= 60 {
        format!("{}h {m}m", total / 60)
    } else {
        format!("{m}m")
    }
}
