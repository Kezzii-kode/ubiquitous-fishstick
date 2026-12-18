import Ionicons from "@expo/vector-icons/Ionicons";
import { BlurView } from "expo-blur";
import React, { useRef } from "react";
import { PanResponder, Pressable, StyleSheet, Text, View, type LayoutChangeEvent, type StyleProp, type ViewStyle } from "react-native";
import { colors, hueFor, radius, space, type } from "../theme";

export type IconName = React.ComponentProps<typeof Ionicons>["name"];

export function Icon({ name, size = 22, color = colors.text }: { name: IconName; size?: number; color?: string }) {
  return <Ionicons name={name} size={size} color={color} />;
}

export function IconButton({ name, onPress, size = 24, color, label, active, disabled }: { name: IconName; onPress: () => void; size?: number; color?: string; label: string; active?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityLabel={label}
      accessibilityState={{ selected: active, disabled }}
      hitSlop={8}
      style={({ pressed }) => [styles.iconBtn, pressed && { opacity: 0.6 }, disabled && { opacity: 0.35 }]}
    >
      <Icon name={name} size={size} color={color ?? (active ? colors.accent : colors.text)} />
    </Pressable>
  );
}

export function Glass({ style, children, intensity = 40 }: { style?: StyleProp<ViewStyle>; children?: React.ReactNode; intensity?: number }) {
  return (
    <View style={[styles.glass, style]}>
      <BlurView intensity={intensity} tint="dark" experimentalBlurMethod="dimezisBlurView" style={StyleSheet.absoluteFill} />
      <View style={[StyleSheet.absoluteFill, { backgroundColor: "rgba(12,14,20,0.55)" }]} />
      {children}
    </View>
  );
}

/** Generated cover. Local files have no extracted artwork yet, so nothing is invented from the web. */
export function Artwork({ seed, label, size, rounded = radius.md }: { seed: string; label: string; size: number; rounded?: number }) {
  const hue = hueFor(seed);
  return (
    <View style={{ width: size, height: size, borderRadius: rounded, backgroundColor: `hsl(${hue},38%,22%)`, overflow: "hidden", alignItems: "center", justifyContent: "center" }}>
      <View style={{ position: "absolute", width: size * 0.9, height: size * 0.9, borderRadius: size, backgroundColor: `hsla(${(hue + 40) % 360},60%,55%,0.22)`, top: -size * 0.25, right: -size * 0.25 }} />
      <View style={{ position: "absolute", width: size * 0.5, height: size * 0.5, borderRadius: size, backgroundColor: `hsla(${(hue + 300) % 360},60%,60%,0.16)`, bottom: -size * 0.1, left: -size * 0.1 }} />
      <Text style={{ color: "rgba(255,255,255,0.8)", fontSize: size * 0.38, fontWeight: "700" }}>{(label.trim()[0] ?? "♪").toUpperCase()}</Text>
    </View>
  );
}

export function Chip({ label, active, onPress, disabled }: { label: string; active?: boolean; onPress?: () => void; disabled?: boolean }) {
  return (
    <Pressable
      onPress={onPress}
      disabled={disabled}
      accessibilityRole="button"
      accessibilityState={{ selected: !!active, disabled: !!disabled }}
      style={[styles.chip, active && { backgroundColor: colors.accentSoft, borderColor: colors.accent }, disabled && { opacity: 0.4 }]}
    >
      <Text style={{ color: active ? colors.accent : colors.textDim, fontSize: 13, fontWeight: "600" }}>{label}</Text>
    </Pressable>
  );
}

export function Button({ label, onPress, icon, kind = "primary", disabled }: { label: string; onPress: () => void; icon?: IconName; kind?: "primary" | "ghost" | "danger"; disabled?: boolean }) {
  const bg = kind === "primary" ? colors.accent : kind === "danger" ? "rgba(255,122,138,0.16)" : colors.surfaceStrong;
  const fg = kind === "primary" ? "#0a0d16" : kind === "danger" ? colors.danger : colors.text;
  return (
    <Pressable onPress={onPress} disabled={disabled} accessibilityRole="button" style={({ pressed }) => [styles.btn, { backgroundColor: bg }, pressed && { opacity: 0.75 }, disabled && { opacity: 0.4 }]}>
      {icon ? <Icon name={icon} size={18} color={fg} /> : null}
      <Text style={{ color: fg, fontWeight: "600", fontSize: 14 }}>{label}</Text>
    </Pressable>
  );
}

export function Section({ title, children, right }: { title: string; children: React.ReactNode; right?: React.ReactNode }) {
  return (
    <View style={{ marginBottom: space.xl }}>
      <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "space-between", marginBottom: space.md, paddingHorizontal: space.lg }}>
        <Text accessibilityRole="header" style={type.h2}>
          {title}
        </Text>
        {right}
      </View>
      {children}
    </View>
  );
}

export function Empty({ title, hint, action }: { title: string; hint?: string; action?: React.ReactNode }) {
  return (
    <View style={{ alignItems: "center", padding: space.xxl, gap: space.sm }}>
      <Text style={[type.h2, { textAlign: "center" }]}>{title}</Text>
      {hint ? <Text style={[type.small, { textAlign: "center" }]}>{hint}</Text> : null}
      {action ? <View style={{ marginTop: space.md }}>{action}</View> : null}
    </View>
  );
}

/** Horizontal slider with touch drag. `value` is 0..1. `onChange` fires continuously, `onCommit` on release. */
export function Slider({ value, onChange, onCommit, label, height = 36 }: { value: number; onChange?: (v: number) => void; onCommit?: (v: number) => void; label: string; height?: number }) {
  const width = useRef(1);
  const left = useRef(0);
  const cb = useRef({ onChange, onCommit });
  cb.current = { onChange, onCommit };
  const [drag, setDrag] = React.useState<number | undefined>(undefined);
  const dragRef = useRef<number | undefined>(undefined);

  const pan = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderTerminationRequest: () => false,
      onPanResponderGrant: (e) => update(e.nativeEvent.locationX),
      onPanResponderMove: (e) => update(e.nativeEvent.locationX),
      onPanResponderRelease: () => {
        const v = dragRef.current;
        dragRef.current = undefined;
        setDrag(undefined);
        if (v !== undefined) cb.current.onCommit?.(v);
      },
      onPanResponderTerminate: () => {
        dragRef.current = undefined;
        setDrag(undefined);
      },
    }),
  ).current;

  function update(x: number) {
    const v = Math.min(1, Math.max(0, x / width.current));
    dragRef.current = v;
    setDrag(v);
    cb.current.onChange?.(v);
  }
  const onLayout = (e: LayoutChangeEvent) => {
    width.current = Math.max(1, e.nativeEvent.layout.width);
    left.current = e.nativeEvent.layout.x;
  };
  const shown = Math.min(1, Math.max(0, drag ?? value));
  return (
    <View
      onLayout={onLayout}
      {...pan.panHandlers}
      accessible
      accessibilityRole="adjustable"
      accessibilityLabel={label}
      accessibilityValue={{ min: 0, max: 100, now: Math.round(shown * 100) }}
      style={{ height, justifyContent: "center" }}
    >
      <View style={{ height: 4, borderRadius: 2, backgroundColor: "rgba(255,255,255,0.14)" }}>
        <View style={{ width: `${shown * 100}%`, height: 4, borderRadius: 2, backgroundColor: colors.accent }} />
      </View>
      <View style={{ position: "absolute", left: `${shown * 100}%`, marginLeft: -7, width: 14, height: 14, borderRadius: 7, backgroundColor: colors.text }} />
    </View>
  );
}

const styles = StyleSheet.create({
  iconBtn: { padding: 6, alignItems: "center", justifyContent: "center" },
  glass: { overflow: "hidden", borderWidth: StyleSheet.hairlineWidth, borderColor: colors.border },
  chip: { paddingHorizontal: 14, paddingVertical: 8, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border, backgroundColor: colors.surface },
  btn: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 16, paddingVertical: 11, borderRadius: radius.pill, alignSelf: "flex-start" },
});
