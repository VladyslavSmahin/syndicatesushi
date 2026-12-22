// Що саме дарувати за кожну нагороду. Лише для адмінки: клієнт бачить тільки «на вас чекає подарунок».
// Подарунки — від власниці (20.12.2026), ще можуть змінюватися; правила й пороги — у lib/loyalty.ts.
import type { LoyaltyLevelKey, LoyaltyReward } from "@/lib/loyalty";

export const LEVEL_GIFT: Record<LoyaltyLevelKey, string> = {
  beginner: "Вода",
  bronze: "Філадельфія з лососем",
  silver: "Бургер з лососем",
  gold: "Сет Syndicate",
  platinum: "Сет «Нічний» на 4 роли",
  diamond: "Сет Syndicate на 4 роли",
  vip: "Сет XXL на 8 ролів + VIP-статус",
};
export const MONTH_GIFT: Record<number, string> = {
  3: "Вода",
  4: "Знижка −5% на наступне замовлення",
  5: "Знижка −10% на наступне замовлення",
};
export const giftTitle = (r: LoyaltyReward) => (r.kind === "level" ? LEVEL_GIFT[r.level!] : MONTH_GIFT[r.step!]) ?? "Подарунок";
