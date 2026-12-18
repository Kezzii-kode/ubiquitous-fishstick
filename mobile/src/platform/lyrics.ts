import AsyncStorage from "@react-native-async-storage/async-storage";
import { applyCorrections } from "@sonora/core/lyrics/corrections";
import { estimateWordTiming } from "@sonora/core/lyrics/estimate";
import type { TrackQuery } from "@sonora/core/lyrics/match";
import { parseLyricsText } from "@sonora/core/lyrics/parse";
import { LrclibProvider } from "@sonora/core/lyrics/providers/lrclib";
import { LyricsService, type CachedLyrics, type LyricsOutcome, type LyricsStore } from "@sonora/core/lyrics/service";
import { LyricsTimeline } from "@sonora/core/lyrics/timeline";
import type { Lyrics } from "@sonora/core/lyrics/types";
import type { Track } from "@sonora/core/providers/types";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { settingsStore } from "../state/settings";
import { useStore } from "../util/store";

const PREFIX = "sonora.lyrics.";

/** Lyrics cache persisted on the device so previously fetched lyrics work offline. */
class AsyncLyricsStore implements LyricsStore {
  async get(key: string): Promise<CachedLyrics | undefined> {
    try {
      const raw = await AsyncStorage.getItem(PREFIX + key);
      return raw ? (JSON.parse(raw) as CachedLyrics) : undefined;
    } catch {
      return undefined;
    }
  }
  async put(key: string, value: CachedLyrics): Promise<void> {
    await AsyncStorage.setItem(PREFIX + key, JSON.stringify(value));
  }
  async delete(key: string): Promise<void> {
    await AsyncStorage.removeItem(PREFIX + key);
  }
  async clear(): Promise<void> {
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k.startsWith(PREFIX));
    if (keys.length > 0) await AsyncStorage.multiRemove(keys);
  }
}

export const lyricsService = new LyricsService([new LrclibProvider((url, init) => fetch(url, init))], new AsyncLyricsStore());

export function queryFor(t: Track): TrackQuery {
  return { title: t.title, artist: t.artists[0] ?? "", durationMs: t.durationMs, ...(t.album ? { album: t.album } : {}), ...(t.isrc ? { isrc: t.isrc } : {}) };
}

export type LyricsLoad =
  | { state: "idle" }
  | { state: "loading" }
  | { state: "ready"; lyrics: Lyrics; confidence: number; fromCache: boolean; manual: boolean }
  | { state: "choose"; outcome: Extract<LyricsOutcome, { kind: "needs-selection" }> }
  | { state: "instrumental" }
  | { state: "none"; errors: string[] };

export interface UseLyrics {
  load: LyricsLoad;
  /** Lyrics after the user's timing offset and optional (labelled) estimation. */
  lyrics: Lyrics | undefined;
  timeline: LyricsTimeline | undefined;
  refresh(): void;
  choose(lyrics: Lyrics): void;
  setOwn(text: string): void;
  forget(): void;
}

export function useLyrics(track: Track | undefined): UseLyrics {
  const settings = useStore(settingsStore);
  const [load, setLoad] = useState<LyricsLoad>({ state: "idle" });
  const seq = useRef(0);

  const run = useCallback(
    (t: Track, refresh: boolean) => {
      const mine = ++seq.current;
      setLoad({ state: "loading" });
      lyricsService
        .find(queryFor(t), { refresh })
        .then((o) => {
          if (mine !== seq.current) return;
          if (o.kind === "found") setLoad({ state: "ready", lyrics: o.lyrics, confidence: o.confidence, fromCache: o.fromCache, manual: o.manual });
          else if (o.kind === "needs-selection") setLoad({ state: "choose", outcome: o });
          else if (o.kind === "instrumental") setLoad({ state: "instrumental" });
          else setLoad({ state: "none", errors: o.providerErrors });
        })
        .catch((e: unknown) => {
          if (mine === seq.current) setLoad({ state: "none", errors: [e instanceof Error ? e.message : String(e)] });
        });
    },
    [],
  );

  useEffect(() => {
    if (!track) {
      seq.current++;
      setLoad({ state: "idle" });
      return;
    }
    run(track, false);
  }, [track?.id, run]);

  const offset = track ? (settings.timingOffsets[track.id] ?? 0) : 0;
  const base = load.state === "ready" ? load.lyrics : undefined;
  const lyrics = useMemo(() => {
    if (!base) return undefined;
    let l = offset !== 0 ? applyCorrections(base, { globalOffsetMs: offset }) : base;
    if (settings.estimateWordTiming && l.syncLevel === "line") l = estimateWordTiming(l, track ? { trackDurationMs: track.durationMs } : {});
    return l;
  }, [base, offset, settings.estimateWordTiming, track?.durationMs]);
  const timeline = useMemo(() => (lyrics ? new LyricsTimeline(lyrics) : undefined), [lyrics]);

  return {
    load,
    lyrics,
    timeline,
    refresh: () => track && run(track, true),
    choose: (l) => {
      if (!track) return;
      void lyricsService.saveManual(queryFor(track), l).then(() => setLoad({ state: "ready", lyrics: l, confidence: 1, fromCache: false, manual: true }));
    },
    setOwn: (text) => {
      if (!track) return;
      const l = parseLyricsText(text, { source: { provider: "Added by you" } });
      void lyricsService.saveManual(queryFor(track), l).then(() => setLoad({ state: "ready", lyrics: l, confidence: 1, fromCache: false, manual: true }));
    },
    forget: () => {
      if (!track) return;
      void lyricsService.forget(queryFor(track)).then(() => run(track, true));
    },
  };
}
