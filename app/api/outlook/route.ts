import { NextResponse } from "next/server";
import { getSnapshot } from "@/lib/snapshot";
import { dailyHistory } from "@/lib/history";
import { sampleHistory } from "@/lib/sample-history";
import { buildOutlook } from "@/lib/outlook";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/outlook: the Prediction tab's rule-based outlook, built from the current snapshot and daily history. */
export async function GET() {
  try {
    const snap = await getSnapshot();
    // Sample prices get sample history; real prices only ever get real history (or none, said so plainly).
    const hist = snap.mode === "sample" ? sampleHistory(snap) : dailyHistory();
    return NextResponse.json(buildOutlook(snap, hist), { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json(
      { error: "Market data is unavailable, so no outlook can be built.", detail: (e as Error).message },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
