"use client";
import { useState } from "react";
import { useData } from "@/components/DataProvider";
import { Card, Loading, Note, StatCard } from "@/components/ui";
import { BreadthDonut, DivergingBars } from "@/components/charts";
import { SECTIONS } from "@/lib/config";
import { ActionBadge } from "@/components/calls";
import { PriceChart } from "@/components/PriceChart";
import Link from "next/link";
import { indexCall } from "@/lib/advice";
import { chartHref, inr, pct, shortIndex } from "@/lib/format";

export default function Indices() {
  const { data, error } = useData();
  const [tab, setTab] = useState(SECTIONS[0].name);
  if (!data) return error ? <Card title="Couldn't load market data">{error}</Card> : <Loading />;

  const L = data.sections[tab] ?? [];
  const ix = data.indices.find((i) => i.name === tab);
  const o = data.oc[tab];
  const up = L.filter((x) => x.pct > 0).length, dn = L.filter((x) => x.pct < 0).length;
  const W = L.reduce((a, x) => a + (x.ffmc ?? 0), 0), prev = ix?.prev ?? ix?.last ?? 0;
  const contrib = L.map((x) => ({ name: x.s, value: W ? (prev * (x.ffmc ?? 0) / W) * x.pct / 100 : 0 }))
    .sort((a, b) => Math.abs(b.value) - Math.abs(a.value)).slice(0, 10).sort((a, b) => b.value - a.value);
  const rp = ix?.high != null && ix?.low != null && ix.high > ix.low ? (ix.last - ix.low) / (ix.high - ix.low) : null;
  const buys = L.filter((x) => x.sig.side === "buy").length, sells = L.filter((x) => x.sig.side === "sell").length;
  const sorted = [...L].sort((a, b) => b.pct - a.pct);
  const all = [...data.indices].sort((a, b) => b.pct - a.pct);
  const am = Math.max(0.5, ...all.map((i) => Math.abs(i.pct)));
  const pcrText = o?.pcr == null ? "" : o.pcr > 1.1 ? "More puts than calls: option sellers expect support below." : o.pcr < 0.8 ? "More calls than puts: option sellers expect a ceiling above." : "Calls and puts are balanced.";
  const call = indexCall(ix, L, o);
  const verdict = ix ? `${shortIndex(tab)} is ${ix.pct >= 0 ? "up" : "down"} ${Math.abs(ix.pct).toFixed(2)}%. ${up} of ${L.length} stocks are rising${rp != null ? `, and it is trading at ${Math.round(rp * 100)}% of today's range` : ""}.` : "";

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Index analysis</h1>
        <p className="mt-1 text-muted">Each index on its own: how it moved, which stocks moved it, and where options traders see support and resistance.</p>
      </div>
      <div className="flex gap-2 overflow-x-auto pb-1" role="tablist">
        {SECTIONS.map((s) => (
          <button key={s.name} role="tab" aria-selected={tab === s.name} onClick={() => setTab(s.name)}
            className={`chip ${tab === s.name ? "chip-on" : ""}`}>
            {s.short}
          </button>
        ))}
      </div>

      <div className="flex flex-wrap items-center gap-3">
        <ActionBadge a={call.action} conf={call.confidence} big />
        <p className="text-lg font-medium">{verdict}</p>
      </div>

      <PriceChart key={tab} kind="index" symbol={tab} title={`${shortIndex(tab)} today`} levels={call} />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard tone="brand" title={shortIndex(tab)} value={inr(ix?.last)} sub={ix ? `${ix.chg >= 0 ? "+" : "−"}${inr(Math.abs(ix.chg))} points (${pct(ix.pct)})` : ""} />
        <StatCard title="Today's range" value={ix?.low != null ? `${inr(ix.low, 0)}–${inr(ix.high, 0)}` : "–"} sub={rp != null ? `Now at ${Math.round(rp * 100)}% of the range` : ""} />
        <StatCard title="Signals inside" value={<><span className="text-gain">{buys}</span> / <span className="text-loss">{sells}</span></>} sub="stocks with buying / selling" />
        <StatCard title="Put-call ratio" value={o?.pcr ?? "–"} sub={o ? `expiry ${o.expiry}` : "no options data"} />
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card title="Which stocks moved the index" hint="Approximate points each stock added or removed, from its free-float weight and today's move.">
          {W ? <DivergingBars data={contrib} unit=" pts" /> : <p className="text-sm text-muted">Weights not available.</p>}
        </Card>
        <div className="space-y-4">
          <Card title="Breadth" hint="How many stocks in this index are rising.">
            <BreadthDonut up={up} down={dn} flat={L.length - up - dn} center={`${up}/${L.length}`} />
          </Card>
          <Card title="Options positioning">
            {o ? (
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-muted">Biggest call wall (resistance)</span><b className="num">{inr(o.maxCE, 0)}</b></div>
                <div className="flex justify-between"><span className="text-muted">Biggest put wall (support)</span><b className="num">{inr(o.maxPE, 0)}</b></div>
                <p className="text-muted">{pcrText}</p>
              </div>
            ) : <p className="text-sm text-muted">This index has no options data here.</p>}
          </Card>
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Biggest gainers in this index">
          <ul className="space-y-1 text-sm">{sorted.slice(0, 5).map((x) => <li key={x.s} className="flex justify-between"><Link href={chartHref("stock", x.s)} className="tap -my-2 py-2 font-bold text-strong hover:text-gain">{x.s}</Link><span className="num">₹{inr(x.last)} <span className="text-gain">{pct(x.pct)}</span></span></li>)}</ul>
        </Card>
        <Card title="Biggest losers in this index">
          <ul className="space-y-1 text-sm">{sorted.slice(-5).reverse().map((x) => <li key={x.s} className="flex justify-between"><Link href={chartHref("stock", x.s)} className="tap -my-2 py-2 font-bold text-strong hover:text-gain">{x.s}</Link><span className="num">₹{inr(x.last)} <span className="text-loss">{pct(x.pct)}</span></span></li>)}</ul>
        </Card>
      </div>

      <Card title="All indices" hint="Every NSE index today, best to worst.">
        <div className="-mx-2 overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="text-left"><th className="th">Index</th><th className="th text-right">Level</th><th className="th text-right">Today</th><th className="th w-2/5">Move</th></tr></thead>
            <tbody>
              {all.map((i) => (
                <tr key={i.name} className="border-t border-line">
                  <td className="px-2 py-2"><Link href={chartHref("index", i.name)} className="tap -my-2 py-2 hover:text-gain">{shortIndex(i.name)}</Link></td>
                  <td className="px-2 py-2 text-right num">{inr(i.last)}</td>
                  <td className={`px-2 py-2 text-right num ${i.pct >= 0 ? "text-gain" : "text-loss"}`}>{pct(i.pct)}</td>
                  <td className="px-2 py-2"><div className="relative h-2.5 rounded-full bg-surface"><div className={`absolute top-0 h-2.5 rounded-full ${i.pct >= 0 ? "left-1/2 bg-gain" : "right-1/2 bg-loss"}`} style={{ width: `${(Math.abs(i.pct) / am) * 50}%` }} /></div></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Card>
      <Note>India VIX is a fear gauge: when it rises, traders expect bigger swings. Its bar shows its own change, not buying.</Note>
    </div>
  );
}
