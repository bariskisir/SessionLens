use crate::{
    foundation::{REPO, VERSION, root},
    net::{Http, Network, Request, user_agent::USER_AGENT},
};
use anyhow::{Context, Result, ensure};
use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    io::{Read, Write},
    path::PathBuf,
    time::Duration,
};
#[derive(Clone, Default)]
pub enum Update {
    #[default]
    Idle,
    Checking,
    Current,
    Available(String),
    Downloading(u8),
    Ready(String, PathBuf),
    Failed,
}
pub fn version(v: &Value) -> Result<String> {
    ensure!(
        v["draft"] == false && v["prerelease"] == false,
        "Unpublished release"
    );
    let tag = v["tag_name"]
        .as_str()
        .context("No version")?
        .trim_start_matches('v');
    let parsed = semver::Version::parse(tag)?;
    ensure!(parsed.pre.is_empty(), "Prerelease");
    Ok(tag.into())
}
pub fn installer<'a>(release: &'a Value, ver: &str, arch: &str) -> Result<&'a Value> {
    let name = format!("session-lens-{ver}-windows-{arch}-setup.exe");
    let asset = release["assets"]
        .as_array()
        .context("No assets")?
        .iter()
        .find(|a| a["name"] == name)
        .context("No installer")?;
    let tag = release["tag_name"].as_str().context("No tag")?;
    ensure!(tag == ver || tag == format!("v{ver}"), "Wrong version");
    ensure!(
        asset["browser_download_url"] == format!("{REPO}/releases/download/{tag}/{name}"),
        "Untrusted installer"
    );
    Ok(asset)
}
pub fn verify(asset: &Value, n: u64, digest: &str) -> Result<()> {
    ensure!(
        asset["size"].as_u64() == Some(n) && n > 0,
        "Unexpected size"
    );
    if let Some(hash) = asset["digest"].as_str() {
        ensure!(
            hash.eq_ignore_ascii_case(&format!("sha256:{digest}")),
            "Checksum failed"
        )
    }
    Ok(())
}
pub fn check(mut emit: impl FnMut(Update)) -> Result<Update> {
    let release = Network.send(Request::get(
        "https://api.github.com/repos/bariskisir/SessionLens/releases/latest",
    ))?;
    let ver = version(&release)?;
    if semver::Version::parse(&ver)? <= semver::Version::parse(VERSION)? {
        return Ok(Update::Current);
    }
    if !cfg!(windows) || cfg!(debug_assertions) {
        return Ok(Update::Available(ver));
    }
    let arch = if cfg!(target_arch = "aarch64") {
        "arm64"
    } else {
        "x64"
    };
    let asset = installer(&release, &ver, arch)?;
    let length = asset["size"]
        .as_u64()
        .filter(|x| *x > 0 && *x < 1_000_000_000)
        .context("Invalid size")?;
    let url = asset["browser_download_url"]
        .as_str()
        .context("Invalid asset")?;
    let agent = ureq::Agent::config_builder()
        .timeout_global(Some(Duration::from_secs(600)))
        .user_agent(USER_AGENT.as_str())
        .build()
        .new_agent();
    let mut reader = agent.get(url).call()?.into_body().into_reader();
    let dir = root().join("Updates");
    std::fs::create_dir_all(&dir)?;
    let mut tmp = tempfile::NamedTempFile::new_in(&dir)?;
    let mut hasher = Sha256::new();
    let mut n = 0;
    let mut prev = 0;
    let mut buf = [0; 65536];
    loop {
        let count = reader.read(&mut buf)?;
        if count == 0 {
            break;
        }
        n += count as u64;
        ensure!(n <= length, "Too many bytes");
        hasher.update(&buf[..count]);
        tmp.write_all(&buf[..count])?;
        let p = (100 * n / length) as u8;
        if p != prev {
            emit(Update::Downloading(p));
            prev = p
        }
    }
    let hash = hasher
        .finalize()
        .iter()
        .map(|b| format!("{b:02x}"))
        .collect::<String>();
    verify(asset, n, &hash)?;
    let path = dir.join(asset["name"].as_str().context("Missing name")?);
    tmp.persist(&path)?;
    Ok(Update::Ready(ver, path))
}
pub fn install(path: &std::path::Path) -> Result<()> {
    ensure!(
        cfg!(windows) && path.parent() == Some(root().join("Updates").as_path()),
        "Wrong installer path"
    );
    std::process::Command::new(path)
        .args(["/S", "--updated", "--force-run"])
        .spawn()?;
    Ok(())
}
