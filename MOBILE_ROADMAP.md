# Sonora Mobile — Roadmap

Statuses: NOT STARTED · IMPLEMENTED (code exists and compiles, not run on a device) · TESTED (unit tests pass) · VERIFIED (confirmed on a real device) · BLOCKED
**Nothing is VERIFIED.** No feature has been run on a device.

## Shared core (used by mobile and desktop)
- Playback queue (shuffle, repeat, reorder, play next): TESTED
- Playback clock (drift correction, pause, seek): TESTED
- QueuePlayer (queue as source of truth, native playlist mirrored incrementally, native track-change events folded back): TESTED against a fake native playlist, including mutation checks
- Lyrics parsers (plain, LRC, enhanced LRC, offset, malformed input): TESTED
- Honest sync level (none / line / word / syllable); estimated timing is labelled and only on request: TESTED
- Lyrics timeline (active line/word/syllable, progress): TESTED
- Match scoring and ranking, wrong-version rejection: TESTED
- Lyrics cache keys and service: TESTED (mock store)
- LRCLIB provider: TESTED with mock HTTP only. Live API: NOT TESTED
- Constellation scenes, edges, 8 layouts, collision resolution, locked nodes: TESTED
- Capability registry (Spotify visual sync prohibited, SoundCloud/YouTube unverified): TESTED

## Android app
- Expo project, dark theme, 5-tab navigation, back-button handling, error boundary: IMPLEMENTED
- Home, Search (local), Library (songs, favorites, history, playlists): IMPLEMENTED
- Mini-player and full player sheet, queue panel (up/down reorder, no drag): IMPLEMENTED
- Local library scan via MediaStore, permission handling, file-name parsing: IMPLEMENTED
- Playback through `expo-audio` AudioPlaylist: IMPLEMENTED
- Background playback + media notification + lock-screen next/previous (native, via MediaSession): IMPLEMENTED, config inspected in manifest
- Bluetooth media buttons: IMPLEMENTED by MediaSession (library behaviour, not our code); NOT TESTED
- Audio focus and pause-on-unplug: IMPLEMENTED (`doNotMix`, ExoPlayer noisy handling); NOT TESTED
- Notification permission on Android 13+: IMPLEMENTED
- Lyrics screen (auto-match, offline cache, attribution, offset control, optional estimated timing): IMPLEMENTED
- Mobile constellation renderer (Skia): IMPLEMENTED; frame rate unknown
- 8 layouts (Classic, Galaxy, Neural, Orbital, Organic, Radial, Minimal, Freeform): TESTED (layout generators); rendering NOT TESTED
- Customization (layout, density, colors, sliders, toggles, presets) and persistence: IMPLEMENTED
- Move words / lock nodes by dragging: IMPLEMENTED
- Fullscreen lyrics mode: IMPLEMENTED (system bars are not hidden, see KNOWN_ISSUES)
- Reduced-motion setting: IMPLEMENTED
- Secure credential storage: package installed, NOT USED (no sign-in exists)
- Spotify, SoundCloud, YouTube: NOT STARTED
- Audio-reactive effects: NOT STARTED (current glow and sparks follow lyric timing, labelled as such)
- Per-track presets, tag/ID3 reading, real artwork: NOT STARTED
- CI APK build (GitHub Actions): IMPLEMENTED, never run
- Gradle build, APK: BLOCKED in this environment
