import { describe, expect, it } from "vitest";
import { buildScenes } from "../src/core/constellation/graph";
import { GROWTH_BIG, labelOffset, layoutGrowth } from "../src/core/constellation/growth";
import { layoutScene } from "../src/core/constellation/layout";
import { DEFAULT_REVEAL, dotLead, onsetEnergy, pickScene, revealEdge, revealNode, sceneTimes } from "../src/core/constellation/reveal";
import { estimateWordTiming } from "../src/core/lyrics/estimate";
import { parseLrc } from "../src/core/lyrics/parse";
import { LyricsTimeline, type TimedWord } from "../src/core/lyrics/timeline";

const word = (startMs: number, endMs: number, wordLevel = true): TimedWord => ({ id: `w${startMs}`, lineIndex: 0, wordIndex: 0, startMs, endMs, timing: wordLevel ? "genuine" : "none", wordLevel });
const R = DEFAULT_REVEAL;

function song(lines: number, wordsPerLine: number, gapSec = 4): string {
  const out: string[] = [];
  for (let l = 0; l < lines; l++) {
    const t = 10 + l * gapSec;
    const mm = String(Math.floor(t / 60)).padStart(2, "0");
    const ss = String(t % 60).padStart(2, "0");
    out.push(`[${mm}:${ss}.00]${Array.from({ length: wordsPerLine }, (_, w) => `word${l}x${w}`).join(" ")}`);
  }
  return out.join("\n");
}

describe("phrases (scenes of about 9-14 words)", () => {
  it("closes a phrase at a line boundary once it has enough words", () => {
    const scenes = buildScenes(parseLrc(song(10, 5)), { targetWords: 9, maxWords: 14 });
    expect(scenes.every((s) => s.nodes.length >= 5 && s.nodes.length <= 14)).toBe(true);
    expect(scenes.map((s) => s.nodes.length)).toEqual([10, 10, 10, 10, 10]);
    // each scene holds whole lines only
    for (const s of scenes) expect(new Set(s.nodes.map((n) => n.lineIndex)).size).toBe(s.lineIndices.length);
  });

  it("splits one very long line into near-equal phrases without losing or repeating a word", () => {
    const lyrics = parseLrc("[00:10.00]" + Array.from({ length: 31 }, (_, i) => `w${i}`).join(" "));
    const scenes = buildScenes(lyrics, { targetWords: 9, maxWords: 14 });
    expect(scenes.length).toBe(3);
    expect(scenes.map((s) => s.nodes.length)).toEqual([10, 11, 10]);
    const ids = scenes.flatMap((s) => s.nodes.map((n) => n.id));
    expect(ids).toEqual(lyrics.lines[0]!.words.map((w) => w.id));
  });

  it("can keep the old behavior of never splitting a line", () => {
    const lyrics = parseLrc("[00:10.00]" + Array.from({ length: 31 }, (_, i) => `w${i}`).join(" "));
    expect(buildScenes(lyrics, { targetWords: 9, maxWords: 14, splitLongLines: false })).toHaveLength(1);
  });
});

describe("growth layout", () => {
  const lyrics = parseLrc(song(2, 7));
  const scene = buildScenes(lyrics, { targetWords: 9, maxWords: 14 })[0]!;
  const W = 390;
  const H = 760;
  const safe = { top: 44, right: 22, bottom: 44, left: 22 };
  const run = (seed: number, density: "sparse" | "normal" | "dense" = "normal") => layoutGrowth({ nodes: scene.nodes, edges: [], kind: "growth", width: W, height: H, seed, safe, density });
  const star = (n: { x: number; y: number }, fs: number) => ({ x: n.x, y: n.y - labelOffset(fs) });

  it("is deterministic for a seed and different for another seed", () => {
    expect(run(3)).toEqual(run(3));
    expect(run(3).nodes[4]).not.toEqual(run(4).nodes[4]);
  });

  it("starts the phrase near the center and grows outward", () => {
    const r = run(11);
    const cx = W / 2;
    const cy = H / 2;
    const dist = (i: number) => {
      const s = star(r.nodes[i]!, r.fontSize);
      return Math.hypot((s.x - cx) / (W / 2), (s.y - cy) / (H / 2));
    };
    expect(dist(0)).toBeLessThan(0.15);
    const early = (dist(1) + dist(2) + dist(3)) / 3;
    const late = (dist(r.nodes.length - 1) + dist(r.nodes.length - 2) + dist(r.nodes.length - 3)) / 3;
    expect(late).toBeGreaterThan(early);
  });

  it("keeps every word fully on screen even while it is big, and nothing overlaps at rest", () => {
    for (let seed = 1; seed <= 25; seed++) {
      const r = run(seed);
      expect(r.overlaps).toBe(0);
      const bigFs = r.fontSize * GROWTH_BIG;
      for (const n of r.nodes) {
        const s = star(n, r.fontSize);
        const bigHalf = (n.id.length * 0 + (scene.nodes.find((x) => x.id === n.id)!.text.length * bigFs * 0.56)) / 2;
        expect(s.x - bigHalf).toBeGreaterThanOrEqual(safe.left - 1);
        expect(s.x + bigHalf).toBeLessThanOrEqual(W - safe.right + 1);
        expect(s.y).toBeGreaterThanOrEqual(safe.top);
        expect(s.y + labelOffset(bigFs) + bigFs * 0.5).toBeLessThanOrEqual(H - safe.bottom + 1);
      }
    }
  });

  it("links every word to the one sung before it, and denser settings add more links", () => {
    const sparse = run(5, "sparse").edges;
    const normal = run(5, "normal").edges;
    const dense = run(5, "dense").edges;
    expect(sparse).toHaveLength(scene.nodes.length - 1);
    expect(sparse.every((e) => e.kind === "sequential")).toBe(true);
    expect(normal.length).toBeGreaterThanOrEqual(sparse.length);
    expect(dense.length).toBeGreaterThanOrEqual(normal.length);
    expect(dense.length).toBeGreaterThan(sparse.length);
    // always from an earlier word to a later one
    const order = new Map(scene.nodes.map((n, i) => [n.id, i]));
    for (const e of dense) expect(order.get(e.from)!).toBeLessThan(order.get(e.to)!);
    expect(new Set(dense.map((e) => e.id)).size).toBe(dense.length);
  });

  it("keeps a word the user pinned exactly where they put it", () => {
    const id = scene.nodes[3]!.id;
    const r = layoutGrowth({ nodes: scene.nodes, edges: [], kind: "growth", width: W, height: H, seed: 2, safe, manual: { [id]: { x: 0.25, y: 0.6 } }, locked: new Set([id]) });
    const n = r.nodes.find((x) => x.id === id)!;
    const s = star(n, r.fontSize);
    expect(s.x).toBeCloseTo(safe.left + 0.25 * (W - safe.left - safe.right), 5);
    expect(s.y).toBeCloseTo(safe.top + 0.6 * (H - safe.top - safe.bottom), 5);
  });

  it("is also reachable through layoutScene and copes with one word", () => {
    expect(layoutScene({ nodes: scene.nodes, edges: [], kind: "growth", width: W, height: H, seed: 1 }).nodes).toHaveLength(scene.nodes.length);
    const one = layoutGrowth({ nodes: [scene.nodes[0]!], edges: [], kind: "growth", width: 300, height: 500, seed: 1 });
    expect(one.nodes).toHaveLength(1);
    expect(one.edges).toEqual([]);
  });
});

describe("a word is shown only as it is sung", () => {
  const w = word(10_000, 10_600);

  it("is invisible before its dot appears, then a dim dot with no label", () => {
    const lead = dotLead(w, 9_500, R); // 500ms gap, clamped to the 450ms maximum
    expect(lead).toBe(450);
    expect(revealNode(w, 9_500, 10_000 - lead - 1, R).visible).toBe(false);
    const dot = revealNode(w, 9_500, 9_800, R);
    expect(dot.visible && dot.arriving).toBe(true);
    expect(dot.labelOpacity).toBe(0);
    expect(dot.emphasis).toBe(0);
    expect(dot.opacity).toBeGreaterThan(0.2);
    expect(dot.opacity).toBeLessThan(0.7);
  });

  it("pops big and bright at its start and stays that way while it is sung", () => {
    const early = revealNode(w, 9_500, 10_020, R);
    expect(early.scale).toBeGreaterThan(1);
    const mid = revealNode(w, 9_500, 10_300, R);
    expect(mid.scale).toBeCloseTo(R.bigScale, 5);
    expect(mid.emphasis).toBe(1);
    expect(mid.ring).toBe(1);
    expect(mid.labelOpacity).toBe(1);
    expect(mid.opacity).toBe(1);
  });

  it("shrinks monotonically to a small resting label afterwards, and the ring goes away", () => {
    let prevScale = Infinity;
    for (let t = 10_600; t <= 12_000; t += 50) {
      const v = revealNode(w, 9_500, t, R);
      expect(v.scale).toBeLessThanOrEqual(prevScale + 1e-9);
      prevScale = v.scale;
    }
    const rest = revealNode(w, 9_500, 20_000, R);
    // a 600ms word was held 200ms past the 400ms threshold, so it rests 1/8 of the way toward the held-word size
    expect(rest.scale).toBeCloseTo(1 + 0.55 * 0.125, 5);
    expect(revealNode(word(10_000, 10_300), 9_500, 20_000, R).scale).toBeCloseTo(1, 5);
    expect(rest.emphasis).toBe(0);
    expect(rest.ring).toBe(0);
    expect(rest.opacity).toBeCloseTo(R.restOpacity + 0.2 * 0.125, 5);
    expect(revealNode(word(10_000, 10_300), 9_500, 20_000, R).opacity).toBeCloseTo(R.restOpacity, 5);
    expect(rest.visible).toBe(true);
  });

  it("keeps a very short word big long enough to read", () => {
    const quick = word(10_000, 10_080);
    expect(revealNode(quick, 9_900, 10_000 + R.minHoldMs - 20, R).scale).toBeCloseTo(R.bigScale, 5);
    expect(revealNode(quick, 9_900, 10_000 + R.minHoldMs + R.settleMs + 50, R).scale).toBeCloseTo(1, 5);
  });

  it("lets a held word rest larger and brighter than a short one", () => {
    const held = word(10_000, 12_500);
    const short = word(10_000, 10_200);
    const a = revealNode(held, 9_000, 30_000, R);
    const b = revealNode(short, 9_000, 30_000, R);
    expect(a.scale).toBeGreaterThan(b.scale);
    expect(a.opacity).toBeGreaterThan(b.opacity);
    expect(a.scale).toBeLessThanOrEqual(1.6);
  });

  it("does not make words without their own timing pop huge all at once", () => {
    const shared = word(10_000, 14_000, false);
    expect(revealNode(shared, undefined, 10_300, R).scale).toBeLessThanOrEqual(1.5);
  });

  it("depends only on the position, so seeking back and forth is consistent", () => {
    const a = revealNode(w, 9_500, 10_300, R);
    revealNode(w, 9_500, 50_000, R);
    expect(revealNode(w, 9_500, 10_300, R)).toEqual(a);
    expect(revealNode(w, 9_500, 5_000, R).visible).toBe(false);
  });

  it("never shows an unsung word on real lyrics (estimated timing), at any moment", () => {
    const lyrics = estimateWordTiming(parseLrc(song(6, 6)), { trackDurationMs: 120_000 });
    const tl = new LyricsTimeline(lyrics);
    const scenes = buildScenes(lyrics, { targetWords: 9, maxWords: 14 });
    for (const s of scenes) {
      let prevStart: number | undefined;
      for (const n of s.nodes) {
        const tw = tl.words.find((x) => x.id === n.id)!;
        const lead = dotLead(tw, prevStart, R);
        for (let t = 0; t < 60_000; t += 137) {
          const v = revealNode(tw, prevStart, t, R);
          if (t < tw.startMs - lead) expect(v.visible).toBe(false);
          if (t < tw.startMs) expect(v.labelOpacity).toBe(0);
        }
        prevStart = tw.startMs;
      }
    }
  });
});

describe("connections", () => {
  const later = word(10_000, 10_500);

  it("draw toward a word just before it is sung and are complete when it has started", () => {
    expect(revealEdge(later, 9_600, "sequential", 9_000, R).progress).toBe(0);
    const mid = revealEdge(later, 9_600, "sequential", 9_900, R);
    expect(mid.progress).toBeGreaterThan(0);
    expect(mid.progress).toBeLessThan(1);
    expect(revealEdge(later, 9_600, "sequential", 10_200, R).progress).toBe(1);
  });

  it("grow monotonically", () => {
    let prev = 0;
    for (let t = 9_000; t <= 10_300; t += 20) {
      const p = revealEdge(later, 9_600, "sequential", t, R).progress;
      expect(p).toBeGreaterThanOrEqual(prev - 1e-9);
      prev = p;
    }
  });

  it("start bright and settle to a faint resting line, extra links fainter than the main path", () => {
    const bright = revealEdge(later, 9_600, "sequential", 10_200, R);
    const rest = revealEdge(later, 9_600, "sequential", 60_000, R);
    const restExtra = revealEdge(later, 9_600, "phrase", 60_000, R);
    expect(bright.opacity).toBeGreaterThan(rest.opacity);
    expect(rest.opacity).toBeCloseTo(0.5, 5);
    expect(restExtra.opacity).toBeLessThan(rest.opacity);
  });
});

describe("phrase changes", () => {
  const scenes = buildScenes(parseLrc(song(4, 5, 5)), { targetWords: 9, maxWords: 14 });
  const lyrics = estimateWordTiming(parseLrc(song(4, 5, 5)), { trackDurationMs: 60_000 });
  const tl = new LyricsTimeline(lyrics);
  const words = new Map(tl.words.map((x) => [x.id, x]));
  const times = scenes.map((s) => sceneTimes(s, words));

  it("shows nothing before the first phrase, then each phrase when it begins", () => {
    expect(pickScene(times, 0, R).index).toBe(-1);
    const t0 = times[0]!;
    expect(pickScene(times, t0.startMs - R.sceneLeadMs - 1, R).index).toBe(-1);
    expect(pickScene(times, t0.startMs - 10, R).index).toBe(0);
    const t1 = times[1]!;
    expect(pickScene(times, t1.startMs + 1, R).index).toBe(1);
    expect(pickScene(times, t1.startMs + 1, R).alpha).toBe(1);
  });

  it("fades the last phrase out after the song's final words", () => {
    const last = times.length - 1;
    const end = times[last]!.endMs;
    expect(pickScene(times, end + R.sceneHoldMs - 1, R).alpha).toBe(1);
    const half = pickScene(times, end + R.sceneHoldMs + R.sceneFadeMs / 2, R);
    expect(half.index).toBe(last);
    expect(half.alpha).toBeCloseTo(0.5, 2);
    expect(pickScene(times, end + R.sceneHoldMs + R.sceneFadeMs + 1, R).alpha).toBe(0);
  });

  it("does not pull the next phrase in earlier than the previous one has ended", () => {
    const a: ReturnType<typeof sceneTimes>[] = [{ startMs: 1000, endMs: 2000 }, { startMs: 2100, endMs: 3000 }];
    // only a 100ms gap between phrases, so the lead is capped to the gap: the switch happens exactly when
    // the previous phrase has finished, never before
    expect(pickScene(a, 1_999, R).index).toBe(0);
    expect(pickScene(a, 2_000, R).index).toBe(1);
  });
});

describe("edge glow pulse", () => {
  const starts = [1000, 1500, 4000];
  it("is zero before the first word, jumps at an onset, and decays", () => {
    expect(onsetEnergy(starts, 500)).toBe(0);
    expect(onsetEnergy(starts, 4000)).toBeGreaterThan(0.95);
    const a = onsetEnergy(starts, 4100);
    const b = onsetEnergy(starts, 4600);
    const c = onsetEnergy(starts, 8000);
    expect(a).toBeGreaterThan(b);
    expect(b).toBeGreaterThan(c);
    expect(c).toBeLessThan(0.01);
  });
  it("handles an empty list", () => {
    expect(onsetEnergy([], 1000)).toBe(0);
  });
});
