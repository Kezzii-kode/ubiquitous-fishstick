import { createStore } from "../util/store";

export type Tab = "home" | "search" | "library" | "lyrics" | "settings";

export interface NavState {
  tab: Tab;
  playerOpen: boolean;
  queueOpen: boolean;
  /** Immersive constellation: hides all chrome. */
  fullscreen: boolean;
}

export const navStore = createStore<NavState>({ tab: "home", playerOpen: false, queueOpen: false, fullscreen: false });

export const nav = {
  tab: (tab: Tab) => navStore.set({ tab }),
  openPlayer: () => navStore.set({ playerOpen: true }),
  closePlayer: () => navStore.set({ playerOpen: false, queueOpen: false }),
  openQueue: () => navStore.set({ queueOpen: true }),
  closeQueue: () => navStore.set({ queueOpen: false }),
  fullscreen: (on: boolean) => navStore.set({ fullscreen: on }),
  /** Handle the Android back button; returns true when it was consumed. */
  back(): boolean {
    const s = navStore.get();
    if (s.fullscreen) return (navStore.set({ fullscreen: false }), true);
    if (s.queueOpen) return (navStore.set({ queueOpen: false }), true);
    if (s.playerOpen) return (navStore.set({ playerOpen: false }), true);
    if (s.tab !== "home") return (navStore.set({ tab: "home" }), true);
    return false;
  },
};
