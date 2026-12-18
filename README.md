# Sonora

A music player with a constellation lyrics view: every word is a glowing node, linked by animated lines.

- `mobile/`: Android app (Expo / React Native). See `mobile/README.md` and `MOBILE_STATUS.md`.
- `src/core/`: shared pure-TypeScript core (playback queue, lyrics parsing and matching, constellation layouts).
- `electron/`: desktop app foundation (no UI yet).

Status: code complete for Android, but never run on a device. Read `MOBILE_STATUS.md` and `MOBILE_KNOWN_ISSUES.md` before relying on anything.

## Get an APK
The "Android APK" workflow (`.github/workflows/android.yml`) builds on every push to `main`, or run it by hand from the Actions tab.
When it finishes, the APKs are in the run's **Artifacts** (`sonora-android-apks`) and on the `apk` branch.
If the build fails, the error log is written to the run Summary and to the `ci-logs` branch.
APKs are arm64-v8a only. The release APK is signed with a generated debug key: fine for sideloading, not for the Play Store.
