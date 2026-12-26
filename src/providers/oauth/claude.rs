use super::*;
pub(super) fn refresh(token: &str) -> Request {
    Request::get("https://platform.claude.com/v1/oauth/token").form(&[
        ("grant_type", "refresh_token"),
        ("refresh_token", token),
        ("client_id", "9d1c250a-e61b-44d9-88ed-5944d1962f5e"),
    ])
}
pub(crate) fn run(
    http: &dyn Http,
    d: &Descriptor,
    token: &str,
    t: &Value,
    warm: bool,
) -> Result<Card> {
    let req = |path: &str, beta: &str| {
        Request::get(&format!("https://api.anthropic.com/{path}"))
            .bearer(token)
            .header("anthropic-beta", beta)
            .header("anthropic-version", "2023-06-01")
            .header("x-app", "cli")
            .header("anthropic-dangerous-direct-browser-access", "true")
    };
    if warm {
        let models = http.send(req("v1/models", "oauth-2025-04-20"))?;
        let id = items(&models["data"])
            .iter()
            .find_map(|x| x["id"].as_str())
            .context("No models")?;
        let body = json!({
            "model": id,
            "max_tokens": 128,
            "stream": false,
            "system": [{"type": "text", "text": "You are Claude Code, Anthropic's official CLI for Claude."}],
            "messages": [{"role": "user", "content": [{"type": "text", "text": "2+2"}]}]
        });
        http.send(
            req(
                "v1/messages?beta=true",
                "claude-code-20250219,oauth-2025-04-20",
            )
            .json(body),
        )?;
        return Ok(Card::new(d));
    }
    let v = http.send(req("api/oauth/usage", "oauth-2025-04-20"))?;
    parse(d, &v, t)
}
pub(crate) fn parse(d: &Descriptor, v: &Value, t: &Value) -> Result<Card> {
    let mut c = Card::new(d);
    let plan = text(t, "subscriptionType rateLimitTier");
    c.plan = if plan == "default_claude_ai" {
        "Claude AI".into()
    } else {
        tier(plan, &["max", "pro", "team", "enterprise", "free"])
    };
    for (k, label) in [("five_hour", "Session"), ("seven_day", "Weekly")] {
        let w = &v[k];
        if let Some(n) = num(&w["utilization"]) {
            c.add(label, n, date(&w["resets_at"]))
        }
    }
    ensure!(!c.metrics.is_empty(), "No usage windows");
    Ok(c)
}
