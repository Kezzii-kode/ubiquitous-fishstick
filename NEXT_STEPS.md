# Next Steps

Mobile has its own list: see `MOBILE_NEXT_STEPS.md` (get an APK, then the device test checklist).

## SESSION CHECKPOINT (session 1, continued)
- Phase: shared core done; Android app code done; desktop UI not started
- Last completed: mobile typecheck/bundle/prebuild, notification permission, CI workflow, docs
- Unfinished: APK build and device testing (blocked here), desktop renderer
- Files: `mobile/**`, `src/core/**`, `.github/workflows/android.yml`, `electron/**`
- Errors: none known in what could be run
- Tests: 155/155; tsc clean; nothing run on a device

## How to resume
"Resume Sonora. Read the root docs and the MOBILE_* docs, verify against the source, continue MOBILE_NEXT_STEPS.md." Re-attach the project zip if the workspace was cleared.

## Desktop tasks (after mobile verification)
1. `src/main.tsx` and app shell so `vite build` passes.
2. Canvas renderer reusing `src/core/constellation` (add the 9th desktop layout).
3. Local backend (HTMLAudioElement), folder import via IPC, tag reading.
4. Read the Liner LICENSE in full; verify SoundCloud and Spotify current terms before building those providers.
