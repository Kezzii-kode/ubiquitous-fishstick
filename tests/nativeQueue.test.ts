import { describe, expect, it } from "vitest";
import { QueuePlayer, type NativeEvent, type NativeLoop, type NativePlaylist, type Timers } from "../src/core/playback/nativeQueue";
import type { Track } from "../src/core/providers/types";
import { FakeTime, track } from "./helpers";

/** Behaves like a native playlist player: indexes shift on insert/remove, skipTo echoes trackChanged. */
class FakeNative implements NativePlaylist {
  list: Track[] = [];
  index = 0;
  playing = false;
  loop: NativeLoop = "none";
  volume = 1;
  position = 0;
  nowPlaying: Track | undefined;
  calls: string[] = [];
  private l: ((e: NativeEvent) => void) | undefined;

  add(t: Track) {
    this.calls.push("add");
    this.list.push(t);
  }
  insert(t: Track, i: number) {
    this.calls.push("insert");
    this.list.splice(i, 0, t);
    if (i <= this.index && this.list.length > 1) this.index++;
  }
  remove(i: number) {
    this.calls.push("remove");
    this.list.splice(i, 1);
    if (i < this.index) this.index--;
  }
  clear() {
    this.calls.push("clear");
    this.list = [];
    this.index = 0;
    this.playing = false;
  }
  skipTo(i: number) {
    this.calls.push("skipTo");
    const changed = i !== this.index;
    this.index = i;
    this.position = 0;
    if (changed) this.l?.({ type: "trackChanged", currentIndex: i });
  }
  play() {
    this.playing = true;
  }
  pause() {
    this.playing = false;
  }
  seekTo(ms: number) {
    this.position = ms;
  }
  setVolume(v: number) {
    this.volume = v;
  }
  setLoop(m: NativeLoop) {
    this.loop = m;
  }
  setNowPlaying(t: Track | undefined) {
    this.nowPlaying = t;
  }
  subscribe(l: (e: NativeEvent) => void) {
    this.l = l;
    return () => {
      this.l = undefined;
    };
  }
  dispose() {}

  // test helpers
  status(over: Partial<Extract<NativeEvent, { type: "status" }>> = {}) {
    this.l?.({ type: "status", currentIndex: this.index, positionMs: this.position, durationMs: 180_000, playing: this.playing, buffering: false, loaded: true, didJustFinish: false, ...over });
  }
  userNext() {
    // lock-screen / Bluetooth "next": native advances by itself
    if (this.index + 1 < this.list.length) {
      this.index++;
      this.l?.({ type: "trackChanged", currentIndex: this.index });
    }
  }
  userPrevious() {
    if (this.index > 0) {
      this.index--;
      this.l?.({ type: "trackChanged", currentIndex: this.index });
    }
  }
  ids() {
    return this.list.map((t) => t.id);
  }
}

class FakeTimers implements Timers {
  pending = new Map<number, { fn: () => void; at: number }>();
  n = 0;
  now = 0;
  set(fn: () => void, ms: number) {
    const id = ++this.n;
    this.pending.set(id, { fn, at: this.now + ms });
    return id;
  }
  clear(h: unknown) {
    this.pending.delete(h as number);
  }
  advance(ms: number) {
    this.now += ms;
    for (const [id, t] of [...this.pending]) {
      if (t.at <= this.now) {
        this.pending.delete(id);
        t.fn();
      }
    }
  }
}

function setup() {
  const native = new FakeNative();
  const time = new FakeTime();
  const timers = new FakeTimers();
  const player = new QueuePlayer(native, { time, timers, loadTimeoutMs: 5000 });
  return { native, time, timers, player };
}
const five = [1, 2, 3, 4, 5].map((n) => track(n));

describe("QueuePlayer", () => {
  it("loads the whole queue natively, starts at the chosen track and shows system controls", () => {
    const { native, player } = setup();
    void player.playQueue(five, 2);
    expect(native.ids()).toEqual(["local:1", "local:2", "local:3", "local:4", "local:5"]);
    expect(native.index).toBe(2);
    expect(native.playing).toBe(true);
    expect(native.nowPlaying?.id).toBe("local:3");
    expect(player.getState().status).toBe("loading");
    native.status({ loaded: true, playing: true });
    expect(player.getState().status).toBe("playing");
  });

  it("follows lock-screen/Bluetooth next and previous into the queue and updates now-playing", () => {
    const { native, player } = setup();
    void player.playQueue(five, 0);
    native.status();
    native.userNext();
    expect(player.getState().track?.id).toBe("local:2");
    expect(native.nowPlaying?.id).toBe("local:2");
    expect(player.clock.getPositionMs()).toBe(0);
    native.userPrevious();
    expect(player.getState().track?.id).toBe("local:1");
  });

  it("in-app next/previous drive the native player", () => {
    const { native, player } = setup();
    void player.playQueue(five, 1);
    native.status();
    player.next();
    expect(native.index).toBe(2);
    expect(player.getState().track?.id).toBe("local:3");
    player.previous(); // position is 0 so this goes back
    expect(native.index).toBe(1);
  });

  it("previous restarts a track that has played for a while", () => {
    const { native, player, time } = setup();
    void player.playQueue(five, 1);
    native.status();
    time.advance(8000);
    player.previous();
    expect(native.position).toBe(0);
    expect(native.index).toBe(1);
  });

  it("add and playNext use incremental native edits and never interrupt the current track", () => {
    const { native, player } = setup();
    void player.playQueue(five.slice(0, 3), 1);
    native.status();
    native.calls.length = 0;
    player.add(track(9));
    player.playNext(track(8));
    expect(native.calls).toEqual(["add", "insert"]);
    expect(native.ids()).toEqual(["local:1", "local:2", "local:8", "local:3", "local:9"]);
    expect(native.index).toBe(1);
    expect(native.playing).toBe(true);
    expect(native.list[native.index]).toBe(player.getState().track);
  });

  it("removing a track behind or ahead of the current one keeps it playing", () => {
    const { native, player } = setup();
    void player.playQueue(five, 2);
    native.status();
    native.calls.length = 0;
    player.remove(0);
    player.remove(3);
    expect(native.calls).toEqual(["remove", "remove"]);
    expect(native.ids()).toEqual(["local:2", "local:3", "local:4"]);
    expect(native.index).toBe(1);
    expect(player.getState().track?.id).toBe("local:3");
  });

  it("removing the playing track starts the following one", () => {
    const { native, player } = setup();
    void player.playQueue(five, 1);
    native.status();
    player.remove(1);
    expect(player.getState().track?.id).toBe("local:3");
    expect(native.list[native.index]?.id).toBe("local:3");
    expect(native.ids()).toEqual(["local:1", "local:3", "local:4", "local:5"]);
  });

  it("reordering keeps the current track and native order in sync", () => {
    const { native, player } = setup();
    void player.playQueue(five, 0);
    native.status();
    player.move(4, 1);
    expect(player.queue.playOrder().map((t) => t.id)).toEqual(native.ids());
    expect(native.list[native.index]).toBe(player.getState().track);
    expect(native.playing).toBe(true);
  });

  it("shuffle reorders the upcoming tracks natively without restarting the current one", () => {
    const { native, player } = setup();
    let s = 3;
    const rng = () => (s = (s * 16807) % 2147483647) / 2147483647;
    const p2 = new QueuePlayer(native, { time: new FakeTime(), timers: new FakeTimers(), queue: new (player.queue.constructor as new (r: () => number) => typeof player.queue)(rng) });
    void p2.playQueue([1, 2, 3, 4, 5, 6, 7, 8].map((n) => track(n)), 3);
    native.status();
    const current = p2.getState().track;
    p2.setShuffle(true);
    expect(native.ids()).toEqual(p2.queue.playOrder().map((t) => t.id));
    expect(native.list[native.index]).toBe(current);
    expect(native.calls.filter((c) => c === "clear")).toHaveLength(1); // only the initial load cleared
    p2.setShuffle(false);
    expect(native.ids()).toEqual(["local:1", "local:2", "local:3", "local:4", "local:5", "local:6", "local:7", "local:8"]);
    expect(native.list[native.index]).toBe(current);
  });

  it("maps repeat modes to the native loop mode", () => {
    const { native, player } = setup();
    player.setRepeat("one");
    expect(native.loop).toBe("single");
    player.setRepeat("all");
    expect(native.loop).toBe("all");
    player.setRepeat("off");
    expect(native.loop).toBe("none");
  });

  it("pause, resume, seek and volume reach the native player and the clock", () => {
    const { native, player, time } = setup();
    void player.playQueue(five, 0);
    native.status();
    time.advance(2000);
    player.pause();
    expect(native.playing).toBe(false);
    expect(player.clock.getPositionMs()).toBe(2000);
    player.play();
    expect(native.playing).toBe(true);
    player.seek(90_000);
    expect(native.position).toBe(90_000);
    expect(player.clock.getPositionMs()).toBe(90_000);
    player.setVolume(5);
    expect(native.volume).toBe(1);
  });

  it("corrects clock drift from native position reports", () => {
    const { native, player, time } = setup();
    void player.playQueue(five, 0);
    native.status({ positionMs: 0 });
    time.advance(1000);
    native.status({ positionMs: 5000 }); // seek happened natively
    expect(player.clock.getPositionMs()).toBe(5000);
  });

  it("ignores stale status events from a previous track", () => {
    const { native, player } = setup();
    void player.playQueue(five, 0);
    native.status();
    player.next();
    native.status({ currentIndex: 0, positionMs: 170_000 });
    expect(player.clock.getPositionMs()).toBeLessThan(1000);
  });

  it("buffering freezes the clock and reports buffering", () => {
    const { native, player, time } = setup();
    void player.playQueue(five, 0);
    native.status({ playing: true });
    time.advance(1000);
    native.status({ playing: true, buffering: true, positionMs: 1000 });
    expect(player.getState().status).toBe("buffering");
    time.advance(5000);
    expect(player.clock.getPositionMs()).toBe(1000);
    native.status({ playing: true, buffering: false, positionMs: 1000 });
    expect(player.getState().status).toBe("playing");
  });

  it("reports an error when a track never loads, and recovers on the next track", () => {
    const { native, player, timers } = setup();
    void player.playQueue(five, 0);
    timers.advance(5001);
    expect(player.getState().status).toBe("error");
    expect(player.getState().error).toMatch(/Could not load/);
    expect(native.playing).toBe(false);
    player.next();
    native.status({ currentIndex: 1, playing: true });
    expect(player.getState().status).toBe("playing");
  });

  it("finishing the last track pauses at the start, and play restarts it", () => {
    const { native, player } = setup();
    void player.playQueue(five.slice(0, 2), 1);
    native.status();
    native.status({ didJustFinish: true, playing: false });
    expect(player.getState().status).toBe("paused");
    player.play();
    expect(native.position).toBe(0);
    expect(player.getState().status).toBe("playing");
  });

  it("does not treat the end of the queue as finished when repeat is on", () => {
    const { native, player } = setup();
    void player.playQueue(five.slice(0, 2), 1);
    player.setRepeat("all");
    native.status();
    native.status({ didJustFinish: true, playing: true });
    expect(player.getState().status).toBe("playing");
  });

  it("refuses tracks that cannot play in Sonora", () => {
    const { native, player } = setup();
    void player.playQueue([track(1, "spotify"), track(2, "spotify")], 0);
    expect(player.getState().status).toBe("error");
    expect(native.list).toHaveLength(0);
    void player.playQueue([track(1, "spotify"), track(2, "local")], 0);
    expect(native.ids()).toEqual(["local:2"]);
    expect(player.getState().error).toBeUndefined();
  });

  it("stop clears everything and removes system controls", () => {
    const { native, player } = setup();
    void player.playQueue(five, 0);
    player.stop();
    expect(native.list).toHaveLength(0);
    expect(native.nowPlaying).toBeUndefined();
    expect(player.getState().status).toBe("idle");
  });
});
