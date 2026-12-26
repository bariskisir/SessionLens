use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));

    let document = get("https://api.deepseek.com/user/balance")?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    c.balance = ["usd", "cny"]
        .iter()
        .filter_map(|unit| {
            let x = items(&v["balance_infos"])
                .iter()
                .find(|x| text(x, "currency").eq_ignore_ascii_case(unit))?;
            let amount = num(&x["total_balance"])?;
            (*unit == "usd" || amount != 0.).then(|| money(amount, unit))
        })
        .collect::<Vec<_>>()
        .join(" / ");
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
