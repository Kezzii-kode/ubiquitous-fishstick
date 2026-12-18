import { makeTrackId } from "@sonora/core/providers/types";
import * as MediaLibrary from "expo-media-library/legacy";
import type { LibraryTrack } from "../state/library";
import { parseFileName } from "../util/format";

export type ScanResult =
  | { ok: true; tracks: LibraryTrack[]; skipped: number }
  | { ok: false; reason: "permission-denied" | "error"; message: string };

const AUDIO_EXT = /\.(mp3|flac|wav|m4a|aac|ogg|oga|opus|wma|amr)$/i;

/**
 * Index audio files already known to Android's media store. Files are only read, never moved or modified.
 * Title/artist come from the file name ("Artist - Title.ext") and the folder stands in for the album:
 * embedded tag reading is not implemented yet.
 */
export async function scanDeviceAudio(onProgress?: (count: number) => void): Promise<ScanResult> {
  try {
    const perm = await MediaLibrary.requestPermissionsAsync(false, ["audio"]);
    if (!perm.granted) return { ok: false, reason: "permission-denied", message: "Sonora needs permission to read audio files on this device." };

    const albums = await MediaLibrary.getAlbumsAsync();
    const folderById = new Map(albums.map((a) => [a.id, a.title]));

    const tracks: LibraryTrack[] = [];
    let skipped = 0;
    let after: string | undefined;
    for (;;) {
      const page = await MediaLibrary.getAssetsAsync({ mediaType: "audio", first: 200, ...(after ? { after } : {}) });
      for (const a of page.assets) {
        if (!AUTO_OK(a.filename) || !(a.duration > 0)) {
          skipped++;
          continue;
        }
        const { title, artist } = parseFileName(a.filename);
        const folder = a.albumId ? folderById.get(a.albumId) : undefined;
        tracks.push({
          id: makeTrackId("local", a.id),
          provider: "local",
          providerTrackId: a.id,
          title,
          artists: [artist],
          durationMs: Math.round(a.duration * 1000),
          uri: a.uri,
          addedAt: a.creationTime || Date.now(),
          ...(folder ? { album: folder, folder } : {}),
        });
      }
      onProgress?.(tracks.length);
      if (!page.hasNextPage) break;
      after = page.endCursor;
    }
    return { ok: true, tracks, skipped };
  } catch (e) {
    return { ok: false, reason: "error", message: e instanceof Error ? e.message : "Scanning failed." };
  }
}

function AUTO_OK(filename: string): boolean {
  return AUDIO_EXT.test(filename);
}
