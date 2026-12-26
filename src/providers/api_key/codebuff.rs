use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let document = client.send(
        Request::get("https://www.codebuff.com/api/v1/usage")
            .bearer(key)
            .json(json!({"fingerprintId":"sessionlens-usage"})),
    )?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    if let Some(n) = num(&v["remainingBalance"]) {
        c.plan = format!("Balance {n:.2}")
    }
    c.add(
        "Quota",
        ratio(num(&v["usage"])?, num(&v["quota"])?)?,
        date(&v["next_quota_reset"]),
    );
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
