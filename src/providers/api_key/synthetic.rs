use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));

    let document = get("https://api.synthetic.new/v2/quotas")?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    for q in items(v)
        .iter()
        .chain(v.as_object().into_iter().flat_map(|m| m.values()))
    {
        if let Some(n) = num(&q["usedPercent"]) {
            let mut w = Metric::new(
                q["label"].as_str().unwrap_or("Quota"),
                n,
                date(&q["resetsAt"]),
            );
            if w.reset.is_none()
                && let Some(minutes) = num(&q["windowMinutes"])
            {
                w.detail = format!("{minutes:.0}m window")
            }
            c.metrics.push(w)
        }
    }
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
