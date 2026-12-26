use serde::Deserialize;
use std::sync::LazyLock;
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Descriptor {
    pub id: String,
    pub name: String,
    pub auth_kind: String,
    pub credential_env_var: Option<String>,
    pub icon_key: Option<String>,
    pub capabilities: Capabilities,
}
#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Capabilities {
    pub bar_provider: bool,
    pub warm_window: bool,
}
pub fn catalog() -> &'static [Descriptor] {
    static CATALOG: LazyLock<Vec<Descriptor>> = LazyLock::new(|| {
        serde_json::from_str(include_str!("../../assets/providers.json"))
            .expect("Invalid provider catalog")
    });
    &CATALOG
}
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Card {
    pub id: String,
    pub name: String,
    pub plan: String,
    pub notice: String,
    pub balance: String,
    pub metrics: Vec<Metric>,
}
#[derive(Clone, Default, Debug, PartialEq)]
pub struct Metric {
    pub label: String,
    pub sub: String,
    pub used: f64,
    pub reset: Option<i64>,
    pub detail: String,
    pub bucket: String,
    pub target: String,
    pub models: Vec<String>,
}
impl Metric {
    pub fn new(label: &str, used: f64, reset: Option<i64>) -> Self {
        Self {
            label: label.into(),
            used: used.clamp(0., 100.),
            reset,
            bucket: label.into(),
            ..Self::default()
        }
    }
}
impl Card {
    pub fn new(d: &Descriptor) -> Self {
        Self {
            id: d.id.clone(),
            name: d.name.clone(),
            ..Self::default()
        }
    }
    pub fn add(&mut self, label: &str, used: f64, reset: Option<i64>) {
        self.metrics.push(Metric::new(label, used, reset))
    }
}

pub mod api_key;
pub mod core;

pub mod oauth;
