import "server-only";
import { tg } from "@/lib/telegramBot.server";
import { ORDER_FLOW, ORDER_STATUS_LABEL, READY_PRESETS_MIN, canMoveStatus, isOrderStatus, type OrderStatus } from "@/lib/orderStatus";

// Кнопки статусу під повідомленням про замовлення в робочому чаті Telegram.
// Натиснули — статус змінюється в базі (дошка, кабінет і сторінка стеження беруть його звідти),
// клієнт отримує сповіщення, а під повідомленням позначається поточний статус. Нових повідомлень у чат немає.
// Цикл іде лише вперед (lib/orderStatus.canMoveStatus): пройдені кроки з клавіатури зникають.
// «В процесі» спершу відкриває вибір часу готовності (orderTimeKeyboard).

const btn = (text: string, data: string) => ({ text, callback_data: data });

/** Клавіатура статусів: поточний позначено галочкою, далі — лише дозволені кроки вперед. */
export function orderKeyboard(orderId: string, status: string) {
  const cur: OrderStatus = isOrderStatus(status) ? status : "new";
  if (cur === "canceled") return { inline_keyboard: [[btn("✖️ Скасовано", `os:canceled:${orderId}`)]] };
  const row = ORDER_FLOW.filter((s) => s !== "new" && (s === cur || canMoveStatus(cur, s)))
    .map((s) => btn((s === cur ? "✅ " : "") + ORDER_STATUS_LABEL[s], `os:${s}:${orderId}`));
  const rows = [row];
  if (canMoveStatus(cur, "canceled")) rows.push([btn("Скасувати", `os:canceled:${orderId}`)]);
  return { inline_keyboard: rows };
}

/** Вибір часу готовності після «В процесі». clientTime — час, який обрав клієнт («18:30»), іде першим рядком. */
export function orderTimeKeyboard(orderId: string, clientTime: string | null) {
  const rows = [];
  if (clientTime) rows.push([btn(`🕒 На ${clientTime} — як просив клієнт`, `ot:c:${orderId}`)]);
  rows.push(READY_PRESETS_MIN.map((m) => btn(`${m} хв`, `ot:${m}:${orderId}`)));
  rows.push([btn("Без часу", `ot:0:${orderId}`), btn("← Назад", `ob:${orderId}`)]);
  return { inline_keyboard: rows };
}

export type OrderButton =
  | { kind: "status"; status: OrderStatus; orderId: string }
  | { kind: "time"; pick: "client" | number; orderId: string } // number — через скільки хвилин; 0 — без часу
  | { kind: "back"; orderId: string };

/** Розбір callback_data кнопки; null — не наша кнопка. */
export function parseOrderButton(data: string | undefined): OrderButton | null {
  if (!data) return null;
  let m = data.match(/^os:(confirmed|ready|done|canceled):([0-9a-f-]{36})$/i);
  if (m) return { kind: "status", status: m[1] as OrderStatus, orderId: m[2] };
  m = data.match(/^ot:(c|\d{1,3}):([0-9a-f-]{36})$/i);
  if (m) return { kind: "time", pick: m[1] === "c" ? "client" : Number(m[1]), orderId: m[2] };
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
export const syncOrderKeyboard = (orderId: string, status: string, messageId: number | null | undefined) =>
  setOrderKeyboard(messageId, orderKeyboard(orderId, status));
