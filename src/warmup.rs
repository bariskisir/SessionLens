use crate::{
    foundation::Settings,
    providers::{Card, Metric},
};
use std::collections::{HashMap, HashSet};
#[derive(Default)]
pub struct Warmup {
    rows: HashMap<(String, String), Observation>,
}
struct Observation {
    used: f64,
    reset: Option<i64>,
    candidate: Option<bool>,
    pending: bool,
    warmed: Option<i64>,
    target: String,
}
impl Warmup {
    pub fn observe(&mut self, s: &Settings, cards: &[Card]) -> (bool, Vec<(String, Metric)>) {
        let mut seen = HashSet::new();
        let mut actions = vec![];
        let mut groups = HashSet::new();
        for card in cards {
            if !s.providers.iter().any(|a| {
                a.enabled
                    && a.id.as_ref() == Some(&card.id)
                    && a.start_window_after_reset == Some(true)
                    && a.descriptor().is_some_and(|d| d.capabilities.warm_window)
            }) {
                continue;
            }
            let mut ordered = card.metrics.iter().collect::<Vec<_>>();
            ordered.sort_by_key(|m| m.label != "Session");
            for m in ordered {
                let key = (card.id.clone(), m.bucket.clone());
                if !seen.insert(key.clone()) {
                    continue;
                }
                let Some(row) = self.rows.get_mut(&key) else {
                    self.rows.insert(
                        key,
                        Observation {
                            used: m.used,
                            reset: m.reset,
                            candidate: None,
                            pending: false,
                            warmed: None,
                            target: m.target.clone(),
                        },
                    );
                    continue;
                };
                row.observe(m);
                if row.pending && groups.insert((card.id.clone(), m.target.clone())) {
                    actions.push((card.id.clone(), m.clone()))
                }
            }
        }
        self.rows.retain(|k, _| seen.contains(k));
        (self.rows.values().any(|s| s.candidate.is_some()), actions)
    }
    pub fn complete(&mut self, id: &str, target: &str, now: i64) {
        for ((name, _), state) in &mut self.rows {
            if name == id && state.target == target && state.pending {
                state.pending = false;
                state.warmed = Some(now)
            }
        }
    }
}
impl Observation {
    fn observe(&mut self, m: &Metric) {
        let moved = m
            .reset
            .zip(self.reset)
            .is_some_and(|(a, b)| a > b.saturating_add(60));
        if m.used >= 5. {
            self.warmed = None;
            self.pending = false;
            self.candidate = None
        } else if self.candidate.take().is_some_and(|moving| !moving || moved) {
            self.pending = true
        } else if !self.pending {
            if let Some(at) = self.warmed
                && moved
                && self.reset.is_some_and(|t| t > at + 60)
            {
                self.warmed = None
            }
            if self.used - m.used >= 5. {
                self.candidate = Some(false);
                return;
            }
            if self.warmed.is_none() && moved {
                self.candidate = Some(true);
                return;
            }
            if self.warmed.is_none() && self.used < 1. && m.used < 1. {
                self.pending = true
            }
        }
        self.used = m.used;
        self.reset = m.reset
    }
}
