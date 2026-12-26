use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));

    let document = get("https://api.github.com/copilot_internal/user")?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    c.plan = title(text(v, "copilot_plan copilot_plan_type"));
    let mut unlimited = v["token_based_billing"] == true;
    let snapshots = &v["quota_snapshots"];
    for (key, fallback, label) in [
        ("premium_interactions", "completions", "Premium"),
        ("chat", "chat", "Chat"),
    ] {
        let s = snapshots
            .get(key)
            .or_else(|| {
                snapshots
                    .as_object()?
                    .iter()
                    .find(|(k, _)| {
                        if key == "chat" {
                            k.contains("chat")
                        } else {
                            k.contains("premium") || k.contains("completion") || k.contains("code")
                        }
                    })
                    .map(|(_, v)| v)
            })
            .unwrap_or(&Value::Null);
        if s["unlimited"] == true {
            unlimited = true;
            continue;
        }
        if let Some(p) = num(&s["percent_remaining"]).or_else(|| {
            ratio(
                num(&v["limited_user_quotas"][fallback])?,
                num(&v["monthly_quotas"][fallback])?,
            )
        }) {
            c.add(label, 100. - p, date(&v["quota_reset_date"]))
        }
    }
    if !unlimited && c.metrics.is_empty() {
        return None;
    }

    Some(c)
}
