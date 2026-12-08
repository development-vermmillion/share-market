"use client";
import { Building2, Landmark } from "lucide-react";
import { useData } from "@/components/DataProvider";
import { Card, Loading, Note, StatCard } from "@/components/ui";
import { FlowBars } from "@/components/charts";
import { crore, inr, pct } from "@/lib/format";

export default function BigPlayers() {
  const { data, error } = useData();
  if (!data) return error ? <Card title="Couldn't load market data">{error}</Card> : <Loading />;
  const flows = data.fiidii.map((f) => ({ name: /DII/i.test(f.cat) ? "Indian institutions (DII)" : "Foreign investors (FII)", Bought: f.buy, Sold: f.sell, f }));
  const heavy = [...data.universe].sort((a, b) => b.val - a.val).slice(0, 8);
  const maxVal = Math.max(1, ...heavy.map((x) => x.val));
  const groups = [
    ["Long build-up", "Price up, new futures buy positions", "text-gain"],
    ["Short build-up", "Price down, new futures sell positions", "text-loss"],
    ["Short covering", "Price up as sellers exit: can fade", "text-gain"],
    ["Long unwinding", "Price down as buyers exit", "text-loss"],
  ] as const;

  return (
    <div className="space-y-5">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight sm:text-3xl">What the big players are doing</h1>
        <p className="mt-1 max-w-3xl text-muted">Money flows from foreign and Indian institutions, large named deals, and where futures traders are positioning.</p>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1fr_1fr_1.4fr]">
        {flows.map(({ name, f }) => (
          <StatCard key={name} title={name} icon={/DII/.test(name) ? <Building2 size={16} /> : <Landmark size={16} />}
            value={<span className={f.net >= 0 ? "text-gain" : "text-loss"}>{f.net >= 0 ? "+" : "−"}{crore(f.net)}</span>}
            sub={`Net ${f.net >= 0 ? "bought" : "sold"} in cash market · ${f.date}. Bought ${crore(f.buy)}, sold ${crore(f.sell)}.`} />
        ))}
        <Card title="Bought vs sold (₹ crore)" hint="NSE posts these provisional figures in the evening.">
          {flows.length ? <FlowBars data={flows.map(({ name, Bought, Sold }) => ({ name: name.split(" (")[1]?.replace(")", "") ?? name, Bought, Sold }))} /> : <p className="text-sm text-muted">Not posted yet.</p>}
        </Card>
      </div>

      <div className="grid gap-4 lg:grid-cols-[1.5fr_1fr]">
        <Card title="Bulk and block deals" hint="Large trades NSE reports with the buyer's or seller's name. Bulk: over 0.5% of a company's shares in a day. Block: one trade of ₹10 crore or more.">
          {data.deals.length ? (
            <>
            <ul className="divide-y divide-line sm:hidden">
              {data.deals.slice(0, 20).map((d, i) => (
                <li key={i} className="py-3">
                  <div className="flex items-start justify-between gap-3">
                    <div><div className="font-semibold">{d.s}</div><div className="text-xs text-muted">{d.type} · {d.date}</div></div>
                    <span className={`pill ${d.side === "Buy" ? "bg-gain text-white" : "bg-loss text-white"}`}>{d.side === "Buy" ? "Bought" : "Sold"}</span>
                  </div>
                  <div className="mt-1 text-sm text-muted">{d.client}</div>
                  <div className="mt-1 flex flex-wrap gap-x-4 text-sm num"><span>{inr(d.qty, 0)} shares</span><span>at ₹{inr(d.price)}</span><b>{crore((d.qty * d.price) / 1e7)}</b></div>
                </li>
              ))}
            </ul>
            <div className="-mx-2 hidden overflow-x-auto sm:block">
              <table className="w-full text-sm">
                <thead><tr className="text-left"><th className="th">Stock</th><th className="th">Who</th><th className="th">Action</th><th className="th text-right">Shares</th><th className="th text-right">Price ₹</th><th className="th text-right">Value</th></tr></thead>
                <tbody>
                  {data.deals.slice(0, 20).map((d, i) => (
                    <tr key={i} className="border-t border-line">
                      <td className="px-2 py-3"><div className="font-semibold">{d.s}</div><div className="text-xs text-muted">{d.type} · {d.date}</div></td>
                      <td className="px-2 py-3">{d.client}</td>
                      <td className="px-2 py-3"><span className={`pill ${d.side === "Buy" ? "bg-gain text-white" : "bg-loss text-white"}`}>{d.side === "Buy" ? "Bought" : "Sold"}</span></td>
                      <td className="px-2 py-3 text-right num">{inr(d.qty, 0)}</td>
                      <td className="px-2 py-3 text-right num">{inr(d.price)}</td>
                      <td className="px-2 py-3 text-right num">{crore((d.qty * d.price) / 1e7)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            </>
          ) : <p className="py-6 text-center text-sm text-muted">No bulk or block deals reported yet today. Bulk deals usually appear after the close.</p>}
        </Card>

        <Card title="Heaviest money flow today" hint="Stocks where the most rupees changed hands.">
          <div className="space-y-2.5">
            {heavy.map((x) => (
              <div key={x.s}>
                <div className="flex justify-between text-sm"><b>{x.s}</b><span className="num text-muted">{crore(x.val)} · <span className={x.pct >= 0 ? "text-gain" : "text-loss"}>{pct(x.pct)}</span></span></div>
                <div className="mt-1 h-2 rounded-full bg-surface"><div className={`h-2 rounded-full ${x.pct >= 0 ? "bg-gain" : "bg-loss"}`} style={{ width: `${(x.val / maxVal) * 100}%` }} /></div>
              </div>
            ))}
          </div>
        </Card>
      </div>

      <Card title="Futures positioning (F&O stocks)" hint="Open interest is the number of open futures contracts. Rising open interest with a price move means new money is joining that move.">
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
          {groups.map(([g, d, c]) => {
            const l = data.universe.filter((x) => x.sig.oiLabel === g).sort((a, b) => Math.abs(b.oiChgPct ?? 0) - Math.abs(a.oiChgPct ?? 0)).slice(0, 6);
            return (
              <div key={g} className="rounded-xl border border-line bg-surface p-4">
                <div className={`font-semibold ${c}`}>{g}</div>
                <div className="text-xs text-muted">{d}</div>
                <ul className="mt-2 space-y-1 text-sm">
                  {l.length ? l.map((x) => <li key={x.s} className="flex justify-between"><b>{x.s}</b><span className="num text-muted">OI {x.oiChgPct! >= 0 ? "+" : ""}{x.oiChgPct!.toFixed(1)}%</span></li>) : <li className="text-muted">None among checked stocks</li>}
                </ul>
              </div>
            );
          })}
        </div>
      </Card>

      <Note>Futures data is checked for the strongest candidates only, to keep requests to NSE low. FII and DII numbers are for the cash market and come out after the close, so during the day they show the last posted session.</Note>
    </div>
  );
}
