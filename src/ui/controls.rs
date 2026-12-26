use super::*;
impl Panel {
    pub(super) fn button(
        &self,
        id: impl Into<SharedString>,
        label: impl Into<SharedString>,
        selected: bool,
        cx: &mut Context<Self>,
        f: impl Fn(&mut Self) + 'static,
    ) -> Stateful<Div> {
        let p = self.palette();
        let id: SharedString = id.into();
        div()
            .debug_selector(|| id.to_string())
            .id(id)
            .rounded(self.u(6.))
            .px(self.u(11.))
            .py(self.u(6.))
            .cursor_pointer()
            .bg(rgb(if selected { p.tint } else { p.side }))
            .text_color(rgb(if selected { p.accent } else { p.fg }))
            .text_size(self.u(12.))
            .font_weight(FontWeight::MEDIUM)
            .hover(|v| v.bg(rgb(p.line)))
            .child(label.into())
            .on_click(cx.listener(move |this, _, _, cx| {
                let before = this.s.clone();
                f(this);
                if before != this.s {
                    this.commit(cx)
                } else {
                    cx.notify()
                }
            }))
    }
    pub(super) fn block(&self) -> Div {
        let p = self.palette();
        div()
            .flex()
            .flex_col()
            .gap(self.u(9.))
            .p(self.u(15.))
            .bg(rgb(p.card))
            .border_1()
            .border_color(rgb(p.line))
            .rounded(self.u(10.))
    }
    pub(super) fn heading(&self, k: &str) -> Div {
        div()
            .mt(self.u(9.))
            .font_weight(FontWeight::SEMIBOLD)
            .text_size(self.u(14.))
            .child(self.t(k))
    }
    pub(super) fn line(&self, k: &str, control: impl IntoElement) -> Div {
        let p = self.palette();
        let label = self.t(k);
        let key = format!("{k}Description");
        let hint = self.t(&key);
        self.block()
            .flex_row()
            .items_center()
            .justify_between()
            .gap(self.u(16.))
            .child(
                div()
                    .flex()
                    .flex_col()
                    .gap(self.u(3.))
                    .flex_1()
                    .child(div().font_weight(FontWeight::MEDIUM).child(label))
                    .when(hint != key, |v| {
                        v.child(
                            div()
                                .text_size(self.u(12.))
                                .text_color(rgb(p.muted))
                                .child(hint),
                        )
                    }),
            )
            .child(control)
    }
    pub(super) fn switch(
        &self,
        id: &str,
        on: bool,
        cx: &mut Context<Self>,
        set: impl Fn(&mut Settings, bool) + 'static,
    ) -> Stateful<Div> {
        div()
            .debug_selector(|| id.to_string())
            .id(id.to_string())
            .flex()
            .flex_none()
            .items_center()
            .when(on, |v| v.justify_end())
            .w(self.u(36.))
            .h(self.u(21.))
            .px(self.u(3.))
            .rounded_full()
            .bg(rgb(if on {
                0x526bd4
            } else if self.dark {
                0x515463
            } else {
                0xb8becc
            }))
            .cursor_pointer()
            .child(div().size(self.u(15.)).bg(rgb(0xffffff)).rounded_full())
            .on_click(cx.listener(move |this, _, _, cx| {
                set(&mut this.s, !on);
                this.commit(cx)
            }))
    }
    pub(super) fn toggle(
        &self,
        k: &str,
        on: bool,
        cx: &mut Context<Self>,
        set: impl Fn(&mut Settings, bool) + 'static,
    ) -> Div {
        self.line(k, self.switch(k, on, cx, set))
    }
    pub(super) fn choices(
        &self,
        k: &str,
        current: &str,
        options: &[&str],
        prefix: &str,
        cx: &mut Context<Self>,
        set: fn(&mut Settings, String),
    ) -> Div {
        let pos = options
            .iter()
            .position(|s| *s == current)
            .unwrap_or_default();
        let mut group = div().flex().items_center().gap(self.u(3.));
        for (i, &value) in options.iter().enumerate() {
            if options.len() > 3 && i != pos {
                continue;
            }
            let next = if options.len() > 3 {
                options[(pos + 1) % options.len()]
            } else {
                value
            }
            .to_owned();
            let mut label = self.t(&format!("{prefix}.{value}"));
            if options.len() > 3 {
                label.push_str("   ›")
            }
            let button = self.button(format!("{k}-{i}"), label, i == pos, cx, move |s| {
                set(&mut s.s, next.clone())
            });

            group = group.child(button)
        }
        self.line(k, group)
    }
    pub(super) fn field(
        &mut self,
        k: &str,
        value: String,
        secret: bool,
        w: &mut Window,
        cx: &mut Context<Self>,
    ) -> Div {
        let key = k.to_owned();
        let placeholder = if k == "search" {
            self.t("providers.searchPlaceholder")
        } else {
            String::new()
        };
        let input = self.inputs.entry(key.clone()).or_insert_with(|| {
            let e = cx.new(|cx| {
                InputState::new(w, cx)
                    .placeholder(placeholder)
                    .masked(secret)
                    .default_value(value)
            });
            cx.subscribe(&e, move |this, entity, event: &InputEvent, cx| {
                if matches!(event, InputEvent::Change) {
                    let value = entity.read(cx).value().to_string();
                    let optional = (!value.trim().is_empty()).then(|| value.trim().to_string());
                    let n = &mut this.s.notification;
                    match key.as_str() {
                        "search" => {
                            this.search = value;
                            cx.notify();
                            return;
                        }
                        "notifications.telegram.token" => n.telegram.token = optional,
                        "notifications.telegram.chatId" => n.telegram.chat_id = value,
                        "notifications.discord.webhookUrl" => n.discord.webhook_url = optional,
                        "notifications.discord.username" => n.discord.username = value,
                        _ => {
                            if let Some(a) = this
                                .s
                                .providers
                                .iter_mut()
                                .find(|a| a.id.as_ref() == Some(&key))
                            {
                                a.api_key = optional
                            }
                        }
                    }
                    this.commit(cx)
                }
            })
            .detach();
            e
        });
        let field = Input::new(input);
        div()
            .debug_selector(|| format!("field-{k}"))
            .w(self.u(if k == "search" { 240. } else { 265. }))
            .child(if secret { field.mask_toggle() } else { field })
    }
}
