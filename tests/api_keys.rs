use super::*;
use crate::providers::api_key::query;
macro_rules! fixture {
    ($id:ident,$data:tt,$want:expr) => {
        #[test]
        fn $id() {
            let d = descriptor(stringify!($id));
            let client = Mock::new(json!($data));
            let c = query(&client, d, "example").unwrap();
            assert_eq!(c.id, d.id);
            assert_eq!(
                if c.balance.is_empty() {
                    format!("{:.1}", c.metrics[0].used)
                } else {
                    c.balance
                },
                $want
            );
            for r in client.requests.lock().unwrap().iter() {
                assert!(r.url.starts_with("https://") && !r.url.contains("example"));
                assert!(r.headers.iter().any(|(_, v)| v.contains("example")));
                assert!(
                    !r.headers
                        .iter()
                        .any(|(k, _)| k.eq_ignore_ascii_case("user-agent"))
                );
            }
            for bad in [json!({}), json!(null), json!("invalid")] {
                assert!(query(&Mock::new(bad), d, "example").is_err())
            }
            for error in [401, 403, 429, 500, 0] {
                assert!(
                    query(
                        &Mock {
                            fail: Some(error),
                            ..Mock::new(Value::Null)
                        },
                        d,
                        "example"
                    )
                    .is_err()
                )
            }
        }
    };
}
fixture!(deepseek,{"balance_infos":[{"currency":"CNY","total_balance":3},{"currency":"USD","total_balance":"4.35"}]},"$4.35 / ¥3.00");
fixture!(openrouter,{"data":{"total_credits":100,"total_usage":35.5}},"$64.50");
fixture!(moonshot,{"data":{"available_balance":"1.2"}},"$1.20");
fixture!(poe,{"current_point_balance":12},"12.00 pts");
fixture!(openai,{"total_available":3},"$3.00");
fixture!(refuseless,{"unit":"EUR","balance":"12.5"},"€12.50");
fixture!(deepgram,{"projects":[{"project_id":"x"}],"balances":[{"amount":2},{"balance":3},{"amount":9,"currency":"EUR"}]},"$5.00");
fixture!(venice,{"canConsume":true,"balances":{"diem":5},"diemEpochAllocation":10},"DIEM 5.00 / 10.00 (50.0%)");
fixture!(copilot,{"quota_snapshots":{"premium_interactions":{"percent_remaining":64}}},"36.0");
fixture!(warp,{"data":{"user":{"user":{"requestLimitInfo":{"requestLimit":12,"requestsUsedSinceLastRefresh":3}}}}},"25.0");
fixture!(commandcode,{"windowLimits":{"fiveHour":{"cap":200,"used":50}}},"25.0");
fixture!(elevenlabs,{"character_count":40,"character_limit":100,"next_character_count_reset_unix":1893456000},"40.0");
fixture!(codebuff,{"usage":20,"quota":40},"50.0");
fixture!(synthetic,{"q":{"usedPercent":67,"windowMinutes":300}},"67.0");
fixture!(alibaba,{"codingPlanQuotaWindows":[{"usedAmount":45}]},"45.0");
fixture!(kilo,[{"result":{"data":{"json":{"creditBlocks":[{"balance_mUsd":2500000}]}}}}],"$2.50");
fixture!(minimax,{"data":{"model_remains":[{"current_interval_remaining_percent":32}]}},"68.0");
fixture!(zenmux,{"data":{"quota_5_hour":{"usage_percentage":0.62}}},"62.0");
fixture!(zai,{"data":{"limits":[{"type":"TOKENS_LIMIT","usage":100,"remaining":9}]}},"91.0");
fixture!(chutes,{"rolling_window":{"used":25,"limit":50},"monthly":{"percent_used":0.2}},"50.0");
fixture!(crof,{"credits":10,"requestsPlan":50,"usableRequests":15},"70.0");
#[test]
fn warp_bonus_grants() {
    let mock = Mock::new(
        json!({"data":{"user":{"user":{"isUnlimited":true,"bonusGrants":[{"requestCreditsGranted":6,"requestCreditsRemaining":2}],"workspaces":[{"bonusGrantsInfo":{"grants":[{"requestCreditsGranted":4,"requestCreditsRemaining":3}]}}]}}}}),
    );
    let result = query(&mock, descriptor("warp"), "example").unwrap();
    assert_eq!(result.plan, "+5/10 bonus");
}
#[test]
fn copilot_unlimited() {
    let result = query(
        &Mock::new(json!({"token_based_billing":true})),
        descriptor("copilot"),
        "example",
    )
    .unwrap();
    assert!(result.metrics.is_empty())
}
#[test]
fn unsupported_currency_keeps_unit() {
    assert_eq!(
        crate::providers::core::money(42., "credits"),
        "42.00 credits"
    )
}
