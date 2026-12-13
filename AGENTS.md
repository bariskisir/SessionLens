# Repository Guidelines

## Architecture Overview

Session Lens is an Electron + React + TypeScript desktop application organized into independent, capability-driven modules:

- `src/shared/` holds pure serializable contracts (`types.ts`, `constants.ts`, `defaults.ts`, `ipc.ts`, `appInfo.ts`) and the single-source provider catalog (`providers.ts`).
- `src/main/` owns desktop lifecycle (`app/`), shared HTTP via Electron `net.fetch` (`net/`), validated settings persistence (`settings/`), logging (`logging/`), window state and security (`window/`), system tray icon and live-updating hover tooltip (`tray/`), threshold/reset notifications (`notifications/`), capability-driven multi-bucket warm-up (`warmup/`), usage aggregation and scheduling (`usage/`), GitHub Releases updater (`updates/`), startup telemetry (`telemetry/`), IPC boundary (`ipc/`), and self-contained providers (`providers/core/`, `providers/oauth/`, `providers/apiKey/`, `providers/registry.ts`).
- `src/preload/index.ts` exposes the sandboxed `window.app` bridge matching `SessionLensApi`.
- `src/renderer/src/` contains the React UI using `useSyncExternalStore` (`state/`), compile-time typed i18n across 10 locales (`i18n/`), lightweight desktop UI primitives (`ui/`), window chrome (`layout/`), and settings views (`features/settings/`).
- `src/renderer/public/tray-tooltip/` is a dependency-free HTML/CSS/JS popup rendered inside the hover tooltip window.
- `tests/` mirrors main, shared, provider, tray, warm-up, and renderer units using Vitest.

## Commands

Use Node 24 or later.

- `npm run dev` starts Vite and Electron in development mode.
- `npm run build` runs TypeScript checks and builds `out/`.
- `npm run typecheck` checks both `tsconfig.node.json` and `tsconfig.web.json`.
- `npm run lint` runs Biome across `src`, `tests`, and Vite/Vitest configs.
- `npm run format` / `npm run format:check` runs Prettier.
- `npm test` runs Vitest once; `npm run test:watch` runs in watch mode.

Avoid `package*` and `release` scripts unless building installer artifacts is explicitly requested.

## Coding Conventions

- Two-space indentation, LF line endings, no semicolons, single quotes, trailing commas, 100-character print width.
- Strict TypeScript (`strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`). Never use `any`; validate external, disk, and IPC inputs as `unknown` (using Zod or explicit type guards).
- Keep code self-documenting through clear naming and small functions; do not add unnecessary file headers, method JSDoc blocks, or narration comments.
- Keep renderer code completely free of direct Node or Electron imports.
- Register every provider once in `src/shared/providers.ts` and `src/main/providers/registry.ts`. Drive UI and service behavior from provider capabilities rather than hardcoding provider IDs.
- Add user-facing strings to every locale under `src/renderer/src/i18n/locales/`.

## Testing & Verification

- Add or update `tests/<Unit>.test.ts` whenever behavior changes, especially for multi-bucket warm-up, live tooltip updates, settings migration, IPC contracts, provider parsing, and threshold tracking.
- Run `npm run typecheck`, `npm run lint`, `npm test`, and `npm run format:check` before completing changes.
- Never commit credentials, tokens, local settings files, or the ignored `old/` archive directory.
