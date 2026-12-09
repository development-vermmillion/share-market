import { NextResponse } from "next/server";
import { forceSnapshot, getSnapshot } from "@/lib/snapshot";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/snapshot; ?force=1 (the refresh button) starts a new NSE session and fetches now. */
export async function GET(req: Request) {
  try {
    const force = new URL(req.url).searchParams.get("force") === "1";
    const snap = force ? await forceSnapshot() : await getSnapshot();
    return NextResponse.json(snap, { headers: { "Cache-Control": "no-store" } });
  } catch (e) {
    return NextResponse.json(
      { error: "Live NSE data is unavailable and DATA_MODE=live forbids sample data.", detail: (e as Error).message },
      { status: 503, headers: { "Cache-Control": "no-store" } },
    );
  }
}
