use super::*;
use crate::{
    foundation::Account,
    providers::oauth::{SessionStore, run_with_store},
};
use std::cell::RefCell;

struct Session(RefCell<Value>);
impl SessionStore for Session {
    fn read(&self, id: &str) -> anyhow::Result<Value> {
        assert_eq!(id, "antigravity");
        Ok(self.0.borrow().clone())
    }
    fn write(&self, id: &str, v: &Value) -> anyhow::Result<()> {
        assert_eq!(id, "antigravity");
        self.0.replace(v.clone());
        Ok(())
    }
}

fn account() -> Account {
    Account::from(descriptor("antigravity"))
}
fn session() -> Session {
    Session(RefCell::new(json!({
        "token":{"access_token":"old","refresh_token":"test-refresh","expiry":"2000-01-01T00:00:00Z"},
        "keep":true
    })))
}
fn replies() -> Mock {
    Mock::new(json!({
        "access_token":"current","expires_in":3600,"cloudaicompanionProject":"test",
        "groups":[{"displayName":"Test","buckets":[{"window":"5h","remainingFraction":0.75}]}],
        "models":{"test":{}}
    }))
}

#[test]
fn expired_session_refreshes_automatically_and_reuses_the_new_token() {
    let source = session();
    let http = replies();
    for _ in 0..2 {
        let result = run_with_store(&http, &source, &account(), None).unwrap();
        assert_eq!(result.metrics[0].used, 25.);
    }
    let requests = http.requests.lock().unwrap();
    assert_eq!(requests.len(), 5);
    let first = &requests[0];
    assert_eq!(first.url, "https://oauth2.googleapis.com/token");
    let form = url::form_urlencoded::parse(first.body.as_ref().unwrap().as_bytes())
        .collect::<std::collections::HashMap<_, _>>();
    assert_eq!(form["grant_type"], "refresh_token");
    assert_eq!(form["refresh_token"], "test-refresh");
    assert!(form["client_id"].ends_with(".apps.googleusercontent.com"));
    assert!(!form["client_secret"].is_empty());
    for request in &requests[1..] {
        assert!(
            request
                .headers
                .iter()
                .any(|(k, v)| k == "Authorization" && v == "Bearer current")
        );
    }
    let saved = source.0.borrow();
    assert_eq!(saved["token"]["access_token"], "current");
    assert_eq!(saved["token"]["refresh_token"], "test-refresh");
    assert_eq!(saved["token"]["token_type"], "Bearer");
    assert_eq!(saved["keep"], true);
    assert!(saved["token"].get("client_secret").is_none());
}
#[test]
fn warmup_uses_the_same_automatic_refresh() {
    let source = session();
    let http = replies();
    run_with_store(
        &http,
        &source,
        &account(),
        Some(&Metric {
            target: "test".into(),
            ..Default::default()
        }),
    )
    .unwrap();
    let requests = http.requests.lock().unwrap();
    assert_eq!(requests[0].url, "https://oauth2.googleapis.com/token");
    assert!(
        requests
            .last()
            .unwrap()
            .url
            .contains("streamGenerateContent")
    );
    assert_eq!(source.0.borrow()["token"]["access_token"], "current")
}
#[test]
fn disabling_refresh_keeps_the_original_session() {
    let source = session();
    let http = replies();
    let mut a = account();
    a.refresh_token = false;
    run_with_store(&http, &source, &a, None).unwrap();
    assert_eq!(http.requests.lock().unwrap().len(), 2);
    assert_eq!(source.0.borrow()["token"]["access_token"], "old")
}
#[test]
fn a_failed_refresh_leaves_the_original_session_intact() {
    let source = session();
    let before = source.0.borrow().clone();
    let http = Mock::new(json!({"error":"invalid_grant"}));
    assert!(run_with_store(&http, &source, &account(), None).is_err());
    assert_eq!(before, *source.0.borrow());
}
