import { describe, expect, it } from "vitest";
import { applyCorrections } from "../src/core/lyrics/corrections";
import { estimateWordTiming } from "../src/core/lyrics/estimate";
import { AUTO_ACCEPT_CONFIDENCE, normalizeTitle, rankCandidates, scoreMatch } from "../src/core/lyrics/match";
import { parseLrc, parseLyricsText, parsePlain } from "../src/core/lyrics/parse";
import { LrclibProvider, type FetchLike } from "../src/core/lyrics/providers/lrclib";
import { LyricsService, MemoryLyricsStore, lyricsCacheKey } from "../src/core/lyrics/service";
import { LyricsTimeline } from "../src/core/lyrics/timeline";

const STD = `[ar:Test Artist]
[ti:Test Song]
[offset:0]
[00:10.00]Hello darkness my old friend
[00:14.50]I've come to talk with you again
[00:20.00]
[00:25.00]Because a vision softly creeping`;

const ENH = `[00:10.00]<00:10.00>Hello <00:10.60>dark<00:11.00>ness <00:11.50>my <00:11.90>friend<00:12.40>
[00:14.00]<00:14.00>Come <00:14.50>again`;

const SYL = `[00:01.00]<00:01.00>Mu<00:01.30>sic <00:01.90>plays<00:02.40>`;

describe("parsePlain", () => {
  it("has no sync and no timing on any word", () => {
    const l = parsePlain("Hello world\n\nSecond line");
    expect(l.syncLevel).toBe("none");
    expect(l.lines).toHaveLength(2);
    expect(l.lines[0]?.words.every((w) => w.timing === "none" && w.startMs === undefined)).toBe(true);
  });
});

describe("parseLrc standard", () => {
  const l = parseLrc(STD);
  it("is line-level and never claims word timing", () => {
    expect(l.syncLevel).toBe("line");
    expect(l.estimated).toBe(false);
    expect(l.lines[0]?.words.every((w) => w.timing === "none")).toBe(true);
  });
  it("reads timestamps, metadata and line ends", () => {
    expect(l.lines[0]?.startMs).toBe(10_000);
    expect(l.lines[1]?.startMs).toBe(14_500);
    expect(l.lines[0]?.endMs).toBe(14_500);
    expect(l.meta.ar).toBe("Test Artist");
  });
  it("applies [offset:] with LRC semantics (positive = earlier)", () => {
    const o = parseLrc("[offset:500]\n[00:10.00]Hi there");
    expect(o.lines[0]?.startMs).toBe(9_500);
  });
  it("supports repeated time tags and sorts lines", () => {
    const r = parseLrc("[00:30.00]B\n[00:05.00][00:20.00]A");
    expect(r.lines.map((x) => [x.text, x.startMs])).toEqual([
      ["A", 5000],
      ["A", 20000],
      ["B", 30000],
    ]);
  });
  it("parses fractional seconds of different widths", () => {
    expect(parseLrc("[00:01.5]x").lines[0]?.startMs).toBe(1500);
    expect(parseLrc("[00:01.50]x").lines[0]?.startMs).toBe(1500);
    expect(parseLrc("[00:01.500]x").lines[0]?.startMs).toBe(1500);
    expect(parseLrc("[00:01]x").lines[0]?.startMs).toBe(1000);
  });
});

describe("parseLrc enhanced", () => {
  it("detects word-level timing and keeps real timestamps", () => {
    const l = parseLrc(ENH.split("\n")[1] as string);
    expect(l.syncLevel).toBe("word");
    const w = l.lines[0]?.words ?? [];
    expect(w.map((x) => x.text)).toEqual(["Come", "again"]);
    expect(w[0]).toMatchObject({ startMs: 14_000, endMs: 14_500, timing: "genuine" });
    expect(w[1]?.startMs).toBe(14_500);
    expect(w[1]?.endMs).toBeUndefined(); // no trailing tag: end is not invented
  });
  it("uses a trailing tag as the end of the last word", () => {
    const l = parseLrc(ENH.split("\n")[0] as string);
    const last = l.lines[0]?.words.at(-1);
    expect(last).toMatchObject({ text: "friend", startMs: 11_900, endMs: 12_400 });
  });
  it("treats tags inside a word as genuine syllable timing", () => {
    const l = parseLrc(SYL);
    expect(l.syncLevel).toBe("syllable");
    const w = l.lines[0]?.words[0];
    expect(w?.text).toBe("Music");
    expect(w?.syllables?.map((s) => [s.text, s.startMs, s.endMs])).toEqual([
      ["Mu", 1000, 1300],
      ["sic", 1300, 1900],
    ]);
    expect(l.lines[0]?.words[1]?.text).toBe("plays");
  });
  it("mixed document is word level when no word is split", () => {
    expect(parseLrc(ENH.split("\n")[1] as string).syncLevel).toBe("word");
  });
  it("auto-detects format", () => {
    expect(parseLyricsText("just words").syncLevel).toBe("none");
    expect(parseLyricsText("[00:01.00]a b").syncLevel).toBe("line");
  });
  it("falls back to plain for LRC with only metadata", () => {
    expect(parseLrc("[ti:x]\nhello").syncLevel).toBe("none");
  });
});

describe("estimateWordTiming", () => {
  it("marks every word estimated and keeps syncLevel line", () => {
    const e = estimateWordTiming(parseLrc("[00:10.00]aa bbbb\n[00:14.00]next"));
    expect(e.syncLevel).toBe("line");
    expect(e.estimated).toBe(true);
    const w = e.lines[0]?.words ?? [];
    expect(w.every((x) => x.timing === "estimated")).toBe(true);
    expect(w[0]?.startMs).toBe(10_000);
    expect(w[1]?.endMs).toBe(14_000);
    // weights 2:4 across 4s
    expect(w[0]?.endMs).toBe(11_333);
  });
  it("leaves genuine word-level lyrics untouched", () => {
    const l = parseLrc(ENH);
    expect(estimateWordTiming(l)).toBe(l);
  });
});

describe("LyricsTimeline (deterministic positions)", () => {
  const l = parseLrc(ENH + "\n[00:20.00]<00:20.00>End");
  const tl = new LyricsTimeline(l);

  it("finds active line and word, and survives seeking back and forth", () => {
    expect(tl.active(5000)).toEqual({ lineIndex: -1, wordIndex: -1 });
    expect(tl.active(10_700)).toEqual({ lineIndex: 0, wordIndex: 1 });
    expect(tl.active(14_600)).toEqual({ lineIndex: 1, wordIndex: 1 });
    expect(tl.active(10_700)).toEqual({ lineIndex: 0, wordIndex: 1 }); // seek back
    expect(tl.active(60_000).lineIndex).toBe(2);
  });

  it("computes word phases and progress", () => {
    const states = tl.states(11_000);
    const byId = new Map(tl.words.map((w, i) => [w.id, states[i]]));
    expect(byId.get("l0w0")).toMatchObject({ phase: "past", progress: 1 });
    expect(byId.get("l0w1")?.phase).toBe("current");
    expect(byId.get("l0w1")?.progress).toBeCloseTo(400 / 900, 5); // "darkness" spans 10.6s to 11.5s
    expect(byId.get("l0w1")?.syllableProgress).toEqual([1, 0]); // "dark" 10.6-11.0 done, "ness" not started
    expect(byId.get("l0w2")?.phase).toBe("next");
    expect(byId.get("l2w0")?.phase).toBe("upcoming");
  });

  it("illuminates syllables progressively using real syllable timing", () => {
    const syl = new LyricsTimeline(parseLrc(SYL));
    const word = syl.words[0]!;
    expect(syl.stateOf(word, 1100, 0).syllableProgress).toEqual([expect.closeTo(0.333, 2), 0]);
    expect(syl.stateOf(word, 1500, 0).syllableProgress).toEqual([1, expect.closeTo(0.333, 2)]);
    expect(syl.stateOf(word, 2000, 0).syllableProgress).toEqual([1, 1]);
  });

  it("line-level lyrics expose no active word", () => {
    const line = new LyricsTimeline(parseLrc(STD));
    expect(line.active(11_000)).toEqual({ lineIndex: 0, wordIndex: -1 });
    expect(line.words.every((w) => !w.wordLevel)).toBe(true);
  });

  it("plain lyrics are not timed", () => {
    const plain = new LyricsTimeline(parsePlain("a b\nc"));
    expect(plain.isTimed).toBe(false);
    expect(plain.activeLineIndex(10_000)).toBe(-1);
    expect(plain.words).toHaveLength(0);
  });
});

describe("applyCorrections", () => {
  it("shifts without mutating the original and labels provenance", () => {
    const base = parseLrc(ENH);
    const fixed = applyCorrections(base, { globalOffsetMs: 200, lineOffsetsMs: { 1: 100 }, wordOverrides: { l0w0: { startMs: 9_900 } } });
    expect(base.lines[0]?.startMs).toBe(10_000);
    expect(fixed.lines[0]?.startMs).toBe(10_200);
    expect(fixed.lines[1]?.startMs).toBe(14_300);
    expect(fixed.lines[0]?.words[0]?.startMs).toBe(9_900);
    expect(fixed.lines[0]?.words[1]?.startMs).toBe(10_800);
    expect(fixed.source.provider).toContain("your timing");
  });
  it("never goes negative", () => {
    expect(applyCorrections(parseLrc("[00:00.10]x"), { globalOffsetMs: -5000 }).lines[0]?.startMs).toBe(0);
  });
});

describe("matching", () => {
  const q = { title: "Yesterday", artist: "The Beatles", album: "Help!", durationMs: 125_000 };

  it("accepts the same recording despite remaster and feat noise", () => {
    const m = scoreMatch(q, { title: "Yesterday - Remastered 2009", artist: "The Beatles", album: "Help! (Remastered)", durationMs: 125_500 });
    expect(m.rejected).toBe(false);
    expect(m.score).toBeGreaterThanOrEqual(AUTO_ACCEPT_CONFIDENCE);
  });
  it("does not match a different version of the song", () => {
    expect(scoreMatch(q, { title: "Yesterday (Live)", artist: "The Beatles", durationMs: 125_000 }).rejected).toBe(true);
    expect(scoreMatch({ ...q, title: "Yesterday (Acoustic)" }, { title: "Yesterday", artist: "The Beatles" }).rejected).toBe(true);
  });
  it("same title by a different artist is not auto-accepted", () => {
    const m = scoreMatch(q, { title: "Yesterday", artist: "Boyz II Men", durationMs: 125_000 });
    expect(m.score).toBeLessThan(AUTO_ACCEPT_CONFIDENCE);
  });
  it("rejects wildly different durations", () => {
    expect(scoreMatch(q, { title: "Yesterday", artist: "The Beatles", durationMs: 300_000 }).rejected).toBe(true);
  });
  it("ISRC is decisive", () => {
    expect(scoreMatch({ ...q, isrc: "GBAYE0601498" }, { title: "Different", artist: "X", isrc: "GB-AYE-06-01498" }).score).toBe(1);
  });
  it("keeps title text that is not credit noise", () => {
    expect(normalizeTitle("With or Without You")).toBe("with or without you");
    expect(normalizeTitle("Song (Part 1)")).not.toBe(normalizeTitle("Song (Part 2)"));
    expect(normalizeTitle("Song (feat. Someone)")).toBe("song");
  });
  it("ranks a verified plain match above an unverified perfectly-synced wrong song", () => {
    const ranked = rankCandidates(
      q,
      [
        { id: "wrong", title: "Yesterday", artist: "Boyz II Men", durationMs: 125_000, sync: "word" as const },
        { id: "plain", title: "Yesterday", artist: "The Beatles", durationMs: 125_000, sync: "none" as const },
        { id: "line", title: "Yesterday", artist: "The Beatles", durationMs: 125_000, sync: "line" as const },
      ],
      (c) => c,
      (c) => c.sync,
    );
    expect(ranked.map((r) => r.item.id)).toEqual(["line", "plain", "wrong"]);
  });
});

describe("LRCLIB provider and service (mock HTTP, not the live API)", () => {
  const rec = (id: number, extra: Record<string, unknown> = {}) => ({
    id,
    trackName: "Yesterday",
    artistName: "The Beatles",
    albumName: "Help!",
    duration: 125,
    instrumental: false,
    plainLyrics: "Yesterday\nAll my troubles",
    syncedLyrics: "[00:01.00]Yesterday\n[00:05.00]All my troubles",
    ...extra,
  });
  const query = { title: "Yesterday", artist: "The Beatles", album: "Help!", durationMs: 125_000 };

  function mockFetch(routes: Record<string, () => { status: number; body?: unknown }>, calls: string[] = []): FetchLike {
    return async (url) => {
      calls.push(url);
      const path = new URL(url).pathname;
      const r = routes[path]?.() ?? { status: 404 };
      return { ok: r.status >= 200 && r.status < 300, status: r.status, json: async () => r.body };
    };
  }

  it("parses synced lyrics with attribution and honest sync level", async () => {
    const p = new LrclibProvider(mockFetch({ "/api/get": () => ({ status: 200, body: rec(1) }), "/api/search": () => ({ status: 200, body: [] }) }));
    const [c] = await p.search(query);
    expect(c?.lyrics?.syncLevel).toBe("line");
    expect(c?.lyrics?.source.attribution).toMatch(/LRCLIB/);
  });

  it("falls back to plain lyrics when no synced lyrics exist", async () => {
    const p = new LrclibProvider(mockFetch({ "/api/get": () => ({ status: 404 }), "/api/search": () => ({ status: 200, body: [rec(2, { syncedLyrics: null })] }) }));
    const [c] = await p.search(query);
    expect(c?.lyrics?.syncLevel).toBe("none");
  });

  it("service caches, serves from cache, and refreshes on demand", async () => {
    const calls: string[] = [];
    const provider = new LrclibProvider(mockFetch({ "/api/get": () => ({ status: 200, body: rec(1) }), "/api/search": () => ({ status: 200, body: [] }) }, calls));
    const store = new MemoryLyricsStore();
    const svc = new LyricsService([provider], store);
    const first = await svc.find(query);
    expect(first).toMatchObject({ kind: "found", fromCache: false });
    const n = calls.length;
    expect(await svc.find(query)).toMatchObject({ kind: "found", fromCache: true });
    expect(calls.length).toBe(n);
    expect(await svc.find(query, { refresh: true })).toMatchObject({ fromCache: false });
    expect(calls.length).toBeGreaterThan(n);
  });

  it("asks the user to choose when only a weak match exists (wrong lyrics are not auto-applied)", async () => {
    const provider = new LrclibProvider(
      mockFetch({ "/api/get": () => ({ status: 404 }), "/api/search": () => ({ status: 200, body: [rec(3, { artistName: "Boyz II Men" })] }) }),
    );
    const out = await new LyricsService([provider], new MemoryLyricsStore()).find(query);
    expect(out.kind).toBe("needs-selection");
  });

  it("reports provider failure and falls back to stale cache", async () => {
    const store = new MemoryLyricsStore();
    const good = new LrclibProvider(mockFetch({ "/api/get": () => ({ status: 200, body: rec(1) }), "/api/search": () => ({ status: 200, body: [] }) }));
    let t = 0;
    await new LyricsService([good], store, { now: () => t }).find(query);
    t = 1000 * 24 * 3600 * 1000; // far in the future: cache is stale
    const bad = new LrclibProvider(mockFetch({ "/api/get": () => ({ status: 500 }), "/api/search": () => ({ status: 500 }) }));
    const stale = await new LyricsService([bad], store, { now: () => t }).find(query);
    expect(stale).toMatchObject({ kind: "found", fromCache: true });
    const empty = await new LyricsService([bad], new MemoryLyricsStore()).find(query);
    expect(empty.kind).toBe("none");
    expect(empty.kind === "none" && empty.providerErrors[0]).toMatch(/LRCLIB responded 500/);
  });

  it("manual lyrics replace provider data and never expire", async () => {
    const store = new MemoryLyricsStore();
    const svc = new LyricsService([], store, { now: () => 10 ** 15 });
    await svc.saveManual(query, parsePlain("my own words", { source: { provider: "User correction" } }));
    const out = await svc.find(query);
    expect(out).toMatchObject({ kind: "found", manual: true, fromCache: true });
    await svc.forget(query);
    expect(await store.get(lyricsCacheKey(query))).toBeUndefined();
  });

  it("instrumental tracks are reported as such", async () => {
    const p = new LrclibProvider(
      mockFetch({ "/api/get": () => ({ status: 200, body: rec(4, { instrumental: true, plainLyrics: null, syncedLyrics: null }) }), "/api/search": () => ({ status: 200, body: [] }) }),
    );
    expect(await new LyricsService([p], new MemoryLyricsStore()).find(query)).toEqual({ kind: "instrumental" });
  });
});
