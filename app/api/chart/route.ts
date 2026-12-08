import { NextResponse } from "next/server";
import { NotFound, getChart } from "@/lib/chart";
import { isTimeframe } from "@/lib/candles";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/chart?kind=index|stock&symbol=NIFTY%2050&tf=1|5|15|30 */
export async function GET(req: Request) {
  const q = new URL(req.url).searchParams;
  const kind = q.get("kind") === "index" ? "index" : "stock";
  const symbol = (q.get("symbol") ?? "").trim().toUpperCase();
  const tf = Number(q.get("tf") ?? 5);
  if (!/^[A-Z0-9&\- ]{1,40}$/.test(symbol) || !isTimeframe(tf)) {
    return NextResponse.json({ error: "Use ?kind=index|stock&symbol=NAME&tf=1|5|15|30" }, { status: 400 });
  }
  try {
    const data = await getChart(kind, symbol, tf);
    return NextResponse.json(data, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    if (e instanceof NotFound) return NextResponse.json({ error: e.message }, { status: 404, headers: { "Cache-Control": "no-store" } });
    return NextResponse.json(
      { error: "Live NSE chart data is unavailable and DATA_MODE=live forbids sample data.", detail: (e as Error).message },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
