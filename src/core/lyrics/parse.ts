import type { LyricLine, LyricSyllable, LyricWord, Lyrics, LyricsSource, SyncLevel } from "./types";

const LINE_TAG = /^\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/;
const META_TAG = /^\[([a-zA-Z#]+):([^\]]*)\]\s*$/;
const WORD_TAG = /<(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?>/g;

function toMs(min: string, sec: string, frac: string | undefined): number {
  let ms = 0;
  if (frac !== undefined) {
    // "5" -> 500ms, "50" -> 500ms, "500" -> 500ms (fraction of a second, not hundredths)
    ms = Math.round(Number(`0.${frac}`) * 1000);
  }
  return Number(min) * 60_000 + Number(sec) * 1000 + ms;
}

interface Segment {
  startMs: number;
  text: string;
}

/** Split text containing `<mm:ss.xx>` tags into timed segments plus an optional trailing end tag. */
function splitWordTags(body: string): { segments: Segment[]; trailingEndMs?: number } | undefined {
  WORD_TAG.lastIndex = 0;
  const tags: { index: number; length: number; ms: number }[] = [];
  let m: RegExpExecArray | null;
  while ((m = WORD_TAG.exec(body)) !== null) {
    tags.push({ index: m.index, length: m[0].length, ms: toMs(m[1] ?? "0", m[2] ?? "0", m[3]) });
  }
  if (tags.length === 0) return undefined;

  const segments: Segment[] = [];
  let trailingEndMs: number | undefined;
  tags.forEach((tag, i) => {
    const textStart = tag.index + tag.length;
    const textEnd = i + 1 < tags.length ? (tags[i + 1] as { index: number }).index : body.length;
    const text = body.slice(textStart, textEnd);
    if (text.trim() === "" && i + 1 >= tags.length) {
      trailingEndMs = tag.ms; // a final tag with no text marks the end of the previous segment
    } else if (text !== "") {
      segments.push({ startMs: tag.ms, text });
    }
  });
  return { segments, trailingEndMs };
}

/**
 * Group segments into words. Segments separated by whitespace are different words;
 * segments with no whitespace between them are syllable fragments of the same word.
 */
function segmentsToWords(
  lineIndex: number,
  segments: Segment[],
  trailingEndMs: number | undefined,
): { words: LyricWord[]; hasSyllables: boolean } {
  interface Frag {
    text: string;
    startMs: number;
  }
  const groups: Frag[][] = [];
  let current: Frag[] = [];
  const flush = () => {
    if (current.length > 0) groups.push(current);
    current = [];
  };

  for (const seg of segments) {
    const leadingSpace = /^\s/.test(seg.text);
    const trailingSpace = /\s$/.test(seg.text);
    const trimmed = seg.text.trim();
    if (leadingSpace) flush();
    if (trimmed !== "") current.push({ text: trimmed, startMs: seg.startMs });
    if (trailingSpace) flush();
    // A segment containing internal whitespace is kept as one chunk: we cannot know timing inside it.
  }
  flush();

  const words: LyricWord[] = [];
  let hasSyllables = false;
  groups.forEach((frags, wi) => {
    const first = frags[0] as Frag;
    const nextGroupStart = groups[wi + 1]?.[0]?.startMs;
    const endMs = nextGroupStart ?? trailingEndMs;
    const word: LyricWord = {
      id: `l${lineIndex}w${wi}`,
      text: frags.map((f) => f.text).join(""),
      startMs: first.startMs,
      endMs,
      timing: "genuine",
    };
    if (frags.length > 1) {
      hasSyllables = true;
      word.syllables = frags.map((f, si): LyricSyllable => {
        const nextFrag = frags[si + 1];
        const syl: LyricSyllable = { text: f.text, startMs: f.startMs };
        const end = nextFrag?.startMs ?? endMs;
        if (end !== undefined) syl.endMs = end;
        return syl;
      });
    }
    words.push(word);
  });
  return { words, hasSyllables };
}

function plainWords(lineIndex: number, text: string): LyricWord[] {
  return text
    .split(/\s+/)
    .filter((w) => w.length > 0)
    .map((w, wi) => ({ id: `l${lineIndex}w${wi}`, text: w, timing: "none" as const }));
}

export interface ParseOptions {
  source?: LyricsSource;
}

const DEFAULT_SOURCE: LyricsSource = { provider: "Unknown" };

/** Plain text lyrics: no timing at all. Blank lines are kept out; sections are not inferred. */
export function parsePlain(text: string, opts: ParseOptions = {}): Lyrics {
  const lines: LyricLine[] = [];
  for (const raw of text.split(/\r?\n/)) {
    const t = raw.trim();
    if (t === "") continue;
    const index = lines.length;
    lines.push({ id: `l${index}`, index, text: t, words: plainWords(index, t) });
  }
  return { syncLevel: "none", lines, source: opts.source ?? DEFAULT_SOURCE, estimated: false, meta: {} };
}

/**
 * Parse standard or enhanced LRC. The sync level is whatever the data actually contains:
 * a file with no word tags is "line", with word tags is "word", with tags inside words is "syllable".
 * A file with no timestamps at all falls back to plain text.
 */
export function parseLrc(text: string, opts: ParseOptions = {}): Lyrics {
  const meta: Record<string, string> = {};
  interface RawLine {
    startMs: number;
    body: string;
  }
  const raws: RawLine[] = [];
  let offsetMs = 0;

  for (const rawLine of text.split(/\r?\n/)) {
    let rest = rawLine.trim();
    if (rest === "") continue;

    const starts: number[] = [];
    for (;;) {
      const m = LINE_TAG.exec(rest);
      if (!m) break;
      starts.push(toMs(m[1] ?? "0", m[2] ?? "0", m[3]));
      rest = rest.slice(m[0].length);
    }
    if (starts.length === 0) {
      const mm = META_TAG.exec(rest);
      if (mm) {
        const key = (mm[1] as string).toLowerCase();
        const value = (mm[2] as string).trim();
        meta[key] = value;
        if (key === "offset") {
          const n = Number(value);
          if (Number.isFinite(n)) offsetMs = n;
        }
      }
      continue;
    }
    for (const startMs of starts) raws.push({ startMs, body: rest.trim() });
  }

  if (raws.length === 0) {
    const plain = parsePlain(text.replace(/^\[[^\]]*\]\s*$/gm, ""), opts);
    plain.meta = meta;
    return plain;
  }

  // LRC offset: positive values make lyrics appear sooner, i.e. subtract from timestamps.
  const shift = (ms: number): number => Math.max(0, ms - offsetMs);
  raws.sort((a, b) => a.startMs - b.startMs);

  let level: SyncLevel = "line";
  const lines: LyricLine[] = [];
  raws.forEach((raw) => {
    const index = lines.length;
    const split = splitWordTags(raw.body);
    let words: LyricWord[];
    let plainText: string;
    if (split && split.segments.length > 0) {
      const { words: ws, hasSyllables } = segmentsToWords(index, split.segments, split.trailingEndMs);
      words = ws.map((w) => shiftWord(w, shift));
      plainText = words.map((w) => w.text).join(" ");
      if (hasSyllables) level = "syllable";
      else if (level === "line") level = "word";
    } else {
      plainText = raw.body.replace(WORD_TAG, "").trim();
      words = plainWords(index, plainText);
    }
    lines.push({ id: `l${index}`, index, text: plainText, startMs: shift(raw.startMs), words });
  });

  // Line end = next line start; the last line has no known end.
  lines.forEach((line, i) => {
    const next = lines[i + 1];
    const lastWord = line.words[line.words.length - 1];
    const wordEnd = lastWord?.endMs;
    if (wordEnd !== undefined) line.endMs = wordEnd;
    else if (next?.startMs !== undefined) line.endMs = next.startMs;
  });

  return { syncLevel: level, lines, source: opts.source ?? DEFAULT_SOURCE, estimated: false, meta };
}

function shiftWord(w: LyricWord, shift: (ms: number) => number): LyricWord {
  const out: LyricWord = { ...w };
  if (w.startMs !== undefined) out.startMs = shift(w.startMs);
  if (w.endMs !== undefined) out.endMs = shift(w.endMs);
  if (w.syllables) {
    out.syllables = w.syllables.map((s) => {
      const ns: LyricSyllable = { text: s.text, startMs: shift(s.startMs) };
      if (s.endMs !== undefined) ns.endMs = shift(s.endMs);
      return ns;
    });
  }
  return out;
}

/** Choose a parser from the content. */
export function parseLyricsText(text: string, opts: ParseOptions = {}): Lyrics {
  return LINE_TAG.test(text.trimStart()) || /^\s*\[\d{1,3}:\d{2}/m.test(text) ? parseLrc(text, opts) : parsePlain(text, opts);
}
