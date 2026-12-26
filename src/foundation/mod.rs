mod settings;
use anyhow::Result;
use serde_json::Value;
pub use settings::*;
use std::{
    fs,
    io::Write,
    path::{Path, PathBuf},
    sync::LazyLock,
};

pub const NAME: &str = "Session Lens";
pub const VERSION: &str = env!("CARGO_PKG_VERSION");
pub const REPO: &str = "https://github.com/bariskisir/SessionLens";
pub fn root() -> PathBuf {
    if let Some(dir) = std::env::var_os("SESSION_LENS_HOME") {
        return dir.into();
    }
    directories::BaseDirs::new()
        .map(|d| d.config_dir().join(NAME))
        .unwrap_or_else(|| PathBuf::from(NAME))
}
pub fn data(file: &str) -> PathBuf {
    root().join("Data").join(file)
}
pub fn save(path: &Path, value: &impl serde::Serialize) -> Result<()> {
    let dir = path.parent().ok_or_else(|| anyhow::anyhow!("No parent"))?;
    fs::create_dir_all(dir)?;
    let mut out = tempfile::NamedTempFile::new_in(dir)?;
    serde_json::to_writer_pretty(&mut out, value)?;
    out.flush()?;
    out.as_file().sync_all()?;
    out.persist(path)?;
    Ok(())
}
pub const LOCALES: [&str; 10] = ["en", "tr", "de", "fr", "pt", "zh", "es", "ru", "ja", "ko"];
macro_rules! languages {
    ($($name:literal),*) => {
        [$(serde_json::from_str(include_str!(concat!("../../locales/", $name, ".json")))
            .expect("Invalid embedded translation")),*]
    }
}
pub static TEXT: LazyLock<[Value; 10]> =
    LazyLock::new(|| languages!("en", "tr", "de", "fr", "pt", "zh", "es", "ru", "ja", "ko"));
pub fn translate(locale: &str, key: &str) -> String {
    let index = LOCALES.iter().position(|v| *v == locale).unwrap_or(0);
    let path = format!("/{}", key.replace('.', "/"));
    TEXT[index]
        .pointer(&path)
        .and_then(Value::as_str)
        .unwrap_or(key)
        .to_owned()
}
pub fn dark(theme: &str) -> bool {
    match theme {
        "light" => false,
        "dark" => true,
        _ => matches!(dark_light::detect(), Ok(dark_light::Mode::Dark)),
    }
}
