# Session Lens repository guidelines

Use English in code, tests and documentation. Keep the Rust 2024 application independent of the ignored local Electron archive under `old/`. Preserve the single executable and the versions in `Cargo.lock` and `rust-toolchain.toml`.

## Module boundaries

- `src/foundation/` owns settings, validation, atomic writes, paths and translation lookup.
- `src/app/` owns startup, desktop events, OS integration, GPUI window lifetime and diagnostics.
- `src/ui/` contains the six settings sections, shared controls and input handling. Keep HTTP and persistence outside render methods.
- `src/tray/` owns the native menu, icon pixels and GPUI tooltip. Compare appearance against the synthetic Electron references.
- `src/providers/` contains one file per provider under `api_key/` or `oauth/`. Register providers in the matching module and `assets/providers.json`. Use capabilities for UI and warm-up behavior.
- `src/net.rs` owns the common transport. Keep User-Agent selection centralized. Use the Http trait for fixtures.
- `src/state.rs`, `usage.rs`, `warmup.rs` and `notifications.rs` coordinate refresh, confirmation, deduplication and delivery.
- Keep logging, updates and telemetry independent. Never log user credentials, raw requests or provider responses.

## Changes and checks

Prefer small cohesive files and explicit types. Preserve unknown settings when safe, reject unsupported revisions and keep manual keys in the existing JSON file. External sessions remain with their original tools. Add user-facing messages to all ten files in `locales/`. Label macOS and Linux Beta.

The test tree is compiled from `src/main.rs`. Register test modules in `tests/mod.rs` or in their owning module when private GPUI state is needed. Use temporary data paths, synthetic credentials, fake HTTP or loopback only. Use `--demo` for interactive development.

Run `cargo fmt --check`, `cargo clippy --locked --all-targets --no-deps -- -D warnings`, `cargo test --locked`, `cargo build --locked` and `git diff --check`. See README for the separate visual tests. Do not commit secrets, user settings, local captures or `old/`. Only build installers or publish releases when explicitly requested.
