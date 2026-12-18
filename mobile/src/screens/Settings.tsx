import { PROVIDER_CAPABILITIES } from "@sonora/core/providers/capabilities";
import type { ProviderId } from "@sonora/core/providers/types";
import React, { useState } from "react";
import { ScrollView, Switch, Text, View } from "react-native";
import { lyricsService } from "../platform/lyrics";
import { getPlayer } from "../platform/player";
import { library, libraryStore } from "../state/library";
import { settings, settingsStore } from "../state/settings";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Button, Section } from "../ui/kit";
import { ScanButton } from "./Home";

const PROVIDERS: { id: ProviderId; name: string; status: string }[] = [
  { id: "local", name: "This device", status: "Available" },
  { id: "spotify", name: "Spotify", status: "Not connected — integration not implemented yet" },
  { id: "soundcloud", name: "SoundCloud", status: "Not connected — integration not implemented yet" },
  { id: "youtube", name: "YouTube Music", status: "Not investigated yet" },
];

export function SettingsScreen() {
  const lib = useStore(libraryStore);
  const st = useStore(settingsStore);
  const [msg, setMsg] = useState<string | undefined>();

  return (
    <ScrollView contentContainerStyle={{ paddingTop: space.xl, paddingBottom: 170 }}>
      <Text style={[type.title, { paddingHorizontal: space.lg, marginBottom: space.xl }]}>Settings</Text>

      <Section title="Music on this device">
        <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
          <Text style={type.small}>
            {lib.tracks.length} songs{lib.lastScanAt ? ` · scanned ${new Date(lib.lastScanAt).toLocaleString()}` : ""}. Sonora only reads your files; it never moves or edits them. Artist and album come from file names and folders because embedded tags are not read yet.
          </Text>
          <ScanButton label={lib.tracks.length > 0 ? "Rescan device" : "Scan this device for music"} />
        </View>
      </Section>

      <Section title="Sources">
        <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
          {PROVIDERS.map((p) => {
            const caps = PROVIDER_CAPABILITIES[p.id];
            return (
              <View key={p.id} style={{ padding: space.md, borderRadius: radius.md, backgroundColor: colors.surface, gap: 4 }}>
                <Text style={type.body}>{p.name}</Text>
                <Text style={type.small}>{p.status}</Text>
                {caps.notes.map((n) => (
                  <Text key={n} style={type.tiny}>
                    {n}
                  </Text>
                ))}
              </View>
            );
          })}
        </View>
      </Section>

      <Section title="Lyrics">
        <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
          <Row label="Estimate word timing for line-synced lyrics" hint="Spreads each line over its words. Always labelled “estimated”; never mixed up with real word timing." value={st.estimateWordTiming} onChange={(v) => settings.set({ estimateWordTiming: v })} />
          <Button
            label="Clear lyrics cache"
            kind="ghost"
            onPress={async () => {
              await lyricsService.clearCache();
              setMsg("Lyrics cache cleared.");
            }}
          />
          <Text style={type.tiny}>Lyrics are looked up on LRCLIB (lrclib.net).</Text>
        </View>
      </Section>

      <Section title="Accessibility">
        <View style={{ paddingHorizontal: space.lg }}>
          <Row label="Reduce motion" hint="Stops sparks, pulsing and twinkling in the constellation and lowers its frame rate." value={st.reducedMotion} onChange={(v) => settings.set({ reducedMotion: v })} />
          <Text style={[type.small, { marginTop: space.sm }]}>The constellation is never the only way to read lyrics: switch to the plain lyrics view any time.</Text>
        </View>
      </Section>

      <Section title="Playback history">
        <View style={{ paddingHorizontal: space.lg, gap: space.md }}>
          <Row label="Remember what I play" value={lib.historyEnabled} onChange={(v) => library.setHistoryEnabled(v)} />
          <Button
            label="Clear history and play counts"
            kind="ghost"
            onPress={() => {
              library.clearHistory();
              setMsg("History cleared.");
            }}
          />
        </View>
      </Section>

      <Section title="Playback">
        <View style={{ paddingHorizontal: space.lg, gap: space.sm }}>
          <Button label="Stop playback and clear queue" kind="ghost" onPress={() => getPlayer().stop()} />
        </View>
      </Section>

      {msg ? <Text style={[type.small, { paddingHorizontal: space.lg }]}>{msg}</Text> : null}
      <Text style={[type.tiny, { paddingHorizontal: space.lg, marginTop: space.lg }]}>Sonora 0.1.0</Text>
    </ScrollView>
  );
}

function Row({ label, hint, value, onChange }: { label: string; hint?: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: space.md }}>
      <View style={{ flex: 1 }}>
        <Text style={type.body}>{label}</Text>
        {hint ? <Text style={type.tiny}>{hint}</Text> : null}
      </View>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.accent, false: "rgba(255,255,255,0.18)" }} thumbColor="#fff" accessibilityLabel={label} />
    </View>
  );
}
