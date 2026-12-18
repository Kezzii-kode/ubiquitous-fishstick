# Sonora — Project Status

Last updated: 2026-12-17 (session 1, continued)

Sonora has two targets sharing one pure-TypeScript core:
- **Desktop (Electron)**: foundation only. No renderer or UI yet. Not launched.
- **Android (Expo / React Native)**: app code complete in `mobile/`. Not run on a device. See `MOBILE_STATUS.md`.

## Origin
No prior Sonora code existed (user chose "Start new"). Liner (https://github.com/tryliner/desktop) was reviewed via its README only; its LICENSE was NOT read in full. Liner is source-available, non-commercial, and forbids extracting its core algorithms. Sonora contains no Liner code or assets.

## Build status
- `npx vitest run`: 155/155 passing (playback 21, lyrics 35, constellation 80, native queue 19)
- Root `tsc` (renderer + electron configs): clean (as of session 1; re-run before release)
- `mobile`: `tsc --noEmit` clean, `expo export` (Hermes bundle) OK, `expo prebuild` OK
- `vite build` (desktop): NOT RUN, no `src/main.tsx` yet
- Electron launch / Windows installer: NOT TESTED / NOT BUILT
- Android APK: NOT BUILT (no Android SDK or Google Maven access in the dev container). GitHub Actions workflow is ready.
- Nothing has been run on a device.

## Implemented in the shared core (unit-tested)
- Provider capability registry (Spotify visual sync prohibited, SoundCloud/YouTube unverified)
- PlayQueue, PlaybackClock, desktop PlaybackEngine, mobile QueuePlayer
- Lyrics: plain / LRC / enhanced LRC parsers, honest sync levels, estimated timing (labelled), timeline, corrections, matcher, cache service, LRCLIB provider (mock HTTP only)
- Constellation: scenes, edges, 8 layouts, collision resolution, locked nodes, visual styling

## Missing
- Desktop: renderer entry, UI shell, local audio backend, library, studio, overlay, installer
- Both: Spotify / SoundCloud / YouTube providers, audio-reactive effects, tag reading, the desktop 9th layout (mobile has 8)
- Verification of anything on real hardware
