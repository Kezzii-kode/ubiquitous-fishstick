import type { LyricSyllable, LyricWord, Lyrics } from "./types";

/**
 * Personal timing corrections stored beside (never inside) provider data.
 * Applying them yields a new Lyrics value; the original is untouched.
 */
export interface TimingCorrections {
  /** Shift the whole song (positive = later). */
  globalOffsetMs?: number;
  /** Shift one line, by line index. */
  lineOffsetsMs?: Record<number, number>;
  /** Replace a word's start/end by id. */
  wordOverrides?: Record<string, { startMs?: number; endMs?: number }>;
}

const clamp0 = (n: number): number => Math.max(0, Math.round(n));

export function applyCorrections(lyrics: Lyrics, c: TimingCorrections): Lyrics {
  const global = c.globalOffsetMs ?? 0;
  const hasAny = global !== 0 || c.lineOffsetsMs !== undefined || c.wordOverrides !== undefined;
  if (!hasAny || lyrics.syncLevel === "none") return lyrics;

  const lines = lyrics.lines.map((line) => {
    const shift = global + (c.lineOffsetsMs?.[line.index] ?? 0);
    const words = line.words.map((w): LyricWord => {
      const out: LyricWord = { ...w };
      if (w.startMs !== undefined) out.startMs = clamp0(w.startMs + shift);
      if (w.endMs !== undefined) out.endMs = clamp0(w.endMs + shift);
      if (w.syllables) {
        out.syllables = w.syllables.map((s): LyricSyllable => {
          const ns: LyricSyllable = { text: s.text, startMs: clamp0(s.startMs + shift) };
          if (s.endMs !== undefined) ns.endMs = clamp0(s.endMs + shift);
          return ns;
        });
      }
      const o = c.wordOverrides?.[w.id];
      if (o) {
        if (o.startMs !== undefined) out.startMs = clamp0(o.startMs);
        if (o.endMs !== undefined) out.endMs = clamp0(o.endMs);
        if (out.timing === "none") out.timing = "genuine";
      }
      return out;
    });
    return {
      ...line,
      startMs: line.startMs === undefined ? undefined : clamp0(line.startMs + shift),
      endMs: line.endMs === undefined ? undefined : clamp0(line.endMs + shift),
      words,
    };
  });

  return { ...lyrics, lines, source: { ...lyrics.source, provider: `${lyrics.source.provider} + your timing` } };
}
