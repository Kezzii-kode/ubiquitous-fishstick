import type { BackendEvent, PlaybackBackend } from "../src/core/playback/engine";
import type { TimeSource } from "../src/core/playback/clock";
import { makeTrackId, type ProviderId, type Track } from "../src/core/providers/types";

export class FakeTime implements TimeSource {
  t = 0;
  now(): number {
    return this.t;
  }
  advance(ms: number): void {
    this.t += ms;
  }
}

export function track(n: number, provider: ProviderId = "local", durationMs = 180_000): Track {
  return {
    id: makeTrackId(provider, String(n)),
    provider,
    providerTrackId: String(n),
    title: `Track ${n}`,
    artists: ["Artist"],
    durationMs,
  };
}

export class FakeBackend implements PlaybackBackend {
  listener: ((e: BackendEvent) => void) | undefined;
  loaded: Track | undefined;
  playing = false;
  volume = 1;
  disposed = false;
  seeks: number[] = [];
  failLoad: string | undefined;
  loadDelay: Promise<void> | undefined;

  async load(t: Track): Promise<void> {
    if (this.loadDelay) await this.loadDelay;
    if (this.failLoad) throw new Error(this.failLoad);
    this.loaded = t;
  }
  async play(): Promise<void> {
    this.playing = true;
  }
  pause(): void {
    this.playing = false;
  }
  seek(ms: number): void {
    this.seeks.push(ms);
  }
  setVolume(v: number): void {
    this.volume = v;
  }
  onEvent(l: (e: BackendEvent) => void): () => void {
    this.listener = l;
    return () => {
      this.listener = undefined;
    };
  }
  dispose(): void {
    this.disposed = true;
  }
  emit(e: BackendEvent): void {
    this.listener?.(e);
  }
}
