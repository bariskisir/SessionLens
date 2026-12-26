use super::icon::color;
use crate::{
    providers::{Card, Metric, catalog},
    usage,
};
use gpui_kit::{prelude::*, *};

#[derive(Clone)]
pub struct Tooltip {
    pub cards: Vec<Card>,
    pub scale: f32,
    pub dark: bool,
    pub columns: usize,
    pub now: i64,
}
pub fn columns(total: usize, height: f32) -> usize {
    total.div_ceil(((height / 70.) as usize).max(6)).max(1)
}
fn show_label(c: &Card, m: &Metric) -> bool {
    !m.label.is_empty() && c.metrics.iter().filter(|a| a.sub == m.sub).count() > 1
}
impl Tooltip {
    fn multi(&self) -> bool {
        self.columns > 1
    }
    fn unit(&self, n: f32) -> Pixels {
        px(self.scale * n)
    }
    fn value(&self, single: f32, multi: f32) -> f32 {
        if self.multi() { multi } else { single }
    }
    fn height(&self, c: &Card) -> f32 {
        if !c.balance.is_empty() {
            return self.value(23.55, 22.3);
        }
        if c.metrics.is_empty() {
            return 34.9;
        }
        let mut h = 16. + self.value(16.8, 15.) + 18. + 6.;
        for (i, m) in c.metrics.iter().enumerate() {
            if i > 0 {
                h += 10.
            }
            if show_label(c, m) || !m.sub.is_empty() {
                h += if show_label(c, m) {
                    self.value(14.95, 14.3)
                } else {
                    13.
                };
                h += self.value(6., 3.)
            }
            h += self.value(25., 18.7)
        }
        h
    }
    pub fn dimensions(&self) -> (f32, f32) {
        let mut h = 8.;
        for (index, row) in self.cards.chunks(self.columns).enumerate() {
            if index > 0 {
                h += self.value(8.5, 2.)
            }
            h += row.iter().map(|c| self.height(c)).fold(0., f32::max)
        }
        (
            ((120. + 150. * self.columns as f32).min(900.) * self.scale).ceil(),
            (h * self.scale).ceil(),
        )
    }
    fn label(&self, text: impl Into<SharedString>, size: f32, secondary: bool) -> Div {
        let fg = match (self.dark, secondary) {
            (true, false) => 0xf5f5f7,
            (true, true) => 0x8e8e93,
            (false, false) => 0x18181b,
            (false, true) => 0x636366,
        };
        div()
            .text_size(self.unit(size))
            .line_height(self.unit(size * 1.3))
            .text_color(rgb(fg))
            .truncate()
            .child(text.into())
    }
    fn row(&self, c: &Card, m: &Metric) -> Div {
        let bar = self.value(6., 4.);
        let mut row = div().flex().flex_col().gap(self.unit(self.value(6., 3.)));
        let show = show_label(c, m);
        if show || !m.sub.is_empty() {
            row = row.child(
                div()
                    .flex()
                    .items_baseline()
                    .justify_between()
                    .font_weight(FontWeight::MEDIUM)
                    .when(show, |e| {
                        e.child(self.label(m.label.clone(), self.value(11.5, 11.), false))
                    })
                    .when(!m.sub.is_empty(), |e| {
                        e.child(self.label(m.sub.clone(), 10., true))
                    }),
            )
        }
        let detail = m
            .reset
            .map(|s| usage::duration(s.saturating_sub(self.now)))
            .unwrap_or_else(|| m.detail.clone());
        let reset = match detail.as_str() {
            "" => String::new(),
            "now" => "Resets now".into(),
            _ => format!("Resets in {detail}"),
        };
        let size = self.value(10., 9.);
        row.child(
            div()
                .rounded_full()
                .bg(rgba(if self.dark { 0xffffff26 } else { 0x0000001a }))
                .h(self.unit(bar))
                .w_full()
                .child(
                    div()
                        .bg(rgb(color(m.used, self.dark)))
                        .w(relative(m.used as f32 / 100.))
                        .rounded_full()
                        .h_full(),
                ),
        )
        .child(
            div()
                .flex()
                .justify_between()
                .gap(self.unit(8.))
                .child(self.label(format!("{}% used", m.used.round()), size, false))
                .child(self.label(reset, size, true)),
        )
    }
    fn card(&self, c: &Card) -> Div {
        let balance = !c.balance.is_empty();
        let mut header = div().flex().items_center().gap(self.unit(6.)).child(
            self.label(
                c.name.clone(),
                self.value(if balance { 12. } else { 13. }, 11.),
                false,
            )
            .font_weight(if balance {
                FontWeight::MEDIUM
            } else {
                FontWeight::SEMIBOLD
            }),
        );
        if !c.plan.is_empty() {
            header = header.child(
                self.label(c.plan.clone(), self.value(10., 9.), true)
                    .font_weight(FontWeight::MEDIUM),
            )
        }
        header = header.child(div().flex_1());
        if balance {
            header = header.child(self.label(c.balance.clone(), self.value(12., 10.), true))
        }
        if !c.notice.is_empty() {
            header = header.child(self.label(c.notice.clone(), self.value(10., 9.), true))
        }
        if !c.metrics.is_empty()
            && let Some(icon) = catalog()
                .iter()
                .find(|d| d.id == c.id)
                .and_then(|d| d.icon_key.as_ref())
        {
            header = header.child(
                svg()
                    .path(format!("{icon}.svg"))
                    .size(self.unit(15.))
                    .flex_none()
                    .text_color(rgba(if self.dark { 0xffffffe6 } else { 0x000000c7 })),
            )
        }
        let mut cell = div()
            .flex()
            .flex_col()
            .flex_1()
            .min_w_0()
            .overflow_hidden()
            .h(self.unit(self.height(c)))
            .px(self.unit(self.value(20., 8.)))
            .pt(self.unit(if balance { 4. } else { 8. }))
            .child(header);
        if !c.metrics.is_empty() {
            cell = cell.child(
                div()
                    .flex()
                    .flex_col()
                    .mt(self.unit(18.))
                    .gap(self.unit(10.))
                    .children(c.metrics.iter().map(|m| self.row(c, m))),
            )
        }
        cell
    }
}
impl Render for Tooltip {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        let mut panel = div()
            .relative()
            .flex()
            .flex_col()
            .size_full()
            .overflow_hidden()
            .rounded(px(if self.scale == 1. { 10. } else { 9. }))
            .bg(rgb(if self.dark { 0x1c1c1e } else { 0xffffff }))
            .py(self.unit(4.));
        #[cfg(windows)]
        {
            panel = panel.font_family(if self.multi() {
                "Segoe UI Variable"
            } else {
                "Segoe UI"
            })
        }
        for (i, chunk) in self.cards.chunks(self.columns).enumerate() {
            if i > 0 {
                panel = if self.multi() {
                    panel.child(div().h(self.unit(2.)).flex_none())
                } else {
                    panel.child(
                        div()
                            .h(self.unit(0.5))
                            .my(self.unit(4.))
                            .mx(self.unit(16.))
                            .flex_none()
                            .bg(rgba(if self.dark { 0xffffff14 } else { 0x00000014 })),
                    )
                }
            }
            let mut row = div()
                .flex()
                .flex_none()
                .gap(self.unit(6.))
                .children(chunk.iter().map(|c| self.card(c)));
            for _ in chunk.len()..self.columns {
                row = row.child(div().flex_1())
            }
            panel = panel.child(row)
        }
        panel.child(
            div()
                .absolute()
                .inset(px(1.))
                .rounded(px(9.))
                .border_1()
                .border_color(rgba(if self.dark { 0xffffff1a } else { 0x00000024 })),
        )
    }
}
