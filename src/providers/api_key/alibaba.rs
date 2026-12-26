use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let endpoint = concat!(
        "https://modelstudio.console.alibabacloud.com/data/api.json",
        "?action=zeldaEasy.broadscope-bailian.codingPlan.queryCodingPlanInstanceInfoV2",
        "&product=broadscope-bailian&api=queryCodingPlanInstanceInfoV2&currentRegionId=ap-southeast-1"
    );
    let document = client.send(
        Request::get(endpoint)
            .bearer(key)
            .header("x-api-key", key)
            .header("X-DashScope-API-Key", key)
            .json(json!({})),
    )?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    for x in ["codingPlanQuotaWindows", "quotaWindows", "data"]
        .iter()
        .flat_map(|k| items(&v[*k]))
    {
        if let Some(n) = number(x, "usedAmount usagePercent") {
            c.add(
                x["windowType"].as_str().unwrap_or("Quota"),
                n,
                date(&x["nextResetAt"]),
            )
        }
    }
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
