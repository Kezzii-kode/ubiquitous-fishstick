import { LAYOUT_KINDS, type ConnectionDensity, type LayoutKind } from "@sonora/core/constellation/types";
import React, { useState } from "react";
import { Modal, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";
import { BUILT_IN_PRESETS, DEFAULT_CONSTELLATION, settings, settingsStore, type ConstellationSettings } from "../state/settings";
import { colors, radius, space, type } from "../theme";
import { useStore } from "../util/store";
import { Button, Chip, Slider } from "../ui/kit";

const LAYOUT_LABEL: Record<LayoutKind, string> = {
  growth: "Growth",
  classic: "Classic",
  galaxy: "Galaxy",
  neural: "Neural",
  orbital: "Orbital",
  organic: "Organic",
  radial: "Radial",
  minimal: "Minimal",
  freeform: "Freeform",
};
const DENSITIES: ConnectionDensity[] = ["sparse", "normal", "dense"];
const SWATCHES = ["#e6d3a3", "#8fb0ff", "#7fe3c4", "#ffb36b", "#ff6bd6", "#ffffff", "#ffd86b", "#b69bff", "#ff7a8a"];

export function ConstellationControls({ visible, onClose, trackId, editing, onToggleEditing }: { visible: boolean; onClose: () => void; trackId: string; editing: boolean; onToggleEditing: (v: boolean) => void }) {
  const st = useStore(settingsStore);
  const cs = st.constellation;
  const [presetName, setPresetName] = useState("");
  const set = (p: Partial<ConstellationSettings>) => settings.setConstellation(p);
  const hasManual = Object.keys(st.manualNodes[trackId] ?? {}).length > 0;

  return (
    <Modal transparent animationType="slide" visible={visible} onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close constellation settings" />
      <View style={styles.sheet}>
        <View style={styles.head}>
          <Text style={type.h2}>Constellation</Text>
          <Button label="Done" kind="ghost" onPress={onClose} />
        </View>
        <ScrollView contentContainerStyle={{ paddingBottom: space.xxl, gap: space.lg }}>
          <Group title="Layout">
            <View style={styles.wrap}>
              {LAYOUT_KINDS.map((k) => (
                <Chip key={k} label={LAYOUT_LABEL[k]} active={cs.layout === k} onPress={() => set({ layout: k })} />
              ))}
            </View>
            {cs.layout === "growth" ? <Text style={type.small}>Growth: each phrase starts in the middle and grows outward, one word at a time as it is sung.</Text> : null}
            {cs.layout === "freeform" ? <Text style={type.small}>Freeform uses your arrangement: turn on “Move words” and drag.</Text> : null}
          </Group>

          <Group title="Connections">
            <View style={styles.wrap}>
              {DENSITIES.map((d) => (
                <Chip key={d} label={d[0]?.toUpperCase() + d.slice(1)} active={cs.density === d} onPress={() => set({ density: d })} />
              ))}
            </View>
          </Group>

          <Group title="Color">
            <View style={styles.wrap}>
              {SWATCHES.map((c) => (
                <Pressable key={c} onPress={() => set({ color: c })} accessibilityRole="button" accessibilityLabel={`Color ${c}`} accessibilityState={{ selected: cs.color === c }} style={[styles.swatch, { backgroundColor: c }, cs.color === c && styles.swatchOn]} />
              ))}
            </View>
          </Group>

          <Group title="Look and motion">
            <Row label={`Glow  ${cs.glow.toFixed(1)}`}>
              <Slider label="Glow" value={cs.glow / 2} onChange={(v) => set({ glow: Math.round(v * 20) / 10 })} />
            </Row>
            <Row label={`Animation speed  ${cs.animationSpeed.toFixed(1)}`}>
              <Slider label="Animation speed" value={cs.animationSpeed / 2} onChange={(v) => set({ animationSpeed: Math.round(v * 20) / 10 })} />
            </Row>
            <Row label={`Text size  ${Math.round(cs.fontScale * 100)}%`}>
              <Slider label="Text size" value={(cs.fontScale - 0.6) / 1.0} onChange={(v) => set({ fontScale: Math.round((0.6 + v) * 20) / 20 })} />
            </Row>
            <Row label={`Settle time  ${(cs.pastFadeMs / 1000).toFixed(1)}s`}>
              <Slider label="Settle time" value={(cs.pastFadeMs - 200) / 1800} onChange={(v) => set({ pastFadeMs: Math.round((200 + v * 1800) / 100) * 100 })} />
            </Row>
            <Toggle label="Starfield" value={cs.starfield} onChange={(v) => set({ starfield: v })} />
            <Toggle label="Sparks around the active word" value={cs.particles} onChange={(v) => set({ particles: v })} />
            <Toggle label="Screen-edge glow (follows the lyrics)" value={cs.edgeGlow} onChange={(v) => set({ edgeGlow: v })} />
          </Group>

          <Group title="Arrange words">
            <Toggle label="Move words (drag to place, placed words stay locked)" value={editing} onChange={onToggleEditing} />
            {hasManual ? <Button label="Reset arrangement for this song" kind="ghost" onPress={() => settings.clearNodes(trackId)} /> : null}
          </Group>

          <Group title="Presets">
            <View style={styles.wrap}>
              {BUILT_IN_PRESETS.map((p) => (
                <Chip key={p.id} label={p.name} onPress={() => settings.applyPreset(p)} />
              ))}
              {st.presets.map((p) => (
                <Chip key={p.id} label={p.name} onPress={() => settings.applyPreset(p)} />
              ))}
            </View>
            {st.presets.length > 0 ? (
              <View style={styles.wrap}>
                {st.presets.map((p) => (
                  <Button key={p.id} label={`Delete “${p.name}”`} kind="danger" onPress={() => settings.deletePreset(p.id)} />
                ))}
              </View>
            ) : null}
            <View style={{ flexDirection: "row", gap: space.sm, alignItems: "center" }}>
              <TextInput
                value={presetName}
                onChangeText={setPresetName}
                placeholder="Name this look"
                placeholderTextColor={colors.textFaint}
                style={styles.input}
                accessibilityLabel="Preset name"
              />
              <Button
                label="Save"
                onPress={() => {
                  settings.savePreset(presetName);
                  setPresetName("");
                }}
              />
            </View>
            <Button label="Reset to defaults" kind="ghost" onPress={() => settings.set({ constellation: DEFAULT_CONSTELLATION })} />
          </Group>
        </ScrollView>
      </View>
    </Modal>
  );
}

function Group({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <View style={{ gap: space.sm }}>
      <Text style={type.tiny}>{title.toUpperCase()}</Text>
      {children}
    </View>
  );
}
function Row({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <View>
      <Text style={type.small}>{label}</Text>
      {children}
    </View>
  );
}
function Toggle({ label, value, onChange }: { label: string; value: boolean; onChange: (v: boolean) => void }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: space.md }}>
      <Text style={[type.body, { flex: 1 }]}>{label}</Text>
      <Switch value={value} onValueChange={onChange} trackColor={{ true: colors.accent, false: "rgba(255,255,255,0.18)" }} thumbColor="#fff" accessibilityLabel={label} />
    </View>
  );
}

const styles = StyleSheet.create({
  scrim: { position: "absolute", left: 0, right: 0, top: 0, bottom: 0, backgroundColor: "rgba(0,0,0,0.55)" },
  sheet: { position: "absolute", left: 0, right: 0, bottom: 0, maxHeight: "82%", backgroundColor: "#0d0f16", borderTopLeftRadius: radius.lg, borderTopRightRadius: radius.lg, paddingHorizontal: space.xl, paddingTop: space.lg },
  head: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.md },
  wrap: { flexDirection: "row", flexWrap: "wrap", gap: space.sm },
  swatch: { width: 34, height: 34, borderRadius: 17, borderWidth: 2, borderColor: "transparent" },
  swatchOn: { borderColor: "#fff" },
  input: { flex: 1, color: colors.text, backgroundColor: colors.surface, borderRadius: radius.md, paddingHorizontal: space.md, paddingVertical: 10, borderWidth: 1, borderColor: colors.border },
});
