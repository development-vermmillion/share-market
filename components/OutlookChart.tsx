"use client";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import type { IndexOutlook } from "@/lib/outlook";

const AXIS = "#9a9ca8", AVG20 = "#5367ff", AVG50 = "#d97706", BUY = "#00b386", SELL = "#eb5b3c";
const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dlabel = (d: string) => `${Number(d.slice(8, 10))} ${MON[Number(d.slice(5, 7)) - 1]}`;
const fmt = (v: number) => (v >= 1000 ? Math.round(v).toLocaleString("en-IN") : v.toFixed(2));

/** Daily closes with 20- and 50-day averages, and the nearest support and resistance as dashed lines. */
export function OutlookChart({ o }: { o: IndexOutlook }) {
  const data = o.series;
  if (data.length < 2) return <p className="grid h-64 place-items-center text-sm text-muted">Price history not loaded yet.</p>;
  const s1 = o.supports[0]?.value, r1 = o.resistances[0]?.value;
  const vals = data.flatMap((d) => [d.c, d.sma20, d.sma50]).filter((v): v is number => v != null);
  const lo = Math.min(...vals, ...(s1 ? [s1] : [])), hi = Math.max(...vals, ...(r1 ? [r1] : []));
  const pad = (hi - lo) * 0.06 || hi * 0.01;
  return (
    <div>
      <div className="h-64 sm:h-72">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
            <CartesianGrid stroke="var(--color-line)" vertical={false} />
            <XAxis dataKey="d" tickFormatter={dlabel} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: AXIS }} minTickGap={36} />
            <YAxis domain={[lo - pad, hi + pad]} tickFormatter={fmt} tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: AXIS }} width={58} orientation="right" />
            <Tooltip
              contentStyle={{ borderRadius: 10, border: "1px solid #e9e9eb", fontSize: 13, color: "#44475b" }}
              labelFormatter={(d) => dlabel(String(d))}
              formatter={(v, n) => [v == null ? "–" : fmt(Number(v)), n === "c" ? "Close" : n === "sma20" ? "20-day avg" : "50-day avg"]}
            />
            {r1 && <ReferenceLine y={r1} stroke={SELL} strokeDasharray="4 4" strokeOpacity={0.8} />}
            {s1 && <ReferenceLine y={s1} stroke={BUY} strokeDasharray="4 4" strokeOpacity={0.8} />}
            <Line isAnimationActive={false} dataKey="sma50" stroke={AVG50} strokeWidth={1.5} dot={false} connectNulls />
            <Line isAnimationActive={false} dataKey="sma20" stroke={AVG20} strokeWidth={1.5} dot={false} connectNulls />
            <Line isAnimationActive={false} dataKey="c" stroke="var(--color-strong)" strokeWidth={2} dot={false} />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted">
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded bg-strong" />Daily close</span>
        <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: AVG20 }} />20-day average</span>
        {data.some((d) => d.sma50 != null) && <span className="flex items-center gap-1.5"><span className="h-0.5 w-4 rounded" style={{ background: AVG50 }} />50-day average</span>}
        {r1 && <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-loss" />Nearest resistance</span>}
        {s1 && <span className="flex items-center gap-1.5"><span className="w-4 border-t-2 border-dashed border-gain" />Nearest support</span>}
      </div>
    </div>
  );
}
