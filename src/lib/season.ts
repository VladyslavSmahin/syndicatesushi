// Сезонне оформлення сайту: вмикається й вимикається само за датою (київський час).
// Сезон ставить інлайн-скрипт у <head> атрибутом data-season на <html> — ще до першого малювання,
// щоб сторінка не «стрибала» (сезонний декор займає смугу під шапкою). Адмінка — без сезонів.
// Перевірити поза датами: перемикач у шапці (лише admin, components/SeasonPreview) або ?season=newyear / ?season=off в адресі.

import { THEME_KEY, applyTheme, currentTheme, type Theme } from "./theme";

export type Season = "newyear";

/** Новий рік / зима: 5 грудня – 31 січня (рішення власника, 2026-12-20). */
export const SEASON_BOOT =
  "try{var d=document.documentElement,q=new URLSearchParams(location.search).get('season'),s=null;" +
  "if(!location.pathname.startsWith('/admin')){" +
  "if(q){s=q}else{var k=new Date(Date.now()+72e5),m=k.getUTCMonth()+1,a=k.getUTCDate();" + // взимку Київ = UTC+2
  "if((m===12&&a>=5)||m===1)s='newyear'}" +
  "if(s==='newyear'){d.dataset.season=s;delete d.dataset.theme}}}catch(e){}"; // зимова тема — лише на темному сайті

/** Назви тем — для перемикача перегляду в шапці (бачить лише admin). Нова тема = новий рядок тут. */
export const SEASON_LABEL: Record<Season, string> = { newyear: "Новий рік" };

export function currentSeason(): Season | null {
  return document.documentElement.dataset.season === "newyear" ? "newyear" : null;
}

/** Сезон за сьогоднішньою датою — те саме правило, що в SEASON_BOOT. */
export function seasonByDate(): Season | null {
  const k = new Date(Date.now() + 72e5), m = k.getUTCMonth() + 1, a = k.getUTCDate();
  return (m === 12 && a >= 5) || m === 1 ? "newyear" : null;
}

/** Перегляд теми в цій вкладці (admin): нічого не зберігає, після оновлення сторінки знову діє дата. */
export function previewSeason(s: Season | null) {
  if (s) document.documentElement.dataset.season = s; else delete document.documentElement.dataset.season;
  syncThemeToSeason();
  window.dispatchEvent(new Event("ss-season"));
}

/**
 * Зимова тема розрахована на темний сайт (білий сніг, світло ламп), тож поки вона діє — сайт темний, а перемикач
 * світлої теми прихований (globals.css). Вибір відвідувача не чіпаємо: він лежить у localStorage і повернеться після сезону.
 */
export function syncThemeToSeason() {
  let saved: Theme = "dark";
  try { if (localStorage.getItem(THEME_KEY) === "light") saved = "light"; } catch { /* ignore */ }
  const want: Theme = currentSeason() ? "dark" : saved;
  if (currentTheme() !== want) applyTheme(want, false);
}
