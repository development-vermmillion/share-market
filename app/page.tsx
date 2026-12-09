"use client";
import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { BellRing, BookOpen, Building2, CandlestickChart, ChartColumn, LayoutGrid, Plus, Telescope, TrendingDown, TrendingUp, X } from "lucide-react";
import { useData } from "@/components/DataProvider";
import { Card, Loading } from "@/components/ui";
import { ActionBadge, CallCard, useStored } from "@/components/calls";
import { indexCall, stockCall, type Action, type Call } from "@/lib/advice";
import { SECTIONS } from "@/lib/config";
import { chartHref, shortIndex, timeIST } from "@/lib/format";
import type { StockSignal } from "@/lib/types";

type Prev = { generated: string; calls: Record<string, Action> };
type Change = { name: string; from: Action; to: Action };

export default function Home() {
  const { data, error } = useData();
  const [watch, setWatch] = useStored<string[]>("mp.watchlist", []);
  const [prev, setPrev] = useStored<Prev | null>("mp.prevCalls", null);
  const [changes, setChanges] = useStored<{ at: string; list: Change[] } | null>("mp.changes", null);
  const [ready, setReady] = useState(false);
  const [q, setQ] = useState("");
  useEffect(() => setReady(true), []);

  const indices = useMemo(() => {
    if (!data) return [];
    return SECTIONS.map((s) => {
      const ix = data.indices.find((i) => i.name === s.name);
      return { key: s.name, name: s.short, ix, c: indexCall(ix, data.sections[s.name], data.oc[s.name]) };
    });
  }, [data]);

  const stockCalls = useMemo(() => {
    const m = new Map<string, { x: StockSignal; c: Call }>();
    data?.universe.forEach((x) => m.set(x.s, { x, c: stockCall(x) }));
    return m;
  }, [data]);

  // "What changed since last refresh": compare each call with the one seen at the previous refresh.
  useEffect(() => {
    if (!data || !ready || prev?.generated === data.generated) return;
    const now: Record<string, Action> = {};
    indices.forEach((i) => (now[shortIndex(i.key)] = i.c.action));
    stockCalls.forEach((v, k) => (now[k] = v.c.action));
    if (prev) {
      const followed = new Set([...indices.map((i) => shortIndex(i.key)), ...data.top3Buy.map((x) => x.s), ...data.top3Sell.map((x) => x.s), ...watch]);
      const list = Object.entries(now)
        .filter(([k, a]) => followed.has(k) && prev.calls[k] && prev.calls[k] !== a)
        .map(([k, a]) => ({ name: k, from: prev.calls[k], to: a }));
      if (list.length) setChanges({ at: data.generated, list });
    }
    setPrev({ generated: data.generated, calls: now });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data?.generated, ready]);

  if (!data) return error ? <Card title="Couldn't load market data">{error}</Card> : <Loading />;

  const changedOf = (name: string) => {
    const ch = changes?.list.find((c) => c.name === name);
    return ch && changes && Date.now() - Date.parse(changes.at) < 30 * 60_000 ? `${ch.from} → ${ch.to}` : undefined;
  };
  const toggle = (s: string) => setWatch(watch.includes(s) ? watch.filter((w) => w !== s) : [...watch, s]);
  const stockCard = (x: StockSignal) => {
    const c = stockCalls.get(x.s)?.c ?? stockCall(x);
    return <CallCard key={x.s} name={x.s} last={x.last} change={x.pct} c={c} star={watch.includes(x.s)} onStar={() => toggle(x.s)} changed={changedOf(x.s)} href={chartHref("stock", x.s)} />;
  };
  const counts = indices.reduce((a, i) => ({ ...a, [i.c.action]: (a[i.c.action] ?? 0) + 1 }), {} as Record<Action, number>);
  const closed = !data.market.open;
  const symbols = [...stockCalls.keys()].sort();
  const addFromSearch = () => {
    const s = q.trim().toUpperCase();
    if (stockCalls.has(s) && !watch.includes(s)) setWatch([...watch, s]);
    setQ("");
  };
  const recent = changes && Date.now() - Date.parse(changes.at) < 30 * 60_000 ? changes : null;

  return (
    <div className="space-y-7">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Today&apos;s calls</h1>
        <p className="mt-1 text-muted">
          Indices: <b className="text-gain">{counts.BUY ?? 0} BUY</b>, <b className="text-loss">{counts.SELL ?? 0} SELL</b>, <b>{counts.WAIT ?? 0} WAIT</b>.{" "}
          {closed ? "Market is closed, so these are based on the last session. Recheck after 9:30 AM." : `Updated ${timeIST(data.generated)}, refreshes every minute.`}
        </p>
        <div className="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm text-ink">
          <span className="flex items-center gap-2"><ActionBadge a="BUY" /> buyers are in control</span>
          <span className="flex items-center gap-2"><ActionBadge a="SELL" /> sellers in control: exit or avoid</span>
          <span className="flex items-center gap-2"><ActionBadge a="WAIT" /> no clear signal: do nothing</span>
          <span className="text-muted">Dots = confidence (1 to 3).</span>
        </div>
      </div>

      {recent && (
        <div className="flex items-start gap-3 rounded-2xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 dark:border-amber-500/20 dark:bg-amber-500/10 dark:text-amber-200">
          <BellRing size={18} className="mt-0.5 shrink-0" />
          <div className="flex-1">
            <b>What changed at {timeIST(recent.at)}:</b>{" "}
            {recent.list.slice(0, 8).map((c, i) => (
              <span key={c.name}>{i ? ", " : ""}<b>{c.name}</b> {c.from} → {c.to}</span>
            ))}
            {recent.list.length > 8 ? ` and ${recent.list.length - 8} more` : ""}.
          </div>
          <button onClick={() => setChanges(null)} aria-label="Dismiss" className="shrink-0 opacity-70 hover:opacity-100"><X size={16} /></button>
        </div>
      )}

      <section>
        <h2 className="mb-3 text-lg font-semibold">Indices</h2>
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {indices.map((i) => (
            <CallCard key={i.key} name={i.name} last={i.ix?.last} change={i.ix?.pct} c={i.c} changed={changedOf(shortIndex(i.key))} href={chartHref("index", i.key)} />
          ))}
          <div className="card flex flex-col justify-center text-sm text-ink">
            <b className="text-strong">How to use the levels</b>
            <p className="mt-1">Entry is today&apos;s price. Stop-loss sits just beyond the day&apos;s low (for BUY) or high (for SELL). Target is twice the risk.</p>
            <p className="mt-1 text-muted">Always place the stop-loss. A signal can turn within minutes.</p>
          </div>
        </div>
      </section>

      <section className="grid gap-6 lg:grid-cols-2">
        <div>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><TrendingUp className="text-gain" size={20} />Top 3 stocks to buy</h2>
          <div className="grid gap-3">{data.top3Buy.map(stockCard)}</div>
        </div>
        <div>
          <h2 className="mb-3 flex items-center gap-2 text-lg font-semibold"><TrendingDown className="text-loss" size={20} />Top 3 stocks to sell or avoid</h2>
          <div className="grid gap-3">{data.top3Sell.map(stockCard)}</div>
        </div>
      </section>

      <section>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-lg font-semibold">My watchlist</h2>
          <form onSubmit={(e) => { e.preventDefault(); addFromSearch(); }} className="flex items-center gap-2">
            <input list="mp-symbols" value={q} onChange={(e) => setQ(e.target.value)} placeholder="Add a stock"
              className="w-44 rounded-lg border border-line bg-panel px-3 py-2 text-base outline-none focus:border-gain sm:text-sm" aria-label="Add a stock to the watchlist" />
            <datalist id="mp-symbols">{symbols.map((s) => <option key={s} value={s} />)}</datalist>
            <button className="btn gap-1 px-3"><Plus size={16} />Add</button>
          </form>
        </div>
        {watch.length ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {watch.map((s) => {
              const v = stockCalls.get(s);
              return v ? stockCard(v.x) : (
                <div key={s} className="card text-sm text-muted">
                  <div className="flex justify-between"><b className="text-strong">{s}</b><button onClick={() => toggle(s)} aria-label={`Remove ${s}`}><X size={16} /></button></div>
                  Not in today&apos;s data (the app follows the Nifty 200).
                </div>
              );
            })}
          </div>
        ) : (
          <p className="rounded-2xl border border-dashed border-line p-5 text-center text-sm text-muted">Tap the ☆ on any stock, or add one above, to follow its call here. Saved on this device.</p>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-lg font-semibold">More details</h2>
        <p className="mb-3 text-sm text-muted">The full tables and charts behind these calls.</p>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
          {[
            { href: "/charts", label: "Charts", d: "Line or candles, 1m to 30m", I: CandlestickChart },
            { href: "/market", label: "Market overview", d: "Mood, sectors, FII/DII, signal feed", I: LayoutGrid },
            { href: "/indices", label: "Index details", d: "Movers, breadth, option walls", I: ChartColumn },
            { href: "/signals", label: "Top 10 buying & selling", d: "Every stock with its reasons", I: TrendingUp },
            { href: "/big-players", label: "Big players", d: "FII/DII, bulk and block deals", I: Building2 },
            { href: "/prediction", label: "Prediction", d: "Outlook for the next sessions", I: Telescope },
            { href: "/learn", label: "How calls are made", d: "What each clue means", I: BookOpen },
          ].map(({ href, label, d, I }) => (
            <Link key={href} href={href} className="card card-hover !p-4">
              <I size={18} className="text-gain" />
              <div className="mt-2 font-semibold text-strong">{label}</div>
              <div className="text-xs text-muted">{d}</div>
            </Link>
          ))}
        </div>
      </section>

      <p className="rounded-xl bg-surface p-3 text-xs leading-relaxed text-muted">
        <b className="text-ink">These calls are not advice.</b> They are read from today&apos;s price, volume, delivery, futures and options data, and they show
        what the data leans towards now, not what will happen next. Levels are simple rules, not price predictions. Trade only what you can afford to lose.
      </p>
    </div>
  );
}
