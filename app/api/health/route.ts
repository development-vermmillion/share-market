import { NextResponse } from "next/server";
import { health } from "@/lib/snapshot";
import { chartHealth } from "@/lib/chart";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  return NextResponse.json({ ok: true, ...health(), charts: chartHealth() }, { headers: { "Cache-Control": "no-store" } });
}
