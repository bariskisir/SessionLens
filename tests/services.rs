use super::*;
use crate::{
    app, logging, notifications,
    providers::oauth::{antigravity, claude, codex},
    tray, usage,
};

#[test]
fn single_instance_releases_lock_on_exit() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("running.lock");
    let first = app::startup::lock_instance(&file).unwrap().unwrap();
    assert!(app::startup::lock_instance(&file).unwrap().is_none());
    drop(first);
    assert!(app::startup::lock_instance(&file).unwrap().is_some())
}
#[test]
fn login_and_activation_arguments() {
    for arg in ["--hidden", "-Embedding", "/Embedding"] {
        assert!(app::startup::hidden_flag(arg))
    }
    for arg in ["--show", "--demo", "hidden"] {
        assert!(!app::startup::hidden_flag(arg))
    }
}
#[test]
fn only_missing_settings_probe_accounts() {
    let dir = tempfile::tempdir().unwrap();
    let file = dir.path().join("settings.json");
    let (s, bad) = app::startup::initialize(&file, |a| a.name == "Codex");
    assert!(!bad);
    assert_eq!(s.providers.iter().filter(|a| a.enabled).count(), 1);
    let (saved, bad) = app::startup::initialize(&file, |_| panic!("should not probe"));
    assert!(!bad);
    assert!(saved.providers[0].enabled);
    std::fs::write(&file, b"{").unwrap();
    assert!(app::startup::initialize(&file, |_| panic!("should not probe")).1);
    assert_eq!(std::fs::read(file).unwrap(), b"{")
}
#[test]
fn manual_keys_override_environment_without_copying_it() {
    let mut s = Settings::default();
    let a = &mut s.providers[3];
    a.api_key = Some("  example  ".into());
    assert_eq!(a.key().as_deref(), Some("example"));
    a.api_key = Some(" ".into());
    assert_eq!(a.key(), a.environment())
}
#[test]
fn usage_preserves_order_and_skips_failed_or_stalled_providers() {
    let (tx, rx) = std::sync::mpsc::channel();
    let mut v = app::preview::cards(false);
    tx.send((0, v.pop())).unwrap();
    tx.send((3, v.pop())).unwrap();
    tx.send((1, v.pop())).unwrap();
    tx.send((2, None)).unwrap();
    let results = usage::gather(rx, std::time::Duration::from_millis(5), &Default::default());
    assert_eq!(
        results.iter().map(|c| c.name.as_str()).collect::<Vec<_>>(),
        ["Codex", "Claude", "OpenRouter"]
    );
    assert!(tx.send((4, None)).is_err())
}
#[test]
fn reset_countdowns_round_up() {
    for (seconds, expected) in [
        (0, "now"),
        (-1, "now"),
        (1, "1m"),
        (3610, "1h 1m"),
        (86400, "1d"),
        (90000, "1d 1h"),
    ] {
        assert_eq!(usage::duration(seconds), expected)
    }
}
#[test]
fn tray_order_and_linux_fallback() {
    let ids = |linux| tray::entries(linux).map(|(id, _)| id).collect::<Vec<_>>();
    assert_eq!(ids(false), ["settings", "refresh", "exit"]);
    assert_eq!(ids(true), ["usage", "settings", "refresh", "exit"])
}
#[test]
fn daily_log_respects_filter() {
    let d = tempfile::tempdir().unwrap();
    logging::append(d.path(), 2, 3, "skipped");
    logging::append(d.path(), 2, 1, "warning");
    let path = d.path().read_dir().unwrap().next().unwrap().unwrap().path();
    let text = std::fs::read_to_string(path).unwrap();
    assert!(text.contains("[warn] warning"));
    assert!(!text.contains("skipped"))
}
#[test]
fn native_test_is_independent_of_remote_channels() {
    let mut received = None;
    let http = Mock::new(Value::Null);
    notifications::deliver(
        &http,
        &Settings::default().notification,
        notifications::TEST_MESSAGE,
        |title, message| received = Some((title.to_owned(), message.to_owned())),
    );
    assert_eq!(
        received,
        Some(("Session Lens".into(), notifications::TEST_MESSAGE.into()))
    );
    assert!(http.requests.lock().unwrap().is_empty())
}
#[test]
fn all_oauth_services_handle_throttling_auth_errors_and_timeout() {
    for code in [0, 401, 403, 429, 500] {
        let h = Mock {
            fail: Some(code),
            ..Mock::new(Value::Null)
        };
        assert!(codex::run(&h, descriptor("codex"), "test", &Value::Null, false).is_err());
        assert!(claude::run(&h, descriptor("claude"), "test", &Value::Null, false).is_err());
        assert!(antigravity::run(&h, descriptor("antigravity"), "test", None).is_err());
        for req in h.requests.lock().unwrap().iter() {
            assert!(req.url.starts_with("https://"));
            assert!(
                !req.headers
                    .iter()
                    .any(|(name, _)| name.eq_ignore_ascii_case("user-agent"))
            )
        }
    }
}
