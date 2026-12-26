use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));
    let aux;
    let document = {
        let main =
            get("https://zenmux.ai/api/v1/management/subscription/detail").unwrap_or_default();
        aux = get("https://zenmux.ai/api/v1/management/payg/balance").unwrap_or_default();
        main
    };
    parse(d, &document, &aux).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value, aux: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    let data = &v["data"];
    if v["success"] != false {
        for (key, label) in [("quota_5_hour", "5h"), ("quota_7_day", "7d")] {
            let q = &data[key];
            if let Some(n) = num(&q["usage_percentage"]) {
                c.add(label, percent(n), date(&q["resets_at"]))
            }
        }
    }
    let tier = title(text(&data["plan"], "tier"));
    if !tier.is_empty() {
        c.plan = format!("{tier} plan")
    }
    if let Some(n) = num(&aux["data"]["total_credits"]) {
        if c.metrics.is_empty() {
            c.balance = money(n, "")
        } else {
            if !c.plan.is_empty() {
                c.plan.push_str(" · ")
            }
            c.plan.push_str(&format!("PAYG ${n:.2}"))
        }
    }
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
