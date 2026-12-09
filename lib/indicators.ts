/**
 * Daily-bar technical indicators used by the Prediction tab. Plain arithmetic on closing prices;
 * every function returns null when there are not enough bars instead of guessing.
 */

/** One trading day. d = YYYY-MM-DD (IST). */
export interface Bar {
  d: string;
  o: number;
  h: number;
  l: number;
  c: number;
}

export function sma(v: number[], n: number, end = v.length): number | null {
  if (end < n || n <= 0) return null;
  let s = 0;
  for (let i = end - n; i < end; i++) s += v[i];
  return s / n;
}

/** Exponential moving average series, seeded with the simple average of the first n values. */
export function emaSeries(v: number[], n: number): (number | null)[] {
  const out: (number | null)[] = v.map(() => null);
  if (v.length < n) return out;
  const k = 2 / (n + 1);
  let e = sma(v, n, n)!;
  out[n - 1] = e;
  for (let i = n; i < v.length; i++) {
    e = v[i] * k + e * (1 - k);
    out[i] = e;
  }
  return out;
}

/** Wilder's RSI. */
export function rsi(c: number[], n = 14): number | null {
  if (c.length < n + 1) return null;
  let gain = 0, loss = 0;
  for (let i = 1; i <= n; i++) {
    const d = c[i] - c[i - 1];
    if (d > 0) gain += d; else loss -= d;
  }
  gain /= n; loss /= n;
  for (let i = n + 1; i < c.length; i++) {
    const d = c[i] - c[i - 1];
    gain = (gain * (n - 1) + Math.max(0, d)) / n;
    loss = (loss * (n - 1) + Math.max(0, -d)) / n;
  }
  if (loss === 0) return gain === 0 ? 50 : 100;
  return 100 - 100 / (1 + gain / loss);
}

/** MACD (12, 26, 9): the line, its signal line, and the histogram today and the previous day. */
export function macd(c: number[], fast = 12, slow = 26, sig = 9) {
  if (c.length < slow + sig) return null;
  const f = emaSeries(c, fast), s = emaSeries(c, slow);
  const line = c.map((_, i) => (f[i] != null && s[i] != null ? f[i]! - s[i]! : null));
  const valid = line.filter((x): x is number => x != null);
  const sg = emaSeries(valid, sig);
  const n = valid.length;
  if (sg[n - 1] == null || sg[n - 2] == null) return null;
  return {
    line: valid[n - 1],
    signal: sg[n - 1]!,
    hist: valid[n - 1] - sg[n - 1]!,
    prevHist: valid[n - 2] - sg[n - 2]!,
  };
}

/** Average true range (simple average of the last n true ranges). */
export function atr(b: Bar[], n = 14): number | null {
  if (b.length < n + 1) return null;
  let s = 0;
  for (let i = b.length - n; i < b.length; i++) {
    const p = b[i - 1].c;
    s += Math.max(b[i].h - b[i].l, Math.abs(b[i].h - p), Math.abs(b[i].l - p));
  }
  return s / n;
}

/** Standard deviation of daily % returns over the last n days. */
export function dailyVol(c: number[], n = 20): number | null {
  if (c.length < n + 1) return null;
  const r: number[] = [];
  for (let i = c.length - n; i < c.length; i++) r.push((c[i] / c[i - 1] - 1) * 100);
  const m = r.reduce((a, x) => a + x, 0) / r.length;
  return Math.sqrt(r.reduce((a, x) => a + (x - m) ** 2, 0) / (r.length - 1));
}

/** % change over the last n sessions. */
export function change(c: number[], n: number): number | null {
  if (c.length < n + 1) return null;
  return (c[c.length - 1] / c[c.length - 1 - n] - 1) * 100;
}

/** Highest high / lowest low of the n bars before the latest one (so a breakout today can be seen). */
export function priorRange(b: Bar[], n: number) {
  if (b.length < n + 1) return null;
  const w = b.slice(b.length - 1 - n, b.length - 1);
  return { high: Math.max(...w.map((x) => x.h)), low: Math.min(...w.map((x) => x.l)) };
}

/** Classic floor-trader pivots from one session's high, low and close. */
export function pivots(h: number, l: number, c: number) {
  const p = (h + l + c) / 3;
  return { p, r1: 2 * p - l, s1: 2 * p - h, r2: p + (h - l), s2: p - (h - l) };
}
