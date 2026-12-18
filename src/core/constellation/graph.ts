import { normalizeTitle } from "../lyrics/match";
import type { Lyrics } from "../lyrics/types";
import type { ConnectionDensity, GraphEdge, GraphNode, Scene } from "./types";

const STOPWORDS = new Set(
  "a an the and or but if of to in on at by for with from as is are was were be been am i me my you your we our they their he she it its this that these those so do does did not no yes oh ooh na la yeah uh hey just".split(" "),
);

function nodeWeight(text: string): number {
  const t = text.toLowerCase().replace(/[^\p{L}\p{N}']/gu, "");
  if (t === "") return 0;
  return t.length + (STOPWORDS.has(t) ? -4 : 2);
}

export interface SceneOptions {
  /** Close a scene once it reaches this many words. */
  targetWords?: number;
  /** Never exceed this many words in one scene (a single longer line still forms its own scene). */
  maxWords?: number;
  density?: ConnectionDensity;
  /** Extra user-defined connections by word id. */
  custom?: { from: string; to: string }[];
  /** Split a single line longer than `maxWords` into several near-equal scenes (default true). */
  splitLongLines?: boolean;
}

interface Group {
  lineIndices: number[];
  /** When set, only words [from, to) of the single line are in this group. */
  range?: [number, number];
}

/**
 * Split a song into scenes. A phone cannot legibly show every word of a song at once, so the
 * constellation shows one scene (a verse/section) and previews the next one dimly.
 * Lines without words (e.g. LRC instrumental markers) end the current scene.
 */
export function buildScenes(lyrics: Lyrics, opts: SceneOptions = {}): Scene[] {
  const target = opts.targetWords ?? 28;
  const max = opts.maxWords ?? 40;
  const density = opts.density ?? "normal";

  const split = opts.splitLongLines ?? true;
  const groups: Group[] = [];
  let cur: number[] = [];
  let count = 0;
  const flush = () => {
    if (cur.length > 0) groups.push({ lineIndices: cur });
    cur = [];
    count = 0;
  };
  for (const line of lyrics.lines) {
    const n = line.words.length;
    if (n === 0) {
      flush();
      continue;
    }
    if (split && n > max) {
      flush();
      const parts = Math.ceil(n / max);
      for (let k = 0; k < parts; k++) {
        const from = Math.round((k * n) / parts);
        const to = Math.round(((k + 1) * n) / parts);
        groups.push({ lineIndices: [line.index], range: [from, to] });
      }
      continue;
    }
    if (count > 0 && count + n > max) flush();
    cur.push(line.index);
    count += n;
    if (count >= target) flush();
  }
  flush();

  return groups.map((group, index) => {
    const { lineIndices, range } = group;
    const nodes: GraphNode[] = [];
    lineIndices.forEach((li, sceneLine) => {
      const line = lyrics.lines[li];
      if (!line) return;
      line.words.forEach((w, wi) => {
        if (range && (wi < range[0] || wi >= range[1])) return;
        nodes.push({ id: w.id, text: w.text, lineIndex: li, wordIndex: wi, sceneLine, weight: nodeWeight(w.text) });
      });
    });
    const first = lyrics.lines[lineIndices[0] as number];
    const scene: Scene = { index, lineIndices, nodes, edges: buildEdges(nodes, lyrics, density, opts.custom) };
    const firstWordStart = range ? first?.words[range[0]]?.startMs : undefined;
    const start = firstWordStart ?? first?.startMs;
    if (start !== undefined) scene.startMs = start;
    return scene;
  }).map((scene, i, all) => {
    const next = all[i + 1];
    if (next?.startMs !== undefined) scene.endMs = next.startMs;
    return scene;
  });
}

/**
 * Edge kinds:
 *  - sequential: consecutive words in lyric order (also across line breaks)
 *  - phrase:     skip-one links inside a line, giving each line a triangulated shape
 *  - line:       a chord from a line's first to last word (dense only)
 *  - branch:     links between the first words of repeated lines, e.g. a chorus (dense only)
 *  - custom:     user-defined
 */
export function buildEdges(nodes: GraphNode[], lyrics: Lyrics, density: ConnectionDensity, custom?: { from: string; to: string }[]): GraphEdge[] {
  const edges: GraphEdge[] = [];
  const seen = new Set<string>();
  const add = (from: GraphNode | string, to: GraphNode | string, kind: GraphEdge["kind"]) => {
    const f = typeof from === "string" ? from : from.id;
    const t = typeof to === "string" ? to : to.id;
    if (f === t) return;
    const key = f < t ? `${f}|${t}` : `${t}|${f}`;
    if (seen.has(key)) return;
    seen.add(key);
    edges.push({ id: `${kind}:${f}>${t}`, from: f, to: t, kind });
  };

  for (let i = 0; i + 1 < nodes.length; i++) add(nodes[i] as GraphNode, nodes[i + 1] as GraphNode, "sequential");

  const byLine = new Map<number, GraphNode[]>();
  for (const n of nodes) {
    const arr = byLine.get(n.lineIndex) ?? [];
    arr.push(n);
    byLine.set(n.lineIndex, arr);
  }

  if (density !== "sparse") {
    for (const arr of byLine.values()) for (let i = 0; i + 2 < arr.length; i++) add(arr[i] as GraphNode, arr[i + 2] as GraphNode, "phrase");
  }
  if (density === "dense") {
    for (const arr of byLine.values()) if (arr.length >= 4) add(arr[0] as GraphNode, arr[arr.length - 1] as GraphNode, "line");
    const byText = new Map<string, GraphNode[]>();
    for (const [li, arr] of byLine) {
      const key = normalizeTitle(lyrics.lines[li]?.text ?? "");
      if (key === "" || arr.length < 2) continue;
      const g = byText.get(key) ?? [];
      g.push(arr[0] as GraphNode);
      byText.set(key, g);
    }
    for (const g of byText.values()) for (let i = 0; i + 1 < g.length; i++) add(g[i] as GraphNode, g[i + 1] as GraphNode, "branch");
  }

  if (custom) {
    const ids = new Set(nodes.map((n) => n.id));
    for (const c of custom) if (ids.has(c.from) && ids.has(c.to)) add(c.from, c.to, "custom");
  }
  return edges;
}

export function sceneIndexAt(scenes: Scene[], positionMs: number): number {
  let ans = 0;
  for (let i = 0; i < scenes.length; i++) {
    const s = scenes[i]?.startMs;
    if (s !== undefined && s <= positionMs) ans = i;
    else if (s !== undefined) break;
  }
  return ans;
}
