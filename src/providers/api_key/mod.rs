use crate::{
    net::{Http, Request},
    providers::{Card, Descriptor, Metric, core::*},
};
use anyhow::{Context, Result, ensure};
use serde_json::{Value, json};
mod alibaba;
mod chutes;
mod codebuff;
mod commandcode;
mod copilot;
mod crof;
mod deepgram;
mod deepseek;
mod elevenlabs;
mod kilo;
mod minimax;
mod moonshot;
mod openai;
mod openrouter;
mod poe;
mod refuseless;
mod synthetic;
mod venice;
mod warp;
mod zai;
mod zenmux;
pub fn query(client: &dyn Http, d: &Descriptor, key: &str) -> Result<Card> {
    match d.id.as_str() {
        "deepseek" => deepseek::query(client, d, key),
        "openrouter" => openrouter::query(client, d, key),
        "moonshot" => moonshot::query(client, d, key),
        "openai" => openai::query(client, d, key),
        "poe" => poe::query(client, d, key),
        "refuseless" => refuseless::query(client, d, key),
        "deepgram" => deepgram::query(client, d, key),
        "commandcode" => commandcode::query(client, d, key),
        "copilot" => copilot::query(client, d, key),
        "warp" => warp::query(client, d, key),
        "synthetic" => synthetic::query(client, d, key),
        "chutes" => chutes::query(client, d, key),
        "zai" => zai::query(client, d, key),
        "elevenlabs" => elevenlabs::query(client, d, key),
        "alibaba" => alibaba::query(client, d, key),
        "minimax" => minimax::query(client, d, key),
        "kilo" => kilo::query(client, d, key),
        "codebuff" => codebuff::query(client, d, key),
        "venice" => venice::query(client, d, key),
        "zenmux" => zenmux::query(client, d, key),
        "crof" => crof::query(client, d, key),
        _ => anyhow::bail!("Unknown provider"),
    }
}
