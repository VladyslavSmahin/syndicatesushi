import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { sendToClientLogged } from "@/lib/telegramSupport.server";
import { loyaltyState, rewardReason, type LoyaltyOrder, type LoyaltyState } from "@/lib/loyalty";
import { SITE_URL } from "@/lib/seo";

type Admin = ReturnType<typeof createAdminClient>;

/** Усі «видані» замовлення клієнта: за номером і (якщо є) з його акаунта. Пагінація — щоб не впертись у ліміт 1000 рядків. */
async function doneOrders(admin: Admin, phoneNorm: string | null, userId: string | null): Promise<LoyaltyOrder[]> {
  const owner = [userId && `user_id.eq.${userId}`, phoneNorm && `phone_norm.eq.${phoneNorm}`].filter(Boolean).join(",");
  if (!owner) return [];
  const out: LoyaltyOrder[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await admin.from("orders").select("status, subtotal, created_at, user_id")
      .or(owner).eq("status", "done").order("created_at").range(from, from + 999);
    if (error) throw new Error(error.message);
    for (const o of data ?? []) out.push({ status: o.status, subtotal: Number(o.subtotal), createdAt: o.created_at, userId: o.user_id });
    if (!data || data.length < 1000) break;
  }
  return out;
}

export interface LoyaltyView { state: LoyaltyState; given: string[] }

/** Стан програми для клієнта + які нагороди вже видано. */
export async function loyaltyView(phoneNorm: string | null, userId: string | null, admin: Admin = createAdminClient()): Promise<LoyaltyView> {
  const [orders, staff, rewards] = await Promise.all([
    doneOrders(admin, phoneNorm, userId),
    phoneNorm ? admin.from("loyalty_staff").select("id").eq("phone_norm", phoneNorm).maybeSingle() : null,
    phoneNorm ? admin.from("loyalty_rewards").select("key, given_at").eq("phone_norm", phoneNorm) : null,
  ]);
  return {
    state: loyaltyState(orders, !!staff?.data),
    given: (rewards?.data ?? []).filter((r) => r.given_at).map((r) => r.key as string),
  };
}

/**
 * Замовлення стало «Видано»: якщо клієнт цим досяг нової нагороди — пишемо йому в Telegram (коли він підключив бота)
 * і запамʼятовуємо, що сповістили. Про що саме подарунок — не кажемо. Нічого не кидає.
 */
export async function notifyLoyalty(orderId: string): Promise<void> {
  try {
    const admin = createAdminClient();
    const { data: o } = await admin.from("orders").select("status, phone_norm, tg_chat_id").eq("id", orderId).maybeSingle();
    if (!o || o.status !== "done" || !o.phone_norm) return;
    const [{ state }, known] = await Promise.all([
      loyaltyView(o.phone_norm, null, admin),
      admin.from("loyalty_rewards").select("key").eq("phone_norm", o.phone_norm),
    ]);
    const seen = new Set((known.data ?? []).map((r) => r.key as string));
    const fresh = state.rewards.filter((r) => !seen.has(r.key));
    if (!fresh.length) return;
    let sent = false;
    if (o.tg_chat_id) {
      const last = fresh[fresh.length - 1]; // кілька одразу (старі замовлення) — одне повідомлення про найвищу
      const next = state.next ? `\nДо наступного рівня «${state.next.title}» — ще ${Math.ceil(state.next.left)} грн.` : "";
      const html = `🎁 <b>На вас чекає подарунок!</b>\nВи отримали ${rewardReason(last)} у бонусній програмі Sushi Syndicate. Нагадайте про подарунок під час наступного замовлення.${next}\n\n<a href="${SITE_URL}/account">Мій прогрес</a>`;
      sent = await sendToClientLogged(o.tg_chat_id as number, html, `Клієнту надіслано: подарунок бонусної програми (${fresh.map(rewardReason).join(", ")})`);
    }
    const at = sent ? new Date().toISOString() : null;
    const { error } = await admin.from("loyalty_rewards")
      .upsert(fresh.map((r) => ({ phone_norm: o.phone_norm, key: r.key, notified_at: at })), { onConflict: "phone_norm,key", ignoreDuplicates: true });
    if (error) console.error("notifyLoyalty:", error.message);
  } catch (e) {
    console.error("notifyLoyalty failed:", (e as Error).message);
  }
}
