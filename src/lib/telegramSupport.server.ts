import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { esc } from "@/lib/telegram";
import { sendToClient, supportChatId, tg, type TgResult } from "@/lib/telegramBot.server";
import { formatPhone } from "@/lib/phone";

// Група підтримки: у кожного клієнта бота — своя тема. У ній видно листування з клієнтом
// і короткі кроки: що бот надіслав клієнту сам (натиснув Start, статус, час готовності, оплата) — одним рядком, без тексту повідомлення.

type Admin = ReturnType<typeof createAdminClient>;
export interface BotClient { chat_id: number; phone_norm: string | null; full_name: string | null; username: string | null; topic_id: number | null }
export const BOT_CLIENT_COLS = "chat_id, phone_norm, full_name, username, topic_id";

/** Назва теми клієнта: «Імʼя · 093 728 42 98» (або нік, якщо номера ще не знаємо). До 128 символів — ліміт Telegram. */
function topicName(c: BotClient): string {
  let contact = `id ${c.chat_id}`;
  if (c.phone_norm) contact = formatPhone(c.phone_norm);
  else if (c.username) contact = `@${c.username}`;
  return [c.full_name || "Клієнт", contact].join(" · ").slice(0, 128);
}

async function createTopic(admin: Admin, client: BotClient, support: string): Promise<number | null> {
  const r = await tg<{ message_thread_id: number }>("createForumTopic", { chat_id: support, name: topicName(client) });
  if (!r.ok) { console.error("[telegram] createForumTopic:", r.code, r.description); return null; }
  const topicId = r.result.message_thread_id;
  await admin.from("telegram_clients").update({ topic_id: topicId }).eq("chat_id", client.chat_id);
  client.topic_id = topicId;
  const who = [
    `👤 <b>${esc(client.full_name || "Клієнт")}</b>`,
    client.username ? `@${esc(client.username)}` : null,
    client.phone_norm ? `📞 ${formatPhone(client.phone_norm)}` : "📞 номер ще невідомий (не підписувався на замовлення)",
    "",
    "Відповідайте в цій темі — бот перешле клієнту.",
  ].filter((l) => l !== null).join("\n");
  await tg("sendMessage", { chat_id: support, message_thread_id: topicId, text: who, parse_mode: "HTML" });
  return topicId;
}

/** Надсилає щось у тему клієнта; тему створює за потреби (і заново, якщо її видалили в групі). */
async function intoTopic(admin: Admin, client: BotClient, support: string, send: (topicId: number) => Promise<TgResult<unknown>>): Promise<boolean> {
  const had = client.topic_id != null;
  let topicId = client.topic_id ?? await createTopic(admin, client, support);
  if (topicId == null) return false;
  let r = await send(topicId);
  if (!r.ok && had) {
    console.error("[telegram] send to topic:", r.code, r.description);
    topicId = await createTopic(admin, client, support);
    if (topicId == null) return false;
    r = await send(topicId);
  }
  if (!r.ok) console.error("[telegram] send to topic failed:", r.code, r.description);
  return r.ok;
}

/** Пересилає повідомлення клієнта в його тему. */
export function forwardToTopic(admin: Admin, client: BotClient, support: string, msg: { chat: { id: number }; message_id: number }): Promise<boolean> {
  return intoTopic(admin, client, support, (topicId) => tg("forwardMessage", {
    chat_id: support, message_thread_id: topicId, from_chat_id: msg.chat.id, message_id: msg.message_id,
  }));
}

/** Номер клієнта стал відомий уже після створення теми — оновлюємо її назву (помилку «не змінено» ігноруємо). */
export async function renameTopic(client: BotClient): Promise<void> {
  const support = supportChatId();
  if (!support || client.topic_id == null) return;
  await tg("editForumTopic", { chat_id: support, message_thread_id: client.topic_id, name: topicName(client) });
}

/**
 * Бот пише клієнту (вітання, статус замовлення) і відмічає крок одним рядком у його темі в групі підтримки —
 * щоб персонал бачив, що клієнту пішло, або що не дійшло. Повертає, чи доставлено клієнту.
 * step — короткий опис кроку (без HTML). Запис у тему нічого не ламає: не вийшло — лише запис у лог.
 */
export async function sendToClientLogged(chatId: number | string, html: string, step: string, known?: BotClient | null): Promise<boolean> {
  const delivered = await sendToClient(chatId, html);
  try {
    const support = supportChatId();
    if (!support) return delivered;
    const admin = createAdminClient();
    const client = known ?? (await admin.from("telegram_clients").select(BOT_CLIENT_COLS).eq("chat_id", chatId).maybeSingle()).data as BotClient | null;
    if (!client) return delivered;
    const line = delivered ? `🤖 ${esc(step)}` : `⚠️ <b>Клієнту не доставлено</b> (можливо, він заблокував бота): ${esc(step)}`;
    await intoTopic(admin, client, support, (topicId) => tg("sendMessage", {
      chat_id: support, message_thread_id: topicId, text: line, parse_mode: "HTML", disable_notification: true,
    }));
  } catch (e) {
    console.error("[telegram] topic copy failed:", (e as Error).message);
  }
  return delivered;
}
