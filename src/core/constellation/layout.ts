import { layoutGrowth } from "./growth";
import { mulberry32 } from "./rng";
import type { ConnectionDensity, GraphEdge, GraphNode, Insets, LayoutKind, LayoutResult, PlacedNode, Rect } from "./types";

export interface LayoutInput {
  nodes: GraphNode[];
  edges: GraphEdge[];
  kind: LayoutKind;
  width: number;
  height: number;
  /** Seed (e.g. hash of track + scene id) so the arrangement is identical on every open. */
  seed: number;
  /** Keep content away from notches, system bars and the player controls. */
  safe?: Insets;
  /** User font scale multiplier (default 1). */
  fontScale?: number;
  /** Real text measurement from the renderer; defaults to an approximation. */
  measure?: (text: string, fontSize: number) => number;
  /** Manual positions, normalized 0..1 within the safe rect. Used by freeform and by locked nodes. */
  manual?: Record<string, { x: number; y: number }>;
  /** Nodes whose manual position must be kept exactly (automatic reflow never moves them). */
  locked?: ReadonlySet<string>;
  minFontSize?: number;
  maxFontSize?: number;
  /** Connection density; used by the growth layout, which builds its own connections. */
  density?: ConnectionDensity;
}

const DEFAULT_SAFE: Insets = { top: 24, right: 16, bottom: 24, left: 16 };
const approxMeasure = (text: string, fs: number): number => text.length * fs * 0.56;

type Pt = { x: number; y: number };

function safeRect(width: number, height: number, safe: Insets): Rect {
  return { x0: safe.left, y0: safe.top, x1: Math.max(safe.left + 1, width - safe.right), y1: Math.max(safe.top + 1, height - safe.bottom) };
}

/** Group nodes by their scene line, preserving order. */
function lines(nodes: GraphNode[]): GraphNode[][] {
  const out: GraphNode[][] = [];
  for (const n of nodes) {
    const arr = out[n.sceneLine] ?? (out[n.sceneLine] = []);
    arr.push(n);
  }
  return out.filter((a) => a && a.length > 0);
}

type Generator = (nodes: GraphNode[], edges: GraphEdge[], r: Rect, rng: () => number, widthOf: (n: GraphNode) => number, aspect: number) => Map<string, Pt>;

const classic: Generator = (nodes, _e, r, rng, widthOf) => {
  const pos = new Map<string, Pt>();
  const ls = lines(nodes);
  const W = r.x1 - r.x0;
  const H = r.y1 - r.y0;
  const rowH = H / Math.max(1, ls.length);
  ls.forEach((line, li) => {
    const total = line.reduce((a, n) => a + widthOf(n), 0) || 1;
    let cursor = 0;
    const baseY = r.y0 + (li + 0.5) * rowH;
    line.forEach((n, wi) => {
      const w = widthOf(n);
      const t = (cursor + w / 2) / total;
      cursor += w;
      const arc = Math.sin(Math.PI * t) * rowH * 0.22 * (li % 2 === 0 ? -1 : 1);
      pos.set(n.id, { x: r.x0 + t * W, y: baseY + arc + (rng() - 0.5) * rowH * 0.5 + (wi % 2 === 0 ? -1 : 1) * rowH * 0.05 });
    });
  });
  return pos;
};

const galaxy: Generator = (nodes, _e, r, rng) => {
  const pos = new Map<string, Pt>();
  const ls = lines(nodes);
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  const rw = (r.x1 - r.x0) / 2;
  const rh = (r.y1 - r.y0) / 2;
  const L = ls.length;
  ls.forEach((line, li) => {
    const radial = L === 1 ? 0 : Math.sqrt((li + 0.5) / L) * 0.6;
    const ang = li * 2.399963;
    const ccx = cx + Math.cos(ang) * radial * rw;
    const ccy = cy + Math.sin(ang) * radial * rh;
    const cr = Math.min(0.34, 0.12 + 0.045 * line.length);
    line.forEach((n, wi) => {
      const a = (wi / line.length) * Math.PI * 2 + li;
      const rr = cr * (0.65 + 0.35 * rng());
      pos.set(n.id, { x: ccx + Math.cos(a) * rr * rw, y: ccy + Math.sin(a) * rr * rh });
    });
  });
  return pos;
};

const neural: Generator = (nodes, _e, r, rng, _w, aspect) => {
  const pos = new Map<string, Pt>();
  const n = nodes.length;
  const K = Math.max(2, Math.min(10, Math.round(Math.sqrt(n * Math.max(0.5, aspect)))));
  const layers: GraphNode[][] = Array.from({ length: K }, () => []);
  nodes.forEach((node, i) => layers[Math.min(K - 1, Math.floor((i / n) * K))]?.push(node));
  const W = r.x1 - r.x0;
  const H = r.y1 - r.y0;
  layers.forEach((layer, k) => {
    layer.forEach((node, j) => {
      pos.set(node.id, {
        x: r.x0 + ((k + 0.5) / K) * W + (rng() - 0.5) * (W / K) * 0.3,
        y: r.y0 + ((j + 0.5) / layer.length) * H + (rng() - 0.5) * (H / layer.length) * 0.3,
      });
    });
  });
  return pos;
};

const orbital: Generator = (nodes, _e, r, rng) => {
  const pos = new Map<string, Pt>();
  const ls = lines(nodes);
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  const rw = (r.x1 - r.x0) / 2;
  const rh = (r.y1 - r.y0) / 2;
  const L = ls.length;
  ls.forEach((line, li) => {
    const f = L === 1 ? 0.55 : 0.28 + 0.66 * (li / (L - 1));
    const phase = li * 0.8 + rng() * 0.3;
    line.forEach((n, wi) => {
      const a = phase + (wi / line.length) * Math.PI * 2;
      pos.set(n.id, { x: cx + Math.cos(a) * f * rw, y: cy + Math.sin(a) * f * rh });
    });
  });
  return pos;
};

const radial: Generator = (nodes, _e, r, rng) => {
  const pos = new Map<string, Pt>();
  const ls = lines(nodes);
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  const rw = (r.x1 - r.x0) / 2;
  const rh = (r.y1 - r.y0) / 2;
  const L = ls.length;
  ls.forEach((line, li) => {
    const theta = (li / L) * Math.PI * 2 - Math.PI / 2;
    const half = (Math.PI / L) * 0.35;
    line.forEach((n, wi) => {
      const f = 0.1 + 0.85 * ((wi + 0.5) / line.length);
      const a = theta + (wi % 2 === 0 ? -1 : 1) * half * (0.4 + 0.6 * rng());
      pos.set(n.id, { x: cx + Math.cos(a) * f * rw, y: cy + Math.sin(a) * f * rh });
    });
  });
  return pos;
};

/** Force-directed relaxation starting from the classic arrangement. Deterministic for a given seed. */
const organic: Generator = (nodes, edges, r, rng, widthOf, aspect) => {
  const pos = classic(nodes, edges, r, rng, widthOf, aspect);
  const W = r.x1 - r.x0;
  const H = r.y1 - r.y0;
  const n = nodes.length;
  if (n < 2) return pos;
  const cx = (r.x0 + r.x1) / 2;
  const cy = (r.y0 + r.y1) / 2;
  const k = Math.sqrt((W * H) / n) * 0.85;
  const ids = nodes.map((nd) => nd.id);
  const idx = new Map(ids.map((id, i) => [id, i]));
  const xs = ids.map((id) => (pos.get(id) as Pt).x);
  const ys = ids.map((id) => (pos.get(id) as Pt).y);
  const links = edges.map((e) => [idx.get(e.from), idx.get(e.to)] as const).filter((l): l is readonly [number, number] => l[0] !== undefined && l[1] !== undefined);
  const iterations = 140;
  for (let it = 0; it < iterations; it++) {
    const temp = (1 - it / iterations) * k * 0.35 + 0.5;
    const dx = new Array<number>(n).fill(0);
    const dy = new Array<number>(n).fill(0);
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        let ex = (xs[i] as number) - (xs[j] as number);
        let ey = (ys[i] as number) - (ys[j] as number);
        let d = Math.hypot(ex, ey);
        if (d < 0.01) {
          ex = rng() - 0.5;
          ey = rng() - 0.5;
          d = Math.hypot(ex, ey) || 0.01;
        }
        const f = (k * k) / d;
        dx[i] = (dx[i] as number) + (ex / d) * f;
        dy[i] = (dy[i] as number) + (ey / d) * f;
        dx[j] = (dx[j] as number) - (ex / d) * f;
        dy[j] = (dy[j] as number) - (ey / d) * f;
      }
    }
    for (const [a, b] of links) {
      const ex = (xs[a] as number) - (xs[b] as number);
      const ey = (ys[a] as number) - (ys[b] as number);
      const d = Math.hypot(ex, ey) || 0.01;
      const f = (d * d) / k;
      dx[a] = (dx[a] as number) - (ex / d) * f;
      dy[a] = (dy[a] as number) - (ey / d) * f;
      dx[b] = (dx[b] as number) + (ex / d) * f;
      dy[b] = (dy[b] as number) + (ey / d) * f;
    }
    for (let i = 0; i < n; i++) {
      // gentle gravity keeps disconnected pieces from drifting off
      dx[i] = (dx[i] as number) - ((xs[i] as number) - cx) * 0.4;
      dy[i] = (dy[i] as number) - ((ys[i] as number) - cy) * 0.4;
      const m = Math.hypot(dx[i] as number, dy[i] as number) || 1;
      const step = Math.min(m, temp);
      xs[i] = (xs[i] as number) + ((dx[i] as number) / m) * step;
      ys[i] = (ys[i] as number) + ((dy[i] as number) / m) * step;
    }
  }
  // Stretch the settled graph to use the whole safe rect.
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const minY = Math.min(...ys);
  const maxY = Math.max(...ys);
  ids.forEach((id, i) => {
    pos.set(id, {
      x: r.x0 + (((xs[i] as number) - minX) / (maxX - minX || 1)) * W,
      y: r.y0 + (((ys[i] as number) - minY) / (maxY - minY || 1)) * H,
    });
  });
  return pos;
};

const GENERATORS: Record<Exclude<LayoutKind, "minimal" | "freeform" | "growth">, Generator> = { classic, galaxy, neural, orbital, organic, radial };

/** Keep roughly the most meaningful third of the words, at least one per line, in lyric order. */
export function selectEssential(nodes: GraphNode[], fraction = 0.35): Set<string> {
  const keep = new Set<string>();
  const byLine = new Map<number, GraphNode[]>();
  for (const n of nodes) byLine.set(n.sceneLine, [...(byLine.get(n.sceneLine) ?? []), n]);
  for (const arr of byLine.values()) {
    const best = [...arr].sort((a, b) => b.weight - a.weight || a.wordIndex - b.wordIndex)[0];
    if (best) keep.add(best.id);
  }
  const target = Math.max(keep.size, Math.ceil(nodes.length * fraction));
  for (const n of [...nodes].sort((a, b) => b.weight - a.weight || a.wordIndex - b.wordIndex)) {
    if (keep.size >= target) break;
    keep.add(n.id);
  }
  return keep;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  locked: boolean;
}

/** Push overlapping boxes apart along the axis of least penetration, then clamp to the rect. */
export function resolveCollisions(boxes: Box[], r: Rect, pad: number, maxPasses = 80): number {
  const clamp = (b: Box) => {
    if (b.locked) return;
    b.x = Math.min(r.x1 - b.w / 2, Math.max(r.x0 + b.w / 2, b.x));
    b.y = Math.min(r.y1 - b.h / 2, Math.max(r.y0 + b.h / 2, b.y));
  };
  boxes.forEach(clamp);
  for (let pass = 0; pass < maxPasses; pass++) {
    let moved = false;
    // Scenes hold tens of words, so a plain pairwise pass is both simple and fast enough.
    for (let i = 0; i < boxes.length; i++) {
      const a = boxes[i] as Box;
      for (let j = i + 1; j < boxes.length; j++) {
        const b = boxes[j] as Box;
        const ox = (a.w + b.w) / 2 + pad - Math.abs(a.x - b.x);
        const oy = (a.h + b.h) / 2 + pad - Math.abs(a.y - b.y);
        if (ox <= 0 || oy <= 0) continue;
        moved = true;
        const shareA = a.locked ? 0 : b.locked ? 1 : 0.5;
        const shareB = b.locked ? 0 : a.locked ? 1 : 0.5;
        if (ox < oy) {
          const dir = a.x <= b.x ? -1 : 1;
          a.x += dir * ox * shareA;
          b.x -= dir * ox * shareB;
        } else {
          const dir = a.y <= b.y ? -1 : 1;
          a.y += dir * oy * shareA;
          b.y -= dir * oy * shareB;
        }
      }
    }
    boxes.forEach(clamp);
    if (!moved) break;
  }
  return countOverlaps(boxes, pad * 0.5);
}

export function countOverlaps(boxes: Box[], pad = 0): number {
  let c = 0;
  for (let i = 0; i < boxes.length; i++) {
    const a = boxes[i] as Box;
    for (let j = i + 1; j < boxes.length; j++) {
      const b = boxes[j] as Box;
      if ((a.w + b.w) / 2 + pad > Math.abs(a.x - b.x) && (a.h + b.h) / 2 + pad > Math.abs(a.y - b.y)) c++;
    }
  }
  return c;
}

/**
 * Compute positions for one scene. Tries progressively smaller fonts until the nodes fit without
 * overlap inside the safe area; reports `fits: false` if the minimum size is still too crowded.
 * Pure and deterministic: same input, same output.
 */
export function layoutScene(input: LayoutInput): LayoutResult {
  const { nodes, kind, width, height } = input;
  const safe = input.safe ?? DEFAULT_SAFE;
  const rect = safeRect(width, height, safe);
  const W = rect.x1 - rect.x0;
  const H = rect.y1 - rect.y0;
  const measure = input.measure ?? approxMeasure;
  const minFs = input.minFontSize ?? 10;
  const maxFs = input.maxFontSize ?? 30;

  if (nodes.length === 0) return { nodes: [], fontSize: minFs, fits: true, overlaps: 0, edges: [] };
  if (kind === "growth") return layoutGrowth(input);

  let visibleNodes = nodes;
  let edges = input.edges;
  const hiddenIds = new Set<string>();
  if (kind === "minimal") {
    const keep = selectEssential(nodes);
    visibleNodes = nodes.filter((n) => keep.has(n.id));
    for (const n of nodes) if (!keep.has(n.id)) hiddenIds.add(n.id);
    edges = [];
    for (let i = 0; i + 1 < visibleNodes.length; i++) {
      const a = visibleNodes[i] as GraphNode;
      const b = visibleNodes[i + 1] as GraphNode;
      edges.push({ id: `sequential:${a.id}>${b.id}`, from: a.id, to: b.id, kind: "sequential" });
    }
  }

  const pickGenerator = (k: LayoutKind): Generator => (k === "minimal" || k === "freeform" || k === "growth" ? classic : GENERATORS[k]);
  const aspect = W / H;
  const startFs = Math.min(maxFs, Math.max(minFs, Math.min(W, H) * 0.06)) * (input.fontScale ?? 1);

  let best: LayoutResult | undefined;
  for (let fs = Math.max(minFs, startFs); ; fs = Math.max(minFs, fs * 0.9)) {
    const padX = fs * 0.5;
    const widthOf = (n: GraphNode) => measure(n.text, fs) + padX;
    const boxH = fs * 1.35;
    const rng = mulberry32(input.seed);
    const gen = pickGenerator(kind)(visibleNodes, edges, rect, rng, widthOf, aspect);

    const boxes: Box[] = visibleNodes.map((n) => {
      const g = gen.get(n.id) as Pt;
      const m = input.manual?.[n.id];
      const useManual = m !== undefined && (kind === "freeform" || input.locked?.has(n.id) === true);
      return {
        x: useManual ? rect.x0 + m.x * W : g.x,
        y: useManual ? rect.y0 + m.y * H : g.y,
        w: widthOf(n),
        h: boxH,
        locked: useManual && (input.locked?.has(n.id) === true),
      };
    });
    const overlaps = resolveCollisions(boxes, rect, fs * 0.25);
    const placed: PlacedNode[] = nodes.map((n) => {
      const i = visibleNodes.indexOf(n);
      const b = i >= 0 ? (boxes[i] as Box) : undefined;
      return { id: n.id, x: b?.x ?? (rect.x0 + rect.x1) / 2, y: b?.y ?? (rect.y0 + rect.y1) / 2, w: b?.w ?? 0, h: b?.h ?? 0, fontSize: fs, hidden: hiddenIds.has(n.id) };
    });
    const result: LayoutResult = { nodes: placed, fontSize: fs, fits: overlaps === 0, overlaps, edges };
    if (!best || overlaps < best.overlaps) best = result;
    if (overlaps === 0 || fs <= minFs) break;
  }
  return best as LayoutResult;
}

/** Convert absolute pixel positions back to normalized manual positions (for saving after a drag). */
export function toNormalized(p: Pt, width: number, height: number, safe: Insets = DEFAULT_SAFE): Pt {
  const r = safeRect(width, height, safe);
  return { x: (p.x - r.x0) / (r.x1 - r.x0), y: (p.y - r.y0) / (r.y1 - r.y0) };
}
