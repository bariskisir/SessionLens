# Verification map

The migration baseline is commit `353d8708`. The Electron checks covered 68 Vitest examples plus type checking, lint and formatting. The Rust tests run from `src/main.rs` to exercise the production modules and private GPUI lifecycle code.

| Previous suite | Native coverage |
| --- | --- |
| Providers | `tests/api_keys.rs` exercises 21 separate modules with fixtures, invalid data, HTTP status failures and timeout errors. |
| AntigravityModelMatcher and AntigravityProvider | `tests/oauth.rs`, `tests/batch.rs` and `tests/services.rs` cover pool IDs, explicit models, timestamps, tiers, shared discovery, thinking retries and transport errors. |
| CodexAndClaudeWarmup | `tests/oauth.rs` checks model visibility, reasoning effort, catalog order, credentials expiry and quota formats. |
| WindowWarmupService | `tests/behavior.rs` and `tests/batch.rs` cover first observation, opt-out, transient readings, independent buckets, confirmation and retries. |
| UsageAggregator and UsageScheduler | `tests/services.rs`, `tests/batch.rs` and `tests/behavior.rs` cover ordering, timeouts, cancellation, manual refresh, interval changes and delayed confirmation. |
| NotificationService and ThresholdTracker | `tests/network.rs`, `tests/services.rs` and `tests/behavior.rs` check tracking, threshold hysteresis, native test delivery through a fake sink and remote payloads. |
| SettingsSchema and SettingsStore | `tests/settings.rs` and `tests/services.rs` cover first install, automatic reuse, JSON migration and validation, temporary writes, malformed input and credentials. |
| TooltipWindowAndTray and WindowsTrayTooltipSuppressor | `tests/desktop.rs`, `tests/popup.rs`, `tests/services.rs` and `tests/visual.rs` cover geometry, theme, live changes, an empty snapshot, placement, menu fallback, bars and rendered images. No native text tooltip is registered. |
| Renderer | `tests/settings.rs` and `tests/interactions.rs` check locale keys and placeholders, GPUI controls, input, filters, ordering, keyboard navigation and action delivery. The renderer origin, preload and IPC channel tests are obsolete after removing the web renderer. |
| DesktopShell | `tests/services.rs`, `tests/network.rs` and `tests/desktop.rs` check startup flags, instance locking, working areas, logs, telemetry, installer checks, HTTP and User-Agent. Native toast registration replaces Electron's COM activator repair. |

## Desktop checks

Run the visual commands from README in a Windows desktop session. Reference files in `tests/reference` use synthetic values from the previous HTML tooltip. The comparison checks panel size, aspect ratio, mean per-channel difference and weekly bar coverage. Device pixel scaling and transparent native window margins are normalized. Text rasterization can differ. The six section renders must be distinct.

The Windows memory scenario samples the same process on launch, during hover, after hover, while settings are open and after two open/close cycles. Wait for the process to exit before reading `target/memory.csv`. Desktop measurements are diagnostic, with no absolute memory threshold asserted across graphics drivers.

## Remaining platform checks

Exercise native tray hover, notification delivery, DPI changes across monitors, login registration and signed installer upgrades on each intended OS. Real provider sessions and account refresh require separate opt-in checks. Mock tests never send messages to remote recipients or run downloaded software. Package workflows are separate from verification.
