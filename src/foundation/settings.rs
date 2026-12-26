use super::*;
use crate::providers::{Descriptor, catalog};
use anyhow::ensure;
use indexmap::IndexMap;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(default, rename_all = "camelCase")]
pub struct Settings {
    pub settings_revision: u8,
    pub ui_language: String,
    pub theme: String,
    pub page_zoom: f32,
    pub time_format: String,
    pub start_on_startup: bool,
    pub always_on_top: bool,
    pub show_tray_icon: bool,
    pub minimize_to_tray_on_close: bool,
    pub start_minimized: bool,
    pub auto_update: bool,
    pub telemetry_enabled: bool,
    pub unattended_updates: bool,
    pub log_level: String,
    pub refresh: Refresh,
    pub notification: Notification,
    pub visual: Visual,
    pub providers: Vec<Account>,
    #[serde(flatten)]
    pub extra: serde_json::Map<String, Value>,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct Refresh {
    pub minute: u32,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct Notification {
    pub high: u8,
    pub critical: u8,
    pub enabled: bool,
    pub telegram: Telegram,
    pub discord: Discord,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Telegram {
    pub enabled: bool,
    pub token: Option<String>,
    #[serde(deserialize_with = "chat_id")]
    pub chat_id: String,
}
fn chat_id<'de, D: serde::Deserializer<'de>>(d: D) -> Result<String, D::Error> {
    match Value::deserialize(d)? {
        Value::Number(n) => Ok(n.to_string()),
        Value::String(v) => Ok(v),
        _ => Err(serde::de::Error::custom("Invalid chat id")),
    }
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Discord {
    pub enabled: bool,
    pub webhook_url: Option<String>,
    pub username: String,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Visual {
    pub scale: u32,
    #[serde(default)]
    pub position: String,
    pub icon_layout: Layout,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
pub struct Layout {
    pub mode: String,
    pub bars: IndexMap<String, f64>,
}
#[derive(Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: Option<String>,
    pub name: String,
    #[serde(rename = "type")]
    pub kind: String,
    pub credential: Option<String>,
    pub api_key: Option<String>,
    pub enabled: bool,
    pub refresh_token: bool,
    pub start_window_after_reset: Option<bool>,
}
impl Account {
    pub fn from(d: &Descriptor) -> Self {
        Self {
            id: Some(d.id.clone()),
            name: d.name.clone(),
            kind: d.auth_kind.clone(),
            credential: d.credential_env_var.clone(),
            api_key: None,
            enabled: false,
            refresh_token: true,
            start_window_after_reset: Some(d.capabilities.warm_window),
        }
    }
    pub fn key(&self) -> Option<String> {
        self.api_key
            .as_deref()
            .map(str::trim)
            .filter(|s| !s.is_empty())
            .map(str::to_owned)
            .or_else(|| self.environment())
    }
    pub fn environment(&self) -> Option<String> {
        self.descriptor()?
            .credential_env_var
            .as_ref()
            .and_then(|name| std::env::var(name).ok())
            .filter(|s| !s.trim().is_empty())
    }
    pub fn descriptor(&self) -> Option<&'static Descriptor> {
        catalog()
            .iter()
            .find(|d| self.id.as_deref() == Some(&d.id))
            .or_else(|| catalog().iter().find(|d| d.name == self.name))
    }
}
impl Default for Settings {
    fn default() -> Self {
        Self {
            settings_revision: 4,
            ui_language: "en".into(),
            theme: "system".into(),
            page_zoom: 1.,
            time_format: "24-hour".into(),
            start_on_startup: true,
            always_on_top: false,
            show_tray_icon: true,
            minimize_to_tray_on_close: true,
            start_minimized: true,
            auto_update: true,
            telemetry_enabled: true,
            unattended_updates: true,
            log_level: "info".into(),
            refresh: Refresh { minute: 5 },
            notification: Notification {
                enabled: true,
                high: 70,
                critical: 90,
                telegram: Telegram {
                    enabled: false,
                    token: None,
                    chat_id: String::new(),
                },
                discord: Discord {
                    enabled: false,
                    webhook_url: None,
                    username: NAME.into(),
                },
            },
            visual: Visual {
                scale: 110,
                position: "auto".into(),
                icon_layout: Layout {
                    mode: "auto".into(),
                    bars: IndexMap::new(),
                },
            },
            providers: catalog().iter().map(Account::from).collect(),
            extra: Default::default(),
        }
    }
}
impl Settings {
    pub fn read(path: &Path) -> Result<Self> {
        let mut s: Self = serde_json::from_slice(&fs::read(path)?)?;
        s.normalize()?;
        Ok(s)
    }
    pub fn normalize(&mut self) -> Result<()> {
        ensure!(self.settings_revision <= 4, "Newer settings format");
        self.settings_revision = 4;
        self.extra.remove("navbarPosition");
        ensure!(
            LOCALES.contains(&self.ui_language.as_str()),
            "Invalid language"
        );
        ensure!(
            ["dark", "light", "system"].contains(&self.theme.as_str()),
            "Invalid theme"
        );
        ensure!(
            ["12-hour", "24-hour"].contains(&self.time_format.as_str()),
            "Invalid time format"
        );
        ensure!(
            ["error", "warn", "info", "debug", "verbose"].contains(&self.log_level.as_str()),
            "Invalid log level"
        );
        if !self.show_tray_icon {
            self.start_minimized = false;
            self.minimize_to_tray_on_close = false;
        }
        self.page_zoom = self.page_zoom.clamp(0.5, 2.);
        self.visual.scale = self.visual.scale.clamp(50, 1000);
        if !["auto", "above", "below"].contains(&self.visual.position.as_str()) {
            self.visual.position = "auto".into()
        }
        if !(1..=1440).contains(&self.refresh.minute) {
            self.refresh.minute = 5
        }
        let l = &mut self.visual.icon_layout;
        if l.mode != "manual" {
            l.mode = "auto".into()
        }
        l.bars.retain(|k, v| {
            v.is_finite()
                && *v > 0.
                && catalog()
                    .iter()
                    .any(|d| d.name == *k && d.capabilities.bar_provider)
        });
        let n = &mut self.notification;
        n.telegram.chat_id = n.telegram.chat_id.trim().to_owned();
        ensure!(
            n.telegram.chat_id.len() <= 128 && n.discord.username.len() <= 80,
            "Invalid notification channel"
        );
        ensure!(
            n.high > 0 && n.high < n.critical && n.critical <= 100,
            "Invalid thresholds"
        );
        ensure!(
            n.telegram.token.as_ref().is_none_or(|v| v.len() <= 500)
                && n.discord
                    .webhook_url
                    .as_ref()
                    .is_none_or(|v| v.len() <= 2000),
            "Invalid notification settings"
        );
        if n.discord.username.trim().is_empty() {
            n.discord.username = NAME.into()
        }
        let mut ids = HashSet::new();
        for a in &mut self.providers {
            ensure!(
                a.api_key.as_ref().is_none_or(|v| v.len() <= 500),
                "Invalid key"
            );
            if let Some(d) = a.descriptor() {
                a.id = Some(d.id.clone());
                a.name = d.name.clone();
                a.kind = d.auth_kind.clone();
                a.credential = d.credential_env_var.clone();
                a.start_window_after_reset
                    .get_or_insert(d.capabilities.warm_window);
            }
        }
        self.providers
            .retain(|a| ids.insert(a.id.clone().unwrap_or_else(|| a.name.clone())));
        for d in catalog() {
            if !ids.contains(&d.id) {
                self.providers.push(Account::from(d))
            }
        }
        Ok(())
    }
    pub fn t(&self, key: &str) -> String {
        translate(&self.ui_language, key)
    }
}
