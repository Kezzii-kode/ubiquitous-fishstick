import React, { useMemo, useState } from "react";
import { Pressable, ScrollView, Text, TextInput, View } from "react-native";
import { playTracks } from "../platform/player";
import { library, libraryStore, type LibraryTrack } from "../state/library";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Button, Chip, Empty, Icon } from "../ui/kit";
import { TrackList } from "../ui/TrackList";
import { ScanButton } from "./Home";

type Mode = "songs" | "albums" | "artists" | "playlists" | "favorites";
const MODES: [Mode, string][] = [
  ["songs", "Songs"],
  ["albums", "Albums"],
  ["artists", "Artists"],
  ["playlists", "Playlists"],
  ["favorites", "Favorites"],
];

interface Group {
  key: string;
  title: string;
  subtitle: string;
  tracks: LibraryTrack[];
  playlistId?: string;
}

export function LibraryScreen() {
  const lib = useStore(libraryStore);
  const [mode, setMode] = useState<Mode>("songs");
  const [sort, setSort] = useState<"title" | "recent">("title");
  const [open, setOpen] = useState<Group | undefined>();
  const [newName, setNewName] = useState("");

  const byId = useMemo(() => new Map(lib.tracks.map((t) => [t.id, t])), [lib.tracks]);
  const songs = useMemo(() => [...lib.tracks].sort((a, b) => (sort === "title" ? a.title.localeCompare(b.title) : b.addedAt - a.addedAt)), [lib.tracks, sort]);
  const favs = useMemo(() => lib.favorites.map((id) => byId.get(id)).filter((t): t is LibraryTrack => !!t), [lib.favorites, byId]);

  const groups = useMemo<Group[]>(() => {
    const build = (key: (t: LibraryTrack) => string | undefined, label: string): Group[] => {
      const m = new Map<string, LibraryTrack[]>();
      for (const t of lib.tracks) {
        const k = key(t);
        if (k) m.set(k, [...(m.get(k) ?? []), t]);
      }
      return [...m.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, ts]) => ({ key: `${label}:${k}`, title: k, subtitle: `${ts.length} songs`, tracks: ts }));
    };
    if (mode === "albums") return build((t) => t.album, "album");
    if (mode === "artists") return build((t) => t.artists[0], "artist");
    if (mode === "playlists") {
      return lib.playlists.map((p) => ({ key: p.id, title: p.name, subtitle: `${p.trackIds.length} songs`, tracks: p.trackIds.map((id) => byId.get(id)).filter((t): t is LibraryTrack => !!t), playlistId: p.id }));
    }
    return [];
  }, [mode, lib.tracks, lib.playlists, byId]);

  const header = (
    <View style={{ padding: space.lg, gap: space.md }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between" }}>
        <Text style={type.title}>Library</Text>
        <Text style={type.small}>{lib.tracks.length} songs</Text>
      </View>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: space.sm }}>
        {MODES.map(([m, label]) => (
          <Chip
            key={m}
            label={label}
            active={mode === m}
            onPress={() => {
              setMode(m);
              setOpen(undefined);
            }}
          />
        ))}
      </ScrollView>
    </View>
  );

  if (lib.tracks.length === 0) {
    return (
      <View style={{ flex: 1 }}>
        {header}
        <Empty title="Nothing here yet" hint="Scan this device to add the music stored on it. Your files are never moved or changed." action={<ScanButton />} />
      </View>
    );
  }

  if (open) {
    return (
      <View style={{ flex: 1 }}>
        <TrackList
          tracks={open.tracks}
          header={
            <View style={{ padding: space.lg, gap: space.md }}>
              <Chip label="‹ Back" onPress={() => setOpen(undefined)} />
              <Text style={type.title}>{open.title}</Text>
              <Text style={type.small}>{open.subtitle}</Text>
              <View style={{ flexDirection: "row", gap: space.sm }}>
                <Button label="Play" icon="play" disabled={open.tracks.length === 0} onPress={() => playTracks(open.tracks, 0)} />
                {open.playlistId ? (
                  <Button
                    label="Delete playlist"
                    kind="danger"
                    onPress={() => {
                      library.deletePlaylist(open.playlistId as string);
                      setOpen(undefined);
                    }}
                  />
                ) : null}
              </View>
            </View>
          }
          empty={<Empty title="Empty playlist" hint="Use “Add to playlist” in any song's menu." />}
        />
      </View>
    );
  }

  if (mode === "songs" || mode === "favorites") {
    return (
      <TrackList
        tracks={mode === "songs" ? songs : favs}
        header={
          <View>
            {header}
            {mode === "songs" ? (
              <View style={{ flexDirection: "row", gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.md }}>
                <Chip label="A–Z" active={sort === "title"} onPress={() => setSort("title")} />
                <Chip label="Recently added" active={sort === "recent"} onPress={() => setSort("recent")} />
              </View>
            ) : null}
          </View>
        }
        empty={<Empty title="No favorites yet" hint="Tap ⋮ on a song, then “Add to favorites”." />}
      />
    );
  }

  return (
    <ScrollView contentContainerStyle={{ paddingBottom: 170 }}>
      {header}
      {mode === "playlists" ? (
        <View style={{ flexDirection: "row", gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.md }}>
          <TextInput value={newName} onChangeText={setNewName} placeholder="New playlist name" placeholderTextColor={colors.textFaint} accessibilityLabel="New playlist name" style={{ flex: 1, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: space.md, borderWidth: 1, borderColor: colors.border }} />
          <Button
            label="Create"
            disabled={newName.trim() === ""}
            onPress={() => {
              library.createPlaylist(newName);
              setNewName("");
            }}
          />
        </View>
      ) : null}
      {groups.length === 0 ? <Empty title={mode === "playlists" ? "No playlists yet" : `No ${mode} found`} hint={mode === "albums" || mode === "artists" ? "Groups come from file names and folders. Embedded tags are not read yet." : undefined} /> : null}
      {groups.map((g) => (
        <Pressable key={g.key} onPress={() => setOpen(g)} accessibilityRole="button" accessibilityLabel={`${g.title}, ${g.subtitle}`} style={({ pressed }) => [{ flexDirection: "row", alignItems: "center", gap: space.md, paddingHorizontal: space.lg, paddingVertical: space.md }, pressed && { backgroundColor: colors.surface }]}>
          <Icon name={mode === "artists" ? "person-circle-outline" : mode === "albums" ? "disc-outline" : "list"} size={26} color={colors.textDim} />
          <View style={{ flex: 1 }}>
            <Text numberOfLines={1} style={type.body}>
              {g.title}
            </Text>
            <Text style={type.small}>{g.subtitle}</Text>
          </View>
          <Icon name="chevron-forward" size={18} color={colors.textFaint} />
        </Pressable>
      ))}
    </ScrollView>
  );
}
