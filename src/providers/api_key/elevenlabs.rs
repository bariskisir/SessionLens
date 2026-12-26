use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let document = client.send(
        Request::get("https://api.elevenlabs.io/v1/user/subscription").header("xi-api-key", key),
    )?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    c.plan = title(text(v, "tier"));
    c.add(
        "Session",
        ratio(num(&v["character_count"])?, num(&v["character_limit"])?)?,
        Some(date(&v["next_character_count_reset_unix"])?),
    );
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
