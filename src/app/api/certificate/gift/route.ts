import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { isPhoneValid, phoneDigits } from "@/lib/phone";
import { rateLimit, clientIp } from "@/lib/rateLimit";
import { UUID_RE } from "@/lib/orderStatus";

export const runtime = "nodejs";

// Подарувати свій активний сертифікат іншому зареєстрованому клієнту за номером телефону.
// Лише для залогіненого власника. Передача атомарна: якщо сертифікат тим часом використали — нічого не міняється.
// Відповідь «not_found» каже, чи є акаунт із таким номером, тому спроби обмежені (щоб не перебирали номери).

const fail = (error: string, status = 400) => NextResponse.json({ ok: false, error }, { status });

export async function POST(req: Request) {
  let userId: string | null = null;
  try {
    const { data: { user } } = await (await createClient()).auth.getUser();
    userId = user?.id ?? null;
  } catch { /* без сесії */ }
  if (!userId) return fail("auth", 401);

  const rlUser = rateLimit(`cert-gift:u:${userId}`, 6, 10 * 60_000);
  const rlIp = rateLimit(`cert-gift:ip:${clientIp(req)}`, 12, 10 * 60_000);
  if (!rlUser.ok || !rlIp.ok) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(Math.max(rlUser.retryAfter, rlIp.retryAfter)) } });
  }

  let body: { certId?: unknown; phone?: unknown };
  try { body = await req.json(); } catch { return fail("bad_json"); }
  const certId = typeof body?.certId === "string" ? body.certId : "";
  const phone = typeof body?.phone === "string" ? body.phone : "";
  if (!UUID_RE.test(certId)) return fail("bad_cert");
  if (phone.length > 40 || !isPhoneValid(phone)) return fail("bad_phone");
  const phoneNorm = phoneDigits(phone);

  const admin = createAdminClient();
  const { data: me } = await admin.from("customers").select("phone_norm").eq("id", userId).maybeSingle();
  if (me?.phone_norm && me.phone_norm === phoneNorm) return fail("self");

  // Номер у профілі не підтверджується, тож акаунтів з одним номером може бути кілька:
  // беремо підтверджений, а якщо такого немає — найстаріший (найімовірніше справжній власник номера).
  const { data: found, error: findErr } = await admin.from("customers")
    .select("id, phone_verified_at, created_at").eq("phone_norm", phoneNorm).neq("id", userId)
    .order("created_at", { ascending: true }).limit(20);
  if (findErr) { console.error("cert gift lookup:", findErr.message); return fail("server", 500); }
  const to = found?.find((c) => c.phone_verified_at) ?? found?.[0];
  if (!to) return fail("not_found", 404);

  const { data: moved, error } = await admin.from("customer_certificates")
    .update({ customer_id: to.id, gifted_from: userId, gifted_at: new Date().toISOString() })
    .eq("id", certId).eq("customer_id", userId).eq("status", "active").select("id");
  if (error) { console.error("cert gift:", error.message); return fail("server", 500); }
  if (!moved?.length) return fail("not_yours", 409); // не ваш або вже використаний/анульований

  return NextResponse.json({ ok: true });
}
