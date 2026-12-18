import { buildScenes, sceneIndexAt } from "@sonora/core/constellation/graph";
import { layoutScene, toNormalized, type LayoutInput } from "@sonora/core/constellation/layout";
import { hashSeed, mulberry32 } from "@sonora/core/constellation/rng";
import type { Insets, LayoutResult, PlacedNode } from "@sonora/core/constellation/types";
import { DEFAULT_STYLE, edgeVisual, nodeVisual, type VisualStyle } from "@sonora/core/constellation/visual";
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
  type SkPicture,
  type SkShader,
} from "@shopify/react-native-skia";
import React, { useEffect, useMemo, useRef, useState } from "react";
import { View, type GestureResponderEvent, type StyleProp, type ViewStyle } from "react-native";
import { useSharedValue } from "react-native-reanimated";
import { getPlayer } from "../platform/player";
import { settings, settingsStore, type ConstellationSettings } from "../state/settings";
import { useStore } from "../util/store";

const BG = "#07080c";
const DEFAULT_SAFE: Insets = { top: 28, right: 18, bottom: 28, left: 18 };

function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  const v = m ? parseInt(m[1] as string, 16) : 0x8fb0ff;
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
}
function mixHex(a: string, b: string, t: number): string {
  const [ar, ag, ab] = hexToRgb(a);
  const [br, bg, bb] = hexToRgb(b);
  const c = (x: number, y: number) => Math.round(x + (y - x) * t);
  return `#${[c(ar, br), c(ag, bg), c(ab, bb)].map((n) => n.toString(16).padStart(2, "0")).join("")}`;
}

/** Point on the border of a w×h box centered at (cx,cy), in the direction of (tx,ty). */
function borderPoint(cx: number, cy: number, w: number, h: number, tx: number, ty: number, pad = 3): { x: number; y: number } {
  const dx = tx - cx;
  const dy = ty - cy;
  if (dx === 0 && dy === 0) return { x: cx, y: cy };
  const sx = (w / 2 + pad) / Math.abs(dx || 1e-6);
  const sy = (h / 2 + pad) / Math.abs(dy || 1e-6);
  const s = Math.min(sx, sy, 1);
  return { x: cx + dx * s, y: cy + dy * s };
}

interface Frameworks {
  fonts: Map<number, SkFont>;
  fill: SkPaint;
  stroke: SkPaint;
  glowSoft: SkPaint;
  glowWide: SkPaint;
  edgeShaders: SkShader[];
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

export function ConstellationView({ track, lyrics, timeline, editing, style, safe = DEFAULT_SAFE, onActiveLine }: ConstellationViewProps) {
  const st = useStore(settingsStore);
  const cs = st.constellation;
  const manual = st.manualNodes[track.id];
  const [size, setSize] = useState({ w: 0, h: 0 });
  const picture = useSharedValue<SkPicture>(useMemo(emptyPicture, []));

  const density = cs.layout === "neural" ? "dense" : cs.density;
  const scenes = useMemo(() => buildScenes(lyrics, { density }), [lyrics, density]);
  const wordMap = useMemo(() => new Map<string, TimedWord>(timeline.words.map((w) => [w.id, w])), [timeline]);
  const syllableText = useMemo(() => {
    const m = new Map<string, string[]>();
    for (const line of lyrics.lines) for (const w of line.words) if (w.syllables) m.set(w.id, w.syllables.map((s) => s.text));
    return m;
  }, [lyrics]);

  // Everything the frame loop reads that changes without restarting the loop.
  const live = useRef({ cs, manual, editing, reduced: st.reducedMotion, safe, onActiveLine });
  live.current = { cs, manual, editing, reduced: st.reducedMotion, safe, onActiveLine };
  const layouts = useRef<{ key: string; cache: Map<number, LayoutResult> }>({ key: "", cache: new Map() });
  const placedRef = useRef<{ nodes: PlacedNode[]; sceneIndex: number }>({ nodes: [], sceneIndex: 0 });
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
    let sceneChangedAt = 0;
    let lastLine = -2;
    let colorKey = "";
    let accentHex = "#8fb0ff";
    let litHex = "#ffffff";

    const fontFor = (fs: number): SkFont => {
      const k = Math.round(fs * 2) / 2;
      let f = kit.fonts.get(k);
      if (!f) {
        f = matchFont({ fontFamily: "sans-serif", fontSize: k, fontWeight: "600" });
        kit.fonts.set(k, f);
      }
      return f;
    };

    const layoutFor = (sceneIndex: number): LayoutResult | undefined => {
      const L = live.current;
      const scene = scenes[sceneIndex];
      if (!scene) return undefined;
      const key = `${L.cs.layout}|${L.cs.fontScale}|${density}|${w}x${h}|${JSON.stringify(L.manual ?? {})}|${L.safe.top}`;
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
          measure: (text, fs) => fontFor(fs).getTextWidth(text),
          maxFontSize: 34,
        };
        const nodeManual = L.manual;
        if (nodeManual) {
          input.manual = nodeManual;
          input.locked = new Set(Object.keys(nodeManual));
        }
        r = layoutScene(input);
        layouts.current.cache.set(sceneIndex, r);
      }
      return r;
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
      const sceneIndex = scenes.length > 0 ? sceneIndexAt(scenes, posMs) : 0;
      if (sceneIndex !== lastScene) {
        lastScene = sceneIndex;
        sceneChangedAt = t;
      }
      const layout = layoutFor(sceneIndex);
      const scene = scenes[sceneIndex];

      const ck = L.cs.color;
      if (ck !== colorKey) {
        colorKey = ck;
        accentHex = ck;
        litHex = mixHex(ck, "#ffffff", 0.72);
        kit.edgeShaders = makeEdgeShaders(w, h, ck);
      }

      const canvas = recorder.beginRecording(rect);
      canvas.drawColor(Skia.Color(BG));

      const style: VisualStyle = { ...DEFAULT_STYLE, glow: L.cs.glow, pastFadeMs: L.cs.pastFadeMs };
      const activeLine = timeline.activeLineIndex(posMs);
      if (activeLine !== lastLine) {
        lastLine = activeLine;
        const text = lyrics.lines[activeLine]?.text ?? "";
        L.onActiveLine?.(text);
      }

      // --- starfield -------------------------------------------------------------------------
      if (L.cs.starfield) {
        for (const s of stars) {
          const tw = speed > 0 ? 0.65 + 0.35 * Math.sin(t * 0.001 * speed * s.rate + s.phase) : 0.8;
          kit.fill.setColor(Skia.Color("#ffffff"));
          kit.fill.setAlphaf(s.alpha * tw);
          canvas.drawCircle(s.x, s.y, s.r, kit.fill);
        }
      }

      let activePulse = 0;

      if (layout && scene) {
        const fade = Math.min(1, (t - sceneChangedAt) / 500);
        const placed = new Map<string, PlacedNode>();
        for (const n of layout.nodes) {
          if (n.hidden) continue;
          const d = drag.current;
          placed.set(n.id, d && d.id === n.id ? { ...n, x: d.x, y: d.y } : n);
        }
        placedRef.current = { nodes: [...placed.values()], sceneIndex };

        const states = new Map<string, { word: TimedWord; state: ReturnType<LyricsTimeline["stateOf"]> }>();
        for (const n of scene.nodes) {
          const word = wordMap.get(n.id);
          if (word) states.set(n.id, { word, state: timeline.stateOf(word, posMs, activeLine) });
        }

        // --- connections --------------------------------------------------------------------
        for (const e of layout.edges) {
          const a = placed.get(e.from);
          const b = placed.get(e.to);
          if (!a || !b) continue;
          const ev = edgeVisual(e, states, posMs, style);
          const alpha = ev.opacity * fade;
          if (alpha < 0.02) continue;
          const p0 = borderPoint(a.x, a.y, a.w, a.h, b.x, b.y);
          const p1 = borderPoint(b.x, b.y, b.w, b.h, a.x, a.y);
          if (ev.glow > 0.05) {
            kit.glowSoft.setColor(Skia.Color(accentHex));
            kit.glowSoft.setAlphaf(Math.min(1, ev.glow * 0.5) * fade);
            canvas.drawLine(p0.x, p0.y, p1.x, p1.y, kit.glowSoft);
          }
          kit.stroke.setColor(Skia.Color(ev.lightFront > 0 ? litHex : accentHex));
          kit.stroke.setAlphaf(alpha * (e.kind === "sequential" ? 0.9 : 0.55));
          kit.stroke.setStrokeWidth(e.kind === "sequential" ? 1.2 + ev.lightFront : 0.8);
          canvas.drawLine(p0.x, p0.y, p1.x, p1.y, kit.stroke);
          if (L.cs.particles && !reduced && ev.lightFront > 0.02 && ev.lightFront < 0.98) {
            // light front travelling from the earlier word to the later one
            const aFirst = (wordMap.get(e.from)?.startMs ?? 0) <= (wordMap.get(e.to)?.startMs ?? 0);
            const f = aFirst ? ev.lightFront : 1 - ev.lightFront;
            kit.fill.setColor(Skia.Color("#ffffff"));
            kit.fill.setAlphaf(0.9 * fade);
            canvas.drawCircle(p0.x + (p1.x - p0.x) * f, p0.y + (p1.y - p0.y) * f, 2.4, kit.fill);
          }
        }

        // --- words (nodes) ------------------------------------------------------------------
        for (const n of placed.values()) {
          const s = states.get(n.id);
          const font = fontFor(n.fontSize);
          const tw = wordMap.get(n.id);
          const text = scene.nodes.find((x) => x.id === n.id)?.text ?? "";
          const v = s
            ? nodeVisual(s.word, s.state, posMs, style)
            : { opacity: style.upcomingOpacity, lit: 0, glow: 0, scale: 1 };
          if (tw && s?.state.phase === "current") activePulse = Math.max(activePulse, Math.sin(Math.PI * Math.min(1, s.state.progress)));

          const width = font.getTextWidth(text);
          const x0 = n.x - width / 2;
          const base = n.y + n.fontSize * 0.34;
          const scale = reduced ? 1 : v.scale;

          canvas.save();
          if (scale !== 1) {
            canvas.translate(n.x, n.y);
            canvas.scale(scale, scale);
            canvas.translate(-n.x, -n.y);
          }
          if (v.glow > 0.08) {
            kit.glowWide.setColor(Skia.Color(accentHex));
            kit.glowWide.setAlphaf(Math.min(0.85, v.glow * 0.55) * fade);
            canvas.drawCircle(n.x, n.y, n.fontSize * (0.7 + 0.5 * v.glow), kit.glowWide);
          }
          // unlit text
          kit.fill.setColor(Skia.Color("#dfe6f7"));
          kit.fill.setAlphaf(v.opacity * 0.85 * fade);
          canvas.drawText(text, x0, base, kit.fill, font);

          // lit overlay, clipped to the illuminated fraction (per syllable when real syllable timing exists)
          const sylTexts = syllableText.get(n.id);
          if (v.syllableLit && sylTexts && sylTexts.length === v.syllableLit.length) {
            let prefix = "";
            sylTexts.forEach((syl, i) => {
              const p = v.syllableLit?.[i] ?? 0;
              const left = x0 + font.getTextWidth(prefix);
              const full = font.getTextWidth(prefix + syl);
              prefix += syl;
              const segmentWidth = full - (left - x0);
              if (p > 0) drawLit(canvas, kit.fill, litHex, text, x0, base, font, left, segmentWidth * p, n, fade);
            });
          } else if (v.lit > 0) {
            drawLit(canvas, kit.fill, litHex, text, x0, base, font, x0, width * v.lit, n, fade);
          }
          canvas.restore();

          if (L.editing || L.manual?.[n.id]) {
            kit.stroke.setColor(Skia.Color(L.manual?.[n.id] ? accentHex : "#ffffff"));
            kit.stroke.setAlphaf(L.manual?.[n.id] ? 0.55 : 0.18);
            kit.stroke.setStrokeWidth(1);
            canvas.drawRRect(Skia.RRectXY(Skia.XYWHRect(n.x - n.w / 2, n.y - n.h / 2, n.w, n.h), 6, 6), kit.stroke);
          }
        }

        // --- sparks around the active word (decorative; driven by lyric timing, not audio) ---
        if (L.cs.particles && !reduced) {
          for (const n of placed.values()) {
            const s = states.get(n.id);
            if (s?.state.phase !== "current") continue;
            for (let k = 0; k < 6; k++) {
              const life = ((t * 0.001 * speed * 0.9 + k / 6) % 1 + 1) % 1;
              const ang = k * 1.047 + (t * 0.0006 * speed);
              const r = n.fontSize * (0.8 + 1.1 * life);
              kit.fill.setColor(Skia.Color(litHex));
              kit.fill.setAlphaf((1 - life) * 0.7 * fade);
              canvas.drawCircle(n.x + Math.cos(ang) * r, n.y + Math.sin(ang) * r * 0.7, 1.8 * (1 - life) + 0.4, kit.fill);
            }
          }
        }
      }

      // --- screen-edge illumination: follows lyric activity ----------------------------------------
      if (L.cs.edgeGlow) {
        const intensity = (0.1 + 0.4 * activePulse) * Math.min(1.4, L.cs.glow);
        const band = 26;
        const rects: [number, number, number, number][] = [
          [0, 0, band, h],
          [w - band, 0, band, h],
          [0, 0, w, band],
          [0, h - band, w, band],
        ];
        rects.forEach((r, i) => {
          const sh = kit.edgeShaders[i];
          if (!sh) return;
          kit.fill.setShader(sh);
          kit.fill.setAlphaf(Math.min(1, intensity));
          canvas.drawRect(Skia.XYWHRect(r[0], r[1], r[2], r[3]), kit.fill);
          kit.fill.setShader(null);
        });
      }

      picture.value = recorder.finishRecordingAsPicture();
    };

    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [size.w, size.h, scenes, timeline, wordMap, syllableText, lyrics, track.id, density, picture]);

  // ---- dragging nodes (edit mode) ----------------------------------------------------------------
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
        if (d) settings.setNode(track.id, d.id, clamp01(toNormalized({ x: d.x, y: d.y }, size.w, size.h, live.current.safe)));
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

/** Draw `text` in the lit color, visible only inside [clipLeft, clipLeft + clipWidth] so illumination sweeps across the word. */
function drawLit(canvas: SkCanvas, paint: SkPaint, litHex: string, text: string, textX: number, baseline: number, font: SkFont, clipLeft: number, clipWidth: number, n: PlacedNode, fade: number): void {
  canvas.save();
  canvas.clipRect(Skia.XYWHRect(clipLeft, n.y - n.h, clipWidth, n.h * 2), ClipOp.Intersect, true);
  paint.setColor(Skia.Color(litHex));
  paint.setAlphaf(Math.min(1, 0.98 * fade));
  canvas.drawText(text, textX, baseline, paint, font);
  canvas.restore();
}

function makeKit(w: number, h: number): Frameworks {
  const fill = Skia.Paint();
  fill.setAntiAlias(true);
  const stroke = Skia.Paint();
  stroke.setAntiAlias(true);
  stroke.setStyle(PaintStyle.Stroke);
  stroke.setStrokeWidth(1.2);
  const glowSoft = Skia.Paint();
  glowSoft.setAntiAlias(true);
  glowSoft.setStyle(PaintStyle.Stroke);
  glowSoft.setStrokeWidth(5);
  glowSoft.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 5, true));
  const glowWide = Skia.Paint();
  glowWide.setAntiAlias(true);
  glowWide.setMaskFilter(Skia.MaskFilter.MakeBlur(BlurStyle.Normal, 12, true));
  return { fonts: new Map(), fill, stroke, glowSoft, glowWide, edgeShaders: makeEdgeShaders(w, h, "#8fb0ff") };
}

function makeEdgeShaders(w: number, h: number, hex: string): SkShader[] {
  const solid = Skia.Color(hex);
  const clear = Skia.Color(mixHex(hex, BG, 1));
  const band = 26;
  const g = (x0: number, y0: number, x1: number, y1: number) => Skia.Shader.MakeLinearGradient({ x: x0, y: y0 }, { x: x1, y: y1 }, [solid, clear], [0, 1], TileMode.Clamp);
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
