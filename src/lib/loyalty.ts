// Бонусна програма: правила й розрахунок прогресу. Спільне для сервера, кабінету клієнта й адмінки.
// Тут НЕМАЄ назв подарунків: клієнтові їх наперед не показуємо (вони в features/admin/loyaltyGifts.ts).
//
// Правила v1 (рішення власників, 20–21.12.2026):
//  • клієнт = номер телефону; у прогрес ідуть замовлення зі статусом «Видано» за весь час;
//  • рахуємо суму товарів (subtotal) — без доставки; оплачене сертифікатом чи з промокодом теж рахується;
//  • персонал набирає на 50% більше для того самого рівня;
//  • повтори за місяць: замовлення від 2000 грн; 3-тє — подарунок, 4-те — −5%, 5-те — −10% на наступне замовлення;
//  • нагороди не згоряють, видає співробітник вручну (адмінка → Клієнти → Подарунки).

export const LOYALTY_LEVELS = [
  { key: "beginner", title: "Початківець", amount: 2000 },
  { key: "bronze", title: "Бронза", amount: 5000 },
  { key: "silver", title: "Срібло", amount: 10000 },
  { key: "gold", title: "Золото", amount: 20000 },
  { key: "platinum", title: "Платина", amount: 35000 },
  { key: "diamond", title: "Діамант", amount: 50000 },
  { key: "vip", title: "VIP", amount: 80000 },
] as const;
export type LoyaltyLevelKey = (typeof LOYALTY_LEVELS)[number]["key"];

export const LOYALTY_STAFF_FACTOR = 1.5;
export const LOYALTY_MONTH_MIN = 2000;                 // мінімальна сума замовлення, щоб воно рахувалось у повторах
export const LOYALTY_MONTH_STEPS = [3, 4, 5] as const; // на якому замовленні за місяць є нагорода
/** Чи бачить програму клієнт (блок у кабінеті й повідомлення бота). Поки false — програма ведеться лише в адмінці. */
export const LOYALTY_PUBLIC = false;
export const LOYALTY_MONTH_FROM = "2026-12";           // повтори рахуємо з місяця запуску

export interface LoyaltyOrder { status: string; subtotal: number; createdAt: string; userId?: string | null }
export interface LoyaltyReward { key: string; kind: "level" | "month"; level?: LoyaltyLevelKey; month?: string; step?: number }
export interface LoyaltyState {
  sum: number;          // сума виданих замовлень (товари)
  sumAccount: number;   // з них оформлено з акаунта
  sumGuest: number;     // … без реєстрації
  staff: boolean;
  levels: { key: LoyaltyLevelKey; title: string; amount: number; reached: boolean }[];
  next: { title: string; amount: number; left: number } | null;
  month: string;        // «2026-12» — поточний місяць (Київ)
  monthCount: number;   // замовлень від 2000 грн цього місяця
  rewards: LoyaltyReward[]; // усе, що клієнтові належить (і видане, і ні)
}

const kyivMonth = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit" });
/** «2026-12» — календарний місяць за київським часом. */
export const loyaltyMonth = (at: Date | string) => kyivMonth.format(typeof at === "string" ? new Date(at) : at).slice(0, 7);

export const levelAmount = (amount: number, staff: boolean) => (staff ? Math.round(amount * LOYALTY_STAFF_FACTOR) : amount);

/** Стан програми для одного клієнта за його замовленнями. */
export function loyaltyState(orders: LoyaltyOrder[], staff = false, now: Date = new Date()): LoyaltyState {
  let sumAccount = 0, sumGuest = 0;
  const perMonth = new Map<string, number>();
  for (const o of orders) {
    if (o.status !== "done") continue;
    if (o.userId) sumAccount += o.subtotal; else sumGuest += o.subtotal;
    if (o.subtotal >= LOYALTY_MONTH_MIN) {
      const m = loyaltyMonth(o.createdAt);
      if (m >= LOYALTY_MONTH_FROM) perMonth.set(m, (perMonth.get(m) ?? 0) + 1);
    }
  }
  const sum = sumAccount + sumGuest;
  const levels = LOYALTY_LEVELS.map((l) => { const amount = levelAmount(l.amount, staff); return { key: l.key, title: l.title, amount, reached: sum >= amount }; });
  const nx = levels.find((l) => !l.reached);
  const rewards: LoyaltyReward[] = levels.filter((l) => l.reached).map((l) => ({ key: `level:${l.key}`, kind: "level", level: l.key }));
  for (const [m, n] of [...perMonth].sort()) {
    for (const step of LOYALTY_MONTH_STEPS) if (n >= step) rewards.push({ key: `month:${m}:${step}`, kind: "month", month: m, step });
  }
  const month = loyaltyMonth(now);
  return {
    sum, sumAccount, sumGuest, staff, levels,
    next: nx ? { title: nx.title, amount: nx.amount, left: Math.max(0, nx.amount - sum) } : null,
    month, monthCount: perMonth.get(month) ?? 0, rewards,
  };
}

const MONTHS_UK = ["січень", "лютий", "березень", "квітень", "травень", "червень", "липень", "серпень", "вересень", "жовтень", "листопад", "грудень"];
/** За що нагорода — без назви подарунка: «рівень Бронза», «3-тє замовлення за грудень». */
export function rewardReason(r: LoyaltyReward): string {
  if (r.kind === "level") return `рівень «${LOYALTY_LEVELS.find((l) => l.key === r.level)?.title ?? r.level}»`;
  const ord = r.step === 3 ? "3-тє" : `${r.step}-те`;
  return `${ord} замовлення за ${MONTHS_UK[Number(r.month!.slice(5)) - 1]}`;
}
