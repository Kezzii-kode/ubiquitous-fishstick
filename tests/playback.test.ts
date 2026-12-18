import { describe, expect, it } from "vitest";
import { PlaybackClock } from "../src/core/playback/clock";
import { PlaybackEngine } from "../src/core/playback/engine";
import { PlayQueue } from "../src/core/playback/queue";
import { canUseAudioReactive, canUseConstellation } from "../src/core/providers/capabilities";
import { FakeBackend, FakeTime, track } from "./helpers";

describe("PlayQueue", () => {
  const tracks = [track(1), track(2), track(3)];

  it("advances, stops at end, and wraps with repeat all", () => {
    const q = new PlayQueue();
    q.setQueue(tracks, 0);
    expect(q.next()?.id).toBe("local:2");
    expect(q.next()?.id).toBe("local:3");
    expect(q.next()).toBeUndefined();
    q.setRepeat("all");
    expect(q.next()?.id).toBe("local:1");
  });

  it("repeat one replays only on natural end", () => {
    const q = new PlayQueue();
    q.setQueue(tracks, 1);
    q.setRepeat("one");
    expect(q.next(true)?.id).toBe("local:2");
    expect(q.next(false)?.id).toBe("local:3");
  });

  it("playNext inserts after current and remove keeps current stable", () => {
    const q = new PlayQueue();
    q.setQueue(tracks, 0);
    q.playNext(track(9));
    expect(q.next()?.id).toBe("local:9");
    q.remove(0); // remove track 1, which is behind the current one
    expect(q.current?.id).toBe("local:9");
    expect(q.snapshot.items.map((t) => t.id)).toEqual(["local:2", "local:3", "local:9"]);
  });

  it("removing the current track moves to the following one", () => {
    const q = new PlayQueue();
    q.setQueue(tracks, 1);
    q.remove(1);
    expect(q.current?.id).toBe("local:3");
  });

  it("move reorders while preserving the current track", () => {
    const q = new PlayQueue();
    q.setQueue(tracks, 0);
    q.move(0, 2);
    expect(q.snapshot.items.map((t) => t.id)).toEqual(["local:2", "local:3", "local:1"]);
    expect(q.current?.id).toBe("local:1");
  });

  it("shuffle keeps current first, visits every track once, and unshuffle restores order", () => {
    let seed = 1;
    const rng = () => {
      seed = (seed * 16807) % 2147483647;
      return seed / 2147483647;
    };
    const q = new PlayQueue(rng);
    const many = Array.from({ length: 8 }, (_, i) => track(i + 1));
    q.setQueue(many, 3);
    q.setShuffle(true);
    const seen = [q.current?.id];
    for (let i = 0; i < 7; i++) seen.push(q.next()?.id);
    expect(seen[0]).toBe("local:4");
    expect(new Set(seen).size).toBe(8);
    expect(q.next()).toBeUndefined();
    q.setShuffle(false);
    expect(q.currentIndex).toBe(q.snapshot.items.findIndex((t) => t.id === q.current?.id));
  });

  it("clearUpcoming keeps only the current track", () => {
    const q = new PlayQueue();
    q.setQueue(tracks, 1);
    q.clearUpcoming();
    expect(q.snapshot.items.map((t) => t.id)).toEqual(["local:2"]);
    expect(q.current?.id).toBe("local:2");
  });
});

describe("PlaybackClock", () => {
  it("extrapolates while playing and freezes while paused or buffering", () => {
    const time = new FakeTime();
    const clock = new PlaybackClock(time);
    clock.reset(1000, true);
    time.advance(500);
    expect(clock.getPositionMs()).toBe(1500);
    clock.setPlaying(false);
    time.advance(2000);
    expect(clock.getPositionMs()).toBe(1500);
    clock.setPlaying(true);
    clock.setBuffering(true);
    time.advance(1000);
    expect(clock.getPositionMs()).toBe(1500);
    clock.setBuffering(false);
    time.advance(100);
    expect(clock.getPositionMs()).toBe(1600);
  });

  it("snaps on large drift and slews on small drift", () => {
    const time = new FakeTime();
    const clock = new PlaybackClock(time, { snapThresholdMs: 250, slew: 0.5 });
    clock.reset(0, true);
    time.advance(1000);
    clock.report(1100); // 100ms ahead: half corrected
    expect(clock.getPositionMs()).toBeCloseTo(1050);
    clock.report(5000); // big jump: snap
    expect(clock.getPositionMs()).toBe(5000);
  });

  it("seek moves position while keeping play state", () => {
    const time = new FakeTime();
    const clock = new PlaybackClock(time);
    clock.reset(0, true);
    clock.seek(30_000);
    time.advance(10);
    expect(clock.getPositionMs()).toBe(30_010);
  });
});

describe("PlaybackEngine", () => {
  function setup() {
    const time = new FakeTime();
    const backends: FakeBackend[] = [];
    const engine = new PlaybackEngine(() => {
      const b = new FakeBackend();
      backends.push(b);
      return b;
    }, time);
    return { engine, backends, time };
  }

  it("starts, pauses, resumes and seeks", async () => {
    const { engine, backends, time } = setup();
    await engine.playQueue([track(1), track(2)]);
    expect(engine.getState().status).toBe("playing");
    time.advance(2000);
    engine.pause();
    expect(engine.getState().status).toBe("paused");
    expect(backends[0]?.playing).toBe(false);
    expect(engine.clock.getPositionMs()).toBe(2000);
    await engine.play();
    expect(engine.getState().status).toBe("playing");
    engine.seek(60_000);
    expect(backends[0]?.seeks).toEqual([60_000]);
    expect(engine.clock.getPositionMs()).toBe(60_000);
  });

  it("clamps seek and volume", async () => {
    const { engine, backends } = setup();
    await engine.playQueue([track(1, "local", 10_000)]);
    engine.seek(99_999);
    expect(backends[0]?.seeks).toEqual([10_000]);
    engine.setVolume(3);
    expect(engine.getState().volume).toBe(1);
  });

  it("moves to the next track when one ends and goes idle at queue end", async () => {
    const { engine, backends } = setup();
    await engine.playQueue([track(1), track(2)]);
    backends[0]?.emit({ type: "ended" });
    await Promise.resolve();
    await Promise.resolve();
    expect(engine.getState().track?.id).toBe("local:2");
    backends[1]?.emit({ type: "ended" });
    expect(engine.getState().status).toBe("idle");
  });

  it("previous restarts a track that has played a while", async () => {
    const { engine, backends, time } = setup();
    await engine.playQueue([track(1), track(2)], 1);
    time.advance(5000);
    await engine.previous();
    expect(backends[0]?.seeks).toEqual([0]);
    expect(engine.getState().track?.id).toBe("local:2");
    await engine.previous(); // already at 0:00, so this goes to the previous track
    expect(engine.getState().track?.id).toBe("local:1");
  });

  it("surfaces load failures as an error state", async () => {
    const time = new FakeTime();
    const b = new FakeBackend();
    b.failLoad = "file missing";
    const engine = new PlaybackEngine(() => b, time);
    await engine.playQueue([track(1)]);
    expect(engine.getState().status).toBe("error");
    expect(engine.getState().error).toBe("file missing");
  });

  it("surfaces backend runtime errors", async () => {
    const { engine, backends } = setup();
    await engine.playQueue([track(1)]);
    backends[0]?.emit({ type: "error", message: "decode failed" });
    expect(engine.getState().status).toBe("error");
    expect(engine.getState().error).toBe("decode failed");
  });

  it("buffering freezes the clock", async () => {
    const { engine, backends, time } = setup();
    await engine.playQueue([track(1)]);
    time.advance(1000);
    backends[0]?.emit({ type: "buffering", buffering: true });
    time.advance(3000);
    expect(engine.getState().status).toBe("buffering");
    expect(engine.clock.getPositionMs()).toBe(1000);
    backends[0]?.emit({ type: "buffering", buffering: false });
    expect(engine.getState().status).toBe("playing");
  });

  it("ignores a stale load superseded by a newer request", async () => {
    const time = new FakeTime();
    const backends: FakeBackend[] = [];
    let release!: () => void;
    const engine = new PlaybackEngine((t) => {
      const b = new FakeBackend();
      if (t.id === "local:1") b.loadDelay = new Promise<void>((r) => (release = r));
      backends.push(b);
      return b;
    }, time);
    const first = engine.playQueue([track(1)]);
    const second = engine.playQueue([track(2)]);
    await second;
    release();
    await first;
    expect(engine.getState().track?.id).toBe("local:2");
    expect(backends[0]?.playing).toBe(false);
    expect(backends[0]?.disposed).toBe(true);
  });

  it("refuses providers that cannot play audio inside Sonora instead of faking it", async () => {
    const { engine } = setup();
    await engine.playQueue([track(1, "spotify")]);
    expect(engine.getState().status).toBe("error");
    expect(engine.getState().error).toMatch(/cannot be played inside Sonora/);
  });
});

describe("provider capabilities", () => {
  it("only enables constellation where terms are verified as allowing it", () => {
    expect(canUseConstellation("local")).toBe(true);
    expect(canUseConstellation("spotify")).toBe(false);
    expect(canUseConstellation("soundcloud")).toBe(false);
    expect(canUseConstellation("youtube")).toBe(false);
  });

  it("audio-reactive needs real analysis and permission", () => {
    expect(canUseAudioReactive("local")).toBe(true);
    expect(canUseAudioReactive("spotify")).toBe(false);
    expect(canUseAudioReactive("soundcloud")).toBe(false);
  });
});
