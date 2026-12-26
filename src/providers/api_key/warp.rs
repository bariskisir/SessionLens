use super::*;
pub(super) fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    let body = json!({
        "operationName":"GetRequestLimitInfo",
        "variables":{"requestContext":{
            "clientContext":{},
            "osContext":{"category":"macOS","name":"macOS","version":"15.0"}
        }},
        "query":include_str!("warp.graphql")
    });
    let request = Request::get("https://app.warp.dev/graphql/v2?op=GetRequestLimitInfo")
        .bearer(key)
        .header("x-warp-client-id", "warp-app")
        .header("x-warp-os-category", "macOS")
        .header("x-warp-os-name", "macOS")
        .json(body);
    let document = client.send(request)?;
    parse(d, &document).context("Unrecognized usage response")
}
fn parse(d: &Descriptor, v: &Value) -> Option<Card> {
    let mut c = Card::new(d);
    if !items(&v["errors"]).is_empty() {
        return None;
    }
    let user = &v["data"]["user"]["user"];
    let info = either(user, "requestLimitInfo");
    let grants = items(&user["bonusGrants"]).iter().chain(
        items(&user["workspaces"])
            .iter()
            .flat_map(|w| items(&w["bonusGrantsInfo"]["grants"])),
    );
    let (mut granted, mut remaining) = (0., 0.);
    for grant in grants {
        granted += num(&grant["requestCreditsGranted"]).unwrap_or(0.);
        remaining += num(&grant["requestCreditsRemaining"]).unwrap_or(0.)
    }
    if granted > 0. {
        c.plan = format!("+{remaining:.0}/{granted:.0} bonus")
    }
    if info["isUnlimited"] == true || matches!(text(info, "isUnlimited"), "1" | "true") {
        if c.plan.is_empty() {
            c.plan = "Unlimited".into()
        }
        c.add("Requests", 0., None)
    } else {
        c.add(
            "Requests",
            ratio(
                num(&info["requestsUsedSinceLastRefresh"])?,
                num(&info["requestLimit"])?,
            )?,
            date(&info["nextRefreshTime"]),
        )
    }
    if c.metrics.is_empty() && c.balance.is_empty() {
        return None;
    }
    Some(c)
}
