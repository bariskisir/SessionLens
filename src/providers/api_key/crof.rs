use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));

    let document = get("https://crof.ai/usage_api/")?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    let credits = num(&v["credits"])?;
    if let (Some(plan), Some(remaining)) = (
        number(v, "requestsPlan requests_plan"),
        number(v, "usableRequests usable_requests"),
    ) {
        let zone = chrono_tz::America::Chicago;
        let midnight = chrono::Utc::now()
            .with_timezone(&zone)
            .date_naive()
            .succ_opt()?
            .and_hms_opt(0, 0, 0)?
            .and_local_timezone(zone)
            .single()?;
        c.add(
            "Requests",
            100. - ratio(remaining, plan).unwrap_or(0.).floor(),
            Some(midnight.timestamp()),
        );
        c.add("Credits", if credits > 0. { 0. } else { 100. }, None)
    } else {
        c.balance = money(credits, "")
    }
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
