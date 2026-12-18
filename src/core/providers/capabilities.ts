import type { ProviderCapabilities, ProviderId } from "./types";

/**
 * Static capability declarations. These describe what Sonora is allowed and able to do
 * per provider; an adapter must never claim more than is listed here.
 */
export const PROVIDER_CAPABILITIES: Record<ProviderId, ProviderCapabilities> = {
  local: {
    canPlayAudio: true,
    canReadPosition: true,
    canSeek: true,
    canAccessPlaylists: true,
    canSearch: true,
    canProvideAudioAnalysis: true,
    lyricsVisualSync: "allowed",
    notes: [],
  },
  spotify: {
    canPlayAudio: false, // Playback is handled by Spotify's own clients; Sonora only reads/controls state.
    canReadPosition: true,
    canSeek: true,
    canAccessPlaylists: true,
    canSearch: true,
    canProvideAudioAnalysis: false,
    lyricsVisualSync: "prohibited",
    notes: [
      "Spotify's developer policy prohibits synchronizing Spotify recordings with visual media, so the constellation and audio-reactive effects are disabled for Spotify tracks.",
      "Metadata, library browsing, search and external links remain available.",
    ],
  },
  soundcloud: {
    canPlayAudio: true,
    canReadPosition: true,
    canSeek: true,
    canAccessPlaylists: true,
    canSearch: true,
    canProvideAudioAnalysis: false,
    lyricsVisualSync: "unverified",
    notes: [
      "Synchronized lyric visuals for SoundCloud are disabled until the current SoundCloud developer terms have been verified to allow them.",
    ],
  },
  youtube: {
    canPlayAudio: false,
    canReadPosition: false,
    canSeek: false,
    canAccessPlaylists: false,
    canSearch: false,
    canProvideAudioAnalysis: false,
    lyricsVisualSync: "unverified",
    notes: ["YouTube Music has not been investigated yet; no integration exists."],
  },
};

export function getCapabilities(provider: ProviderId): ProviderCapabilities {
  return PROVIDER_CAPABILITIES[provider];
}

/** Constellation/lyric visuals run only where terms are verified as allowing it. */
export function canUseConstellation(provider: ProviderId): boolean {
  const c = PROVIDER_CAPABILITIES[provider];
  return c.lyricsVisualSync === "allowed" && c.canReadPosition;
}

/** Audio-reactive effects additionally need real audio analysis. */
export function canUseAudioReactive(provider: ProviderId): boolean {
  const c = PROVIDER_CAPABILITIES[provider];
  return c.lyricsVisualSync === "allowed" && c.canProvideAudioAnalysis;
}
