import { QueuePlayer, type QueuePlayerState } from "@sonora/core/playback/nativeQueue";
import type { Track } from "@sonora/core/providers/types";
import { setAudioModeAsync } from "expo-audio";
import { useEffect, useState } from "react";
import { PermissionsAndroid, Platform } from "react-native";
import { library } from "../state/library";
import { ExpoPlaylist } from "./ExpoPlaylist";

let instance: QueuePlayer | undefined;
let lastRecordedId: string | undefined;

/** The single app-wide player. Created lazily so importing this module never touches native code. */
export function getPlayer(): QueuePlayer {
  if (!instance) {
    // Background playback + audio focus: doNotMix makes Sonora request audio focus and pause on loss.
    void setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: "doNotMix",
      allowsRecording: false,
      shouldRouteThroughEarpiece: false,
    }).catch(() => undefined);
    instance = new QueuePlayer(new ExpoPlaylist());
    instance.subscribe((s) => {
      const id = s.track?.id;
      if (id && s.status === "playing" && id !== lastRecordedId) {
        lastRecordedId = id;
        library.recordPlay(id);
      }
      if (!id) lastRecordedId = undefined;
    });
  }
  return instance;
}

const EMPTY: QueuePlayerState = {
  status: "idle",
  track: undefined,
  volume: 1,
  error: undefined,
  queue: { items: [], currentIndex: -1, shuffle: false, repeat: "off" },
};

export function usePlayerState(): QueuePlayerState {
  const [state, setState] = useState<QueuePlayerState>(() => (instance ? instance.getState() : EMPTY));
  useEffect(() => {
    const p = getPlayer();
    setState(p.getState());
    return p.subscribe(setState);
  }, []);
  return state;
}

/** Playback position for progress UI. Display only: lyric/constellation sync reads the clock directly. */
export function usePosition(intervalMs = 250): number {
  const [pos, setPos] = useState(0);
  useEffect(() => {
    const p = getPlayer();
    const tick = () => setPos(p.clock.getPositionMs());
    tick();
    const id = setInterval(tick, intervalMs);
    return () => clearInterval(id);
  }, [intervalMs]);
  return pos;
}

let notificationAsked = false;

/**
 * Android 13+ hides the media notification (and with it the lock-screen controls) unless the user grants
 * POST_NOTIFICATIONS. Asked once, on first playback, so the prompt has context. Playback works either way.
 */
export async function ensureNotificationPermission(): Promise<void> {
  if (notificationAsked || Platform.OS !== "android" || Number(Platform.Version) < 33) return;
  notificationAsked = true;
  try {
    await PermissionsAndroid.request("android.permission.POST_NOTIFICATIONS");
  } catch {
    /* non-fatal: audio still plays, only the notification may be hidden */
  }
}

export function playTracks(tracks: Track[], index: number): void {
  void ensureNotificationPermission();
  void getPlayer().playQueue(tracks, index);
}
