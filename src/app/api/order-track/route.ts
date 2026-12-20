import { NextResponse } from "next/server";
import { rateLimit, clientIp } from "@/lib/rateLimit";
import { fetchTrackedOrder } from "@/lib/orderTrack.server";
import { UUID_RE } from "@/lib/orderStatus";

// GET /api/order-track?token=<uuid> — статус замовлення за секретним токеном (сторінка стеження й плашка на головній).
// Без імені, телефону й адреси: посилання можуть переслати.
export async function GET(req: Request) {
  const rl = rateLimit(`track:${clientIp(req)}`, 30, 60_000);
  if (!rl.ok) return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rl.retryAfter) } });
  const token = new URL(req.url).searchParams.get("token") ?? "";
  if (!UUID_RE.test(token)) return NextResponse.json({ ok: false, error: "bad_token" }, { status: 400 });
  const order = await fetchTrackedOrder(token);
  if (!order) return NextResponse.json({ ok: false, error: "not_found" }, { status: 404 });
  return NextResponse.json({ ok: true, order }, { headers: { "Cache-Control": "no-store" } });
}
