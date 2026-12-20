// Сезонне оформлення сайту: вмикається й вимикається само за датою (київський час).
// Сезон ставить інлайн-скрипт у <head> атрибутом data-season на <html> — ще до першого малювання,
// щоб сторінка не «стрибала» (сезонний декор займає смугу під шапкою). Адмінка — без сезонів.
// Перевірити поза датами: перемикач у шапці (лише admin, components/SeasonPreview) або ?season=<назва> / ?season=off в адресі.

import { THEME_KEY, applyTheme, currentTheme, type Theme } from "./theme";

export const SEASONS = ["newyear", "valentine", "march8", "easter", "sushiday", "independence", "halloween", "blackfriday", "birthday"] as const;
export type Season = (typeof SEASONS)[number];

/** Назви тем — для перемикача перегляду в шапці (бачить лише admin). */
export const SEASON_LABEL: Record<Season, string> = {
  newyear: "Новий рік",
  valentine: "День закоханих",
  march8: "8 Березня",
  easter: "Великдень",
  sushiday: "День суші",
  independence: "День Незалежності",
  halloween: "Геловін",
  blackfriday: "Чорна пʼятниця",
  birthday: "День народження закладу",
};

/** Коли діє кожна тема — для підказок у перемикачі. */
export const SEASON_DATES: Record<Season, string> = {
  newyear: "5 грудня – 31 січня",
  valentine: "7–14 лютого",
  march8: "1–8 березня",
  easter: "тиждень до Великодня і Світлий понеділок",
  sushiday: "18 червня",
  independence: "23–24 серпня",
  halloween: "25–31 жовтня",
  blackfriday: "тиждень Чорної пʼятниці (пн–нд)",
  birthday: "дату ще не задано — лише перегляд",
};

/**
 * Сезон за датою (київський час). Функція САМОДОСТАТНЯ — без звернень назовні: її текст вставляється в скрипт у <head>
 * (SEASON_BOOT), тож правило одне і для першого малювання, і для решти коду.
 *   Новий рік 5.12–31.01 · День закоханих 7–14.02 · 8 Березня 1–8.03 · Великдень (православний): 7 днів до і понеділок після ·
 *   День суші 18.06 · День Незалежності 23–24.08 · Геловін 25–31.10 · Чорна пʼятниця: пн–нд її тижня (пʼятниця після 4-го четверга листопада).
 *   День народження закладу — дати ще немає (чекаємо від власниці), за датою не вмикається.
 */
function seasonOn(now: Date): string | null {
  var y: number, m: number, d: number;
  try {
    var p = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit", day: "2-digit" }).format(now).split("-");
    y = +p[0]; m = +p[1]; d = +p[2];
    if (!y || !m || !d) throw 0;
  } catch (e) {
    var k = new Date(now.getTime() + 72e5); // без Intl: Київ ≈ UTC+2
    y = k.getUTCFullYear(); m = k.getUTCMonth() + 1; d = k.getUTCDate();
  }
  var md = m * 100 + d;
  if (md >= 1205 || md <= 131) return "newyear";
  if (md >= 207 && md <= 214) return "valentine";
  if (md >= 301 && md <= 308) return "march8";
  // православний Великдень: алгоритм Меюса для юліанського календаря + 13 днів (1900–2099)
  var dd = (19 * (y % 19) + 15) % 30, ee = (2 * (y % 4) + 4 * (y % 7) - dd + 34) % 7, n = dd + ee + 114;
  var easter = Date.UTC(y, Math.floor(n / 31) - 1, (n % 31) + 1 + 13), cur = Date.UTC(y, m - 1, d);
  if (cur >= easter - 7 * 864e5 && cur <= easter + 864e5) return "easter";
  if (md === 618) return "sushiday";
  if (md === 823 || md === 824) return "independence";
  if (md >= 1025 && md <= 1031) return "halloween";
  if (m === 11) {
    var bf = 1 + ((4 - new Date(Date.UTC(y, 10, 1)).getUTCDay() + 7) % 7) + 22; // 4-й четвер + 1
    if (d >= bf - 4 && d <= bf + 2) return "blackfriday";
  }
  return null;
}

const isSeason = (v: unknown): v is Season => (SEASONS as readonly string[]).includes(v as string);

/** Сезон за сьогоднішньою (або заданою) датою. */
export function seasonByDate(now: Date = new Date()): Season | null {
  const s = seasonOn(now);
  return isSeason(s) ? s : null;
}

/** Скрипт у <head>: ставить data-season до першого малювання. Сезонні теми — лише на темному сайті (data-theme прибираємо). */
export const SEASON_BOOT =
  `try{(function(){var d=document.documentElement,L=${JSON.stringify(SEASONS)},q=new URLSearchParams(location.search).get('season'),s=null;` +
  `if(location.pathname.indexOf('/admin')===0)return;` +
  `if(q){if(L.indexOf(q)>=0)s=q}else{s=(${seasonOn.toString()})(new Date())}` +
  `if(s){d.dataset.season=s;delete d.dataset.theme}})()}catch(e){}`;

export function currentSeason(): Season | null {
  const s = document.documentElement.dataset.season;
  return isSeason(s) ? s : null;
}

/** Перегляд теми в цій вкладці (admin): нічого не зберігає, після оновлення сторінки знову діє дата. */
export function previewSeason(s: Season | null) {
  if (s) document.documentElement.dataset.season = s; else delete document.documentElement.dataset.season;
  syncThemeToSeason();
  window.dispatchEvent(new Event("ss-season"));
}

/**
 * Сезонний декор розрахований на темний сайт (світло ламп, білий сніг, сяйво ліхтариків), тож поки діє будь-яка тема —
 * сайт темний, а перемикач світлої теми прихований (globals.css). Вибір відвідувача не чіпаємо: він лежить у localStorage
 * і повернеться після сезону.
 */
export function syncThemeToSeason() {
  let saved: Theme = "dark";
  try { if (localStorage.getItem(THEME_KEY) === "light") saved = "light"; } catch { /* ignore */ }
  const want: Theme = currentSeason() ? "dark" : saved;
  if (currentTheme() !== want) applyTheme(want, false);
}
