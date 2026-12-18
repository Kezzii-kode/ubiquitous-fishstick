export type ProviderId = "local" | "spotify" | "soundcloud" | "youtube";

/**
 * Whether a provider's terms allow driving synchronized lyric visuals
 * (and audio analysis) from its playback.
 *  - "allowed":    verified permitted
 *  - "prohibited": terms forbid it; feature must stay disabled
 *  - "unverified": not yet checked against current terms; treated as disabled
 */
export type PermissionStatus = "allowed" | "prohibited" | "unverified";

export interface ProviderCapabilities {
  canPlayAudio: boolean;
  canReadPosition: boolean;
  canSeek: boolean;
  canAccessPlaylists: boolean;
  canSearch: boolean;
  canProvideAudioAnalysis: boolean;
  lyricsVisualSync: PermissionStatus;
  /** Human-readable explanation shown in the UI when a feature is unavailable. */
  notes: string[];
}

export interface Track {
  /** Globally unique within Sonora: `${provider}:${providerTrackId}` */
  id: string;
  provider: ProviderId;
  providerTrackId: string;
  title: string;
  artists: string[];
  album?: string;
  durationMs: number;
  isrc?: string;
  artworkUrl?: string;
  /** Link back to the original track (required for attribution on some providers). */
  externalUrl?: string;
  /** Playable location for local files (file:// or content:// URI). */
  uri?: string;
}

export function makeTrackId(provider: ProviderId, providerTrackId: string): string {
  return `${provider}:${providerTrackId}`;
}

/** Minimal contract every provider adapter implements. Optional methods map to capabilities. */
export interface ProviderAdapter {
  readonly id: ProviderId;
  readonly displayName: string;
  readonly capabilities: ProviderCapabilities;
  search?(query: string, signal?: AbortSignal): Promise<Track[]>;
}
