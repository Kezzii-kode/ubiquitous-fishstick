import React, { useEffect, useRef, useState } from "react";
import { Animated, Dimensions, FlatList, Pressable, StyleSheet, Text, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { getPlayer, usePlayerState, usePosition } from "../platform/player";
import { library, libraryStore } from "../state/library";
import { nav, navStore } from "../state/nav";
import { colors, radius, space, type } from "../theme";
import { formatTime } from "../util/format";
import { useStore } from "../util/store";
import { Artwork, Button, Glass, IconButton, Slider } from "../ui/kit";

/** Controls shared by the fullscreen player and (compactly) by the mini-player. */
export function MiniPlayer() {
  const p = usePlayerState();
  const pos = usePosition(500);
  if (!p.track) return null;
  const busy = p.status === "loading" || p.status === "buffering";
  const progress = p.track.durationMs > 0 ? Math.min(1, pos / p.track.durationMs) : 0;
  return (
    <Glass style={styles.mini}>
      <Pressable onPress={nav.openPlayer} accessibilityRole="button" accessibilityLabel={`Open player. ${p.track.title} by ${p.track.artists.join(", ")}`} style={styles.miniMain}>
        <Artwork seed={p.track.id} label={p.track.title} size={42} rounded={radius.sm} />
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={type.body}>
            {p.track.title}
          </Text>
          <Text numberOfLines={1} style={type.small}>
            {p.status === "error" ? (p.error ?? "Playback error") : p.track.artists.join(", ")}
          </Text>
        </View>
      </Pressable>
      <IconButton name="play-skip-back" size={22} label="Previous" onPress={() => getPlayer().previous()} />
      <IconButton name={p.status === "playing" || busy ? "pause" : "play"} size={28} label={p.status === "playing" || busy ? "Pause" : "Play"} onPress={() => getPlayer().toggle()} />
      <IconButton name="play-skip-forward" size={22} label="Next" onPress={() => getPlayer().next()} />
      <View style={styles.miniProgress}>
        <View style={{ width: `${progress * 100}%`, height: 2, backgroundColor: colors.accent }} />
      </View>
    </Glass>
  );
}

export function PlayerSheet() {
  const nv = useStore(navStore);
  const insets = useSafeAreaInsets();
  const H = Dimensions.get("window").height;
  const y = useRef(new Animated.Value(H)).current;
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    if (nv.playerOpen) {
      setMounted(true);
      Animated.timing(y, { toValue: 0, duration: 280, useNativeDriver: true }).start();
    } else {
      Animated.timing(y, { toValue: H, duration: 220, useNativeDriver: true }).start(({ finished }) => finished && setMounted(false));
    }
  }, [nv.playerOpen, H, y]);

  if (!mounted) return null;
  return (
    <Animated.View style={[styles.sheet, { transform: [{ translateY: y }], paddingTop: insets.top + space.sm, paddingBottom: insets.bottom + space.lg }]}>
      <PlayerBody />
      {nv.queueOpen ? <QueuePanel /> : null}
    </Animated.View>
  );
}

function PlayerBody() {
  const p = usePlayerState();
  const pos = usePosition(250);
  const lib = useStore(libraryStore);
  const t = p.track;
  const player = getPlayer();
  const [scrub, setScrub] = useState<number | undefined>();
  if (!t) {
    return (
      <View style={{ flex: 1, alignItems: "center", justifyContent: "center", gap: space.lg }}>
        <Text style={type.h2}>Nothing is playing</Text>
        <Button label="Close" kind="ghost" onPress={nav.closePlayer} />
      </View>
    );
  }
  const fav = lib.favorites.includes(t.id);
  const playing = p.status === "playing" || p.status === "buffering" || p.status === "loading";
  const shown = scrub ?? pos;
  return (
    <View style={{ flex: 1, paddingHorizontal: space.xl }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <IconButton name="chevron-down" label="Close player" onPress={nav.closePlayer} />
        <Text style={type.tiny}>{t.provider === "local" ? "PLAYING FROM THIS DEVICE" : `PLAYING FROM ${t.provider.toUpperCase()}`}</Text>
        <IconButton name="list" label="Open queue" onPress={nav.openQueue} />
      </View>

      <View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}>
        <Artwork seed={t.id} label={t.title} size={Math.min(Dimensions.get("window").width - 72, 340)} rounded={radius.lg} />
      </View>

      <View style={{ flexDirection: "row", alignItems: "center" }}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={[type.title, { fontSize: 24 }]}>
            {t.title}
          </Text>
          <Text numberOfLines={1} style={type.small}>
            {t.artists.join(", ")}
          </Text>
        </View>
        <IconButton name={fav ? "heart" : "heart-outline"} color={fav ? colors.danger : colors.text} label={fav ? "Remove from favorites" : "Add to favorites"} onPress={() => library.toggleFavorite(t.id)} />
      </View>

      {p.status === "error" ? <Text style={[type.small, { color: colors.danger, marginTop: space.sm }]}>{p.error}</Text> : null}

      <View style={{ marginTop: space.md }}>
        <Slider label="Seek" value={t.durationMs > 0 ? shown / t.durationMs : 0} onChange={(v) => setScrub(v * t.durationMs)} onCommit={(v) => (player.seek(v * t.durationMs), setScrub(undefined))} />
        <View style={{ flexDirection: "row", justifyContent: "space-between" }}>
          <Text style={type.tiny}>{formatTime(shown)}</Text>
          <Text style={type.tiny}>{formatTime(t.durationMs)}</Text>
        </View>
      </View>

      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginTop: space.md }}>
        <IconButton name="shuffle" label={p.queue.shuffle ? "Shuffle on" : "Shuffle off"} active={p.queue.shuffle} onPress={() => player.setShuffle(!p.queue.shuffle)} />
        <IconButton name="play-skip-back" size={32} label="Previous" onPress={() => player.previous()} />
        <Pressable onPress={() => player.toggle()} accessibilityRole="button" accessibilityLabel={playing ? "Pause" : "Play"} style={styles.playBtn}>
          <IconButton name={playing ? "pause" : "play"} size={34} color="#0a0d16" label={playing ? "Pause" : "Play"} onPress={() => player.toggle()} />
        </Pressable>
        <IconButton name="play-skip-forward" size={32} label="Next" onPress={() => player.next()} />
        <IconButton
          name={p.queue.repeat === "one" ? "repeat" : "repeat"}
          label={`Repeat ${p.queue.repeat}`}
          active={p.queue.repeat !== "off"}
          color={p.queue.repeat === "one" ? colors.warn : undefined}
          onPress={() => player.setRepeat(p.queue.repeat === "off" ? "all" : p.queue.repeat === "all" ? "one" : "off")}
        />
      </View>
      <Text style={[type.tiny, { textAlign: "center", marginTop: -2 }]}>{p.queue.repeat === "one" ? "REPEAT ONE" : p.queue.repeat === "all" ? "REPEAT ALL" : ""}</Text>

      <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, marginTop: space.sm }}>
        <IconButton name="volume-low" size={18} color={colors.textDim} label="Volume" onPress={() => player.setVolume(Math.max(0, p.volume - 0.1))} />
        <View style={{ flex: 1 }}>
          <Slider label="Volume" value={p.volume} onChange={(v) => player.setVolume(v)} />
        </View>
        <IconButton name="volume-high" size={18} color={colors.textDim} label="Volume up" onPress={() => player.setVolume(Math.min(1, p.volume + 0.1))} />
      </View>

      <View style={{ alignItems: "center", marginTop: space.sm }}>
        <Button
          label="Lyrics & constellation"
          icon="sparkles"
          kind="ghost"
          onPress={() => {
            nav.closePlayer();
            nav.tab("lyrics");
          }}
        />
      </View>
    </View>
  );
}

function QueuePanel() {
  const p = usePlayerState();
  const player = getPlayer();
  const items = p.queue.items;
  return (
    <View style={styles.queue}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.sm }}>
        <View>
          <Text style={type.h2}>Queue</Text>
          <Text style={type.tiny}>{items.length} TRACKS</Text>
        </View>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm }}>
          <Button label="Clear upcoming" kind="ghost" onPress={() => player.clearUpcoming()} />
          <IconButton name="close" label="Close queue" onPress={nav.closeQueue} />
        </View>
      </View>
      <FlatList
        data={items}
        keyExtractor={(t, i) => `${t.id}#${i}`}
        renderItem={({ item, index }) => {
          const current = index === p.queue.currentIndex;
          return (
            <View style={styles.qRow}>
              <Pressable onPress={() => player.jumpTo(index)} accessibilityRole="button" accessibilityLabel={`Play ${item.title}`} style={{ flex: 1, flexDirection: "row", alignItems: "center", gap: space.md }}>
                <Artwork seed={item.id} label={item.title} size={40} rounded={6} />
                <View style={{ flex: 1 }}>
                  <Text numberOfLines={1} style={[type.body, current && { color: colors.accent }]}>
                    {item.title}
                  </Text>
                  <Text numberOfLines={1} style={type.small}>
                    {item.artists.join(", ")} · {item.provider === "local" ? "This device" : item.provider}
                  </Text>
                </View>
              </Pressable>
              <IconButton name="arrow-up" size={18} label={`Move ${item.title} up`} disabled={index === 0} onPress={() => player.move(index, index - 1)} />
              <IconButton name="arrow-down" size={18} label={`Move ${item.title} down`} disabled={index === items.length - 1} onPress={() => player.move(index, index + 1)} />
              <IconButton name="trash-outline" size={18} color={colors.textDim} label={`Remove ${item.title}`} onPress={() => player.remove(index)} />
            </View>
          );
        }}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  mini: { flexDirection: "row", alignItems: "center", marginHorizontal: space.sm, borderRadius: radius.lg, paddingRight: space.sm },
  miniMain: { flex: 1, flexDirection: "row", alignItems: "center", gap: space.md, padding: space.sm },
  miniProgress: { position: "absolute", left: 0, right: 0, bottom: 0, height: 2, backgroundColor: "rgba(255,255,255,0.08)" },
  sheet: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: colors.bg },
  playBtn: { width: 68, height: 68, borderRadius: 34, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
  queue: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "#0b0d13", padding: space.lg, paddingTop: 56 },
  qRow: { flexDirection: "row", alignItems: "center", paddingVertical: space.sm },
});
