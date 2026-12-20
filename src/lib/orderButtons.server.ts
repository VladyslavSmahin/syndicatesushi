import "server-only";
import { tg } from "@/lib/telegramBot.server";
import { ORDER_FLOW, ORDER_STATUS_LABEL, READY_PRESETS_MIN, addMinutes, canMoveStatus, hhmm, isOrderStatus, type OrderStatus } from "@/lib/orderStatus";

// Кнопки статусу під повідомленням про замовлення в робочому чаті Telegram.
// Натиснули — статус змінюється в базі (дошка, кабінет і сторінка стеження беруть його звідти),
// клієнт отримує сповіщення, а під повідомленням позначається поточний статус. Нових повідомлень у чат немає.
// Цикл іде лише вперед (lib/orderStatus.canMoveStatus): пройдені кроки з клавіатури зникають.
// «В процесі» спершу відкриває вибір часу готовності (orderTimeKeyboard).

const btn = (text: string, data: string) => ({ text, callback_data: data });

/** Клавіатура статусів: поточний позначено галочкою, далі — лише дозволені кроки вперед. На «В процесі» видно обраний час готовності. */
export function orderKeyboard(orderId: string, status: string, readyTime?: unknown) {
  const cur: OrderStatus = isOrderStatus(status) ? status : "new";
  const at = hhmm(readyTime);
  if (cur === "canceled") return { inline_keyboard: [[btn("✖️ Скасовано", `os:canceled:${orderId}`)]] };
  // Поточний статус — окремим рядком на всю ширину: у третині рядка «В процесі · на 14:00» не вміщалося.
  const rows = [];
  if (cur !== "new") rows.push([btn(`✅ ${ORDER_STATUS_LABEL[cur]}${cur === "confirmed" && at ? ` · на ${at}` : ""}`, `os:${cur}:${orderId}`)]);
  const next = ORDER_FLOW.filter((s) => s !== "new" && canMoveStatus(cur, s)).map((s) => btn(ORDER_STATUS_LABEL[s], `os:${s}:${orderId}`));
  if (next.length) rows.push(next);
  if (canMoveStatus(cur, "canceled")) rows.push([btn("Скасувати", `os:canceled:${orderId}`)]);
  return { inline_keyboard: rows };
}

/**
 * Вибір часу готовності після «В процесі». На кожній кнопці — конкретна година.
 * clientTime — час, який просив клієнт («13:00»): він іде першим, далі +15/+30/+45/+60 хв від нього.
 * Якщо клієнт часу не обирав — ті самі кроки рахуємо від now («12:40», київський час, округлений до 5 хв).
 */
export function orderTimeKeyboard(orderId: string, clientTime: string | null, now: string) {
  const base = clientTime ?? now;
  const opts = READY_PRESETS_MIN.map((m) => { const t = addMinutes(base, m); return btn(clientTime ? `+${m} хв · ${t}` : `${m} хв · ${t}`, `ot:${t.replace(":", "")}:${orderId}`); });
  const rows = [];
  if (clientTime) rows.push([btn(`🕒 ${clientTime} — як просив клієнт`, `ot:${clientTime.replace(":", "")}:${orderId}`)]);
  rows.push(opts.slice(0, 2), opts.slice(2));
  rows.push([btn("Без часу", `ot:none:${orderId}`), btn("← Назад", `ob:${orderId}`)]);
  return { inline_keyboard: rows };
}

export type OrderButton =
  | { kind: "status"; status: OrderStatus; orderId: string }
  | { kind: "time"; time: string | null; orderId: string } // «13:15» або null — без часу
  | { kind: "back"; orderId: string };

/** Розбір callback_data кнопки; null — не наша кнопка. */
export function parseOrderButton(data: string | undefined): OrderButton | null {
  if (!data) return null;
  let m = data.match(/^os:(confirmed|ready|done|canceled):([0-9a-f-]{36})$/i);
  if (m) return { kind: "status", status: m[1] as OrderStatus, orderId: m[2] };
  m = data.match(/^ot:(none|[01]\d[0-5]\d|2[0-3][0-5]\d):([0-9a-f-]{36})$/i);
  if (m) return { kind: "time", time: m[1] === "none" ? null : `${m[1].slice(0, 2)}:${m[1].slice(2)}`, orderId: m[2] };
  m = data.match(/^ob:([0-9a-f-]{36})$/i);
  return m ? { kind: "back", orderId: m[1] } : null;
}

/** Замінити клавіатуру під повідомленням у робочому чаті. Помилки не кидає. */
export async function setOrderKeyboard(messageId: number | null | undefined, markup: unknown) {
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!chatId || !messageId) return;
  const r = await tg("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: markup });
  // «not modified» — клавіатура вже така сама, це не помилка
  if (!r.ok && !/not modified/i.test(r.description)) console.error("[telegram] order keyboard:", r.code, r.description);
}

/** Показати під повідомленням поточний статус (після зміни будь-де: кнопкою чи на дошці). */
export const syncOrderKeyboard = (orderId: string, status: string, messageId: number | null | undefined, readyTime?: unknown) =>
  setOrderKeyboard(messageId, orderKeyboard(orderId, status, readyTime));
