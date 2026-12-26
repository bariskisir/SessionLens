use super::*;
use crate::{notifications::Tracker, state::Engine, warmup::Warmup};
fn events(values: &[f64]) -> Vec<usize> {
    let mut t = Tracker::default();
    let n = Settings::default().notification;
    values
        .iter()
        .map(|p| t.evaluate(&cards(*p), &n, true).1.len())
        .collect()
}
#[test]
fn baseline_and_escalation() {
    assert_eq!(
        events(&[60., 70., 80., 90., 99., 100., 100.]),
        [0, 1, 0, 1, 0, 1, 0]
    )
}
#[test]
fn hysteresis() {
    assert_eq!(events(&[63., 71., 69., 70., 64., 71.]), [0, 1, 0, 0, 0, 1])
}
#[test]
fn reset_rearms() {
    assert_eq!(events(&[56., 1., 0., 18., 5.]), [0, 1, 0, 0, 1])
}
#[test]
fn outage_rebaselines() {
    let mut t = Tracker::default();
    let n = Settings::default().notification;
    t.evaluate(&cards(30.), &n, true);
    t.evaluate(&[], &n, true);
    assert!(t.evaluate(&cards(98.), &n, true).1.is_empty())
}
#[test]
fn transient_alert_is_discarded() {
    let mut t = Tracker::default();
    let n = Settings::default().notification;
    t.evaluate(&cards(30.), &n, false);
    assert!(t.evaluate(&cards(99.), &n, false).0);
    assert!(t.evaluate(&cards(40.), &n, true).1.is_empty())
}
#[test]
fn deduplicates_full_buckets() {
    let mut t = Tracker::default();
    let n = Settings::default().notification;
    t.evaluate(&cards(60.), &n, true);
    let mut c = cards(100.);
    c.extend(cards(91.));
    let (_, msg) = t.evaluate(&c, &n, true);
    assert_eq!(msg.len(), 1);
    assert!(msg[0].contains("Resets at"));
    assert_eq!(msg[0].lines().count(), 1)
}
fn enabled() -> Settings {
    let mut s = Settings::default();
    s.providers[0].enabled = true;
    s
}
#[test]
fn warmup_requires_permission() {
    let mut w = Warmup::default();
    let mut s = enabled();
    s.providers[0].start_window_after_reset = Some(false);
    for _ in 0..3 {
        assert!(w.observe(&s, &cards(0.)).1.is_empty())
    }
}
#[test]
fn warmup_confirms_a_persistent_drop() {
    let mut w = Warmup::default();
    let s = enabled();
    assert!(w.observe(&s, &cards(48.)).1.is_empty());
    assert!(w.observe(&s, &cards(1.)).0);
    assert_eq!(w.observe(&s, &cards(1.)).1.len(), 1);
    w.complete("codex", "", 100);
    assert!(w.observe(&s, &cards(1.)).1.is_empty())
}
#[test]
fn recovered_window_is_not_warmed() {
    let mut w = Warmup::default();
    let s = enabled();
    w.observe(&s, &cards(30.));
    w.observe(&s, &cards(0.));
    assert!(w.observe(&s, &cards(30.)).1.is_empty())
}
#[test]
fn independent_buckets_and_retry() {
    let mut w = Warmup::default();
    let s = enabled();
    let mut c = cards(0.);
    for name in ["A", "B", "C"] {
        let mut m = Metric::new(name, 0., None);
        m.target = if name == "C" { "B".into() } else { name.into() };
        c[0].metrics.push(m)
    }
    w.observe(&s, &c);
    assert_eq!(w.observe(&s, &c).1.len(), 3);
    w.complete("codex", "", 1);
    w.complete("codex", "B", 1);
    let actions = w.observe(&s, &c).1;
    assert_eq!(actions.len(), 1);
    assert_eq!(actions[0].1.target, "A")
}
#[test]
fn ignores_one_missed_cycle() {
    let s = enabled();
    let mut w = Warmup::default();
    w.observe(&s, &cards(20.));
    w.observe(&s, &[]);
    assert!(!w.observe(&s, &cards(0.)).0)
}
#[test]
fn moving_reset_requires_confirmation() {
    let s = enabled();
    let mut w = Warmup::default();
    let mut c = cards(3.);
    w.observe(&s, &c);
    c[0].metrics[0].reset = Some(1900000000);
    assert!(w.observe(&s, &c).0);
    assert_eq!(w.observe(&s, &c).1.len(), 1)
}
#[test]
fn late_replies_cannot_restore_an_account() {
    let (tx, _) = std::sync::mpsc::channel();
    let mut e = Engine::new(tx, enabled(), true, false);
    e.change(Settings::default());
    e.measured(0, cards(85.));
    assert!(e.cards.is_empty())
}
#[test]
fn publishes_before_confirming() {
    let (tx, _) = std::sync::mpsc::channel();
    let mut e = Engine::new(tx, enabled(), true, false);
    e.measured(0, cards(75.));
    e.measured(0, cards(0.));
    assert_eq!(e.cards[0].metrics[0].used, 0.);
    assert!(e.confirm);
    assert!(
        (9..=10).contains(
            &e.next
                .saturating_duration_since(std::time::Instant::now())
                .as_secs()
        )
    );
    e.measured(0, cards(0.));
    assert!(!e.confirm)
}
#[test]
fn reschedule_and_manual() {
    let (tx, _) = std::sync::mpsc::channel();
    let mut e = Engine::new(tx, enabled(), true, false);
    let mut s = enabled();
    s.refresh.minute = 20;
    e.change(s);
    assert!(e.next > std::time::Instant::now());
    e.manual();
    assert!(e.next <= std::time::Instant::now())
}
