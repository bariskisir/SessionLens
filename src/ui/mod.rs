mod controls;
mod layout;
mod number;
pub(crate) mod providers;
mod sections;
use crate::{
    foundation::{LOCALES, NAME, REPO, Settings, VERSION, root},
    providers::{Card, catalog},
    state::{Action, Engine},
    updates::Update,
};
use gpui_kit::{
    component::input::{Input, InputEvent, InputState},
    prelude::*,
    *,
};
use std::{collections::HashMap, sync::mpsc::Sender};

fn logo(side: Pixels) -> Div {
    // Draw the four original SVG bars without allocating a color image atlas.
    let unit = side / 512.;
    div()
        .relative()
        .size(side)
        .flex_none()
        .rounded(unit * 110.)
        .bg(rgb(0x4f46e5))
        .children(
            [269., 38., 173., 326.]
                .into_iter()
                .enumerate()
                .map(|(i, width)| {
                    div()
                        .absolute()
                        .left(unit * 64.)
                        .top(unit * (92. + 98. * i as f32))
                        .w(unit * 384.)
                        .h(unit * 58.)
                        .rounded_full()
                        .bg(rgba(0xffffff3d))
                        .child(
                            div()
                                .h_full()
                                .w(unit * width)
                                .rounded_full()
                                .bg(rgb(0xffffff)),
                        )
                }),
        )
}

pub const SECTIONS: [&str; 6] = [
    "general",
    "providers",
    "tray",
    "notifications",
    "system",
    "about",
];
pub struct Panel {
    s: Settings,
    tx: Sender<Action>,
    pub section: usize,
    filter: usize,
    search: String,
    inputs: HashMap<String, Entity<InputState>>,
    numeric: Option<(String, Entity<InputState>)>,
    pub dark: bool,
    pub cards: Vec<Card>,
    pub update: Update,
    pub error: bool,
    pub status: String,
    pub busy: bool,
}
#[derive(Clone, Copy)]
struct Colors {
    bg: u32,
    side: u32,
    card: u32,
    line: u32,
    fg: u32,
    muted: u32,
    accent: u32,
    tint: u32,
}
impl Panel {
    pub fn new(engine: &Engine, section: usize, cx: &mut Context<Self>) -> Self {
        cx.observe_keystrokes(|this, event, _, cx| {
            let key = &event.keystroke;
            if key.key == "f5" {
                this.send(Action::Refresh);
                return;
            }
            if !key.modifiers.control && !key.modifiers.platform {
                return;
            }
            match key.key.as_str() {
                "1" | "2" | "3" | "4" | "5" | "6" => {
                    this.section = (key.key.as_bytes()[0] - b'1') as usize;
                    this.status.clear();
                    cx.notify()
                }
                "=" | "+" | "-" | "0" => {
                    this.s.page_zoom = match key.key.as_str() {
                        "0" => 1.0,
                        "-" => this.s.page_zoom - 0.1,
                        _ => this.s.page_zoom + 0.1,
                    };
                    this.commit(cx)
                }
                _ => {}
            }
        })
        .detach();
        Self {
            s: engine.s.clone(),
            tx: engine.tx.clone(),
            section,
            filter: 0,
            search: String::new(),
            inputs: HashMap::new(),
            numeric: None,
            dark: engine.dark,
            cards: engine.cards.clone(),
            update: engine.update.clone(),
            error: engine.invalid,
            status: String::new(),
            busy: engine.busy,
        }
    }
    fn palette(&self) -> Colors {
        if self.dark {
            Colors {
                bg: 0x15161a,
                side: 0x1b1c21,
                card: 0x202127,
                line: 0x303139,
                fg: 0xf2f2f5,
                muted: 0xa4a7b4,
                accent: 0x9cacf9,
                tint: 0x2c334b,
            }
        } else {
            Colors {
                bg: 0xf8f9fb,
                side: 0xf1f3f7,
                card: 0xffffff,
                line: 0xe1e4eb,
                fg: 0x1c2230,
                muted: 0x636c7f,
                accent: 0x4057bf,
                tint: 0xe3e9ff,
            }
        }
    }
    fn t(&self, k: &str) -> String {
        self.s.t(k)
    }
    fn u(&self, n: f32) -> Pixels {
        px(n * self.s.page_zoom)
    }
    fn commit(&mut self, cx: &mut Context<Self>) {
        if self.s.normalize().is_ok() {
            let _ = self.tx.send(Action::Save(Box::new(self.s.clone())));
        }
        cx.notify()
    }
    fn send(&self, a: Action) {
        let _ = self.tx.send(a);
    }
    fn body(&mut self, w: &mut Window, cx: &mut Context<Self>) -> Div {
        let p = self.palette();
        let key = SECTIONS[self.section];
        let mut view = div()
            .flex()
            .flex_col()
            .gap(self.u(10.))
            .min_w(self.u(440.))
            .w_full()
            .p(self.u(28.))
            .child(
                div()
                    .text_size(self.u(24.))
                    .font_weight(FontWeight::SEMIBOLD)
                    .child(self.t(&format!("settings.{key}"))),
            )
            .child(
                div()
                    .text_color(rgb(p.muted))
                    .mb(self.u(10.))
                    .child(self.t(&format!("settings.{key}Description"))),
            );
        if self.error {
            view = view.child(
                div()
                    .text_color(rgb(0xe16e52))
                    .child(self.t("errors.settings")),
            )
        }
        if !self.status.is_empty() {
            view = view.child(div().text_color(rgb(p.accent)).child(self.status.clone()))
        }
        match self.section {
            0 => self.general(view, cx),
            1 => self.providers(view, w, cx),
            2 => self.layout(view, cx),
            3 => self.alerts(view, w, cx),
            4 => self.system(view, cx),
            _ => self.about(view, cx),
        }
    }
}
impl Render for Panel {
    fn render(&mut self, w: &mut Window, cx: &mut Context<Self>) -> impl IntoElement {
        let p = self.palette();
        let mut side = div()
            .flex()
            .flex_col()
            .flex_none()
            .id("sidebar")
            .overflow_y_scroll()
            .w(self.u(206.).min(w.viewport_size().width * 0.4))
            .h_full()
            .p(self.u(14.))
            .gap(self.u(4.))
            .bg(rgb(p.side))
            .border_r_1()
            .border_color(rgb(p.line))
            .child(
                div()
                    .flex()
                    .items_center()
                    .gap(self.u(10.))
                    .px(self.u(8.))
                    .py(self.u(14.))
                    .mb(self.u(14.))
                    .child(logo(self.u(32.)))
                    .child(
                        div()
                            .flex()
                            .flex_col()
                            .child(
                                div()
                                    .font_weight(FontWeight::SEMIBOLD)
                                    .text_size(self.u(16.))
                                    .child(NAME),
                            )
                            .child(
                                div()
                                    .text_size(self.u(11.))
                                    .text_color(rgb(p.muted))
                                    .child(self.t("app.tagline")),
                            ),
                    ),
            );
        for (i, key) in SECTIONS.iter().enumerate() {
            let active = self.section == i;
            side = side.child(
                div()
                    .id(("nav", i))
                    .debug_selector(|| format!("nav-{key}"))
                    .px(self.u(12.))
                    .py(self.u(10.))
                    .rounded(self.u(7.))
                    .cursor_pointer()
                    .when(active, |v| {
                        v.bg(rgb(p.tint))
                            .text_color(rgb(p.accent))
                            .font_weight(FontWeight::SEMIBOLD)
                    })
                    .when(!active, |v| v.hover(|s| s.bg(rgb(p.line))))
                    .child(self.t(&format!("settings.{key}")))
                    .on_click(cx.listener(move |this, _, _, cx| {
                        this.section = i;
                        this.status.clear();
                        cx.notify()
                    })),
            );
        }
        side = side
            .child(div().flex_1())
            .child(self.button(
                "refresh",
                if self.busy {
                    self.t("common.loading")
                } else {
                    self.t("settings.refreshNow")
                },
                true,
                cx,
                |s| s.send(Action::Refresh),
            ))
            .child(
                div()
                    .text_size(self.u(11.))
                    .text_color(rgb(p.muted))
                    .mt(self.u(8.))
                    .child(format!(
                        "v{VERSION}{}",
                        if cfg!(windows) { "" } else { "  ·  Beta" }
                    )),
            );
        let body = self.body(w, cx);
        div()
            .size_full()
            .flex()
            .bg(rgb(p.bg))
            .text_color(rgb(p.fg))
            .text_size(self.u(13.))
            .line_height(self.u(19.))
            .child(side)
            .child(
                div()
                    .id(("page", self.section))
                    .flex_1()
                    .min_w_0()
                    .h_full()
                    .overflow_scroll()
                    .child(body),
            )
    }
}
