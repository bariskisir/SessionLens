use crate::{
    foundation::{Settings, data, save},
    logging,
    net::Cycle,
    notifications::{self, Tracker},
    providers::{Card, oauth},
    updates::Update,
    usage,
    warmup::Warmup,
};
use std::{
    sync::mpsc::Sender,
    thread,
    time::{Duration, Instant},
};
pub enum Action {
    Open,
    Close,
    Exit,
    Hover(bool),
    Toggle,
    Refresh,
    Save(Box<Settings>),
    Test,
    Check,
    Install,
    Update(Update),
    Measured(u64, Vec<Card>),
    Warmed(String, String, bool),
    Error,
    Theme(bool),
}
pub struct Engine {
    pub tx: Sender<Action>,
    pub s: Settings,
    pub cards: Vec<Card>,
    pub update: Update,
    pub dark: bool,
    pub demo: bool,
    pub busy: bool,
    pub invalid: bool,
    revision: u64,
    cycle: Cycle,
    pub(crate) next: Instant,
    pub(crate) confirm: bool,
    tracker: Tracker,
    warm: Warmup,
    active: std::collections::HashSet<(String, String)>,
    queued: bool,
    pub dirty: Option<Instant>,
}
impl Engine {
    pub fn new(tx: Sender<Action>, s: Settings, demo: bool, invalid: bool) -> Self {
        let dark = crate::foundation::dark(&s.theme);
        Self {
            tx,
            s,
            cards: vec![],
            update: Update::Idle,
            dark,
            demo,
            busy: false,
            invalid,
            revision: 0,
            cycle: Cycle::default(),
            next: Instant::now(),
            confirm: false,
            tracker: Tracker::default(),
            warm: Warmup::default(),
            active: Default::default(),
            queued: false,
            dirty: None,
        }
    }
    pub fn change(&mut self, s: Settings) {
        if s.providers != self.s.providers {
            self.cycle.cancel();
            self.cycle = Cycle::default();
            self.revision += 1;
            self.next = Instant::now() + Duration::from_millis(600);
            self.confirm = false;
            self.cards.retain(|c| {
                s.providers
                    .iter()
                    .any(|a| a.enabled && a.id.as_ref() == Some(&c.id))
            });
        } else if s.refresh.minute != self.s.refresh.minute && !self.confirm {
            self.next = Instant::now() + Duration::from_secs(s.refresh.minute as u64 * 60)
        }
        if s.theme != self.s.theme {
            self.dark = crate::foundation::dark(&s.theme)
        }
        logging::configure(&s.log_level);
        self.s = s;
        self.dirty = Some(Instant::now() + Duration::from_millis(350));
    }
    pub fn flush(&mut self) {
        if self.dirty.take().is_none() || self.demo || self.invalid {
            return;
        }
        if save(&data("settings.json"), &self.s).is_err() {
            let _ = self.tx.send(Action::Error);
        }
    }
    pub fn tick(&mut self) {
        if self.dirty.is_some_and(|t| t <= Instant::now()) {
            self.flush()
        }
        if !self.demo && !self.invalid && !self.busy && Instant::now() >= self.next {
            self.busy = true;
            let (s, tx, revision) = (self.s.clone(), self.tx.clone(), self.revision);
            let cycle = self.cycle.clone();
            thread::spawn(move || {
                logging::write(3, "Starting usage refresh");
                let _ = tx.send(Action::Measured(revision, usage::collect(&s, cycle)));
            });
        }
    }
    pub fn manual(&mut self) {
        if self.busy || self.confirm {
            self.queued = true
        } else {
            self.next = Instant::now()
        }
    }
    pub fn measured(&mut self, revision: u64, cards: Vec<Card>) {
        self.busy = false;
        if revision != self.revision {
            return;
        }
        self.cards = cards;
        self.tracker.twelve_hour = self.s.time_format == "12-hour";
        let (alerts, messages) =
            self.tracker
                .evaluate(&self.cards, &self.s.notification, self.confirm);
        let (warm, actions) = self.warm.observe(&self.s, &self.cards);
        self.confirm = !self.confirm && (alerts || warm);
        let delay = if self.confirm {
            10
        } else if std::mem::take(&mut self.queued) {
            0
        } else {
            self.s.refresh.minute as u64 * 60
        };
        self.next = Instant::now() + Duration::from_secs(delay);
        if self.demo {
            return;
        }
        for msg in messages {
            notifications::dispatch(self.s.notification.clone(), msg)
        }
        let mut batches = std::collections::BTreeMap::<String, Vec<_>>::new();
        for (id, m) in actions {
            if !self.active.insert((id.clone(), m.target.clone())) {
                continue;
            }
            batches.entry(id).or_default().push(m);
        }
        for (id, targets) in batches {
            if let Some(a) = self
                .s
                .providers
                .iter()
                .find(|a| a.id.as_ref() == Some(&id))
                .cloned()
            {
                let tx = self.tx.clone();
                let cycle = self.cycle.clone();
                thread::spawn(move || {
                    let client = oauth::WarmupBatch::new(&cycle);
                    for m in targets {
                        let ok = !cycle.cancelled() && oauth::run(&client, &a, Some(&m)).is_ok();
                        let _ = tx.send(Action::Warmed(id.clone(), m.target, ok));
                    }
                });
            }
        }
    }
    pub fn warmed(&mut self, id: &str, target: &str, ok: bool) {
        self.active.remove(&(id.into(), target.into()));
        if ok {
            self.warm
                .complete(id, target, chrono::Utc::now().timestamp())
        } else {
            logging::write(1, "Window start failed, will retry")
        }
    }
}
