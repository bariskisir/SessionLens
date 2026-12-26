use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));
    let aux;
    let document = {
        aux = get("https://api.commandcode.ai/alpha/billing/subscriptions").unwrap_or_default();
        get("https://api.commandcode.ai/alpha/billing/credits")?
    };
    parse(d, &document, &aux).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value, aux: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    let plan = text(&aux["data"], "planId");
    c.plan = if plan == "individual-go" {
        "Go".into()
    } else {
        title(plan)
    };
    for (k, label) in [("fiveHour", "Session"), ("weekly", "Weekly")] {
        let w = &v["windowLimits"][k];
        if let Some(cap) = num(&w["cap"]).filter(|n| *n > 0.) {
            c.add(
                label,
                100. * num(&w["used"]).unwrap_or(0.) / cap,
                date(&w["resetAt"]),
            )
        }
    }
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
