import { SECTIONS } from "./config";
import { marketState } from "./market-time";
import { classifyAll, rank } from "./signals";
import type { Deal, IndexRow, OptionInfo, Snapshot, Stock, StockSignal } from "./types";

/**
 * Generated sample data, used when NSE can't be reached (or DATA_MODE=sample).
 * Symbols are real NSE names so the screens look familiar; every number is made up,
 * and the app labels it SAMPLE everywhere it appears.
 */
const PRICES: Record<string, number> = {
  RELIANCE: 1480, HDFCBANK: 990, ICICIBANK: 1390, INFY: 1560, TCS: 3150, BHARTIARTL: 2080, ITC: 405, LT: 3950, SBIN: 960,
  AXISBANK: 1240, KOTAKBANK: 2120, HINDUNILVR: 2400, BAJFINANCE: 1020, "M&M": 3600, SUNPHARMA: 1780, HCLTECH: 1620,
  MARUTI: 16200, NTPC: 330, ULTRACEMCO: 11800, TITAN: 3850, POWERGRID: 285, ASIANPAINT: 2850, ONGC: 245, TATASTEEL: 172,
  ADANIPORTS: 1490, BAJAJFINSV: 2050, COALINDIA: 385, BEL: 410, JSWSTEEL: 1150, NESTLEIND: 1270, WIPRO: 255, GRASIM: 2850,
  TECHM: 1520, HINDALCO: 840, ETERNAL: 300, SBILIFE: 2020, TRENT: 4300, CIPLA: 1520, DRREDDY: 1260, HDFCLIFE: 760,
  SHRIRAMFIN: 820, "BAJAJ-AUTO": 9000, EICHERMOT: 7000, APOLLOHOSP: 7400, TATACONSUM: 1160, JIOFIN: 300, ADANIENT: 2400,
  INDIGO: 5800, MAXHEALTH: 1150, TMPV: 400, INDUSINDBK: 780, BANKBARODA: 280, PNB: 120, FEDERALBNK: 235, IDFCFIRSTB: 80,
  AUBANK: 850, CANBK: 140, CHOLAFIN: 1650, PFC: 400, RECLTD: 380, ICICIGI: 1950, MUTHOOTFIN: 3300, SBICARD: 880, LTIM: 5900,
  PERSISTENT: 6000, COFORGE: 1800, MPHASIS: 2900, OFSS: 8800, DIXON: 16000, POLYCAB: 7300, INDHOTEL: 760, HAL: 4700,
  BSE: 2600, CUMMINSIND: 4000, LUPIN: 2000, IDEA: 9, VOLTAS: 1380,
};
const MEMBERS: Record<string, string[]> = {
  "NIFTY 50": Object.keys(PRICES).slice(0, 50),
  "NIFTY BANK": ["HDFCBANK", "ICICIBANK", "SBIN", "KOTAKBANK", "AXISBANK", "INDUSINDBK", "BANKBARODA", "PNB", "FEDERALBNK", "IDFCFIRSTB", "AUBANK", "CANBK"],
  "NIFTY FINANCIAL SERVICES": ["HDFCBANK", "ICICIBANK", "SBIN", "KOTAKBANK", "AXISBANK", "BAJFINANCE", "BAJAJFINSV", "SHRIRAMFIN", "SBILIFE", "HDFCLIFE", "JIOFIN", "CHOLAFIN", "PFC", "RECLTD", "ICICIGI", "MUTHOOTFIN", "SBICARD", "BSE"],
  "NIFTY IT": ["TCS", "INFY", "HCLTECH", "WIPRO", "TECHM", "LTIM", "PERSISTENT", "COFORGE", "MPHASIS", "OFSS"],
  "NIFTY MIDCAP SELECT": ["DIXON", "POLYCAB", "INDHOTEL", "HAL", "BSE", "CUMMINSIND", "LUPIN", "IDEA", "VOLTAS", "FEDERALBNK", "IDFCFIRSTB", "AUBANK", "PERSISTENT", "COFORGE", "MPHASIS"],
};
const BASE: Record<string, number> = { "NIFTY 50": 25900, "NIFTY BANK": 58600, "NIFTY FINANCIAL SERVICES": 27400, "NIFTY IT": 36800, "NIFTY MIDCAP SELECT": 13400 };
const SHOCK: Record<string, number> = { "NIFTY BANK": 0.5, "NIFTY IT": -0.9, "NIFTY FINANCIAL SERVICES": 0.3, "NIFTY MIDCAP SELECT": 0.2 };

function rng(seed: number) {
  let s = seed;
  return () => {
    s |= 0; s = (s + 0x6d2b79f5) | 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function buildSample(note?: string): Snapshot {
  // A new sample "session" every 5 minutes so the screens move, deterministic within that window.
  const r = rng(Math.floor(Date.now() / 300_000));
  const g = () => { let u = 0; while (!u) u = r(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * r()); };
  const sectorOf: Record<string, string> = {};
  for (const [k, l] of Object.entries(MEMBERS)) for (const s of l) sectorOf[s] = k;
  const market = { ...marketState(), elapsedFrac: 1 };
  const stocks: Record<string, Stock> = {};
  Object.entries(PRICES).forEach(([s, prev], i) => {
    const pct = +(g() * 1.25 + 0.2 + (SHOCK[sectorOf[s]] ?? 0)).toFixed(2);
    const last = +(prev * (1 + pct / 100)).toFixed(2);
    const open = +(prev * (1 + (g() * 0.4) / 100)).toFixed(2);
    const high = +(Math.max(open, last) * (1 + (Math.abs(g()) * 0.45) / 100)).toFixed(2);
    const low = +(Math.min(open, last) * (1 - (Math.abs(g()) * 0.45) / 100)).toFixed(2);
    const ffmc = Math.round(1.2e6 / ((i % 50) + 3));
    const avgVal = ffmc * 0.0012;
    const relVol = Math.max(0.3, Math.exp(g() * 0.45) * (1 + Math.abs(pct) / 2.2));
    const val = +(avgVal * relVol).toFixed(1);
    const vol = Math.round((val * 1e7) / last);
    const avgVol = Math.round((avgVal * 1e7) / prev);
    const avgDel = +(30 + r() * 25).toFixed(1);
    const delToday = +(avgDel * (1 + (Math.abs(pct) > 1 ? 0.25 : 0) + g() * 0.12)).toFixed(1);
    const tilt = Math.max(-0.8, Math.min(0.8, pct / 3 + g() * 0.15));
    stocks[s] = {
      s, last, pct, open, high, low, prev, chg: +(last - prev).toFixed(2), vol, val, ffmc, avgVol, avgDel, delToday, delPrev: +(avgDel + g() * 5).toFixed(1),
      bq: Math.round(4e5 * (1 + tilt)), sq: Math.round(4e5 * (1 - tilt)),
      oiChgPct: i % 3 === 2 ? null : +(g() * 4 + (Math.abs(pct) > 1 ? 3 : 0) * (r() > 0.3 ? 1 : -1)).toFixed(1),
    };
  });
  const all = classifyAll(Object.values(stocks), 1);
  const by = new Map(all.map((s) => [s.s, s]));
  const sections: Record<string, StockSignal[]> = {};
  for (const [k, l] of Object.entries(MEMBERS)) sections[k] = l.map((s) => by.get(s)!);
  const indices: IndexRow[] = SECTIONS.map(({ name }) => {
    const l = sections[name], W = l.reduce((a, x) => a + (x.ffmc ?? 0), 0);
    const pct = l.reduce((a, x) => a + ((x.ffmc ?? 0) / W) * x.pct, 0), prev = BASE[name], last = prev * (1 + pct / 100);
    return { name, last: +last.toFixed(2), chg: +(last - prev).toFixed(2), pct: +pct.toFixed(2), prev, open: prev, high: Math.max(prev, last) * 1.002, low: Math.min(prev, last) * 0.997, adv: l.filter((x) => x.pct > 0).length, dec: l.filter((x) => x.pct < 0).length, unch: 0 };
  });
  for (const [k, b] of [["NIFTY NEXT 50", 68500], ["NIFTY MIDCAP 100", 60200], ["NIFTY SMALLCAP 100", 18100], ["NIFTY AUTO", 27100], ["NIFTY PHARMA", 22600], ["NIFTY FMCG", 55800], ["NIFTY METAL", 10300], ["NIFTY REALTY", 930], ["NIFTY ENERGY", 35600], ["NIFTY PSU BANK", 8100], ["NIFTY MEDIA", 1620], ["INDIA VIX", 11.6]] as const) {
    const pct = +(g() * 0.9 + 0.15).toFixed(2), adv = Math.round(r() * 30) + 5;
    indices.push({ name: k, last: +(b * (1 + pct / 100)).toFixed(2), chg: +((b * pct) / 100).toFixed(2), pct, prev: b, adv, dec: Math.max(0, 40 - adv), unch: 0 });
  }
  const pick = () => all[Math.floor(r() * all.length)];
  const deals: Deal[] = ([["Block", "Sample Fund A", "Buy"], ["Block", "Sample Fund A", "Sell"], ["Bulk", "Sample Trust B", "Buy"], ["Bulk", "Sample Capital C", "Sell"], ["Bulk", "Sample FPI D", "Buy"], ["Block", "Sample Insurer E", "Buy"]] as const).map(([type, client, side]) => {
    const x = pick();
    return { type, date: "Sample", s: x.s, client, side, qty: Math.round(2e8 / x.last / 10) * 10 * (1 + Math.floor(r() * 4)), price: x.last };
  });
  const oc: Record<string, OptionInfo> = {};
  for (const [k, step] of [["NIFTY 50", 50], ["NIFTY BANK", 100], ["NIFTY FINANCIAL SERVICES", 50], ["NIFTY MIDCAP SELECT", 25]] as const) {
    const spot = indices.find((i) => i.name === k)!.last;
    oc[k] = { expiry: "Sample", spot, pcr: +(0.75 + r() * 0.6).toFixed(2), maxCE: Math.ceil(spot / (step * 4)) * step * 4 + step * 4, maxPE: Math.floor(spot / (step * 4)) * step * 4 - step * 2 };
  }
  const fiiNet = Math.round(g() * 1500), diiNet = Math.round(-fiiNet * 0.8 + g() * 600);
  return {
    mode: "sample",
    generated: new Date().toISOString(),
    source: "Generated sample data: real NSE symbols, made-up numbers",
    status: {},
    market,
    indices,
    sections,
    universe: all,
    ...rank(all),
    fiidii: [
      { cat: "FII/FPI", date: "Sample", buy: 14000 + Math.max(0, fiiNet), sell: 14000 - Math.min(0, fiiNet), net: fiiNet },
      { cat: "DII", date: "Sample", buy: 12500 + Math.max(0, diiNet), sell: 12500 - Math.min(0, diiNet), net: diiNet },
    ],
    deals,
    oc,
    notes: note ? [note] : [],
  };
}
