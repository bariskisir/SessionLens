use super::*;
pub(super) struct Drag(pub String, pub bool);
pub(super) struct Ghost(pub String);
impl Render for Ghost {
    fn render(&mut self, _: &mut Window, _: &mut Context<Self>) -> impl IntoElement {
        div()
            .rounded_md()
            .px_3()
            .py_1()
            .bg(rgb(0x4057bf))
            .text_color(rgb(0xffffff))
            .child(self.0.clone())
    }
}
pub fn shift<T>(values: &mut Vec<T>, from: usize, to: usize) {
    if from < values.len() && to < values.len() && from != to {
        let item = values.remove(from);
        values.insert(to, item)
    }
}
impl Panel {
    pub(super) fn providers(&mut self, v: Div, w: &mut Window, cx: &mut Context<Self>) -> Div {
        let search = self.field("search", String::new(), false, w, cx);
        let mut filters = div()
            .flex()
            .flex_wrap()
            .gap(self.u(6.))
            .items_center()
            .child(search);
        for (i, k) in ["filterAll", "filterEnabled", "filterOAuth", "filterApiKey"]
            .iter()
            .enumerate()
        {
            filters = filters.child(self.button(
                *k,
                self.t(&format!("providers.{k}")),
                self.filter == i,
                cx,
                move |s| s.filter = i,
            ))
        }
        let sortable = self.filter == 0 && self.search.is_empty();
        let mut v = v
            .child(self.step(
                "notifications.refreshInterval",
                self.s.refresh.minute as i32,
                1,
                1..=1440,
                cx,
                |s, v| s.refresh.minute = v as u32,
            ))
            .child(filters)
            .child(
                div()
                    .text_color(rgb(self.palette().muted))
                    .child(self.t(if sortable {
                        "providers.reorderHint"
                    } else {
                        "providers.reorderPausedHint"
                    })),
            );
        let mut found = false;
        for (i, a) in self.s.providers.clone().into_iter().enumerate() {
            let Some(d) = a.descriptor() else { continue };
            let oauth = d.auth_kind == "oauth";
            if !a.name.to_lowercase().contains(&self.search.to_lowercase())
                || match self.filter {
                    1 => !a.enabled,
                    2 => !oauth,
                    3 => oauth,
                    _ => false,
                }
            {
                continue;
            }
            found = true;
            let mut header = div()
                .flex()
                .items_center()
                .gap(self.u(9.))
                .when(sortable, |e| {
                    e.child(div().text_color(rgb(self.palette().muted)).child("⠿"))
                })
                .child(
                    div()
                        .font_weight(FontWeight::SEMIBOLD)
                        .child(a.name.clone()),
                )
                .child(
                    div()
                        .text_color(rgb(self.palette().muted))
                        .text_size(self.u(11.))
                        .child(self.t(if oauth {
                            "providers.oauthBadge"
                        } else {
                            "providers.apiKeyBadge"
                        })),
                )
                .child(div().flex_1());
            if let Some(c) = self.cards.iter().find(|c| c.id == d.id) {
                let summary = if c.balance.is_empty() {
                    c.metrics
                        .iter()
                        .map(|m| format!("{} {:.0}%", m.label, m.used))
                        .collect::<Vec<_>>()
                        .join("  ·  ")
                } else {
                    c.balance.clone()
                };
                header = header.child(
                    div()
                        .truncate()
                        .text_color(rgb(self.palette().accent))
                        .child(summary),
                )
            }
            header = header.child(self.switch(
                &format!("enable-{i}"),
                a.enabled,
                cx,
                move |s, v| s.providers[i].enabled = v,
            ));
            let mut row = self.block().id(("provider", i)).child(header);
            if sortable {
                row = row
                    .on_drag(Drag(a.name.clone(), false), |data, _, _, cx| {
                        cx.new(|_| Ghost(data.0.clone()))
                    })
                    .on_drop::<Drag>(cx.listener(move |this, p: &Drag, _, cx| {
                        if !p.1
                            && let Some(from) = this.s.providers.iter().position(|a| a.name == p.0)
                        {
                            shift(&mut this.s.providers, from, i);
                            this.commit(cx)
                        }
                    }))
            }
            if a.enabled {
                let mut options = div().flex().items_center().gap(self.u(12.)).flex_wrap();
                if oauth {
                    options = options
                        .child(self.t("providers.refreshToken"))
                        .child(self.switch(
                            &format!("token-{i}"),
                            a.refresh_token,
                            cx,
                            move |s, v| s.providers[i].refresh_token = v,
                        ))
                } else {
                    if a.api_key.is_none() && a.environment().is_some() {
                        options = options.child(self.t("providers.envBadge"))
                    }
                    options = options.child(self.t("providers.apiKey")).child(self.field(
                        &d.id,
                        a.api_key.unwrap_or_default(),
                        true,
                        w,
                        cx,
                    ))
                }
                if d.capabilities.warm_window {
                    options = options
                        .child(self.t("providers.warmWindow"))
                        .child(self.switch(
                            &format!("warm-{i}"),
                            a.start_window_after_reset == Some(true),
                            cx,
                            move |s, v| s.providers[i].start_window_after_reset = Some(v),
                        ))
                }
                row = row.child(options)
            }
            v = v.child(row)
        }
        if !found {
            v = v.child(self.t("providers.noMatches"))
        }
        v
    }
}
