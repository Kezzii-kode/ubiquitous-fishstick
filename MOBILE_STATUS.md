# Sonora Mobile — Status

Last updated: 2026-12-17

## One-line summary
A complete Expo / React Native Android app exists in `mobile/` and passes typecheck, unit tests and a Hermes bundle.
**It has never been run on a device or emulator, and no APK has been built.** The build environment has no Android SDK and cannot reach Google's Maven or the Android SDK downloads.

## Origin
The task asked to convert an "existing Sonora project". No Sonora code existed (session 1 was greenfield, the user chose "Start new"), so the lyrics and constellation logic was written as a **shared pure-TypeScript core** (`src/core/**`, no third-party imports) used by the mobile app. The desktop Electron code in `electron/` and `src/` is untouched by the port.

## What was actually run
| Check | Result |
|---|---|
| `npx vitest run` (root, shared core) | 155/155 pass: playback 21, lyrics 35, constellation 80, native queue 19 |
| `tsc --noEmit` in `mobile/` | clean |
| `expo export --platform android` (Metro + Hermes) | succeeds, 3.5 MB `.hbc` bundle |
| `expo prebuild --platform android` | succeeds; manifest inspected (see below) |
| Gradle build / APK | **NOT RUN** (no Android SDK, Google Maven blocked) |
| Launch on emulator or device | **NOT RUN** |
| Real audio, background playback, lock screen, Bluetooth, audio focus | **NOT TESTED** |
| Skia rendering and frame rate | **NOT TESTED** |
| LRCLIB live API | **NOT TESTED** (mock HTTP only) |

## Stack
Expo 58, React Native 0.88 (new architecture), React 19, TypeScript 7, `@shopify/react-native-skia` 2.14, `react-native-reanimated` 4.7, `expo-audio` (MIT) for playback, `expo-media-library` for scanning, `expo-secure-store`, AsyncStorage.
`react-native-track-player` was rejected (legacy native module on RN 0.88). `@rntp/player` was rejected (non-commercial license).

## Generated Android manifest (inspected)
- Foreground service `expo.modules.audio.service.AudioControlsService`, type `mediaPlayback`, plus `FOREGROUND_SERVICE` and `FOREGROUND_SERVICE_MEDIA_PLAYBACK`.
- Permissions: `INTERNET`, `READ_MEDIA_AUDIO`, `READ_EXTERNAL_STORAGE` (max SDK 32), `POST_NOTIFICATIONS` (requested at runtime on first playback), `MODIFY_AUDIO_SETTINGS`, `VIBRATE`.
- Removed: `RECORD_AUDIO`, `WRITE_EXTERNAL_STORAGE`, `SYSTEM_ALERT_WINDOW`.
- `READ_MEDIA_VISUAL_USER_SELECTED` is added by a library even though the app only reads audio. It is unused; check whether it can be removed (see KNOWN_ISSUES).
- minSdk 26, package `app.sonora.mobile`, cleartext traffic disabled.

## Feature status (all "IMPLEMENTED" means: code exists, compiles, not run on a device)
See `MOBILE_ROADMAP.md` for the per-item list.

## Providers
- **Local music**: implemented (scan via MediaStore, play via `expo-audio`).
- **Spotify**: not implemented. Spotify audio must never drive synchronized visuals; the UI says so.
- **SoundCloud / YouTube**: not implemented, and visual sync stays disabled until terms are verified. Search shows disabled chips with an explanation.
- No credentials exist anywhere in the repo. `expo-secure-store` is installed but unused until a provider needs sign-in.

## How to get an APK
See `mobile/README.md`. Shortest route: push the repo to GitHub and run the "Android APK" workflow (`.github/workflows/android.yml`), which uploads debug and release APKs as an artifact.
