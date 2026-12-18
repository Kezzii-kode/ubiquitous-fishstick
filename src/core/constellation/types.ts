export type LayoutKind = "growth" | "classic" | "galaxy" | "neural" | "orbital" | "organic" | "radial" | "minimal" | "freeform";

export const LAYOUT_KINDS: readonly LayoutKind[] = ["growth", "classic", "galaxy", "neural", "orbital", "organic", "radial", "minimal", "freeform"];

export type EdgeKind = "sequential" | "phrase" | "line" | "branch" | "custom";
export type ConnectionDensity = "sparse" | "normal" | "dense";

export interface GraphNode {
  /** Same as the LyricWord id, so styling and manual positions survive reloads. */
  id: string;
  text: string;
  lineIndex: number;
  wordIndex: number;
  /** Line index within the scene (0-based). */
  sceneLine: number;
  /** Importance, used by the minimal layout. */
  weight: number;
}

export interface GraphEdge {
  id: string;
  from: string;
  to: string;
  kind: EdgeKind;
}

export interface Scene {
  index: number;
  /** Lyric line indices contained in this scene. */
  lineIndices: number[];
  nodes: GraphNode[];
  edges: GraphEdge[];
  startMs?: number;
  endMs?: number;
}

export interface Rect {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

export interface Insets {
  top: number;
  right: number;
  bottom: number;
  left: number;
}

export interface PlacedNode {
  id: string;
  /** Center position in pixels. */
  x: number;
  y: number;
  w: number;
  h: number;
  fontSize: number;
  hidden: boolean;
}

export interface LayoutResult {
  nodes: PlacedNode[];
  fontSize: number;
  /** False when even the smallest allowed font could not remove all overlaps. */
  fits: boolean;
  overlaps: number;
  /** Edges to draw; the minimal layout rebuilds connections among visible nodes. */
  edges: GraphEdge[];
}
