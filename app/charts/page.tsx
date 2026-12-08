"use client";
import { Suspense, useMemo, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Search } from "lucide-react";
import { useData } from "@/components/DataProvider";
import { Card, Loading, Note } from "@/components/ui";
import { CallCard } from "@/components/calls";
import { PriceChart } from "@/components/PriceChart";
import { indexCall, stockCall } from "@/lib/advice";
import { SECTIONS } from "@/lib/config";
import { shortIndex } from "@/lib/format";
import type { StockSignal } from "@/lib/types";

export default function ChartsPage() {
  return (
    <Suspense fallback={<Loading />}>
      <Charts />
    </Suspense>
  );
}

function Charts() {
  const { data, error } = useData();
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const [q, setQ] = useState("");

  const stockSym = params.get("s")?.toUpperCase() ?? null;
  const indexSym = stockSym ? null : (params.get("i")?.toUpperCase() ?? SECTIONS[0].name);
  const kind = stockSym ? "stock" : "index";
  const symbol = (stockSym ?? indexSym)!;

  const stocks = useMemo(() => {
    const m = new Map<string, StockSignal>();
    if (data) {
      Object.values(data.sections).flat().forEach((x) => m.set(x.s, x));
      data.universe.forEach((x) => m.set(x.s, x));
    }
    return m;
  }, [data]);

  const go = (k: "index" | "stock", s: string) => router.replace(`${path}?${k === "index" ? "i" : "s"}=${encodeURIComponent(s)}`, { scroll: false });
  const pick = () => {
    const s = q.trim().toUpperCase();
    if (!s) return;
    const ix = data?.indices.find((i) => i.name === s || shortIndex(i.name).toUpperCase() === s);
    if (ix) go("index", ix.name);
    else if (/^[A-Z0-9&-]{1,20}$/.test(s)) go("stock", s);
    setQ("");
  };

  if (!data) return error ? <Card title="Couldn't load market data">{error}</Card> : <Loading />;

  const ix = kind === "index" ? data.indices.find((i) => i.name === symbol) : undefined;
  const st = kind === "stock" ? stocks.get(symbol) : undefined;
  const call = kind === "index" ? indexCall(ix, data.sections[symbol], data.oc[symbol]) : st ? stockCall(st) : null;
  const title = kind === "index" ? shortIndex(symbol) : symbol;
  const others = data.indices.filter((i) => !SECTIONS.some((s) => s.name === i.name)).map((i) => i.name).sort();
  const quick = [...new Set([...data.top3Buy, ...data.top3Sell].map((x) => x.s))];

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Charts</h1>
        <p className="mt-1 text-muted">Today&apos;s price for any index or stock, as a line or as candles of 1, 5, 15 or 30 minutes. Updates every 30 seconds while the market is open.</p>
      </div>

      <div className="space-y-3">
        <div className="flex gap-2 overflow-x-auto pb-1" role="tablist" aria-label="Indices">
          {SECTIONS.map((s) => (
            <button key={s.name} role="tab" aria-selected={kind === "index" && symbol === s.name} onClick={() => go("index", s.name)} className={`chip ${kind === "index" && symbol === s.name ? "chip-on" : ""}`}>
              {s.short}
            </button>
          ))}
          {others.length > 0 && (
            <select
              aria-label="Other indices"
              value={kind === "index" && others.includes(symbol) ? symbol : ""}
              onChange={(e) => e.target.value && go("index", e.target.value)}
              className={`chip appearance-none pr-4 ${kind === "index" && others.includes(symbol) ? "chip-on" : ""}`}
            >
              <option value="">More indices…</option>
              {others.map((n) => <option key={n} value={n}>{shortIndex(n)}</option>)}
            </select>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <form onSubmit={(e) => { e.preventDefault(); pick(); }} className="flex items-center gap-2">
            <div className="relative">
              <Search size={15} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-faint" />
              <input list="mp-chart-symbols" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Any stock, e.g. RELIANCE"
                aria-label="Chart a stock" className="w-56 rounded-lg border border-line bg-panel py-2 pl-9 pr-3 text-base outline-none focus:border-gain sm:text-sm" />
            </div>
            <datalist id="mp-chart-symbols">{[...stocks.keys()].sort().map((s) => <option key={s} value={s} />)}</datalist>
            <button className="btn px-3">Show</button>
          </form>
          {quick.map((s) => (
            <button key={s} onClick={() => go("stock", s)} className={`chip !px-3 !py-1 text-xs ${kind === "stock" && symbol === s ? "chip-on" : ""}`}>{s}</button>
          ))}
        </div>
      </div>

      <PriceChart key={`${kind}:${symbol}`} kind={kind} symbol={symbol} title={title} levels={call ?? undefined} />

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr]">
        {call ? (
          <CallCard name={title} sub={kind === "index" ? "Index" : undefined} last={ix?.last ?? st?.last} change={ix?.pct ?? st?.pct} c={call} />
        ) : (
          <div className="card text-sm text-muted">{symbol} isn&apos;t in today&apos;s stock list (the app follows the {data.universe.length ? "Nifty 200 and the index tabs" : "index tabs"}), so there is no BUY/SELL call for it. The chart still works.</div>
        )}
        <Note>
          <b>Reading the chart.</b> Green candle: price closed higher than it opened in that period; red: lower. The bars at the bottom are shares traded
          (stocks only; an index has no volume). The dotted line is yesterday&apos;s close. When a call is BUY or SELL, its entry, stop-loss and target are drawn as dashed lines.
        </Note>
      </div>
    </div>
  );
}
