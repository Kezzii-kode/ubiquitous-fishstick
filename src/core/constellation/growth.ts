import { mulberry32 } from "./rng";
import type { LayoutInput } from "./layout";
import type { GraphEdge, GraphNode, LayoutResult, PlacedNode, ConnectionDensity } from "./types";

/**
 * "Growth" layout: a phrase builds outward from the center of the screen, one word at a time.
 *
 * Words are placed in lyric order, each by best-candidate sampling: the first word sits near the
 * center, and the area words may use widens as the phrase goes on, so the constellation grows
 * outward. A node is a star with its label below it. Everything is pure and seeded.
 */

/** How many times bigger than its resting size a word is while it is being sung. */
export const GROWTH_BIG = 3;

/** Distance from a star's center to its label's center, for a label of font size `fs`. */
export const labelOffset = (fs: number): number => fs * 1.1;
/** Radius of a star marker next to a label of font size `fs`. */
export const starRadius = (fs: number): number => fs * 0.32;

const DEFAULT_SAFE = { top: 44, right: 22, bottom: 44, left: 22 };
const approxMeasure = (text: string, fs: number): number => text.length * fs * 0.56;

export function growthFontSize(width: number, height: number, safe = DEFAULT_SAFE, fontScale = 1): number {
  const W = Math.max(1, width - safe.left - safe.right);
  const H = Math.max(1, height - safe.top - safe.bottom);
  return Math.min(20, Math.max(10, Math.min(W, H) * 0.036 * fontScale));
}

/**
 * Like the other layouts, shrinks the font until the resting labels do not overlap, and reports
 * honestly (`fits: false`) when the smallest allowed size is still too crowded.
 */
export function layoutGrowth(input: LayoutInput): LayoutResult {
  const safe = input.safe ?? DEFAULT_SAFE;
  const minFs = input.minFontSize ?? 10;
  const start = growthFontSize(input.width, input.height, safe, input.fontScale ?? 1);
  let best: LayoutResult | undefined;
  for (let fs = Math.max(minFs, start); ; fs = Math.max(minFs, fs * 0.9)) {
    const r = layoutGrowthAt(input, fs);
    if (!best || r.overlaps < best.overlaps) best = r;
    if (r.overlaps === 0 || fs <= minFs) break;
  }
  return best as LayoutResult;
}

function layoutGrowthAt(input: LayoutInput, fs: number): LayoutResult {
  const { nodes, width, height } = input;
  const safe = input.safe ?? DEFAULT_SAFE;
  const x0 = safe.left;
  const y0 = safe.top;
  const x1 = Math.max(x0 + 1, width - safe.right);
  const y1 = Math.max(y0 + 1, height - safe.bottom);
  const W = x1 - x0;
  const H = y1 - y0;
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  const measure = input.measure ?? approxMeasure;
  const bigFs = fs * GROWTH_BIG;
  const n = nodes.length;
  if (n === 0) return { nodes: [], fontSize: fs, fits: true, overlaps: 0, edges: [] };

  const rng = mulberry32(input.seed);
  const boxW = nodes.map((nd) => measure(nd.text, fs) + fs * 0.8);
  const boxH = fs * 2.3;
  const pad = fs * 0.35;

  // Where a star may sit so that its label, while big, stays fully on screen.
  const bounds = nodes.map((nd) => {
    const half = measure(nd.text, bigFs) * 0.55 + 4; // bold text is a little wider than measured
    let xmin = x0 + half;
    let xmax = x1 - half;
    if (xmin > xmax) xmin = xmax = cx;
    let ymin = y0 + starRadius(bigFs) * 2;
    let ymax = y1 - (labelOffset(bigFs) + bigFs * 0.65);
    if (ymin > ymax) ymin = ymax = cy;
    return { xmin, xmax, ymin, ymax };
  });

  const xs: number[] = new Array<number>(n).fill(0);
  const ys: number[] = new Array<number>(n).fill(0);
  const clampTo = (i: number, x: number, y: number): [number, number] => {
    const b = bounds[i] as (typeof bounds)[number];
    return [Math.min(b.xmax, Math.max(b.xmin, x)), Math.min(b.ymax, Math.max(b.ymin, y))];
  };
  const fixed = (i: number): { x: number; y: number } | undefined => {
    const id = (nodes[i] as GraphNode).id;
    const m = input.manual?.[id];
    if (m === undefined) return undefined;
    if (!(input.locked?.has(id) === true)) return undefined;
    return { x: x0 + m.x * W, y: y0 + m.y * H };
  };

  const dTarget = Math.min(W, H) * 0.26 + Math.max(W, H) * 0.08;
  for (let i = 0; i < n; i++) {
    const f = fixed(i);
    if (f) {
      xs[i] = f.x;
      ys[i] = f.y;
      continue;
    }
    if (i === 0) {
      // Slightly above center so the big label, which hangs below its star, is centered on screen.
      [xs[0], ys[0]] = clampTo(0, cx, cy - bigFs * 0.45);
      continue;
    }
    const rhoMax = Math.min(0.95, 0.42 + 0.53 * (i / Math.max(1, n - 1)));
    let bestScore = -Infinity;
    let bx = cx;
    let by = cy;
    for (let k = 0; k < 56; k++) {
      let x = x0 + rng() * W;
      let y = y0 + rng() * H;
      const u = (x - cx) / (W / 2);
      const v = (y - cy) / (H / 2);
      const rho = Math.hypot(u, v);
      if (rho > rhoMax) {
        x = cx + (u / rho) * rhoMax * (W / 2);
        y = cy + (v / rho) * rhoMax * (H / 2);
      }
      [x, y] = clampTo(i, x, y);
      let clearance = Number.POSITIVE_INFINITY;
      for (let j = 0; j < i; j++) {
        const sepX = Math.abs(x - (xs[j] as number)) / (((boxW[i] as number) + (boxW[j] as number)) / 2 + pad);
        const sepY = Math.abs(y - (ys[j] as number)) / (boxH + pad);
        clearance = Math.min(clearance, Math.max(sepX, sepY));
      }
      const dist = Math.hypot(x - (xs[i - 1] as number), y - (ys[i - 1] as number));
      const closeness = -Math.abs(dist - dTarget) / dTarget;
      const score = Math.min(clearance, 1) * 2 + Math.min(clearance, 2) * 0.15 + closeness * 0.8;
      if (score > bestScore) {
        bestScore = score;
        bx = x;
        by = y;
      }
    }
    xs[i] = bx;
    ys[i] = by;
  }

  const placed: PlacedNode[] = nodes.map((nd, i) => ({
    id: nd.id,
    x: xs[i] as number,
    y: (ys[i] as number) + labelOffset(fs),
    w: boxW[i] as number,
    h: fs * 1.35,
    fontSize: fs,
    hidden: false,
  }));

  let overlaps = 0;
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      if (Math.abs((xs[i] as number) - (xs[j] as number)) < ((boxW[i] as number) + (boxW[j] as number)) / 2 && Math.abs((ys[i] as number) - (ys[j] as number)) < boxH) overlaps++;
    }
  }

  const edges = growthEdges(nodes, xs, ys, input.edges, input.density ?? "normal", mulberry32(input.seed ^ 0x5bd1e995), Math.hypot(W, H));
  return { nodes: placed, fontSize: fs, fits: overlaps === 0, overlaps, edges };
}

/**
 * Connections for the growth layout. Every word links to the one sung before it; denser settings
 * also link it to a nearby earlier word, which gives the zig-zag, triangulated constellation look.
 * `existing` carries the scene's edges so user-made custom links are kept.
 */
function growthEdges(nodes: GraphNode[], xs: number[], ys: number[], existing: GraphEdge[], density: ConnectionDensity, rng: () => number, diag: number): GraphEdge[] {
  const out: GraphEdge[] = [];
  const seen = new Set<string>();
  const add = (a: GraphNode, b: GraphNode, kind: GraphEdge["kind"]) => {
    const key = a.id < b.id ? `${a.id}|${b.id}` : `${b.id}|${a.id}`;
    if (a.id === b.id || seen.has(key)) return;
    seen.add(key);
    out.push({ id: `${kind}:${a.id}>${b.id}`, from: a.id, to: b.id, kind });
  };
  for (let i = 1; i < nodes.length; i++) add(nodes[i - 1] as GraphNode, nodes[i] as GraphNode, "sequential");
  const p1 = density === "sparse" ? 0 : density === "normal" ? 0.4 : 0.8;
  const p2 = density === "dense" ? 0.35 : 0;
  for (let i = 2; i < nodes.length; i++) {
    const near: { j: number; d: number }[] = [];
    for (let j = 0; j < i - 1; j++) near.push({ j, d: Math.hypot((xs[i] as number) - (xs[j] as number), (ys[i] as number) - (ys[j] as number)) });
    near.sort((a, b) => a.d - b.d);
    const r1 = rng();
    const r2 = rng();
    const first = near[0];
    if (first && r1 < p1 && first.d < diag * 0.6) add(nodes[first.j] as GraphNode, nodes[i] as GraphNode, "phrase");
    const second = near[1];
    if (second && r2 < p2 && second.d < diag * 0.6) add(nodes[second.j] as GraphNode, nodes[i] as GraphNode, "phrase");
  }
  for (const e of existing) {
    if (e.kind !== "custom") continue;
    const a = nodes.find((nd) => nd.id === e.from);
    const b = nodes.find((nd) => nd.id === e.to);
    if (a && b) add(a, b, "custom");
  }
  return out;
}
