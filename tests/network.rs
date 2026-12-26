use super::*;
use crate::{
    foundation::REPO,
    net::{
        Network,
        user_agent::{USER_AGENT, chrome},
    },
    notifications, telemetry,
    updates::*,
};
use std::{
    io::{BufRead, BufReader, Write},
    net::TcpListener,
};

#[test]
fn chrome_matches_reduced_desktop_format() {
    for (os, platform) in [
        ("windows", "Windows NT 10.0; Win64; x64"),
        ("linux", "X11; Linux x86_64"),
        ("macos", "Macintosh; Intel Mac OS X 10_15_7"),
    ] {
        assert_eq!(
            chrome(os, Some("157.2.13.14")),
            format!(
                "Mozilla/5.0 ({platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/157.0.0.0 Safari/537.36"
            )
        );
        assert_eq!(chrome(os, Some("unknown")), chrome(os, None))
    }
}
fn loopback(status: u16, body: &'static str) -> anyhow::Result<Value> {
    let listener = TcpListener::bind(("127.0.0.1", 0))?;
    let req =
        Request::get(&format!("http://{}/", listener.local_addr()?)).header("uSeR-aGenT", "custom");
    let thread = std::thread::spawn(move || {
        let (mut conn, _) = listener.accept().unwrap();
        let mut lines = vec![];
        for line in BufReader::new(&conn).lines() {
            let l = line.unwrap();
            if l.is_empty() {
                break;
            }
            if l.to_ascii_lowercase().starts_with("user-agent:") {
                lines.push(l)
            }
        }
        write!(
            conn,
            "HTTP/1.1 {status} OK\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
            body.len()
        )
        .unwrap();
        lines
    });
    let reply = Network.send(req);
    let lines = thread.join().unwrap();
    assert_eq!(lines.len(), 1);
    assert_eq!(
        lines[0].split_once(':').unwrap().1.trim(),
        USER_AGENT.as_str()
    );
    reply
}
#[test]
fn network_applies_only_one_chrome_header() {
    assert_eq!(loopback(200, r#"{"ok":true}"#).unwrap()["ok"], true)
}
#[test]
fn rejects_http_errors_and_malformed_json() {
    assert!(loopback(429, "{}").is_err());
    assert!(loopback(200, "<html>").is_err());
    assert!(Network.send(Request::get("http://example.com")).is_err())
}
#[test]
fn no_content_and_streamed_warmup_succeed() {
    assert!(loopback(204, "").unwrap().is_null());
    assert!(loopback(200, "data: hello").unwrap().is_null())
}
#[test]
fn remote_notifications_use_configured_destinations() {
    let mut n = Settings::default().notification;
    let h = Mock::new(json!({}));
    assert_eq!(notifications::remote(&h, &n, "test"), 0);
    n.telegram.enabled = true;
    n.telegram.chat_id = "42".into();
    n.telegram.token = Some("example".into());
    n.discord.enabled = true;
    n.discord.webhook_url = Some("https://example.org/hook".into());
    assert_eq!(notifications::remote(&h, &n, "test"), 2);
    let r = h.requests.lock().unwrap();
    assert_eq!(r.len(), 2);
    assert_eq!(r[0].url, "https://api.telegram.org/botexample/sendMessage");
    let body = |i: usize| serde_json::from_str::<Value>(r[i].body.as_ref().unwrap()).unwrap();
    assert_eq!(body(0), json!({"chat_id":"42","text":"test"}));
    assert_eq!(body(1)["content"], "test");
    assert_eq!(r[1].url, "https://example.org/hook")
}
#[test]
fn telemetry_opt_out_has_no_side_effects() {
    let d = tempfile::tempdir().unwrap();
    let file = d.path().join("telemetry.json");
    let s = Settings {
        telemetry_enabled: false,
        ..Default::default()
    };
    let h = Mock::new(json!({}));
    telemetry::startup(&h, &s, &file).unwrap();
    assert!(!file.exists());
    assert!(h.requests.lock().unwrap().is_empty())
}
#[test]
fn startup_retains_id_and_excludes_credentials() {
    let d = tempfile::tempdir().unwrap();
    let file = d.path().join("telemetry.json");
    let mut s = Settings {
        telemetry_enabled: true,
        ..Default::default()
    };
    s.notification.telegram.token = Some("my-private-token".into());
    let h = Mock::new(json!({}));
    for _ in 0..2 {
        telemetry::startup(&h, &s, &file).unwrap()
    }
    let id = serde_json::from_slice::<Value>(&std::fs::read(file).unwrap()).unwrap();
    for req in h.requests.lock().unwrap().iter() {
        let body = req.body.as_ref().unwrap();
        assert!(body.contains(id["installationId"].as_str().unwrap()));
        assert!(!body.contains("my-private-token"))
    }
}
fn release() -> Value {
    let name = "session-lens-2.0.0-windows-x64-setup.exe";
    json!({"tag_name":"v2.0.0","draft":false,"prerelease":false,"assets":[{"name":name,"size":7,"digest":"sha256:abcdef","browser_download_url":format!("{REPO}/releases/download/v2.0.0/{name}")}]})
}
#[test]
fn stable_releases_only() {
    assert_eq!(version(&release()).unwrap(), "2.0.0");
    for key in ["draft", "prerelease"] {
        let mut r = release();
        r[key] = json!(true);
        assert!(version(&r).is_err())
    }
    for tag in ["v1.1.0-beta", "latest", ""] {
        let mut r = release();
        r["tag_name"] = json!(tag);
        assert!(version(&r).is_err())
    }
}
#[test]
fn installer_checks_name_platform_and_origin() {
    let mut r = release();
    assert!(installer(&r, "2.0.0", "x64").is_ok());
    assert!(installer(&r, "2.0.0", "arm64").is_err());
    assert!(installer(&r, "2.1.0", "x64").is_err());
    r["assets"][0]["browser_download_url"] = json!("https://example.org/file.exe");
    assert!(installer(&r, "2.0.0", "x64").is_err())
}
#[test]
fn installer_verifies_length_and_digest() {
    let r = release();
    let a = &r["assets"][0];
    assert!(verify(a, 7, "ABCDEF").is_ok());
    assert!(verify(a, 6, "abcdef").is_err());
    assert!(verify(a, 7, "abcdee").is_err());
    assert!(install(std::path::Path::new("untrusted.exe")).is_err())
}
