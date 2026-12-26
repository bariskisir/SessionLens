use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let document = {
        let path = "https://api.deepgram.com/v1/projects";
        let fetch = |url: &str| {
            client.send(Request::get(url).header("Authorization", &format!("Token {key}")))
        };
        let projects = fetch(path)?;
        let id = items(either(&projects, "projects"))
            .iter()
            .map(|v| text(v, "project_id projectId id"))
            .find(|s| !s.is_empty())
            .context("Missing project")?;
        ensure!(
            id.chars().all(|c| c.is_ascii_alphanumeric() || c == '-'),
            "Invalid id"
        );
        fetch(&format!("{path}/{id}/balances"))?
    };
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    let total = items(either(v, "balances"))
        .iter()
        .filter(|b| {
            matches!(
                text(b, "units currency").to_lowercase().as_str(),
                "usd" | ""
            )
        })
        .filter_map(|b| number(b, "amount balance total_balance"))
        .reduce(|a, b| a + b)?;
    c.balance = money(total, "");
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
