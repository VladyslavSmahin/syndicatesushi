"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import SnowBuild from "@/components/SnowBuild";

// Новорічне оформлення: гірлянда теплих ламп, легкий сніг і відблиски ламп на літерах.
// Два полотна, закріплені на екрані (position: fixed, під шапкою сайту, над вмістом), в одному циклі анімації:
//   snow — сніг на весь екран: іде й тоді, коли сторінку прокручено вниз;
//   ground — замети й сніговики. Це полотно НЕ закріплене на екрані, а лежить у самій сторінці й прокручується разом
//            із нею (браузер рухає його сам, без затримки), тому сніг не «наздоганяє» картки під час прокрутки;
//   wire — гірлянда (дріт, патрони, скло, ореол) одразу під шапкою, їде разом із нею.
// Відблиск на літерах — CSS-змінна --lit на елементах [data-season-lit] (градієнти в межах тексту, див. globals.css);
// рахується від положення тексту на екрані, тож під час прокрутки світло «наближається» до літер.
// Сніг лежить на «поверхнях» сторінки (SURFACES): картки меню, банери, кнопки, зірочка обраного, верх літер заголовка.
// Не рівним шаром, а нерівними заметами: у кожної точки своя гранична висота (cap), десь чисто, десь намело; лягає по
// справжньому контуру — заокруглені кути, кругла кнопка, обриси літер. Замет росте від сніжинок, що на нього впали.
// Часті слабкі пориви вітру женуть сніг уздовж поверхні, він зсипається з краю й злітає з верхівок — ці сніжинки летять
// за вітром, падають і осідають нижче: з кнопки «Фільтри» на картку, з картки на зірочку, далі на наступний ряд.
// Сніг ніколи не виникає з нічого: він або вже лежав (сторінку щойно відкрили, елемент був поза екраном), або його на
// очах намітає вітром збоку (drift) — сніжинки влітають з-за краю екрана й лягають горбком.
// Банер, що рушив або зупинився, струшує сніг: сніжинки зберігають швидкість, яку мали до ривка (інерція).
// Анімація зупиняється, коли вкладка прихована; prefers-reduced-motion — статична гірлянда без снігу.

const TAU = Math.PI * 2;
const GLOW_PAD = 96;   // скільки нижче смуги гірлянди розтікається світло, px
const WIRE_Y = 3;      // висота точок кріплення дроту від верху смуги

/** Детермінований генератор: гірлянда щоразу однакова, а не «перевішується» при кожному відкритті. */
function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type RGB = [number, number, number];
const WARM: RGB = [255, 212, 148];      // тепле біле
const AMBER: RGB = [255, 174, 88];      // бурштин
const CHAMPAGNE: RGB = [255, 232, 198]; // шампань
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const mix = (a: RGB, b: RGB, t: number) => `rgb(${lerp(a[0], b[0], t) | 0},${lerp(a[1], b[1], t) | 0},${lerp(a[2], b[2], t) | 0})`;

interface Bulb {
  x: number; wy: number; cy: number; r: number; hue: RGB; base: number; ph: number;
  nextDip: number; dipStart: number; dipDepth: number; dipHold: number; level: number;
}
interface Swag { x: number; span: number; sag: number }
interface Flake { x: number; y: number; r: number; a: number; vy: number; sway: number; f: number; ph: number; depth: number; land: boolean }
/** Замет на верхньому краї картки: h — висота снігу по стовпчиках завширшки CW; top — від верху сторінки. */
type Kind = "card" | "banner" | "btn" | "text";
interface Pile {
  el: HTMLElement; kind: Kind; left: number; top: number; w: number; cw: number;
  h: Float32Array;     // висота снігу по стовпчиках, px
  cap: Float32Array;   // скільки снігу втримає стовпчик (0 — тут поверхні немає або вона надто крута)
  base: Float32Array;  // наскільки поверхня в цьому стовпчику нижча за верх елемента (заокруглення, обриси літер)
  grain: Float32Array; // нерівність поверхні й окремі крупинки — свої в кожного замету
  ty: Float32Array;    // робочий буфер малювання: верхня лінія замету
  drift: number; driftAt: number; driftDir: number; mounds: number[]; // скільки сніжинок ще має намести вітром, коли, звідки й куди (fx, ширина)
  wasCenter: boolean;
  spill: number; alpha: number; curved: boolean;
  vx: number; vy: number; cx: number; cy: number; tracked: boolean; // рух елемента (банери) — для струшування
}
/** На що лягає сніг. max — найбільша висота замету (px), cw — ширина стовпчика, fill — частка елементів, засипаних одразу. */
const SURFACES: { sel: string; kind: Kind; max: number; cw: number; fill: number }[] = [
  { sel: ".menu-card", kind: "card", max: 13, cw: 3, fill: 0.75 },
  { sel: ".hps-slide", kind: "banner", max: 17, cw: 3, fill: 1 },
  { sel: ".hero-cta button, .chip.square, .search-inline, .hps-nav", kind: "btn", max: 8, cw: 2, fill: 0.7 },
  { sel: ".fav-star, .menu-card button[aria-label='Додати']", kind: "btn", max: 6, cw: 2, fill: 0.5 },
  { sel: "h1.hero-title", kind: "text", max: 7, cw: 2, fill: 1 },
];
/** Сніжинка, здута вітром із замету: летить за поривом, падає, осідає на іншій картці. */
interface Puff {
  x: number; y: number; vx: number; vy: number; r: number; a: number; age: number; from: Pile;
  to?: Pile; tfx?: number; // сніжинку несе вітром на цю поверхню, у точку tfx (частка ширини)
  ph?: number; // фаза завихрення: у кожної сніжинки свій шлях у потоці
}
const GUST_LEN = 1.8;      // скільки триває порив у одній точці, с
const GUST_TRAVEL = 1.1;   // за скільки порив проходить екран, с
const MAX_PUFFS = 650;
const GROUND_PAD = 360;    // запас полотна із заметами над і під екраном, px (на швидку прокрутку)

/** Мʼякий диск-сніжинка, намальований один раз (швидше за градієнт на кожну сніжинку). */
function sprite(size: number, core: number, color: string): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = size;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  grad.addColorStop(0, `rgba(${color},1)`);
  grad.addColorStop(core, `rgba(${color},0.85)`);
  grad.addColorStop(1, `rgba(${color},0)`);
  g.fillStyle = grad;
  g.fillRect(0, 0, size, size);
  return c;
}

/** Розміри сніговика заввишки S: три кулі (низ, тулуб, голова) над точкою опори. */
const manGeom = (S: number) => {
  const r1 = S * 0.27, r2 = S * 0.2, r3 = S * 0.145;
  const y1 = -r1 * 0.9, y2 = y1 - r1 - r2 * 0.6, y3 = y2 - r2 - r3 * 0.62;
  return { r1, r2, r3, y1, y2, y3 };
};

/** Сніговик, намальований один раз: кулі зі світлом згори-зліва й холодною тінню, гілочки-руки, вуглинки, морква, шарф. */
function snowmanSprite(S: number, dpr: number) {
  const w = Math.ceil(S * 1.3), h = Math.ceil(S * 1.12);
  const cv = document.createElement("canvas");
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  const g = cv.getContext("2d")!;
  g.scale(dpr, dpr);
  const cx = w / 2, yb = h - 1, { r1, r2, r3, y1, y2, y3 } = manGeom(S);
  const ball = (y: number, r: number) => {
    const gr = g.createRadialGradient(cx - r * 0.35, yb + y - r * 0.42, r * 0.08, cx, yb + y, r);
    gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.55, "#edf1f8"); gr.addColorStop(1, "#a5b3cb");
    g.fillStyle = gr;
    g.beginPath(); g.arc(cx, yb + y, r, 0, TAU); g.fill();
  };
  const shade = (y: number, r: number) => { // тінь від верхньої кулі на нижній
    g.fillStyle = "rgba(58,74,108,0.32)";
    g.beginPath(); g.ellipse(cx, yb + y + r * 0.86, r * 0.82, r * 0.26, 0, 0, TAU); g.fill();
  };
  const dot = (x: number, y: number, r: number) => { g.beginPath(); g.arc(x, y, r, 0, TAU); g.fill(); };
  // руки-гілочки — за тулубом
  g.strokeStyle = "#3b2a1b"; g.lineWidth = Math.max(1, S * 0.028); g.lineCap = "round";
  g.beginPath();
  g.moveTo(cx - r2 * 0.8, yb + y2 - r2 * 0.1); g.lineTo(cx - r2 * 2.0, yb + y2 - r2 * 0.9);
  g.moveTo(cx - r2 * 1.55, yb + y2 - r2 * 0.6); g.lineTo(cx - r2 * 1.75, yb + y2 - r2 * 1.15);
  g.moveTo(cx + r2 * 0.8, yb + y2 - r2 * 0.1); g.lineTo(cx + r2 * 2.05, yb + y2 - r2 * 0.7);
  g.moveTo(cx + r2 * 1.6, yb + y2 - r2 * 0.48); g.lineTo(cx + r2 * 2.0, yb + y2 - r2 * 1.05);
  g.stroke();
  ball(y1, r1); shade(y2, r2); ball(y2, r2); shade(y3, r3); ball(y3, r3);
  // шарф
  g.fillStyle = "#8a2e2a";
  g.beginPath(); g.ellipse(cx, yb + y3 + r3 * 0.84, r3 * 0.98, r3 * 0.3, 0, 0, TAU); g.fill();
  g.beginPath(); g.roundRect(cx + r3 * 0.3, yb + y3 + r3 * 0.84, r3 * 0.42, r3 * 1.15, r3 * 0.12); g.fill();
  g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(cx + r3 * 0.3, yb + y3 + r3 * 1.55, r3 * 0.42, r3 * 0.14);
  // вуглинки: ґудзики й очі
  g.fillStyle = "#15110e";
  dot(cx - r2 * 0.05, yb + y2 - r2 * 0.2, S * 0.018); dot(cx - r2 * 0.03, yb + y2 + r2 * 0.35, S * 0.018);
  dot(cx - r3 * 0.38, yb + y3 - r3 * 0.2, S * 0.017); dot(cx + r3 * 0.28, yb + y3 - r3 * 0.2, S * 0.017);
  // морква
  g.fillStyle = "#e8842c";
  g.beginPath(); g.moveTo(cx - r3 * 0.05, yb + y3 + r3 * 0.02); g.lineTo(cx + r3 * 0.98, yb + y3 + r3 * 0.22); g.lineTo(cx - r3 * 0.05, yb + y3 + r3 * 0.32); g.closePath(); g.fill();
  return { cv, w, h };
}

interface Man { pile: Pile | null; fx: number; born: number; away: number; pos: string }

export default function SeasonNewYear() {
  const manRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const crumbleRef = useRef<(i: number) => void>(() => {});
  const snowRef = useRef<HTMLCanvasElement>(null);
  const wireRef = useRef<HTMLCanvasElement>(null);
  const groundRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const snow = snowRef.current, wire = wireRef.current, ground = groundRef.current;
    if (!snow || !wire || !ground) return;
    const sctx = snow.getContext("2d"), wctx = wire.getContext("2d"), gc = ground.getContext("2d");
    if (!sctx || !wctx || !gc) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sharp = sprite(24, 0.25, "255,255,255");
    const soft = sprite(64, 0.05, "255,255,255");
    const warm = sprite(32, 0.1, "255,206,140");

    let W = 0, H = 0, dpr = 1, wireTop = 0, wireH = 0, spacing = 38;
    let swags: Swag[] = [];
    let bulbs: Bulb[] = [];
    let flakes: Flake[] = [];
    // top — від верху сторінки (не екрана): положення на екрані = top − прокрутка
    let lit: { el: HTMLElement; left: number; top: number; h: number; right: number; on: boolean }[] = [];
    let raf = 0, last = 0, t = 0, frame = 0, seededW = 0;
    const piles = new Map<HTMLElement, Pile>();
    let puffs: Puff[] = [];
    let pileScale = 1, lastSy = window.scrollY;
    let lite = false;          // телефон: легший режим малювання
    let low = false;           // пристрій не встигає — ще простіше (вмикається само, див. tick)
    let slow = 0, groundDirty = true, groundSy = -1;
    let groundH = 0, groundTop = 0, docH = 0;
    let seedUntil = 3; // до цього моменту нові замети зʼявляються вже зі снігом («він там уже лежав»): перші секунди після відкриття
    // пара сніговиків: стоять на картках і банерах; клік — розсипаються й одразу зʼявляються в іншому місці
    const men: Man[] = [0, 1].map(() => ({ pile: null, fx: 0.5, born: 0, away: 0, pos: "" }));
    let manS = 46, manSprite = snowmanSprite(46, 2);
    let gustAt = 4 + Math.random() * 3, gustT0 = -100, gustDir = 1, gustS = 0.6; // перший порив — невдовзі після відкриття
    const rand = mulberry(20261205);

    const wireYAt = (x: number) => {
      for (const s of swags) {
        if (x >= s.x && x <= s.x + s.span) { const u = (x - s.x) / s.span; return WIRE_Y + s.sag * 4 * u * (1 - u); }
      }
      return WIRE_Y;
    };

    const fit = (c: HTMLCanvasElement, ctx: CanvasRenderingContext2D, w: number, h: number, k = dpr) => {
      c.width = Math.round(w * k); c.height = Math.round(h * k);
      ctx.setTransform(k, 0, 0, k, 0, 0);
    };

    /** Текст, на який падає світло ламп (лише видимий: на телефоні h1 прихований). */
    const measureLit = () => {
      lit.forEach((l) => l.el.style.removeProperty("--lit"));
      lit = [];
      document.querySelectorAll<HTMLElement>("[data-season-lit]").forEach((el) => {
        const b = el.getBoundingClientRect();
        if (b.width < 8 || b.height < 8) return;
        lit.push({ el, left: b.left, right: b.right, top: b.top + window.scrollY, h: b.height, on: false });
      });
    };

    /** Низ закріпленої шапки (і панелі категорій на телефоні): звідси висить гірлянда. На різних сторінках шапка різна. */
    const underHeader = () => {
      let y = 0;
      document.querySelectorAll<HTMLElement>("header, [data-season-under]").forEach((el) => {
        const pos = getComputedStyle(el).position;
        if (pos !== "fixed" && pos !== "sticky") return;
        const b = el.getBoundingClientRect();
        if (b.height > 0 && b.top < 80) y = Math.max(y, b.top + b.height);
      });
      return Math.floor(y);
    };

    /** Верхній контур літер: малюємо текст на прихованому полотні й шукаємо перший зафарбований піксель у кожному стовпчику. */
    const textProfile = (el: HTMLElement, b: DOMRect, cw: number, base: Float32Array, ok: Uint8Array) => {
      const off = document.createElement("canvas");
      off.width = Math.ceil(b.width); off.height = Math.ceil(b.height);
      const g = off.getContext("2d", { willReadFrequently: true });
      if (!g || !off.width || !off.height) return;
      const cs = getComputedStyle(el);
      g.font = `${cs.fontStyle} ${cs.fontWeight} ${cs.fontSize} ${cs.fontFamily}`;
      try { (g as unknown as { letterSpacing: string }).letterSpacing = cs.letterSpacing === "normal" ? "0px" : cs.letterSpacing; } catch { /* старий браузер */ }
      const m = g.measureText("Hg"), fa = m.fontBoundingBoxAscent, fd = m.fontBoundingBoxDescent;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT), range = document.createRange();
      for (let node = walker.nextNode() as Text | null; node; node = walker.nextNode() as Text | null) {
        const re = /\S+/g;
        for (let w = re.exec(node.data); w; w = re.exec(node.data)) { // по словах: кожне слово стоїть там, де його поставив браузер
          range.setStart(node, w.index); range.setEnd(node, w.index + w[0].length);
          const r = range.getBoundingClientRect();
          if (r.width) g.fillText(w[0], r.left - b.left, r.top - b.top + (r.height - (fa + fd)) / 2 + fa);
        }
      }
      const d = g.getImageData(0, 0, off.width, off.height).data, ow = off.width, oh = off.height;
      for (let i = 0; i < base.length; i++) {
        let best = -1;
        for (let x = Math.floor(i * cw), x1 = Math.min(ow, Math.ceil((i + 1) * cw)); x < x1; x++) {
          for (let y = 0; y < oh && (best < 0 || y < best); y++) if (d[(y * ow + x) * 4 + 3] > 110) { best = y; break; }
        }
        if (best >= 0) { base[i] = best; ok[i] = 1; }
      }
    };

    /** Новий замет для елемента: контур поверхні, гранична висота в кожній точці й початковий сніг (у кожного свій). */
    const makePile = (el: HTMLElement, spec: (typeof SURFACES)[number], b: DOMRect, seed: boolean): Pile => {
      const R = Math.random, n = Math.max(4, Math.round(b.width / spec.cw)), cw = b.width / n, M = spec.max * pileScale;
      const h = new Float32Array(n), cap = new Float32Array(n), base = new Float32Array(n), grain = new Float32Array(n), ok = new Uint8Array(n);
      let curved = false;
      if (spec.kind === "text") { textProfile(el, b, cw, base, ok); curved = true; }
      else { // прямокутник із заокругленими кутами (кругла кнопка — півколо)
        const r = Math.min(parseFloat(getComputedStyle(el).borderTopLeftRadius) || 0, b.width / 2, b.height / 2);
        curved = r > 3;
        for (let i = 0; i < n; i++) {
          const x = (i + 0.5) * cw, d = Math.min(x, b.width - x);
          base[i] = d < r ? r - Math.sqrt(r * r - (r - d) * (r - d)) : 0;
          ok[i] = 1;
        }
      }
      const a1 = R() * TAU, a2 = R() * TAU, a3 = R() * TAU;
      for (let i = 0; i < n; i++) {
        grain[i] = R();
        if (!ok[i]) continue;
        const l = ok[i - 1] ? base[i - 1] : base[i], r2 = ok[i + 1] ? base[i + 1] : base[i];
        const slope = Math.abs(r2 - l) / (2 * cw), hold = Math.max(0, 1 - slope / 1.1); // на крутому схилі сніг не тримається
        const x = i * cw, nz = 0.5 + 0.28 * Math.sin(x * 0.031 + a1) + 0.15 * Math.sin(x * 0.097 + a2) + 0.07 * Math.sin(x * 0.31 + a3);
        cap[i] = M * hold * (0.3 + 0.7 * nz);
      }
      // до країв кожного відрізка поверхні замет округло спадає (подушка, а не брусок)
      const sh = Math.max(3, (spec.kind === "card" || spec.kind === "banner" ? 16 : 7) / cw);
      for (let a = 0; a < n; a++) {
        if (!ok[a]) continue;
        let e = a;
        while (e + 1 < n && ok[e + 1]) e++;
        for (let i = a; i <= e; i++) {
          const u = Math.min(1, (Math.min(i - a, e - i) + 0.5) / sh);
          cap[i] *= Math.sqrt(1 - (1 - u) * (1 - u));
        }
        a = e;
      }
      const wide = spec.kind === "card" || spec.kind === "banner";
      const p: Pile = {
        el, kind: spec.kind, left: 0, top: 0, w: b.width, cw, h, cap, base, grain, ty: new Float32Array(n), spill: 0, alpha: 1, curved,
        vx: 0, vy: 0, cx: 0, cy: 0, tracked: false, drift: 0, driftAt: 0, driftDir: 1, mounds: [], wasCenter: el.dataset.pos === "center",
      };
      if (spec.kind === "banner" && !p.wasCenter) { p.alpha = 0; return p; } // бічний банер — без снігу
      if (R() > spec.fill) return p;                                          // частина елементів чисті
      // 1–3 горбки різної ширини, часто біля краю, між ними чисто
      for (let m = 1 + ((R() * (spec.kind === "banner" ? 4 : 3)) | 0); m > 0; m--) {
        p.mounds.push(R() < 0.4 ? (R() < 0.5 ? R() * 0.15 : 1 - R() * 0.15) : R(), ((wide ? 10 + R() * 38 : 5 + R() * 12)) / b.width);
      }
      if (seed) { // сніг уже лежав
        for (let m = 0; m < p.mounds.length; m += 2) {
          const c = p.mounds[m] * n, wd = p.mounds[m + 1] * n, ht = M * (0.5 + R() * 0.8);
          for (let i = 0; i < n; i++) h[i] = Math.min(cap[i], h[i] + ht * Math.exp(-(((i - c) / wd) ** 2)));
        }
      } else blowIn(p, 0.3);
      return p;
    };

    /** Замовити вітер: за delay секунд збоку влетять сніжинки й ляжуть на поверхню горбками. */
    const blowIn = (p: Pile, delay: number) => {
      if (!p.mounds.length) return;
      let need = 0;
      for (let m = 1; m < p.mounds.length; m += 2) need += 10 + p.mounds[m] * p.w * 0.9;
      p.drift = Math.round(need * (p.kind === "card" || p.kind === "banner" ? 1 : 0.6));
      p.driftAt = t + delay; p.driftDir = Math.random() < 0.5 ? -1 : 1;
    };

    /** Елементи біля екрана, на яких лежить сніг: оновлюємо положення, нові — створюємо. */
    const measurePiles = () => {
      const sy = window.scrollY;
      for (const spec of SURFACES) {
        document.querySelectorAll<HTMLElement>(spec.sel).forEach((el) => {
          const b = el.getBoundingClientRect();
          let p = piles.get(el);
          if (b.width < 16 || b.bottom < -300 || b.top > H * 1.7) { if (p && b.width < 16) p.alpha = 0; return; }
          if (!p || Math.abs(p.h.length * p.cw - b.width) > (spec.kind === "banner" ? 1e9 : 2)) {
            if (getComputedStyle(el.closest<HTMLElement>(".fade-up") ?? el).opacity !== "1") return; // елемент ще зʼявляється
            p = makePile(el, spec, b, t < seedUntil || b.top > H || b.bottom < wireTop);
            piles.set(el, p);
          }
          if (p.kind !== "banner") { p.left = b.left; p.top = b.top + sy; p.w = b.width; p.cw = b.width / p.h.length; p.alpha = 1; }
        });
      }
      for (const el of piles.keys()) if (!el.isConnected) piles.delete(el);
      docH = document.documentElement.scrollHeight;
    };

    /** Сніг упав на замет у точці x: горбик на кілька стовпчиків, надто крутий схил осипається на сусідів. */
    const deposit = (p: Pile, x: number, amt: number) => {
      const h = p.h, cap = p.cap, n = h.length, i = Math.floor((x - p.left) / p.cw);
      if (i < 0 || i >= n) return;
      const K = [0.35, 0.75, 1, 0.75, 0.35];
      for (let k = -2; k <= 2; k++) { const j = i + k; if (j >= 0 && j < n) h[j] = Math.min(cap[j], h[j] + amt * K[k + 2]); }
      for (let j = Math.max(0, i - 4); j < Math.min(n - 1, i + 4); j++) {
        const d = h[j] - h[j + 1];
        if (Math.abs(d) > 1.2) { const mv = d * 0.25; h[j] = Math.min(cap[j], h[j] - mv); h[j + 1] = Math.min(cap[j + 1], h[j + 1] + mv); }
      }
    };

    const puff = (p: Pile, x: number, y: number, vx: number, vy: number) => {
      if (puffs.length < MAX_PUFFS) puffs.push({ x, y, vx, vy, from: p, age: 0, r: 0.7 + Math.random() * 1.0, a: 0.45 + Math.random() * 0.45 });
    };

    /** Банери рухаються — стежимо за ними щокадру. Ривок (рушив, зупинився) струшує сніг, і він летить далі за інерцією. */
    const trackBanners = (dt: number, sy: number) => {
      for (const p of piles.values()) {
        if (p.kind !== "banner") continue;
        const b = p.el.getBoundingClientRect();
        if (b.width < 16) { p.alpha = 0; p.tracked = false; continue; }
        p.left = b.left; p.top = b.top + sy; p.w = b.width; p.cw = b.width / p.h.length;
        const center = p.el.dataset.pos === "center";
        if (center !== p.wasCenter) {
          if (center) { p.alpha = 1; if (!p.mounds.length) p.mounds.push(0.2 + Math.random() * 0.6, (15 + Math.random() * 35) / b.width); blowIn(p, 1.1); } // доїде — намете
          else { // пішов із центру: решта снігу злітає й падає там, де була
            const h = p.h;
            for (let i = 0; i < h.length; i++) {
              if (h[i] > 0.4 && Math.random() < h[i] * 0.07) puff(p, b.left + (i + 0.5) * p.cw, b.top + p.base[i] - Math.random() * h[i], p.vx * 0.4 + (Math.random() - 0.5) * 30, -Math.random() * 20);
              h[i] = 0;
            }
            p.alpha = 0; p.drift = 0;
          }
          p.wasCenter = center; groundDirty = true;
        }
        const cx = b.left + b.width / 2, cy = p.top;
        if (p.tracked && dt > 0) {
          const vx = (cx - p.cx) / dt, vy = (cy - p.cy) / dt, jerk = Math.hypot(vx - p.vx, vy - p.vy);
          const acc = jerk / dt; // прискорення, px/с²: що різкіше рушив чи загальмував банер, то більше снігу злітає
          if (acc > 350) {
            const frac = Math.min(0.5, (acc / 2200) * 2.4 * dt), h = p.h, y0 = b.top;
            for (let i = 0; i < h.length; i++) {
              if (h[i] < 0.05) continue;
              const lost = h[i] * frac;
              h[i] -= lost;
              // сніжинка зберігає швидкість, яку мала до ривка: банер поїхав — вона лишилась висіти й падає; став — летить далі
              if (Math.random() < lost * 0.22) puff(p, b.left + (i + 0.5) * p.cw, y0 + p.base[i] - h[i] - Math.random() * 3, p.vx + (Math.random() - 0.5) * 40, p.vy - Math.random() * 25);
            }
          }
          p.vx = vx; p.vy = vy;
          if (Math.abs(vx) > 4 || Math.abs(vy) > 4) groundDirty = true;
        }
        p.cx = cx; p.cy = cy; p.tracked = true;
      }
    };

    const hideMan = (i: number) => {
      const el = manRefs.current[i];
      if (el && men[i].pos !== "none") { el.style.display = "none"; men[i].pos = "none"; }
    };
    /** Нове місце для сніговика: видима картка чи банер, де над краєм є місце і немає другого сніговика. */
    const placeMan = (i: number, vis: Pile[], sy: number, not?: Pile | null) => {
      const m = men[i], other = men[1 - i].pile;
      const ok = vis.filter((p) => {
        const y = p.top - sy;
        return (p.kind === "card" || p.kind === "banner") && p.alpha > 0.9 && p.w >= 150 && !p.el.dataset.snb && p !== not && p !== other && y > wireTop + manS + 60 && y < H - 30;
      });
      m.pile = ok.length ? ok[(Math.random() * ok.length) | 0] : null;
      m.fx = 0.16 + Math.random() * 0.68; m.born = t; m.away = 0;
    };
    /** Сніговик розсипається: його сніг розлітається грудками й падає на все, що нижче. */
    const crumble = (i: number, replace = true) => {
      const m = men[i], p = m.pile;
      if (!p) return;
      const sy = window.scrollY, x0 = p.left + m.fx * p.w;
      const col = Math.min(p.h.length - 1, Math.max(0, Math.floor((m.fx * p.w) / p.cw)));
      const yb = p.top - sy + p.base[col], { r1, r2, r3, y1, y2, y3 } = manGeom(manS);
      for (const [cy, r, cnt] of [[y1, r1, 80], [y2, r2, 50], [y3, r3, 30]] as const) {
        for (let k = 0; k < cnt; k++) {
          const a = Math.random() * TAU, d = Math.sqrt(Math.random()) * r, sp = 15 + Math.random() * 85;
          puffs.push({
            x: x0 + Math.cos(a) * d, y: yb + cy + Math.sin(a) * d, from: p, age: 0.5,
            vx: Math.cos(a) * sp + (Math.random() - 0.5) * 30, vy: Math.sin(a) * sp * 0.7 - 25 - Math.random() * 40,
            r: 0.9 + Math.random() * 1.6, a: 0.7 + Math.random() * 0.3,
          });
        }
      }
      if (replace) {
        const vis: Pile[] = [];
        for (const q of piles.values()) if (q.alpha > 0.03) vis.push(q);
        placeMan(i, vis, sy, p);
      } else m.pile = null;
    };
    crumbleRef.current = (i) => { if (!reduce.matches) crumble(i); };

    /** Сила пориву в точці x зараз, 0…1: порив іде фронтом через екран. */
    const gust = (x: number) => {
      const u = t - gustT0 - ((gustDir > 0 ? x : W - x) / W) * GUST_TRAVEL;
      if (u <= 0 || u >= GUST_LEN) return 0;
      const s = Math.sin((Math.PI * u) / GUST_LEN);
      return s * s;
    };

    const layout = () => {
      const w = document.documentElement.clientWidth, h = window.innerHeight;
      if (!w || !h) return;
      const under = underHeader();
      wire.style.top = `${under}px`;
      wireTop = under;
      measureLit();
      const sameW = w === seededW;
      // на телефоні висота екрана «дихає» (ховається рядок адреси) — сніг і гірлянду заново не розкладаємо
      if (sameW && h === H) return;
      W = w; H = h;
      const mobile = W < 700;
      // Телефон: полотна на весь екран перемальовуються щокадру, тож рахуємо менше пікселів.
      // Сніжинки й так мʼякі — їм вистачає 1:1; гірлянді й заметам — 1.5.
      lite = mobile;
      dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2);
      pileScale = mobile ? 0.7 : 1;
      manS = mobile ? 38 : 46;
      manSprite = snowmanSprite(manS, dpr);
      wireTop = wire.getBoundingClientRect().top;
      wireH = wire.clientHeight;
      fit(snow, sctx, W, H, mobile ? 1 : dpr); fit(wire, wctx, W, wireH);
      groundH = H + 2 * GROUND_PAD;
      ground.style.height = `${groundH}px`;
      fit(ground, gc, W, groundH);
      if (sameW) return;
      seededW = W;
      seedUntil = Math.max(seedUntil, t + 1.5); // після зміни ширини все перекладається заново

      // --- гірлянда: провисання між точками кріплення, лампи з рівним кроком ---
      const r = mulberry(7 + Math.round(W / 40)); // та сама ширина — та сама гірлянда
      const n = Math.max(2, Math.round(W / (mobile ? 150 : 190)));
      const span = (W + 40) / n;
      swags = Array.from({ length: n }, (_, k) => ({ x: -20 + k * span, span, sag: (mobile ? 11 : 15) + r() * (mobile ? 6 : 9) }));
      spacing = mobile ? 31 : 38;
      const count = Math.floor(W / spacing);
      const x0 = (W - (count - 1) * spacing) / 2;
      bulbs = Array.from({ length: count }, (_, i) => {
        const x = x0 + i * spacing;
        const wy = wireYAt(x);
        const p = r();
        const rad = mobile ? 4.2 : 4.7;
        return {
          x, wy, r: rad, cy: wy + 7.5 + rad + r() * 1.6,
          hue: p < 0.68 ? WARM : p < 0.9 ? AMBER : CHAMPAGNE,
          base: 0.84 + r() * 0.16, ph: r() * TAU,
          nextDip: r() * 12, dipStart: -100, dipDepth: 0, dipHold: 0, level: 1,
        };
      });

      // --- сніг: щільність від площі, але з обмеженням (легкий, не заметіль) ---
      const far = Math.min(200, Math.round((W * H) / 8500));
      const near = Math.max(3, Math.min(14, Math.round((W * H) / 95000)));
      flakes = [];
      for (let i = 0; i < far; i++) {
        const d = rand() < 0.62 ? 0 : 1; // 0 — далекі, 1 — середні
        flakes.push({
          x: rand() * W, y: rand() * H, depth: d,
          r: d ? 1.3 + rand() * 1.0 : 0.7 + rand() * 0.6,
          a: d ? 0.45 + rand() * 0.35 : 0.22 + rand() * 0.26,
          vy: d ? 30 + rand() * 22 : 17 + rand() * 12,
          sway: d ? 9 + rand() * 9 : 5 + rand() * 6, f: 0.35 + rand() * 0.6, ph: rand() * TAU, land: rand() < 0.55,
        });
      }
      for (let i = 0; i < near; i++) {
        flakes.push({
          x: rand() * W, y: rand() * H, depth: 2, r: 3.2 + rand() * 3.4, a: 0.1 + rand() * 0.12,
          vy: 62 + rand() * 34, sway: 16 + rand() * 14, f: 0.25 + rand() * 0.4, ph: rand() * TAU, land: false,
        });
      }
    };

    /** Яскравість лампи в момент t: рівне світіння з рідкісним плавним «підморгуванням». */
    const levelOf = (b: Bulb) => {
      if (t >= b.nextDip) {
        b.dipStart = t; b.dipDepth = 0.45 + Math.random() * 0.4; b.dipHold = 0.08 + Math.random() * 0.35;
        b.nextDip = t + 5 + Math.random() * 15;
      }
      const e = t - b.dipStart, fall = 0.22, rise = 0.9;
      let dip = 0;
      if (e < fall) dip = e / fall; else if (e < fall + b.dipHold) dip = 1; else if (e < fall + b.dipHold + rise) dip = 1 - (e - fall - b.dipHold) / rise;
      dip = dip * dip * (3 - 2 * dip);
      return b.base * (1 - b.dipDepth * dip) * (0.97 + 0.03 * Math.sin(t * 1.7 + b.ph));
    };

    const DARK_CORE: RGB = [112, 72, 38], DARK_MID: RGB = [88, 54, 26], DARK_EDGE: RGB = [52, 32, 16], HOT: RGB = [255, 251, 238];

    const drawWire = () => {
      const c = wctx;
      c.clearRect(0, 0, W, wireH);
      // ореоли — додаються один до одного, як справжнє світло
      c.globalCompositeOperation = "lighter";
      for (const b of bulbs) {
        const L = b.level, R = 24 + 38 * L;
        const g = c.createRadialGradient(b.x, b.cy, 0, b.x, b.cy, R);
        const [r, gr, bl] = b.hue;
        g.addColorStop(0, `rgba(${r},${gr},${bl},${0.4 * L})`);
        g.addColorStop(0.22, `rgba(${r},${gr},${bl},${0.15 * L})`);
        g.addColorStop(1, `rgba(${r},${gr},${bl},0)`);
        c.fillStyle = g;
        c.fillRect(b.x - R, b.cy - R, R * 2, R * 2);
      }
      c.globalCompositeOperation = "source-over";
      // дріт
      c.lineCap = "round";
      c.beginPath();
      for (const s of swags) { c.moveTo(s.x, WIRE_Y); c.quadraticCurveTo(s.x + s.span / 2, WIRE_Y + 2 * s.sag, s.x + s.span, WIRE_Y); }
      c.strokeStyle = "#080604"; c.lineWidth = 1.7; c.stroke();
      c.strokeStyle = "rgba(255,214,160,0.09)"; c.lineWidth = 0.6; c.translate(0, -0.6); c.stroke(); c.translate(0, 0.6);
      for (const b of bulbs) {
        const L = b.level, x = b.x, top = b.wy;
        // патрон
        c.fillStyle = "#100c08";
        c.fillRect(x - 0.7, top, 1.4, 3);
        c.beginPath(); c.roundRect(x - 2.7, top + 2.5, 5.4, 5.2, 1.1); c.fill();
        c.fillStyle = "rgba(255,226,180,0.14)"; c.fillRect(x - 2.1, top + 3.1, 0.9, 4);
        // скло: гаряча серцевина → колір лампи → темніший край; згасла лампа — темне бурштинове скло
        const g = c.createRadialGradient(x - 0.8, b.cy - 0.6, 0, x, b.cy, b.r * 1.15);
        g.addColorStop(0, mix(DARK_CORE, HOT, L));
        g.addColorStop(0.5, mix(DARK_MID, b.hue, L));
        g.addColorStop(1, mix(DARK_EDGE, [b.hue[0] * 0.86, b.hue[1] * 0.7, b.hue[2] * 0.5], L));
        c.fillStyle = g;
        c.beginPath(); c.ellipse(x, b.cy, b.r, b.r * 1.12, 0, 0, TAU); c.fill();
        // відблиск на склі — видно й на згаслій лампі
        c.fillStyle = "rgba(255,255,255,0.5)";
        c.beginPath(); c.ellipse(x - b.r * 0.36, b.cy - b.r * 0.42, b.r * 0.24, b.r * 0.15, -0.6, 0, TAU); c.fill();
      }
    };

    /** Світло ламп на літерах: вузькі теплі плями згори, яскравість — від лампи над ними. */
    const drawLit = () => {
      const sy = window.scrollY;
      for (const l of lit) {
        const top = l.top - sy; // де текст зараз на екрані
        // текст поза екраном або вже заїхав під гірлянду — світло не рахуємо
        if (top > H || top < wireTop) {
          if (l.on) { l.el.style.setProperty("--lit", "none"); l.on = false; }
          continue;
        }
        const parts: string[] = [];
        for (const b of bulbs) {
          if (b.x < l.left - 30 || b.x > l.right + 30) continue;
          const by = wireTop + b.cy;
          const dTop = top - by;
          if (dTop < 0) continue;
          const ry = dTop + Math.min(l.h * 0.72, 170);
          const rx = Math.max(40, ry * 0.2);
          const start = Math.round((dTop / ry) * 88);
          const a = (0.72 * b.level).toFixed(3);
          parts.push(`radial-gradient(ellipse ${rx.toFixed(0)}px ${ry.toFixed(0)}px at ${(b.x - l.left).toFixed(1)}px ${(by - top).toFixed(1)}px, rgba(255,216,150,${a}) ${start}%, rgba(255,186,104,0) 100%)`);
        }
        l.el.style.setProperty("--lit", parts.length ? parts.join(",") : "none");
        l.on = true;
      }
    };

    const drawSnow = (dt: number) => {
      const c = sctx;
      c.clearRect(0, 0, W, H);
      // усе малюємо нижче шапки: на підсторінках шапка лежить під полотном
      c.save();
      c.beginPath(); c.rect(0, wireTop, W, H - wireTop); c.clip();
      const sy = window.scrollY, dScroll = Math.abs(sy - lastSy);
      lastSy = sy;
      if (frame % 20 === 0) measurePiles();
      trackBanners(dt, sy);
      if (t >= gustAt) { // пориви часті, але різної сили: здебільшого слабкі, зрідка сильний
        gustT0 = t; gustDir = Math.random() < 0.5 ? -1 : 1; gustS = 0.3 + Math.random() ** 2 * 0.7; gustAt = t + 5 + Math.random() * 8;
      }
      const gusting = t - gustT0 < GUST_LEN + GUST_TRAVEL;
      // замети, що зараз на екрані
      const vis: Pile[] = [];
      for (const p of piles.values()) { const y = p.top - sy; if (p.alpha > 0.03 && y > wireTop - 40 && y < H + 10) vis.push(p); }
      /** Чи сідає частинка на якийсь замет: вона щойно перетнула його поверхню згори. */
      const landOn = (x: number, y: number, step: number, skip?: Pile) => {
        for (const p of vis) {
          if (p === skip || p.alpha < 0.9 || x < p.left || x > p.left + p.w) continue;
          const i = Math.min(p.h.length - 1, Math.floor((x - p.left) / p.cw));
          if (p.cap[i] < 0.3) continue;
          const surf = p.top - sy + p.base[i] - p.h[i];
          if (y >= surf && y <= surf + step + dScroll + 5) return p;
        }
        return null;
      };
      // повільний поривчастий вітер: дві синусоїди різної частоти
      const wind = 7 * Math.sin(t * 0.07) + 4 * Math.sin(t * 0.19 + 1.3);
      const glowBottom = wireTop + wireH - 30;
      for (const f of flakes) {
        const k = f.depth === 2 ? 1.6 : f.depth === 1 ? 1 : 0.55;
        const g = gusting ? gust(f.x) * gustDir * gustS * 170 : 0;
        f.y += f.vy * dt;
        f.x += ((wind + g) * k + Math.cos(t * f.f + f.ph) * f.sway * f.f) * dt;
        if (f.land && vis.length) {
          const p = landOn(f.x, f.y, f.vy * dt);
          if (p) { deposit(p, f.x, f.depth ? 0.45 : 0.3); f.y = H + 20; } // далі — звичайне повернення згори
        }
        if (f.y > H + 12) { f.y = -12; f.x = Math.random() * W; f.land = f.depth < 2 && Math.random() < 0.55; }
        if (f.x < -12) f.x += W + 24; else if (f.x > W + 12) f.x -= W + 24;
        // кристалик повертається — ледь помітне мерехтіння
        const a = f.a * (0.86 + 0.14 * Math.sin(t * (1.1 + f.f) + f.ph));
        const size = f.depth === 2 ? f.r * 2.6 : f.r * 2.4;
        c.globalAlpha = a;
        c.drawImage(f.depth === 2 ? soft : sharp, f.x - size / 2, f.y - size / 2, size, size);
        // сніжинка біля лампи ловить її тепле світло
        if (f.y > wireTop - 6 && f.y < glowBottom && bulbs.length) {
          const b = bulbs[Math.max(0, Math.min(bulbs.length - 1, Math.round((f.x - bulbs[0].x) / spacing)))];
          const d = Math.hypot(f.x - b.x, f.y - (wireTop + b.cy));
          if (d < 64) {
            const s = size * 1.9;
            c.globalAlpha = Math.min(1, (1 - d / 64) * b.level * (f.depth === 2 ? 0.5 : 0.95));
            c.drawImage(warm, f.x - s / 2, f.y - s / 2, s, s);
          }
        }
      }
      // --- порив: сніг повзе вздовж поверхні за вітром, зсипається з краю, з верхівок трохи зриває в повітря ---
      if (gusting) {
        for (const p of vis) {
          const h = p.h, cap = p.cap, base = p.base, n = h.length, y0 = p.top - sy, d = gustDir;
          for (let k = 0; k < n; k++) {
            const i = d > 0 ? n - 1 - k : k; // від підвітряного краю, щоб сніг не «перестрибував» за один кадр
            if (h[i] < 0.03) continue;
            const x = p.left + (i + 0.5) * p.cw, e = gust(x) * gustS;
            if (e < 0.02) continue;
            const move = h[i] * Math.min(0.8, (56 / p.cw) * e * dt);
            h[i] -= move;
            const j = i + d;
            let over = move;
            if (j >= 0 && j < n && cap[j] > 0.2 && base[i] - base[j] > -2.5) { // сусід тримає сніг і не вищий уступом
              const room = Math.max(0, cap[j] - h[j]), take = Math.min(room, move);
              h[j] += take; over = move - take;
            }
            if (over > 0) { // край поверхні або далі вже повно: сніг сиплеться вниз
              p.spill += over * p.cw;
              while (p.spill > 6) { p.spill -= 6; puff(p, x + d * 2, y0 + base[i] - Math.random() * 2, d * (25 + Math.random() * 80), 5 + Math.random() * 30); }
            }
            const lift = Math.min(h[i], h[i] * 0.7 * e * dt);
            h[i] -= lift;
            if (Math.random() < lift * p.cw * 0.14) puff(p, x, y0 + base[i] - h[i], d * (40 + Math.random() * 150) * gustS, -(10 + Math.random() * 60) * gustS);
          }
        }
      }
      // --- вітер збоку намітає сніг на порожню поверхню: сніжинки влітають з-за краю екрана ---
      for (const p of vis) {
        if (p.drift <= 0 || t < p.driftAt || p.alpha < 0.9) continue;
        const d = p.driftDir, y0 = p.top - sy;
        if (!gusting) { gustT0 = t; gustDir = d; gustS = 0.4; gustAt = Math.max(gustAt, t + 5); }
        // Хуртовина — не струмінь: сніжинки влітають нерівними жменями, розкидані по висоті й углиб за краєм екрана,
        // з різною швидкістю, і кожну крутить власне завихрення. Частину проносить повз — вони падають де доведеться.
        const side = () => (d > 0 ? -15 - Math.random() * 260 : W + 15 + Math.random() * 260);
        const high = () => Math.max(wireTop + 5 + Math.random() * 60, y0 - 30 - Math.random() * 560);
        const burst = Math.random() < 0.4 ? 0 : 1 + ((Math.random() * 4) | 0);
        for (let k = Math.min(p.drift, burst); k > 0; k--, p.drift--) {
          const m = 2 * ((Math.random() * (p.mounds.length / 2)) | 0);
          const g = (Math.random() + Math.random() + Math.random() - 1.5) * 1.3; // ≈ нормальний розподіл довкола центру горбка
          puffs.push({
            x: side(), y: high(), from: p, age: 0.5, ph: Math.random() * TAU,
            vx: d * (130 + Math.random() * 300), vy: -35 + Math.random() * 120, r: 0.6 + Math.random() * 1.4, a: 0.4 + Math.random() * 0.55,
            to: p, tfx: Math.min(0.98, Math.max(0.02, p.mounds[m] + g * p.mounds[m + 1])),
          });
        }
        if (burst && puffs.length < MAX_PUFFS && Math.random() < 0.7) puffs.push({
          x: side(), y: high() + Math.random() * 160, from: p, age: 0.5, ph: Math.random() * TAU,
          vx: d * (160 + Math.random() * 320), vy: -40 + Math.random() * 90, r: 0.5 + Math.random() * 1.1, a: 0.3 + Math.random() * 0.45,
        });
      }
      // --- здуті сніжинки: несе вітром, тягне вниз, сідають на інші картки ---
      if (puffs.length) {
        let n = 0;
        for (const q of puffs) {
          q.age += dt;
          if (q.to) { // сніжинку несе на замовлену поверхню: вітер підправляє її так, щоб вона впала в потрібну точку
            const p = q.to;
            if (!p.el.isConnected || p.alpha < 0.5) q.to = undefined;
            else {
              const i = Math.min(p.h.length - 1, Math.max(0, Math.floor((q.x - p.left) / p.cw)));
              const inside = q.x >= p.left && q.x <= p.left + p.w, surf = p.top - sy + (inside ? p.base[i] - p.h[i] : 0);
              if (inside && q.y >= surf) { deposit(p, q.x, 1.4); continue; }
              if (q.y > surf + 30) { q.to = undefined; } // промахнулась — далі летить сама
              else {
                const rem = Math.max(0.06, (surf - q.y) / Math.max(50, q.vy));
                // далеко від поверхні сніжинку несе потік із завихреннями; що ближче — то точніше вітер кладе її в горбок
                const near = 1 - Math.min(1, Math.max(0, (surf - q.y - 25) / 170)), ph = q.ph ?? 0;
                const tx = (Math.sin(q.y * 0.017 + t * 2.3 + ph) + Math.sin(q.x * 0.011 - t * 1.6 + ph * 1.7)) * 85;
                const ty = (Math.cos(q.x * 0.015 + t * 2.0 + ph) + Math.sin(q.y * 0.021 + t * 3.1 + ph * 2.3)) * 55;
                q.vx += ((p.left + q.tfx! * p.w - q.x) / rem - q.vx) * Math.min(1, (0.9 + 4.1 * near) * dt);
                q.vy += (120 - q.vy) * 1.5 * dt;
                q.x += (q.vx + tx * (1 - near)) * dt; q.y += (q.vy + ty * (1 - near)) * dt;
                const size = q.r * 2.4;
                c.globalAlpha = q.a;
                c.drawImage(sharp, q.x - size / 2, q.y - size / 2, size, size);
                puffs[n++] = q;
                continue;
              }
            }
          }
          const air = gusting ? gust(q.x) * gustDir * gustS * 280 : 0;
          q.vx += (air + wind - q.vx) * 1.6 * dt;
          q.vy += (150 - q.vy * 1.5) * dt; // сила тяжіння й опір повітря: падає не швидше ≈100 px/с
          const eddy = q.ph === undefined ? 0 : Math.min(1, Math.abs(q.vx) / 160); // завихрення — лише в швидкому потоці
          q.x += (q.vx + Math.sin(q.y * 0.017 + t * 2.3 + (q.ph ?? 0)) * 70 * eddy) * dt;
          q.y += (q.vy + Math.cos(q.x * 0.015 + t * 2.0 + (q.ph ?? 0)) * 50 * eddy) * dt;
          if (q.y > H + 10 || q.x < -30 || q.x > W + 30) continue;
          if (q.vy > 0) {
            const p = landOn(q.x, q.y, q.vy * dt, q.age < 0.5 ? q.from : undefined);
            if (p) { deposit(p, q.x, 0.6); continue; }
          }
          const size = q.r * 2.4;
          c.globalAlpha = q.a * Math.min(1, q.age * 8);
          c.drawImage(sharp, q.x - size / 2, q.y - size / 2, size, size);
          puffs[n++] = q;
        }
        puffs.length = n;
      }
      // полотно із заметами лежить у сторінці: ставимо його довкола екрана і малюємо в координатах сторінки
      // Полотно із заметами прокручується разом зі сторінкою, тож між перемальовуваннями воно не відстає.
      // На телефоні малюємо його через кадр (у спрощеному режимі — кожен третій), щокадру — лише поки їде банер.
      if (lite && !groundDirty && frame % (low ? 3 : 2) !== 0 && Math.abs(sy - groundSy) < GROUND_PAD * 0.5) { c.restore(); c.globalAlpha = 1; return; }
      groundDirty = false; groundSy = sy;
      groundTop = Math.max(0, Math.min(sy - GROUND_PAD, docH - groundH));
      ground.style.transform = `translateY(${groundTop}px)`;
      gc.clearRect(0, 0, W, groundH);
      gc.save();
      gc.translate(0, sy - groundTop);
      const drawn: Pile[] = [];
      for (const p of piles.values()) { const y = p.top - sy; if (p.alpha > 0.03 && y > -GROUND_PAD && y < H + GROUND_PAD) drawn.push(p); }
      // --- замети: мʼякий горбок зі світлим верхом і холодною тінню знизу; де снігу мало — окремі крупинки ---
      for (const p of drawn) {
        const h = p.h, cap = p.cap, base = p.base, gr = p.grain, n = h.length, cw = p.cw, y0 = p.top - sy + 1;
        let top = 0;
        for (let i = 0; i < n; i++) if (h[i] > top) top = h[i];
        if (top < 0.12) continue;
        gc.globalAlpha = p.alpha;
        if (top > 0.8) {
          const ty = p.ty, small = p.kind === "text" || p.kind === "btn";
          // верхня лінія: згладжуємо сусідів, щоб сніг лежав мʼякою подушкою, а не повторював кожен піксель
          let any = false;
          for (let i = 0; i < n; i++) {
            let sum = 0, wsum = 0, snow = 0;
            for (let k = -3; k <= 3; k++) {
              const j = i + k;
              if (j < 0 || j >= n || cap[j] <= 0) continue;
              const wk = 4 - Math.abs(k), body = Math.max(0, h[j] - 0.5);
              sum += (base[j] - body) * wk; wsum += wk; snow += body;
            }
            ty[i] = snow > 0.4 && wsum ? Math.min(base[i], sum / wsum) : base[i];
            if (base[i] - ty[i] > 0.6) any = true;
          }
          if (any) {
            gc.beginPath();
            for (let a = 0; a < n; a++) {
              if (cap[a] <= 0) continue;
              let e = a;
              while (e + 1 < n && cap[e + 1] > 0) e++;
              // один суцільний відрізок поверхні a…e: верх замету зліва направо, назад — по самій поверхні
              let px = p.left + a * cw, py = y0 + base[a];
              gc.moveTo(px, py);
              for (let i = a; i <= e; i++) {
                const x = p.left + (i + 0.5) * cw, y = y0 + ty[i];
                gc.quadraticCurveTo(px, py, (px + x) / 2, (py + y) / 2);
                px = x; py = y;
              }
              gc.quadraticCurveTo(px, py, p.left + (e + 1) * cw, y0 + base[e]);
              for (let i = e; i >= a; i--) gc.lineTo(p.left + (i + 0.5) * cw, y0 + base[i] + (small ? 0.8 : 1.2));
              gc.closePath();
              a = e;
            }
            if (p.curved) gc.fillStyle = "rgba(250,252,255,0.97)";
            else {
              const g = gc.createLinearGradient(0, y0 - top, 0, y0 + 1);
              g.addColorStop(0, "rgba(255,255,255,0.98)");
              g.addColorStop(0.5, "rgba(240,244,251,0.97)");
              g.addColorStop(1, "rgba(170,186,214,0.94)");
              gc.fillStyle = g;
            }
            // замет відкидає тінь на поверхню під ним — так він відділяється і від світлої кнопки, і від літер
            if (lite) { // розмита тінь — найдорожча операція полотна на телефоні; замість неї тонкий темний контур
              gc.strokeStyle = "rgba(8,14,30,0.38)"; gc.lineWidth = small ? 1.4 : 2.2; gc.stroke();
              gc.fill();
            } else {
              gc.shadowColor = "rgba(8,14,30,0.6)"; gc.shadowBlur = small ? 3 : 6; gc.shadowOffsetY = small ? 1.2 : 2.5;
              gc.fill();
              gc.shadowColor = "transparent"; gc.shadowBlur = 0; gc.shadowOffsetY = 0;
            }
          }
        }
        // крупинки: припорошений край і розсип довкола горбків
        gc.fillStyle = "rgba(246,249,253,0.85)";
        for (let i = 1; i < n - 1; i++) {
          if (h[i] < 0.12 || gr[i] > Math.min(0.9, h[i] * 0.55)) continue;
          const sz = 0.9 + gr[n - 1 - i] * 0.9;
          gc.fillRect(p.left + i * cw + (gr[i] * 9) % cw, y0 + base[i] - sz * 0.6 - Math.max(0, h[i] - 0.6) * 0.5 * gr[(i * 7) % n], sz, sz * 0.8);
        }
      }
      // --- сніговики ---
      gc.globalAlpha = 1;
      for (let i = 0; i < men.length; i++) {
        const m = men[i];
        let p = m.pile;
        if (p && (!p.el.isConnected || p.alpha < 0.5)) { // картка зникла або банер поїхав убік — сніговик розсипається
          if (p.el.isConnected) crumble(i, false);
          p = m.pile = null;
        }
        if (!p) { if (frame % 30 === 0) placeMan(i, vis, sy); if (!m.pile) { hideMan(i); continue; } p = m.pile; }
        const col = Math.min(p.h.length - 1, Math.max(0, Math.floor((m.fx * p.w) / p.cw)));
        const x = p.left + m.fx * p.w, yb = p.top - sy + p.base[col] - Math.min(2.5, p.h[col]) + 1.5;
        if (yb < wireTop + manS * 0.6 || yb > H + manS) { // прокрутили повз: трохи почекає і переїде туди, де його видно
          m.away += dt;
          hideMan(i);
          if (m.away > 2.5) placeMan(i, vis, sy);
          continue;
        }
        m.away = 0;
        const u = Math.min(1, (t - m.born) / 0.5), k = 1 + 1.9 * Math.pow(u - 1, 3) + 0.9 * Math.pow(u - 1, 2); // виростає з легким «пружком»
        const { cv, w, h } = manSprite;
        gc.fillStyle = "rgba(0,0,0,0.3)";
        gc.beginPath(); gc.ellipse(x, yb + 0.5, manS * 0.3 * k, 2.2 * k, 0, 0, TAU); gc.fill();
        gc.drawImage(cv, x - (w / 2) * k, yb - (h - 1) * k, w * k, h * k);
        const el = manRefs.current[i];
        if (el) {
          const pos = `translate(${Math.round(x - manS * 0.4)}px,${Math.round(yb - manS + sy)}px)`; // координати сторінки
          if (pos !== m.pos) { if (m.pos === "none" || !m.pos) { el.style.display = "block"; el.style.width = `${Math.round(manS * 0.8)}px`; el.style.height = `${manS}px`; } el.style.transform = pos; m.pos = pos; }
        }
      }
      gc.restore();
      c.restore();
      c.globalAlpha = 1;
    };

    const still = () => { // без анімації: гірлянда світить рівно, снігу немає
      sctx.clearRect(0, 0, W, H);
      gc.clearRect(0, 0, W, groundH);
      hideMan(0); hideMan(1);
      for (const b of bulbs) b.level = b.base;
      drawWire(); drawLit();
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000 || 0); // після паузи вкладки — без стрибка
      last = now; t += dt; frame++;
      // Пристрій стабільно не встигає (кадр довший за 28 мс півтори секунди поспіль) — спрощуємо назавжди до перезавантаження:
      // удвічі менше сніжинок, гірлянда й замети перемальовуються рідше. Сюди ж потрапляє режим енергозбереження (30 кадрів/с).
      if (!low && frame > 120) {
        slow = dt > 0.028 ? slow + 1 : Math.max(0, slow - 2);
        if (slow > 45) { low = lite = true; flakes = flakes.filter((_, i) => i % 2 === 0); }
      }
      for (const b of bulbs) b.level = levelOf(b);
      if (!low || frame % 2 === 0) drawWire();
      drawSnow(dt);
      if (frame % 3 === 0) drawLit();
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (!W || !H) return;
      if (reduce.matches) { still(); return; }
      if (document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const relayout = () => { layout(); start(); };

    // зміна ширини/висоти вікна або висоти сторінки (довантажився вміст — текст зсунувся)
    const ro = new ResizeObserver(relayout);
    ro.observe(document.documentElement);
    window.addEventListener("resize", relayout);
    const onScroll = () => { if (reduce.matches) drawLit(); }; // без анімації світло на літерах оновлюємо за прокруткою
    window.addEventListener("scroll", onScroll, { passive: true });
    document.addEventListener("visibilitychange", start);
    reduce.addEventListener("change", start);
    document.fonts?.ready.then(relayout).catch(() => {}); // після шрифтів заголовок змінює розмір
    relayout();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", relayout);
      window.removeEventListener("scroll", onScroll);
      document.removeEventListener("visibilitychange", start);
      reduce.removeEventListener("change", start);
      lit.forEach((l) => l.el.style.removeProperty("--lit"));
    };
  }, []);

  // у <body>, а не всередині Hero: шари закріплені на екрані й лежать над усім вмістом сторінки
  return createPortal(
    <>
      <canvas ref={snowRef} className="sny sny-snow" aria-hidden />
      <canvas ref={wireRef} className="sny sny-wire" aria-hidden />
      {/* шар, що прокручується разом зі сторінкою: замети, сніговики й невидимі кнопки поверх них (полотно кліків не ловить) */}
      <div className="sny-ground">
        <canvas ref={groundRef} aria-hidden />
      {[0, 1].map((i) => (
          <button key={i} type="button" className="sny-man" ref={(el) => { manRefs.current[i] = el; }}
            aria-label="Сніговик — натисніть, щоб розсипати" onClick={() => crumbleRef.current(i)} />
        ))}
      </div>
      <SnowBuild />
    </>,
    document.body,
  );
}
