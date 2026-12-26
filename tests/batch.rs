use super::*;
use crate::providers::oauth::{WarmupBatch, antigravity};
use std::sync::atomic::{AtomicUsize, Ordering};

struct QuotaService {
    counts: [AtomicUsize; 3],
}
impl Http for QuotaService {
    fn send(&self, r: Request) -> anyhow::Result<Value> {
        let method = r.url.split(':').next_back().unwrap();
        match method {
            "loadCodeAssist" => {
                self.counts[0].fetch_add(1, Ordering::Relaxed);
                Ok(json!({"cloudaicompanionProject":"test"}))
            }
            "fetchAvailableModels" => {
                self.counts[1].fetch_add(1, Ordering::Relaxed);
                Ok(
                    json!({"models":{"gemini-pro":{"supportsThinking":true},"gemini-flash":{},"claude":{}}}),
                )
            }
            "streamGenerateContent?alt=sse" => {
                let i = self.counts[2].fetch_add(1, Ordering::Relaxed);
                let expected = ["gemini-pro", "gemini-pro", "gemini-flash", "claude"][i];
                let body: Value = serde_json::from_str(&r.body.unwrap())?;
                assert_eq!(body["model"], expected);
                if i == 0 {
                    return Err(ureq::Error::StatusCode(400).into());
                }
                Ok(Value::Null)
            }
            _ => panic!("Unexpected request"),
        }
    }
}
#[test]
fn antigravity_discovers_once_and_retries_without_thinking() {
    let service = QuotaService {
        counts: Default::default(),
    };
    let batch = WarmupBatch::new(&service);
    for target in ["gemini pro", "gemini flash", "claude gpt 3p"] {
        let m = Metric {
            target: target.into(),
            ..Default::default()
        };
        antigravity::run(&batch, descriptor("antigravity"), "test", Some(&m)).unwrap();
    }
    assert_eq!(service.counts.map(AtomicUsize::into_inner), [1, 1, 4])
}
#[test]
fn cancelled_cycle_stops_queued_requests() {
    let cycle = crate::net::Cycle::default();
    let worker = cycle.clone();
    cycle.cancel();
    assert!(worker.cancelled());
    assert_eq!(
        worker
            .send(Request::get("invalid"))
            .unwrap_err()
            .to_string(),
        "Cancelled cycle"
    );
}
