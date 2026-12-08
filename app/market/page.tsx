"use client";
import Link from "next/link";
import { useMemo, useState } from "react";
import { Building2, Gauge, Landmark, Search, TrendingDown, TrendingUp } from "lucide-react";
import { useData } from "@/components/DataProvider";
import { Card, Delta, Loading, SignalTable, StatCard, TopPick } from "@/components/ui";
import { SectorColumns } from "@/components/charts";
import { crore, inr, shortIndex } from "@/lib/format";
import { istParts } from "@/lib/market-time";

function greeting() {
  const h = istParts().hour;
  return h < 12 ? "Good morning" : h < 17 ? "Good afternoon" : "Good evening";
}

export default function MarketOverview() {
  const { data, error } = useData();
  const [q, setQ] = useState("");
  const feed = useMemo(() => {
    if (!data) return [];
    const l = data.universe.filter((x) => x.sig.side !== "neutral");
    const f = q ? data.universe.filter((x) => x.s.toLowerCase().includes(q.toLowerCase())) : l;
    return [...f].sort((a, b) => Math.abs(b.sig.score) - Math.abs(a.sig.score)).slice(0, 12);
  }, [data, q]);

  if (!data) return error ? <Card title="Couldn't load market data">{error}</Card> : <Loading />;

  const ix = (n: string) => data.indices.find((i) => i.name === n);
  const n50 = ix("NIFTY 50");
  const up = data.universe.filter((x) => x.pct > 0).length, dn = data.universe.filter((x) => x.pct < 0).length;
  const buys = data.universe.filter((x) => x.sig.side === "buy").length, sells = data.universe.filter((x) => x.sig.side === "sell").length;
  const fii = data.fiidii.find((f) => /FII|FPI/i.test(f.cat)), dii = data.fiidii.find((f) => /DII/i.test(f.cat));
  const sectors = data.indices
    .filter((i) => /^NIFTY (AUTO|BANK|IT|PHARMA|FMCG|METAL|REALTY|ENERGY|MEDIA|PSU BANK|FINANCIAL SERVICES|HEALTHCARE INDEX|OIL & GAS|CONSUMER DURABLES)$/.test(i.name))
    .map((i) => ({ name: shortIndex(i.name).replace("Nifty ", ""), value: i.pct }))
    .sort((a, b) => b.value - a.value);
  const mood = up >= dn ? "Buyers ahead" : "Sellers ahead";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">{greeting()}. {mood} today.</h1>
        <p className="mt-1 text-muted">
          {up} of {data.universe.length} stocks are up. We spotted <b className="text-gain">{buys} stocks with buying</b> and{" "}
          <b className="text-loss">{sells} with selling</b> from unusual volume and price action.
        </p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.05fr_1.3fr_1.25fr]">
        <Card>
          <div className="flex items-center justify-between label"><span>Nifty 50</span><span className="pill bg-surface text-muted">Index</span></div>
          <div className="mt-2 text-4xl font-semibold text-strong num">{inr(n50?.last)}</div>
          <div className="mt-2 flex items-center gap-2 text-sm text-muted"><Delta v={n50?.pct} /> {n50 ? `${n50.chg >= 0 ? "+" : "−"}${inr(Math.abs(n50.chg))} points today` : ""}</div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {["NIFTY BANK", "NIFTY FINANCIAL SERVICES", "NIFTY IT"].map((n) => {
              const i = ix(n);
              return (
                <Link key={n} href="/indices" className="rounded-xl border border-line p-3 transition hover:border-gain/60">
                  <div className="truncate text-xs text-muted">{shortIndex(n)}</div>
                  <div className="text-sm font-semibold num">{inr(i?.last, 0)}</div>
                  <div className={`text-xs num ${(i?.pct ?? 0) >= 0 ? "text-gain" : "text-loss"}`}>{i ? `${i.pct >= 0 ? "+" : "−"}${Math.abs(i.pct).toFixed(2)}%` : "–"}</div>
                </Link>
              );
            })}
          </div>
          <Link href="/indices" className="btn mt-4">Open index analysis</Link>
        </Card>

        <div className="grid grid-cols-2 gap-4">
          <StatCard tone="brand" title="Market mood" icon={<Gauge size={16} />} value={`${up}↑ ${dn}↓`} sub={`${mood}: ${Math.round((up / Math.max(1, up + dn)) * 100)}% of stocks rising`} />
          <StatCard title="Buying signals" icon={<TrendingUp size={16} />} value={<span className="text-gain">{buys}</span>} sub={<span>vs <b className="text-loss">{sells}</b> selling</span>} />
          <StatCard title="Foreign investors (FII)" icon={<Landmark size={16} />} value={fii ? <span className={fii.net >= 0 ? "text-gain" : "text-loss"}>{fii.net >= 0 ? "+" : "−"}{crore(fii.net)}</span> : "–"} sub={fii ? `net ${fii.net >= 0 ? "bought" : "sold"} · ${fii.date}` : "not posted yet"} />
          <StatCard title="Indian institutions (DII)" icon={<Building2 size={16} />} value={dii ? <span className={dii.net >= 0 ? "text-gain" : "text-loss"}>{dii.net >= 0 ? "+" : "−"}{crore(dii.net)}</span> : "–"} sub={dii ? `net ${dii.net >= 0 ? "bought" : "sold"} · ${dii.date}` : "not posted yet"} />
        </div>

        <Card title="Sectors today" hint="Which parts of the market are rising (green) or falling (red).">
          {sectors.length ? <SectorColumns data={sectors} /> : <p className="text-sm text-muted">Sector indices not available.</p>}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title={<span className="flex items-center gap-2"><TrendingUp className="text-gain" size={20} />Strongest buying right now</span>} hint="Top 3 from the 10 stocks with the most buying pressure." action={<Link className="tap text-sm font-medium text-gain" href="/signals">See all 10</Link>}>
          <div className="grid gap-3">{data.top3Buy.map((x, i) => <TopPick key={x.s} x={x} rank={i + 1} />)}</div>
        </Card>
        <Card title={<span className="flex items-center gap-2"><TrendingDown className="text-loss" size={20} />Strongest selling right now</span>} hint="Top 3 from the 10 stocks with the most selling pressure." action={<Link className="tap text-sm font-medium text-gain" href="/signals">See all 10</Link>}>
          <div className="grid gap-3">{data.top3Sell.map((x, i) => <TopPick key={x.s} x={x} rank={i + 1} />)}</div>
        </Card>
      </div>

      <Card
        title="Signal feed"
        hint="Strongest buying and selling signals across the market. Tap a stock to see why."
        action={
          <label className="flex items-center gap-2 rounded-lg border border-line bg-panel px-3 py-2 text-sm focus-within:border-gain">
            <Search size={14} className="text-muted" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search a stock" className="w-36 bg-transparent text-base outline-none sm:text-sm" aria-label="Search a stock" />
          </label>
        }
      >
        <SignalTable rows={feed} empty={q ? "No stock matches that search." : "No clear signals right now."} />
      </Card>
    </div>
  );
}
