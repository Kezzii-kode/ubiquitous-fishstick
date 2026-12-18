# Sonora Mobile — Development Log

## Session 1 (continued) — 2026-12-17

### Context
Task received: convert Sonora to a real Android app. No Sonora project existed, so the shared core was built first.

### Work done
1. Extracted/wrote the shared pure-TS core: lyrics (parse, estimate, timeline, corrections, match, service, LRCLIB), constellation (types, rng, graph, layout, visual) and `nativeQueue.ts`. Added 134 tests (155 total).
2. Created `mobile/` with Expo 58 / RN 0.88. Versions were taken from `expo/bundledNativeModules.json` rather than guessed.
3. Built the app: state stores, local scanner, playlist adapter over `expo-audio`, lyrics hook, Skia constellation renderer and controls, all screens, navigation shell.
4. Ran `expo prebuild` and inspected the generated manifest. Added a runtime `POST_NOTIFICATIONS` request after noticing nothing asked for it.
5. Added `.github/workflows/android.yml` and `mobile/.gitignore`.

### Decisions
- **Player library**: `expo-audio` AudioPlaylist. `react-native-track-player` 4.1.2 is a legacy native module with no codegen, risky on RN 0.88. `@rntp/player` 5.x is free only for non-commercial use.
- **Queue ownership**: Sonora's `PlayQueue` owns order; the native playlist mirrors it with incremental edits. Lock-screen next and auto-advance come back as `trackChanged` events.
- **Scenes**: a phone cannot show a whole song legibly, so lyrics are split into scenes of roughly 28–40 words.
- **Timing honesty**: a word tag inside a word counts as syllable timing; evenly spread timing is marked `estimated` and only used when the user opts in.
- **Edge glow / sparks** react to lyric timing, not audio. Audio-reactive visuals were not attempted.
- **Spotify**: playback and visual sync are not implemented; policy forbids audio-driven visuals.
- Core has zero third-party imports so desktop and mobile share it. Mobile resolves it via Metro `extraNodeModules` and tsconfig `paths`.
- `android/` is generated (Expo continuous native generation) and git-ignored.

### Problems found and fixed
- TypeScript 7 removed `baseUrl`: removed from `mobile/tsconfig.json`.
- RN 0.88 has no `StyleSheet.absoluteFillObject`; list header/empty props reject `null`.
- `expo-media-library` root-level legacy functions throw in SDK 58; imported from `expo-media-library/legacy`.
- Importing the whole icon set bundled 19 fonts; now imports `@expo/vector-icons/Ionicons` only (bundle 3.8 MB to 3.5 MB).
- Matcher flaws caught by reading, before tests: a "with…" strip rule emptied "With or Without You", and bracket stripping would have merged "(Part 1)" and "(Part 2)".
- Missing runtime notification permission (found while reading the generated manifest).
- Removed a dead "high contrast" setting rather than ship a control that does nothing.

### Not possible here
No Android SDK; dl.google.com, maven.google.com, repo.maven.apache.org and services.gradle.org are blocked, so Gradle cannot resolve dependencies. No emulator or device.
