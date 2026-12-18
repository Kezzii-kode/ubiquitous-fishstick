import { StatusBar } from "expo-status-bar";
import React, { Component, useEffect, useState, type ReactNode } from "react";
import { ActivityIndicator, BackHandler, Pressable, StyleSheet, Text, View } from "react-native";
import { SafeAreaProvider, useSafeAreaInsets } from "react-native-safe-area-context";
import { hydrateLibrary } from "./state/library";
import { nav, navStore, type Tab } from "./state/nav";
import { hydrateSettings } from "./state/settings";
import { colors, space, type } from "./theme";
import { useStore } from "./util/store";
import { Glass, Icon, type IconName } from "./ui/kit";
import { FullscreenLyrics } from "./screens/FullscreenLyrics";
import { HomeScreen } from "./screens/Home";
import { LibraryScreen } from "./screens/Library";
import { LyricsScreen } from "./screens/LyricsScreen";
import { MiniPlayer, PlayerSheet } from "./screens/PlayerSheet";
import { SearchScreen } from "./screens/Search";
import { SettingsScreen } from "./screens/Settings";

const TABS: { id: Tab; label: string; icon: IconName; iconOn: IconName }[] = [
  { id: "home", label: "Home", icon: "home-outline", iconOn: "home" },
  { id: "search", label: "Search", icon: "search-outline", iconOn: "search" },
  { id: "library", label: "Library", icon: "library-outline", iconOn: "library" },
  { id: "lyrics", label: "Lyrics", icon: "sparkles-outline", iconOn: "sparkles" },
  { id: "settings", label: "Settings", icon: "settings-outline", iconOn: "settings" },
];

class ErrorBoundary extends Component<{ children: ReactNode }, { error: Error | undefined }> {
  override state = { error: undefined as Error | undefined };
  static getDerivedStateFromError(error: Error) {
    return { error };
  }
  override render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={styles.crash}>
        <Text style={type.title}>Something went wrong</Text>
        <Text style={[type.small, { textAlign: "center" }]}>{this.state.error.message}</Text>
        <Pressable onPress={() => this.setState({ error: undefined })} accessibilityRole="button" style={styles.retry}>
          <Text style={{ color: "#0a0d16", fontWeight: "700" }}>Try again</Text>
        </Pressable>
      </View>
    );
  }
}

function Screen({ tab }: { tab: Tab }) {
  switch (tab) {
    case "home":
      return <HomeScreen />;
    case "search":
      return <SearchScreen />;
    case "library":
      return <LibraryScreen />;
    case "lyrics":
      return <LyricsScreen />;
    case "settings":
      return <SettingsScreen />;
  }
}

function Shell() {
  const nv = useStore(navStore);
  const insets = useSafeAreaInsets();

  useEffect(() => {
    const sub = BackHandler.addEventListener("hardwareBackPress", () => nav.back());
    return () => sub.remove();
  }, []);

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: insets.top }}>
      <View style={{ flex: 1 }}>
        <ErrorBoundary>
          <Screen tab={nv.tab} />
        </ErrorBoundary>
      </View>
      <View style={[styles.dock, { paddingBottom: insets.bottom }]}>
        <MiniPlayer />
        <Glass style={styles.tabs} intensity={50}>
          {TABS.map((t) => {
            const on = nv.tab === t.id;
            return (
              <Pressable key={t.id} onPress={() => nav.tab(t.id)} accessibilityRole="tab" accessibilityState={{ selected: on }} accessibilityLabel={t.label} style={styles.tab}>
                <Icon name={on ? t.iconOn : t.icon} size={22} color={on ? colors.accent : colors.textDim} />
                <Text style={{ fontSize: 10.5, color: on ? colors.accent : colors.textDim, marginTop: 2 }}>{t.label}</Text>
              </Pressable>
            );
          })}
        </Glass>
      </View>
      <PlayerSheet />
      {nv.fullscreen ? <FullscreenLyrics /> : null}
    </View>
  );
}

export default function App() {
  const [ready, setReady] = useState(false);
  useEffect(() => {
    // Load saved library and settings before the first screen so nothing flashes empty.
    void Promise.all([hydrateLibrary(), hydrateSettings()]).finally(() => setReady(true));
  }, []);

  return (
    <SafeAreaProvider>
      <StatusBar style="light" />
      <ErrorBoundary>
        {ready ? (
          <Shell />
        ) : (
          <View style={styles.crash}>
            <ActivityIndicator color={colors.accent} />
          </View>
        )}
      </ErrorBoundary>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({
  dock: { position: "absolute", left: 0, right: 0, bottom: 0, gap: space.xs },
  tabs: { flexDirection: "row", marginHorizontal: space.sm, marginBottom: space.sm, borderRadius: 22, paddingVertical: space.sm },
  tab: { flex: 1, alignItems: "center", paddingVertical: 2 },
  crash: { flex: 1, backgroundColor: colors.bg, alignItems: "center", justifyContent: "center", padding: space.xl, gap: space.lg },
  retry: { backgroundColor: colors.accent, paddingHorizontal: 20, paddingVertical: 12, borderRadius: 999 },
});
