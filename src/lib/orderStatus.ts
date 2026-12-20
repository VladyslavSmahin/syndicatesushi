// Статуси замовлення — одне джерело для дошки, кабінету, сторінки стеження, пушів і бота.
// Значення збігаються з orders.status у БД (міграція 20261220130000).

// confirmed = «В процесі»: прийняли й готуємо (окремі «Прийнято» і «Готується» обʼєднано — рішення власника, 2026-12-20).
export type OrderStatus = "new" | "confirmed" | "ready" | "done" | "canceled";

/** Робочий потік (без «скасовано»): у цьому порядку замовлення рухається дошкою. */
export const ORDER_FLOW: OrderStatus[] = ["new", "confirmed", "ready", "done"];

/**
 * Життєвий цикл іде лише вперед (рішення власника, 2026-12-20): нове → в процесі → готово → видано.
 * Назад статус не повертається; скасувати можна, доки не видано; видане й скасоване — остаточні.
 */
export function canMoveStatus(from: OrderStatus, to: OrderStatus): boolean {
  if (from === "done" || from === "canceled") return false;
  if (to === "canceled") return true;
  return ORDER_FLOW.indexOf(to) > ORDER_FLOW.indexOf(from);
}

/** «Буде готове через…» — швидкі варіанти в хвилинах (дошка й кнопки в Telegram). */
export const READY_PRESETS_MIN = [30, 45, 60, 90];

/** Підписи для персоналу. */
export const ORDER_STATUS_LABEL: Record<OrderStatus, string> = {
  new: "Нове", confirmed: "В процесі", ready: "Готово", done: "Видано", canceled: "Скасовано",
};

/** Короткі підписи для клієнта (мітка в кабінеті, кроки на сторінці стеження). */
export const CUSTOMER_STATUS_SHORT: Record<OrderStatus, string> = {
  new: "Отримано", confirmed: "Готується", ready: "Готове", done: "Видано", canceled: "Скасовано",
};

export const isOrderStatus = (v: unknown): v is OrderStatus =>
  typeof v === "string" && (v in ORDER_STATUS_LABEL);

/** Замовлення ще «в русі» — клієнту є за чим стежити. */
export const isActiveOrder = (s: OrderStatus) => s !== "done" && s !== "canceled";

export interface StatusContext {
  deliveryType: "delivery" | "pickup";
  /** «18:30» або null */
  readyTime: string | null;
  total?: number;
}

/** Що бачить клієнт: короткий заголовок і пояснення (сайт, пуш, Telegram). */
export function customerStatusText(status: OrderStatus, c: StatusContext): { title: string; body: string } {
  const at = c.readyTime ? ` Буде готове о ${c.readyTime}.` : "";
  switch (status) {
    case "new":
      return { title: "Замовлення отримано", body: "Ми побачили ваше замовлення й скоро його приймемо." };
    case "confirmed":
      return { title: "Замовлення прийнято, готуємо", body: `Ми взяли замовлення в роботу.${at}` };
    case "ready":
      return c.deliveryType === "delivery"
        ? { title: "Замовлення готове", body: "Передаємо курʼєру — скоро буде у вас." }
        : { title: "Замовлення готове", body: "Чекаємо на вас — можна забирати." };
    case "done":
      return { title: "Замовлення видано", body: "Дякуємо, що обрали нас! Смачного." };
    case "canceled":
      return { title: "Замовлення скасовано", body: "Якщо це помилка — зателефонуйте нам, усе виправимо." };
  }
}

/** «18:30:00» з БД → «18:30»; не час → null. */
export const hhmm = (v: unknown): string | null =>
  typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d/.test(v) ? v.slice(0, 5) : null;

export const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** Посилання «Стежити в Telegram» для замовлення; null — бот не налаштований. */
export function telegramTrackUrl(token: string): string | null {
  const bot = process.env.NEXT_PUBLIC_TELEGRAM_BOT?.replace(/^@/, "");
  return bot ? `https://t.me/${bot}?start=${token}` : null;
}
