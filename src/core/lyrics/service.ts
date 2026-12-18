import { AUTO_ACCEPT_CONFIDENCE, rankCandidates, type MatchResult, type TrackQuery } from "./match";
import type { LyricsCandidate, LyricsProvider } from "./providers/lrclib";
import type { Lyrics } from "./types";

export interface CachedLyrics {
  lyrics: Lyrics;
  confidence: number;
  fetchedAt: number;
  /** True when the user manually chose this result. */
  manual: boolean;
}

/** Storage abstraction; mobile backs it with AsyncStorage, desktop with its database. */
export interface LyricsStore {
  get(key: string): Promise<CachedLyrics | undefined>;
  put(key: string, value: CachedLyrics): Promise<void>;
  delete(key: string): Promise<void>;
  clear(): Promise<void>;
}

export class MemoryLyricsStore implements LyricsStore {
  private m = new Map<string, CachedLyrics>();
  async get(key: string) {
    return this.m.get(key);
  }
  async put(key: string, value: CachedLyrics) {
    this.m.set(key, value);
  }
  async delete(key: string) {
    this.m.delete(key);
  }
  async clear() {
    this.m.clear();
  }
}

export type LyricsOutcome =
  | { kind: "found"; lyrics: Lyrics; confidence: number; fromCache: boolean; manual: boolean }
  | { kind: "needs-selection"; options: { candidate: LyricsCandidate; match: MatchResult }[] }
  | { kind: "instrumental" }
  | { kind: "none"; providerErrors: string[] };

export function lyricsCacheKey(q: TrackQuery): string {
  const norm = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();
  const dur = q.durationMs !== undefined ? Math.round(q.durationMs / 1000) : "";
  return `lyrics:${q.isrc ?? ""}|${norm(q.artist)}|${norm(q.title)}|${dur}`;
}

export interface LyricsServiceOptions {
  /** Cache entries older than this are refreshed in the background of `find` (default 30 days). */
  maxAgeMs?: number;
  now?: () => number;
}

export class LyricsService {
  private readonly maxAge: number;
  private readonly now: () => number;

  constructor(
    private readonly providers: LyricsProvider[],
    private readonly store: LyricsStore,
    opts: LyricsServiceOptions = {},
  ) {
    this.maxAge = opts.maxAgeMs ?? 30 * 24 * 3600 * 1000;
    this.now = opts.now ?? Date.now;
  }

  /** Cache first, then providers. One failing provider never hides results from the others. */
  async find(query: TrackQuery, opts: { refresh?: boolean; signal?: AbortSignal } = {}): Promise<LyricsOutcome> {
    const key = lyricsCacheKey(query);
    const cached = await this.store.get(key);
    if (cached && !opts.refresh && (cached.manual || this.now() - cached.fetchedAt < this.maxAge)) {
      return { kind: "found", lyrics: cached.lyrics, confidence: cached.confidence, fromCache: true, manual: cached.manual };
    }

    const errors: string[] = [];
    const all: LyricsCandidate[] = [];
    await Promise.all(
      this.providers.map(async (p) => {
        try {
          all.push(...(await p.search(query, opts.signal)));
        } catch (e) {
          errors.push(`${p.name}: ${e instanceof Error ? e.message : String(e)}`);
        }
      }),
    );

    // Stale cache is better than nothing when every provider failed.
    if (all.length === 0 && cached) {
      return { kind: "found", lyrics: cached.lyrics, confidence: cached.confidence, fromCache: true, manual: cached.manual };
    }

    const usable = all.filter((c) => c.instrumental || c.lyrics !== null);
    const ranked = rankCandidates(
      query,
      usable,
      (c) => c,
      (c) => c.lyrics?.syncLevel ?? "none",
    );
    const best = ranked[0];
    if (!best) return { kind: "none", providerErrors: errors };

    if (best.match.score >= AUTO_ACCEPT_CONFIDENCE) {
      if (best.item.instrumental && !best.item.lyrics) return { kind: "instrumental" };
      const lyrics = best.item.lyrics as Lyrics;
      await this.store.put(key, { lyrics, confidence: best.match.score, fetchedAt: this.now(), manual: false });
      return { kind: "found", lyrics, confidence: best.match.score, fromCache: false, manual: false };
    }
    return {
      kind: "needs-selection",
      options: ranked.slice(0, 8).map((r) => ({ candidate: r.item, match: r.match })),
    };
  }

  /** The user picked a result themselves (or pasted their own lyrics). Kept until explicitly cleared. */
  async saveManual(query: TrackQuery, lyrics: Lyrics): Promise<void> {
    await this.store.put(lyricsCacheKey(query), { lyrics, confidence: 1, fetchedAt: this.now(), manual: true });
  }

  async forget(query: TrackQuery): Promise<void> {
    await this.store.delete(lyricsCacheKey(query));
  }

  async clearCache(): Promise<void> {
    await this.store.clear();
  }
}
