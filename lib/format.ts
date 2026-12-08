export const inr = (v: number | null | undefined, d = 2) =>
  v == null || !Number.isFinite(v) ? "–" : v.toLocaleString("en-IN", { minimumFractionDigits: d, maximumFractionDigits: d });

export const pct = (v: number | null | undefined, d = 2) =>
  v == null || !Number.isFinite(v) ? "–" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toFixed(d)}%`;

export const signed = (v: number | null | undefined, d = 2) =>
  v == null || !Number.isFinite(v) ? "–" : `${v >= 0 ? "+" : "−"}${Math.abs(v).toLocaleString("en-IN", { maximumFractionDigits: d, minimumFractionDigits: d })}`;

export const crore = (v: number | null | undefined) => (v == null || !Number.isFinite(v) ? "–" : `₹${inr(Math.abs(v), 0)} cr`);

export const shortIndex = (n: string) =>
  n
    .replace("NIFTY FINANCIAL SERVICES", "Fin Nifty")
    .replace("NIFTY BANK", "Bank Nifty")
    .replace("NIFTY MIDCAP SELECT", "Midcap Select")
    .replace("INDIA VIX", "India VIX")
    .replace(/^NIFTY (.*)$/, (_, r: string) => "Nifty " + r.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\bIt\b/, "IT").replace(/\bPsu\b/, "PSU").replace(/\bFmcg\b/, "FMCG"));

export const timeIST = (iso: string) =>
  new Date(iso).toLocaleTimeString("en-IN", { timeZone: "Asia/Kolkata", hour: "numeric", minute: "2-digit" });

/** Link to the chart page for an index or a stock. */
export const chartHref = (kind: "index" | "stock", symbol: string) => `/charts?${kind === "index" ? "i" : "s"}=${encodeURIComponent(symbol)}`;
