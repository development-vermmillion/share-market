import "server-only";
import { config, SECTIONS } from "./config";
import { nse, num } from "./nse";
import { history } from "./bhav";
import { istParts, marketState } from "./market-time";
import { classifyAll, rank } from "./signals";
import type { Deal, FiiDii, IndexRow, OptionInfo, Snapshot, Stock, StockSignal } from "./types";

function toStocks(rows: any[]): Stock[] {
  const out: Stock[] = [];
  for (const r of rows ?? []) {
    if (!r?.symbol || r.priority === 1 || r.symbol === r.index) continue;
    const last = num(r.lastPrice), pct = num(r.pChange);
    if (last == null || pct == null) continue;
    const val = num(r.totalTradedValue);
    out.push({
      s: String(r.symbol),
      last,
      pct,
      chg: num(r.change) ?? 0,
      open: num(r.open) ?? last,
      high: num(r.dayHigh) ?? last,
      low: num(r.dayLow) ?? last,
      prev: num(r.previousClose) ?? last,
      vol: num(r.totalTradedVolume) ?? 0,
      val: val ? +(val / 1e7).toFixed(2) : 0,
      ffmc: num(r.ffmc),
    });
  }
  return out;
}

async function optionChain(sym: string): Promise<OptionInfo> {
  let d: any = null;
  let v3Exp: string | undefined;
  try {
    d = await nse.json(`/api/option-chain-indices?symbol=${sym}`);
  } catch {
    /* try the newer endpoint below */
  }
  if (!d?.records?.data?.length) {
    const info: any = await nse.json(`/api/option-chain-contract-info?symbol=${sym}`);
    v3Exp = info?.expiryDates?.[0];
    if (!v3Exp) throw new Error("no option expiry found");
    d = await nse.json(`/api/option-chain-v3?type=Indices&symbol=${sym}&expiry=${encodeURIComponent(v3Exp)}`);
  }
  const rec = d?.records;
  if (!rec?.data?.length) throw new Error("option chain is empty");
  const exp: string | undefined = rec.expiryDates?.[0] ?? v3Exp;
  const rows = (rec.data as any[]).filter((x) => !exp || !x.expiryDate || x.expiryDate === exp);
  let tc = 0, tp = 0, mc = -1, mp = -1, maxCE: number | null = null, maxPE: number | null = null;
  for (const x of rows) {
    const c = num(x.CE?.openInterest) ?? 0, p = num(x.PE?.openInterest) ?? 0;
    tc += c; tp += p;
    if (c > mc) { mc = c; maxCE = num(x.strikePrice); }
    if (p > mp) { mp = p; maxPE = num(x.strikePrice); }
  }
  return { expiry: exp ?? "", spot: num(rec.underlyingValue), pcr: tc ? +(tp / tc).toFixed(2) : null, maxCE, maxPE };
}

/** Per-stock detail cache: order book, today's delivery %, futures OI change. */
const detail = new Map<string, { at: number; bq: number | null; sq: number | null; del: number | null; delPrev: number | null; oi: number | null }>();

const MONTHS = ["JAN", "FEB", "MAR", "APR", "MAY", "JUN", "JUL", "AUG", "SEP", "OCT", "NOV", "DEC"];
/** "06-Dec-2026 15:30:00" or "06-DEC-2026 EOD" -> "2026-12-06"; null if it doesn't look like an NSE date. */
// Stock list of an index. NSE's rebuilt site serves it from /api/NextApi (rows sit at data.data); the old
// /api/equity-stockIndices is kept as a fallback. Returns { rows, timestamp }.
async function indexRows(name: string): Promise<{ rows: any[]; timestamp?: string }> {
  const enc = encodeURIComponent(name);
  try {
    const d: any = await nse.json(`/api/NextApi/apiClient/marketWatchApi?functionName=getIndicesData&symbol=${enc}`);
    const inner = d?.data;
    const rows = Array.isArray(inner?.data) ? inner.data : Array.isArray(inner) ? inner : [];
    if (!rows.length) throw new Error("empty response");
    return { rows, timestamp: inner?.timestamp };
  } catch (e) {
    try {
      const d: any = await nse.json(`/api/equity-stockIndices?index=${enc}`);
      return { rows: d.data ?? [], timestamp: d?.timestamp };
    } catch { throw e; }
  }
}
function parseNseDate(v: unknown): string | null {
  const m = /^(\d{1,2})-([A-Za-z]{3})-(\d{4})/.exec(String(v ?? "").trim());
  const mi = m ? MONTHS.indexOf(m[2].toUpperCase()) : -1;
  return m && mi >= 0 ? `${m[3]}-${String(mi + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}` : null;
}
function todayIst() {
  const t = istParts();
  return `${t.year}-${String(t.month).padStart(2, "0")}-${String(t.day).padStart(2, "0")}`;
}

async function stockDetail(sym: string) {
  const hit = detail.get(sym);
  if (hit && Date.now() - hit.at < 180_000) return hit;
  const d = { at: Date.now(), bq: null as number | null, sq: null as number | null, del: null as number | null, delPrev: null as number | null, oi: null as number | null };
  try {
    const q: any = await nse.json(`/api/quote-equity?symbol=${encodeURIComponent(sym)}&section=trade_info`);
    d.bq = num(q?.marketDeptOrderBook?.totalBuyQuantity);
    d.sq = num(q?.marketDeptOrderBook?.totalSellQuantity);
    // NSE computes delivery after the close; during the day this field still holds the last session's figure.
    const delDate = parseNseDate(q?.securityWiseDP?.secWiseDelPosDate);
    const delPct = num(q?.securityWiseDP?.deliveryToTradedQuantity);
    if (delDate && delDate === todayIst()) d.del = delPct;
    else d.delPrev = delPct;
  } catch { /* optional */ }
  try {
    const f: any = await nse.json(`/api/quote-derivative?symbol=${encodeURIComponent(sym)}`);
    const fut = (f?.stocks ?? []).find((x: any) => /futures/i.test(x?.metadata?.instrumentType ?? ""));
    d.oi = num(fut?.marketDeptOrderBook?.tradeInfo?.pchangeinOpenInterest);
  } catch { /* not every stock trades in F&O */ }
  detail.set(sym, d);
  return d;
}

export async function buildLive(): Promise<Snapshot> {
  const status: Record<string, string> = {};
  const step = async (key: string, fn: () => Promise<void>) => {
    try {
      await fn();
      status[key] = "ok";
    } catch (e) {
      status[key] = `failed: ${(e as Error).message?.slice(0, 100) || "error"}`;
    }
  };
  let market = marketState();
  let dataDate: string | null = null;
  const indices: IndexRow[] = [];
  const raw: Record<string, Stock[]> = {};
  let universe: Stock[] = [];
  const fiidii: FiiDii[] = [];
  const deals: Deal[] = [];
  const oc: Record<string, OptionInfo> = {};

  await step("Index levels", async () => {
    // NSE's rebuilt site serves index levels from /api/NextApi; the old /api/allIndices is kept as a fallback.
    let d: any;
    try {
      d = await nse.json("/api/NextApi/apiClient?functionName=getIndexData&&type=All");
    } catch (e) {
      try { d = await nse.json("/api/allIndices"); } catch { throw e; }
    }
    for (const r of d.data ?? []) {
      const alias: Record<string, string> = { "NIFTY FIN SERVICE": "NIFTY FINANCIAL SERVICES", "NIFTY MID SELECT": "NIFTY MIDCAP SELECT" };
      const name0 = r.indexName ?? r.index;
      const name = alias[name0] ?? name0;
      const last = num(r.last) ?? 0, prev = num(r.previousClose);
      indices.push({
        name, last, chg: num(r.variation) ?? (prev != null ? +(last - prev).toFixed(2) : 0),
        pct: num(r.percChange ?? r.percentChange) ?? 0,
        open: num(r.open), high: num(r.high), low: num(r.low), prev,
        adv: num(r.advances), dec: num(r.declines), unch: num(r.unchanged),
      });
    }
  });
  await step(`Stock universe (${config.universe})`, async () => {
    const d = await indexRows(config.universe);
    universe = toStocks(d.rows);
    dataDate = parseNseDate(d?.timestamp);
  });
  // On an exchange holiday the clock says "Open" but NSE still shows the last session's full-day volume,
  // which would look like 3-10x normal volume. If the data isn't from today, treat the market as closed.
  if (market.open && dataDate && dataDate !== todayIst()) {
    market = { open: false, phase: "Closed (no trading today)", elapsedFrac: 1 };
  }
  // Fail fast when NSE is unreachable from this server, instead of timing out on every call.
  if (!universe.length && !indices.length) throw new Error(status["Index levels"]?.replace(/^failed: /, "") || "NSE could not be reached");
  for (const sec of SECTIONS) {
    await step(sec.short, async () => {
      raw[sec.name] = toStocks((await indexRows(sec.name)).rows);
    });
  }
  if (!universe.length) {
    const seen = new Map<string, Stock>();
    Object.values(raw).flat().forEach((s) => seen.set(s.s, s));
    universe = [...seen.values()];
  }
  if (!universe.length && !indices.length) throw new Error("NSE could not be reached");

  const hist = await history();
  status["Usual volume and delivery (bhavcopy)"] = hist.status;
  const withHist = (s: Stock): Stock => {
    const h = hist.map.get(s.s);
    return h ? { ...s, avgVol: h.avgVol, avgDel: h.avgDel, delPrev: h.delPrev } : s;
  };
  universe = universe.map(withHist);

  await step("FII and DII flows", async () => {
    const d: any = await nse.json("/api/fiidiiTradeReact");
    for (const r of d ?? []) fiidii.push({ cat: r.category, date: r.date, buy: num(r.buyValue) ?? 0, sell: num(r.sellValue) ?? 0, net: num(r.netValue) ?? 0 });
  });
  await step("Bulk and block deals", async () => {
    const d: any = await nse.json("/api/snapshot-capital-market-largedeal");
    for (const [key, type] of [["BULK_DEALS_DATA", "Bulk"], ["BLOCK_DEALS_DATA", "Block"]] as const) {
      for (const r of d?.[key] ?? []) {
        deals.push({ type, date: r.date ?? "", s: r.symbol ?? "", client: r.clientName ?? "", side: /^s/i.test(r.buySell ?? "") ? "Sell" : "Buy", qty: num(r.qty) ?? 0, price: num(r.watp) ?? 0 });
      }
    }
  });
  for (const sec of SECTIONS) {
    if (!sec.oc) continue;
    await step(`Options ${sec.oc}`, async () => {
      oc[sec.name] = await optionChain(sec.oc!);
    });
  }

  // First pass, then detailed checks on the strongest candidates each side.
  let scored = classifyAll(universe, market.elapsedFrac, market.open);
  if (config.detailStocks > 0) {
    const half = Math.ceil(config.detailStocks / 2);
    const sorted = [...scored].sort((a, b) => b.sig.score - a.sig.score);
    const picks = [...new Set([...sorted.slice(0, half), ...sorted.slice(-half)].map((x) => x.s))];
    let ok = 0;
    const extra = new Map<string, Partial<Stock>>();
    for (const sym of picks) {
      const d = await stockDetail(sym);
      if (d.bq != null || d.del != null || d.delPrev != null || d.oi != null) ok++;
      extra.set(sym, { bq: d.bq, sq: d.sq, delToday: d.del, oiChgPct: d.oi, ...(d.delPrev != null ? { delPrev: d.delPrev } : {}) });
    }
    status["Order book, delivery and futures OI"] = ok ? `ok (${ok} of ${picks.length})` : "failed";
    universe = universe.map((s) => ({ ...s, ...(extra.get(s.s) ?? {}) }));
    scored = classifyAll(universe, market.elapsedFrac, market.open);
  }
  const bySym = new Map(scored.map((s) => [s.s, s]));
  const sections: Record<string, StockSignal[]> = {};
  for (const [k, list] of Object.entries(raw)) {
    const cls = classifyAll(list.map(withHist), market.elapsedFrac, market.open);
    sections[k] = cls.map((s) => bySym.get(s.s) ?? s);
  }
  return {
    mode: "live",
    generated: new Date().toISOString(),
    source: "NSE website data (unofficial, can lag by a few seconds to minutes)",
    status,
    market,
    indices,
    sections,
    universe: scored,
    ...rank(scored),
    fiidii,
    deals,
    oc,
    notes: [],
  };
}
