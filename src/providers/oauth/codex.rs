use super::*;
pub(super) fn refresh(token: &str) -> Request {
    Request::get("https://auth.openai.com/oauth/token").form(&[
        ("client_id", "app_EMoamEEZ73f0CkXaXp7hrann"),
        ("grant_type", "refresh_token"),
        ("refresh_token", token),
        ("scope", "openid profile email"),
    ])
}
pub(crate) fn run(
    http: &dyn Http,
    d: &Descriptor,
    token: &str,
    t: &Value,
    warm: bool,
) -> Result<Card> {
    let request = |path: &str| {
        let mut r = Request::get(&format!("https://chatgpt.com/backend-api/{path}"))
            .bearer(token)
            .header("originator", "codex_cli_rs");
        if let Some(id) = t["account_id"].as_str() {
            r = r.header("ChatGPT-Account-Id", id)
        }
        r
    };
    if warm {
        let mut url = "codex/models".to_string();
        if let Ok(v) = http.send(Request::get(
            "https://registry.npmjs.org/@openai/codex/latest",
        )) && let Some(ver) = v["version"].as_str()
            && semver::Version::parse(ver).is_ok()
        {
            url.push_str(&format!("?client_version={ver}"))
        }
        let models = http.send(request(&url))?;
        let model = items(&models["models"])
            .iter()
            .find(|m| {
                m["hidden"] != true
                    && m["visibility"] != "hide"
                    && !text(m, "slug model id").is_empty()
            })
            .context("No visible model")?;
        let mut body = json!({
            "model": text(model,"slug model id"),
            "input": [{"type":"message","role":"user","content":[{"type":"input_text","text":"2+2"}]}],
            "stream": true,
            "store": false,
            "instructions": ".",
            "text": {"verbosity":"low"}
        });
        if let Some(effort) = items(&model["supported_reasoning_levels"])
            .iter()
            .filter_map(|l| l["effort"].as_str())
            .min_by_key(|s| {
                ["none", "minimal", "low", "medium", "high", "xhigh"]
                    .iter()
                    .position(|x| x == s)
                    .unwrap_or(6)
            })
        {
            body["reasoning"] = json!({"effort":effort,"summary":"auto"})
        }
        http.send(
            request("codex/responses")
                .header("OpenAI-Beta", "responses=experimental")
                .header("Accept", "text/event-stream")
                .json(body),
        )?;
        return Ok(Card::new(d));
    }
    let v = http.send(request("wham/usage"))?;
    let credits = http
        .send(request("wham/rate-limit-reset-credits"))
        .unwrap_or_default();
    parse(d, &v, &credits)
}
pub(crate) fn parse(d: &Descriptor, v: &Value, credits: &Value) -> Result<Card> {
    let mut c = Card::new(d);
    c.plan = match text(v, "plan_type").to_lowercase().as_str() {
        "prolite" | "pro-lite" => "Pro Lite".into(),
        "edu" => "Education".into(),
        s => title(s),
    };
    let limits = v
        .get("rate_limit")
        .or_else(|| {
            items(&v["additional_rate_limits"])
                .iter()
                .find_map(|r| r.get("rate_limit"))
        })
        .context("No rate limit")?;
    for (k, label) in [
        ("primary_window", "Session"),
        ("secondary_window", "Weekly"),
    ] {
        let w = &limits[k];
        if let (Some(n), Some(reset)) = (num(&w["used_percent"]), date(&w["reset_at"])) {
            c.add(label, n, Some(reset))
        }
    }
    let embedded = &v["rate_limit_reset_credits"];
    if let Some(n) = num(&credits["available_count"])
        .or_else(|| num(&embedded["available_count"]))
        .filter(|n| *n > 0. && n.fract() == 0.)
    {
        c.notice = format!("{n} reset{}", if n == 1. { "" } else { "s" });
        let rows = credits.get("credits").unwrap_or(&embedded["credits"]);
        if let Some(at) = items(rows)
            .iter()
            .filter(|x| text(x, "status").eq_ignore_ascii_case("available"))
            .filter_map(|x| date(&x["expires_at"]))
            .filter(|n| *n > chrono::Utc::now().timestamp())
            .min()
            .and_then(|t| chrono::DateTime::from_timestamp(t, 0))
        {
            c.notice.push_str(&format!(
                " expires {}",
                at.with_timezone(&chrono::Local).format("%d.%m")
            ))
        }
    }
    ensure!(!c.metrics.is_empty(), "Missing windows");
    Ok(c)
}
