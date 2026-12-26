use std::sync::LazyLock;
#[cfg(windows)]
fn installed() -> Option<String> {
    winreg::RegKey::predef(winreg::enums::HKEY_CURRENT_USER)
        .open_subkey(r"Software\Google\Chrome\BLBeacon")
        .ok()?
        .get_value("version")
        .ok()
}
#[cfg(target_os = "linux")]
fn installed() -> Option<String> {
    [
        "/usr/bin/google-chrome-stable",
        "/usr/bin/google-chrome",
        "/opt/google/chrome/google-chrome",
    ]
    .iter()
    .find_map(|path| {
        let output = std::process::Command::new(path)
            .arg("--version")
            .output()
            .ok()?;
        Some(
            String::from_utf8(output.stdout)
                .ok()?
                .split_whitespace()
                .last()?
                .into(),
        )
    })
}
#[cfg(target_os = "macos")]
fn installed() -> Option<String> {
    let output = std::process::Command::new("/usr/bin/defaults")
        .args([
            "read",
            "/Applications/Google Chrome.app/Contents/Info",
            "CFBundleShortVersionString",
        ])
        .output()
        .ok()?;
    String::from_utf8(output.stdout).ok()
}
pub fn chrome(os: &str, version: Option<&str>) -> String {
    let major = version
        .and_then(|s| s.trim().split('.').next()?.parse::<u16>().ok())
        .filter(|v| *v >= 100)
        .unwrap_or(159);
    let platform = match os {
        "windows" => "Windows NT 10.0; Win64; x64",
        "macos" => "Macintosh; Intel Mac OS X 10_15_7",
        _ => "X11; Linux x86_64",
    };
    format!(
        "Mozilla/5.0 ({platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/{major}.0.0.0 Safari/537.36"
    )
}
pub static USER_AGENT: LazyLock<String> =
    LazyLock::new(|| chrome(std::env::consts::OS, installed().as_deref()));
