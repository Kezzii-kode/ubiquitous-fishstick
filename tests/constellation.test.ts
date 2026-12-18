import { describe, expect, it } from "vitest";
import { buildEdges, buildScenes, sceneIndexAt } from "../src/core/constellation/graph";
import { layoutScene, selectEssential, toNormalized } from "../src/core/constellation/layout";
import { LAYOUT_KINDS, type LayoutKind } from "../src/core/constellation/types";
import { edgeVisual, nodeVisual } from "../src/core/constellation/visual";
import { parseLrc, parsePlain } from "../src/core/lyrics/parse";
import { LyricsTimeline } from "../src/core/lyrics/timeline";

function makeSong(lineCount: number, wordsPerLine: number): string {
  const words = ["love", "night", "burning", "star", "fall", "into", "the", "light", "we", "dance", "alone", "forever"];
  const rows: string[] = [];
  for (let l = 0; l < lineCount; l++) {
    const ws = Array.from({ length: wordsPerLine }, (_, i) => words[(l * 3 + i) % words.length]);
    const t = l * 4;
    rows.push(`[${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}.00]${ws.join(" ")}`);
  }
  return rows.join("\n");
}

describe("scenes and graph", () => {
  const lyrics = parseLrc(makeSong(24, 5));

  it("splits a song into bounded scenes covering every word exactly once", () => {
    const scenes = buildScenes(lyrics, { targetWords: 28, maxWords: 40 });
    expect(scenes.length).toBeGreaterThan(2);
    expect(scenes.every((s) => s.nodes.length <= 40)).toBe(true);
    const ids = scenes.flatMap((s) => s.nodes.map((n) => n.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(ids.length).toBe(24 * 5);
    expect(scenes[1]?.startMs).toBeGreaterThan(scenes[0]?.startMs ?? 0);
    expect(scenes[0]?.endMs).toBe(scenes[1]?.startMs);
  });

  it("an empty (instrumental) line ends a scene", () => {
    const l = parseLrc("[00:01.00]a b c\n[00:05.00]\n[00:09.00]d e f");
    expect(buildScenes(l).map((s) => s.nodes.length)).toEqual([3, 3]);
  });

  it("builds sequential, phrase, line and branch edges by density", () => {
    const l = parseLrc("[00:01.00]hold me close tonight\n[00:05.00]hold me close tonight\n[00:09.00]other words here");
    const nodes = buildScenes(l)[0]!.nodes;
    const kinds = (d: "sparse" | "normal" | "dense") => new Set(buildEdges(nodes, l, d).map((e) => e.kind));
    expect(kinds("sparse")).toEqual(new Set(["sequential"]));
    expect(kinds("normal")).toEqual(new Set(["sequential", "phrase"]));
    expect(kinds("dense")).toEqual(new Set(["sequential", "phrase", "line", "branch"]));
    const branch = buildEdges(nodes, l, "dense").find((e) => e.kind === "branch");
    expect(branch).toMatchObject({ from: "l0w0", to: "l1w0" });
  });

  it("custom connections are included only for known nodes", () => {
    const nodes = buildScenes(lyrics)[0]!.nodes;
    const edges = buildEdges(nodes, lyrics, "sparse", [
      { from: "l0w0", to: "l3w2" },
      { from: "l0w0", to: "nope" },
    ]);
    expect(edges.filter((e) => e.kind === "custom")).toHaveLength(1);
  });

  it("works for plain (unsynced) lyrics and picks the scene by playback time", () => {
    const plain = buildScenes(parsePlain("a b c\nd e f"));
    expect(plain).toHaveLength(1);
    expect(plain[0]?.startMs).toBeUndefined();
    const scenes = buildScenes(lyrics);
    expect(sceneIndexAt(scenes, 0)).toBe(0);
    expect(sceneIndexAt(scenes, (scenes[2]?.startMs ?? 0) + 1)).toBe(2);
  });
});

const SCREENS: [string, number, number][] = [
  ["phone 20:9 portrait", 360, 800],
  ["small phone", 320, 568],
  ["phone landscape 20:9", 800, 360],
  ["tablet 16:10", 1280, 800],
  ["16:9 1080p", 1920, 1080],
  ["21:9", 2560, 1080],
  ["32:9", 3840, 1080],
  ["4K", 3840, 2160],
];

describe("layouts: every kind, every screen shape", () => {
  const scene = buildScenes(parseLrc(makeSong(8, 5)), { targetWords: 40, maxWords: 40 })[0]!;
  expect(scene.nodes.length).toBe(40);

  for (const kind of LAYOUT_KINDS) {
    for (const [label, w, h] of SCREENS) {
      it(`${kind} on ${label} stays inside the safe area, does not overlap, and stays readable`, () => {
        const safe = { top: 24, right: 16, bottom: 24, left: 16 };
        const r = layoutScene({ nodes: scene.nodes, edges: scene.edges, kind, width: w, height: h, seed: 42, safe });
        const visible = r.nodes.filter((n) => !n.hidden);
        expect(visible.length).toBeGreaterThan(0);
        for (const n of visible) {
          expect(n.x - n.w / 2).toBeGreaterThanOrEqual(safe.left - 0.01);
          expect(n.x + n.w / 2).toBeLessThanOrEqual(w - safe.right + 0.01);
          expect(n.y - n.h / 2).toBeGreaterThanOrEqual(safe.top - 0.01);
          expect(n.y + n.h / 2).toBeLessThanOrEqual(h - safe.bottom + 0.01);
        }
        expect(r.fits).toBe(true);
        expect(r.overlaps).toBe(0);
        expect(r.fontSize).toBeGreaterThanOrEqual(10);
      });
    }
  }

  it("layouts are genuinely different arrangements", () => {
    const sigs = new Set<string>();
    for (const kind of LAYOUT_KINDS.filter((k) => k !== "freeform")) {
      const r = layoutScene({ nodes: scene.nodes, edges: scene.edges, kind, width: 360, height: 800, seed: 7 });
      sigs.add(r.nodes.slice(0, 6).map((n) => `${Math.round(n.x)},${Math.round(n.y)}`).join(";"));
    }
    expect(sigs.size).toBe(LAYOUT_KINDS.length - 1);
  });

  it("is deterministic for a seed and varies with a different seed", () => {
    const a = layoutScene({ nodes: scene.nodes, edges: scene.edges, kind: "organic", width: 360, height: 800, seed: 5 });
    const b = layoutScene({ nodes: scene.nodes, edges: scene.edges, kind: "organic", width: 360, height: 800, seed: 5 });
    const c = layoutScene({ nodes: scene.nodes, edges: scene.edges, kind: "organic", width: 360, height: 800, seed: 6 });
    expect(a).toEqual(b);
    expect(a.nodes[3]).not.toEqual(c.nodes[3]);
  });

  it("shrinks the font to fit a very dense scene and reports honestly when it cannot", () => {
    const big = buildScenes(parseLrc(makeSong(30, 6)), { targetWords: 500, maxWords: 500 })[0]!;
    expect(big.nodes.length).toBe(180);
    const r = layoutScene({ nodes: big.nodes, edges: big.edges, kind: "classic", width: 360, height: 800, seed: 1 });
    expect(r.fontSize).toBeLessThan(layoutScene({ nodes: scene.nodes, edges: scene.edges, kind: "classic", width: 360, height: 800, seed: 1 }).fontSize);
    expect(r.fits).toBe(r.overlaps === 0);
  });

  it("minimal shows a subset with its own connections among the visible words", () => {
    const r = layoutScene({ nodes: scene.nodes, edges: scene.edges, kind: "minimal", width: 360, height: 800, seed: 3 });
    const shown = r.nodes.filter((n) => !n.hidden);
    expect(shown.length).toBeLessThan(scene.nodes.length * 0.6);
    expect(shown.length).toBeGreaterThanOrEqual(8);
    const shownIds = new Set(shown.map((n) => n.id));
    expect(r.edges.every((e) => shownIds.has(e.from) && shownIds.has(e.to))).toBe(true);
    expect(selectEssential(scene.nodes).size).toBe(shown.length);
  });

  it("freeform and locked nodes keep their manual positions through a resize", () => {
    const manual = { l0w0: { x: 0.25, y: 0.5 }, l1w1: { x: 0.8, y: 0.2 } };
    const phone = layoutScene({ nodes: scene.nodes, edges: scene.edges, kind: "freeform", width: 360, height: 800, seed: 9, manual, locked: new Set(["l0w0"]) });
    const wide = layoutScene({ nodes: scene.nodes, edges: scene.edges, kind: "freeform", width: 1920, height: 1080, seed: 9, manual, locked: new Set(["l0w0"]) });
    const safe = { top: 24, right: 16, bottom: 24, left: 16 };
    for (const [r, w, h] of [[phone, 360, 800], [wide, 1920, 1080]] as const) {
      const n = r.nodes.find((x) => x.id === "l0w0")!;
      const norm = toNormalized({ x: n.x, y: n.y }, w, h, safe);
      expect(norm.x).toBeCloseTo(0.25, 2);
      expect(norm.y).toBeCloseTo(0.5, 2);
    }
  });

  it("an automatic layout does not move a locked node", () => {
    const r = layoutScene({ nodes: scene.nodes, edges: scene.edges, kind: "galaxy", width: 360, height: 800, seed: 2, manual: { l2w2: { x: 0.5, y: 0.5 } }, locked: new Set(["l2w2"]) });
    const n = r.nodes.find((x) => x.id === "l2w2")!;
    expect(toNormalized({ x: n.x, y: n.y }, 360, 800).x).toBeCloseTo(0.5, 2);
  });

  it("scales with the user font scale", () => {
    const small = layoutScene({ nodes: scene.nodes.slice(0, 8), edges: [], kind: "classic", width: 360, height: 800, seed: 1, fontScale: 0.6 });
    const large = layoutScene({ nodes: scene.nodes.slice(0, 8), edges: [], kind: "classic", width: 360, height: 800, seed: 1, fontScale: 1.4, maxFontSize: 60 });
    expect(large.fontSize).toBeGreaterThan(small.fontSize);
  });

  it("handles empty and single-word scenes", () => {
    expect(layoutScene({ nodes: [], edges: [], kind: "galaxy", width: 300, height: 300, seed: 1 }).nodes).toEqual([]);
    const one = buildScenes(parseLrc("[00:01.00]alone"))[0]!;
    for (const k of LAYOUT_KINDS as readonly LayoutKind[]) {
      const r = layoutScene({ nodes: one.nodes, edges: one.edges, kind: k, width: 300, height: 500, seed: 1 });
      expect(r.nodes).toHaveLength(1);
      expect(Number.isFinite(r.nodes[0]!.x) && Number.isFinite(r.nodes[0]!.y)).toBe(true);
    }
  });
});

describe("visual state mapping", () => {
  const lyrics = parseLrc("[00:10.00]<00:10.00>Hel<00:10.40>lo <00:11.00>world<00:12.00>");
  const tl = new LyricsTimeline(lyrics);
  const at = (pos: number) => {
    const line = tl.activeLineIndex(pos);
    return new Map(tl.words.map((w) => [w.id, { word: w, state: tl.stateOf(w, pos, line) }]));
  };

  it("current word is the brightest and lights syllables progressively", () => {
    const m = at(10_200);
    const hello = m.get("l0w0")!;
    const v = nodeVisual(hello.word, hello.state, 10_200);
    expect(hello.state.phase).toBe("current");
    expect(v.glow).toBeGreaterThan(0.3);
    expect(v.syllableLit?.[0]).toBeCloseTo(0.5, 5);
    expect(v.syllableLit?.[1]).toBe(0);
    const world = m.get("l0w1")!;
    expect(nodeVisual(world.word, world.state, 10_200).opacity).toBeLessThan(v.opacity);
  });

  it("past words fade gradually toward a floor but never vanish", () => {
    const early = at(12_100).get("l0w0")!;
    const late = at(60_000).get("l0w0")!;
    const o1 = nodeVisual(early.word, early.state, 12_100).opacity;
    const o2 = nodeVisual(late.word, late.state, 60_000).opacity;
    expect(o1).toBeGreaterThan(o2);
    expect(o2).toBeGreaterThanOrEqual(0.34 - 1e-9);
  });

  it("light travels along an edge as the destination word is sung", () => {
    const edge = { id: "e", from: "l0w0", to: "l0w1", kind: "sequential" as const };
    expect(edgeVisual(edge, at(10_900), 10_900).lightFront).toBe(0);
    const mid = edgeVisual(edge, at(11_500), 11_500);
    expect(mid.lightFront).toBeGreaterThan(0.3);
    expect(mid.lightFront).toBeLessThan(1);
    expect(edgeVisual(edge, at(12_500), 12_500).lightFront).toBe(1);
  });
});
