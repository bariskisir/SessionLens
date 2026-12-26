use super::*;
impl Desktop {
    pub(super) fn process(&mut self, action: Action, cx: &mut App) {
        let e = &mut self.e;
        match action {
            Action::Exit => {
                e.flush();
                if !e.demo
                    && let Some((handle, _)) = &self.main
                {
                    let _ = handle.update(cx, |_, w, _| window::persist(w));
                }
                cx.quit();
                return;
            }
            Action::Close => {
                e.flush();
                self.main = None;
                if self.tray.is_none() || !e.s.minimize_to_tray_on_close || e.demo {
                    cx.quit()
                }
                return;
            }
            Action::Open => {
                self.open(cx);
                return;
            }
            Action::Toggle => {
                self.show_tip(self.tip.is_none(), cx);
                return;
            }
            Action::Hover(on) => {
                if !e.demo {
                    self.show_tip(on, cx)
                }
                return;
            }
            Action::Refresh => {
                e.manual();
                e.tick()
            }
            Action::Measured(rev, cards) => {
                e.measured(rev, cards);
                self.icon(cx)
            }
            Action::Warmed(id, key, ok) => e.warmed(&id, &key, ok),
            Action::Save(s) => {
                if !e.demo && !e.invalid && s.start_on_startup != e.s.start_on_startup {
                    let _ = platform::startup(s.start_on_startup);
                }
                if s.always_on_top != e.s.always_on_top
                    && let Some((h, _)) = &self.main
                {
                    let _ = h.update(cx, |_, w, _| platform::configure(w, s.always_on_top, false));
                }
                let old = e.dark;
                e.change(*s);
                if old != e.dark {
                    self.sync_theme(cx)
                }
                self.icon(cx)
            }
            Action::Theme(dark) => {
                if e.dark == dark || e.s.theme != "system" {
                    return;
                }
                e.dark = dark;
                self.sync_theme(cx);
                self.icon(cx)
            }
            Action::Test => {
                if !e.demo {
                    notifications::dispatch(
                        e.s.notification.clone(),
                        notifications::TEST_MESSAGE.into(),
                    )
                }
            }
            Action::Check => {
                if e.demo || matches!(e.update, Update::Checking | Update::Downloading(_)) {
                    return;
                }
                e.update = Update::Checking;
                let tx = e.tx.clone();
                thread::spawn(move || {
                    let res = updates::check(|u| {
                        let _ = tx.send(Action::Update(u));
                    });
                    let _ = tx.send(Action::Update(res.unwrap_or(Update::Failed)));
                });
            }
            Action::Update(u) => {
                if matches!(u, Update::Ready(..)) && e.s.auto_update && e.s.unattended_updates {
                    let _ = e.tx.send(Action::Install);
                }
                e.update = u
            }
            Action::Install => match &e.update {
                Update::Ready(_, path) => {
                    if updates::install(path).is_ok() {
                        let _ = e.tx.send(Action::Exit);
                    } else {
                        e.update = Update::Failed
                    }
                }
                Update::Available(_) => {
                    let _ = open::that_detached(format!("{}/releases/latest", foundation::REPO));
                }
                _ => {}
            },
            Action::Error => e.invalid = true,
        }
        if let Some((_, panel)) = &self.main {
            panel.update(cx, |p, cx| {
                p.cards = self.e.cards.clone();
                p.update = self.e.update.clone();
                p.dark = self.e.dark;
                p.error = self.e.invalid;
                p.busy = self.e.busy;
                cx.notify()
            })
        }
    }
}
