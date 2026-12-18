import type { Track } from "@sonora/core/providers/types";
import { createStore, persistStore } from "../util/store";

export interface LibraryTrack extends Track {
  /** Folder (device album) the file lives in; shown as the album when no tag data exists. */
  folder?: string;
  addedAt: number;
}

export interface Playlist {
  id: string;
  name: string;
  trackIds: string[];
}

export interface HistoryEntry {
  trackId: string;
  playedAt: number;
}

export interface LibraryState {
  tracks: LibraryTrack[];
  favorites: string[];
  history: HistoryEntry[];
  playCounts: Record<string, number>;
  playlists: Playlist[];
  historyEnabled: boolean;
  lastScanAt: number | undefined;
}

export const libraryStore = createStore<LibraryState>({
  tracks: [],
  favorites: [],
  history: [],
  playCounts: {},
  playlists: [],
  historyEnabled: true,
  lastScanAt: undefined,
});

const MAX_HISTORY = 300;

export const library = {
  setTracks(tracks: LibraryTrack[]) {
    const ids = new Set(tracks.map((t) => t.id));
    libraryStore.set((s) => ({
      tracks,
      lastScanAt: Date.now(),
      // forget favorites/playlist entries for files that no longer exist
      favorites: s.favorites.filter((id) => ids.has(id)),
      playlists: s.playlists.map((p) => ({ ...p, trackIds: p.trackIds.filter((id) => ids.has(id)) })),
    }));
  },
  toggleFavorite(id: string) {
    libraryStore.set((s) => ({ favorites: s.favorites.includes(id) ? s.favorites.filter((x) => x !== id) : [...s.favorites, id] }));
  },
  recordPlay(id: string) {
    if (!libraryStore.get().historyEnabled) return;
    libraryStore.set((s) => ({
      history: [{ trackId: id, playedAt: Date.now() }, ...s.history].slice(0, MAX_HISTORY),
      playCounts: { ...s.playCounts, [id]: (s.playCounts[id] ?? 0) + 1 },
    }));
  },
  clearHistory() {
    libraryStore.set({ history: [], playCounts: {} });
  },
  setHistoryEnabled(on: boolean) {
    libraryStore.set({ historyEnabled: on });
  },
  createPlaylist(name: string): string {
    const id = `pl-${Date.now().toString(36)}`;
    libraryStore.set((s) => ({ playlists: [...s.playlists, { id, name: name.trim() || "New playlist", trackIds: [] }] }));
    return id;
  },
  deletePlaylist(id: string) {
    libraryStore.set((s) => ({ playlists: s.playlists.filter((p) => p.id !== id) }));
  },
  addToPlaylist(playlistId: string, trackId: string) {
    libraryStore.set((s) => ({
      playlists: s.playlists.map((p) => (p.id === playlistId && !p.trackIds.includes(trackId) ? { ...p, trackIds: [...p.trackIds, trackId] } : p)),
    }));
  },
  removeFromPlaylist(playlistId: string, trackId: string) {
    libraryStore.set((s) => ({ playlists: s.playlists.map((p) => (p.id === playlistId ? { ...p, trackIds: p.trackIds.filter((t) => t !== trackId) } : p)) }));
  },
};

export function hydrateLibrary(): Promise<void> {
  return persistStore(libraryStore, "sonora.library.v1");
}

export function trackById(id: string): LibraryTrack | undefined {
  return libraryStore.get().tracks.find((t) => t.id === id);
}
