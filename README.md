# Session Lens

Session Lens tracks AI usage windows and balances from the system tray. The app uses Rust 2024 and GPUI. It ships as a native executable with embedded translations and provider icons.

| Platform | Package targets | Tray behavior |
| --- | --- | --- |
| Windows | x64 and ARM64 setup executables | Hover for usage. Click for settings. |
| Linux **Beta** | x64 and experimental ARM64 AppImage | Click or select Usage from the tray menu. Requires a StatusNotifier host and X11 or XWayland. |
| macOS **Beta** | Apple Silicon and Intel DMG | Hover for usage. Click for settings. |

The [releases page](https://github.com/bariskisir/SessionLens/releases) lists published builds. See the [migration notes](docs/MIGRATION.md) for the status of the Rust build.

## Getting started

Install rustup and the native build tools for your platform. Windows uses the MSVC toolchain, the Windows SDK and Visual Studio C++ build tools. macOS requires Xcode and the Metal toolchain. Linux packages are listed in [CI](.github/workflows/ci.yml). Rustup reads the pinned toolchain from `rust-toolchain.toml`.

```sh
cargo run --locked -- --demo
cargo run --locked -- --show
cargo build --release --locked
```

`--demo` uses synthetic usage, leaves settings untouched and skips network requests. `--show` opens the real settings window even if startup is minimized. `--hidden` launches in the tray. Starting a second normal instance reveals the existing window. An unavailable tray falls back to the settings window.

Press Ctrl or Command with 1 through 6 to change sections, with + or - to zoom and with 0 to reset zoom. F5 refreshes usage. Click a number to type a value and press Enter. Drag providers with search and filters cleared. Use manual tray mode to choose, order and weight bars.

## Accounts and settings

Session Lens recognizes 21 API key providers and three existing OAuth sessions. The [catalog](assets/providers.json) lists names, environment variables and capabilities. Manual keys take priority over environment variables. Each provider has its own [source file](src/providers).

The first launch checks for existing settings and only probes configured accounts if the file is missing. Session Lens reads and updates the same revision 4 JSON document as the previous app.

| Platform | Settings path |
| --- | --- |
| Windows | `%APPDATA%\Session Lens\Data\settings.json` |
| Linux Beta | `$XDG_CONFIG_HOME/Session Lens/Data/settings.json` or `~/.config/Session Lens/Data/settings.json` |
| macOS Beta | `~/Library/Application Support/Session Lens/Data/settings.json` |

**Manually entered API keys, Telegram bot tokens and Discord webhook URLs are stored as plain text.** Keep the data directory private. Environment values stay in the environment. Codex and Claude use their own session files.

Sign in through Antigravity as usual. Session Lens reads the existing `gemini:antigravity` session from Windows Credential Manager, macOS Keychain or Linux Secret Service (via `secret-tool`). When token refresh is enabled, it renews the session there automatically. No API key or environment variable is needed for Antigravity.

For source builds, use a full Git checkout containing revision `353d8708`. Cargo reads the original desktop OAuth client configuration at build time. The resulting executable runs independently of Git and the archive.

Automatic session starts send a small model request after an eligible reset and can consume quota. Disable this for each supported account in Providers. Alerts can use native notifications, Telegram and Discord. System settings include startup update checks, logging and optional startup telemetry. The startup event contains an installation ID, version, platform and locale. The old defaults enable telemetry and update checks.

All application HTTP requests use the [reduced Chrome desktop User-Agent format](https://www.chromium.org/updates/ua-reduction/). The app reads Chrome's major version once per process and falls back to 159 if unavailable. This setting only changes the HTTP User-Agent header.

## Verification

```sh
cargo fmt --check
cargo clippy --locked --all-targets --no-deps -- -D warnings
cargo test --locked
cargo build --locked
git diff --check
```

On Windows, run the following checks from a desktop session using synthetic data.

```sh
cargo run --locked --features visual-tests -- --capture
cargo test --locked --features visual-tests
cargo run --release --locked -- --measure-memory
```

Screenshots go to `target/visual-tests`. The memory scenario writes `target/memory.csv`. Its columns distinguish private resident memory, total working set including shared pages, and committed private memory. The private resident counter uses Windows 11 process counters. Actual usage depends on display scaling, graphics drivers, active accounts and network requests.

See [Windows memory measurements](docs/MEMORY.md), [test coverage](docs/TESTING.md) and [repository conventions](AGENTS.md).
