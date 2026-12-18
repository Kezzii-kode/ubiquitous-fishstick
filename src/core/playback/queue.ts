import type { Track } from "../providers/types";

export type RepeatMode = "off" | "all" | "one";

export interface QueueSnapshot {
  items: readonly Track[];
  currentIndex: number; // -1 when nothing is current
  shuffle: boolean;
  repeat: RepeatMode;
}

/**
 * Pure queue model. Shuffle works on a permutation of play order so the visible
 * queue ordering is preserved and toggling shuffle off restores natural order.
 */
export class PlayQueue {
  private items: Track[] = [];
  private order: number[] = []; // play order: indexes into items
  private pos = -1; // position within `order`
  private shuffleOn = false;
  private repeatMode: RepeatMode = "off";
  private rng: () => number;

  constructor(rng: () => number = Math.random) {
    this.rng = rng;
  }

  get snapshot(): QueueSnapshot {
    return {
      items: this.items,
      currentIndex: this.currentIndex,
      shuffle: this.shuffleOn,
      repeat: this.repeatMode,
    };
  }

  get current(): Track | undefined {
    const i = this.currentIndex;
    return i >= 0 ? this.items[i] : undefined;
  }

  /** Position within the play order (differs from the visible index when shuffled). */
  get position(): number {
    return this.pos;
  }

  /** Tracks in the order they will actually play. */
  playOrder(): Track[] {
    return this.order.map((i) => this.items[i] as Track);
  }

  /** Move to a play-order position (used when a native player advances on its own). */
  jumpToPosition(position: number): Track | undefined {
    if (position < 0 || position >= this.order.length) return undefined;
    this.pos = position;
    return this.current;
  }

  get currentIndex(): number {
    return this.pos >= 0 && this.pos < this.order.length ? (this.order[this.pos] ?? -1) : -1;
  }

  /** Replace the queue and start at `startIndex`. */
  setQueue(tracks: Track[], startIndex = 0): void {
    this.items = [...tracks];
    const start = tracks.length === 0 ? -1 : Math.min(Math.max(startIndex, 0), tracks.length - 1);
    this.rebuildOrder(start);
  }

  add(track: Track): void {
    this.items.push(track);
    this.order.push(this.items.length - 1);
    if (this.pos === -1) this.pos = 0;
  }

  /** Insert directly after the current track in play order. */
  playNext(track: Track): void {
    if (this.items.length === 0) {
      this.add(track);
      return;
    }
    this.items.push(track);
    const newIndex = this.items.length - 1;
    this.order.splice(this.pos + 1, 0, newIndex);
  }

  remove(index: number): void {
    if (index < 0 || index >= this.items.length) return;
    const currentIdx = this.currentIndex;
    this.items.splice(index, 1);
    const orderPos = this.order.indexOf(index);
    this.order = this.order.filter((i) => i !== index).map((i) => (i > index ? i - 1 : i));
    if (this.items.length === 0) {
      this.pos = -1;
    } else if (currentIdx === index) {
      // Removed the current track: stay at the same play position (now the next track).
      this.pos = Math.min(orderPos, this.order.length - 1);
    } else {
      const newCurrent = currentIdx > index ? currentIdx - 1 : currentIdx;
      this.pos = this.order.indexOf(newCurrent);
    }
  }

  /** Reorder visible queue items (drag and drop). Keeps the current track current. */
  move(from: number, to: number): void {
    if (from === to || from < 0 || to < 0 || from >= this.items.length || to >= this.items.length) return;
    const currentIdx = this.currentIndex;
    const [item] = this.items.splice(from, 1);
    if (!item) return;
    this.items.splice(to, 0, item);
    const remap = (i: number): number => {
      if (i === from) return to;
      if (from < to && i > from && i <= to) return i - 1;
      if (from > to && i >= to && i < from) return i + 1;
      return i;
    };
    this.order = this.order.map(remap);
    if (currentIdx >= 0) this.pos = this.order.indexOf(remap(currentIdx));
  }

  clearUpcoming(): void {
    const keep = this.currentIndex;
    const track = keep >= 0 ? this.items[keep] : undefined;
    this.items = track ? [track] : [];
    this.order = track ? [0] : [];
    this.pos = track ? 0 : -1;
  }

  clear(): void {
    this.items = [];
    this.order = [];
    this.pos = -1;
  }

  setShuffle(on: boolean): void {
    if (on === this.shuffleOn) return;
    this.shuffleOn = on;
    this.rebuildOrder(this.currentIndex);
  }

  setRepeat(mode: RepeatMode): void {
    this.repeatMode = mode;
  }

  jumpTo(index: number): Track | undefined {
    const p = this.order.indexOf(index);
    if (p === -1) return undefined;
    this.pos = p;
    return this.current;
  }

  /**
   * Advance to the next track. `auto` is true when the previous track ended naturally,
   * in which case repeat-one replays the same track.
   */
  next(auto = false): Track | undefined {
    if (this.items.length === 0) return undefined;
    if (auto && this.repeatMode === "one") return this.current;
    if (this.pos + 1 < this.order.length) {
      this.pos += 1;
      return this.current;
    }
    if (this.repeatMode === "all") {
      if (this.shuffleOn) this.rebuildOrder(-1);
      this.pos = 0;
      return this.current;
    }
    return undefined; // end of queue
  }

  previous(): Track | undefined {
    if (this.items.length === 0) return undefined;
    if (this.pos > 0) {
      this.pos -= 1;
    } else if (this.repeatMode === "all") {
      this.pos = this.order.length - 1;
    }
    return this.current;
  }

  private rebuildOrder(currentIndex: number): void {
    const natural = this.items.map((_, i) => i);
    if (!this.shuffleOn) {
      this.order = natural;
      this.pos = currentIndex;
      return;
    }
    const rest = natural.filter((i) => i !== currentIndex);
    for (let i = rest.length - 1; i > 0; i--) {
      const j = Math.floor(this.rng() * (i + 1));
      const a = rest[i] as number;
      rest[i] = rest[j] as number;
      rest[j] = a;
    }
    if (currentIndex >= 0) {
      this.order = [currentIndex, ...rest];
      this.pos = 0;
    } else {
      this.order = rest;
      this.pos = rest.length > 0 ? 0 : -1;
    }
  }
}
