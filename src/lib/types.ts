// Типи даних сайту. Узгоджені зі схемою БД (див. ARCHITECTURE.md §4).
// Поки що джерело — статичні дані (src/data/site.ts). Пізніше замінимо на Supabase.

import type { PromoRule } from "@/lib/promoPrice";

export type Badge = "ХІТ" | "НОВЕ" | "";

/** Харчова цінність порції (сума по інгредієнтах з урахуванням грамовки). */
export interface Portion {
  /** сумарна вага, г */
  weight: number;
  kcal: number;
  protein: number;
  fat: number;
  carbs: number;
}

export interface Product {
  /** ідентифікатор товару (рядок — узгоджено з адмін-сховищем / майбутніми uuid Supabase) */
  id: string;
  name: string;
  /** ЧПУ-адреса товару: /menu/<slug> */
  slug: string;
  /** короткий опис на картці */
  desc: string;
  /** повний опис у модалці */
  fullDesc: string;
  /** склад текстом */
  composition: string;
  /** поточна ціна (акційна, якщо на товар діє активна акція) */
  price: number;
  /** звичайна ціна до акції (показуємо закресленою); відсутня — акції немає */
  oldPrice?: number;
  /** кінець дії акції (ISO), якщо задано — для розмітки priceValidUntil */
  promoUntil?: string;
  /** акції на товар (з датами й щоденним вікном); price при цьому — звичайна ціна.
   *  Діючу ціну рахує withPromoPrices (lib/promoPrice) — на сайті наживо, щоб «до 16:00» перемикалось вчасно. */
  promoRules?: PromoRule[];
  /** напр. "290 г" */
  weight: string;
  /** напр. "8 шт" */
  pieces: string;
  /** бейдж картки; «ХІТ» також додає товар у блок «Хіти меню» */
  badge: Badge;
  /** основна категорія (slug) */
  category: string;
  /** підкатегорія в межах категорії (slug); напр. тип ролу. Опційно. */
  subcategory?: string;
  /** інгредієнти для фільтрації (нижній регістр) */
  ingredients: string[];
  /** шлях до фото або null (плейсхолдер) */
  photo: string | null;
  /** розрахована харчова цінність порції (якщо вказана грамовка інгредієнтів) */
  portion?: Portion;
}

export interface Promo {
  id: string;
  bannerImage: string;
  label: string;
  title: string;
  price: number;
  oldPrice: number;
  /** id товару з каталогу, який додається в кошик */
  linkedItemId: string;
}

/** Банер головної сторінки (Hero-слайдер): картинка; якщо привʼязано товар — клік кладе його в кошик. */
export interface Banner {
  id: string;
  /** публічний URL зображення (WebP у R2) */
  image: string;
  /** id товару, який клік по банеру додає в кошик (може бути прихований з меню) */
  productId?: string;
}

export interface NavCategory {
  id: string;
  label: string;
  filter?: { category?: string; badge?: Badge };
  scrollTo?: string;
}

export interface CartItem {
  id: string;
  name: string;
  price: number;
  /** звичайна ціна до акції (закреслена в кошику); відсутня — акції немає */
  oldPrice?: number;
  qty: number;
}
