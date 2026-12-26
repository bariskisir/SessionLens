# Rust release notes

This source tree replaces the Electron runtime with a Rust 2024 and GPUI desktop app. The application version remains 1.6.2 pending a release decision. No package is published by the migration.

- Windows is the primary platform. The updater selects a matching x64 or ARM64 setup file, checks its origin, size and supplied SHA-256 digest, then uses the previous silent restart arguments.
- Linux **Beta** targets x64 and experimental ARM64 AppImage. It uses the tray menu where hover events are unavailable. X11 window placement and notification support depend on the desktop environment.
- macOS **Beta** targets Apple Silicon and Intel DMG. The package recipe uses an ad hoc signature. Distribution signing and notarization are separate release steps.
- Linux **Beta** and macOS **Beta** open GitHub Releases for updates.
- The manual package workflow produces build artifacts only. The standard checks run separately on Windows, Linux and macOS.

Close the previous app before launching this version against the same settings. Existing users keep the same data folder, JSON credentials and provider order. Unknown newer settings revisions and malformed JSON remain untouched. The old project is available locally under `old/` and in Git history at `353d8708`.
