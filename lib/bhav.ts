import "server-only";
import { ARCHIVE, nse, num } from "./nse";
import { istParts } from "./market-time";

/**
 * Builds each stock's "usual" volume and delivery % from NSE's daily bhavcopy files
 * (sec_bhavdata_full_DDMMYYYY.csv: every stock's traded quantity and delivery % for one day).
 * Reads up to 10 recent sessions once per day and keeps them in memory.
 */
export interface History {
  avgVol: number;
  avgDel: number | null;
  delPrev: number | null;
  days: number;
}

let cache: { key: string; at: number; map: Map<string, History>; status: string } | null = null;
let loading: Promise<void> | null = null;

const pad = (n: number) => String(n).padStart(2, "0");

function parse(csv: string) {
  const lines = csv.trim().split(/\r?\n/);
  const head = lines[0].split(",").map((h) => h.trim().toUpperCase());
  const ix = (n: string) => head.indexOf(n);
  const [S, SER, Q, D] = [ix("SYMBOL"), ix("SERIES"), ix("TTL_TRD_QNTY"), ix("DELIV_PER")];
  const out = new Map<string, { q: number; d: number | null }>();
  if (S < 0 || Q < 0) return out;
  for (const line of lines.slice(1)) {
    const f = line.split(",").map((v) => v.trim());
    if (SER >= 0 && f[SER] !== "EQ" && f[SER] !== "BE") continue;
    const q = num(f[Q]);
    if (q) out.set(f[S], { q, d: D >= 0 ? num(f[D]) : null });
  }
  return out;
}

async function load(key: string) {
  const days: Map<string, { q: number; d: number | null }>[] = [];
  const t = istParts();
  const base = Date.UTC(t.year, t.month - 1, t.day);
  let tried = 0;
  for (let back = 1; back <= 21 && days.length < 10; back++) {
    const d = new Date(base - back * 86_400_000);
    const wd = d.getUTCDay();
    if (wd === 0 || wd === 6) continue;
    tried++;
    const name = `${pad(d.getUTCDate())}${pad(d.getUTCMonth() + 1)}${d.getUTCFullYear()}`;
    try {
      const csv = await nse.text(`${ARCHIVE}/products/content/sec_bhavdata_full_${name}.csv`);
      if (csv) days.push(parse(csv));
    } catch {
      /* skip a day that fails */
    }
  }
  const map = new Map<string, History>();
  const symbols = new Set(days.flatMap((d) => [...d.keys()]));
  for (const s of symbols) {
    const rows = days.map((d) => d.get(s)).filter(Boolean) as { q: number; d: number | null }[];
    if (!rows.length) continue;
    const dels = rows.map((r) => r.d).filter((v): v is number => v != null);
    map.set(s, {
      avgVol: rows.reduce((a, r) => a + r.q, 0) / rows.length,
      avgDel: dels.length ? dels.reduce((a, v) => a + v, 0) / dels.length : null,
      delPrev: rows[0]?.d ?? null,
      days: rows.length,
    });
  }
  cache = { key, at: Date.now(), map, status: days.length ? `ok (${days.length} sessions)` : `failed (0 of ${tried} days)` };
}

export async function history(): Promise<{ map: Map<string, History>; status: string }> {
  const t = istParts();
  const key = `${t.year}-${t.month}-${t.day}`;
  if (cache?.key === key && (cache.map.size || Date.now() - cache.at < 30 * 60_000)) return cache;
  if (!loading) loading = load(key).finally(() => (loading = null));
  await loading;
  return cache ?? { map: new Map(), status: "failed" };
}
