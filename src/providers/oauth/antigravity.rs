use super::*;
pub(super) fn is_discovery(request: &Request) -> bool {
    request.url.ends_with(":loadCodeAssist") || request.url.ends_with(":fetchAvailableModels")
}
pub(super) fn refresh(token: &str) -> Request {
    let secret = include_str!(concat!(env!("OUT_DIR"), "/antigravity-client"));
    Request::get("https://oauth2.googleapis.com/token").form(&[
        ("grant_type", "refresh_token"),
        (
            "client_id",
            "1071006060591-tmhssin2h21lcre235vtolojh4g403ep.apps.googleusercontent.com",
        ),
        ("client_secret", secret),
        ("refresh_token", token),
    ])
}
pub(crate) fn run(
    http: &dyn Http,
    d: &Descriptor,
    token: &str,
    warm: Option<&Metric>,
) -> Result<Card> {
    let call = |method: &str, data: Value| {
        http.send(
            Request::get(&format!(
                "https://daily-cloudcode-pa.googleapis.com/v1internal:{method}"
            ))
            .bearer(token)
            .json(data),
        )
    };
    let init = call(
        "loadCodeAssist",
        json!({"metadata":{"ideType":"ANTIGRAVITY"}}),
    )?;
    let project = init["cloudaicompanionProject"]
        .as_str()
        .context("Missing project")?;
    if let Some(target) = warm {
        let response = call("fetchAvailableModels", json!({"project":project}))?;
        for id in rank(&response, target) {
            let request = format!("sessionlens-{}", uuid::Uuid::new_v4().simple());
            let mut thinking = response["models"][&id]["supportsThinking"] == true;
            loop {
                let config = if thinking {
                    json!({"thinkingConfig":{"includeThoughts":false,"thinkingBudget":0}})
                } else {
                    json!({})
                };
                match call(
                    "streamGenerateContent?alt=sse",
                    json!({
                        "project": project,
                        "requestId": request,
                        "model": id,
                        "userAgent": "antigravity",
                        "requestType": "checkpoint",
                        "request": {
                            "contents": [{"role":"user","parts":[{"text":"2+2"}]}],
                            "sessionId": format!("-{}", chrono::Utc::now().timestamp_millis()),
                            "generationConfig": config
                        }
                    }),
                ) {
                    Ok(_) => return Ok(Card::new(d)),
                    Err(e) => match e.downcast_ref::<ureq::Error>() {
                        Some(ureq::Error::StatusCode(400)) if thinking => thinking = false,
                        Some(ureq::Error::StatusCode(400 | 404)) => break,
                        _ => return Err(e),
                    },
                }
            }
        }
        anyhow::bail!("No matching model")
    }
    let v = call("retrieveUserQuotaSummary", json!({"project":project}))?;
    parse(d, &v, &init)
}
fn model_ids(v: &Value) -> Vec<String> {
    ["models", "modelIds", "model_ids"]
        .iter()
        .flat_map(|k| items(&v[*k]))
        .map(|x| {
            x.as_str()
                .unwrap_or_else(|| text(x, "modelId model_id id name"))
        })
        .filter(|id| !id.is_empty())
        .map(str::to_owned)
        .collect()
}
pub(crate) fn parse(d: &Descriptor, v: &Value, init: &Value) -> Result<Card> {
    let mut c = Card::new(d);
    let plan = if init["paidTier"].is_object() {
        &init["paidTier"]
    } else {
        &init["currentTier"]
    };
    c.plan = tier(
        text(plan, "id name"),
        &[
            "ultra",
            "pro",
            "advanced",
            "team",
            "business",
            "enterprise",
            "developer",
            "standard",
            "free",
        ],
    );
    for g in items(&v["groups"]) {
        let group = text(g, "displayName")
            .replace("Models", "")
            .replace("models", "")
            .trim()
            .to_string();
        let mut metrics = vec![];
        for b in items(&g["buckets"]) {
            let Some(left) = num(&b["remainingFraction"]) else {
                continue;
            };
            let label = match text(b, "window") {
                "5h" => "Session".into(),
                "" => group.clone(),
                s => title(s),
            };
            let mut m = Metric::new(&label, (1. - left) * 100., date(&b["resetTime"]));
            if label != group {
                m.sub = group.clone()
            }
            let id = text(b, "bucketId id");
            if !id.is_empty() {
                m.bucket = id.into()
            } else {
                m.bucket = format!("{group}:{label}")
            }
            let key = id.to_lowercase();
            let pool = key
                .rsplit_once(['-', '_', ' '])
                .filter(|(_, unit)| {
                    matches!(
                        *unit,
                        "5h" | "1h"
                            | "24h"
                            | "7d"
                            | "30d"
                            | "session"
                            | "hourly"
                            | "daily"
                            | "weekly"
                            | "monthly"
                    )
                })
                .map_or(key.as_str(), |(n, _)| n);
            m.target = format!("{}::{pool}", group.to_lowercase());
            m.models = model_ids(b);
            m.models.extend(model_ids(g));
            metrics.push(m)
        }
        metrics.sort_by_key(|m| {
            ["Session", "Daily", "Weekly", "Monthly"]
                .iter()
                .position(|l| *l == m.label)
                .unwrap_or(4)
        });
        c.metrics.extend(metrics)
    }
    ensure!(!c.metrics.is_empty(), "Missing quota buckets");
    Ok(c)
}
fn words(value: &str) -> std::collections::BTreeSet<String> {
    let skip = "and or the for with model models quota limit remaining window session five hour hours daily weekly monthly 5h 1h 24h 7d 30d high low medium fast preview experimental placeholder";
    value
        .split(|ch: char| !ch.is_ascii_alphanumeric())
        .filter(|s| {
            s.len() > 1
                && !s.chars().all(|c| c.is_ascii_digit())
                && !skip.split_whitespace().any(|x| x == *s)
        })
        .map(str::to_owned)
        .collect()
}
pub(crate) fn rank(v: &Value, target: &Metric) -> Vec<String> {
    let mut ranked = vec![];
    let tokens = words(&target.target);
    let Some(models) = v["models"].as_object() else {
        return vec![];
    };
    for (id, m) in models {
        if id.trim().is_empty() || m["isInternal"] == true {
            continue;
        }
        let names =
            words(&format!("{} {}", id, text(m, "displayName display_name")).to_lowercase());
        let mut score = if target.models.iter().any(|x| x.eq_ignore_ascii_case(id)) {
            1000
        } else {
            0
        };
        for token in &tokens {
            if token == "3p" {
                if names.iter().any(|n| {
                    matches!(
                        n.as_str(),
                        "claude" | "gpt" | "openai" | "anthropic" | "oss" | "llama"
                    )
                }) {
                    score += 120
                }
            } else if names.contains(token) {
                score += 200
            } else if names
                .iter()
                .any(|n| n.starts_with(token) || token.starts_with(n))
            {
                score += 80
            }
        }
        let quota = m.get("quotaInfo").unwrap_or(&m["quota_info"]);
        let reset = date(&quota["resetTime"]).or_else(|| date(&quota["reset_time"]));
        let same = reset
            .zip(target.reset)
            .is_some_and(|(a, b)| a.abs_diff(b) <= 60);
        if same {
            score += 150
        }
        if score == 0 && (!tokens.is_empty() || !target.models.is_empty() || target.reset.is_some())
        {
            continue;
        }
        if number(quota, "remainingFraction remaining_fraction")
            .is_some_and(|n| (n - 1. + target.used / 100.).abs() <= 0.02)
        {
            score += if same || score >= 200 { 100 } else { 25 }
        }
        if m["recommended"] == true {
            score += 20
        }
        ranked.push((-score, id.clone()))
    }
    ranked.sort_by_key(|x| x.0);
    ranked.into_iter().map(|(_, id)| id).collect()
}
