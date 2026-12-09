import "server-only";
import { ARCHIVE, nse, num } from "./nse";
import { istParts } from "./market-time";
import type { Bar } from "./indicators";
import type { HistoryInput } from "./outlook";

/**
 * Daily price history for the Prediction tab, from NSE's end-of-day archive files:
 *   - indices: content/indices/ind_close_all_DDMMYYYY.csv  (every NSE index's open/high/low/close for one day)
 *   - stocks:  products/content/sec_bhavdata_full_DDMMYYYY.csv (every stock's open/high/low/close for one day)
 *
 * Index files are small, so 60 sessions are read (enough for 50-day averages and MACD). Stock files are larger, so
 * 30 sessions (enough for 20-day averages, RSI and 20-day highs/lows). They are read once a day, newest first, in the
 * background through the same polite, rate-limited NSE client, so the dashboard keeps refreshing meanwhile. The
 * outlook uses whatever has loaded so far and says how much that is.
 *
 * Stock prices are adjusted for splits and bonuses: when NSE's PREV_CLOSE for a day differs from the previous file's
 * close, the older bars are scaled by that ratio.
 */
const INDEX_SESSIONS = Math.max(20, Number(process.env.HISTORY_INDEX_SESSIONS) || 60);
const STOCK_SESSIONS = Math.max(15, Number(process.env.HISTORY_STOCK_SESSIONS) || 30);

type StockDay = Map<string, { o: number; h: number; l: number; c: number; pc: number | null }>;
type IndexDay = Map<string, { o: number; h: number; l: number; c: number }>;
interface State {
  key: string;
  idxDays: { d: string; m: IndexDay }[];
  stkDays: { d: string; m: StockDay }[];
  tried: number;
  errors: string[];
  done: boolean;
  running: boolean;
  built?: { at: number; v: HistoryInput };
}

const g = globalThis as unknown as { __hist?: State };
const pad = (n: number) => String(n).padStart(2, "0");

function splitCsv(line: string) {
  // The archive files have no quoted commas in the columns used here.
  return line.split(",").map((v) => v.trim().replace(/^"|"$/g, ""));
}

function parseIndices(csv: string): IndexDay {
  const lines = csv.trim().split(/\r?\n/);
  const head = splitCsv(lines[0]).map((h) => h.toUpperCase());
  const col = (re: RegExp) => head.findIndex((h) => re.test(h));
  const N = col(/^INDEX NAME/), O = col(/^OPEN/), H = col(/^HIGH/), L = col(/^LOW/), C = col(/^CLOS/);
  const out: IndexDay = new Map();
  if (N < 0 || C < 0) return out;
  for (const line of lines.slice(1)) {
    const f = splitCsv(line);
    const c = num(f[C]);
    if (!c) continue;
    const o = num(f[O]) || c, h = num(f[H]) || Math.max(o, c), l = num(f[L]) || Math.min(o, c);
    out.set(f[N].toUpperCase(), { o, h, l, c });
  }
  return out;
}

function parseStocks(csv: string): StockDay {
  const lines = csv.trim().split(/\r?\n/);
  const head = splitCsv(lines[0]).map((h) => h.toUpperCase());
  const ix = (n: string) => head.indexOf(n);
  const [S, SER, O, H, L, C, PC] = [ix("SYMBOL"), ix("SERIES"), ix("OPEN_PRICE"), ix("HIGH_PRICE"), ix("LOW_PRICE"), ix("CLOSE_PRICE"), ix("PREV_CLOSE")];
  const out: StockDay = new Map();
  if (S < 0 || C < 0) return out;
  for (const line of lines.slice(1)) {
    const f = splitCsv(line);
    if (SER >= 0 && f[SER] !== "EQ" && f[SER] !== "BE") continue;
    const c = num(f[C]);
    if (!c) continue;
    const o = num(f[O]) || c;
    out.set(f[S], { o, h: num(f[H]) || Math.max(o, c), l: num(f[L]) || Math.min(o, c), c, pc: PC >= 0 ? num(f[PC]) : null });
  }
  return out;
}

async function load(st: State) {
  st.running = true;
  const t = istParts();
  const base = Date.UTC(t.year, t.month - 1, t.day);
  let failedInARow = 0;
  try {
    for (let back = 1; back <= 110; back++) {
      if (st.idxDays.length >= INDEX_SESSIONS && st.stkDays.length >= STOCK_SESSIONS) break;
      const day = new Date(base - back * 86_400_000);
      const wd = day.getUTCDay();
      if (wd === 0 || wd === 6) continue;
      st.tried++;
      const dd = `${pad(day.getUTCDate())}${pad(day.getUTCMonth() + 1)}${day.getUTCFullYear()}`;
      const iso = `${day.getUTCFullYear()}-${pad(day.getUTCMonth() + 1)}-${pad(day.getUTCDate())}`;
      let ok = false, holiday = false;
      if (st.idxDays.length < INDEX_SESSIONS) {
        try {
          const csv = await nse.text(`${ARCHIVE}/content/indices/ind_close_all_${dd}.csv`);
          if (csv) {
            const m = parseIndices(csv);
            if (m.size) { st.idxDays.push({ d: iso, m }); ok = true; }
          } else holiday = true;
        } catch (e) {
          st.errors.push(`indices ${iso}: ${(e as Error).message}`);
        }
      }
      if (st.stkDays.length < STOCK_SESSIONS && !holiday) {
        try {
          const csv = await nse.text(`${ARCHIVE}/products/content/sec_bhavdata_full_${dd}.csv`);
          if (csv) {
            const m = parseStocks(csv);
            if (m.size) { st.stkDays.push({ d: iso, m }); ok = true; }
          } else holiday = true;
        } catch (e) {
          st.errors.push(`stocks ${iso}: ${(e as Error).message}`);
        }
      }
      st.built = undefined;
      failedInARow = ok || holiday ? 0 : failedInARow + 1;
      // NSE's archive is unreachable from here: stop instead of trying 100 more days.
      if (failedInARow >= 4) break;
    }
  } finally {
    st.done = true;
    st.running = false;
    st.built = undefined;
  }
}

function assemble(st: State): HistoryInput {
  const indices: Record<string, Bar[]> = {};
  const idxOld = [...st.idxDays].sort((a, b) => a.d.localeCompare(b.d));
  for (const { d, m } of idxOld) for (const [name, v] of m) (indices[name] ??= []).push({ d, ...v });

  const stocks: Record<string, Bar[]> = {};
  const stkNew = [...st.stkDays].sort((a, b) => b.d.localeCompare(a.d)); // newest first, for split adjustment
  const factor = new Map<string, number>();
  const prevPc = new Map<string, number | null>();
  for (const { d, m } of stkNew) {
    for (const [s, v] of m) {
      let f = factor.get(s) ?? 1;
      // The newer day's PREV_CLOSE is NSE's adjusted close for this day. A gap > 3% means a split, bonus or similar.
      const pc = prevPc.get(s);
      if (pc && v.c && Math.abs(pc / v.c - 1) > 0.03) f *= pc / v.c;
      factor.set(s, f);
      prevPc.set(s, v.pc);
      (stocks[s] ??= []).push({ d, o: v.o * f, h: v.h * f, l: v.l * f, c: v.c * f });
    }
  }
  for (const k of Object.keys(stocks)) stocks[k].reverse();

  const ni = st.idxDays.length, ns = st.stkDays.length;
  const state = (n: number, want: number) => (n >= want ? "ok" : !st.done ? "loading" : n >= 20 ? "partial" : "unavailable") as HistoryInput["status"]["indices"];
  const status: HistoryInput["status"] = {
    indices: state(ni, INDEX_SESSIONS),
    stocks: state(ns, STOCK_SESSIONS),
    loaded: ni,
    target: INDEX_SESSIONS,
  };
  if (!st.done) status.note = `Loading daily price history from NSE's archive (${ni} of ${INDEX_SESSIONS} index sessions, ${ns} of ${STOCK_SESSIONS} stock sessions). The outlook firms up as it loads.`;
  else if (ni < 20) status.note = `NSE's daily price history could not be loaded (${st.errors[st.errors.length - 1] ?? "no files"}), so trend and momentum are missing and confidence is capped at Low.`;
  else if (ni < INDEX_SESSIONS || ns < STOCK_SESSIONS) status.note = `Only ${ni} index sessions and ${ns} stock sessions of history were available.`;
  // Map NSE's index names in the archive (e.g. "Nifty Bank") to the app's names ("NIFTY BANK").
  const byUpper: Record<string, Bar[]> = {};
  for (const [k, v] of Object.entries(indices)) byUpper[k.toUpperCase()] = v;
  return { indices: byUpper, stocks, status };
}

/** Current history (possibly still loading). Starts the day's load on first use. */
export function dailyHistory(): HistoryInput {
  const t = istParts();
  const key = `${t.year}-${t.month}-${t.day}`;
  let st = g.__hist;
  // Retry a failed load after 30 minutes; otherwise one load per day.
  const failedLongAgo = st?.done && st.idxDays.length < 20 && st.built && Date.now() - st.built.at > 30 * 60_000;
  if (!st || st.key !== key || failedLongAgo) {
    st = g.__hist = { key, idxDays: [], stkDays: [], tried: 0, errors: [], done: false, running: false };
  }
  if (!st.running && !st.done) void load(st);
  if (!st.built || (!st.done && Date.now() - st.built.at > 3000)) st.built = { at: Date.now(), v: assemble(st) };
  return st.built.v;
}

export function historyHealth() {
  const st = g.__hist;
  return st ? { day: st.key, indexSessions: st.idxDays.length, stockSessions: st.stkDays.length, tried: st.tried, done: st.done, lastErrors: st.errors.slice(-3) } : null;
}
