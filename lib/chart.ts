import "server-only";
import { config } from "./config";
import { nse, nseChart, num } from "./nse";
import { marketState } from "./market-time";
import { peekSnapshot } from "./snapshot";
import { CLOSE_SEC, IST_OFFSET, OPEN_SEC, istDay, resample, ticksToCandles, type Candle, type ChartData, type ChartKind, type Timeframe } from "./candles";

/**
 * Intraday chart data from NSE's website, unofficial use of the same JSON its own charts load.
 *
 * Indices (no volume exists for an index):
 *   1. /api/NextApi/apiClient?functionName=getGraphChart&type=NIFTY%2050&flag=1D   → { data: { grapthData: [[ms, price], …] } }
 *   2. /api/chart-databyindex?index=NIFTY%2050&indices=true                         → { grapthData: [[ms, price], …] } (older endpoint)
 * Stocks:
 *   1. charting.nseindia.in /v1/charts/symbolHistoricalData (1-minute OHLC with volume; needs the symbol's token from
 *      /v1/exchanges/symbolsDynamic)
 *   2. /api/NextApi/apiClient/GetQuoteApi?functionName=getSymbolChartData&symbol=RELIANCE-EQ&days=1D → { grapthData: [[ms, price, flag], …] }
 *   3. /api/chart-databyindex?index=RELIANCEEQN (older endpoint)
 *
 * Endpoint names and field names follow open-source NSE clients (stock-nse-india 1.4). They have not been checked
 * against real NSE responses from this build. Every parser below is defensive and the source actually used is
 * reported in the response, and in /api/health.
 *
 * One fetch per symbol is cached and every timeframe is built from it, so switching 1m/5m/15m/30m costs nothing.
 */

type Raw = { candles1m?: Candle[]; ticks?: [number, number][]; source: string; prevClose: number | null };
type Entry = { at: number; raw?: Raw; err?: string; pending?: Promise<Raw> };

const g = globalThis as unknown as { __charts?: Map<string, Entry>; __chartTokens?: Map<string, string>; __chartStatus?: Record<string, string> };
const cache = (g.__charts ??= new Map());
const tokens = (g.__chartTokens ??= new Map());
const status = (g.__chartStatus ??= {});
const MAX_ENTRIES = 300;

export const chartHealth = () => ({ cachedCharts: cache.size, lastSources: status });

const ttlMs = () => (marketState().open ? Math.max(20, Math.min(config.cacheSeconds, 60)) : 10 * 60) * 1000;

/**
 * NSE's tick timestamps are often "IST written as if it were UTC" (09:15 reads as 09:15Z).
 * Real UTC for a session is 03:45–10:00Z, so a first tick at or after 08:30Z means the times are IST-shifted.
 */
function toUtcSeconds(times: number[]) {
  if (!times.length) return times;
  const secs = times.map((t) => (t > 1e12 ? Math.floor(t / 1000) : t));
  const first = Math.min(...secs);
  const minOfDay = ((first % 86400) + 86400) % 86400 / 60;
  const shifted = minOfDay >= 8.5 * 60 && minOfDay <= 16 * 60;
  return shifted ? secs.map((s) => s - IST_OFFSET) : secs;
}

/** Keep only the latest trading day, and only points inside 9:00–15:35 IST. */
function lastSession<T extends { t: number }>(rows: T[]) {
  if (!rows.length) return rows;
  const day = istDay(Math.max(...rows.map((r) => r.t)));
  return rows.filter((r) => {
    const d = ((r.t + IST_OFFSET) % 86400 + 86400) % 86400;
    return istDay(r.t) === day && d >= OPEN_SEC - 15 * 60 && d <= CLOSE_SEC + 5 * 60;
  });
}

function parseGraph(j: any): [number, number][] {
  const arr = j?.grapthData ?? j?.data?.grapthData ?? j?.graphData ?? j?.data?.graphData;
  if (!Array.isArray(arr)) throw new Error("no grapthData in response");
  const pts = arr
    .filter((p: any) => Array.isArray(p) && p.length >= 2 && String(p[2] ?? "").toUpperCase() !== "PO") // PO = pre-open
    .map((p: any) => [num(p[0]), num(p[1])] as const)
    .filter((p: readonly (number | null)[]): p is readonly [number, number] => p[0] != null && p[1] != null && p[1] > 0);
  if (!pts.length) throw new Error("empty grapthData");
  const ts = toUtcSeconds(pts.map((p: readonly [number, number]) => p[0]));
  const ticks = pts.map((p: readonly [number, number], i: number) => ({ t: ts[i], p: p[1] }));
  return lastSession(ticks).map((x) => [x.t, x.p]);
}

async function chartingToken(symbol: string) {
  const hit = tokens.get(symbol);
  if (hit) return hit;
  const j: any = await nseChart.json(`/v1/exchanges/symbolsDynamic?symbol=${encodeURIComponent(symbol)}&segment=`);
  const list: any[] = Array.isArray(j) ? j : Array.isArray(j?.data) ? j.data : [];
  const m =
    list.find((s) => String(s.symbol).toUpperCase() === `${symbol}-EQ`) ??
    list.find((s) => String(s.symbol).toUpperCase() === symbol) ??
    list[0];
  const tok = m?.scripcode ?? m?.scripCode ?? m?.token;
  if (tok == null) throw new Error("symbol not found on charting site");
  tokens.set(symbol, String(tok));
  return String(tok);
}

/** Today's date in India as DDMMYYYY (part of the newer chart token). */
function istDDMMYYYY() {
  const p = Object.fromEntries(new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Kolkata", day: "2-digit", month: "2-digit", year: "numeric" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
  return `${p.day}${p.month}${p.year}`;
}

async function stockOhlc(symbol: string): Promise<Candle[]> {
  const scrip = await chartingToken(symbol);
  const to = Math.floor(Date.now() / 1000);
  const from = to - 5 * 86400; // covers weekends: the last session is picked out below
  // After NSE's move to nseindia.in, some deployments answer an empty list for the plain token. Others want
  // base64("<scripcode>-<DDMMYYYY>"), and the interval in seconds (60) instead of minutes (1). Try each way.
  const tokens: string[] = [scrip, Buffer.from(`${scrip}-${istDDMMYYYY()}`).toString("base64")];
  let rows: any[] = [];
  const errs: string[] = [];
  outer: for (const interval of [60, 1]) {
    for (const token of tokens) {
      try {
        const j: any = await nseChart.json(
          `/v1/charts/symbolHistoricalData?fromDate=${from}&toDate=${to}&symbol=${encodeURIComponent(symbol + "-EQ")}&token=${encodeURIComponent(token)}&symbolType=Equity&chartType=I&timeInterval=${interval}`,
        );
        const r: any[] = Array.isArray(j?.data) ? j.data : Array.isArray(j) ? j : [];
        if (r.some((x) => num(x.time) != null && num(x.close) != null)) { rows = r; break outer; }
      } catch (e) {
        errs.push((e as Error).message);
      }
    }
  }
  const ok = rows.filter((r) => num(r.time) != null && num(r.close) != null);
  if (!ok.length) throw new Error(errs.length ? errs[0] : "no candles in response");
  const ts = toUtcSeconds(ok.map((r) => num(r.time)!));
  const candles = ok.map((r, i) => {
    const c = num(r.close)!;
    return { t: ts[i], o: num(r.open) ?? c, h: num(r.high) ?? c, l: num(r.low) ?? c, c, v: num(r.volume) };
  });
  return lastSession(candles);
}

async function fetchRaw(kind: ChartKind, symbol: string, prevClose: number | null): Promise<Raw> {
  const tries: [string, () => Promise<Omit<Raw, "source" | "prevClose">>][] =
    kind === "index"
      ? [
          ["NSE getGraphChart", async () => ({ ticks: parseGraph(await nse.json(`/api/NextApi/apiClient?functionName=getGraphChart&type=${encodeURIComponent(symbol)}&flag=1D`)) })],
          ["NSE chart-databyindex", async () => ({ ticks: parseGraph(await nse.json(`/api/chart-databyindex?index=${encodeURIComponent(symbol)}&indices=true`)) })],
        ]
      : [
          ["NSE charting (1-min OHLC)", async () => ({ candles1m: await stockOhlc(symbol) })],
          ["NSE getSymbolChartData", async () => ({ ticks: parseGraph(await nse.json(`/api/NextApi/apiClient/GetQuoteApi?functionName=getSymbolChartData&symbol=${encodeURIComponent(symbol + "-EQ")}&days=1D`)) })],
          ["NSE chart-databyindex", async () => ({ ticks: parseGraph(await nse.json(`/api/chart-databyindex?index=${encodeURIComponent(symbol + "EQN")}`)) })],
        ];
  const errs: string[] = [];
  for (const [name, fn] of tries) {
    try {
      const r = await fn();
      status[kind] = `ok via ${name} (${new Date().toISOString()})`;
      return { ...r, source: name, prevClose };
    } catch (e) {
      errs.push(`${name}: ${(e as Error).message}`);
    }
  }
  status[kind] = `failed: ${errs.join("; ")}`;
  throw new Error(errs.join("; "));
}

async function getRaw(kind: ChartKind, symbol: string, prevClose: number | null) {
  const key = `${kind}:${symbol}`;
  let e = cache.get(key);
  if (e?.raw && Date.now() - e.at < ttlMs()) return { raw: e.raw, stale: false };
  if (e?.err && !e.raw && Date.now() - e.at < 30_000) throw new Error(e.err); // don't hammer NSE after a failure
  if (!e) {
    if (cache.size >= MAX_ENTRIES) cache.delete(cache.keys().next().value!);
    e = { at: 0 };
    cache.set(key, e);
  }
  const entry = e;
  entry.pending ??= fetchRaw(kind, symbol, prevClose)
    .then((raw) => {
      entry.raw = raw;
      entry.err = undefined;
      entry.at = Date.now();
      return raw;
    })
    .catch((err) => {
      entry.err = (err as Error).message;
      entry.at = Date.now();
      throw err;
    })
    .finally(() => {
      entry.pending = undefined;
    });
  if (entry.raw) {
    // Stale-while-revalidate: answer now with the previous fetch.
    entry.pending.catch(() => undefined);
    return { raw: entry.raw, stale: false };
  }
  try {
    return { raw: await entry.pending, stale: false };
  } catch (err) {
    if (entry.raw) return { raw: entry.raw, stale: true };
    throw err;
  }
}

/* ---------- sample candles ---------- */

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

/** The session to draw sample candles for: today up to now if the market is open or has closed today, else the last weekday. */
function sampleSession() {
  const nowSec = Math.floor(Date.now() / 1000);
  let ist = nowSec + IST_OFFSET;
  let daySec = ist % 86400;
  let dayStart = ist - daySec;
  const wd = () => new Date(dayStart * 1000).getUTCDay();
  if (wd() === 0 || wd() === 6 || daySec < OPEN_SEC) {
    do dayStart -= 86400; while (wd() === 0 || wd() === 6);
    daySec = 86400;
  }
  const end = Math.min(daySec, CLOSE_SEC);
  return { start: dayStart + OPEN_SEC - IST_OFFSET, minutes: Math.max(1, Math.floor((end - OPEN_SEC) / 60)) };
}

function sampleCandles(kind: ChartKind, symbol: string, ref: { prev?: number | null; open?: number | null; last?: number | null; high?: number | null; low?: number | null }) {
  const { start, minutes } = sampleSession();
  const r = rng(hash(symbol + istDay(start)));
  const prev = ref.prev ?? ref.last ?? (kind === "index" ? 20000 + (hash(symbol) % 40000) : 100 + (hash(symbol) % 3000));
  const open = ref.open ?? prev * (1 + (r() - 0.5) * 0.008);
  const last = ref.last ?? prev * (1 + (r() - 0.48) * 0.03);
  const vol = kind === "index" ? 0.0006 : 0.0011;
  // Random walk, then bent into a bridge so it starts at open and ends at last.
  const walk = [0];
  for (let i = 1; i <= minutes; i++) walk.push(walk[i - 1] + (r() - 0.5) * 2 * vol);
  const path = walk.map((w, i) => open * Math.exp(w - (walk[minutes] - Math.log(last / open)) * (i / minutes)));
  // Fit inside the day's real range when we know it.
  if (ref.high != null && ref.low != null && ref.high > ref.low) {
    const lo = Math.min(...path), hi = Math.max(...path);
    if (hi > lo) for (let i = 0; i < path.length; i++) path[i] = ref.low + ((path[i] - lo) / (hi - lo)) * (ref.high - ref.low);
  }
  const baseVol = 2000 + (hash(symbol) % 20000);
  const out: Candle[] = [];
  for (let i = 0; i < minutes; i++) {
    const o = path[i], c = path[i + 1];
    const wig = Math.abs(c - o) * r() + o * vol * 0.3 * r();
    const u = i / Math.max(1, minutes - 1);
    const shape = 0.5 + 2.2 * (u - 0.5) ** 2 * 4; // heavier at open and close, like real sessions
    out.push({ t: start + i * 60, o, h: Math.max(o, c) + wig * r(), l: Math.min(o, c) - wig * r(), c, v: kind === "index" ? null : Math.round(baseVol * shape * (0.5 + r())) });
  }
  return { candles: out, prevClose: prev };
}

/* ---------- public ---------- */

export class NotFound extends Error {}

export async function getChart(kind: ChartKind, symbol: string, tf: Timeframe): Promise<ChartData> {
  const snap = peekSnapshot();
  const row = kind === "index" ? snap?.indices.find((i) => i.name === symbol) : snap?.universe.find((s) => s.s === symbol) ?? Object.values(snap?.sections ?? {}).flat().find((s) => s.s === symbol);
  const prevClose = row?.prev ?? null;
  const generated = new Date().toISOString();
  const sample = (why: string): ChartData => {
    const s = sampleCandles(kind, symbol, row ?? {});
    const candles = resample(s.candles, tf);
    return {
      symbol, kind, tf, mode: "sample", generated, source: "Generated sample candles", day: candles.length ? istDay(candles[0].t) : null,
      note: `Sample candles, not real prices. ${why}`, prevClose: s.prevClose, hasVolume: kind === "stock", candles,
    };
  };

  if (config.dataMode === "sample") return sample("DATA_MODE is set to sample.");
  try {
    const { raw, stale } = await getRaw(kind, symbol, prevClose);
    const candles = raw.candles1m ? resample(raw.candles1m, tf) : ticksToCandles(raw.ticks ?? [], tf);
    const hasVolume = candles.some((c) => c.v != null && c.v > 0);
    const notes: string[] = [];
    if (stale) notes.push("Latest refresh failed; showing the last chart NSE returned.");
    if (kind === "stock" && !hasVolume) notes.push("Volume isn't in this NSE feed, so volume bars are hidden.");
    if (!marketState().open && candles.length) notes.push("Market closed: showing the last session.");
    return {
      symbol, kind, tf, mode: stale ? "stale" : "live", generated, source: raw.source, day: candles.length ? istDay(candles[0].t) : null,
      note: notes.join(" ") || undefined, prevClose: raw.prevClose ?? prevClose, hasVolume, candles,
    };
  } catch (e) {
    if (config.dataMode === "live") throw e;
    // NSE is answering but knows no such stock: say so instead of drawing made-up candles for a typo.
    if (!row && snap?.mode === "live") throw new NotFound(`NSE has no intraday chart for ${symbol}. Check the symbol.`);
    return sample(`NSE chart data could not be fetched (${(e as Error).message.slice(0, 160)}).`);
  }
}
