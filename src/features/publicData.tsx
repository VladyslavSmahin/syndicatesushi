"use client";

// Публічні дані каталогу (товари / категорії / підкатегорії), завантажені з Supabase
// на сервері (RSC) і передані сюди як value. Хуки повторюють сигнатури колишніх
// localStorage-сторів, щоб публічні компоненти змінювались мінімально.

import { DEFAULT_TIKTOK, type TikTokBlock } from "@/lib/tiktok";
import { createContext, useContext, useEffect, useMemo, useState } from "react";
import { promoStateKey, withPromoPrices } from "@/lib/promoPrice";
import { sortSetsByPrice } from "@/lib/sortSets";
import type { Product, Promo, Banner, NavCategory } from "@/lib/types";
import { DEFAULT_DELIVERY, type DeliverySettings } from "@/lib/delivery";
import { GLOSSARY_DEFAULTS, type Glossary } from "@/lib/glossary";
import { CONTACTS_DEFAULTS, type SiteContacts } from "@/lib/contacts";
import { DEFAULT_SEO_BLOCK, type SeoBlock } from "@/lib/seoBlock";
import { DEFAULT_HERO_BG, type HeroBg } from "@/lib/heroBg";

export interface PubCategory {
  id: string;
  name: string;
  slug: string;
  sortOrder: number;
  showInNav: boolean;
  isActive: boolean;
}

export interface PubSubcategory {
  id: string;
  categorySlug: string;
  name: string;
  slug: string;
  sortOrder: number;
}

export interface PubReview {
  id: string;
  authorName: string;
  rating: number | null;
  text: string;
  createdAt: string;
}

export interface PublicData {
  catalog: Product[];
  /** товари поза меню, які все одно можна замовити (привʼязані до банерів) */
  extraProducts?: Product[];
  categories: PubCategory[];
  subcategories: PubSubcategory[];
  promos: Promo[];
  banners: Banner[];
  delivery: DeliverySettings;
  navSpecials: NavCategory[];
  glossary: Glossary;
  contacts: SiteContacts;
  seoBlock: SeoBlock;
  heroBg: HeroBg;
  tiktok: TikTokBlock;
  reviews: PubReview[];
}

const Ctx = createContext<PublicData>({ catalog: [], categories: [], subcategories: [], promos: [], banners: [], delivery: DEFAULT_DELIVERY, navSpecials: [], glossary: GLOSSARY_DEFAULTS, contacts: CONTACTS_DEFAULTS, seoBlock: DEFAULT_SEO_BLOCK, heroBg: DEFAULT_HERO_BG, tiktok: DEFAULT_TIKTOK, reviews: [] });

/** Як часто звіряємо, чи не почалась/скінчилась акція з щоденним вікном («до 16:00»). */
const PROMO_TICK_MS = 30_000;

export function PublicDataProvider({ value, children }: { value: PublicData; children: React.ReactNode }) {
  // ціни «на зараз»: сторінка кешується й може бути відкрита годинами — акція має вимкнутись вчасно
  const raw = value.catalog;
  const extra = value.extraProducts;
  // акції відстежуємо і на меню, і на прихованих товарах із банерів
  const all = useMemo(() => (extra?.length ? [...raw, ...extra] : raw), [raw, extra]);
  const [promoKey, setPromoKey] = useState(() => promoStateKey(all, new Date()));
  useEffect(() => {
    if (!all.some((p) => p.promoRules?.length)) return;
    const sync = () => setPromoKey(promoStateKey(all, new Date())); // той самий рядок — без перерендеру
    sync();
    const id = setInterval(sync, PROMO_TICK_MS);
    return () => clearInterval(id);
  }, [all]);
  const live = useMemo(
    () => ({ ...value, catalog: sortSetsByPrice(withPromoPrices(raw, new Date())), extraProducts: extra?.length ? withPromoPrices(extra, new Date()) : extra }),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- promoKey: перерахунок, коли змінився набір діючих акцій
    [value, raw, extra, promoKey]
  );
  return <Ctx.Provider value={live}>{children}</Ctx.Provider>;
}

export function usePublicCatalog(): Product[] {
  return useContext(Ctx).catalog;
}

/** Усе, що можна покласти в кошик: меню + приховані товари з банерів. Для звірки кошика й кліку по банеру. */
export function useOrderableProducts(): Product[] {
  const { catalog, extraProducts } = useContext(Ctx);
  return useMemo(() => (extraProducts?.length ? [...catalog, ...extraProducts] : catalog), [catalog, extraProducts]);
}

export function usePublicCategories(opts?: { navOnly?: boolean }): PubCategory[] {
  const cats = useContext(Ctx).categories;
  return opts?.navOnly ? cats.filter((c) => c.isActive && c.showInNav) : cats;
}

export function usePublicSubcategories(categorySlug?: string): PubSubcategory[] {
  const subs = useContext(Ctx).subcategories;
  return categorySlug ? subs.filter((s) => s.categorySlug === categorySlug) : subs;
}

export function usePublicPromos(): Promo[] {
  return useContext(Ctx).promos;
}

export function usePublicBanners(): Banner[] {
  return useContext(Ctx).banners;
}

export function usePublicDelivery(): DeliverySettings {
  return useContext(Ctx).delivery;
}

export function usePublicNavSpecials(): NavCategory[] {
  return useContext(Ctx).navSpecials;
}

export function usePublicGlossary(): Glossary {
  return useContext(Ctx).glossary;
}

export function usePublicReviews(): PubReview[] {
  return useContext(Ctx).reviews;
}
/** Значення глосарію за ключем (з фолбеком на дефолт). */
export function useGloss(key: string): string {
  return useContext(Ctx).glossary[key] ?? GLOSSARY_DEFAULTS[key] ?? key;
}

/** SEO-блок унизу головної — редагується в адмінці. */
export function useSeoBlock(): SeoBlock {
  return useContext(Ctx).seoBlock;
}

/** Фонові фото головного екрана — редагуються в адмінці. */
export function useHeroBg(): HeroBg {
  return useContext(Ctx).heroBg;
}

/** Контакти закладу (телефон, адреса, соцмережі) — редагуються в адмінці. */
export function useTikTok(): TikTokBlock {
  return useContext(Ctx).tiktok;
}

export function useContacts(): SiteContacts {
  return useContext(Ctx).contacts;
}
