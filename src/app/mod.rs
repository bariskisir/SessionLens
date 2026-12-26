pub(crate) mod startup;
use startup::{hidden, instance, load};
mod actions;
mod graphics;
#[cfg(windows)]
mod memory;
mod platform;
pub(crate) mod preview;
pub mod window;
use crate::{
    assets::Assets,
    foundation::{self, Settings, data, save},
    logging,
    net::Network,
    notifications,
    providers::oauth,
    state::{Action, Engine},
    telemetry,
    tray::{self, tooltip::Tooltip},
    ui::Panel,
    updates::{self, Update},
};
use gpui_kit::{
    component::{Theme, ThemeMode},
    *,
};
use std::{
    sync::mpsc::{self, Sender},
    thread,
    time::{Duration, Instant},
};

pub fn run() -> anyhow::Result<()> {
    let demo = std::env::args()
        .any(|arg| matches!(arg.as_str(), "--demo" | "--capture" | "--measure-memory"));
    let (tx, rx) = mpsc::channel();
    if !demo && !instance(tx.clone())? {
        return Ok(());
    }
    let (s, invalid) = load(demo);
    if !demo && !invalid {
        logging::configure(&s.log_level);
        logging::write(2, "Session Lens started");
        let _ = platform::startup(s.start_on_startup);
        let initial = s.clone();
        thread::spawn(move || {
            let _ = telemetry::startup(&Network, &initial, &data("telemetry.json"));
        });
        if s.auto_update {
            let _ = tx.send(Action::Check);
        }
    }
    let mut engine = Engine::new(tx.clone(), s, demo, invalid);
    if demo {
        engine.cards = preview::cards(false);
        for account in &mut engine.s.providers {
            account.enabled = engine
                .cards
                .iter()
                .any(|c| Some(&c.id) == account.id.as_ref());
        }
        engine.s.visual.scale = 100
    }
    let application = gpui_kit::application()
        .with_assets(Assets)
        .with_quit_mode(QuitMode::Explicit);
    #[cfg(windows)]
    let application = application.with_windowing(WindowingRequest::Headless);
    let reopen = tx.clone();
    application.on_reopen(move |_| {
        let _ = reopen.send(Action::Open);
    });
    application.run(move |cx| {
        tray::listen(tx.clone());
        let mut desktop = Desktop::new(engine);
        desktop.icon(cx);
        #[cfg(windows)]
        if std::env::args().any(|arg| arg == "--measure-memory") {
            memory::measure(desktop, cx);
            return;
        }
        if demo
            || invalid
            || desktop.tray.is_none()
            || (!hidden() && !desktop.e.s.start_minimized)
            || std::env::args().any(|v| v == "--show")
        {
            desktop.open(cx)
        }
        if demo {
            desktop.show_tip(true, cx)
        }
        #[cfg(feature = "visual-tests")]
        if std::env::args().any(|arg| arg == "--capture") {
            preview::capture(desktop, cx);
            return;
        }
        cx.spawn(async move |cx| {
            let mut last = Instant::now();
            loop {
                cx.background_executor()
                    .timer(Duration::from_millis(40))
                    .await;
                cx.update(|cx| {
                    for action in rx.try_iter().take(100) {
                        desktop.process(action, cx)
                    }
                    desktop.e.tick();
                    desktop.release_if_idle(cx);
                    if last.elapsed() >= Duration::from_secs(3) {
                        last = Instant::now();
                        if desktop.tip.is_some() {
                            desktop.show_tip(true, cx)
                        }
                        if desktop.e.s.theme == "system"
                            && (desktop.main.is_some() || desktop.tip.is_some())
                        {
                            let tx = tx.clone();
                            thread::spawn(move || {
                                let _ = tx.send(Action::Theme(foundation::dark("system")));
                            });
                        }
                    }
                })
            }
        })
        .detach();
    });
    Ok(())
}
struct Desktop {
    components: bool,
    idle_since: Option<Instant>,
    e: Engine,
    tray: Option<tray_icon::TrayIcon>,
    main: Option<(AnyWindowHandle, Entity<Panel>)>,
    tip: Option<(WindowHandle<Tooltip>, Bounds<Pixels>)>,
    scale: f32,
}
impl Desktop {
    fn new(e: Engine) -> Self {
        Self {
            components: false,
            idle_since: None,
            e,
            tray: None,
            main: None,
            tip: None,
            scale: 1.,
        }
    }
    fn sync_theme(&self, cx: &mut App) {
        if !self.components {
            return;
        }
        Theme::change(
            if self.e.dark {
                ThemeMode::Dark
            } else {
                ThemeMode::Light
            },
            None,
            cx,
        )
    }
    fn open(&mut self, cx: &mut App) {
        if let Some((handle, _)) = &self.main
            && handle.update(cx, |_, w, _| w.activate_window()).is_ok()
        {
            return;
        }
        self.prepare_graphics(cx);
        self.refresh_system_theme();
        if !self.components {
            gpui_kit::init(cx);
            self.components = true;
        }
        self.sync_theme(cx);
        match window::panel(&self.e, cx) {
            Ok(pair) => {
                self.scale = pair.0.update(cx, |_, w, _| w.scale_factor()).unwrap_or(1.);
                self.main = Some(pair)
            }
            Err(e) => {
                eprintln!("Window creation failed: {e}");
                logging::write(0, "Cannot open settings");
                if self.tray.is_none() {
                    cx.quit()
                }
            }
        }
    }
    fn icon(&mut self, cx: &mut App) {
        if !self.e.s.show_tray_icon {
            self.tray = None;
            self.show_tip(false, cx);
            return;
        }
        if let Some(t) = &self.tray {
            if let Ok(icon) = tray_icon::Icon::from_rgba(
                tray::icon::pixels(&self.e.s.visual.icon_layout, &self.e.cards),
                32,
                32,
            ) {
                let _ = t.set_icon(Some(icon));
            }
        } else {
            self.tray = tray::create(&self.e.s, &self.e.cards).ok()
        }
        if self.tip.is_some() {
            self.show_tip(true, cx)
        }
    }
    fn show_tip(&mut self, show: bool, cx: &mut App) {
        let old = self.tip.take();
        let rect = self.tray.as_ref().and_then(|t| t.rect());
        let next = if show && !self.e.cards.is_empty() {
            if old.is_none() {
                if self.main.is_none() {
                    self.refresh_system_theme();
                }
                self.prepare_graphics(cx);
            }
            window::tooltip(&self.e, rect, self.scale, cx)
        } else {
            None
        };
        if let Some((handle, prev)) = old {
            if let Some((tip, b)) = &next
                && *b == prev
                && handle
                    .update(cx, |t, _, cx| {
                        *t = tip.clone();
                        cx.notify()
                    })
                    .is_ok()
            {
                self.tip = old;
                return;
            }
            let _ = handle.update(cx, |_, w, _| w.remove_window());
        }
        if let Some((tip, b)) = next {
            self.tip = window::popup(tip, b, cx).ok().map(|h| (h, b))
        }
    }
}
#[cfg(test)]
#[path = "../../tests/popup.rs"]
mod popup_tests;
