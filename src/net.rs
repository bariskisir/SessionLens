pub mod user_agent;
use anyhow::{Result, ensure};
use serde_json::Value;
use std::time::Duration;

#[derive(Clone, PartialEq)]
pub struct Request {
    pub url: String,
    pub headers: Vec<(String, String)>,
    pub body: Option<String>,
}
impl Request {
    pub fn get(url: &str) -> Self {
        Self {
            url: url.into(),
            headers: vec![],
            body: None,
        }
    }
    pub fn header(mut self, k: &str, v: &str) -> Self {
        if k.eq_ignore_ascii_case("User-Agent") {
            return self;
        }
        self.headers.push((k.into(), v.into()));
        self
    }
    pub fn bearer(self, key: &str) -> Self {
        self.header("Authorization", &format!("Bearer {key}"))
    }
    pub fn json(mut self, body: Value) -> Self {
        self.body = Some(body.to_string());
        self.header("Content-Type", "application/json")
    }
    pub fn form(mut self, values: &[(&str, &str)]) -> Self {
        self.body = Some(
            url::form_urlencoded::Serializer::new(String::new())
                .extend_pairs(values)
                .finish(),
        );
        self.header("Content-Type", "application/x-www-form-urlencoded")
    }
}
pub trait Http: Sync {
    fn send(&self, r: Request) -> Result<Value>;
}

#[derive(Clone, Default)]
pub struct Cycle(std::sync::Arc<std::sync::atomic::AtomicBool>);
impl Cycle {
    pub fn cancel(&self) {
        self.0.store(true, std::sync::atomic::Ordering::Release);
    }
    pub fn cancelled(&self) -> bool {
        self.0.load(std::sync::atomic::Ordering::Acquire)
    }
}
impl Http for Cycle {
    fn send(&self, r: Request) -> Result<Value> {
        ensure!(!self.cancelled(), "Cancelled cycle");
        Network.send(r)
    }
}
pub struct Network;
impl Http for Network {
    fn send(&self, r: Request) -> Result<Value> {
        ensure!(
            r.url.starts_with("https://") || cfg!(test) && r.url.starts_with("http://127.0.0.1:"),
            "Invalid protocol"
        );
        let agent = ureq::Agent::config_builder()
            .timeout_global(Some(Duration::from_secs(30)))
            .max_redirects(0)
            .user_agent(user_agent::USER_AGENT.as_str())
            .build()
            .new_agent();
        let mut response = if let Some(body) = r.body {
            let mut req = agent.post(&r.url);
            for (k, v) in r.headers {
                req = req.header(k, v)
            }
            req.send(body.as_bytes())?
        } else {
            let mut req = agent.get(&r.url);
            for (k, v) in r.headers {
                req = req.header(k, v)
            }
            req.call()?
        };
        ensure!(response.status().is_success(), "Bad response");
        let bytes = response
            .body_mut()
            .with_config()
            .limit(8 * 1024 * 1024)
            .read_to_vec()?;
        if bytes.is_empty() || bytes.starts_with(b"event:") || bytes.starts_with(b"data:") {
            return Ok(Value::Null);
        }
        Ok(serde_json::from_slice(&bytes)?)
    }
}
