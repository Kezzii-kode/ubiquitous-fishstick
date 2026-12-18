import { StatusBar } from "expo-status-bar";
import { useKeepAwake } from "expo-keep-awake";
import React, { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { ConstellationView } from "../constellation/ConstellationView";
import { useLyrics } from "../platform/lyrics";
import { getPlayer, usePlayerState } from "../platform/player";
import { nav } from "../state/nav";
import { settingsStore } from "../state/settings";
import { colors, space, type } from "../theme";
import { useStore } from "../util/store";
import { IconButton } from "../ui/kit";

/** Immersive constellation. Tap to show or hide the controls; the Android back button exits. */
export function FullscreenLyrics() {
  const p = usePlayerState();
  const lyr = useLyrics(p.track);
  const [controls, setControls] = useState(true);
  const [caption, setCaption] = useState("");
  const insets = useSafeAreaInsets();
  const reduced = useStore(settingsStore).reducedMotion;
  useKeepAwake();

  if (!p.track || !lyr.lyrics || !lyr.timeline) {
    return (
      <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", gap: space.lg }]}>
        <Text style={type.body}>Lyrics are not ready.</Text>
        <IconButton name="close" label="Close fullscreen" onPress={() => nav.fullscreen(false)} />
      </View>
    );
  }
  const playing = p.status === "playing" || p.status === "buffering" || p.status === "loading";
  return (
    <View style={[StyleSheet.absoluteFill, { backgroundColor: colors.bg }]}>
      <StatusBar hidden />
      <ConstellationView
        track={p.track}
        lyrics={lyr.lyrics}
        timeline={lyr.timeline}
        editing={false}
        safe={{ top: insets.top + 36, bottom: insets.bottom + 90, left: Math.max(insets.left, 18), right: Math.max(insets.right, 18) }}
        onActiveLine={setCaption}
      />
      <Pressable style={StyleSheet.absoluteFill} onPress={() => setControls((c) => !c)} accessibilityRole="button" accessibilityLabel={controls ? "Hide controls" : "Show controls"} />
      {controls ? (
        <>
          <View style={[styles.top, { paddingTop: insets.top + space.sm }]}>
            <View style={{ flex: 1 }}>
              <Text numberOfLines={1} style={type.body}>
                {p.track.title}
              </Text>
              <Text numberOfLines={1} style={type.small}>
                {p.track.artists.join(", ")}
              </Text>
            </View>
            <IconButton name="close" label="Close fullscreen" onPress={() => nav.fullscreen(false)} />
          </View>
          <View style={[styles.bottom, { paddingBottom: insets.bottom + space.lg }]}>
            <Text numberOfLines={2} accessibilityLiveRegion="polite" style={styles.caption}>
              {caption}
            </Text>
            <View style={{ flexDirection: "row", gap: space.xl, alignItems: "center" }}>
              <IconButton name="play-skip-back" size={28} label="Previous" onPress={() => getPlayer().previous()} />
              <IconButton name={playing ? "pause-circle" : "play-circle"} size={52} label={playing ? "Pause" : "Play"} onPress={() => getPlayer().toggle()} />
              <IconButton name="play-skip-forward" size={28} label="Next" onPress={() => getPlayer().next()} />
            </View>
            {reduced ? <Text style={type.tiny}>REDUCED MOTION</Text> : null}
          </View>
        </>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  top: { position: "absolute", left: 0, right: 0, top: 0, flexDirection: "row", alignItems: "center", paddingHorizontal: space.lg, backgroundColor: "rgba(7,8,12,0.45)" },
  bottom: { position: "absolute", left: 0, right: 0, bottom: 0, alignItems: "center", gap: space.md, paddingHorizontal: space.xl, paddingTop: space.md, backgroundColor: "rgba(7,8,12,0.45)" },
  caption: { color: colors.text, fontSize: 16, textAlign: "center" },
});
