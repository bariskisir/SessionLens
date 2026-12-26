pub(crate) mod antigravity;
pub(crate) mod claude;
pub(crate) mod codex;
mod store;
use super::{Card, Descriptor, Metric, core::*};
use crate::{
    foundation::Account,
    net::{Http, Request},
};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};

// One account and refresh cycle per batch. Only discovery responses are reusable.
pub struct WarmupBatch<'a> {
    http: &'a dyn Http,
    discovery: std::sync::Mutex<Vec<(Request, Value)>>,
}
impl<'a> WarmupBatch<'a> {
    pub fn new(http: &'a dyn Http) -> Self {
        Self {
            http,
            discovery: Default::default(),
        }
    }
}
impl Http for WarmupBatch<'_> {
    fn send(&self, request: Request) -> Result<Value> {
        if !antigravity::is_discovery(&request) {
            return self.http.send(request);
        }
        let mut cache = self
            .discovery
            .lock()
            .map_err(|_| anyhow::anyhow!("Discovery failed"))?;
        if let Some((_, v)) = cache.iter().find(|(r, _)| r == &request) {
            return Ok(v.clone());
        }
        let value = self.http.send(request.clone())?;
        cache.push((request, value.clone()));
        Ok(value)
    }
}

pub fn configured(id: &str) -> bool {
    store::External
        .read(id)
        .is_ok_and(|v| !access(id, &v).is_empty())
}
fn tokens<'a>(id: &str, v: &'a Value) -> &'a Value {
    match id {
        "claude" => &v["claudeAiOauth"],
        "codex" => either(v, "tokens"),
        _ => &v["token"],
    }
}
fn access<'a>(id: &str, v: &'a Value) -> &'a str {
    text(tokens(id, v), "access_token accessToken")
}
pub(crate) fn expired(id: &str, v: &Value, now: i64) -> bool {
    let t = tokens(id, v);
    if text(t, "refresh_token refreshToken").is_empty() {
        return false;
    }
    match id {
        "codex" => date(&v["last_refresh"]).is_none_or(|n| now.saturating_sub(n) > 8 * 86400),
        "claude" => date(&t["expiresAt"]).is_none_or(|n| now >= n),
        _ => date(&t["expiry"]).is_none_or(|n| now >= n),
    }
}
pub(crate) trait SessionStore {
    fn read(&self, id: &str) -> Result<Value>;
    fn write(&self, id: &str, session: &Value) -> Result<()>;
}
fn refresh(http: &dyn Http, store: &dyn SessionStore, id: &str, root: &mut Value) -> Result<()> {
    let token = text(tokens(id, root), "refresh_token refreshToken");
    ensure!(!token.is_empty(), "No refresh token");
    let req = match id {
        "codex" => codex::refresh(token),
        "claude" => claude::refresh(token),
        "antigravity" => antigravity::refresh(token),
        _ => anyhow::bail!("Unknown OAuth provider"),
    };
    let v = http.send(req)?;
    let access = text(&v, "access_token accessToken");
    ensure!(!access.is_empty(), "Missing refreshed token");
    let current = store.read(id)?;
    if current != *root {
        *root = current;
        return Ok(());
    }
    let now = chrono::Utc::now();
    let expires = num(&v["expires_in"]).and_then(|n| {
        now.checked_add_signed(chrono::Duration::seconds(n.clamp(0., 31536000.) as i64))
    });
    let key = match id {
        "codex" => "tokens",
        "claude" => "claudeAiOauth",
        _ => "token",
    };
    if id == "codex" && !root[key].is_object() {
        root[key] = root.clone()
    }
    let t = &mut root[key];
    t[if id == "claude" {
        "accessToken"
    } else {
        "access_token"
    }] = json!(access);
    if let Some(refresh) = v["refresh_token"].as_str().filter(|v| !v.trim().is_empty()) {
        t[if id == "claude" {
            "refreshToken"
        } else {
            "refresh_token"
        }] = json!(refresh)
    }
    if v["id_token"].is_string() {
        t["id_token"] = v["id_token"].clone()
    }
    if let Some(e) = expires {
        if id == "claude" {
            t["expiresAt"] = json!(e.timestamp_millis())
        } else if id == "antigravity" {
            t["expiry"] = json!(e.to_rfc3339())
        }
    }
    if id == "codex" {
        root["last_refresh"] = json!(now.to_rfc3339())
    } else if id == "antigravity" {
        root["token"]["token_type"] = json!("Bearer");
    }
    store.write(id, root)
}
pub fn run(http: &dyn Http, a: &Account, warm: Option<&Metric>) -> Result<Card> {
    run_with_store(http, &store::External, a, warm)
}
pub(crate) fn run_with_store(
    http: &dyn Http,
    store: &dyn SessionStore,
    a: &Account,
    warm: Option<&Metric>,
) -> Result<Card> {
    let d = a.descriptor().context("Unknown account")?;
    let id = d.id.as_str();
    let mut root = store.read(id)?;
    if a.refresh_token && expired(id, &root, chrono::Utc::now().timestamp()) {
        refresh(http, store, id, &mut root)?
    }
    let execute = |v: &Value| {
        let token = access(id, v);
        ensure!(!token.is_empty(), "Missing access token");
        match id {
            "codex" => codex::run(http, d, token, tokens(id, v), warm.is_some()),
            "claude" => claude::run(http, d, token, tokens(id, v), warm.is_some()),
            "antigravity" => antigravity::run(http, d, token, warm),
            _ => anyhow::bail!("Unknown account"),
        }
    };
    match execute(&root) {
        Err(e)
            if a.refresh_token
                && matches!(
                    e.downcast_ref::<ureq::Error>(),
                    Some(ureq::Error::StatusCode(401 | 403))
                ) =>
        {
            refresh(http, store, id, &mut root)?;
            execute(&root)
        }
        result => result,
    }
}
fn tier(s: &str, values: &[&str]) -> String {
    let value = s.to_lowercase();
    title(
        values
            .iter()
            .copied()
            .find(|v| value.contains(v))
            .unwrap_or(&value),
    )
}
