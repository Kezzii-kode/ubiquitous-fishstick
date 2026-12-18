import { buildScenes } from "@sonora/core/constellation/graph";
import { GROWTH_BIG, labelOffset, starRadius } from "@sonora/core/constellation/growth";
import { layoutScene, toNormalized, type LayoutInput } from "@sonora/core/constellation/layout";
import { hashSeed, mulberry32 } from "@sonora/core/constellation/rng";
import { DEFAULT_REVEAL, onsetEnergy, pickScene, revealEdge, revealNode, sceneTimes, type RevealNode, type RevealStyle } from "@sonora/core/constellation/reveal";
import type { Insets, LayoutResult, PlacedNode } from "@sonora/core/constellation/types";
import type { LyricsTimeline, TimedWord } from "@sonora/core/lyrics/timeline";
import type { Lyrics } from "@sonora/core/lyrics/types";
import type { Track } from "@sonora/core/providers/types";
import {
  BlurStyle,
  Canvas,
  ClipOp,
  matchFont,
  Picture,
  PaintStyle,
  Skia,
  TileMode,
  type SkCanvas,
  type SkFont,
  type SkPaint,
  type SkPath,
  type SkPicture,
  type SkShader,
} from "@shopify/react-native-skia";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { getPlayer } from "../platform/player";
import { settings, settingsStore, type ConstellationSettings } from "../state/settings";
import { useStore } from "../util/store";

/**
 * The lyrics view. Words are NOT on screen until they are sung:
 *   - a dim dot appears and a line draws toward it just before the word starts;
 *   - the word pops big and bright while it is sung;
 *   - afterwards it shrinks to a small star with a label and stays until the phrase ends;
 *   - the next phrase starts again in the middle of the screen and grows outward.
 * Timing comes only from the lyrics (real, or estimated and labelled as such in the UI).
 * The edge glow pulses with word onsets, i.e. it is driven by the lyrics, not by the audio.
 */
const BG = "#000000";
const DEFAULT_SAFE: Insets = { top: 28, right: 18, bottom: 28, left: 18 };
const GROWTH_SAFE: Insets = { top: 44, right: 22, bottom: 44, left: 22 };
const EDGE_BAND = 44;
const CROSSFADE_MS = 420;

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1] as string, 16) : 0xe6d3a3;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `#${[c(ar, br), c(ag, bg), c(ab, bb)].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

interface Kit {
  fonts: Map<string, SkFont>;
  fill: SkPaint;
  stroke: SkPaint;
  glowSoft: SkPaint;
  glowWide: SkPaint;
  edgeShaders: SkShader[];
  star: SkPath;
}

export interface ConstellationViewProps {
  track: Track;
  lyrics: Lyrics;
  timeline: LyricsTimeline;
  /** When true, dragging a word moves it and pins it (locked against automatic reflow). */
  editing: boolean;
  style?: StyleProp<ViewStyle>;
  safe?: Insets;
  /** Called when the active lyric line changes, so a caption/screen reader can follow along. */
  onActiveLine?: (text: string) => void;
}

function emptyPicture(): SkPicture {
  const r = Skia.PictureRecorder();
  r.beginRecording(Skia.XYWHRect(0, 0, 1, 1));
  return r.finishRecordingAsPicture();
}

/** Shown for every word of the phrase while editing (nothing is hidden, so words can be moved). */
const EDIT_NODE: RevealNode = { visible: true, arriving: false, opacity: 0.8, scale: 1, starScale: 1, emphasis: 0.25, labelOpacity: 1, ring: 0 };

interface NodeInfo {
  id: string;
  text: string;
  /** Star center. */
  x: number;
  y: number;
  /** Resting font size. */
  fs: number;
}

export function ConstellationView({ track, lyrics, timeline, editing, style, safe, onActiveLine }: ConstellationViewProps) {
  const st = useStore(settingsStore);
  const cs = st.constellation;
  const manual = st.manualNodes[track.id];
  const growth = cs.layout === "growth";
  const safeEff = safe ?? (growth ? GROWTH_SAFE : DEFAULT_SAFE);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const picture = useSharedValue<SkPicture>(useMemo(emptyPicture, []));

  const density = cs.layout === "neural" ? "dense" : cs.density;
  const scenes = useMemo(() => buildScenes(lyrics, growth ? { density, targetWords: 9, maxWords: 14 } : { density }), [lyrics, density, growth]);
  const wordMap = useMemo(() => new Map<string, TimedWord>(timeline.words.map((w) => [w.id, w])), [timeline]);
  const times = useMemo(() => scenes.map((s) => sceneTimes(s, wordMap)), [scenes, wordMap]);
  const starts = useMemo(() => timeline.words.map((w) => w.startMs).sort((a, b) => a - b), [timeline]);
  /** For each word, the start of the previous timed word in its phrase (drives the "dot appears early" lead). */
  const prevStart = useMemo(() => {
    const m = new Map<string, number | undefined>();
    for (const s of scenes) {
      let prev: number | undefined;
      for (const n of s.nodes) {
        m.set(n.id, prev);
        const w = wordMap.get(n.id);
        if (w) prev = w.startMs;
      }
    }
    return m;
  }, [scenes, wordMap]);
  const syllableText = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const line of lyrics.lines) for (const w of line.words) if (w.syllables) m.set(w.id, w.syllables.map((s) => s.text));
    return m;
  }, [lyrics]);

  // Everything the frame loop reads that changes without restarting the loop.
  const live = useRef({ cs, manual, editing, reduced: st.reducedMotion, safe: safeEff, onActiveLine });
  live.current = { cs, manual, editing, reduced: st.reducedMotion, safe: safeEff, onActiveLine };
  const layouts = useRef<{ key: string; cache: Map<number, LayoutResult> }>({ key: "", cache: new Map() });
  const placedRef = useRef<{ nodes: PlacedNode[]; sceneIndex: number }>({ nodes: [], sceneIndex: 0 });
  /** Drag pointer = the label center, for every layout. */
  const drag = useRef<{ id: string; x: number; y: number } | undefined>(undefined);

  useEffect(() => {
    const { w, h } = size;
    if (w < 40 || h < 40) return;
    const player = getPlayer();
    const kit = makeKit(w, h);
    const recorder = Skia.PictureRecorder();
    const rect = Skia.XYWHRect(0, 0, w, h);
    const stars = makeStars(hashSeed(track.id), w, h);
    let raf = 0;
    let lastT = 0;
    let lastScene = -1;
    let fading: { index: number; at: number } | undefined;
    let lastLine = -2;
    let colorKey = "";
    let accentHex = "#e6d3a3";
    let litHex = "#fff6dc";

    const fontFor = (fs: number, bold: boolean): SkFont => {
      const k = `${Math.round(fs * 2) / 2}${bold ? "b" : "n"}`;
      let f = kit.fonts.get(k);
      if (!f) {
        f = matchFont({ fontFamily: "sans-serif", fontSize: Math.round(fs * 2) / 2, fontWeight: bold ? "bold" : "normal" });
        kit.fonts.set(k, f);
      }
      return f;
    };

    const layoutFor = (sceneIndex: number): LayoutResult | undefined => {
      const L = live.current;
      const scene = scenes[sceneIndex];
      if (!scene) return undefined;
      const key = `${L.cs.layout}|${L.cs.fontScale}|${density}|${w}x${h}|${JSON.stringify(L.manual ?? {})}|${L.safe.top}|${L.safe.bottom}`;
      if (layouts.current.key !== key) layouts.current = { key, cache: new Map() };
      let r = layouts.current.cache.get(sceneIndex);
      if (!r) {
        const input: LayoutInput = {
          nodes: scene.nodes,
          edges: scene.edges,
          kind: L.cs.layout,
          width: w,
          height: h,
          seed: hashSeed(`${track.id}#${scene.index}`),
          safe: L.safe,
          fontScale: L.cs.fontScale,
          density,
          measure: (text, fs) => fontFor(fs, false).getTextWidth(text),
          maxFontSize: 34,
        };
        if (L.manual) {
          input.manual = L.manual;
          input.locked = new Set(Object.keys(L.manual));
        }
        r = layoutScene(input);
        layouts.current.cache.set(sceneIndex, r);
      }
      return r;
    };

    const styleFor = (L: typeof live.current): RevealStyle => {
      const isGrowth = L.cs.layout === "growth";
      if (L.reduced) return { ...DEFAULT_REVEAL, bigScale: isGrowth ? 1.8 : 1.3, popMs: 1, settleMs: 1 };
      return { ...DEFAULT_REVEAL, bigScale: isGrowth ? GROWTH_BIG : 1.7, settleMs: L.cs.pastFadeMs };
    };

    /** Draw one phrase (edges first, then stars and labels). */
    const drawScene = (canvas: SkCanvas, index: number, alpha: number, posMs: number, activeLine: number, L: typeof live.current, rs: RevealStyle): void => {
      const scene = scenes[index];
      const layout = layoutFor(index);
      if (!scene || !layout || alpha < 0.01) return;
      const isGrowth = L.cs.layout === "growth";
      const staticMode = L.editing;
      const glowAmt = L.cs.glow;

      // Star anchors. Growth positions are label centers = star + labelOffset(restFs).
      const info = new Map<string, NodeInfo>();
      const placedNodes: PlacedNode[] = [];
      const texts = new Map(scene.nodes.map((n) => [n.id, n.text] as const));
      for (const n of layout.nodes) {
        if (n.hidden) continue;
        const d = drag.current;
        const p = d && d.id === n.id ? { ...n, x: d.x, y: d.y } : n;
        placedNodes.push(p);
        const fs = isGrowth ? p.fontSize : Math.max(10, p.fontSize / 1.7);
        info.set(p.id, { id: p.id, text: texts.get(p.id) ?? "", x: p.x, y: p.y - labelOffset(fs), fs });
      }
      if (staticMode) placedRef.current = { nodes: placedNodes, sceneIndex: index };

      // --- connections ----------------------------------------------------------------------
      for (const e of layout.edges) {
        const a = info.get(e.from);
        const b = info.get(e.to);
        if (!a || !b) continue;
        const wa = wordMap.get(e.from);
        const wb = wordMap.get(e.to);
        let first = a;
        let second = b;
        let later = wb;
        if (wa && wb && wa.startMs > wb.startMs) {
          first = b;
          second = a;
          later = wa;
        }
        if (!staticMode && !later) continue;
        const re = staticMode || !later ? { progress: 1, opacity: 0.4, glow: 0 } : revealEdge(later, prevStart.get(later.id), e.kind, posMs, rs);
        const op = re.opacity * alpha;
        if (op < 0.02 || re.progress < 0.01) continue;
        const dx = second.x - first.x;
        const dy = second.y - first.y;
        const len = Math.hypot(dx, dy);
        const g0 = starRadius(first.fs) * 1.3 + 2;
        const g1 = starRadius(second.fs) * 1.3 + 2;
        if (len < g0 + g1 + 4) continue;
        const ux = dx / len;
        const uy = dy / len;
        const sx = first.x + ux * g0;
        const sy = first.y + uy * g0;
        const fx = second.x - ux * g1;
        const fy = second.y - uy * g1;
        const ex = sx + (fx - sx) * re.progress;
        const ey = sy + (fy - sy) * re.progress;
        if (re.glow > 0.05) {
          kit.glowSoft.setColor(Skia.Color(accentHex));
          kit.glowSoft.setAlphaf(Math.min(1, re.glow * 0.4 * glowAmt) * alpha);
          canvas.drawLine(sx, sy, ex, ey, kit.glowSoft);
        }
        kit.stroke.setColor(Skia.Color(re.progress < 1 ? litHex : accentHex));
        kit.stroke.setAlphaf(Math.min(1, op));
        kit.stroke.setStrokeWidth(e.kind === "sequential" ? 1.1 : 0.8);
        canvas.drawLine(sx, sy, ex, ey, kit.stroke);
        if (re.progress < 1 && !staticMode) {
          kit.fill.setColor(Skia.Color(litHex));
          kit.fill.setAlphaf(Math.min(1, op));
          canvas.drawCircle(ex, ey, 1.8, kit.fill);
        }
      }

      // --- stars and labels -----------------------------------------------------------------
      for (const n of scene.nodes) {
        const ni = info.get(n.id);
        if (!ni) continue;
        const word = wordMap.get(n.id);
        if (!word && !staticMode) continue;
        const rv: RevealNode = staticMode || !word ? EDIT_NODE : revealNode(word, prevStart.get(n.id), posMs, rs);
        if (!rv.visible) continue;
        const op = Math.min(1, rv.opacity) * alpha;
        const R = starRadius(ni.fs) * 1.3 * rv.starScale;
        const color = mixHex(accentHex, litHex, rv.emphasis);

        if (rv.emphasis > 0.05 && !rv.arriving) {
          kit.glowWide.setColor(Skia.Color(accentHex));
          kit.glowWide.setAlphaf(Math.min(0.75, rv.emphasis * 0.45 * glowAmt) * alpha);
          canvas.drawCircle(ni.x, ni.y, R * 2.6, kit.glowWide);
        }
        canvas.save();
        canvas.translate(ni.x, ni.y);
        canvas.scale(R, R);
        kit.fill.setColor(Skia.Color(color));
        kit.fill.setAlphaf(op);
        canvas.drawPath(kit.star, kit.fill);
        canvas.restore();
        if (rv.ring > 0.02) {
          kit.stroke.setColor(Skia.Color(accentHex));
          kit.stroke.setAlphaf(rv.ring * 0.8 * alpha);
          kit.stroke.setStrokeWidth(1);
          canvas.drawCircle(ni.x, ni.y, R * 1.9, kit.stroke);
        }

        if (rv.labelOpacity > 0.01) {
          const fs = ni.fs * rv.scale;
          const font = fontFor(fs, rv.scale > 1.5);
          const width = font.getTextWidth(ni.text);
          const x0 = ni.x - width / 2;
          const base = ni.y + labelOffset(fs) + fs * 0.34;
          const state = word && rv.emphasis > 0.05 ? timeline.stateOf(word, posMs, activeLine) : undefined;
          const sylTexts = syllableText.get(n.id);
          const sylProgress = state?.syllableProgress;
          if (sylTexts && sylProgress && sylTexts.length === sylProgress.length) {
            // real syllable timing: the word fills in syllable by syllable
            kit.fill.setColor(Skia.Color(accentHex));
            kit.fill.setAlphaf(op * rv.labelOpacity * 0.7);
            canvas.drawText(ni.text, x0, base, kit.fill, font);
            let prefix = "";
            sylTexts.forEach((syl, i) => {
              const p = sylProgress[i] ?? 0;
              const left = x0 + font.getTextWidth(prefix);
              const segment = font.getTextWidth(prefix + syl) - (left - x0);
              prefix += syl;
              if (p > 0) drawLit(canvas, kit.fill, litHex, ni.text, x0, base, font, left, segment * p, fs, alpha);
            });
          } else {
            kit.fill.setColor(Skia.Color(color));
            kit.fill.setAlphaf(op * rv.labelOpacity);
            canvas.drawText(ni.text, x0, base, kit.fill, font);
          }
        }

        if (L.editing || L.manual?.[n.id]) {
          const p = placedNodes.find((x) => x.id === n.id);
          if (p) {
            kit.stroke.setColor(Skia.Color(L.manual?.[n.id] ? accentHex : "#ffffff"));
            kit.stroke.setAlphaf(L.manual?.[n.id] ? 0.55 : 0.18);
            kit.stroke.setStrokeWidth(1);
            canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(p.x - p.w / 2, p.y - p.h / 2, p.w, p.h), 6, 6), kit.stroke);
          }
        }
      }
    };

    const frame = (t: number) => {
      raf = requestAnimationFrame(frame);
      const L = live.current;
      const reduced = L.reduced;
      const minDt = reduced ? 66 : 33; // ~15 fps when reduced motion, ~30 fps otherwise
      if (t - lastT < minDt) return;
      lastT = t;

      const speed = reduced ? 0 : L.cs.animationSpeed;
      const posMs = player.clock.getPositionMs();
      const rs = styleFor(L);
      const pick = pickScene(times, posMs, rs);
      let index = pick.index;
      let alpha = pick.alpha;
      if (L.editing) {
        index = index >= 0 ? index : 0;
        alpha = 1;
      }

      if (index !== lastScene) {
        // keep drawing the phrase we just left for a moment, so the map dissolves rather than snaps
        if (lastScene >= 0 && index >= 0 && !L.editing && !reduced) fading = { index: lastScene, at: t };
        else fading = undefined;
        lastScene = index;
      }

      const ck = L.cs.color;
      if (ck !== colorKey) {
        colorKey = ck;
        accentHex = ck;
        litHex = mixHex(ck, "#ffffff", 0.55);
        kit.edgeShaders = makeEdgeShaders(w, h, ck);
      }

      const canvas = recorder.beginRecording(rect);
      canvas.drawColor(Skia.Color(BG));

      const activeLine = timeline.activeLineIndex(posMs);
      if (activeLine !== lastLine) {
        lastLine = activeLine;
        L.onActiveLine?.(lyrics.lines[activeLine]?.text ?? "");
      }

      // --- optional starfield (off by default) --------------------------------------------------
      if (L.cs.starfield) {
        for (const s of stars) {
          const tw = speed > 0 ? 0.65 + 0.35 * Math.sin(t * 0.001 * speed * s.rate + s.phase) : 0.8;
          kit.fill.setColor(Skia.Color("#ffffff"));
          kit.fill.setAlphaf(s.alpha * tw);
          canvas.drawCircle(s.x, s.y, s.r, kit.fill);
        }
      }

      // --- screen-edge glow: pulses with word onsets (lyric-driven, not audio-driven) ------------
      if (L.cs.edgeGlow) {
        const pulse = reduced ? 0 : onsetEnergy(starts, posMs);
        const base = index >= 0 ? 0.3 + 0.55 * pulse : 0.12;
        const breathe = speed > 0 ? 0.06 * Math.sin(t * 0.002 * speed) : 0;
        const intensity = Math.max(0, Math.min(1, (base * (0.4 + 0.6 * (index >= 0 ? alpha : 1)) * Math.min(1.5, L.cs.glow) + breathe)));
        const rects: [number, number, number, number][] = [
          [0, 0, EDGE_BAND, h],
          [w - EDGE_BAND, 0, EDGE_BAND, h],
          [0, 0, w, EDGE_BAND],
          [0, h - EDGE_BAND, w, EDGE_BAND],
        ];
        rects.forEach((r, i) => {
          const sh = kit.edgeShaders[i];
          if (!sh) return;
          kit.fill.setShader(sh);
          kit.fill.setAlphaf(intensity);
          canvas.drawRect(Skia.XYWHRect(r[0], r[1], r[2], r[3]), kit.fill);
          kit.fill.setShader(null);
        });
      }

      if (fading) {
        const k = 1 - (t - fading.at) / CROSSFADE_MS;
        if (k > 0.01) drawScene(canvas, fading.index, k, posMs, activeLine, L, rs);
        else fading = undefined;
      }
      if (index >= 0) drawScene(canvas, index, alpha, posMs, activeLine, L, rs);

      picture.value = recorder.finishRecordingAsPicture();
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [size.w, size.h, scenes, times, starts, prevStart, timeline, wordMap, syllableText, lyrics, track.id, density, picture]);

  // ---- dragging words (edit mode) --------------------------------------------------------------
  const hit = (x: number, y: number): PlacedNode | undefined => {
    let best: PlacedNode | undefined;
    let bestD = Infinity;
    for (const n of placedRef.current.nodes) {
      const dx = Math.max(Math.abs(x - n.x) - n.w / 2, 0);
      const dy = Math.max(Math.abs(y - n.y) - n.h / 2, 0);
      const d = Math.hypot(dx, dy);
      if (d < 14 && d < bestD) {
        best = n;
        bestD = d;
      }
    }
    return best;
  };

  return (
    <View
      style={[{ flex: 1, backgroundColor: BG }, style]}
      onLayout={(e) => setSize({ w: Math.round(e.nativeEvent.layout.width), h: Math.round(e.nativeEvent.layout.height) })}
      onStartShouldSetResponder={() => live.current.editing}
      onMoveShouldSetResponder={() => live.current.editing}
      onResponderGrant={(e: GestureResponderEvent) => {
        const n = hit(e.nativeEvent.locationX, e.nativeEvent.locationY);
        drag.current = n ? { id: n.id, x: n.x, y: n.y } : undefined;
      }}
      onResponderMove={(e: GestureResponderEvent) => {
        if (drag.current) drag.current = { id: drag.current.id, x: e.nativeEvent.locationX, y: e.nativeEvent.locationY };
      }}
      onResponderRelease={() => {
        const d = drag.current;
        drag.current = undefined;
        if (!d) return;
        const L = live.current;
        // Growth stores the STAR position (the label hangs below it); other layouts store the label center.
        let pos = { x: d.x, y: d.y };
        if (L.cs.layout === "growth") {
          const node = placedRef.current.nodes.find((n) => n.id === d.id);
          if (node) pos = { x: d.x, y: d.y - labelOffset(node.fontSize) };
        }
        settings.setNode(track.id, d.id, clamp01(toNormalized(pos, size.w, size.h, L.safe)));
      }}
      onResponderTerminate={() => {
        drag.current = undefined;
      }}
      accessibilityLabel="Constellation lyrics visualization. The current lyric is also shown as text."
    >
      <Canvas style={{ flex: 1 }} pointerEvents="none">
        <Picture picture={picture} />
      </Canvas>
    </View>
  );
}

function clamp01(p: { x: number; y: number }): { x: number; y: number } {
  return { x: Math.min(1, Math.max(0, p.x)), y: Math.min(1, Math.max(0, p.y)) };
}

/** Draw `text` in the lit color, visible only inside [clipLeft, clipLeft + clipWidth] so the fill sweeps across the word. */
function drawLit(canvas: SkCanvas, paint: SkPaint, litHex: string, text: string, textX: number, baseline: number, font: SkFont, clipLeft: number, clipWidth: number, fs: number, alpha: number): void {
  canvas.save();
  canvas.clipRect(Skia.XYWHRect(clipLeft, baseline - fs * 1.1, clipWidth, fs * 1.6), ClipOp.Intersect, true);
  paint.setColor(Skia.Color(litHex));
  paint.setAlphaf(Math.min(1, 0.98 * alpha));
  canvas.drawText(text, textX, baseline, paint, font);
  canvas.restore();
}

/** A four-point sparkle of radius 1 centered on the origin. */
function makeStarPath(): SkPath {
  const k = (0.26 * Math.SQRT1_2).toFixed(4);
  const d = `M0 -1 L${k} -${k} L1 0 L${k} ${k} L0 1 L-${k} ${k} L-1 0 L-${k} -${k} Z`;
  const p = Skia.Path.MakeFromSVGString(d);
  if (!p) throw new Error("star path failed");
  return p;
}

function makeKit(w: number, h: number): Kit {
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  const stroke = Skia.Paint();
  stroke.setAntiAlias(true);
  stroke.setStyle(PaintStyle.Stroke);
  stroke.setStrokeWidth(1.1);
  const glowSoft = Skia.Paint();
  glowSoft.setAntiAlias(true);
  glowSoft.setStyle(PaintStyle.Stroke);
  glowSoft.setStrokeWidth(5);
  glowSoft.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 5, true));
  const glowWide = Skia.Paint();
  glowWide.setAntiAlias(true);
  glowWide.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 10, true));
  return { fonts: new Map(), fill, stroke, glowSoft, glowWide, edgeShaders: makeEdgeShaders(w, h, "#e6d3a3"), star: makeStarPath() };
}

function makeEdgeShaders(w: number, h: number, hex: string): SkShader[] {
  const colors = [Skia.Color(hex), Skia.Color(mixHex(hex, BG, 0.72)), Skia.Color(BG)];
  const stops = [0, 0.25, 1];
  const band = EDGE_BAND;
  const g = (x0: number, y0: number, x1: number, y1: number) => Skia.Shader.MakeLinearGradient({ x: x0, y: y0 }, { x: x1, y: y1 }, colors, stops, TileMode.Clamp);
  return [g(0, 0, band, 0), g(w, 0, w - band, 0), g(0, 0, 0, band), g(0, h, 0, h - band)];
}

interface Star {
  x: number;
  y: number;
  r: number;
  alpha: number;
  phase: number;
  rate: number;
}

function makeStars(seed: number, w: number, h: number): Star[] {
  const rng = mulberry32(seed ^ 0x9e3779b9);
  const count = Math.round(Math.min(110, (w * h) / 5200));
  return Array.from({ length: count }, () => ({
    x: rng() * w,
    y: rng() * h,
    r: 0.5 + rng() * 1.1,
    alpha: 0.12 + rng() * 0.32,
    phase: rng() * 6.28,
    rate: 0.6 + rng() * 1.6,
  }));
}

export type { ConstellationSettings };
