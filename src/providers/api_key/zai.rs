use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));

    let document = get("https://api.z.ai/api/monitor/usage/quota/limit")?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    if v["success"] == false {
        return None;
    }
    let data = either(v, "data");
    c.plan = text(data, "planName plan plan_type packageName level").into();
    let mut quotas = vec![];
    let mut time = None;
    for q in items(either(data, "limits")) {
        let unit = q["unit"].as_i64().unwrap_or_default();
        let (name, minutes) = match unit {
            1 => ("day", 1440),
            3 => ("hour", 60),
            5 => ("minute", 1),
            6 => ("week", 10080),
            _ => ("", 0),
        };
        let count = q["number"].as_i64().unwrap_or_default();
        let n = num(&q["usage"])
            .filter(|n| *n > 0.)
            .and_then(|limit| {
                let used = num(&q["currentValue"]);
                let other = num(&q["remaining"]).map(|r| limit - r);
                ratio(used.or(other)?.max(other.unwrap_or_default()), limit)
            })
            .or_else(|| num(&q["percentage"]))
            .unwrap_or_default();
        let label = match text(q, "type") {
            "TIME_LIMIT" => "MCP".to_owned(),
            "TOKENS_LIMIT" if unit == 3 && count == 5 => "5-hour".into(),
            "TOKENS_LIMIT" if count > 0 && minutes > 0 => {
                format!("{count} {name}{} window", if count == 1 { "" } else { "s" })
            }
            "TOKENS_LIMIT" => "Tokens".into(),
            _ => continue,
        };
        let m = Metric::new(&label, n, date(&q["nextResetTime"]));
        if label == "MCP" {
            time = Some(m)
        } else {
            quotas.push((count.saturating_mul(minutes), m))
        }
    }
    quotas.sort_by_key(|a| a.0);
    if !quotas.is_empty() {
        c.metrics.push(quotas.remove(0).1);
        if let Some((_, m)) = quotas.pop() {
            c.metrics.push(m)
        }
    }
    c.metrics.extend(time);
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
