import type { ConnectionDensity, LayoutKind } from "@sonora/core/constellation/types";
import { createStore, persistStore } from "../util/store";

export interface ConstellationSettings {
  layout: LayoutKind;
  density: ConnectionDensity;
  /** Accent color of lit words and connections. */
  color: string;
  glow: number; // 0..2
  /** Speed of ambient motion and light travel. 0 freezes decorative motion (lyric timing is unaffected). */
  animationSpeed: number; // 0..2
  fontScale: number; // 0.6..1.6
  starfield: boolean;
  particles: boolean;
  edgeGlow: boolean;
  /** Time a sung word takes to shrink from big to its small resting size, ms. */
  pastFadeMs: number;
}

export interface Preset {
  id: string;
  name: string;
  settings: ConstellationSettings;
}

export interface SettingsState {
  constellation: ConstellationSettings;
  presets: Preset[];
  /** View used by the Lyrics tab. */
  lyricsView: "lines" | "constellation";
  /** Spread line-synced lyrics over words. Always labelled "estimated" in the UI. */
  estimateWordTiming: boolean;
  reducedMotion: boolean;
  /** Manually moved/locked nodes: trackId -> nodeId -> normalized position. */
  manualNodes: Record<string, Record<string, { x: number; y: number }>>;
  /** Personal timing nudge per track in ms (never replaces provider data). */
  timingOffsets: Record<string, number>;
}

export const DEFAULT_CONSTELLATION: ConstellationSettings = {
  layout: "growth",
  density: "normal",
  color: "#e6d3a3",
  glow: 1,
  animationSpeed: 1,
  fontScale: 1,
  starfield: false,
  particles: false,
  edgeGlow: true,
  pastFadeMs: 700,
};

export const BUILT_IN_PRESETS: Preset[] = [
  { id: "gold", name: "Gold", settings: { ...DEFAULT_CONSTELLATION } },
  { id: "aurora", name: "Aurora", settings: { ...DEFAULT_CONSTELLATION, color: "#7fe3c4", glow: 1.2 } },
  { id: "ember", name: "Ember", settings: { ...DEFAULT_CONSTELLATION, color: "#ffb36b", density: "dense", glow: 1.3 } },
  { id: "mono", name: "Mono", settings: { ...DEFAULT_CONSTELLATION, color: "#ffffff", density: "sparse", edgeGlow: false, glow: 0.7 } },
  { id: "neon", name: "Neon", settings: { ...DEFAULT_CONSTELLATION, color: "#ff6bd6", density: "dense", glow: 1.6 } },
  { id: "night-sky", name: "Night sky", settings: { ...DEFAULT_CONSTELLATION, color: "#8fb0ff", layout: "classic", starfield: true, particles: true } },
];

export const settingsStore = createStore<SettingsState>({
  constellation: DEFAULT_CONSTELLATION,
  presets: [],
  lyricsView: "constellation",
  estimateWordTiming: true,
  reducedMotion: false,
  manualNodes: {},
  timingOffsets: {},
});

export const settings = {
  setConstellation(patch: Partial<ConstellationSettings>) {
    settingsStore.set((s) => ({ constellation: { ...s.constellation, ...patch } }));
  },
  savePreset(name: string) {
    const preset: Preset = { id: `p-${Date.now().toString(36)}`, name: name.trim() || "My preset", settings: settingsStore.get().constellation };
    settingsStore.set((s) => ({ presets: [...s.presets, preset] }));
  },
  deletePreset(id: string) {
    settingsStore.set((s) => ({ presets: s.presets.filter((p) => p.id !== id) }));
  },
  applyPreset(p: Preset) {
    settingsStore.set({ constellation: { ...DEFAULT_CONSTELLATION, ...p.settings } });
  },
  resetConstellation() {
    settingsStore.set({ constellation: DEFAULT_CONSTELLATION });
  },
  setNode(trackId: string, nodeId: string, pos: { x: number; y: number }) {
    settingsStore.set((s) => ({ manualNodes: { ...s.manualNodes, [trackId]: { ...(s.manualNodes[trackId] ?? {}), [nodeId]: pos } } }));
  },
  clearNodes(trackId: string) {
    settingsStore.set((s) => {
      const { [trackId]: _removed, ...rest } = s.manualNodes;
      return { manualNodes: rest };
    });
  },
  setTimingOffset(trackId: string, ms: number) {
    settingsStore.set((s) => ({ timingOffsets: { ...s.timingOffsets, [trackId]: ms } }));
  },
  set(patch: Partial<SettingsState>) {
    settingsStore.set(patch);
  },
};

export function hydrateSettings(): Promise<void> {
  return persistStore(settingsStore, "sonora.settings.v2");
}
