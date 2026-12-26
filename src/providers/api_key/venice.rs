use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));

    let document = get("https://api.venice.ai/api/v1/billing/balance")?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    let b = either(v, "balances");
    let usd = num(&b["usd"]).filter(|v| *v > 0.);
    let diem = num(&b["diem"]);
    c.balance = if !v["canConsume"].as_bool()? {
        "Unavailable".into()
    } else if text(v, "consumptionCurrency").eq_ignore_ascii_case("USD")
        && let Some(x) = usd
    {
        money(x, "")
    } else if let (Some(d), Some(a)) = (diem, num(&v["diemEpochAllocation"]).filter(|a| *a > 0.)) {
        format!(
            "DIEM {d:.2} / {a:.2} ({:.1}%)",
            ((a - d) * 100. / a).clamp(0., 100.)
        )
    } else if let Some(x) = diem.filter(|x| *x > 0.) {
        format!("DIEM {x:.2}")
    } else {
        money(usd?, "")
    };
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
