use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let document = {
        let fetch = |url: &str| {
            client.send(
                Request::get(url)
                    .bearer(key)
                    .header("MM-API-Source", "SessionLens"),
            )
        };
        fetch("https://api.minimax.io/v1/token_plan/remains")
            .or_else(|_| fetch("https://api.minimaxi.com/v1/token_plan/remains"))?
    };
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    let data = either(v, "data");
    for m in items(&data["model_remains"]) {
        let used = num(&m["current_interval_remaining_percent"])
            .map(|v| 100. - v)
            .or_else(|| {
                ratio(
                    num(&m["current_interval_usage_count"])?,
                    num(&m["current_interval_total_count"])?,
                )
            });
        if let Some(n) = used {
            let label = text(m, "model_name model name");
            c.add(
                if label.is_empty() { "Model" } else { label },
                n,
                date(&m["end_time"]),
            )
        }
    }
    if let Some(n) = num(&data["points_balance"]) {
        let amount = format!("{n:.2} pts");
        if c.metrics.is_empty() {
            c.balance = amount
        } else {
            c.plan = amount
        }
    }
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
