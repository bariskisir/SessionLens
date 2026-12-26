use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));

    let document = get("https://api.openai.com/v1/dashboard/billing/credit_grants")?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    c.balance = money(num(&v["total_available"])?, "");
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
