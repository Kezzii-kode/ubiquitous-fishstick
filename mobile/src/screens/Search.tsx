import React, { useMemo, useState } from "react";
import { Pressable, Text, TextInput, View } from "react-native";
import { playTracks } from "../platform/player";
import { libraryStore, type LibraryTrack } from "../state/library";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Chip, Empty, Icon } from "../ui/kit";
import { TrackList } from "../ui/TrackList";

const norm = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

export function SearchScreen() {
  const lib = useStore(libraryStore);
  const [q, setQ] = useState("");

  const { songs, artists, albums } = useMemo(() => {
    const n = norm(q.trim());
    if (n === "") return { songs: [] as LibraryTrack[], artists: [] as [string, LibraryTrack[]][], albums: [] as [string, LibraryTrack[]][] };
    const songs = lib.tracks.filter((t) => norm(`${t.title} ${t.artists.join(" ")} ${t.album ?? ""}`).includes(n));
    const group = (key: (t: LibraryTrack) => string | undefined) => {
      const m = new Map<string, LibraryTrack[]>();
      for (const t of songs) {
        const k = key(t);
        if (k) m.set(k, [...(m.get(k) ?? []), t]);
      }
      return [...m.entries()].filter(([k]) => norm(k).includes(n));
    };
    return { songs, artists: group((t) => t.artists[0]), albums: group((t) => t.album) };
  }, [q, lib.tracks]);

  const header = (
    <View style={{ gap: space.md, paddingBottom: space.md }}>
      {artists.length + albums.length > 0 ? (
        <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
          {[...artists.slice(0, 3).map(([k, ts]) => ({ k, ts, kind: "Artist" })), ...albums.slice(0, 3).map(([k, ts]) => ({ k, ts, kind: "Album" }))].map((g) => (
            <Pressable key={`${g.kind}:${g.k}`} onPress={() => playTracks(g.ts, 0)} accessibilityRole="button" accessibilityLabel={`Play ${g.kind} ${g.k}`} style={{ flexDirection: "row", alignItems: "center", gap: space.md, padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface }}>
              <Icon name={g.kind === "Artist" ? "person" : "disc"} size={20} color={colors.textDim} />
              <View style={{ flex: 1 }}>
                <Text numberOfLines={1} style={type.body}>
                  {g.k}
                </Text>
                <Text style={type.small}>
                  {g.kind} · {g.ts.length} songs
                </Text>
              </View>
              <Icon name="play" size={18} color={colors.accent} />
            </Pressable>
          ))}
        </View>
      ) : null}
      {songs.length > 0 ? <Text style={[type.tiny, { paddingHorizontal: space.lg }]}>SONGS</Text> : null}
    </View>
  );

  return (
    <View style={{ flex: 1 }}>
      <View style={{ padding: space.lg, gap: space.md }}>
        <Text style={type.title}>Search</Text>
        <View style={{ flexDirection: "row", alignItems: "center", gap: space.sm, backgroundColor: colors.surface, borderRadius: radius.pill, paddingHorizontal: space.lg, borderWidth: 1, borderColor: colors.border }}>
          <Icon name="search" size={18} color={colors.textDim} />
          <TextInput value={q} onChangeText={setQ} placeholder="Songs, artists, albums" placeholderTextColor={colors.textFaint} style={{ flex: 1, color: colors.text, paddingVertical: 12 }} autoCorrect={false} accessibilityLabel="Search your music" returnKeyType="search" />
          {q ? (
            <Pressable onPress={() => setQ("")} accessibilityRole="button" accessibilityLabel="Clear search" hitSlop={10}>
              <Icon name="close-circle" size={18} color={colors.textDim} />
            </Pressable>
          ) : null}
        </View>
        <View style={{ flexDirection: "row", gap: space.sm, flexWrap: "wrap" }}>
          <Chip label="On this device" active />
          <Chip label="Spotify" disabled />
          <Chip label="SoundCloud" disabled />
        </View>
        <Text style={type.tiny}>Streaming providers are not connected yet, so search covers music on this device only.</Text>
      </View>
      {q.trim() === "" ? (
        <Empty title="Find something to play" hint="Search by title, artist or album." />
      ) : (
        <TrackList tracks={songs} header={header} empty={<Empty title="No matches" hint={`Nothing on this device matches “${q}”.`} />} />
      )}
    </View>
  );
}
