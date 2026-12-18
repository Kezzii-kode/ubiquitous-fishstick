import { canUseConstellation, getCapabilities } from "@sonora/core/providers/capabilities";
import type { Lyrics, SyncLevel } from "@sonora/core/lyrics/types";
import React, { useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, Modal, Pressable, StyleSheet, Text, TextInput, View } from "react-native";
import { ConstellationControls } from "../constellation/ConstellationControls";
import { ConstellationView } from "../constellation/ConstellationView";
import { useLyrics, type UseLyrics } from "../platform/lyrics";
import { getPlayer, usePlayerState, usePosition } from "../platform/player";
import { nav } from "../state/nav";
import { settings, settingsStore } from "../state/settings";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Button, Chip, Empty, IconButton } from "../ui/kit";

const LEVEL_LABEL: Record<SyncLevel, string> = {
  none: "Not synced",
  line: "Line-synced",
  word: "Word-synced",
  syllable: "Syllable-synced",
};

export function LyricsScreen() {
  const player = usePlayerState();
  const track = player.track;
  const lyr = useLyrics(track);
  const st = useStore(settingsStore);
  const [controls, setControls] = useState(false);
  const [editing, setEditing] = useState(false);
  const [paste, setPaste] = useState(false);
  const [caption, setCaption] = useState("");

  if (!track) return <Empty title="Nothing is playing" hint="Play a song to see its lyrics and constellation." />;

  const constellationAllowed = canUseConstellation(track.provider);
  const synced = lyr.lyrics !== undefined && lyr.lyrics.syncLevel !== "none";
  const view = st.lyricsView === "constellation" && constellationAllowed && synced ? "constellation" : "lines";

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <View style={{ flex: 1 }}>
          <Text numberOfLines={1} style={type.h2}>
            {track.title}
          </Text>
          <Text numberOfLines={1} style={type.small}>
            {track.artists.join(", ")}
          </Text>
        </View>
        <IconButton name="swap-horizontal" label="Switch between lyrics and constellation" active={view === "constellation"} onPress={() => settings.set({ lyricsView: view === "constellation" ? "lines" : "constellation" })} />
        {view === "constellation" ? <IconButton name="color-wand-outline" label="Constellation settings" onPress={() => setControls(true)} /> : null}
        {view === "constellation" ? <IconButton name="expand-outline" label="Fullscreen constellation" onPress={() => nav.fullscreen(true)} /> : null}
        <IconButton name="create-outline" label="Add or paste your own lyrics" onPress={() => setPaste(true)} />
      </View>

      {!constellationAllowed ? (
        <Notice tone="warn" text={getCapabilities(track.provider).notes[0] ?? "Constellation is unavailable for this source."} />
      ) : null}

      <Status lyr={lyr} />

      <View style={{ flex: 1 }}>
        {lyr.load.state === "loading" ? (
          <View style={styles.center}>
            <ActivityIndicator color={colors.accent} />
            <Text style={[type.small, { marginTop: space.md }]}>Finding lyrics…</Text>
          </View>
        ) : lyr.load.state === "choose" ? (
          <Chooser lyr={lyr} />
        ) : lyr.lyrics && lyr.timeline ? (
          view === "constellation" ? (
            <View style={{ flex: 1 }}>
              <ConstellationView track={track} lyrics={lyr.lyrics} timeline={lyr.timeline} editing={editing} onActiveLine={setCaption} />
              {/* Not shown (the view reveals words as they are sung), but kept for screen readers. */}
              <View pointerEvents="none" style={styles.caption}>
                <Text numberOfLines={2} accessibilityLiveRegion="polite" style={styles.captionText}>
                  {caption}
                </Text>
              </View>
            </View>
          ) : (
            <LinesView lyrics={lyr.lyrics} timeline={lyr.timeline} />
          )
        ) : lyr.load.state === "instrumental" ? (
          <Empty title="Instrumental" hint="This track has no lyrics." />
        ) : lyr.load.state === "none" ? (
          <Empty
            title="No lyrics found"
            hint={lyr.load.errors.length > 0 ? `Lookup problem: ${lyr.load.errors[0]}` : "Nothing matched this track. You can paste your own lyrics."}
            action={
              <View style={{ gap: space.sm }}>
                <Button label="Try again" icon="refresh" onPress={lyr.refresh} />
                <Button label="Paste lyrics" icon="create-outline" kind="ghost" onPress={() => setPaste(true)} />
              </View>
            }
          />
        ) : null}
      </View>

      <TimingBar trackId={track.id} lyr={lyr} />
      <ConstellationControls visible={controls} onClose={() => setControls(false)} trackId={track.id} editing={editing} onToggleEditing={setEditing} />
      <PasteLyrics visible={paste} onClose={() => setPaste(false)} onSave={(t) => (lyr.setOwn(t), setPaste(false))} />
    </View>
  );
}

function Notice({ text, tone }: { text: string; tone: "warn" | "info" }) {
  return (
    <View style={[styles.notice, tone === "warn" && { borderColor: "rgba(255,196,107,0.4)" }]}>
      <Text style={[type.small, { color: tone === "warn" ? colors.warn : colors.textDim }]}>{text}</Text>
    </View>
  );
}

/** Honest provenance: where the lyrics came from and how precisely they are timed. */
function Status({ lyr }: { lyr: UseLyrics }) {
  const l = lyr.lyrics;
  if (!l) return null;
  return (
    <View style={styles.status}>
      <Chip label={LEVEL_LABEL[l.syncLevel]} active={l.syncLevel === "word" || l.syncLevel === "syllable"} />
      {l.estimated ? <Chip label="Word timing estimated" /> : null}
      <Text style={[type.tiny, { flexShrink: 1 }]} numberOfLines={1}>
        {l.source.attribution ?? l.source.provider}
        {lyr.load.state === "ready" && lyr.load.fromCache ? " · saved" : ""}
        {lyr.load.state === "ready" && !lyr.load.manual && lyr.load.confidence < 1 ? ` · match ${(lyr.load.confidence * 100).toFixed(0)}%` : ""}
      </Text>
    </View>
  );
}

function TimingBar({ trackId, lyr }: { trackId: string; lyr: UseLyrics }) {
  const st = useStore(settingsStore);
  const offset = st.timingOffsets[trackId] ?? 0;
  const l = lyr.lyrics;
  if (!l || l.syncLevel === "none") return null;
  const bump = (d: number) => settings.setTimingOffset(trackId, offset + d);
  return (
    <View style={styles.timing}>
      <Text style={type.tiny}>YOUR TIMING</Text>
      <IconButton name="remove-circle-outline" size={22} label="Lyrics 100 milliseconds earlier" onPress={() => bump(-100)} />
      <Text style={[type.small, { minWidth: 64, textAlign: "center" }]}>{offset > 0 ? "+" : ""}{offset} ms</Text>
      <IconButton name="add-circle-outline" size={22} label="Lyrics 100 milliseconds later" onPress={() => bump(100)} />
      {offset !== 0 ? <Button label="Reset" kind="ghost" onPress={() => settings.setTimingOffset(trackId, 0)} /> : null}
      <View style={{ flex: 1 }} />
      {l.syncLevel === "line" ? <Chip label={st.estimateWordTiming ? "Estimating words" : "Estimate words"} active={st.estimateWordTiming} onPress={() => settings.set({ estimateWordTiming: !st.estimateWordTiming })} /> : null}
    </View>
  );
}

function LinesView({ lyrics, timeline }: { lyrics: Lyrics; timeline: NonNullable<UseLyrics["timeline"]> }) {
  const pos = usePosition(150);
  const active = timeline.activeLineIndex(pos);
  const ref = useRef<FlatList<Lyrics["lines"][number]>>(null);
  const lines = lyrics.lines.filter((l) => l.words.length > 0);

  useEffect(() => {
    if (active < 0 || !timeline.isTimed) return;
    const idx = lines.findIndex((l) => l.index === active);
    if (idx >= 0) ref.current?.scrollToIndex({ index: idx, viewPosition: 0.35, animated: true });
  }, [active]);

  return (
    <FlatList
      ref={ref}
      data={lines}
      keyExtractor={(l) => l.id}
      contentContainerStyle={{ padding: space.xl, paddingBottom: 200 }}
      onScrollToIndexFailed={(info) => ref.current?.scrollToOffset({ offset: info.averageItemLength * info.index, animated: true })}
      renderItem={({ item }) => {
        const isActive = timeline.isTimed && item.index === active;
        const seekable = item.startMs !== undefined;
        return (
          <Pressable disabled={!seekable} onPress={() => item.startMs !== undefined && getPlayer().seek(item.startMs)} accessibilityRole="button" accessibilityLabel={`Lyric line: ${item.text}`}>
            <Text style={[styles.line, isActive ? styles.lineActive : timeline.isTimed && item.index < active ? styles.linePast : undefined]}>
              {isActive && item.words.some((w) => w.timing !== "none")
                ? item.words.map((w, i) => {
                    const tw = timeline.words.find((x) => x.id === w.id);
                    const lit = tw ? pos >= tw.startMs : false;
                    return (
                      <Text key={w.id} style={lit ? { color: colors.text } : { color: colors.textFaint }}>
                        {w.text}
                        {i < item.words.length - 1 ? " " : ""}
                      </Text>
                    );
                  })
                : item.text}
            </Text>
          </Pressable>
        );
      }}
    />
  );
}

function Chooser({ lyr }: { lyr: UseLyrics }) {
  if (lyr.load.state !== "choose") return null;
  const options = lyr.load.outcome.options;
  return (
    <View style={{ flex: 1, padding: space.lg }}>
      <Text style={type.h2}>Which lyrics are right?</Text>
      <Text style={[type.small, { marginVertical: space.sm }]}>No result matched this track with high confidence, so none was applied automatically.</Text>
      <FlatList
        data={options}
        keyExtractor={(o) => o.candidate.providerId}
        renderItem={({ item }) => (
          <Pressable
            disabled={!item.candidate.lyrics}
            onPress={() => item.candidate.lyrics && lyr.choose(item.candidate.lyrics)}
            accessibilityRole="button"
            style={({ pressed }) => [styles.option, pressed && { backgroundColor: colors.surfaceStrong }]}
          >
            <Text numberOfLines={1} style={type.body}>
              {item.candidate.title} — {item.candidate.artist}
            </Text>
            <Text style={type.small}>
              {item.candidate.provider} · {item.candidate.lyrics ? LEVEL_LABEL[item.candidate.lyrics.syncLevel] : "No lyrics"} · match {(item.match.score * 100).toFixed(0)}%
            </Text>
            <Text style={type.tiny}>{item.match.reasons.join(" · ")}</Text>
          </Pressable>
        )}
      />
    </View>
  );
}

function PasteLyrics({ visible, onClose, onSave }: { visible: boolean; onClose: () => void; onSave: (text: string) => void }) {
  const [text, setText] = useState("");
  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <View style={styles.pasteWrap}>
        <Text style={type.h2}>Your lyrics</Text>
        <Text style={[type.small, { marginVertical: space.sm }]}>Paste plain text, or LRC with [mm:ss.xx] time tags (enhanced LRC word tags are supported). Saved lyrics replace the lookup for this song.</Text>
        <TextInput value={text} onChangeText={setText} multiline placeholder="[00:12.00]First line…" placeholderTextColor={colors.textFaint} style={styles.pasteInput} accessibilityLabel="Lyrics text" />
        <View style={{ flexDirection: "row", gap: space.sm, marginTop: space.md }}>
          <Button label="Save" disabled={text.trim() === ""} onPress={() => (onSave(text), setText(""))} />
          <Button label="Cancel" kind="ghost" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", paddingHorizontal: space.lg, paddingVertical: space.sm, gap: 2 },
  center: { flex: 1, alignItems: "center", justifyContent: "center" },
  notice: { marginHorizontal: space.lg, marginBottom: space.sm, padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  status: { flexDirection: "row", alignItems: "center", gap: space.sm, paddingHorizontal: space.lg, paddingBottom: space.sm },
  timing: { flexDirection: "row", alignItems: "center", gap: space.xs, paddingHorizontal: space.lg, paddingVertical: space.xs },
  caption: { position: "absolute", left: space.xl, right: space.xl, bottom: space.lg, alignItems: "center", opacity: 0 },
  captionText: { color: colors.text, fontSize: 16, textAlign: "center", textShadowColor: "#000", textShadowRadius: 8 },
  line: { fontSize: 24, lineHeight: 34, fontWeight: "700", color: colors.textFaint, marginBottom: space.lg },
  lineActive: { color: colors.text },
  linePast: { color: colors.textDim },
  option: { padding: space.md, borderRadius: radius.md, borderWidth: 1, borderColor: colors.border, marginBottom: space.sm, gap: 2 },
  pasteWrap: { flex: 1, backgroundColor: colors.bg, padding: space.xl, paddingTop: 56 },
  pasteInput: { flex: 1, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, padding: space.md, textAlignVertical: "top", borderWidth: 1, borderColor: colors.border },
});
