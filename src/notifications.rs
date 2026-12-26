use crate::{
    foundation::{NAME, Notification},
    net::{Http, Request},
    providers::Card,
};
use serde_json::json;
use std::collections::{BTreeMap, HashMap};

#[derive(Default, Clone)]
pub struct Tracker {
    rows: HashMap<String, Level>,
    pub twelve_hour: bool,
}
#[derive(Clone)]
struct Level {
    used: f64,
    level: u8,
    full: bool,
    armed: bool,
}
impl Tracker {
    pub fn evaluate(
        &mut self,
        cards: &[Card],
        n: &Notification,
        confirmed: bool,
    ) -> (bool, Vec<String>) {
        let mut next = HashMap::new();
        let mut messages: BTreeMap<u8, Vec<String>> = BTreeMap::new();
        let high = n.high as f64;
        let critical = n.critical as f64;
        let margin = ((critical - high) / 2.).clamp(0.5, 5.);
        let mut windows = indexmap::IndexMap::new();
        for card in cards {
            for m in &card.metrics {
                let key = format!("{}:{}", card.id, m.bucket);
                let best = windows.entry(key).or_insert((card, m));
                let best = &mut best.1;
                if m.used > best.used || m.used == best.used && m.reset > best.reset {
                    *best = m
                }
            }
        }
        for (key, (card, m)) in windows {
            let p = m.used;
            let level = if p >= critical {
                2
            } else if p >= high {
                1
            } else {
                0
            };
            let mut state = Level {
                used: p,
                level,
                full: p >= 100.,
                armed: true,
            };
            if let Some(old) = self.rows.get(&key) {
                let name = if m.sub.is_empty() {
                    format!("{} {}", card.name, m.label)
                } else {
                    format!("{} {} ({})", card.name, m.label, m.sub)
                };
                let mut send = |group, msg| messages.entry(group).or_default().push(msg);
                state.armed = old.armed || p >= 10.;
                if old.armed && old.used - p >= 10. && p <= 10. {
                    state.armed = p >= 10.;
                    send(2, format!("{name} reset to {p:.0}%"));
                } else {
                    state.full = old.full;
                    if p >= 100. && !old.full {
                        let time = m
                            .reset
                            .and_then(|s| chrono::DateTime::from_timestamp(s, 0))
                            .map(|dt| {
                                format!(
                                    " Resets at {}",
                                    dt.with_timezone(&chrono::Local)
                                        .format(if self.twelve_hour {
                                            "%d.%m.%Y %I:%M %p"
                                        } else {
                                            "%d.%m.%Y %H:%M"
                                        })
                                )
                            })
                            .unwrap_or_default();
                        send(0, format!("{name} at 100% — limit reached!{time}"));
                        state.full = true
                    } else if level == 2 && old.level != 2 {
                        send(0, format!("{name} at {p:.0}% — critically high!"))
                    } else if level == 1 && old.level == 0 {
                        send(1, format!("{name} at {p:.0}% — approaching limit"))
                    }
                    if old.level == 2 && p >= critical - margin {
                        state.level = 2
                    } else if old.level > 0 && p >= high - margin {
                        state.level = level.max(1)
                    }
                    if state.level < 2 {
                        state.full = false
                    }
                }
            }
            next.insert(key, state);
        }
        if n.enabled && !confirmed && !messages.is_empty() {
            return (true, vec![]);
        }
        self.rows = next;
        if !n.enabled {
            return (false, vec![]);
        }
        (
            false,
            messages
                .into_iter()
                .map(|(level, lines)| {
                    format!(
                        "{} {}",
                        ["⚠️", "⚡", "✅"][level as usize],
                        lines.join("\n")
                    )
                })
                .collect(),
        )
    }
}
pub fn remote(http: &dyn Http, n: &Notification, message: &str) -> usize {
    let mut ok = 0;
    let t = &n.telegram;
    let d = &n.discord;
    if t.enabled
        && !t.chat_id.is_empty()
        && let Some(token) = t.token.as_deref().filter(|x| !x.is_empty())
    {
        let r = Request::get(&format!("https://api.telegram.org/bot{token}/sendMessage"))
            .json(json!({"text":message,"chat_id":t.chat_id}));
        ok += usize::from(http.send(r).is_ok());
    }
    if d.enabled
        && let Some(url) = &d.webhook_url
    {
        let r=Request::get(url).json(json!({
            "content": message,
            "username": d.username,
            "avatar_url": "https://raw.githubusercontent.com/bariskisir/SessionLens/master/assets/icon.png"
        }));
        ok += usize::from(http.send(r).is_ok());
    }
    ok
}
pub const TEST_MESSAGE: &str = "⚠️ Test: Limit reached 100%";
pub fn deliver(http: &dyn Http, n: &Notification, message: &str, native: impl FnOnce(&str, &str)) {
    native(NAME, message);
    remote(http, n, message);
}
pub fn dispatch(n: Notification, message: String) {
    std::thread::spawn(move || {
        deliver(&crate::net::Network, &n, &message, |title, text| {
            let mut toast = notify_rust::Notification::new();
            toast.summary(title).body(text).appname(NAME);
            #[cfg(windows)]
            toast.app_id("com.bariskisir.sessionlens");
            let _ = toast.show();
        })
    });
}
