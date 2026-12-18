# Sonora Mobile (Android)

Expo / React Native app with a constellation lyrics view. Plays music stored on the device.
Status: code complete, **not yet run on a device**. Read `../MOBILE_STATUS.md` and `../MOBILE_KNOWN_ISSUES.md` first.

The lyrics, matching, playback-queue and constellation-layout logic lives in `../src/core` (pure TypeScript, shared with the desktop app) and is imported as `@sonora/core/*`.

## Requirements
- Node 22
- To build an APK locally: JDK 17 and the Android SDK (platform 35 or newer, build-tools). Or use GitHub Actions / EAS (below).

## Check without an SDK
```
cd mobile
npm ci
npm run typecheck          # tsc --noEmit
npm run bundle:android     # Metro + Hermes bundle into dist-check/ (delete it afterwards)
cd .. && npx vitest run    # 155 shared-core tests
```

## Build an APK

### GitHub Actions (no local setup)
Push the repo, then Actions > "Android APK" > Run workflow. Download the `sonora-android-apks` artifact.
`app-release.apk` is signed with the auto-generated debug keystore: fine for installing on your own phone, not for the Play Store.

### Locally
```
cd mobile
npm ci
npm run apk:debug     # expo prebuild + ./gradlew assembleDebug
npm run apk:release   # same, release build
```
Output: `mobile/android/app/build/outputs/apk/{debug,release}/`.
The `android/` folder is generated from `app.json` by `expo prebuild` and is git-ignored; change native settings in `app.json`, not in `android/`.

### EAS Build
Create an Expo account, add an `eas.json` with `{"build":{"preview":{"android":{"buildType":"apk"}}}}`, then `eas build -p android --profile preview`.

## Install on a phone
Enable "install unknown apps" for your file manager or browser, open the APK, or: `adb install -r app-debug.apk`.

## Real signing (Play Store)
Create a keystore, keep it out of git, and configure it through an Expo config plugin or EAS credentials. Never commit `.jks`/`.keystore` files (they are git-ignored).

## Permissions
Audio read access (to find your music), notifications (Android 13+, for the playback notification), internet (lyrics lookup via LRCLIB). Microphone, overlay and write-storage permissions are explicitly blocked.

## Privacy
Lyric lookups send track title, artist, album and duration to LRCLIB (`lrclib.net`). Nothing else leaves the device. No accounts or secrets are used.
