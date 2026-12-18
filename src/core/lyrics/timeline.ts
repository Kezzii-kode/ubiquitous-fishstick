import type { Lyrics, TimingKind } from "./types";

export type WordPhase = "upcoming" | "next" | "current" | "past";

export interface TimedWord {
  id: string;
  lineIndex: number;
  wordIndex: number;
  /** Effective start/end used for animation. For line-only lyrics these are the line's bounds. */
  startMs: number;
  endMs: number;
  timing: TimingKind;
  /** True when the word has its own timestamps (genuine or estimated), not just its line's. */
  wordLevel: boolean;
  syllables?: { startMs: number; endMs: number }[];
}

export interface WordState {
  phase: WordPhase;
  /** 0..1 illumination progress through the word (1 once finished). */
  progress: number;
  /** Per-syllable progress when real syllable timing exists. */
  syllableProgress?: number[];
}

export interface ActivePosition {
  lineIndex: number; // -1 before the first line
  wordIndex: number; // -1 when no word-level timing or before the first word
}

/**
 * Pure lookup structure over a Lyrics document. All queries take a playback position taken from
 * the playback clock; nothing here owns a timer, so seeks, pauses and track changes need no special handling.
 */
export class LyricsTimeline {
  readonly words: TimedWord[] = [];
  /** Index into `words` for the first word of each line (or -1 when the line has none). */
  private lineFirstWord: number[] = [];
  private lineStarts: number[] = [];
  readonly isTimed: boolean;

  constructor(readonly lyrics: Lyrics) {
    this.isTimed = lyrics.syncLevel !== "none";
    lyrics.lines.forEach((line, li) => {
      this.lineStarts.push(line.startMs ?? Number.POSITIVE_INFINITY);
      this.lineFirstWord.push(line.words.length > 0 ? this.words.length : -1);
      const lineStart = line.startMs;
      const lineEnd = line.endMs ?? lineStart;
      line.words.forEach((w, wi) => {
        const hasOwn = w.startMs !== undefined && w.timing !== "none";
        let start = hasOwn ? (w.startMs as number) : lineStart;
        if (start === undefined) return; // untimed line: not part of the timeline
        const nextOwn = line.words[wi + 1]?.startMs;
        let end = w.endMs ?? (hasOwn ? (nextOwn ?? lineEnd) : lineEnd);
        if (end === undefined || end < start) end = start;
        const tw: TimedWord = {
          id: w.id,
          lineIndex: li,
          wordIndex: wi,
          startMs: start,
          endMs: end,
          timing: w.timing,
          wordLevel: hasOwn,
        };
        if (w.syllables && w.syllables.length > 0) {
          tw.syllables = w.syllables.map((s, si) => {
            const sEnd = s.endMs ?? w.syllables?.[si + 1]?.startMs ?? end ?? s.startMs;
            return { startMs: s.startMs, endMs: Math.max(sEnd, s.startMs) };
          });
        }
        start = tw.startMs;
        this.words.push(tw);
      });
    });
  }

  /** Index of the last line whose start is <= position, or -1. */
  activeLineIndex(positionMs: number): number {
    if (!this.isTimed) return -1;
    let lo = 0;
    let hi = this.lineStarts.length - 1;
    let ans = -1;
    while (lo <= hi) {
      const mid = (lo + hi) >> 1;
      if ((this.lineStarts[mid] as number) <= positionMs) {
        ans = mid;
        lo = mid + 1;
      } else hi = mid - 1;
    }
    return ans;
  }

  /** The active word: last word-level word that has started. -1 when lyrics are line-level only. */
  active(positionMs: number): ActivePosition {
    const lineIndex = this.activeLineIndex(positionMs);
    if (lineIndex < 0) return { lineIndex: -1, wordIndex: -1 };
    const first = this.lineFirstWord[lineIndex] ?? -1;
    if (first < 0) return { lineIndex, wordIndex: -1 };
    let wordIndex = -1;
    for (let i = first; i < this.words.length; i++) {
      const w = this.words[i] as TimedWord;
      if (w.lineIndex !== lineIndex) break;
      if (!w.wordLevel) return { lineIndex, wordIndex: -1 };
      if (w.startMs <= positionMs) wordIndex = w.wordIndex;
      else break;
    }
    return { lineIndex, wordIndex };
  }

  /** Illumination state for a single word at a position. */
  stateOf(word: TimedWord, positionMs: number, activeLine: number): WordState {
    const { startMs, endMs } = word;
    if (positionMs < startMs) {
      const nextLine = word.lineIndex === activeLine + 1 || word.lineIndex === activeLine;
      return { phase: nextLine ? "next" : "upcoming", progress: 0, ...this.zeroSyllables(word) };
    }
    if (positionMs >= endMs && endMs > startMs) {
      return { phase: "past", progress: 1, ...this.fullSyllables(word) };
    }
    if (endMs <= startMs) {
      // Zero-length word (no known end): current until the next word/line begins.
      const nextStart = this.words[this.words.indexOf(word) + 1]?.startMs;
      const stillCurrent = nextStart === undefined || positionMs < nextStart;
      return stillCurrent
        ? { phase: "current", progress: 1, ...this.fullSyllables(word) }
        : { phase: "past", progress: 1, ...this.fullSyllables(word) };
    }
    const progress = (positionMs - startMs) / (endMs - startMs);
    const state: WordState = { phase: "current", progress };
    if (word.syllables) {
      state.syllableProgress = word.syllables.map((s) => {
        if (positionMs <= s.startMs) return 0;
        if (positionMs >= s.endMs || s.endMs <= s.startMs) return 1;
        return (positionMs - s.startMs) / (s.endMs - s.startMs);
      });
    }
    return state;
  }

  /** States for every word at a position, in `words` order. */
  states(positionMs: number): WordState[] {
    const line = this.activeLineIndex(positionMs);
    return this.words.map((w) => this.stateOf(w, positionMs, line));
  }

  private zeroSyllables(w: TimedWord): { syllableProgress?: number[] } {
    return w.syllables ? { syllableProgress: w.syllables.map(() => 0) } : {};
  }
  private fullSyllables(w: TimedWord): { syllableProgress?: number[] } {
    return w.syllables ? { syllableProgress: w.syllables.map(() => 1) } : {};
  }
}
