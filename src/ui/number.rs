use super::*;
impl Panel {
    pub(super) fn step(
        &self,
        k: &str,
        n: i32,
        step: i32,
        range: std::ops::RangeInclusive<i32>,
        cx: &mut Context<Self>,
        set: impl Fn(&mut Settings, i32) + Copy + 'static,
    ) -> Div {
        let mut group = div().flex().items_center().gap(self.u(6.));
        let min = *range.start();
        let max = *range.end();
        for (label, delta) in [("−", -step), ("+", step)] {
            if delta > 0 {
                let unit = if k == "notifications.refreshInterval" {
                    self.t("notifications.minutes")
                } else {
                    "%".into()
                };
                let value = format!("{n} {unit}");
                if let Some((key, field)) = &self.numeric
                    && key == k
                {
                    group = group.child(div().w(self.u(72.)).child(Input::new(field)));
                } else {
                    let key = k.to_string();
                    group = group.child(
                        div()
                            .debug_selector(|| format!("{k}-value"))
                            .id(format!("{k}-reset"))
                            .cursor_pointer()
                            .text_center()
                            .min_w(self.u(52.))
                            .child(value)
                            .on_click(cx.listener(move |this, _, w, cx| {
                                this.edit_number(&key, n, min..=max, w, cx, set)
                            })),
                    )
                }
            }
            group = group.child(
                div()
                    .id(format!("{k}{label}"))
                    .bg(rgb(self.palette().side))
                    .rounded(self.u(6.))
                    .cursor_pointer()
                    .px(self.u(10.))
                    .py(self.u(5.))
                    .child(label)
                    .on_click(cx.listener(move |this, _, _, cx| {
                        set(&mut this.s, (n + delta).clamp(min, max));
                        this.commit(cx)
                    })),
            )
        }
        self.line(k, group)
    }
    fn edit_number(
        &mut self,
        key: &str,
        n: i32,
        range: std::ops::RangeInclusive<i32>,
        w: &mut Window,
        cx: &mut Context<Self>,
        set: impl Fn(&mut Settings, i32) + 'static,
    ) {
        let field = cx.new(|cx| InputState::new(w, cx).placeholder(n.to_string()));
        cx.subscribe(&field, move |this, entity, event: &InputEvent, cx| {
            if !matches!(event, InputEvent::Blur | InputEvent::PressEnter { .. })
                || this
                    .numeric
                    .as_ref()
                    .is_none_or(|(_, current)| *current != entity)
            {
                return;
            }
            let value = entity.read(cx).value().trim().parse::<i32>();
            this.numeric = None;
            if let Ok(value) = value {
                set(&mut this.s, value.clamp(*range.start(), *range.end()));
                this.commit(cx)
            } else {
                cx.notify()
            }
        })
        .detach();
        w.focus(&field.read(cx).focus_handle(cx), cx);
        self.numeric = Some((key.to_owned(), field));
        cx.notify()
    }
}
