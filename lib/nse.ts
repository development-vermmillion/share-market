import "server-only";
import { config } from "./config";

/**
 * Minimal client for the public JSON that nseindia.com's own pages use.
 * NSE wants a browser-like request with the cookies it sets on its home page,
 * and it rate-limits aggressively, so requests are serialised with a gap and
 * the cookie session is refreshed on 401/403 or every 20 minutes.
 * This is unofficial use of a public website; NSE can change or block it at any time.
 */
const BASE = process.env.NSE_BASE_URL || "https://www.nseindia.com";
/** NSE's chart site (OHLC candles with volume). It sets its own cookies. */
const CHART_BASE = process.env.NSE_CHART_URL || "https://charting.nseindia.com";
export const ARCHIVE = process.env.NSE_ARCHIVE_URL || "https://nsearchives.nseindia.com";
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

class NseClient {
  constructor(
    private base: string,
    private warmPaths: string[],
    private referer: string,
  ) {}
  private cookies = new Map<string, string>();
  private warmedAt = 0;
  private queue: Promise<unknown> = Promise.resolve();
  private last = 0;

  private headers(accept = "application/json, text/plain, */*") {
    const h: Record<string, string> = {
      "User-Agent": UA,
      Accept: accept,
      "Accept-Language": "en-IN,en;q=0.9",
      Referer: this.referer,
    };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    return h;
  }

  private keepCookies(res: Response) {
    const list = typeof res.headers.getSetCookie === "function" ? res.headers.getSetCookie() : [];
    for (const c of list) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }

  private async raw(url: string, accept?: string) {
    const wait = this.last + config.requestGapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    const res = await fetch(url, { headers: this.headers(accept), signal: AbortSignal.timeout(15000), cache: "no-store" });
    this.keepCookies(res);
    return res;
  }

  private async warm() {
    this.cookies.clear();
    for (const p of this.warmPaths) {
      try {
        const r = await this.raw(this.base + p, "text/html,application/xhtml+xml");
        await r.arrayBuffer();
      } catch {
        /* keep going: the API call will report the failure */
      }
    }
    this.warmedAt = Date.now();
  }

  /** Serialise every request through one queue so the gap is respected across callers. */
  private run<T>(fn: () => Promise<T>): Promise<T> {
    const p = this.queue.then(fn, fn);
    this.queue = p.catch(() => undefined);
    return p;
  }

  json<T = any>(path: string): Promise<T> {
    return this.run(async () => {
      if (!this.warmedAt || Date.now() - this.warmedAt > 20 * 60_000) await this.warm();
      for (let attempt = 0; attempt < 2; attempt++) {
        const res = await this.raw(this.base + path);
        if (res.ok) {
          const text = await res.text();
          try {
            return JSON.parse(text) as T;
          } catch {
            if (attempt) throw new Error("NSE returned a page instead of data");
          }
        } else if (attempt || ![401, 403].includes(res.status)) {
          throw new Error(`HTTP ${res.status}`);
        }
        await this.warm();
      }
      throw new Error("NSE request failed");
    });
  }

  /** Plain file from NSE's archive host (bhavcopy CSV). Returns null on 404 (holiday). */
  text(url: string): Promise<string | null> {
    return this.run(async () => {
      if (!this.warmedAt) await this.warm();
      const res = await this.raw(url, "text/csv,*/*");
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return res.text();
    });
  }
}

const g = globalThis as unknown as { __nse?: NseClient; __nseChart?: NseClient };
export const nse = (g.__nse ??= new NseClient(BASE, ["/", "/market-data/live-equity-market"], `${BASE}/market-data/live-equity-market`));
export const nseChart = (g.__nseChart ??= new NseClient(CHART_BASE, ["/"], `${CHART_BASE}/`));

export const num = (v: unknown): number | null => {
  if (v == null || v === "" || v === "-") return null;
  const n = Number(String(v).replace(/,/g, ""));
  return Number.isFinite(n) ? n : null;
};
