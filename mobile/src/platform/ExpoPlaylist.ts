import type { NativeEvent, NativeLoop, NativePlaylist } from "@sonora/core/playback/nativeQueue";
import type { Track } from "@sonora/core/providers/types";
import { createAudioPlaylist, type AudioPlaylist, type AudioSource } from "expo-audio";

function toSource(t: Track): AudioSource {
  if (!t.uri) throw new Error(`Track “${t.title}” has no playable location.`);
  return { uri: t.uri, name: t.title };
}

/**
 * NativePlaylist backed by expo-audio's AudioPlaylist (Media3/ExoPlayer on Android). The native player
 * runs inside a foreground service with a MediaSession, so playback, notification controls, lock-screen
 * controls and Bluetooth media buttons keep working while the app is in the background.
 */
export class ExpoPlaylist implements NativePlaylist {
  private readonly playlist: AudioPlaylist;
  private readonly listeners = new Set<(e: NativeEvent) => void>();
  private nowPlayingActive = false;
  private readonly subs: { remove(): void }[] = [];

  constructor() {
    this.playlist = createAudioPlaylist({ updateInterval: 250, loop: "none" });
    this.subs.push(
      this.playlist.addListener("playlistStatusUpdate", (s) =>
        this.emit({
          type: "status",
          currentIndex: s.currentIndex,
          positionMs: s.currentTime * 1000,
          durationMs: s.duration * 1000,
          playing: s.playing,
          buffering: s.isBuffering,
          loaded: s.isLoaded,
          didJustFinish: s.didJustFinish,
        }),
      ),
      this.playlist.addListener("trackChanged", (d) => this.emit({ type: "trackChanged", currentIndex: d.currentIndex })),
    );
  }

  add(track: Track): void {
    this.playlist.add(toSource(track));
  }
  insert(track: Track, index: number): void {
    this.playlist.insert(toSource(track), index);
  }
  remove(index: number): void {
    this.playlist.remove(index);
  }
  clear(): void {
    this.playlist.clear();
  }
  skipTo(index: number): void {
    this.playlist.skipTo(index);
  }
  play(): void {
    this.playlist.play();
  }
  pause(): void {
    this.playlist.pause();
  }
  seekTo(positionMs: number): void {
    void this.playlist.seekTo(positionMs / 1000);
  }
  setVolume(volume: number): void {
    this.playlist.volume = volume;
  }
  setLoop(mode: NativeLoop): void {
    this.playlist.loop = mode;
  }

  setNowPlaying(track: Track | undefined): void {
    if (!track) {
      if (this.nowPlayingActive) this.playlist.clearLockScreenControls();
      this.nowPlayingActive = false;
      return;
    }
    const meta = {
      title: track.title,
      artist: track.artists.join(", "),
      ...(track.album ? { albumTitle: track.album } : {}),
      ...(track.artworkUrl ? { artworkUrl: track.artworkUrl } : {}),
    };
    if (!this.nowPlayingActive) {
      this.playlist.setActiveForLockScreen(true, meta, { showNextTrack: true, showPreviousTrack: true, showSeekForward: false, showSeekBackward: false });
      this.nowPlayingActive = true;
    } else {
      this.playlist.updateLockScreenMetadata(meta);
    }
  }

  subscribe(listener: (e: NativeEvent) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  dispose(): void {
    this.subs.forEach((s) => s.remove());
    this.listeners.clear();
    this.playlist.destroy();
  }

  private emit(e: NativeEvent): void {
    this.listeners.forEach((l) => l(e));
  }
}
