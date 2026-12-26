use crate::{
    foundation::*,
    net::{Http, Request},
};
use anyhow::Result;
use serde_json::{Value, json};
use std::path::Path;
use uuid::Uuid;
pub fn startup(http: &dyn Http, s: &Settings, path: &Path) -> Result<()> {
    if !s.telemetry_enabled {
        return Ok(());
    }
    let existing: Option<Value> = std::fs::read(path)
        .ok()
        .and_then(|b| serde_json::from_slice(&b).ok());
    let id = existing
        .and_then(|v| Uuid::parse_str(v["installationId"].as_str()?).ok())
        .unwrap_or_else(Uuid::new_v4)
        .to_string();
    save(path, &json!({"revision":1,"installationId":id}))?;
    let key = "57d6037c-32f2-4e33-8afc-9bca358e1edc";
    let platform = if cfg!(windows) {
        "win32"
    } else if cfg!(target_os = "macos") {
        "darwin"
    } else {
        "linux"
    };
    http.send(Request::get("https://northeurope-2.in.applicationinsights.azure.com/v2/track").json(json!({
        "name":format!("Microsoft.ApplicationInsights.{}.Event",key.replace('-', "")),
        "time":chrono::Utc::now().to_rfc3339(),"iKey":key,"tags":{"ai.application.ver":VERSION,"ai.user.id":id},
        "data":{"baseType":"EventData","baseData":{"ver":2,"name":"app.startup","properties":{"appName":NAME,"version":VERSION,"platform":platform,"locale":s.ui_language}}}
    })))?;
    Ok(())
}
