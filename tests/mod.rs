mod antigravity_session;
mod api_keys;
mod behavior;
mod desktop;
mod network;
mod oauth;
mod settings;
use crate::{
    foundation::Settings,
    net::{Http, Request},
    providers::{Card, Descriptor, Metric, catalog},
};
use serde_json::{Value, json};
use std::sync::Mutex;
fn descriptor(id: &str) -> &'static Descriptor {
    catalog().iter().find(|p| p.id == id).unwrap()
}
fn cards(p: f64) -> Vec<Card> {
    let mut c = Card::new(descriptor("codex"));
    c.add("Session", p, Some(1_800_000_000));
    vec![c]
}
struct Mock {
    requests: Mutex<Vec<Request>>,
    reply: Value,
    fail: Option<u16>,
}
impl Mock {
    fn new(reply: Value) -> Self {
        Self {
            requests: Default::default(),
            reply,
            fail: None,
        }
    }
}
impl Http for Mock {
    fn send(&self, r: Request) -> anyhow::Result<Value> {
        self.requests.lock().unwrap().push(r);
        if let Some(status) = self.fail {
            if status == 0 {
                anyhow::bail!("timeout")
            }
            return Err(ureq::Error::StatusCode(status).into());
        }
        Ok(self.reply.clone())
    }
}
mod batch;
mod interactions;
mod services;
#[cfg(feature = "visual-tests")]
mod visual;
