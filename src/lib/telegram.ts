// Відправка повідомлень у Telegram через Bot API.
// Викликається ЛИШЕ на сервері (route handlers). Токен — у env, у браузер не потрапляє.

const API = "https://api.telegram.org";

export function isTelegramConfigured(): boolean {
  return Boolean(process.env.TELEGRAM_BOT_TOKEN && process.env.TELEGRAM_CHAT_ID);
}

/**
 * Надсилає текст у налаштований чат/групу.
 * Повертає true/false — помилка тут не повинна ламати основний сценарій.
 */
export async function sendTelegramMessage(text: string): Promise<boolean> {
  return (await sendTelegramMessageId(text)) !== null;
}

/** Те саме, але повертає message_id (null — не надіслано); extra — напр. reply_markup із кнопками. */
export async function sendTelegramMessageId(text: string, extra: Record<string, unknown> = {}): Promise<number | null> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const chatId = process.env.TELEGRAM_CHAT_ID;
  if (!token || !chatId) {
    console.warn("[telegram] TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID не задані — пропуск.");
    return null;
  }

  try {
    const res = await fetch(`${API}/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        ...extra,
      }),
    });
    if (!res.ok) {
      const body = await res.text();
      console.error("[telegram] sendMessage failed:", res.status, body);
      return null;
    }
    const j = (await res.json().catch(() => null)) as { result?: { message_id?: number } } | null;
    return j?.result?.message_id ?? 0;
  } catch (err) {
    console.error("[telegram] sendMessage error:", err);
    return null;
  }
}

/** Екранування для HTML parse_mode. */
export function esc(s: string): string {
  return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}
