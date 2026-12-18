# Development Log

## Session 1 — 2026-12-16/17
- Workspace was empty; no GitHub linked; user chose to start new.
- Reviewed Liner README (WebFetch). Key facts: Electron + TypeScript + Vite + Tailwind + pnpm, Feature-Sliced Design, official Liner API backend plus YouTube fallback, restrictive source-available license.
- Created project: package.json, tsconfig.json, tsconfig.electron.json, vite.config.ts, index.html (strict CSP), .env.example, .gitignore.
- Installed dependencies with `ELECTRON_SKIP_BINARY_DOWNLOAD=1` (react, vite, vitest, typescript, electron, electron-builder).
- Added electron/main.ts, preload.ts, ipc.ts; src/shared/bridge.ts.
- Added src/core/providers/{types,capabilities}.ts and src/core/playback/{queue,clock,engine}.ts.
- Added tests/helpers.ts and tests/playback.test.ts.

### Decisions
- Capabilities are declared statically and gate behavior: the engine refuses Spotify playback in-app; `canUseConstellation` is true only for local.
- Playback clock is separate from the engine so the timing engine and renderer can read it from requestAnimationFrame without UI timers.
- Sandboxed preload cannot import local modules, so channel names are duplicated in preload.ts and ipc.ts (comment says keep in sync).

### Problems
- One test expectation was wrong (`previous()` twice); fixed the test, engine was correct.
- Auto-mode classifier once refused to review a Bash call; the identical retry ran fine.

## Session 1 (continued) — Android port
Added the shared lyrics and constellation core (+134 tests, 155 total), the Expo app in `mobile/`, a GitHub Actions APK workflow and the MOBILE_* docs. Details and decisions are in `MOBILE_DEVELOPMENT_LOG.md`. No Android SDK was available, so no APK was built and nothing ran on a device.
