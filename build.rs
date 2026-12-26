use std::{env, fs, path::PathBuf, process::Command};

// Session Lens 1.6.2 shipped a native OAuth client. Keep the same client for
// its existing refresh tokens without copying its secret into tracked files.
const CLIENT_SOURCE: &str = concat!(
    "353d8708ab33dd431555cd84c49f8110a260efef:",
    "src/main/providers/oauth/antigravity/AntigravityClient.ts"
);

fn main() {
    println!("cargo:rerun-if-changed=build.rs");
    let output = Command::new("git")
        .args(["--no-replace-objects", "cat-file", "blob", CLIENT_SOURCE])
        .env("GIT_NO_LAZY_FETCH", "1")
        .output()
        .expect("Git is required to build the Session Lens OAuth client");
    assert!(
        output.status.success(),
        "Build from a full Session Lens checkout containing revision 353d8708"
    );
    let source = std::str::from_utf8(&output.stdout).expect("Invalid client source");
    let secret = source
        .lines()
        .find_map(|line| line.strip_prefix("const OAUTH_CLIENT_SECRET = '"))
        .and_then(|s| s.strip_suffix('\''))
        .filter(|s| !s.is_empty())
        .expect("Missing native OAuth client in the pinned revision");
    let out = PathBuf::from(env::var_os("OUT_DIR").expect("Cargo output directory"));
    fs::write(out.join("antigravity-client"), secret).expect("Cannot prepare OAuth client");
}
