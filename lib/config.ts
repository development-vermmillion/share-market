const int = (v: string | undefined, d: number, min: number) => {
  const n = parseInt(v ?? "", 10);
  return Number.isFinite(n) ? Math.max(min, n) : d;
};

export const config = {
  dataMode: (["auto", "live", "sample"].includes(process.env.DATA_MODE ?? "") ? process.env.DATA_MODE : "auto") as
    | "auto"
    | "live"
    | "sample",
  cacheSeconds: int(process.env.NSE_CACHE_SECONDS, 60, 20),
  detailStocks: int(process.env.NSE_DETAIL_STOCKS, 24, 0),
  requestGapMs: int(process.env.NSE_REQUEST_GAP_MS, 350, 100),
  universe: process.env.NSE_UNIVERSE || "NIFTY 200",
  /** "4" forces IPv4 only (fixes networks whose IPv6 route is broken). "auto" tries the normal way first, then IPv4. */
  ipFamily: (process.env.NSE_IP_FAMILY === "4" ? "4" : "auto") as "auto" | "4",
  /** How to talk to NSE: "auto" tries Node first and falls back to the curl program if the connection is refused or reset. */
  transport: (["auto", "node", "curl"].includes(process.env.NSE_TRANSPORT ?? "") ? process.env.NSE_TRANSPORT : "auto") as "auto" | "node" | "curl",
};

/** Indices that get their own analysis tab, and their option-chain symbols. */
export const SECTIONS: { name: string; short: string; oc?: string }[] = [
  { name: "NIFTY 50", short: "Nifty 50", oc: "NIFTY" },
  { name: "NIFTY BANK", short: "Bank Nifty", oc: "BANKNIFTY" },
  { name: "NIFTY FINANCIAL SERVICES", short: "Fin Nifty", oc: "FINNIFTY" },
  { name: "NIFTY IT", short: "Nifty IT" },
  { name: "NIFTY MIDCAP SELECT", short: "Midcap Select", oc: "MIDCPNIFTY" },
];
