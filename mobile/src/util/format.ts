export function formatTime(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Derive title/artist from a file name such as "Artist - Title.mp3". Tag reading is not implemented. */
export function parseFileName(filename: string): { title: string; artist: string } {
  const base = filename.replace(/\.[^.]+$/, "").replace(/_/g, " ").trim();
  const m = /^(.+?)\s+-\s+(.+)$/.exec(base);
  if (m) return { artist: (m[1] as string).trim(), title: (m[2] as string).trim() };
  return { title: base, artist: "Unknown artist" };
}
