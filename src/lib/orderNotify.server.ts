import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { notifyCustomerOrderStatus } from "@/lib/push.server";
import { esc } from "@/lib/telegram";
import { sendToClientLogged } from "@/lib/telegramSupport.server";
import { ORDER_STATUS_LABEL, customerStatusText, hhmm, isActiveOrder, isOrderStatus } from "@/lib/orderStatus";
import { SITE_URL } from "@/lib/seo";
import { syncOrderKeyboard } from "@/lib/orderButtons.server";
import { notifyLoyalty } from "@/lib/loyalty.server";
import { LOYALTY_PUBLIC } from "@/lib/loyalty";

export type OrderEvent = "status" | "ready-time" | "paid" | "received";

interface OrderRow {
  id: string; status: string; total: number | string; delivery_type: string;
  ready_time: string | null; paid_at: string | null; track_token: string | null; tg_chat_id: number | null;
}

/** Текст для Telegram про подію замовлення; null — про цю подію клієнту не пишемо. */
export function orderEventHtml(o: OrderRow, event: OrderEvent): string | null {
  if (!isOrderStatus(o.status)) return null;
  const ctx = { deliveryType: o.delivery_type === "delivery" ? "delivery" as const : "pickup" as const, readyTime: hhmm(o.ready_time) };
  const total = Number(o.total);
  const link = o.track_token ? `\n\n<a href="${SITE_URL}/order/${o.track_token}">Замовлення на сайті</a>` : "";
  if (event === "paid") {
    return o.paid_at ? `💳 <b>Оплату отримано</b>\nЗамовлення на ${total} грн оплачено. Дякуємо!${link}` : null;
  }
  if (event === "ready-time") {
    return ctx.readyTime && isActiveOrder(o.status)
      ? `🕒 <b>Орієнтовно буде готове о ${ctx.readyTime}</b>\nЗамовлення на ${total} грн.${link}` : null;
  }
  const t = customerStatusText(o.status, ctx);
  const icon = { new: "🧾", confirmed: "👨‍🍳", ready: "🍣", done: "🙏", canceled: "✖️" }[o.status];
  // сума — завжди: у клієнта може бути кілька замовлень, без неї не видно, про яке саме мова
  const sum = event === "received" ? `\nСума: ${total} грн.` : `\nЗамовлення на ${total} грн.`;
  return `${icon} <b>${esc(t.title)}</b>\n${esc(t.body)}${sum}${link}`;
}

/** Той самий крок одним рядком — для теми клієнта в групі підтримки. */
function orderEventStep(o: OrderRow, event: OrderEvent): string {
  const sum = `${Number(o.total)} грн`;
  if (event === "paid") return `Клієнту надіслано: оплату отримано (${sum})`;
  if (event === "ready-time") return `Клієнту надіслано: буде готове о ${hhmm(o.ready_time) ?? "—"}`;
  if (event === "received") return `Клієнту надіслано: замовлення отримано (${sum})`;
  return `Клієнту надіслано: статус «${isOrderStatus(o.status) ? ORDER_STATUS_LABEL[o.status] : o.status}» (замовлення на ${sum})`;
}

/**
 * Подія замовлення → клієнту: пуш (якщо увімкнув у кабінеті; лише зміна статусу) і Telegram (якщо натиснув Start у боті).
 * Нічого не кидає: сповіщення не мають ламати роботу дошки.
 */
export async function notifyCustomerOrder(orderId: string, event: OrderEvent, staffMsgId?: number): Promise<{ push: number; telegram: boolean }> {
  let push = 0;
  let telegram = false;
  if (event === "status") push = (await notifyCustomerOrderStatus(orderId)).sent;
  try {
    const { data: o, error } = await createAdminClient()
      .from("orders")
      .select("id, status, total, delivery_type, ready_time, paid_at, track_token, tg_chat_id")
      .eq("id", orderId)
      .maybeSingle();
    if (error) { console.error("notifyCustomerOrder:", error.message); return { push, telegram }; }
    if (event === "status" && o) {
      // позначка під повідомленням у робочому чаті — щоб кнопки показували той самий статус, що й дошка
      const { data: m } = await createAdminClient().from("orders").select("staff_msg_id").eq("id", orderId).maybeSingle();
      await syncOrderKeyboard(orderId, o.status, (m as { staff_msg_id?: number | null } | null)?.staff_msg_id ?? staffMsgId, o.ready_time);
    }
    const html = o?.tg_chat_id ? orderEventHtml(o as OrderRow, event) : null;
    if (html) telegram = await sendToClientLogged(o!.tg_chat_id as number, html, orderEventStep(o as OrderRow, event)); // крок — у тему клієнта в групі підтримки
    if (LOYALTY_PUBLIC && event === "status" && o?.status === "done") await notifyLoyalty(orderId); // бонусна програма: нова нагорода — після подяки
  } catch (e) {
    console.error("notifyCustomerOrder failed:", (e as Error).message);
  }
  return { push, telegram };
}
