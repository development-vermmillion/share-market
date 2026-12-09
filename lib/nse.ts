import "server-only";
import http from "node:http";
import https from "node:https";
import zlib from "node:zlib";
import { execFile } from "node:child_process";
import { config } from "./config";

/**
 * Minimal client for the public JSON that nseindia.com's own pages use.
 * NSE wants a browser-like request with the cookies it sets on its home page,
 * and it rate-limits aggressively, so requests are serialised with a gap and
 * the cookie session is refreshed on 401/403 or every 20 minutes.
 * This is unofficial use of a public website; NSE can change or block it at any time.
 */
// NSE moved its website and chart site from nseindia.com to nseindia.in (the old addresses answer HTTP 301).
// The bhavcopy archive host is still on nseindia.com.
const BASE = process.env.NSE_BASE_URL || "https://www.nseindia.in";
/** NSE's chart site (OHLC candles with volume). It sets its own cookies. */
const CHART_BASE = process.env.NSE_CHART_URL || "https://charting.nseindia.in";
export const ARCHIVE = process.env.NSE_ARCHIVE_URL || "https://nsearchives.nseindia.com";
/** How long one cookie session is used before it is renewed. */
const SESSION_MS = 10 * 60_000;
const UA =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";


interface Res {
  status: number;
  headers: http.IncomingHttpHeaders;
  body: Buffer;
  setCookie: string[];
}

/** Turn a low-level network error into a sentence that says what to check. */
export function describeNetError(e: unknown, url?: string): string {
  const err = e as { code?: string; cause?: { code?: string; message?: string }; message?: string };
  const code = err?.code || err?.cause?.code || "";
  const host = url ? new URL(url).host : "";
  const hint: Record<string, string> = {
    ENOTFOUND: `DNS lookup failed for ${host}: check the internet connection or DNS`,
    EAI_AGAIN: `DNS lookup failed for ${host}: check the internet connection or DNS`,
    ECONNREFUSED: `connection refused by ${host}`,
    ECONNRESET: `connection to ${host} was reset: NSE, a firewall, VPN or antivirus closed it`,
    EPIPE: `connection to ${host} was closed early: a firewall, VPN or antivirus may be interfering`,
    ETIMEDOUT: `timed out connecting to ${host}: blocked network, firewall or VPN`,
    ENETUNREACH: "network unreachable: check the internet connection",
    EHOSTUNREACH: "host unreachable: check the internet connection",
    CERT_HAS_EXPIRED: "certificate problem: check the computer's date and time",
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: "HTTPS certificate not trusted: antivirus or a company proxy may be intercepting HTTPS (see README: NODE_EXTRA_CA_CERTS)",
    SELF_SIGNED_CERT_IN_CHAIN: "HTTPS certificate not trusted: antivirus or a company proxy may be intercepting HTTPS (see README: NODE_EXTRA_CA_CERTS)",
    DEPTH_ZERO_SELF_SIGNED_CERT: "HTTPS certificate not trusted: antivirus or a company proxy may be intercepting HTTPS (see README: NODE_EXTRA_CA_CERTS)",
    ERR_TLS_CERT_ALTNAME_INVALID: "HTTPS certificate does not match the site: a proxy may be intercepting HTTPS",
  };
  const base = hint[code] || err?.cause?.message || err?.message || "request failed";
  return code && !base.includes(code) ? `${code}: ${base}` : base;
}

function request(url: string, headers: Record<string, string>, timeoutMs = 20000, ipv4 = false): Promise<Res> {
  return new Promise((resolve, reject) => {
    let u: URL;
    try { u = new URL(url); } catch (e) { return reject(e); }
    const mod = u.protocol === "http:" ? http : https;
    const req = mod.request(
      // agent: false = a fresh connection for every request. Node 19+ keeps sockets alive by default, and NSE's edge
      // silently closes idle ones, so a reused socket fails with ECONNRESET.
      { protocol: u.protocol, hostname: u.hostname, port: u.port || undefined, path: u.pathname + u.search, method: "GET", headers, agent: false, ...(ipv4 ? { family: 4 } : {}) },
      (res) => {
        const enc = String(res.headers["content-encoding"] || "").toLowerCase();
        const stream: NodeJS.ReadableStream =
          enc === "gzip" ? res.pipe(zlib.createGunzip())
          : enc === "br" ? res.pipe(zlib.createBrotliDecompress())
          : enc === "deflate" ? res.pipe(zlib.createInflate())
          : res;
        const chunks: Buffer[] = [];
        stream.on("data", (c: Buffer) => chunks.push(c));
        stream.on("error", reject);
        stream.on("end", () => {
          clearTimeout(timer);
          resolve({ status: res.statusCode || 0, headers: res.headers, body: Buffer.concat(chunks), setCookie: res.headers["set-cookie"] || [] });
        });
      },
    );
    const timer = setTimeout(() => req.destroy(Object.assign(new Error(`no answer within ${timeoutMs / 1000}s`), { code: "ETIMEDOUT" })), timeoutMs);
    req.on("error", (e) => { clearTimeout(timer); reject(e); });
    req.end();
  });
}

/** The curl program (built into Windows 10+, macOS and Linux) as a second way to reach NSE. */
let curlOk: Promise<boolean> | null = null;
const hasCurl = () =>
  (curlOk ??= new Promise<boolean>((r) => execFile("curl", ["--version"], { timeout: 5000 }, (e) => r(!e))));

const CURL_EXIT: Record<number, string> = {
  6: "DNS lookup failed: check the internet connection or DNS",
  7: "could not connect: blocked network, firewall or VPN",
  28: "timed out: blocked network, firewall or VPN",
  35: "TLS handshake failed: a firewall, VPN or antivirus may be interfering",
  56: "connection was reset while receiving: a firewall, VPN or antivirus closed it",
  60: "HTTPS certificate not trusted: antivirus or a company proxy may be intercepting HTTPS",
};

function curlRequest(url: string, headers: Record<string, string>, timeoutMs = 20000, ipv4 = false): Promise<Res> {
  const args = [...(ipv4 ? ["-4"] : []), "-sS", "-i", "--http1.1", "--compressed", "--max-time", String(Math.round(timeoutMs / 1000)), "--connect-timeout", "10"];
  for (const [k, v] of Object.entries(headers)) if (!/^(accept-encoding|connection)$/i.test(k)) args.push("-H", `${k}: ${v}`);
  args.push(url);
  return new Promise((resolve, reject) => {
    execFile("curl", args, { encoding: "buffer", maxBuffer: 64 * 1024 * 1024, timeout: timeoutMs + 5000 }, (err, stdout, stderr) => {
      if (err) {
        const code = typeof (err as { code?: unknown }).code === "number" ? ((err as { code: number }).code) : 0;
        const detail = CURL_EXIT[code] || String(stderr || "").trim().split("\n").pop() || err.message;
        return reject(new Error(`curl: ${detail}${code ? ` (exit ${code})` : ""}`));
      }
      // -i prints every header block (redirect/proxy blocks included); the last block belongs to the body.
      let buf: Buffer = stdout;
      let head = "";
      for (;;) {
        const i = buf.indexOf("\r\n\r\n");
        if (i < 0 || !buf.subarray(0, 5).toString().startsWith("HTTP/")) break;
        head = buf.subarray(0, i).toString("latin1");
        buf = buf.subarray(i + 4);
        if (!/^HTTP\/[\d.]+ 1\d\d/.test(head)) break;
      }
      const lines = head.split("\r\n");
      const status = Number(/^HTTP\/[\d.]+ (\d{3})/.exec(lines[0] || "")?.[1] || 0);
      const hdrs: http.IncomingHttpHeaders = {};
      const setCookie: string[] = [];
      for (const l of lines.slice(1)) {
        const j = l.indexOf(":");
        if (j < 1) continue;
        const k = l.slice(0, j).trim().toLowerCase(), v = l.slice(j + 1).trim();
        if (k === "set-cookie") setCookie.push(v); else hdrs[k] = v;
      }
      resolve({ status, headers: hdrs, body: buf, setCookie });
    });
  });
}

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
      "Accept-Encoding": "gzip, deflate, br",
      Connection: "close",
      Referer: this.referer,
      "Sec-Fetch-Dest": accept.startsWith("text/html") ? "document" : "empty",
      "Sec-Fetch-Mode": accept.startsWith("text/html") ? "navigate" : "cors",
      "Sec-Fetch-Site": "same-origin",
    };
    if (this.cookies.size) h.Cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    return h;
  }

  private keepCookies(setCookie: string[]) {
    for (const c of setCookie) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      if (i > 0) this.cookies.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
  }

  /** Ways of reaching NSE, in the order they are tried until one works; the working one is remembered. */
  private ways: ("node" | "node4" | "curl" | "curl4")[] =
    config.transport === "curl" ? (config.ipFamily === "4" ? ["curl4"] : ["curl", "curl4"])
    : config.transport === "node" ? (config.ipFamily === "4" ? ["node4"] : ["node", "node4"])
    : config.ipFamily === "4" ? ["node4", "curl4"] : ["node", "node4", "curl", "curl4"];
  private way = "";
  private down: { at: number; msg: string } | null = null;

  private async attempt(target: string, hdrs: Record<string, string>): Promise<Res> {
    // After every way failed, answer quickly for a short while instead of waiting through them all again.
    if (this.down && Date.now() - this.down.at < 45_000) throw new Error(this.down.msg);
    const order = this.way ? [this.way, ...this.ways.filter((w) => w !== this.way)] : this.ways;
    const errs: string[] = [];
    for (const w of order) {
      if (w.startsWith("curl") && !(await hasCurl())) continue;
      try {
        const t = this.way === w ? 20000 : 12000;
        const res = w === "node" ? await request(target, hdrs, t) : w === "node4" ? await request(target, hdrs, t, true)
          : await curlRequest(target, hdrs, t, w === "curl4");
        this.way = w;
        this.down = null;
        return res;
      } catch (e) {
        const m = w.startsWith("curl") ? (e as Error).message : describeNetError(e, target);
        errs.push(`${w === "node4" ? "Node (IPv4 only)" : w === "curl4" ? "curl (IPv4 only)" : w === "curl" ? "curl" : "Node"}: ${m}`);
      }
    }
    const msg = errs.join(" | ");
    this.down = { at: Date.now(), msg };
    throw new Error(msg);
  }

  /** One GET with the gap, cookies and up to 3 redirects. Network errors become readable sentences. */
  private async raw(url: string, accept?: string): Promise<Res> {
    const wait = this.last + config.requestGapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.last = Date.now();
    let target = url;
    for (let hop = 0; hop < 4; hop++) {
      let res: Res;
      const hdrs = this.headers(accept);
      res = await this.attempt(target, hdrs);
      this.keepCookies(res.setCookie);
      const loc = res.headers.location;
      if ([301, 302, 303, 307, 308].includes(res.status) && loc) {
        const next = new URL(loc, target);
        const from = new URL(target).hostname;
        const nseHost = (h: string) => /(^|\.)nseindia\.(com|in)$/.test(h);
        const sameSite = next.hostname === from || (nseHost(next.hostname) && nseHost(from));
        // Never carry NSE cookies to another site, and report where we were sent: a redirect
        // away from NSE's own domains (nseindia.com / nseindia.in) usually means a network, DNS or ISP filter is in the way.
        if (!sameSite) throw new Error(`${from} redirected (HTTP ${res.status}) to ${next.origin}. A network, DNS or ISP filter may be redirecting NSE; the app will not follow it`);
        target = next.toString();
        continue;
      }
      return res;
    }
    throw new Error("too many redirects");
  }

  private async warm() {
    this.cookies.clear();
    for (const p of this.warmPaths) {
      try {
        await this.raw(this.base + p, "text/html,application/xhtml+xml");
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

  /**
   * Forget the session (cookies, remembered transport, the "NSE is down" pause), so the next request starts fresh.
   * Used by the manual refresh button.
   */
  reset() {
    this.cookies.clear();
    this.warmedAt = 0;
    this.down = null;
    this.way = "";
  }

  json<T = any>(path: string): Promise<T> {
    return this.run(async () => {
      if (!this.warmedAt || Date.now() - this.warmedAt > SESSION_MS) await this.warm();
      for (let attempt = 0; attempt < 2; attempt++) {
        let res: Res;
        try {
          res = await this.raw(this.base + path);
        } catch (e) {
          // NSE's edge answers a session it has stopped trusting by resetting the connection (ECONNRESET), on every
          // transport, until new cookies are fetched. Before this fix that lasted until the 20-minute session renewal.
          // So: on a network failure with a session older than a minute, start a new session and retry once.
          if (attempt || Date.now() - this.warmedAt < 60_000) throw e;
          this.down = null;
          await this.warm();
          continue;
        }
        if (res.status >= 200 && res.status < 300) {
          const text = res.body.toString("utf8");
          try {
            return JSON.parse(text) as T;
          } catch {
            if (attempt) throw new Error("NSE returned a page instead of data");
          }
        } else if (attempt || ![401, 403].includes(res.status)) {
          throw new Error(res.status === 403 ? "HTTP 403: NSE refused this request (often blocked for cloud, VPN or data-centre IPs)" : `HTTP ${res.status}`);
        }
        await this.warm();
      }
      throw new Error("NSE request failed");
    });
  }

  /** One test request for the health page: shows exactly what happens between this machine and NSE. */
  probe(): Promise<{ url: string; transport?: string; ok: boolean; status?: number; ms: number; cookies?: number; error?: string }> {
    return this.run(async () => {
      const url = this.base + "/";
      const t0 = Date.now();
      try {
        const res = await this.raw(url, "text/html,application/xhtml+xml");
        return { url, transport: this.way || undefined, ok: res.status >= 200 && res.status < 300, status: res.status, ms: Date.now() - t0, cookies: res.setCookie.length };
      } catch (e) {
        return { url, ok: false, ms: Date.now() - t0, error: (e as Error).message };
      }
    });
  }

  /** Plain file from NSE's archive host (bhavcopy CSV). Returns null on 404 (holiday). */
  text(url: string): Promise<string | null> {
    return this.run(async () => {
      if (!this.warmedAt) await this.warm();
      const res = await this.raw(url, "text/csv,*/*");
      if (res.status === 404) return null;
      if (res.status < 200 || res.status >= 300) throw new Error(`HTTP ${res.status}`);
      return res.body.toString("utf8");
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
