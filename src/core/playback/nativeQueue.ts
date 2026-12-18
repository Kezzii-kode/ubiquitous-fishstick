import { getCapabilities } from "../providers/capabilities";
import type { Track } from "../providers/types";
import { PlaybackClock, systemTime, type TimeSource } from "./clock";
import { PlayQueue, type QueueSnapshot, type RepeatMode } from "./queue";
import type { PlaybackStatus } from "./engine";

export type NativeLoop = "none" | "single" | "all";

export type NativeEvent =
  | { type: "trackChanged"; currentIndex: number }
  | {
      type: "status";
      currentIndex: number;
      positionMs: number;
      durationMs: number;
      playing: boolean;
      buffering: boolean;
      loaded: boolean;
      didJustFinish: boolean;
    };

/**
 * What the app needs from a platform audio player that owns a playlist natively. Native ownership
 * is what keeps playback, next/previous and lock-screen/Bluetooth controls working while the
 * app is in the background. Implemented on Android by an expo-audio AudioPlaylist adapter.
 */
export interface NativePlaylist {
  add(track: Track): void;
  insert(track: Track, index: number): void;
  remove(index: number): void;
  clear(): void;
  skipTo(index: number): void;
  play(): void;
  pause(): void;
  seekTo(positionMs: number): void;
  setVolume(volume: number): void;
  setLoop(mode: NativeLoop): void;
  /** Show/update system media controls for the current track (lock screen, notification). */
  setNowPlaying(track: Track | undefined): void;
  subscribe(listener: (event: NativeEvent) => void): () => void;
  dispose(): void;
}

export interface QueuePlayerState {
  status: PlaybackStatus;
  track: Track | undefined;
  volume: number;
  error: string | undefined;
  queue: QueueSnapshot;
}

export interface Timers {
  set(fn: () => void, ms: number): unknown;
  clear(handle: unknown): void;
}

const globalTimers: Timers = { set: (fn, ms) => setTimeout(fn, ms), clear: (h) => clearTimeout(h as ReturnType<typeof setTimeout>) };

const NATIVE_LOOP: Record<RepeatMode, NativeLoop> = { off: "none", one: "single", all: "all" };

export interface QueuePlayerOptions {
  time?: TimeSource;
  timers?: Timers;
  /** How long a track may stay unloaded after being requested before it is reported as an error. */
  loadTimeoutMs?: number;
  queue?: PlayQueue;
}

/**
 * Playback controller for platforms with a native playlist player. Sonora's PlayQueue stays the
 * source of truth for ordering (shuffle, reorder, play next); the native playlist mirrors its play
 * order, and native-initiated changes (lock-screen next, auto-advance) are folded back into the queue.
 */
export class QueuePlayer {
  readonly clock: PlaybackClock;
  readonly queue: PlayQueue;
  private mirror: Track[] = [];
  private mirrorPos = -1;
  private status: PlaybackStatus = "idle";
  private volume = 1;
  private error: string | undefined;
  private finishedLast = false;
  private listeners = new Set<(s: QueuePlayerState) => void>();
  private unsubscribe: () => void;
  private loadTimer: unknown;
  private readonly timers: Timers;
  private readonly loadTimeoutMs: number;

  constructor(
    private readonly native: NativePlaylist,
    opts: QueuePlayerOptions = {},
  ) {
    this.clock = new PlaybackClock(opts.time ?? systemTime);
    this.queue = opts.queue ?? new PlayQueue();
    this.timers = opts.timers ?? globalTimers;
    this.loadTimeoutMs = opts.loadTimeoutMs ?? 10_000;
    this.unsubscribe = native.subscribe((e) => this.onNative(e));
  }

  getState(): QueuePlayerState {
    return { status: this.status, track: this.queue.current, volume: this.volume, error: this.error, queue: this.queue.snapshot };
  }

  subscribe(l: (s: QueuePlayerState) => void): () => void {
    this.listeners.add(l);
    return () => this.listeners.delete(l);
  }

  /** Tracks whose provider cannot play inside Sonora are skipped rather than faked. */
  async playQueue(tracks: Track[], startIndex = 0): Promise<void> {
    const wanted = tracks[startIndex];
    const playable = tracks.filter((t) => getCapabilities(t.provider).canPlayAudio);
    if (playable.length === 0) {
      this.fail("None of these tracks can be played inside Sonora.");
      return;
    }
    const start = wanted ? Math.max(0, playable.indexOf(wanted)) : 0;
    this.queue.setQueue(playable, start);
    this.error = undefined;
    this.finishedLast = false;
    this.reconcile(true);
    this.native.setLoop(NATIVE_LOOP[this.queue.snapshot.repeat]);
    this.native.setVolume(this.volume);
    this.beginPlaying();
  }

  play(): void {
    if (this.queue.current === undefined) return;
    if (this.status === "idle" || this.status === "error") {
      this.reconcile(true);
      this.beginPlaying();
      return;
    }
    if (this.finishedLast) {
      this.finishedLast = false;
      this.native.seekTo(0);
      this.clock.seek(0);
    }
    this.native.play();
    this.clock.setPlaying(true);
    this.setStatus("playing");
  }

  pause(): void {
    if (this.status !== "playing" && this.status !== "buffering" && this.status !== "loading") return;
    this.native.pause();
    this.clearLoadTimer();
    this.clock.setPlaying(false);
    this.setStatus("paused");
  }

  toggle(): void {
    if (this.status === "playing" || this.status === "buffering" || this.status === "loading") this.pause();
    else this.play();
  }

  seek(positionMs: number): void {
    const t = this.queue.current;
    if (!t) return;
    const clamped = Math.min(Math.max(0, positionMs), t.durationMs);
    this.native.seekTo(clamped);
    this.clock.seek(clamped);
    this.finishedLast = false;
    this.emit();
  }

  next(): void {
    if (this.queue.next(false)) {
      this.afterNavigation();
    }
  }

  previous(restartThresholdMs = 3000): void {
    if (this.clock.getPositionMs() > restartThresholdMs) {
      this.seek(0);
      return;
    }
    if (this.queue.previous()) this.afterNavigation();
  }

  jumpTo(visibleIndex: number): void {
    if (!this.queue.jumpTo(visibleIndex)) return;
    this.afterNavigation();
  }

  add(track: Track): void {
    if (!getCapabilities(track.provider).canPlayAudio) return;
    const empty = this.queue.snapshot.items.length === 0;
    this.queue.add(track);
    if (empty) {
      this.reconcile(true);
      this.beginPlaying();
    } else {
      this.reconcile();
      this.emit();
    }
  }

  playNext(track: Track): void {
    if (!getCapabilities(track.provider).canPlayAudio) return;
    const empty = this.queue.snapshot.items.length === 0;
    this.queue.playNext(track);
    if (empty) {
      this.reconcile(true);
      this.beginPlaying();
    } else {
      this.reconcile();
      this.emit();
    }
  }

  remove(visibleIndex: number): void {
    const wasCurrent = this.queue.currentIndex === visibleIndex;
    this.queue.remove(visibleIndex);
    if (this.queue.snapshot.items.length === 0) {
      this.stop();
      return;
    }
    // Removing the playing track moves to the next one, which must be started explicitly.
    this.reconcile(wasCurrent);
    if (wasCurrent) this.beginPlaying();
    else this.emit();
  }

  move(from: number, to: number): void {
    this.queue.move(from, to);
    this.reconcile();
    this.emit();
  }

  clearUpcoming(): void {
    this.queue.clearUpcoming();
    this.reconcile();
    this.emit();
  }

  setShuffle(on: boolean): void {
    this.queue.setShuffle(on);
    this.reconcile();
    this.emit();
  }

  setRepeat(mode: RepeatMode): void {
    this.queue.setRepeat(mode);
    this.native.setLoop(NATIVE_LOOP[mode]);
    this.emit();
  }

  setVolume(v: number): void {
    this.volume = Math.min(1, Math.max(0, v));
    this.native.setVolume(this.volume);
    this.emit();
  }

  stop(): void {
    this.clearLoadTimer();
    this.native.pause();
    this.native.clear();
    this.native.setNowPlaying(undefined);
    this.queue.clear();
    this.mirror = [];
    this.mirrorPos = -1;
    this.finishedLast = false;
    this.error = undefined;
    this.clock.reset(0, false);
    this.setStatus("idle");
  }

  dispose(): void {
    this.clearLoadTimer();
    this.unsubscribe();
    this.native.dispose();
    this.listeners.clear();
  }

  // ---- internals ---------------------------------------------------------------------------

  private beginPlaying(): void {
    const track = this.queue.current;
    if (!track) return;
    this.clock.reset(0, false);
    this.native.setNowPlaying(track);
    this.native.play();
    this.setStatus("loading");
    this.armLoadTimer();
  }

  private afterNavigation(): void {
    this.reconcile(); // repeat-all wrap may have reshuffled the order
    this.finishedLast = false;
    this.native.skipTo(this.queue.position);
    this.mirrorPos = this.queue.position;
    this.clock.reset(0, true);
    this.native.setNowPlaying(this.queue.current);
    this.native.play();
    this.setStatus("loading");
    this.armLoadTimer();
  }

  /** Make the native playlist match the queue's play order without interrupting the current track. */
  private reconcile(forceReset = false): void {
    const want = this.queue.playOrder();
    const wantPos = this.queue.position;
    const have = this.mirror;
    const curWant = want[wantPos];

    const hardReset = () => {
      this.native.clear();
      for (const t of want) this.native.add(t);
      if (wantPos > 0) this.native.skipTo(wantPos);
    };

    if (want.length === 0) {
      this.native.clear();
    } else if (forceReset || have[this.mirrorPos] === undefined || have[this.mirrorPos] !== curWant) {
      hardReset();
    } else if (want.length === have.length && want.every((t, i) => t === have[i])) {
      // already in sync
    } else if (want.length > have.length && have.every((t, i) => t === want[i])) {
      for (let i = have.length; i < want.length; i++) this.native.add(want[i] as Track);
    } else if (want.length === have.length + 1) {
      const at = want.findIndex((t, i) => t !== have[i]);
      if (at >= 0 && have.slice(at).every((t, i) => t === want[at + 1 + i])) this.native.insert(want[at] as Track, at);
      else this.rebuildAround(want, wantPos);
    } else if (want.length === have.length - 1) {
      const at = have.findIndex((t, i) => t !== want[i]);
      const removeAt = at === -1 ? have.length - 1 : at;
      if (removeAt !== this.mirrorPos && have.slice(removeAt + 1).every((t, i) => t === want[removeAt + i])) this.native.remove(removeAt);
      else this.rebuildAround(want, wantPos);
    } else {
      this.rebuildAround(want, wantPos);
    }
    this.mirror = [...want];
    this.mirrorPos = wantPos;
  }

  /** Remove everything except the playing item, then rebuild the surrounding items in order. */
  private rebuildAround(want: Track[], wantPos: number): void {
    for (let i = this.mirror.length - 1; i >= 0; i--) if (i !== this.mirrorPos) this.native.remove(i);
    for (let i = 0; i < wantPos; i++) this.native.insert(want[i] as Track, i);
    for (let i = wantPos + 1; i < want.length; i++) this.native.add(want[i] as Track);
  }

  private onNative(e: NativeEvent): void {
    if (e.type === "trackChanged") {
      if (e.currentIndex === this.mirrorPos || e.currentIndex < 0 || e.currentIndex >= this.mirror.length) return;
      // Native moved on its own: lock-screen/Bluetooth next or previous, or auto-advance.
      if (!this.queue.jumpToPosition(e.currentIndex)) return;
      this.mirrorPos = e.currentIndex;
      this.finishedLast = false;
      this.clock.reset(0, this.status !== "paused");
      this.native.setNowPlaying(this.queue.current);
      this.armLoadTimer();
      this.emit();
      return;
    }

    if (e.currentIndex !== this.mirrorPos) return; // stale status from a previous track
    if (e.loaded) this.clearLoadTimer();

    if (e.didJustFinish && this.queue.snapshot.repeat === "off" && e.currentIndex === this.mirror.length - 1) {
      this.finishedLast = true;
      this.clearLoadTimer();
      this.clock.reset(0, false);
      this.setStatus("paused");
      return;
    }
    if (this.status === "loading" && !e.loaded) return;
    if (this.status === "error") return;

    this.clock.setBuffering(e.buffering);
    if (e.loaded && !e.buffering) this.clock.report(e.positionMs);
    this.clock.setPlaying(e.playing || e.buffering);

    let next: PlaybackStatus = this.status;
    if (e.buffering) next = "buffering";
    else if (e.playing) next = "playing";
    else if (e.loaded && this.status !== "idle") next = "paused";
    if (next !== this.status) this.setStatus(next);
  }

  private armLoadTimer(): void {
    this.clearLoadTimer();
    this.loadTimer = this.timers.set(() => {
      this.loadTimer = undefined;
      const t = this.queue.current;
      this.fail(`Could not load ${t ? `“${t.title}”` : "this track"} (file missing or unsupported).`);
    }, this.loadTimeoutMs);
  }

  private clearLoadTimer(): void {
    if (this.loadTimer !== undefined) this.timers.clear(this.loadTimer);
    this.loadTimer = undefined;
  }

  private fail(message: string): void {
    this.error = message;
    this.clock.setPlaying(false);
    this.native.pause();
    this.setStatus("error");
  }

  private setStatus(s: PlaybackStatus): void {
    this.status = s;
    this.emit();
  }

  private emit(): void {
    const st = this.getState();
    for (const l of this.listeners) l(st);
  }
}
