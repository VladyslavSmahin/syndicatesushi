import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { esc } from "@/lib/telegram";
import { sendToClient, supportChatId, tg } from "@/lib/telegramBot.server";
import { orderEventHtml } from "@/lib/orderNotify.server";
import { UUID_RE, isActiveOrder, isOrderStatus } from "@/lib/orderStatus";
import { formatPhone } from "@/lib/phone";

export const runtime = "nodejs";

// Вебхук клієнтського бота (Telegram → POST сюди). Перевіряємо секрет із заголовка — його знає лише Telegram
// (задається в setWebhook). Завжди відповідаємо 200, інакше Telegram повторюватиме те саме оновлення.
//
//  • особистий чат, /start <токен замовлення> — підписка на статус: запамʼятовуємо чат за номером із замовлення
//  • особистий чат, будь-що інше — звернення в підтримку: пересилаємо в тему клієнта в групі підтримки
//  • група підтримки, повідомлення в темі від людини — відповідь клієнту

interface TgUser { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }
interface TgMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
  message_thread_id?: number;
  [k: string]: unknown;
}

type Admin = ReturnType<typeof createAdminClient>;
interface Client { chat_id: number; phone_norm: string | null; full_name: string | null; username: string | null; topic_id: number | null }

const WELCOME =
  "Вітаємо в <b>Sushi Syndicate</b> 🍣\n\n" +
  "Тут ми повідомляємо про статус ваших замовлень: прийняли й готуємо, готове.\n" +
  "А ще сюди можна написати нам — відповімо в цьому ж чаті.";
const HOW_TO_TRACK =
  "\n\nЩоб отримувати статус, після оформлення замовлення на сайті натисніть «Стежити в Telegram».";

/** Службові повідомлення групи (створено тему, додано учасника…) клієнту не пересилаємо. */
const CONTENT_KEYS = ["text", "photo", "voice", "video", "video_note", "document", "audio", "sticker", "animation", "location", "contact"];
const hasContent = (m: TgMessage) => CONTENT_KEYS.some((k) => m[k] != null);

const fullName = (u?: TgUser) => [u?.first_name, u?.last_name].filter(Boolean).join(" ").trim() || null;

export async function POST(req: Request) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (!secret || req.headers.get("x-telegram-bot-api-secret-token") !== secret) {
    return NextResponse.json({ ok: false }, { status: 401 });
  }
  let update: { message?: TgMessage };
  try { update = await req.json(); } catch { return NextResponse.json({ ok: true }); }

  try {
    const msg = update.message;
    if (msg?.from && !msg.from.is_bot) {
      if (msg.chat.type === "private") await onPrivate(msg);
      else if (String(msg.chat.id) === supportChatId()) await onSupportGroup(msg);
    }
  } catch (e) {
    console.error("[telegram webhook]", (e as Error).message);
  }
  return NextResponse.json({ ok: true });
}

/** Запис клієнта бота: створюємо або оновлюємо імʼя/нік; номер — лише якщо передали (не затираємо відомий). */
async function upsertClient(admin: Admin, msg: TgMessage, patch: { phone_norm?: string | null; user_id?: string | null } = {}): Promise<Client | null> {
  const row = {
    chat_id: msg.chat.id,
    username: msg.from?.username ?? null,
    full_name: fullName(msg.from),
    last_seen_at: new Date().toISOString(),
    ...(patch.phone_norm ? { phone_norm: patch.phone_norm } : {}),
    ...(patch.user_id ? { user_id: patch.user_id } : {}),
  };
  const { data, error } = await admin.from("telegram_clients").upsert(row, { onConflict: "chat_id" })
    .select("chat_id, phone_norm, full_name, username, topic_id").single();
  if (error) { console.error("[telegram] upsert client:", error.message); return null; }
  return data as Client;
}

async function onPrivate(msg: TgMessage) {
  const admin = createAdminClient();
  const text = msg.text?.trim() ?? "";

  if (text.startsWith("/start")) {
    const token = text.split(/\s+/)[1] ?? "";
    if (!UUID_RE.test(token)) {
      await upsertClient(admin, msg);
      await sendToClient(msg.chat.id, WELCOME + HOW_TO_TRACK);
      return;
    }
    const { data: order } = await admin.from("orders")
      .select("id, status, total, delivery_type, ready_time, paid_at, track_token, tg_chat_id, phone_norm, user_id")
      .eq("track_token", token).maybeSingle();
    if (!order) {
      await upsertClient(admin, msg);
      await sendToClient(msg.chat.id, WELCOME + "\n\nЗамовлення за цим посиланням не знайшли — можливо, воно застаріло." + HOW_TO_TRACK);
      return;
    }
    await upsertClient(admin, msg, { phone_norm: order.phone_norm, user_id: order.user_id });
    // це замовлення + інші незавершені на той самий номер — статуси підуть у цей чат
    await admin.from("orders").update({ tg_chat_id: msg.chat.id }).eq("id", order.id);
    if (order.phone_norm) {
      await admin.from("orders").update({ tg_chat_id: msg.chat.id })
        .eq("phone_norm", order.phone_norm).in("status", ["new", "confirmed", "ready"]);
    }
    const status = orderEventHtml({ ...order, tg_chat_id: msg.chat.id }, "status");
    const tail = isOrderStatus(order.status) && isActiveOrder(order.status)
      ? "\n\nЩойно статус зміниться — напишемо сюди." : "";
    await sendToClient(msg.chat.id, `${WELCOME}\n\n${status ?? ""}${tail}`);
    return;
  }

  // ---- звернення в підтримку ----
  const client = await upsertClient(admin, msg);
  const support = supportChatId();
  if (!client || !support) {
    await sendToClient(msg.chat.id, "Зараз не можемо прийняти повідомлення тут. Зателефонуйте нам, будь ласка — номер є на сайті.");
    return;
  }
  const firstTime = client.topic_id == null;
  const delivered = await forwardToTopic(admin, client, support, msg);
  if (!delivered) {
    await sendToClient(msg.chat.id, "Не вдалося передати повідомлення. Спробуйте ще раз трохи згодом або зателефонуйте нам.");
  } else if (firstTime) {
    await sendToClient(msg.chat.id, "Дякуємо, повідомлення передали. Відповімо тут, у цьому чаті.");
  }
}

/** Назва теми клієнта: «Імʼя · 093 728 42 98» (або нік, якщо номера ще не знаємо). До 128 символів — ліміт Telegram. */
function topicName(c: Client): string {
  let contact = `id ${c.chat_id}`;
  if (c.phone_norm) contact = formatPhone(c.phone_norm);
  else if (c.username) contact = `@${c.username}`;
  return [c.full_name || "Клієнт", contact].join(" · ").slice(0, 128);
}

async function createTopic(admin: Admin, client: Client, support: string): Promise<number | null> {
  const r = await tg<{ message_thread_id: number }>("createForumTopic", { chat_id: support, name: topicName(client) });
  if (!r.ok) { console.error("[telegram] createForumTopic:", r.code, r.description); return null; }
  const topicId = r.result.message_thread_id;
  await admin.from("telegram_clients").update({ topic_id: topicId }).eq("chat_id", client.chat_id);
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

/** Пересилає повідомлення клієнта в його тему; тему створює за потреби (і заново, якщо її видалили). */
async function forwardToTopic(admin: Admin, client: Client, support: string, msg: TgMessage): Promise<boolean> {
  const send = (topicId: number) => tg("forwardMessage", {
    chat_id: support, message_thread_id: topicId, from_chat_id: msg.chat.id, message_id: msg.message_id,
  });
  let topicId = client.topic_id ?? await createTopic(admin, client, support);
  if (topicId == null) return false;
  let r = await send(topicId);
  if (!r.ok && client.topic_id != null) {
    // тему могли видалити в групі — створюємо нову й пробуємо ще раз
    console.error("[telegram] forward to topic:", r.code, r.description);
    topicId = await createTopic(admin, client, support);
    if (topicId == null) return false;
    r = await send(topicId);
  }
  if (!r.ok) console.error("[telegram] forward failed:", r.code, r.description);
  return r.ok;
}

/** Повідомлення співробітника в темі клієнта → копія клієнту в особистий чат. */
async function onSupportGroup(msg: TgMessage) {
  if (!msg.message_thread_id || !hasContent(msg)) return;
  const admin = createAdminClient();
  const { data: client } = await admin.from("telegram_clients").select("chat_id").eq("topic_id", msg.message_thread_id).maybeSingle();
  if (!client) return; // загальна тема або тема не клієнта
  const r = await tg("copyMessage", { chat_id: client.chat_id, from_chat_id: msg.chat.id, message_id: msg.message_id });
  if (!r.ok) {
    await tg("sendMessage", {
      chat_id: msg.chat.id, message_thread_id: msg.message_thread_id, reply_to_message_id: msg.message_id,
      text: `⚠️ Клієнту не доставлено: ${r.description}`,
    });
  }
}
