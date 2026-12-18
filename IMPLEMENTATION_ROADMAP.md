# Implementation Roadmap

Statuses: NOT STARTED · IN PROGRESS · IMPLEMENTED · TESTED · VERIFIED · BLOCKED
VERIFIED requires real end-to-end verification. Nothing is VERIFIED yet.
Mobile items are tracked in `MOBILE_ROADMAP.md`.

## Phase 1 — Audit
- Greenfield audit, Liner README review: IMPLEMENTED (Liner LICENSE not fully read: open item)

## Phase 2 — Foundation
- Project config (TS strict, Vite, vitest, electron-builder config): IMPLEMENTED
- Secure Electron main/preload/IPC: IMPLEMENTED (not launched)
- Renderer entry (`src/main.tsx`), router, app shell, sidebar, design tokens: NOT STARTED
- Error boundaries: NOT STARTED
- Settings store and persistence: NOT STARTED
- Database (SQLite vs IndexedDB decision): NOT STARTED

## Phase 3 — Player
- Provider types + capability registry: TESTED
- PlayQueue: TESTED
- PlaybackClock: TESTED
- PlaybackEngine: TESTED
- Local audio backend (HTMLAudioElement + Web Audio analyser): NOT STARTED
- Player bar, queue panel UI: NOT STARTED

## Phase 4 — Providers
- Spotify (OAuth PKCE, metadata, search, playlists, state/controls; NO visual sync): NOT STARTED
- SoundCloud (OAuth 2.1 PKCE, search, widget playback; verify terms first): NOT STARTED
- YouTube Music investigation: NOT STARTED
- Cross-provider matching / dedupe: NOT STARTED

## Phase 5 — Lyrics
- LRC / enhanced LRC / plain parsers with honest sync-level tagging: TESTED
- Lyricsfile or other word/syllable format: NOT STARTED
- LRCLIB provider: TESTED with mock HTTP only (live API and terms NOT checked)
- Match-confidence scorer, ranking, cache: TESTED; manual replace UI: IMPLEMENTED on mobile only

## Phase 6 — Constellation engine
- Node/connection model, scenes, word states: TESTED
- Layouts (8 implemented in the shared core, 9th desktop layout NOT STARTED), collision avoidance, locking: TESTED
- Canvas/WebGL renderer: NOT STARTED on desktop. Skia renderer on mobile: IMPLEMENTED, not run on a device

## Phase 7 — Synchronization
- Lyrics timeline + PlaybackClock (seek/pause/drift): TESTED

## Phase 8 — Customization
- Mobile studio, presets, node drag/lock, timing offset, edge glow: IMPLEMENTED (not run on a device). Desktop: NOT STARTED

## Phase 9 — Extras
- Overlay, shortcuts, local library, history, tray, media keys, audio settings, accessibility: NOT STARTED

## Phase 10–12 — Optimize, validate, deliver
- Performance work, full test suites, Windows installer + portable build, docs: NOT STARTED
