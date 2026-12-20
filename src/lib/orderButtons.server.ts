import "server-only";
import { tg } from "@/lib/telegramBot.server";
import { ORDER_STATUS_LABEL, type OrderStatus } from "@/lib/orderStatus";

// Кнопки статусу під повідомленням про замовлення в робочому чаті Telegram.
// Натиснули — статус змінюється в базі (дошка, кабінет і сторінка стеження беруть його звідти),
// клієнт отримує сповіщення, а під повідомленням позначається вибрана кнопка. Нових повідомлень у чат немає.

const ROWS: OrderStatus[][] = [["confirmed", "ready", "done"], ["canceled"]];
const PREFIX = "os";

/** Клавіатура; поточний статус позначено галочкою. */
export function orderKeyboard(orderId: string, status: string) {
  return {
    inline_keyboard: ROWS.map((row) => row.map((s) => ({
      text: (s === status ? "✅ " : "") + ORDER_STATUS_LABEL[s],
      callback_data: `${PREFIX}:${s}:${orderId}`,
    }))),
  };
}

/** Розбір callback_data кнопки; null — не наша кнопка. */
export function parseOrderButton(data: string | undefined): { status: OrderStatus; orderId: string } | null {
  const m = data?.match(/^os:(confirmed|ready|done|canceled):([0-9a-f-]{36})$/i);
  return m ? { status: m[1] as OrderStatus, orderId: m[2] } : null;
}

/** Оновити позначку під повідомленням у робочому чаті (після зміни статусу будь-де). Помилки не кидає. */
export async function syncOrderKeyboard(orderId: string, status: string, messageId: number | null | undefined) {
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!chatId || !messageId) return;
  const r = await tg("editMessageReplyMarkup", { chat_id: chatId, message_id: messageId, reply_markup: orderKeyboard(orderId, status) });
  // «not modified» — позначка вже така сама, це не помилка
  if (!r.ok && !/not modified/i.test(r.description)) console.error("[telegram] order keyboard:", r.code, r.description);
}
