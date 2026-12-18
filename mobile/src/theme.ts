export const colors = {
  bg: "#07080c",
  surface: "rgba(255,255,255,0.05)",
  surfaceStrong: "rgba(255,255,255,0.09)",
  border: "rgba(255,255,255,0.08)",
  text: "#eef1f8",
  textDim: "rgba(238,241,248,0.62)",
  textFaint: "rgba(238,241,248,0.38)",
  accent: "#8fb0ff",
  accentSoft: "rgba(143,176,255,0.16)",
  danger: "#ff7a8a",
  warn: "#ffc46b",
};

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 24, xxl: 32 };
export const radius = { sm: 8, md: 14, lg: 22, pill: 999 };

export const type = {
  title: { fontSize: 28, fontWeight: "700" as const, color: colors.text, letterSpacing: -0.4 },
  h2: { fontSize: 18, fontWeight: "600" as const, color: colors.text },
  body: { fontSize: 15, color: colors.text },
  small: { fontSize: 13, color: colors.textDim },
  tiny: { fontSize: 11, color: colors.textFaint, letterSpacing: 0.4 },
};

/** Stable accent hue from a string, used for generated artwork (no artwork is fabricated from the web). */
export function hueFor(seed: string): number {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) % 360;
  return h;
}
