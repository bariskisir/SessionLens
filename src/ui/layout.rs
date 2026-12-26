use super::providers::{Drag, Ghost};
use super::*;
use crate::tray::icon;
impl Panel {
    pub(super) fn layout(&self, v: Div, cx: &mut Context<Self>) -> Div {
        let l = &self.s.visual.icon_layout;
        let mut view = v
            .child(self.step(
                "icon.tooltipScale",
                self.s.visual.scale as i32,
                5,
                50..=1000,
                cx,
                |s, v| s.visual.scale = v as u32,
            ))
            .child(self.choices(
                "icon.tooltipPosition",
                &self.s.visual.position,
                &["auto", "above", "below"],
                "icon.tooltipPositions",
                cx,
                |s, v| s.visual.position = v,
            ))
            .child(self.choices(
                "icon.layoutMode",
                &l.mode,
                &["auto", "manual"],
                "icon.layoutModes",
                cx,
                |s, v| s.visual.icon_layout.mode = v,
            ))
            .child(self.heading("icon.previewTitle"));
        let mut preview = self.block().gap(self.u(4.));
        for (name, weight, usage) in icon::bars(l, &self.cards) {
            let n = usage.unwrap_or_default();
            preview = preview.child(
                div()
                    .flex()
                    .items_center()
                    .gap(self.u(10.))
                    .child(div().w(self.u(120.)).child(name.to_owned()))
                    .child(
                        div()
                            .flex_1()
                            .h(self.u((weight as f32).clamp(6., 22.)))
                            .bg(rgb(self.palette().line))
                            .rounded_md()
                            .child(
                                div()
                                    .h_full()
                                    .w(relative(n as f32 / 100.))
                                    .rounded_md()
                                    .bg(rgb(icon::color(n, self.dark))),
                            ),
                    ),
            )
        }
        view = view.child(preview);
        if l.mode == "auto" {
            return view;
        }
        let total: f64 = l.bars.values().sum();
        let mut list = self
            .block()
            .id("bars")
            .child(format!("{}  {total:.0}%", self.t("icon.totalWeight")))
            .on_drop::<Drag>(cx.listener(|this, p: &Drag, _, cx| {
                if p.1 {
                    this.s
                        .visual
                        .icon_layout
                        .bars
                        .entry(p.0.clone())
                        .or_insert(10.);
                    this.commit(cx)
                }
            }));
        if l.bars.is_empty() {
            list = list.child(self.t("icon.dropHint"))
        }
        for (i, (name, weight)) in l.bars.iter().enumerate() {
            let name = name.clone();
            let line = self.step(&name, *weight as i32, 1, 1..=100, cx, move |s, n| {
                if let Some((_, v)) = s.visual.icon_layout.bars.get_index_mut(i) {
                    *v = n as f64
                }
            });
            list = list.child(
                div()
                    .id(("bar", i))
                    .flex()
                    .items_center()
                    .gap(self.u(8.))
                    .child(div().flex_1().child(line))
                    .child(self.button(
                        format!("remove-{i}"),
                        self.t("icon.removeBar"),
                        false,
                        cx,
                        move |s| {
                            s.s.visual.icon_layout.bars.shift_remove_index(i);
                        },
                    ))
                    .on_drag(Drag(name, true), |p, _, _, cx| {
                        cx.new(|_| Ghost(p.0.clone()))
                    })
                    .on_drop::<Drag>(cx.listener(move |this, p: &Drag, _, cx| {
                        if p.1 {
                            let bars = &mut this.s.visual.icon_layout.bars;
                            bars.entry(p.0.clone()).or_insert(10.);
                            if let Some(from) = bars.get_index_of(&p.0) {
                                bars.move_index(from, i)
                            }
                            cx.stop_propagation();
                            this.commit(cx)
                        }
                    })),
            )
        }
        let mut shelf = div().id("shelf").flex().flex_wrap().gap(self.u(6.));
        for d in catalog()
            .iter()
            .filter(|d| d.capabilities.bar_provider && !l.bars.contains_key(&d.name))
        {
            shelf = shelf.child(
                self.button(d.id.clone(), d.name.clone(), true, cx, move |s| {
                    s.s.visual.icon_layout.bars.insert(d.name.clone(), 10.);
                })
                .on_drag(Drag(d.name.clone(), true), |p, _, _, cx| {
                    cx.new(|_| Ghost(p.0.clone()))
                }),
            )
        }
        view.child(list)
            .child(self.heading("icon.availableProviders"))
            .child(shelf)
    }
}
