/**
 * Lyrics data model. Timing is only ever recorded when a source supplied it.
 *  - none:     plain text, no timestamps
 *  - line:     one timestamp per line
 *  - word:     timestamps per word
 *  - syllable: timestamps per syllable fragment inside words
 */
export type SyncLevel = "none" | "line" | "word" | "syllable";

/** Where a word's timing came from. "estimated" is derived by Sonora and must be labelled in UI. */
export type TimingKind = "genuine" | "estimated" | "none";

export interface LyricSyllable {
  text: string;
  startMs: number;
  /** Absent when the source gave no explicit end; consumers derive it from the next boundary. */
  endMs?: number;
}

export interface LyricWord {
  /** Stable within a lyrics document: `l{line}w{word}` */
  id: string;
  text: string;
  startMs?: number;
  endMs?: number;
  timing: TimingKind;
  /** Present only when the source supplied sub-word timestamps. */
  syllables?: LyricSyllable[];
}

export interface LyricLine {
  id: string;
  index: number;
  text: string;
  startMs?: number;
  endMs?: number;
  words: LyricWord[];
}

export interface LyricsSource {
  /** e.g. "LRCLIB", "User correction", "Local file" */
  provider: string;
  providerId?: string;
  url?: string;
  /** Required attribution text, when the provider asks for it. */
  attribution?: string;
}

export interface Lyrics {
  syncLevel: SyncLevel;
  lines: LyricLine[];
  source: LyricsSource;
  /** True when word timing was derived by Sonora (never set by a parser). */
  estimated: boolean;
  /** Parsed metadata tags such as ar/ti/al, when present. */
  meta: Record<string, string>;
}

export const SYNC_RANK: Record<SyncLevel, number> = { none: 0, line: 1, word: 2, syllable: 3 };
