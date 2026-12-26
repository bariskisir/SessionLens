use super::*;
use crate::foundation::*;
use std::collections::BTreeSet;
#[test]
fn catalog_is_unique_and_complete() {
    let ids = catalog().iter().map(|d| &d.id).collect::<BTreeSet<_>>();
    assert_eq!(ids.len(), 24);
    assert_eq!(catalog().len(), 24);
    assert_eq!(
        catalog().iter().filter(|d| d.auth_kind == "apiKey").count(),
        21
    );
    assert_eq!(
        catalog()
            .iter()
            .filter(|d| d.capabilities.warm_window)
            .count(),
        3
    )
}
#[test]
fn defaults_are_compatible() {
    let s = Settings::default();
    assert_eq!(s.providers.len(), 24);
    assert_eq!(s.visual.scale, 110);
    assert_eq!(s.refresh.minute, 5);
    assert!(s.start_minimized && s.show_tray_icon && s.auto_update && s.unattended_updates)
}
#[test]
fn round_trip_preserves_credentials() {
    let t = tempfile::tempdir().unwrap();
    let file = t.path().join("settings.json");
    let mut s = Settings::default();
    s.providers[3].api_key = Some("example".into());
    s.notification.telegram.token = Some("test".into());
    s.notification.discord.webhook_url = Some("https://example.invalid".into());
    save(&file, &s).unwrap();
    let mut s = Settings::read(&file).unwrap();
    s.theme = "dark".into();
    save(&file, &s).unwrap();
    let mut s = Settings::read(&file).unwrap();
    assert_eq!(s.providers[3].key().unwrap(), "example");
    assert_eq!(s.notification.telegram.token.as_deref(), Some("test"));
    assert!(!s.notification.discord.enabled);
    assert!(s.notification.discord.webhook_url.is_some());
    s.providers[3].api_key = None;
    save(&file, &s).unwrap();
    assert!(
        Settings::read(&file).unwrap().providers[3]
            .api_key
            .is_none()
    )
}
#[test]
fn invalid_file_remains_intact() {
    let t = tempfile::tempdir().unwrap();
    let file = t.path().join("settings.json");
    std::fs::write(&file, "{").unwrap();
    assert!(Settings::read(&file).is_err());
    assert_eq!(std::fs::read_to_string(&file).unwrap(), "{")
}
#[test]
fn interrupted_save_leaves_previous_version() {
    struct Bad;
    impl serde::Serialize for Bad {
        fn serialize<S: serde::Serializer>(&self, _: S) -> Result<S::Ok, S::Error> {
            Err(serde::ser::Error::custom("interrupted"))
        }
    }
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("settings.json");
    save(&path, &Settings::default()).unwrap();
    assert!(save(&path, &Bad).is_err());
    assert!(Settings::read(&path).is_ok())
}
#[test]
fn legacy_settings() {
    let mut v = serde_json::to_value(Settings::default()).unwrap();
    v["uiLanguage"] = json!("tr");
    v["notification"]["telegram"]["chatId"] = json!(-123);
    v["settingsRevision"] = json!(3);
    v["visual"].as_object_mut().unwrap().remove("position");
    v["providers"] = json!([]);
    let mut s: Settings = serde_json::from_value(v).unwrap();
    s.normalize().unwrap();
    assert_eq!(s.providers.len(), 24);
    assert_eq!(s.notification.telegram.chat_id, "-123");
    assert_eq!(s.visual.position, "auto");
    assert_eq!(s.settings_revision, 4)
}
#[test]
fn disabled_tray_keeps_window_accessible() {
    let mut s = Settings {
        show_tray_icon: false,
        ..Default::default()
    };
    s.normalize().unwrap();
    assert!(!s.start_minimized && !s.minimize_to_tray_on_close)
}
#[test]
fn threshold_order_is_strict() {
    let mut s = Settings::default();
    s.notification.high = 90;
    assert!(s.normalize().is_err())
}
#[test]
fn filters_unknown_bars_and_duplicate_accounts() {
    let mut s = Settings::default();
    s.providers.insert(0, s.providers[3].clone());
    s.visual.icon_layout.bars.insert("Unknown".into(), 50.);
    s.normalize().unwrap();
    assert!(s.visual.icon_layout.bars.is_empty());
    assert_eq!(s.providers.len(), 24);
    assert_eq!(s.providers[0].name, "DeepSeek")
}
#[test]
fn clamps_scales_and_refresh() {
    let mut s = Settings::default();
    s.refresh.minute = 0;
    s.visual.scale = 5000;
    s.page_zoom = 5.;
    s.normalize().unwrap();
    assert_eq!(s.refresh.minute, 5);
    assert_eq!(s.page_zoom, 2.);
    assert_eq!(s.visual.scale, 1000)
}
#[test]
fn catalogs_have_matching_keys_and_placeholders() {
    fn keys(v: &Value, path: &str, out: &mut BTreeSet<String>) {
        if let Some(obj) = v.as_object() {
            for (k, child) in obj {
                keys(child, &format!("{path}.{k}"), out)
            }
        } else {
            let s = v.as_str().unwrap();
            assert!(!s.is_empty());
            let fields = s
                .split("{{")
                .skip(1)
                .map(|part| part.split("}}").next().unwrap())
                .collect::<Vec<_>>();
            out.insert(format!("{path}:{fields:?}"));
        }
    }
    let mut en = BTreeSet::new();
    keys(&TEXT[0], "", &mut en);
    for locale in TEXT.iter() {
        let mut actual = BTreeSet::new();
        keys(locale, "", &mut actual);
        assert_eq!(actual, en)
    }
    for lang in LOCALES {
        for section in crate::ui::SECTIONS {
            let k = format!("settings.{section}");
            assert_ne!(translate(lang, &k), k)
        }
    }
}
