export type Side = "buy" | "sell" | "neutral";
export type Confidence = "High" | "Medium" | "Low";

/** One stock as read from NSE (or sample data). Prices in ₹, val in ₹ crore. */
export interface Stock {
  s: string;
  last: number;
  chg: number;
  pct: number;
  open: number;
  high: number;
  low: number;
  prev: number;
  vol: number;
  val: number;
  ffmc?: number | null;
  /** Average daily traded quantity over recent sessions (from NSE bhavcopy). */
  avgVol?: number | null;
  /** Average delivery % over recent sessions. */
  avgDel?: number | null;
  /** Today's delivery % (NSE quote, intraday). */
  delToday?: number | null;
  /** Last session's delivery % (bhavcopy). */
  delPrev?: number | null;
  /** Pending buy and sell quantity in the order book. */
  bq?: number | null;
  sq?: number | null;
  /** Near-month futures open-interest change, %. */
  oiChgPct?: number | null;
}

export interface Signal {
  side: Side;
  label: string;
  confidence: Confidence;
  score: number;
  relVol: number | null;
  volBasis: "average" | "peers";
  rangePos: number;
  reasons: string[];
  oiLabel?: string;
}

export interface StockSignal extends Stock {
  sig: Signal;
}

export interface IndexRow {
  name: string;
  last: number;
  chg: number;
  pct: number;
  open?: number | null;
  high?: number | null;
  low?: number | null;
  prev?: number | null;
  adv?: number | null;
  dec?: number | null;
  unch?: number | null;
}

export interface FiiDii {
  cat: string;
  date: string;
  buy: number;
  sell: number;
  net: number;
}

export interface Deal {
  type: "Bulk" | "Block";
  date: string;
  s: string;
  client: string;
  side: "Buy" | "Sell";
  qty: number;
  price: number;
}

export interface OptionInfo {
  expiry: string;
  spot: number | null;
  pcr: number | null;
  maxCE: number | null;
  maxPE: number | null;
}

export type DataMode = "live" | "stale" | "sample";

export interface Snapshot {
  mode: DataMode;
  generated: string;
  source: string;
  status: Record<string, string>;
  market: { open: boolean; phase: string; elapsedFrac: number };
  indices: IndexRow[];
  sections: Record<string, StockSignal[]>;
  universe: StockSignal[];
  buying: StockSignal[];
  selling: StockSignal[];
  top3Buy: StockSignal[];
  top3Sell: StockSignal[];
  fiidii: FiiDii[];
  deals: Deal[];
  oc: Record<string, OptionInfo>;
  notes: string[];
}
