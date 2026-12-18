import type { TimedWord } from "../lyrics/timeline";
import type { GraphEdge, Scene } from "./types";

/**
 * The "reveal" model: words are not on screen until they are sung.
 *
 *   dot      a small dim star appears, and the connecting line starts to draw toward it
 *   pop      when the word starts it grows large and bright and stays that way while it is sung
 *   settle   afterwards it shrinks to a small label that stays until the phrase ends
 *   clear    the phrase's whole constellation fades when the next phrase begins
 *
 * Everything here is a pure function of (word timing, playback position). Seeking, pausing and
 * track changes need no special handling. Timing only comes from the lyrics: when word timing was
 * estimated, the UI says so; nothing here invents timestamps.
 */
export interface RevealStyle {
  /** Size of a word while it is sung, as a multiple of its resting size. */
  bigScale: number;
  popMs: number;
  /** A very short word still stays big at least this long so it can be read. */
  minHoldMs: number;
  /** Time to shrink from big to resting size. */
  settleMs: number;
  dotLeadMinMs: number;
  dotLeadMaxMs: number;
  firstDotLeadMs: number;
  /** A phrase begins this long before its first word, so its first dot can appear. */
  sceneLeadMs: number;
  /** How long a finished phrase stays before fading out when no new phrase follows. */
  sceneHoldMs: number;
  sceneFadeMs: number;
  /** Opacity of a resting short word. Held words rest a little brighter. */
  restOpacity: number;
}

export const DEFAULT_REVEAL: RevealStyle = {
  bigScale: 3,
  popMs: 150,
  minHoldMs: 380,
  settleMs: 700,
  dotLeadMinMs: 120,
  dotLeadMaxMs: 450,
  firstDotLeadMs: 300,
  sceneLeadMs: 300,
  sceneHoldMs: 2200,
  sceneFadeMs: 700,
  restOpacity: 0.55,
};

const clamp01 = (x: number): number => (x < 0 ? 0 : x > 1 ? 1 : x);
const lerp = (a: number, b: number, t: number): number => a + (b - a) * t;
const easeOut = (t: number): number => 1 - (1 - t) * (1 - t);
const easeInOut = (t: number): number => t * t * (3 - 2 * t);

export interface SceneTimes {
  startMs: number;
  endMs: number;
}

/** First word start and last word end of a scene; undefined when none of its words has timing. */
export function sceneTimes(scene: Scene, words: ReadonlyMap<string, TimedWord>): SceneTimes | undefined {
  let start = Number.POSITIVE_INFINITY;
  let end = Number.NEGATIVE_INFINITY;
  for (const n of scene.nodes) {
    const w = words.get(n.id);
    if (!w) continue;
    start = Math.min(start, w.startMs);
    end = Math.max(end, w.endMs, w.startMs);
  }
  return Number.isFinite(start) ? { startMs: start, endMs: end } : undefined;
}

export interface ScenePick {
  /** Index into the scenes array, or -1 when nothing should be shown yet. */
  index: number;
  /** 0..1, less than 1 while the last phrase fades out at the end of a song or a long pause. */
  alpha: number;
}

export function pickScene(times: readonly (SceneTimes | undefined)[], posMs: number, style: RevealStyle = DEFAULT_REVEAL): ScenePick {
  let index = -1;
  let prevEnd = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < times.length; i++) {
    const t = times[i];
    if (!t) continue;
    const gap = t.startMs - prevEnd;
    const lead = Math.min(style.sceneLeadMs, Math.max(0, gap));
    if (t.startMs - lead <= posMs) index = i;
    else break;
    prevEnd = t.endMs;
  }
  if (index < 0) return { index: -1, alpha: 0 };
  const t = times[index] as SceneTimes;
  const nextStarts = times.slice(index + 1).some((x) => x !== undefined);
  if (nextStarts) return { index, alpha: 1 };
  const over = posMs - (t.endMs + style.sceneHoldMs);
  return { index, alpha: over <= 0 ? 1 : clamp01(1 - over / style.sceneFadeMs) };
}

/** How long before a word starts its dot appears and its line begins to draw. */
export function dotLead(word: TimedWord, prevStartMs: number | undefined, style: RevealStyle = DEFAULT_REVEAL): number {
  if (prevStartMs === undefined) return style.firstDotLeadMs;
  return Math.min(style.dotLeadMaxMs, Math.max(style.dotLeadMinMs, word.startMs - prevStartMs));
}

/** 0..1: how long a word was held. Held words rest larger and brighter. */
function longness(word: TimedWord): number {
  return clamp01((word.endMs - word.startMs - 400) / 1600);
}

export interface RevealNode {
  visible: boolean;
  /** True while only the dot exists and the word has not been sung yet. */
  arriving: boolean;
  /** Overall opacity of the star and label. */
  opacity: number;
  /** Label size relative to the resting font size (1 = resting; style.bigScale while sung). */
  scale: number;
  /** Star size relative to the resting star. */
  starScale: number;
  /** 0..1: how "lit" (bright, large) the word is. */
  emphasis: number;
  labelOpacity: number;
  /** 0..1: focus ring around the star of the word being sung. */
  ring: number;
}

const INVISIBLE: RevealNode = { visible: false, arriving: false, opacity: 0, scale: 1, starScale: 1, emphasis: 0, labelOpacity: 0, ring: 0 };

export function revealNode(word: TimedWord, prevStartMs: number | undefined, posMs: number, style: RevealStyle = DEFAULT_REVEAL): RevealNode {
  const lead = dotLead(word, prevStartMs, style);
  if (posMs < word.startMs - lead) return INVISIBLE;
  if (posMs < word.startMs) {
    const k = easeInOut(clamp01((posMs - (word.startMs - lead)) / lead));
    return { visible: true, arriving: true, opacity: 0.25 + 0.35 * k, scale: 1, starScale: 0.7, emphasis: 0, labelOpacity: 0, ring: 0 };
  }
  const dur = Math.max(0, word.endMs - word.startMs);
  const L = longness(word);
  // Words without their own timing all share their line's window; do not pop all of them huge at once.
  const big = word.wordLevel ? style.bigScale : Math.min(1.5, style.bigScale);
  const restScale = 1 + 0.55 * L;
  const restStar = 1 + 0.4 * L;
  const restOpacity = Math.min(0.9, style.restOpacity + 0.2 * L);
  const hold = Math.max(dur, style.minHoldMs);
  const age = posMs - word.startMs;
  if (age < hold) {
    const g = easeOut(clamp01(age / style.popMs));
    return { visible: true, arriving: false, opacity: 1, scale: lerp(1, big, g), starScale: lerp(0.7, 1.7, g), emphasis: 1, labelOpacity: clamp01(age / 100), ring: 1 };
  }
  const k = easeInOut(clamp01((age - hold) / style.settleMs));
  return {
    visible: true,
    arriving: false,
    opacity: lerp(1, restOpacity, k),
    scale: lerp(big, restScale, k),
    starScale: lerp(1.7, restStar, k),
    emphasis: 1 - k,
    labelOpacity: 1,
    ring: 1 - clamp01((age - hold) / 220),
  };
}

export interface RevealEdge {
  /** 0..1 how much of the line has been drawn, from the earlier word toward the later one. */
  progress: number;
  opacity: number;
  glow: number;
}

/**
 * A connection draws toward the later word as that word is about to be sung (so the line seems to
 * reach for it), is bright while it is sung, then settles to a faint resting line.
 */
export function revealEdge(
  later: TimedWord,
  prevStartOfLater: number | undefined,
  kind: GraphEdge["kind"],
  posMs: number,
  style: RevealStyle = DEFAULT_REVEAL,
): RevealEdge {
  const lead = dotLead(later, prevStartOfLater, style);
  const begin = later.startMs - lead;
  if (posMs < begin) return { progress: 0, opacity: 0, glow: 0 };
  const progress = easeInOut(clamp01((posMs - begin) / (lead + 100)));
  const hold = Math.max(later.endMs - later.startMs, style.minHoldMs);
  const age = posMs - later.startMs;
  const k = age > hold ? easeInOut(clamp01((age - hold) / style.settleMs)) : 0;
  const resting = kind === "sequential" ? 0.5 : 0.32;
  return {
    progress,
    opacity: lerp(0.9, resting, k) * Math.min(1, progress * 3),
    glow: progress < 1 ? 0.9 : (1 - k) * 0.6,
  };
}

/**
 * 0..1 energy that jumps at each word onset and decays, used to make the screen-edge glow pulse
 * with the lyrics. (Lyric-driven, not audio-driven.) `starts` must be sorted ascending.
 */
export function onsetEnergy(starts: readonly number[], posMs: number, decayMs = 420): number {
  let lo = 0;
  let hi = starts.length - 1;
  let last = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if ((starts[mid] as number) <= posMs) {
      last = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  let energy = 0;
  for (let i = last; i >= 0 && i > last - 4; i--) {
    const age = posMs - (starts[i] as number);
    if (age > decayMs * 5) break;
    energy += Math.exp(-age / decayMs) * (i === last ? 1 : 0.5);
  }
  return Math.min(1, energy);
}
