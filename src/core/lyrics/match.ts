import { SYNC_RANK, type SyncLevel } from "./types";

export interface TrackQuery {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  isrc?: string;
}

export interface LyricsCandidateInfo {
  title: string;
  artist: string;
  album?: string;
  durationMs?: number;
  isrc?: string;
}

export interface MatchResult {
  /** 0..1 confidence that the candidate is the same recording. */
  score: number;
  reasons: string[];
  /** Hard reject: different recording version or wildly different length. */
  rejected: boolean;
}

/** Version markers that make two recordings different even when the title otherwise matches. */
const VERSION_WORDS = ["live", "acoustic", "remix", "instrumental", "karaoke", "demo", "cover", "sped up", "slowed", "radio edit", "extended"];
/** Markers that do NOT change the recording identity for lyrics purposes. */
const NEUTRAL_PATTERNS = [/\b\d{4}\s*remaster(ed)?\b/g, /\bremaster(ed)?\b(\s*\d{4})?/g, /\bfeat\.?\s.*$/g, /\bft\.\s.*$/g, /\bmono\b/g, /\bstereo\b/g];
/** Bracketed text that is credit/edition noise and safe to drop; other bracket text is part of the title. */
const NOISE_BRACKET = /remaster|feat\.?|ft\.|featuring|mono|stereo|deluxe|bonus|explicit|clean|single version|album version|from\s/;

function base(s: string): string {
  return s
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
}

export function versionTags(title: string): Set<string> {
  const t = base(title);
  const tags = new Set<string>();
  for (const v of VERSION_WORDS) if (new RegExp(`\\b${v}\\b`).test(t)) tags.add(v);
  return tags;
}

/** Normalize for comparison: drop bracketed neutral noise, punctuation, feat. credits, case and accents. */
export function normalizeTitle(title: string): string {
  let t = base(title);
  t = t.replace(/[(\[][^)\]]*[)\]]/g, (m) => (NOISE_BRACKET.test(m) && versionTags(m).size === 0 ? " " : m));
  for (const re of NEUTRAL_PATTERNS) t = t.replace(re, " ");
  for (const v of VERSION_WORDS) t = t.replace(new RegExp(`\\b${v}\\b`, "g"), " ");
  t = t.replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  return t;
}

function tokens(s: string): string[] {
  return normalizeTitle(s).split(" ").filter(Boolean);
}

function jaccard(a: string[], b: string[]): number {
  if (a.length === 0 || b.length === 0) return 0;
  const sa = new Set(a);
  const sb = new Set(b);
  let inter = 0;
  for (const x of sa) if (sb.has(x)) inter++;
  return inter / (sa.size + sb.size - inter);
}

function artistTokens(artist: string): string[] {
  return base(artist)
    .replace(/\b(feat\.?|ft\.?|featuring|&|and|x|,|;|\/)\b/g, " ")
    .replace(/[^\p{L}\p{N}\s]/gu, " ")
    .split(/\s+/)
    .filter(Boolean);
}

const sameIsrc = (a?: string, b?: string): boolean =>
  !!a && !!b && a.replace(/-/g, "").toUpperCase() === b.replace(/-/g, "").toUpperCase();

/**
 * Score how likely `cand` is the same recording as `query`.
 * Title similarity alone is never enough: artist and duration must also agree when known.
 */
export function scoreMatch(query: TrackQuery, cand: LyricsCandidateInfo): MatchResult {
  const reasons: string[] = [];

  if (sameIsrc(query.isrc, cand.isrc)) {
    return { score: 1, reasons: ["ISRC match"], rejected: false };
  }

  // Version identity: "Song (Live)" must not match "Song".
  const qv = versionTags(query.title);
  const cv = versionTags(cand.title);
  const versionMismatch = [...qv].some((v) => !cv.has(v)) || [...cv].some((v) => !qv.has(v));
  if (versionMismatch) {
    return { score: 0, reasons: ["different version (live/remix/acoustic/...)"], rejected: true };
  }

  const titleSim = jaccard(tokens(query.title), tokens(cand.title));
  const artistSim = jaccard(artistTokens(query.artist), artistTokens(cand.artist));
  const exactTitle = normalizeTitle(query.title) === normalizeTitle(cand.title) && normalizeTitle(query.title) !== "";
  if (exactTitle) reasons.push("title match");
  else reasons.push(`title similarity ${titleSim.toFixed(2)}`);
  reasons.push(`artist similarity ${artistSim.toFixed(2)}`);

  let score = 0.5 * (exactTitle ? 1 : titleSim * 0.8) + 0.3 * artistSim;

  if (query.album && cand.album) {
    const albumSim = jaccard(tokens(query.album), tokens(cand.album));
    score += 0.05 * albumSim;
    if (albumSim > 0.6) reasons.push("album match");
  } else {
    score += 0.025; // neutral when unknown
  }

  if (query.durationMs !== undefined && cand.durationMs !== undefined) {
    const diff = Math.abs(query.durationMs - cand.durationMs);
    if (diff <= 2000) {
      score += 0.15;
      reasons.push("duration within 2s");
    } else if (diff <= 5000) {
      score += 0.08;
      reasons.push("duration within 5s");
    } else if (diff > 15000) {
      return { score: Math.min(score, 0.3), reasons: [...reasons, `duration differs by ${Math.round(diff / 1000)}s`], rejected: true };
    } else {
      reasons.push(`duration differs by ${Math.round(diff / 1000)}s`);
    }
  } else {
    score += 0.075;
  }

  // A different artist is a strong signal of a different song with a shared title.
  if (artistSim < 0.2) {
    score = Math.min(score, 0.4);
    reasons.push("artist does not match");
  }
  return { score: Math.max(0, Math.min(1, score)), reasons, rejected: false };
}

/** Minimum confidence for automatic selection; below this the user must choose manually. */
export const AUTO_ACCEPT_CONFIDENCE = 0.8;

export interface Ranked<T> {
  item: T;
  match: MatchResult;
  syncLevel: SyncLevel;
}

/**
 * Rank candidates: verified identity first, then richer synchronization, then confidence.
 * Candidates below the auto-accept threshold sort after all verified ones regardless of sync level,
 * so a perfectly timed lyric for the wrong song is never preferred.
 */
export function rankCandidates<T>(
  query: TrackQuery,
  candidates: T[],
  info: (c: T) => LyricsCandidateInfo,
  sync: (c: T) => SyncLevel,
): Ranked<T>[] {
  return candidates
    .map((item) => ({ item, match: scoreMatch(query, info(item)), syncLevel: sync(item) }))
    .filter((r) => !r.match.rejected)
    .sort((a, b) => {
      const av = a.match.score >= AUTO_ACCEPT_CONFIDENCE ? 1 : 0;
      const bv = b.match.score >= AUTO_ACCEPT_CONFIDENCE ? 1 : 0;
      if (av !== bv) return bv - av;
      if (av === 1 && SYNC_RANK[a.syncLevel] !== SYNC_RANK[b.syncLevel]) return SYNC_RANK[b.syncLevel] - SYNC_RANK[a.syncLevel];
      return b.match.score - a.match.score;
    });
}
