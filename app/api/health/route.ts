import { NextResponse } from "next/server";
import { health } from "@/lib/snapshot";
import { nse } from "@/lib/nse";
import { historyHealth } from "@/lib/history";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** GET /api/health shows the data feed status. GET /api/health?probe=1 also makes one live test request to NSE. */
export async function GET(req: Request) {
  const probe = new URL(req.url).searchParams.get("probe") ? await nse.probe() : undefined;
  const proxyEnv = ["HTTPS_PROXY", "HTTP_PROXY", "https_proxy", "http_proxy", "NODE_USE_ENV_PROXY", "NODE_EXTRA_CA_CERTS"].filter((k) => process.env[k]);
  return NextResponse.json(
    { ok: true, ...health(), history: historyHealth(), node: process.version, proxyEnv, probe },
    { headers: { "Cache-Control": "no-store" } },
  );
}
