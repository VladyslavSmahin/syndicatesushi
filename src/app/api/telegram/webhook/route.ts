import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { esc } from "@/lib/telegram";
import { sendToClient, supportChatId, tg } from "@/lib/telegramBot.server";
import { notifyCustomerOrder, orderEventHtml } from "@/lib/orderNotify.server";
import { orderKeyboard, orderTimeKeyboard, parseOrderButton, setOrderKeyboard } from "@/lib/orderButtons.server";
import { kyivNow } from "@/lib/kyivTime";
import { ORDER_STATUS_LABEL, UUID_RE, canMoveStatus, hhmm, isActiveOrder, isOrderStatus, type OrderStatus } from "@/lib/orderStatus";
import { fetchContacts } from "@/features/contacts.server";
import { sitePhones } from "@/lib/contacts";
import { BOT_CLIENT_COLS, forwardToTopic, renameTopic, sendToClientLogged, type BotClient } from "@/lib/telegramSupport.server";

export const runtime = "nodejs";

// Вебхук клієнтського бота (Telegram → POST сюди). Перевіряємо секрет із заголовка — його знає лише Telegram
// (задається в setWebhook). Завжди відповідаємо 200, інакше Telegram повторюватиме те саме оновлення.
//
//  • особистий чат, /start <токен замовлення> — підписка на статус: запамʼятовуємо чат за номером із замовлення
//  • особистий чат, будь-що інше — звернення в підтримку: пересилаємо в тему клієнта в групі підтримки
//  • група підтримки, повідомлення в темі від людини — відповідь клієнту
//  • робочий чат замовлень, кнопка статусу під замовленням — міняємо статус (без нових повідомлень у чат)

interface TgUser { id: number; is_bot?: boolean; first_name?: string; last_name?: string; username?: string }
interface TgMessage {
  message_id: number;
  chat: { id: number; type: string };
  from?: TgUser;
  text?: string;
  message_thread_id?: number;
  [k: string]: unknown;
}

interface TgCallback { id: string; from: TgUser; data?: string; message?: { message_id: number; chat: { id: number } } }

type Admin = ReturnType<typeof createAdminClient>;
type Client = BotClient;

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
  let update: { message?: TgMessage; callback_query?: TgCallback };
  try { update = await req.json(); } catch { return NextResponse.json({ ok: true }); }

  try {
    if (update.callback_query) await onOrderButton(update.callback_query);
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
    .select(BOT_CLIENT_COLS).single();
  if (error) { console.error("[telegram] upsert client:", error.message); return null; }
  return data as Client;
}

async function onPrivate(msg: TgMessage) {
  const admin = createAdminClient();
  const text = msg.text?.trim() ?? "";

  if (text.startsWith("/start")) {
    const token = text.split(/\s+/)[1] ?? "";
    if (!UUID_RE.test(token)) {
      const c = await upsertClient(admin, msg);
      await sendToClientLogged(msg.chat.id, WELCOME + HOW_TO_TRACK, "Клієнт натиснув Start (без замовлення)", c);
      return;
    }
    const { data: order } = await admin.from("orders")
      .select("id, status, total, delivery_type, ready_time, paid_at, track_token, tg_chat_id, phone_norm, user_id")
      .eq("track_token", token).maybeSingle();
    if (!order) {
      const c = await upsertClient(admin, msg);
      await sendToClientLogged(msg.chat.id, WELCOME + "\n\nЗамовлення за цим посиланням не знайшли — можливо, воно застаріло." + HOW_TO_TRACK, "Клієнт натиснув Start — замовлення за посиланням не знайдено", c);
      return;
    }
    const c = await upsertClient(admin, msg, { phone_norm: order.phone_norm, user_id: order.user_id });
    if (c?.topic_id != null) await renameTopic(c); // тема могла бути створена ще без номера
    // це замовлення + інші незавершені на той самий номер — статуси підуть у цей чат
    await admin.from("orders").update({ tg_chat_id: msg.chat.id }).eq("id", order.id);
    if (order.phone_norm) {
      await admin.from("orders").update({ tg_chat_id: msg.chat.id })
        .eq("phone_norm", order.phone_norm).in("status", ["new", "confirmed", "ready"]);
    }
    const status = orderEventHtml({ ...order, tg_chat_id: msg.chat.id }, "status");
    const tail = isOrderStatus(order.status) && isActiveOrder(order.status)
      ? "\n\nЩойно статус зміниться — напишемо сюди." : "";
    // з цього моменту в групі підтримки є тема клієнта, і в ній видно кроки: що бот йому надіслав
    const label = isOrderStatus(order.status) ? ORDER_STATUS_LABEL[order.status] : order.status;
    await sendToClientLogged(msg.chat.id, `${WELCOME}\n\n${status ?? ""}${tail}`,
      `Клієнт натиснув Start — стежить за замовленням на ${Number(order.total)} грн, статус «${label}»`, c);
    return;
  }

  // ---- звернення в підтримку ----
  const client = await upsertClient(admin, msg);
  const support = supportChatId();
  if (!client || !support) {
    await sendToClient(msg.chat.id, "Зараз не можемо прийняти повідомлення тут. Зателефонуйте нам, будь ласка — номер є на сайті.");
    return;
  }
  const delivered = await forwardToTopic(admin, client, support, msg);
  if (!delivered) {
    await sendToClient(msg.chat.id, "Не вдалося передати повідомлення. Спробуйте ще раз трохи згодом або зателефонуйте нам.");
    return;
  }
  // автовідповідь — не на кожне повідомлення, а раз на розмову (не частіше ніж раз на NOTICE_EVERY_MS)
  const { data: seen } = await admin.from("telegram_clients").select("support_notice_at").eq("chat_id", msg.chat.id).maybeSingle();
  const last = seen?.support_notice_at ? Date.parse(seen.support_notice_at as string) : 0;
  if (Date.now() - last < NOTICE_EVERY_MS) return;
  if (await sendToClient(msg.chat.id, await supportNotice())) {
    await admin.from("telegram_clients").update({ support_notice_at: new Date().toISOString() }).eq("chat_id", msg.chat.id);
  }
}

const NOTICE_EVERY_MS = 30 * 60 * 1000; // не частіше ніж двічі на годину

/** Автовідповідь на звернення: передали, відповімо; якщо довго — можна зателефонувати (номери з контактів сайту). */
async function supportNotice(): Promise<string> {
  let phones: string[] = [];
  try { phones = sitePhones(await fetchContacts()).filter(Boolean); } catch { /* без номерів */ }
  const call = phones.length
    ? `Якщо питання термінове — зателефонуйте нам: <b>${phones.map(esc).join("</b>, <b>")}</b>.`
    : "Якщо питання термінове — зателефонуйте нам, номер є на сайті.";
  return [
    "Дякуємо, повідомлення передали 🙌",
    "Співробітник відповість тут, у цьому чаті, щойно зможе.",
    "Якщо відповідь затримується — можливо, саме зараз ми готуємо замовлення для вас 🍣",
    call,
  ].join("\n\n");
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

/** Хто натиснув кнопку — для журналу замовлення (тригер orders_log_events): «tg|@нік (Імʼя)|мітка часу». */
function tgActor(u: TgUser): string {
  const name = fullName(u);
  const who = u.username ? `@${u.username}${name ? ` (${name})` : ""}` : `${name ?? "без імені"} · id ${u.id}`;
  return `tg|${who.replace(/\|/g, " ").slice(0, 80)}|${Date.now()}`;
}

/** Кнопки під замовленням у робочому чаті: статус (лише вперед) і час готовності. Клієнту йде сповіщення, у чат нічого не пишемо. */
async function onOrderButton(q: TgCallback) {
  const answer = (text: string, alert = false) => tg("answerCallbackQuery", { callback_query_id: q.id, text, show_alert: alert });
  const b = parseOrderButton(q.data);
  // кнопки діють лише в робочому чаті замовлень: переслане кудись повідомлення статус не змінить
  const staffChat = process.env.TELEGRAM_CHAT_ID;
  if (!b || !staffChat || String(q.message?.chat.id) !== String(staffChat)) { await answer("Кнопка тут не працює"); return; }
  const admin = createAdminClient();
  const { data: order } = await admin.from("orders").select("id, status, scheduled_time").eq("id", b.orderId).maybeSingle();
  if (!order || !isOrderStatus(order.status)) { await answer("Замовлення не знайдено", true); return; }
  const msgId = q.message?.message_id;
  const from: OrderStatus = order.status;

  if (b.kind === "back") { await setOrderKeyboard(msgId, orderKeyboard(order.id, from)); await answer(""); return; }

  const to: OrderStatus = b.kind === "time" ? "confirmed" : b.status;
  if (from === to) { await answer(`Уже «${ORDER_STATUS_LABEL[to]}»`); await setOrderKeyboard(msgId, orderKeyboard(order.id, from)); return; }
  if (!canMoveStatus(from, to)) {
    await answer(`Зараз «${ORDER_STATUS_LABEL[from]}» — назад статус не повертається`, true);
    await setOrderKeyboard(msgId, orderKeyboard(order.id, from)); // клавіатура могла застаріти
    return;
  }
  const clientTime = hhmm(order.scheduled_time);
  // «В процесі» — спершу питаємо, на котру буде готове
  if (b.kind === "status" && to === "confirmed") {
    await setOrderKeyboard(msgId, orderTimeKeyboard(order.id, clientTime));
    await answer("Коли буде готове?");
    return;
  }
  let readyTime: string | null = null;
  if (b.kind === "time") {
    if (b.pick === "client") readyTime = clientTime;
    else if (b.pick > 0) {
      const t = Math.min(23 * 60 + 55, Math.ceil((kyivNow().minutes + b.pick) / 5) * 5); // округлюємо до 5 хв
      readyTime = `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
    }
  }
  // .eq("status", from) — якщо статус тим часом змінили на дошці, нічого не перезаписуємо
  const { data: done, error } = await admin.from("orders")
    .update({ status: to, ...(readyTime ? { ready_time: readyTime } : {}), last_actor: tgActor(q.from) }) // хто натиснув — у журнал замовлення
    .eq("id", order.id).eq("status", from).select("id");
  if (error || !done?.length) {
    if (error) console.error("[telegram] order button:", error.message);
    await answer(error ? "Не вдалося змінити статус — спробуйте в адмінці" : "Статус уже змінили — оновлюю кнопки", true);
    const { data: now } = await admin.from("orders").select("status").eq("id", order.id).maybeSingle();
    if (now) await setOrderKeyboard(msgId, orderKeyboard(order.id, now.status));
    return;
  }
  await answer(`${ORDER_STATUS_LABEL[to]}${readyTime ? ` · готове о ${readyTime}` : ""}`);
  // сповіщення клієнту + кнопки під повідомленням (номер повідомлення беремо з бази, а якщо його там немає — з самої кнопки)
  await notifyCustomerOrder(order.id, "status", msgId);
}
