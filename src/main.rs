#![cfg_attr(all(windows, not(test)), windows_subsystem = "windows")]
mod app;
mod assets;
mod foundation;
mod logging;
mod net;
mod notifications;
mod providers;
mod state;
mod telemetry;
mod tray;
mod ui;
mod updates;
mod usage;
mod warmup;
fn main() -> anyhow::Result<()> {
    app::run()
}
#[cfg(test)]
#[path = "../tests/mod.rs"]
mod tests;
