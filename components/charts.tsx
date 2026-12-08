"use client";
import { Bar, BarChart, Cell, Pie, PieChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

const BUY = "#00b386", SELL = "#eb5b3c", AXIS = "#9a9ca8";

const tip = {
  contentStyle: { borderRadius: 10, border: "1px solid #e9e9eb", boxShadow: "0 6px 20px rgba(31,33,48,.10)", fontSize: 13, color: "#44475b" },
  cursor: { fill: "rgba(127,127,127,.08)" },
};

/** Horizontal diverging bars: positive green, negative red. */
export function DivergingBars({ data, unit = "%", height }: { data: { name: string; value: number }[]; unit?: string; height?: number }) {
  const h = height ?? Math.max(180, data.length * 30 + 20);
  const m = Math.max(0.01, ...data.map((d) => Math.abs(d.value)));
  return (
    <div style={{ height: h }}>
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} layout="vertical" margin={{ left: 4, right: 16, top: 4, bottom: 4 }}>
          <XAxis type="number" hide domain={[-m * 1.05, m * 1.05]} />
          <YAxis type="category" dataKey="name" width={104} tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: "currentColor" }} />
          <ReferenceLine x={0} stroke="#e9e9eb" />
          <Tooltip {...tip} formatter={(v) => [`${Number(v) >= 0 ? "+" : ""}${Number(v).toFixed(2)}${unit}`, ""]} />
          <Bar isAnimationActive={false} dataKey="value" radius={[4, 4, 4, 4]} barSize={12}>
            {data.map((d) => <Cell key={d.name} fill={d.value >= 0 ? BUY : SELL} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

/** Vertical bars: green for up, red for down. */
export function SectorColumns({ data }: { data: { name: string; value: number }[] }) {
  return (
    <div className="h-64">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: -18, right: 6, top: 8, bottom: 0 }}>
          <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: AXIS }} interval={0} angle={-35} textAnchor="end" height={58} />
          <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: AXIS }} tickFormatter={(v) => `${v}%`} />
          <ReferenceLine y={0} stroke="#e9e9eb" />
          <Tooltip {...tip} formatter={(v) => [`${Number(v) >= 0 ? "+" : ""}${Number(v).toFixed(2)}%`, "Today"]} />
          <Bar isAnimationActive={false} dataKey="value" radius={[4, 4, 4, 4]} maxBarSize={16}>
            {data.map((d) => <Cell key={d.name} fill={d.value >= 0 ? BUY : SELL} />)}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function FlowBars({ data }: { data: { name: string; Bought: number; Sold: number }[] }) {
  return (
    <div className="h-56">
      <ResponsiveContainer width="100%" height="100%">
        <BarChart data={data} margin={{ left: 0, right: 8, top: 8, bottom: 0 }}>
          <XAxis dataKey="name" tickLine={false} axisLine={false} tick={{ fontSize: 12, fill: AXIS }} />
          <YAxis tickLine={false} axisLine={false} tick={{ fontSize: 11, fill: AXIS }} tickFormatter={(v) => `${Math.round(v / 1000)}k`} width={36} />
          <Tooltip {...tip} formatter={(v, n) => [`₹${Number(v).toLocaleString("en-IN")} cr`, String(n)]} />
          <Bar isAnimationActive={false} dataKey="Bought" fill={BUY} radius={[6, 6, 0, 0]} barSize={28} />
          <Bar isAnimationActive={false} dataKey="Sold" fill={SELL} radius={[6, 6, 0, 0]} barSize={28} />
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

export function BreadthDonut({ up, down, flat, center }: { up: number; down: number; flat: number; center: string }) {
  const data = [
    { name: "Rising", value: up, c: BUY },
    { name: "Falling", value: down, c: SELL },
    { name: "Unchanged", value: flat, c: "#c9cad1" },
  ].filter((d) => d.value > 0);
  return (
    <div className="relative h-48">
      <ResponsiveContainer width="100%" height="100%">
        <PieChart>
          <Pie isAnimationActive={false} data={data} dataKey="value" innerRadius="64%" outerRadius="92%" paddingAngle={2} cornerRadius={4} stroke="none">
            {data.map((d) => <Cell key={d.name} fill={d.c} />)}
          </Pie>
          <Tooltip {...tip} />
        </PieChart>
      </ResponsiveContainer>
      <div className="pointer-events-none absolute inset-0 grid place-items-center text-center">
        <div><div className="text-xs text-muted">Rising</div><div className="text-2xl font-semibold text-strong num">{center}</div></div>
      </div>
    </div>
  );
}
