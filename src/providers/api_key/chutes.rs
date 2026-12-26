use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let get = |url: &str| client.send(Request::get(url).bearer(key));
    let mut aux = Value::Null;
    let document = {
        let root = get("https://api.chutes.ai/users/me/subscription_usage").unwrap_or_default();
        let mut snapshot = Card::default();
        chutes(&mut snapshot, &root, "");
        if snapshot.metrics.len() < 2 {
            let quotas = get("https://api.chutes.ai/users/me/quotas").unwrap_or_default();
            let list = quotas
                .get("quotas")
                .or_else(|| quotas.get("data"))
                .or_else(|| quotas.get("result"))
                .unwrap_or(&quotas);
            let mut extra = items(list).to_vec();
            for q in &mut extra {
                let id = text(q, "chute_id chuteId id");
                if !id.is_empty()
                    && let Ok(usage) = get(&format!(
                        "https://api.chutes.ai/users/me/quota_usage/{}",
                        url::form_urlencoded::byte_serialize(id.as_bytes()).collect::<String>()
                    ))
                    && let (Some(dst), Some(src)) = (
                        q.as_object_mut(),
                        either(either(&usage, "data"), "result").as_object(),
                    )
                {
                    dst.extend(src.clone())
                }
            }
            aux = Value::Array(extra)
        }
        root
    };
    parse(d, &document, &aux).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value, aux: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    chutes(&mut c, v, "");
    chutes(&mut c, aux, "");
    c.metrics.sort_by_key(|m| match m.label.as_str() {
        "4h Rolling" => 0,
        "Monthly" => 1,
        _ => 2,
    });
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
fn chutes(c: &mut Card, v: &Value, hint: &str) {
    if c.plan.is_empty() {
        c.plan=text(v,"plan_name planName plan tier subscription_plan subscriptionPlan subscription_tier subscriptionTier").into()
    }
    let limit = number(
        v,
        "limit cap max maximum quota quota_limit quotaLimit monthly_cap monthlyCap monthly_limit monthlyLimit request_limit requestLimit token_limit tokenLimit hard_limit hardLimit total",
    );
    let used = number(
        v,
        "used usage used_amount usedAmount consumed consumed_amount consumedAmount current current_usage currentUsage requests request_count requestCount tokens token_usage tokenUsage monthly_usage monthlyUsage",
    );
    let left = number(
        v,
        "remaining available balance left remaining_amount remainingAmount available_amount availableAmount",
    );
    let utilization = number(
        v,
        concat!(
            "percent_used percentUsed usage_percent usagePercent used_percent usedPercent ",
            "utilization utilization_percent utilizationPercent"
        ),
    );
    let remaining = number(
        v,
        "percent_remaining percentRemaining remaining_percent remainingPercent",
    );
    let p = utilization
        .map(percent)
        .or_else(|| remaining.map(|n| 100. - percent(n)))
        .or_else(|| {
            let max = limit.or_else(|| Some(used? + left?))?;
            ratio(used.or_else(|| Some(max - left?))?, max)
        });
    if let Some(n) = p {
        let label = text(
            v,
            "label name title type quota_type quotaType period window window_name windowName chute_id chuteId",
        );
        let label = if !label.is_empty() {
            label
        } else if !hint.is_empty() {
            hint
        } else {
            "Quota"
        };
        let reset="reset_at resetAt resets_at resetsAt reset_time resetTime next_reset_at nextResetAt renews_at renewsAt renewal_at renewalAt period_end periodEnd current_period_end currentPeriodEnd expires_at expiresAt window_end windowEnd end_time endTime".split_whitespace().find_map(|k|date(&v[k]));
        if !c.metrics.iter().any(|m| m.label == label) {
            c.add(label, n, reset)
        }
    }
    for entry in items(v) {
        chutes(c, entry, hint)
    }
    if let Some(obj) = v.as_object() {
        for (k, q) in obj {
            if q.is_array() || q.is_object() {
                let name = match k.to_lowercase().replace('_', "").as_str() {
                    "rolling" | "rollingwindow" | "rolling4h" | "fourhour" | "fourhourusage"
                    | "window4h" => "4h Rolling",
                    "monthly" | "monthlyusage" | "subscription" | "subscriptionusage"
                    | "billingperiod" => "Monthly",
                    _ => hint,
                };
                chutes(c, q, name)
            }
        }
    }
}
