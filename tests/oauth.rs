use super::*;
use crate::providers::oauth::{antigravity, claude, codex, expired};
#[test]
fn codex_quota_and_notices() {
    let result=codex::parse(descriptor("codex"),&json!({"plan_type":"pro-lite","additional_rate_limits":[{"rate_limit":{"primary_window":{"used_percent":64,"reset_at":1893456000},"secondary_window":{"used_percent":30,"reset_at":1893456000000_i64}}}]}),&json!({"available_count":2})).unwrap();
    assert_eq!(result.plan, "Pro Lite");
    assert_eq!(result.notice, "2 resets");
    assert_eq!(result.metrics[0].reset, result.metrics[1].reset)
}
#[test]
fn claude_plan_and_windows() {
    let result=claude::parse(descriptor("claude"),&json!({"five_hour":{"utilization":22},"seven_day":{"utilization":99,"resets_at":"2030-01-01T00:00:00Z"}}),&json!({"rateLimitTier":"default_claude_max"})).unwrap();
    assert_eq!(result.plan, "Max");
    assert_eq!(result.metrics[1].reset, Some(1893456000))
}
#[test]
fn groups_keep_separate_targets() {
    let result=antigravity::parse(descriptor("antigravity"),&json!({"groups":[{"displayName":"Gemini Models","buckets":[{"window":"weekly","bucketId":"pro-7d","remainingFraction":1.0},{"window":"5h","bucketId":"pro-5h","remainingFraction":0.5},{"window":"daily","bucketId":"flash","remainingFraction":0.1}]}]}),&json!({"paidTier":{"id":"google-ultra"}})).unwrap();
    assert_eq!(result.plan, "Ultra");
    let m = result.metrics;
    assert_eq!(m[0].used, 50.);
    assert_eq!(m[0].label, "Session");
    assert_eq!(m[0].target, m[2].target);
    assert_ne!(m[0].target, m[1].target)
}
#[test]
fn rejects_missing_quota() {
    for v in [Value::Null, json!({}), json!("bad")] {
        assert!(codex::parse(descriptor("codex"), &v, &v).is_err());
        assert!(claude::parse(descriptor("claude"), &v, &v).is_err());
        assert!(antigravity::parse(descriptor("antigravity"), &v, &v).is_err())
    }
}
#[test]
fn expiration_is_provider_specific() {
    let codex = json!({"tokens":{"refresh_token":"example"},"last_refresh":"2026-01-01T00:00:00Z"});
    assert!(!expired("codex", &codex, 1767225601));
    assert!(expired("codex", &codex, 1767225600 + 86400 * 9));
    assert!(expired(
        "claude",
        &json!({"claudeAiOauth":{"refreshToken":"x","expiresAt":1767225600000_i64}}),
        1767225600
    ));
    assert!(!expired(
        "antigravity",
        &json!({"token":{"access_token":"abc"}}),
        1767225600
    ))
}
#[test]
fn candidate_ranking() {
    let v = json!({"models":{"gemini-pro":{"recommended":true},"internal":{"displayName":"Gemini Flash","isInternal":true},"other":{"displayName":"Gemini Flash"},"claude":{}}});
    let mut m = Metric {
        target: "gemini flash".into(),
        ..Default::default()
    };
    let ids = antigravity::rank(&v, &m);
    assert_eq!(ids[0], "other");
    assert!(!ids.contains(&"internal".into()));
    m.models.push("claude".into());
    assert_eq!(antigravity::rank(&v, &m)[0], "claude")
}
#[test]
fn opaque_target_by_timestamp() {
    let v = json!({"models":{"opaque":{"quotaInfo":{"resetTime":"2030-01-01T00:00:00Z","remainingFraction":0.76}},"unknown":{}}});
    let m = Metric {
        target: "future".into(),
        used: 24.,
        reset: Some(1893456009),
        ..Default::default()
    };
    assert_eq!(antigravity::rank(&v, &m), ["opaque"])
}
#[test]
fn claude_warm_request() {
    let mock = Mock::new(json!({"data":[{"id":"alpha"}]}));
    claude::run(&mock, descriptor("claude"), "example", &Value::Null, true).unwrap();
    assert!(
        mock.requests.lock().unwrap()[1]
            .body
            .as_ref()
            .unwrap()
            .contains("alpha")
    )
}
#[test]
fn codex_selects_visible_model() {
    let mock = Mock::new(
        json!({"models":[{"slug":"disabled","hidden":true},{"slug":"visible","supported_reasoning_levels":[{"effort":"high"},{"effort":"low"}]}]}),
    );
    codex::run(&mock, descriptor("codex"), "example", &Value::Null, true).unwrap();
    let requests = mock.requests.lock().unwrap();
    let body = requests.last().unwrap().body.as_ref().unwrap();
    assert!(body.contains("visible") && body.contains("low"))
}
