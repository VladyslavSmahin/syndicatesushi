import "server-only";

// Клієнтська частина бота: особисті повідомлення клієнтам (статус замовлення) і група підтримки з темами.
// Той самий бот (TELEGRAM_BOT_TOKEN), що шле замовлення персоналу — див. lib/telegram.ts.
// Бот НЕ може написати людині першим: клієнт має сам натиснути Start (посилання t.me/<бот>?start=<токен>).

const API = "https://api.telegram.org";

export type TgResult<T> = { ok: true; result: T } | { ok: false; code: number; description: string };

/** Виклик методу Bot API. Не кидає винятків — повертає { ok:false } з описом від Telegram. */
export async function tg<T = unknown>(method: string, payload: Record<string, unknown>): Promise<TgResult<T>> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return { ok: false, code: 0, description: "TELEGRAM_BOT_TOKEN не задано" };
  try {
    const res = await fetch(`${API}/bot${token}/${method}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    });
    const j = (await res.json().catch(() => null)) as { ok?: boolean; result?: T; error_code?: number; description?: string } | null;
    if (j?.ok) return { ok: true, result: j.result as T };
    return { ok: false, code: j?.error_code ?? res.status, description: j?.description ?? `HTTP ${res.status}` };
  } catch (e) {
    return { ok: false, code: 0, description: (e as Error).message };
  }
}

/** Група підтримки з темами (форум). null — не налаштовано. */
export const supportChatId = (): string | null => process.env.TELEGRAM_SUPPORT_CHAT_ID?.trim() || null;

/** Особисте повідомлення клієнту (HTML). false — не доставлено (напр. клієнт заблокував бота). */
export async function sendToClient(chatId: number | string, html: string, extra: Record<string, unknown> = {}): Promise<boolean> {
  const r = await tg("sendMessage", { chat_id: chatId, text: html, parse_mode: "HTML", disable_web_page_preview: true, ...extra });
  if (!r.ok) console.error("[telegram] sendToClient failed:", r.code, r.description);
  return r.ok;
}
