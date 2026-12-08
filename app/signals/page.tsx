"use client";
import { TrendingDown, TrendingUp } from "lucide-react";
import { useData } from "@/components/DataProvider";
import { Card, Loading, Note, SignalTable, TopPick } from "@/components/ui";

const STEPS = [
  ["Volume", "Is the stock trading far more shares than it usually does by this time of day? Big money leaves big volume."],
  ["Direction", "Is the price rising or falling on that volume, and is it near the day's high or low?"],
  ["Delivery", "Are buyers taking the shares home (delivery) more than usual? That points to investors, not just day traders."],
  ["Orders and futures", "Do waiting buy orders outnumber sell orders? Are futures traders adding new buy or sell positions?"],
];

export default function Signals() {
  const { data, error } = useData();
  if (!data) return error ? <Card title="Couldn't load market data">{error}</Card> : <Loading />;
  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">Where buying and selling is happening</h1>
        <p className="mt-1 max-w-3xl text-muted">
          Every stock in the {data.universe.length}-stock list is checked on four things. The more of them agree, the stronger the signal
          (shown as 1 to 3 dots).
        </p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {STEPS.map(([t, d], i) => (
          <div key={t} className="card">
            <div className="text-xs font-semibold text-gain">Check {i + 1}</div>
            <div className="mt-1 font-semibold">{t}</div>
            <p className="mt-1 text-sm text-muted">{d}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <div className="space-y-3">
          <h2 className="flex items-center gap-2 text-xl font-semibold"><TrendingUp className="text-gain" />Top 3 buying</h2>
          {data.top3Buy.map((x, i) => <TopPick key={x.s} x={x} rank={i + 1} />)}
        </div>
        <div className="space-y-3">
          <h2 className="flex items-center gap-2 text-xl font-semibold"><TrendingDown className="text-loss" />Top 3 selling</h2>
          {data.top3Sell.map((x, i) => <TopPick key={x.s} x={x} rank={i + 1} />)}
        </div>
      </div>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card title="Top 10 with buying pressure" hint="Rising stocks, strongest evidence first. Tap a row for the reasons.">
          <SignalTable rows={data.buying} empty="No rising stocks right now." />
        </Card>
        <Card title="Top 10 with selling pressure" hint="Falling stocks, strongest evidence first. Tap a row for the reasons.">
          <SignalTable rows={data.selling} empty="No falling stocks right now." />
        </Card>
      </div>

      <Note>
        These signals are <b>inferences from public data</b>, not confirmed orders. NSE doesn&apos;t say who is buying or selling during the
        day. &ldquo;Volume&rdquo; compares today&apos;s shares traded with {data.universe.some((x) => x.sig.volBasis === "average") ? "the stock's average over its last 10 sessions, adjusted for the time of day" : "the typical stock today (no history was available)"}.
        A strong signal describes what has happened so far today; it does not predict tomorrow.
      </Note>
    </div>
  );
}
