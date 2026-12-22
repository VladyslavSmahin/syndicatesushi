import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { loyaltyView } from "@/lib/loyalty.server";
import { LOYALTY_PUBLIC } from "@/lib/loyalty";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// Прогрес бонусної програми для кабінету клієнта. Лише свій: номер беремо з профілю залогіненого користувача.
// Назв подарунків тут немає — тільки рівні, суми й скільки нагород чекає.
export async function GET() {
  if (!LOYALTY_PUBLIC) return NextResponse.json({ ok: false, error: "off" }, { status: 404 });
  let userId: string | null = null;
  try {
    const { data: { user } } = await (await createClient()).auth.getUser();
    userId = user?.id ?? null;
  } catch { /* без сесії */ }
  if (!userId) return NextResponse.json({ ok: false, error: "auth" }, { status: 401 });
  try {
    const admin = createAdminClient();
    const { data: me } = await admin.from("customers").select("phone_norm").eq("id", userId).maybeSingle();
    const { state, given } = await loyaltyView(me?.phone_norm ?? null, userId, admin);
    return NextResponse.json({
      ok: true,
      sum: Math.round(state.sum), staff: state.staff, levels: state.levels, next: state.next,
      monthCount: state.monthCount,
      waiting: state.rewards.filter((r) => !given.includes(r.key)).length,
    }, { headers: { "Cache-Control": "private, no-store" } });
  } catch (e) {
    console.error("loyalty/me:", (e as Error).message);
    return NextResponse.json({ ok: false, error: "server" }, { status: 500 });
  }
}
