use super::*;
impl Panel {
    pub(super) fn general(&self, v: Div, cx: &mut Context<Self>) -> Div {
        let s = &self.s;
        v.child(self.heading("settings.languageRegion"))
            .child(self.choices(
                "settings.interfaceLanguage",
                &s.ui_language,
                &LOCALES,
                "locales",
                cx,
                |s, v| s.ui_language = v,
            ))
            .child(self.choices(
                "settings.timeFormat",
                &s.time_format,
                &["12-hour", "24-hour"],
                "settings.timeFormats",
                cx,
                |s, v| s.time_format = v,
            ))
            .child(self.heading("settings.displaySettings"))
            .child(self.choices(
                "settings.theme",
                &s.theme,
                &["system", "light", "dark"],
                "themes",
                cx,
                |s, v| s.theme = v,
            ))
            .child(self.step(
                "settings.pageZoom",
                (100. * s.page_zoom).round() as i32,
                10,
                50..=200,
                cx,
                |s, v| s.page_zoom = v as f32 / 100.,
            ))
            .child(self.heading("settings.startupWindow"))
            .child(
                self.toggle("settings.startOnStartup", s.start_on_startup, cx, |s, v| {
                    s.start_on_startup = v
                }),
            )
            .child(
                self.toggle("settings.alwaysOnTop", s.always_on_top, cx, |s, v| {
                    s.always_on_top = v
                }),
            )
            .child(
                self.toggle("settings.showTrayIcon", s.show_tray_icon, cx, |s, v| {
                    s.show_tray_icon = v
                }),
            )
            .when(s.show_tray_icon, |e| {
                e.child(self.toggle(
                    "settings.minimizeToTrayOnClose",
                    s.minimize_to_tray_on_close,
                    cx,
                    |s, v| s.minimize_to_tray_on_close = v,
                ))
                .child(self.toggle(
                    "settings.startMinimized",
                    s.start_minimized,
                    cx,
                    |s, v| s.start_minimized = v,
                ))
            })
    }
    pub(super) fn alerts(&mut self, v: Div, w: &mut Window, cx: &mut Context<Self>) -> Div {
        let n = self.s.notification.clone();
        let mut v = v
            .child(self.toggle("notifications.enabled", n.enabled, cx, |s, v| {
                s.notification.enabled = v
            }))
            .child(self.heading("settings.thresholds"))
            .child(self.step(
                "notifications.highThreshold",
                n.high.into(),
                1,
                1..=(n.critical as i32 - 1),
                cx,
                |s, v| s.notification.high = v as u8,
            ))
            .child(self.step(
                "notifications.criticalThreshold",
                n.critical.into(),
                1,
                (n.high as i32 + 1)..=100,
                cx,
                |s, v| s.notification.critical = v as u8,
            ))
            .child(self.heading("settings.remoteChannels"))
            .child(self.toggle(
                "notifications.telegram.enabled",
                n.telegram.enabled,
                cx,
                |s, v| s.notification.telegram.enabled = v,
            ))
            .child(self.toggle(
                "notifications.discord.enabled",
                n.discord.enabled,
                cx,
                |s, v| s.notification.discord.enabled = v,
            ));
        for (k, value, secret) in [
            (
                "notifications.telegram.token",
                n.telegram.token.unwrap_or_default(),
                true,
            ),
            ("notifications.telegram.chatId", n.telegram.chat_id, false),
            (
                "notifications.discord.webhookUrl",
                n.discord.webhook_url.unwrap_or_default(),
                true,
            ),
            ("notifications.discord.username", n.discord.username, false),
        ] {
            let field = self.field(k, value, secret, w, cx);
            v = v.child(self.line(k, field))
        }
        v.child(self.line(
            "notifications.test",
            self.button("test", self.t("notifications.testButton"), true, cx, |s| {
                s.send(Action::Test);
                s.status = s.t("settings.testNotificationSent")
            }),
        ))
    }
    pub(super) fn system(&self, v: Div, cx: &mut Context<Self>) -> Div {
        let s = &self.s;
        let label = match &self.update {
            Update::Checking => self.t("settings.checking"),
            Update::Current => self.t("settings.upToDate"),
            Update::Available(v) => self.t("settings.updateAvailable").replace("{{version}}", v),
            Update::Downloading(p) => self
                .t("settings.downloading")
                .replace("{{percent}}", &p.to_string()),
            Update::Ready(v, _) => self.t("settings.readyToInstall").replace("{{version}}", v),
            Update::Failed => self.t("settings.updateError"),
            Update::Idle => String::new(),
        };
        v.child(self.toggle(
            "settings.checkUpdatesOnStartup",
            s.auto_update,
            cx,
            |s, v| s.auto_update = v,
        ))
        .when(s.auto_update && cfg!(windows), |v| {
            v.child(self.toggle(
                "settings.unattendedUpdates",
                s.unattended_updates,
                cx,
                |s, v| s.unattended_updates = v,
            ))
        })
        .child(self.line(
            "settings.updates",
            self.button("check", self.t("settings.checkUpdates"), true, cx, |s| {
                s.send(Action::Check)
            }),
        ))
        .when(!label.is_empty(), |v| v.child(label))
        .when(
            matches!(self.update, Update::Ready(..) | Update::Available(_)),
            |v| {
                v.child(self.button(
                    "install",
                    self.t(if matches!(self.update, Update::Ready(..)) {
                        "settings.installNow"
                    } else {
                        "settings.openDownloadPage"
                    }),
                    true,
                    cx,
                    |s| s.send(Action::Install),
                ))
            },
        )
        .child(self.heading("settings.logging"))
        .child(self.choices(
            "settings.logLevel",
            &s.log_level,
            &crate::logging::LEVELS,
            "settings.logLevels",
            cx,
            |s, v| s.log_level = v,
        ))
        .child(self.line(
            "settings.logFiles",
            self.button("logs", self.t("settings.openLogs"), false, cx, |_| {
                let _ = open::that_detached(root().join("Logs"));
            }),
        ))
        .child(self.heading("settings.privacy"))
        .child(self.line(
            "settings.telemetryCollection",
            self.switch("telemetry", s.telemetry_enabled, cx, |s, v| {
                s.telemetry_enabled = v
            }),
        ))
        .child(
            div()
                .text_color(rgb(self.palette().muted))
                .child(self.t("settings.telemetryDescription")),
        )
    }
    pub(super) fn about(&self, v: Div, cx: &mut Context<Self>) -> Div {
        let mut v = v.child(
            self.block()
                .items_center()
                .child(logo(self.u(80.)))
                .child(div().text_size(self.u(22.)).child(NAME))
                .child(self.t("settings.version").replace("{{version}}", VERSION))
                .child(format!(
                    "{}{}",
                    std::env::consts::OS,
                    if cfg!(windows) { "" } else { " Beta" }
                )),
        );
        for (key, name, url) in [
            (
                "settings.author",
                "Barış Kısır",
                "https://www.bariskisir.com".to_owned(),
            ),
            ("settings.sourceCode", "GitHub", REPO.to_owned()),
            (
                "settings.releaseNotes",
                "GitHub Releases",
                format!("{REPO}/releases"),
            ),
        ] {
            v = v.child(self.line(
                key,
                self.button(key, name, true, cx, move |_| {
                    let _ = open::that_detached(&url);
                }),
            ))
        }
        v
    }
}
