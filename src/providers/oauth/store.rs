use super::*;
use std::path::PathBuf;
const TARGET: &str = "gemini:antigravity";
fn path(id: &str) -> Result<PathBuf> {
    let home = directories::BaseDirs::new().context("Missing home")?;
    Ok(home.home_dir().join(match id {
        "codex" => ".codex/auth.json",
        "claude" => ".claude/.credentials.json",
        _ => anyhow::bail!("Unknown account"),
    }))
}
pub(super) struct External;
impl SessionStore for External {
    fn read(&self, id: &str) -> Result<Value> {
        let bytes = if id == "antigravity" {
            external(None)?
        } else {
            std::fs::read(path(id)?)?
        };
        Ok(serde_json::from_slice(&bytes)?)
    }
    fn write(&self, id: &str, v: &Value) -> Result<()> {
        if id == "antigravity" {
            external(Some(&serde_json::to_vec(v)?))?;
            return Ok(());
        }
        crate::foundation::save(&path(id)?, v)
    }
}
#[cfg(any(windows, target_os = "macos"))]
fn external(update: Option<&[u8]>) -> Result<Vec<u8>> {
    #[cfg(windows)]
    let entry = keyring::Entry::new_with_target(TARGET, TARGET, "antigravity")?;
    #[cfg(target_os = "macos")]
    let entry = keyring::Entry::new(TARGET, "antigravity")?;
    if let Some(data) = update {
        entry.set_secret(data)?;
        return Ok(vec![]);
    }
    let mut data = entry.get_secret()?;
    if data.starts_with(&[255, 254]) {
        let words = data[2..]
            .as_chunks::<2>()
            .0
            .iter()
            .map(|s| u16::from_le_bytes([s[0], s[1]]))
            .collect::<Vec<_>>();
        return Ok(String::from_utf16(&words)?
            .trim_end_matches('\0')
            .as_bytes()
            .to_vec());
    }
    while data.last() == Some(&0) {
        data.pop();
    }
    Ok(data)
}
#[cfg(target_os = "linux")]
fn external(update: Option<&[u8]>) -> Result<Vec<u8>> {
    use std::{
        io::Write,
        process::{Command, Stdio},
    };
    let mut cmd = Command::new("secret-tool");
    if update.is_some() {
        cmd.args(["store", "--label=gemini:antigravity"]);
    } else {
        cmd.arg("lookup");
    }
    let mut process = cmd
        .args(["application", "antigravity", "target", TARGET])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .spawn()?;
    if let Some(data) = update {
        process.stdin.take().context("No input")?.write_all(data)?;
    }
    let out = process.wait_with_output()?;
    ensure!(out.status.success(), "No session");
    Ok(out.stdout)
}
