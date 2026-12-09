import { SECTIONS } from "./config";
import type { Bar } from "./indicators";
import { istToday, tradedToday, type HistoryInput } from "./outlook";
import type { Snapshot } from "./types";

/**
 * Made-up daily history for sample mode, so the Prediction tab can show how it works without NSE.
 * Each symbol gets its own trend (some up, some down, some sideways), fixed for the day, and the series ends
 * exactly at the sample snapshot's prices. Labelled SAMPLE everywhere, like the rest of sample mode.
 */
function hash(s: string) {
  let h = 2166136261;
  for (const ch of s) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return h >>> 0;
}
function rng(seed: number) {
  let s = seed;
  return () => {
    s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** The n weekdays before today (IST), oldest first. */
function pastWeekdays(n: number) {
  const out: string[] = [];
  let t = Date.parse(istToday() + "T00:00:00Z");
  while (out.length < n) {
    t -= 86_400_000;
    const wd = new Date(t).getUTCDay();
    if (wd !== 0 && wd !== 6) out.push(new Date(t).toISOString().slice(0, 10));
  }
  return out.reverse();
}

function series(key: string, n: number, row: { last: number; prev?: number | null; open?: number | null; high?: number | null; low?: number | null }, dailyVol: number): Bar[] {
  const day = istToday();
  const r = rng(hash(key + day));
  const g = () => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
  // Trend per symbol: between about −0.35% and +0.4% a day, with a regime change part-way for some.
  const drift = (r() - 0.45) * 0.75 * dailyVol;
  const flipAt = r() < 0.35 ? Math.floor(n * (0.5 + r() * 0.3)) : n;
  const dates = pastWeekdays(n);
  // When the market hasn't traded today, the sample "session" is the latest weekday itself.
  const closedToday = !tradedToday();
  const end = closedToday ? row.last : row.prev ?? row.last;
  const c: number[] = new Array(n);
  c[n - 1] = end;
  for (let i = n - 1; i > 0; i--) {
    const d = i >= flipAt ? -drift * 0.8 : drift;
    c[i - 1] = c[i] / (1 + (d + g() * dailyVol) / 100);
  }
  const bars = c.map((close, i) => {
    const o = i ? c[i - 1] * (1 + (g() * dailyVol * 0.25) / 100) : close;
    const wig = (Math.abs(g()) * dailyVol * 0.45) / 100;
    return { d: dates[i], o, h: Math.max(o, close) * (1 + wig), l: Math.min(o, close) * (1 - wig * (0.6 + r())), c: close };
  });
  if (closedToday && row.high != null && row.low != null) {
    const b = bars[n - 1];
    bars[n - 1] = { ...b, o: row.open ?? b.o, h: Math.max(row.high, b.c), l: Math.min(row.low, b.c) };
  }
  return bars;
}

export function sampleHistory(snap: Snapshot): HistoryInput {
  const indices: Record<string, Bar[]> = {};
  for (const s of SECTIONS) {
    const ix = snap.indices.find((i) => i.name === s.name);
    if (ix) indices[s.name] = series(`ix:${s.name}`, 60, ix, s.name === "NIFTY BANK" ? 0.95 : s.name === "NIFTY IT" ? 1.15 : 0.8);
  }
  const stocks: Record<string, Bar[]> = {};
  const all = new Map([...snap.universe, ...Object.values(snap.sections).flat()].map((x) => [x.s, x]));
  for (const x of all.values()) stocks[x.s] = series(`st:${x.s}`, 30, x, 1.5);
  return { indices, stocks, status: { indices: "sample", stocks: "sample", loaded: 60, target: 60, note: "Sample price history: made-up numbers that show how the outlook works." } };
}
