import React, { useState } from "react";
import { FlatList, Modal, Pressable, StyleSheet, Text, View } from "react-native";
import { getPlayer, playTracks } from "../platform/player";
import { library, libraryStore, type LibraryTrack } from "../state/library";
import { colors, radius, space, type } from "../theme";
import { formatTime } from "../util/format";
import { useStore } from "../util/store";
import { Artwork, Button, Icon, IconButton } from "./kit";

export function TrackRow({ track, active, onPress, onMore }: { track: LibraryTrack; active?: boolean; onPress: () => void; onMore: () => void }) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      accessibilityLabel={`${track.title} by ${track.artists.join(", ")}${active ? ", now playing" : ""}`}
      style={({ pressed }) => [styles.row, pressed && { backgroundColor: colors.surface }]}
    >
      <Artwork seed={track.id} label={track.title} size={46} rounded={radius.sm} />
      <View style={{ flex: 1 }}>
        <Text numberOfLines={1} style={[type.body, active && { color: colors.accent }]}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={type.small}>
          {track.artists.join(", ")}
          {track.album ? ` · ${track.album}` : ""}
        </Text>
      </View>
      <Text style={type.tiny}>{formatTime(track.durationMs)}</Text>
      <IconButton name="ellipsis-vertical" size={18} color={colors.textDim} label={`More actions for ${track.title}`} onPress={onMore} />
    </Pressable>
  );
}

/** A scrolling list of tracks with the standard per-track action menu. Tapping plays the list from that track. */
export function TrackList({ tracks, header, empty }: { tracks: LibraryTrack[]; header?: React.ReactElement; empty?: React.ReactElement }) {
  const [menu, setMenu] = useState<LibraryTrack | undefined>();
  const current = useCurrentId();
  return (
    <>
      <FlatList
        data={tracks}
        keyExtractor={(t) => t.id}
        ListHeaderComponent={header}
        ListEmptyComponent={empty}
        contentContainerStyle={{ paddingBottom: 160 }}
        renderItem={({ item, index }) => <TrackRow track={item} active={item.id === current} onPress={() => playTracks(tracks, index)} onMore={() => setMenu(item)} />}
        initialNumToRender={14}
        windowSize={9}
      />
      <TrackMenu track={menu} onClose={() => setMenu(undefined)} />
    </>
  );
}

function useCurrentId(): string | undefined {
  const [id, setId] = useState<string | undefined>(undefined);
  React.useEffect(() => {
    const p = getPlayer();
    setId(p.getState().track?.id);
    return p.subscribe((s) => setId(s.track?.id));
  }, []);
  return id;
}

export function TrackMenu({ track, onClose }: { track: LibraryTrack | undefined; onClose: () => void }) {
  const lib = useStore(libraryStore);
  const [picking, setPicking] = useState(false);
  if (!track) return null;
  const fav = lib.favorites.includes(track.id);
  const done = (fn: () => void) => () => {
    fn();
    setPicking(false);
    onClose();
  };
  return (
    <Modal transparent animationType="fade" visible onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close menu" />
      <View style={styles.sheet}>
        <Text numberOfLines={1} style={[type.h2, { marginBottom: 2 }]}>
          {track.title}
        </Text>
        <Text numberOfLines={1} style={[type.small, { marginBottom: space.md }]}>
          {track.artists.join(", ")}
        </Text>
        {picking ? (
          <View style={{ gap: space.sm }}>
            {lib.playlists.length === 0 ? <Text style={type.small}>No playlists yet. Create one in Library.</Text> : null}
            {lib.playlists.map((p) => (
              <MenuItem key={p.id} icon="list" label={p.name} onPress={done(() => library.addToPlaylist(p.id, track.id))} />
            ))}
            <MenuItem icon="add" label="New playlist with this track" onPress={done(() => library.addToPlaylist(library.createPlaylist(track.title), track.id))} />
          </View>
        ) : (
          <View style={{ gap: space.xs }}>
            <MenuItem icon="play-skip-forward" label="Play next" onPress={done(() => getPlayer().playNext(track))} />
            <MenuItem icon="add-circle-outline" label="Add to queue" onPress={done(() => getPlayer().add(track))} />
            <MenuItem icon={fav ? "heart" : "heart-outline"} label={fav ? "Remove from favorites" : "Add to favorites"} onPress={done(() => library.toggleFavorite(track.id))} />
            <MenuItem icon="albums-outline" label="Add to playlist" onPress={() => setPicking(true)} />
          </View>
        )}
        <View style={{ marginTop: space.lg }}>
          <Button label="Close" kind="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

function MenuItem({ icon, label, onPress }: { icon: React.ComponentProps<typeof Icon>["name"]; label: string; onPress: () => void }) {
  return (
    <Pressable onPress={onPress} accessibilityRole="button" style={({ pressed }) => [styles.menuItem, pressed && { backgroundColor: colors.surface }]}>
      <Icon name={icon} size={20} color={colors.textDim} />
      <Text style={type.body}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  row: { flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.sm },
  scrim: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.6)" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, backgroundColor: "#11131b", borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, padding: space.xl, paddingBottom: space.xxl },
  menuItem: { flexDirection: "row", alignItems: "center", gap: space.md, paddingVertical: 12, paddingHorizontal: space.sm, borderRadius: radius.md },
});
