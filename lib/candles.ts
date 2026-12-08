import type { DataMode } from "./types";

/** Candle sizes offered on the charts, in minutes. */
export const TIMEFRAMES = [1, 5, 15, 30] as const;
export type Timeframe = (typeof TIMEFRAMES)[number];
export type ChartKind = "index" | "stock";

/** One candle. t = start of the candle, UTC seconds. v = traded quantity, null when the source has none (indices, tick feeds). */
export interface Candle {
  t: number;
  o: number;
  h: number;
  l: number;
  c: number;
  v: number | null;
}

export interface ChartData {
  symbol: string;
  kind: ChartKind;
  tf: Timeframe;
  mode: DataMode;
  /** Where the candles came from, in words. */
  source: string;
  /** Anything the reader should know (sample data, no volume, stale). */
  note?: string;
  generated: string;
  /** The trading day shown, YYYY-MM-DD (IST). */
  day: string | null;
  prevClose: number | null;
  hasVolume: boolean;
  candles: Candle[];
}

export const IST_OFFSET = 19800; // seconds, +5:30
export const OPEN_SEC = (9 * 60 + 15) * 60;
export const CLOSE_SEC = (15 * 60 + 30) * 60;

export const isTimeframe = (n: number): n is Timeframe => (TIMEFRAMES as readonly number[]).includes(n);

/** IST calendar day (YYYY-MM-DD) of a UTC-seconds time. */
export function istDay(t: number) {
  return new Date((t + IST_OFFSET) * 1000).toISOString().slice(0, 10);
}

/**
 * Start of the candle that time t falls into, counting candles from the 9:15 IST open.
 * Ticks before 9:15 (pre-open) join the first candle; ticks after 15:30 (closing print) join the last one.
 */
export function bucketStart(t: number, tf: Timeframe) {
  const ist = t + IST_OFFSET;
  const daySec = ((ist % 86400) + 86400) % 86400;
  const dayStart = ist - daySec;
  const lastBucket = Math.floor((CLOSE_SEC - OPEN_SEC - 1) / (tf * 60));
  const n = Math.min(lastBucket, Math.max(0, Math.floor((daySec - OPEN_SEC) / (tf * 60))));
  return dayStart + OPEN_SEC + n * tf * 60 - IST_OFFSET;
}

/** Price ticks [UTC seconds, price] → candles. Volume is unknown for ticks. */
export function ticksToCandles(ticks: [number, number][], tf: Timeframe): Candle[] {
  const out: Candle[] = [];
  for (const [t, p] of [...ticks].sort((a, b) => a[0] - b[0])) {
    if (!Number.isFinite(p) || p <= 0) continue;
    const b = bucketStart(t, tf);
    const last = out[out.length - 1];
    if (last && last.t === b) {
      last.h = Math.max(last.h, p);
      last.l = Math.min(last.l, p);
      last.c = p;
    } else out.push({ t: b, o: p, h: p, l: p, c: p, v: null });
  }
  return out;
}

/** Small candles (e.g. NSE's 1-minute OHLC) → bigger candles. Volumes add up. */
export function resample(candles: Candle[], tf: Timeframe): Candle[] {
  const out: Candle[] = [];
  for (const k of [...candles].sort((a, b) => a.t - b.t)) {
    const b = bucketStart(k.t, tf);
    const last = out[out.length - 1];
    if (last && last.t === b) {
      last.h = Math.max(last.h, k.h);
      last.l = Math.min(last.l, k.l);
      last.c = k.c;
      last.v = last.v == null && k.v == null ? null : (last.v ?? 0) + (k.v ?? 0);
    } else out.push({ ...k, t: b });
  }
  return out;
}
