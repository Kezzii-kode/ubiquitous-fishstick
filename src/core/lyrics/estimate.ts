import type { LyricLine, LyricWord, Lyrics } from "./types";

export interface EstimateOptions {
  /** Used to bound the final line, whose end is otherwise unknown. */
  trackDurationMs?: number;
  /** Cap for a line whose end is unknown or implausibly long (instrumental gaps). */
  maxLineMs?: number;
}

/**
 * Optional mode for line-synced lyrics: spread each line's words across the line's time span,
 * weighted by word length. Every resulting word is marked timing: "estimated" and the document
 * is flagged `estimated: true`; syncLevel stays "line". Never applied to word/syllable lyrics.
 */
export function estimateWordTiming(lyrics: Lyrics, opts: EstimateOptions = {}): Lyrics {
  if (lyrics.syncLevel !== "line") return lyrics;
  const maxLine = opts.maxLineMs ?? 8000;

  const lines: LyricLine[] = lyrics.lines.map((line, i) => {
    const lineStart = line.startMs;
    if (lineStart === undefined || line.words.length === 0) return line;
    const next = lyrics.lines[i + 1]?.startMs;
    let end = line.endMs ?? next ?? opts.trackDurationMs ?? lineStart + 4000;
    end = Math.min(end, lineStart + maxLine);
    if (end <= lineStart) return line;

    const weights = line.words.map((w) => Math.max(1, w.text.length));
    const total = weights.reduce((a, b) => a + b, 0);
    let cursor = lineStart;
    const words: LyricWord[] = line.words.map((w, wi) => {
      const span = ((end - lineStart) * (weights[wi] as number)) / total;
      const start = Math.round(cursor);
      cursor += span;
      return { ...w, startMs: start, endMs: Math.round(cursor), timing: "estimated" };
    });
    return { ...line, endMs: end, words };
  });

  return { ...lyrics, lines, estimated: true };
}
