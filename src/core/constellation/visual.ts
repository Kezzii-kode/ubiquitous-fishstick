import type { TimedWord, WordState } from "../lyrics/timeline";
import type { GraphEdge } from "./types";

/** User-tunable behavior of the lit/unlit states. All fields have working defaults. */
export interface VisualStyle {
  /** Brightness of words not yet reached. */
  upcomingOpacity: number;
  /** Brightness of the words coming next. */
  nextOpacity: number;
  /** Floor that past words fade toward. */
  pastFloor: number;
  /** Time constant (ms) of the fade after a word finishes. */
  pastFadeMs: number;
  /** Peak glow radius multiplier on the active word. */
  glow: number;
  /** Peak scale pulse on the active word (0.15 = +15%). */
  activeScale: number;
}

export const DEFAULT_STYLE: VisualStyle = {
  upcomingOpacity: 0.16,
  nextOpacity: 0.38,
  pastFloor: 0.34,
  pastFadeMs: 5000,
  glow: 1,
  activeScale: 0.12,
};

export interface NodeVisual {
  /** Text/node opacity 0..1. */
  opacity: number;
  /** 0..1 of the node's color fill that is "lit" (syllable-aware). */
  lit: number;
  glow: number;
  scale: number;
  /** Lit fraction per syllable when real syllable timing exists. */
  syllableLit?: number[];
}

const ease = (t: number): number => t * t * (3 - 2 * t);

export function nodeVisual(word: TimedWord, state: WordState, positionMs: number, style: VisualStyle = DEFAULT_STYLE): NodeVisual {
  switch (state.phase) {
    case "upcoming":
      return { opacity: style.upcomingOpacity, lit: 0, glow: 0, scale: 1 };
    case "next":
      return { opacity: style.nextOpacity, lit: 0, glow: 0.1 * style.glow, scale: 1 };
    case "current": {
      const p = ease(Math.min(1, Math.max(0, state.progress)));
      const v: NodeVisual = {
        opacity: 0.55 + 0.45 * p,
        lit: state.progress,
        glow: style.glow * (0.4 + 0.6 * p),
        scale: 1 + style.activeScale * Math.sin(Math.PI * Math.min(1, state.progress)),
      };
      if (state.syllableProgress) v.syllableLit = state.syllableProgress;
      return v;
    }
    case "past": {
      const age = Math.max(0, positionMs - word.endMs);
      const k = Math.exp(-age / Math.max(1, style.pastFadeMs));
      const opacity = style.pastFloor + (1 - style.pastFloor) * k;
      const v: NodeVisual = { opacity, lit: 1, glow: style.glow * 0.5 * k, scale: 1 };
      if (state.syllableProgress) v.syllableLit = state.syllableProgress.map(() => 1);
      return v;
    }
  }
}

export interface EdgeVisual {
  opacity: number;
  /** Where the traveling light front is along the edge, 0..1 (from -> to). 0 means unlit. */
  lightFront: number;
  glow: number;
}

/**
 * An edge lights as the word it leads into is sung: the light front travels from the earlier
 * word toward the later one, completes when that word finishes, then fades like past words.
 */
export function edgeVisual(
  edge: GraphEdge,
  words: Map<string, { word: TimedWord; state: WordState }>,
  positionMs: number,
  style: VisualStyle = DEFAULT_STYLE,
): EdgeVisual {
  const a = words.get(edge.from);
  const b = words.get(edge.to);
  if (!a || !b) return { opacity: 0, lightFront: 0, glow: 0 };
  // Orient by time so the light always travels forward in the song.
  const [first, second] = a.word.startMs <= b.word.startMs ? [a, b] : [b, a];
  const base = style.upcomingOpacity * 0.6;

  if (second.state.phase === "current") {
    const front = ease(Math.min(1, Math.max(0, second.state.progress)));
    return { opacity: 0.35 + 0.6 * front, lightFront: front, glow: style.glow * 0.8 };
  }
  if (second.state.phase === "past") {
    const age = Math.max(0, positionMs - second.word.endMs);
    const k = Math.exp(-age / Math.max(1, style.pastFadeMs));
    return { opacity: style.pastFloor * 0.6 + (0.95 - style.pastFloor * 0.6) * k, lightFront: 1, glow: style.glow * 0.4 * k };
  }
  const near = first.state.phase !== "upcoming" && second.state.phase === "next";
  return { opacity: near ? style.nextOpacity * 0.6 : base, lightFront: 0, glow: 0 };
}
