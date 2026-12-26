use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));

    let document = get(
        "https://app.kilo.ai/api/trpc/user.getCreditBlocks,kiloPass.getState,user.getAutoTopUpPaymentMethod?batch=1&input=%7B%220%22%3A%7B%22json%22%3Anull%7D%2C%221%22%3A%7B%22json%22%3Anull%7D%2C%222%22%3A%7B%22json%22%3Anull%7D%7D",
    )?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    let payload = |i: usize| {
        let item = v
            .get(i)
            .or_else(|| v.get(i.to_string()))
            .unwrap_or(&Value::Null);
        either(&item["result"]["data"], "json")
    };
    let credits = payload(0);
    let pass = either(payload(1), "subscription");
    let balance = items(either(credits, "creditBlocks"))
        .iter()
        .filter_map(|b| num(&b["balance_mUsd"]))
        .reduce(|a, b| a + b)
        .or_else(|| num(&credits["totalBalance_mUsd"]))
        .map(|v| v / 1e6)
        .or_else(|| number(credits, "remaining remainingCredits creditsRemaining"))
        .or_else(|| {
            Some(
                number(credits, "total totalCredits creditsTotal limit")?
                    - number(credits, "used usedCredits creditsUsed consumed spent")?,
            )
        });
    if let (Some(used), Some(base)) = (
        num(&pass["currentPeriodUsageUsd"]),
        num(&pass["currentPeriodBaseCreditsUsd"]),
    ) {
        let total = base + num(&pass["currentPeriodBonusCreditsUsd"]).unwrap_or_default();
        c.add(
            "Pass",
            ratio(used, total).unwrap_or(100.),
            ["nextBillingAt", "nextRenewalAt", "renewsAt", "renewAt"]
                .iter()
                .find_map(|k| date(&pass[*k])),
        );
        c.plan = match text(pass, "tier planName tierName passName subscriptionName") {
            "tier_19" => "Starter",
            "tier_49" => "Pro",
            "tier_199" => "Expert",
            "" => "Kilo Pass",
            s => s,
        }
        .into();
        if let Some(n) = balance {
            c.plan.push_str(&format!(" - Balance ${n:.2}"))
        }
    } else {
        c.balance = money(balance?.max(0.), "")
    }
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
