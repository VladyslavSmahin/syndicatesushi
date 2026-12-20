"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Season } from "@/lib/season";

// Сезонний декор для всіх тем, крім новорічної (та має власний компонент SeasonNewYear зі снігом і заметами).
// Два полотна, закріплені на екрані й прозорі для кліків:
//   wire — смуга одразу під шапкою: шнур із підвісками (сердечка, писанки, ліхтарики, прапорці…);
//   air  — увесь екран: рідкі частинки в повітрі (пелюстки, конфеті, листя…).
// Кожна тема — запис у THEMES: що висить на шнурі та що літає. Усе намальоване кодом, без картинок.
// Анімація зупиняється, коли вкладка прихована; prefers-reduced-motion — лише нерухомий шнур, без частинок.

type Decor = Exclude<Season, "newyear">;
type G = CanvasRenderingContext2D;
interface Sprite { c: HTMLCanvasElement; w: number; h: number }

const TAU = Math.PI * 2;
const GLOW_PAD = 96; // запас смуги під шнуром — на сяйво й довгі підвіски
const WIRE_Y = 3;

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

/** Спрайт w×h (логічні px) з урахуванням щільності екрана; draw малює в логічних координатах. */
function make(w: number, h: number, dpr: number, draw: (g: G) => void): Sprite {
  const c = document.createElement("canvas");
  c.width = Math.ceil(w * dpr); c.height = Math.ceil(h * dpr);
  const g = c.getContext("2d")!;
  g.scale(dpr, dpr);
  draw(g);
  return { c, w, h };
}

const glowSprite = (rgb: string, dpr: number) => make(64, 64, dpr, (g) => {
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, `rgba(${rgb},0.9)`); gr.addColorStop(0.25, `rgba(${rgb},0.35)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 64, 64);
});

// ---------- фігури ----------

function heartPath(g: G, cx: number, cy: number, s: number) {
  g.beginPath();
  g.moveTo(cx, cy + s * 0.46);
  g.bezierCurveTo(cx - s * 0.72, cy - s * 0.02, cx - s * 0.42, cy - s * 0.62, cx, cy - s * 0.24);
  g.bezierCurveTo(cx + s * 0.42, cy - s * 0.62, cx + s * 0.72, cy - s * 0.02, cx, cy + s * 0.46);
  g.closePath();
}

/** Паперове сердечко: мʼякий градієнт і ледь помітний згин посередині. */
const paperHeart = (dpr: number, a: string, b: string) => make(26, 26, dpr, (g) => {
  heartPath(g, 13, 13, 22);
  const gr = g.createLinearGradient(4, 3, 22, 24);
  gr.addColorStop(0, a); gr.addColorStop(1, b);
  g.fillStyle = gr; g.fill();
  g.save(); g.clip();
  g.fillStyle = "rgba(0,0,0,0.13)"; g.fillRect(13, 0, 13, 26);
  g.fillStyle = "rgba(255,255,255,0.16)"; g.beginPath(); g.ellipse(8.5, 8.5, 3.6, 2.2, -0.7, 0, TAU); g.fill();
  g.restore();
});

/** Пелюстка: крапля з прожилком, світліша до краю. */
const petal = (dpr: number, inner: string, outer: string, w = 14, h = 18) => make(w + 2, h + 2, dpr, (g) => {
  const cx = (w + 2) / 2, t = 1, b = h + 1;
  g.beginPath();
  g.moveTo(cx, t);
  g.bezierCurveTo(cx + w * 0.62, t + h * 0.22, cx + w * 0.52, b - h * 0.12, cx, b);
  g.bezierCurveTo(cx - w * 0.52, b - h * 0.12, cx - w * 0.62, t + h * 0.22, cx, t);
  const gr = g.createRadialGradient(cx, b - h * 0.2, 1, cx, b - h * 0.4, h * 0.8);
  gr.addColorStop(0, inner); gr.addColorStop(1, outer);
  g.fillStyle = gr; g.fill();
  g.strokeStyle = "rgba(0,0,0,0.12)"; g.lineWidth = 0.6;
  g.beginPath(); g.moveTo(cx, t + 3); g.quadraticCurveTo(cx + 0.8, (t + b) / 2, cx, b - 2); g.stroke();
});

const softDot = (dpr: number, rgb: string, size = 12) => make(size, size, dpr, (g) => {
  const r = size / 2, gr = g.createRadialGradient(r, r, 0, r, r, r);
  gr.addColorStop(0, `rgba(${rgb},1)`); gr.addColorStop(0.45, `rgba(${rgb},0.55)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, size, size);
});

/** Гілочка мімози: стебло, пухнасті жовті кульки, два перисті листки. */
const mimosa = (dpr: number, seed: number) => make(34, 40, dpr, (g) => {
  const r = mulberry(seed);
  g.strokeStyle = "#5d6b33"; g.lineWidth = 1.1; g.lineCap = "round";
  g.beginPath(); g.moveTo(17, 0); g.quadraticCurveTo(15 + r() * 4, 16, 17, 30); g.stroke();
  for (const side of [-1, 1]) { // листки: вісь і короткі штрихи
    const ax = 17 + side * 11, ay = 8 + r() * 4;
    g.strokeStyle = "#6f8040"; g.lineWidth = 0.8;
    g.beginPath(); g.moveTo(17, 4); g.quadraticCurveTo(17 + side * 6, 4, ax, ay); g.stroke();
    for (let k = 1; k <= 5; k++) {
      const x = 17 + (side * 11 * k) / 5.5, y = 4 + ((ay - 4) * k) / 5.5;
      g.beginPath(); g.moveTo(x, y); g.lineTo(x + side * 1.5, y + 4); g.moveTo(x, y); g.lineTo(x + side * 2.5, y - 2.6); g.stroke();
    }
  }
  const balls = 6 + Math.floor(r() * 3);
  for (let k = 0; k < balls; k++) {
    const y = 12 + (k / balls) * 22 + r() * 2, x = 17 + (k % 2 ? 1 : -1) * (2.5 + r() * 5), rad = 3 + r() * 1.5;
    const gr = g.createRadialGradient(x - 1, y - 1, 0.2, x, y, rad);
    gr.addColorStop(0, "#fff2a0"); gr.addColorStop(0.6, "#f3c93a"); gr.addColorStop(1, "#c9962033");
    g.fillStyle = gr; g.beginPath(); g.arc(x, y, rad, 0, TAU); g.fill();
    g.fillStyle = "rgba(255,236,150,0.75)"; // пушок по краю
    for (let j = 0; j < 9; j++) { const a = r() * TAU; g.fillRect(x + Math.cos(a) * rad - 0.3, y + Math.sin(a) * rad - 0.3, 0.7, 0.7); }
  }
});

function eggPath(g: G, cx: number, top: number, w: number, h: number) {
  g.beginPath();
  g.moveTo(cx, top);
  g.bezierCurveTo(cx + w * 0.42, top, cx + w * 0.56, top + h * 0.56, cx + w * 0.5, top + h * 0.68);
  g.bezierCurveTo(cx + w * 0.42, top + h * 0.92, cx + w * 0.2, top + h, cx, top + h);
  g.bezierCurveTo(cx - w * 0.2, top + h, cx - w * 0.42, top + h * 0.92, cx - w * 0.5, top + h * 0.68);
  g.bezierCurveTo(cx - w * 0.56, top + h * 0.56, cx - w * 0.42, top, cx, top);
  g.closePath();
}

/** Писанка: основа, пояси орнаменту (зигзаг, крапки, смуги), блік. Висить на петельці. */
const pysanka = (dpr: number, base: string, a: string, b: string, kind: number) => make(22, 34, dpr, (g) => {
  g.strokeStyle = "rgba(210,196,170,0.7)"; g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(11, 0); g.lineTo(11, 7); g.stroke();
  eggPath(g, 11, 7, 19, 26);
  g.fillStyle = base; g.fill();
  g.save(); g.clip();
  g.lineWidth = 1.1;
  const band = (y: number, h: number, col: string) => { g.fillStyle = col; g.fillRect(0, y, 22, h); };
  const zig = (y: number, col: string, amp: number) => {
    g.strokeStyle = col; g.beginPath();
    for (let x = 0; x <= 22; x += 2.75) g.lineTo(x, y + ((x / 2.75) % 2 ? amp : -amp));
    g.stroke();
  };
  const dots = (y: number, col: string) => { g.fillStyle = col; for (let x = 2.5; x < 22; x += 3.4) { g.beginPath(); g.arc(x, y, 0.9, 0, TAU); g.fill(); } };
  if (kind === 0) { band(17, 6.5, a); zig(20.2, b, 1.6); dots(14.5, b); dots(26, b); }
  else if (kind === 1) { band(12.5, 2, a); band(25, 2, a); zig(19.8, a, 2.6); dots(19.8, b); }
  else { band(15.5, 9, a); zig(17.6, base, 1.2); zig(22.4, base, 1.2); dots(20, b); band(11.5, 1, b); band(27.5, 1, b); }
  const sh = g.createLinearGradient(2, 0, 21, 0); // обʼєм: тінь праворуч
  sh.addColorStop(0, "rgba(255,255,255,0.10)"); sh.addColorStop(0.45, "rgba(0,0,0,0)"); sh.addColorStop(1, "rgba(0,0,0,0.34)");
  g.fillStyle = sh; g.fillRect(0, 7, 22, 27);
  g.fillStyle = "rgba(255,255,255,0.34)"; g.beginPath(); g.ellipse(7.3, 14, 1.7, 3.6, 0.35, 0, TAU); g.fill();
  g.restore();
});

/** Паперовий ліхтарик: ребриста бочечка, чорні обідки, китиця; світиться зсередини. */
const lantern = (dpr: number) => make(24, 40, dpr, (g) => {
  g.strokeStyle = "rgba(190,170,140,0.7)"; g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(12, 0); g.lineTo(12, 5); g.stroke();
  g.beginPath(); g.ellipse(12, 18, 10, 12.5, 0, 0, TAU);
  const gr = g.createRadialGradient(12, 17, 1, 12, 18, 13);
  gr.addColorStop(0, "#ffb163"); gr.addColorStop(0.45, "#e2452f"); gr.addColorStop(1, "#8f1d18");
  g.fillStyle = gr; g.fill();
  g.save(); g.clip();
  g.strokeStyle = "rgba(60,8,6,0.42)"; g.lineWidth = 0.7;
  for (let y = 8; y < 30; y += 2.9) { g.beginPath(); g.ellipse(12, y, 10.4, 1.5, 0, 0, Math.PI); g.stroke(); }
  g.restore();
  g.fillStyle = "#17120f";
  g.fillRect(7, 4.4, 10, 2.6); g.fillRect(7.5, 29.4, 9, 2.4);
  g.strokeStyle = "#c9a84c"; g.lineWidth = 0.9;
  g.beginPath(); g.moveTo(12, 31.8); g.lineTo(12, 39); g.moveTo(10.6, 34); g.lineTo(10.4, 39); g.moveTo(13.4, 34); g.lineTo(13.6, 39); g.stroke();
});

/** Рол (вид зверху): норі, рис із зернятками, начинка. */
const maki = (dpr: number, fill: string, fill2: string, seed: number) => make(22, 22, dpr, (g) => {
  const r = mulberry(seed);
  g.fillStyle = "#12181a"; g.beginPath(); g.arc(11, 11, 10.5, 0, TAU); g.fill();
  g.strokeStyle = "rgba(120,150,140,0.35)"; g.lineWidth = 0.6; g.beginPath(); g.arc(11, 11, 10.1, 0, TAU); g.stroke();
  g.fillStyle = "#f4efe4"; g.beginPath(); g.arc(11, 11, 8.6, 0, TAU); g.fill();
  g.fillStyle = "rgba(170,160,140,0.5)";
  for (let k = 0; k < 26; k++) { const a = r() * TAU, d = 3.8 + r() * 4.2; g.beginPath(); g.ellipse(11 + Math.cos(a) * d, 11 + Math.sin(a) * d, 0.95, 0.5, r() * 3, 0, TAU); g.fill(); }
  const gr = g.createRadialGradient(10, 10, 0.5, 11, 11, 4);
  gr.addColorStop(0, fill2); gr.addColorStop(1, fill);
  g.fillStyle = gr; g.beginPath(); g.arc(11, 11, 3.7, 0, TAU); g.fill();
});

/** Трикутний прапорець: тканина зі складкою світла. Кріпиться верхнім краєм до шнура. */
const flag = (dpr: number, col: string, w = 26, h = 31) => make(w, h, dpr, (g) => {
  g.beginPath(); g.moveTo(0.5, 0); g.lineTo(w - 0.5, 0); g.lineTo(w / 2, h - 0.5); g.closePath();
  g.fillStyle = col; g.fill();
  g.save(); g.clip();
  const gr = g.createLinearGradient(0, 0, w, 0);
  gr.addColorStop(0, "rgba(255,255,255,0.14)"); gr.addColorStop(0.5, "rgba(0,0,0,0.0)"); gr.addColorStop(1, "rgba(0,0,0,0.26)");
  g.fillStyle = gr; g.fillRect(0, 0, w, h);
  g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(0, 0, w, 1.6);
  g.restore();
});

/** Гарбуз-ліхтар: часточки, хвостик, вирізане обличчя (світиться окремим сяйвом). */
const pumpkin = (dpr: number, face: number) => make(30, 34, dpr, (g) => {
  g.strokeStyle = "rgba(150,140,120,0.6)"; g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(15, 0); g.lineTo(15, 7); g.stroke();
  g.fillStyle = "#4f5a2a"; g.beginPath(); g.moveTo(13.6, 10.5); g.quadraticCurveTo(13, 6, 16.4, 5.6); g.lineTo(17, 7.4); g.quadraticCurveTo(15.4, 8, 16.2, 10.5); g.closePath(); g.fill();
  for (const [dx, rx, col] of [[-7.6, 5.4, "#b6500f"], [7.6, 5.4, "#b6500f"], [-4, 6.2, "#d9661a"], [4, 6.2, "#d9661a"], [0, 6.4, "#ea7d24"]] as const) {
    g.fillStyle = col; g.beginPath(); g.ellipse(15 + dx, 21, rx, 11, 0, 0, TAU); g.fill();
  }
  g.fillStyle = "rgba(255,200,120,0.22)"; g.beginPath(); g.ellipse(11, 15.5, 2.2, 4, 0.4, 0, TAU); g.fill();
  g.fillStyle = "#ffd76a";
  const tri = (x: number, y: number, s: number, up = true) => { g.beginPath(); g.moveTo(x - s, y + (up ? s : -s)); g.lineTo(x + s, y + (up ? s : -s)); g.lineTo(x, y - (up ? s : -s)); g.closePath(); g.fill(); };
  tri(10, 18.5, 2.4); tri(20, 18.5, 2.4);
  if (face === 0) tri(15, 22.4, 1.3);
  g.beginPath(); // усмішка-зигзаг
  g.moveTo(8, 24.4);
  if (face === 0) { g.lineTo(10.5, 26.2); g.lineTo(12.4, 24.6); g.lineTo(15, 26.6); g.lineTo(17.6, 24.6); g.lineTo(19.5, 26.2); g.lineTo(22, 24.4); g.quadraticCurveTo(15, 31.6, 8, 24.4); }
  else { g.quadraticCurveTo(15, 27.2, 22, 24.4); g.quadraticCurveTo(15, 31.2, 8, 24.4); }
  g.fill();
});

/** Осінній листок: загострений овал із прожилками. */
const leaf = (dpr: number, a: string, b: string) => make(18, 24, dpr, (g) => {
  g.beginPath(); g.moveTo(9, 1);
  g.bezierCurveTo(17.5, 6, 16.5, 16, 9, 21); g.bezierCurveTo(1.5, 16, 0.5, 6, 9, 1);
  const gr = g.createLinearGradient(2, 2, 16, 20);
  gr.addColorStop(0, a); gr.addColorStop(1, b);
  g.fillStyle = gr; g.fill();
  g.strokeStyle = "rgba(40,18,4,0.5)"; g.lineWidth = 0.7;
  g.beginPath(); g.moveTo(9, 3); g.lineTo(9, 23.5);
  for (let y = 7; y < 18; y += 3.6) { g.moveTo(9, y + 2); g.lineTo(13.4, y - 0.6); g.moveTo(9, y + 2); g.lineTo(4.6, y - 0.6); }
  g.stroke();
});

/** Кажан: силует із розкритими крилами (змах — стисканням по висоті). */
const bat = (dpr: number) => make(34, 18, dpr, (g) => {
  g.fillStyle = "#6c5c86";
  g.beginPath();
  g.moveTo(17, 6); g.lineTo(15.4, 2.6); g.lineTo(15, 6.4);
  g.quadraticCurveTo(9, 1.5, 1, 4.5); g.quadraticCurveTo(5, 6.5, 5.5, 11); g.quadraticCurveTo(8.4, 8.6, 10.5, 12); g.quadraticCurveTo(13, 10, 15, 13.5);
  g.lineTo(17, 16); g.lineTo(19, 13.5);
  g.quadraticCurveTo(21, 10, 23.5, 12); g.quadraticCurveTo(25.6, 8.6, 28.5, 11); g.quadraticCurveTo(29, 6.5, 33, 4.5); g.quadraticCurveTo(25, 1.5, 19, 6.4);
  g.lineTo(18.6, 2.6); g.closePath(); g.fill();
});

/** Павутина в куті смуги (side: −1 лівий, 1 правий). */
function cobweb(g: G, x: number, side: number, size: number) {
  g.save();
  g.translate(x, 0); g.scale(-side, 1);
  g.strokeStyle = "rgba(226,222,232,0.26)"; g.lineWidth = 0.8; g.lineCap = "round";
  const rays = 6, span = Math.PI / 2;
  for (let k = 0; k <= rays; k++) { const a = (k / rays) * span; g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(a) * size, Math.sin(a) * size); g.stroke(); }
  for (let ring = 1; ring <= 4; ring++) {
    const rr = (size * ring) / 4.4;
    g.beginPath();
    for (let k = 0; k < rays; k++) {
      const a0 = (k / rays) * span, a1 = ((k + 1) / rays) * span, am = (a0 + a1) / 2;
      if (k === 0) g.moveTo(Math.cos(a0) * rr, Math.sin(a0) * rr);
      g.quadraticCurveTo(Math.cos(am) * rr * 0.86, Math.sin(am) * rr * 0.86, Math.cos(a1) * rr, Math.sin(a1) * rr); // провисає до кута
    }
    g.stroke();
  }
  g.restore();
}

/** Цінник: темна бирка із золотим кантом і знаком %. */
const tag = (dpr: number, tilt: number) => make(24, 40, dpr, (g) => {
  g.strokeStyle = "rgba(201,168,76,0.75)"; g.lineWidth = 0.8;
  g.beginPath(); g.moveTo(12, 0); g.lineTo(12, 9); g.stroke();
  g.translate(12, 9); g.rotate(tilt); g.translate(-12, -9);
  g.beginPath();
  g.moveTo(7, 7); g.lineTo(17, 7); g.lineTo(21, 12); g.lineTo(21, 36); g.quadraticCurveTo(21, 38, 19, 38); g.lineTo(5, 38); g.quadraticCurveTo(3, 38, 3, 36); g.lineTo(3, 12); g.closePath();
  const gr = g.createLinearGradient(3, 7, 21, 38);
  gr.addColorStop(0, "#23201a"); gr.addColorStop(1, "#0f0e0b");
  g.fillStyle = gr; g.fill();
  g.strokeStyle = "#c9a84c"; g.lineWidth = 1; g.stroke();
  g.fillStyle = "#0a0a0a"; g.beginPath(); g.arc(12, 11.6, 1.7, 0, TAU); g.fill();
  g.strokeStyle = "rgba(201,168,76,0.8)"; g.lineWidth = 0.7; g.stroke();
  g.fillStyle = "#e3c878"; g.font = "700 13px Arial, sans-serif"; g.textAlign = "center"; g.textBaseline = "middle";
  g.fillText("%", 12, 26);
});

/** Чотирипроменева іскра. */
const sparkle = (dpr: number, rgb: string) => make(16, 16, dpr, (g) => {
  const gr = g.createRadialGradient(8, 8, 0, 8, 8, 8);
  gr.addColorStop(0, `rgba(${rgb},0.9)`); gr.addColorStop(0.3, `rgba(${rgb},0.25)`); gr.addColorStop(1, `rgba(${rgb},0)`);
  g.fillStyle = gr; g.fillRect(0, 0, 16, 16);
  g.fillStyle = `rgba(${rgb},1)`;
  g.beginPath(); g.moveTo(8, 0.5); g.quadraticCurveTo(8.7, 7.3, 15.5, 8); g.quadraticCurveTo(8.7, 8.7, 8, 15.5); g.quadraticCurveTo(7.3, 8.7, 0.5, 8); g.quadraticCurveTo(7.3, 7.3, 8, 0.5); g.fill();
});

const confetto = (dpr: number, col: string, round: boolean) => make(8, 10, dpr, (g) => {
  g.fillStyle = col;
  if (round) { g.beginPath(); g.arc(4, 5, 3.4, 0, TAU); g.fill(); } else g.fillRect(1, 1, 6, 8);
  g.fillStyle = "rgba(255,255,255,0.22)"; g.fillRect(1, 1, 6, 2.4);
});

const balloon = (dpr: number, a: string, b: string) => make(30, 62, dpr, (g) => {
  g.strokeStyle = "rgba(200,196,206,0.45)"; g.lineWidth = 0.7;
  g.beginPath(); g.moveTo(15, 38); g.bezierCurveTo(11, 46, 19, 52, 15, 61); g.stroke();
  g.beginPath(); g.ellipse(15, 18, 13, 16.5, 0, 0, TAU);
  const gr = g.createRadialGradient(10, 11, 1, 15, 18, 18);
  gr.addColorStop(0, a); gr.addColorStop(1, b);
  g.fillStyle = gr; g.fill();
  g.fillStyle = b; g.beginPath(); g.moveTo(13, 34.4); g.lineTo(17, 34.4); g.lineTo(15.8, 37.6); g.lineTo(14.2, 37.6); g.closePath(); g.fill();
  g.fillStyle = "rgba(255,255,255,0.34)"; g.beginPath(); g.ellipse(9.4, 10.5, 2.2, 4.4, 0.5, 0, TAU); g.fill();
});

// ---------- теми ----------

type Motion = "fall" | "rise" | "fly" | "float";
interface Group {
  sprites: Sprite[];
  motion: Motion;
  /** скільки частинок на мегапіксель екрана і стеля */
  per: number; max: number;
  /** масштаб спрайта */
  size: [number, number];
  /** швидкість, px/с */
  speed: [number, number];
  alpha: [number, number];
  /** розмах погойдування вбік, px/с */
  sway?: number;
  /** обертання, рад/с */
  spin?: number;
  /** перевертається в польоті (пелюстки, конфеті) */
  tumble?: boolean;
  /** мерехтить (іскри) */
  twinkle?: boolean;
  additive?: boolean;
}
interface Theme {
  wire: string;
  /** крок підвісок, px: [телефон, ПК] */
  step: [number, number];
  items: Sprite[];
  /** розмах гойдання, рад */
  swing: number;
  /** прапорці: лежать уздовж шнура впритул, а не висять на нитці */
  bunting?: boolean;
  /** сяйво підвіски: колір, центр відносно верху спрайта, радіус, сила мерехтіння 0..1 */
  glow?: { rgb: string; y: number; r: number; flicker: number };
  corners?: (g: G, W: number, mobile: boolean) => void;
  groups: Group[];
}

const THEMES: Record<Decor, (dpr: number) => Theme> = {
  // паперові сердечка на шнурі, у повітрі — пелюстки троянд
  valentine: (dpr) => ({
    wire: "rgba(214,190,176,0.55)", step: [36, 46], swing: 0.16,
    items: [paperHeart(dpr, "#d8344f", "#9c1830"), paperHeart(dpr, "#f2a7b4", "#cf6f84"), paperHeart(dpr, "#f3e7dc", "#cdb9a8"), paperHeart(dpr, "#b3213d", "#74101f")],
    groups: [{
      sprites: [petal(dpr, "#7d0f22", "#d23a52"), petal(dpr, "#8e1730", "#e0637a"), petal(dpr, "#5f0b1a", "#b32340", 12, 15)],
      motion: "fall", per: 13, max: 30, size: [0.7, 1.25], speed: [26, 58], alpha: [0.55, 0.95], sway: 26, spin: 0.7, tumble: true,
    }],
  }),
  // гілочки мімози, у повітрі — світлі пелюстки й жовтий пушок
  march8: (dpr) => ({
    wire: "rgba(122,138,74,0.7)", step: [44, 58], swing: 0.11,
    items: [mimosa(dpr, 11), mimosa(dpr, 23), mimosa(dpr, 37), mimosa(dpr, 58)],
    groups: [
      { sprites: [petal(dpr, "#f6c9d3", "#fff3f5"), petal(dpr, "#f0b4c4", "#fde6ec", 12, 15)], motion: "fall", per: 9, max: 22, size: [0.65, 1.1], speed: [22, 48], alpha: [0.5, 0.9], sway: 24, spin: 0.6, tumble: true },
      { sprites: [softDot(dpr, "246,208,70", 10)], motion: "fall", per: 7, max: 16, size: [0.5, 1], speed: [14, 30], alpha: [0.45, 0.85], sway: 16 },
    ],
  }),
  // писанки на шнурі, у повітрі — вербовий пух
  easter: (dpr) => ({
    wire: "rgba(210,196,170,0.5)", step: [40, 52], swing: 0.13,
    items: [
      pysanka(dpr, "#a3211f", "#f2c84b", "#fff4dc", 0), pysanka(dpr, "#1f4f8f", "#f2c84b", "#fff4dc", 1), pysanka(dpr, "#e0a52c", "#8c1d1a", "#2a2018", 2),
      pysanka(dpr, "#2f6b3c", "#f2c84b", "#fff4dc", 1), pysanka(dpr, "#f1e6d2", "#a3211f", "#1f4f8f", 0), pysanka(dpr, "#5a2a6e", "#f2c84b", "#fff4dc", 2),
    ],
    groups: [{ sprites: [softDot(dpr, "255,252,240", 12)], motion: "rise", per: 8, max: 18, size: [0.45, 1], speed: [8, 20], alpha: [0.3, 0.7], sway: 14 }],
  }),
  // паперові ліхтарики з теплим світлом, у повітрі — маленькі роли
  sushiday: (dpr) => ({
    wire: "rgba(150,120,96,0.75)", step: [50, 66], swing: 0.09,
    items: [lantern(dpr)],
    glow: { rgb: "255,140,70", y: 18, r: 54, flicker: 0.12 },
    groups: [{
      sprites: [maki(dpr, "#e8703f", "#ffab7a", 3), maki(dpr, "#5f9b4a", "#a7d58a", 8), maki(dpr, "#b5283c", "#ea6c7c", 15), maki(dpr, "#f1c84a", "#fff0a8", 21)],
      motion: "fall", per: 5, max: 12, size: [0.6, 1.05], speed: [20, 40], alpha: [0.6, 0.95], sway: 10, spin: 0.5,
    }],
  }),
  // синьо-жовті прапорці, у повітрі — рідкий золотий пил
  independence: (dpr) => ({
    wire: "rgba(200,196,206,0.55)", step: [29, 31], swing: 0.07, bunting: true,
    items: [flag(dpr, "#0f5fc0"), flag(dpr, "#f6cc1f")],
    groups: [{ sprites: [softDot(dpr, "246,206,74", 10)], motion: "float", per: 6, max: 14, size: [0.4, 0.9], speed: [5, 12], alpha: [0.2, 0.6], sway: 10, additive: true }],
  }),
  // гарбузи-ліхтарі з миготливим світлом, павутина в кутах; у повітрі — листя й зрідка кажан
  halloween: (dpr) => ({
    wire: "rgba(130,116,100,0.7)", step: [52, 70], swing: 0.1,
    items: [pumpkin(dpr, 0), pumpkin(dpr, 1)],
    glow: { rgb: "255,150,40", y: 21, r: 40, flicker: 0.42 },
    corners: (g, W, mobile) => { const s = mobile ? 46 : 64; cobweb(g, 0, -1, s); cobweb(g, W, 1, s); },
    groups: [
      { sprites: [leaf(dpr, "#e07a1f", "#8a3a0c"), leaf(dpr, "#c9981f", "#7a5210"), leaf(dpr, "#a8361a", "#5a1a0c")], motion: "fall", per: 9, max: 22, size: [0.7, 1.2], speed: [30, 62], alpha: [0.55, 0.95], sway: 30, spin: 0.9, tumble: true },
      { sprites: [bat(dpr)], motion: "fly", per: 1.6, max: 3, size: [0.7, 1.1], speed: [90, 150], alpha: [0.75, 0.95] },
    ],
  }),
  // цінники з відсотком, у повітрі — золоті іскри
  blackfriday: (dpr) => ({
    wire: "rgba(201,168,76,0.6)", step: [44, 58], swing: 0.15,
    items: [tag(dpr, 0), tag(dpr, 0.07), tag(dpr, -0.06)],
    groups: [{ sprites: [sparkle(dpr, "236,204,120")], motion: "float", per: 9, max: 22, size: [0.45, 1.05], speed: [6, 16], alpha: [0.25, 0.9], sway: 8, twinkle: true, additive: true }],
  }),
  // святкові прапорці, у повітрі — конфеті та кілька кульок
  birthday: (dpr) => ({
    wire: "rgba(200,196,206,0.55)", step: [29, 31], swing: 0.08, bunting: true,
    items: [flag(dpr, "#c9a84c"), flag(dpr, "#8e2b3a"), flag(dpr, "#c0bec8"), flag(dpr, "#2f6f73"), flag(dpr, "#ede3cf")],
    groups: [
      {
        sprites: ["#c9a84c", "#c0bec8", "#b8374b", "#3f8f93", "#ede3cf"].flatMap((c, k) => [confetto(dpr, c, k % 2 === 0)]),
        motion: "fall", per: 20, max: 44, size: [0.7, 1.2], speed: [34, 78], alpha: [0.6, 1], sway: 34, spin: 1.6, tumble: true,
      },
      { sprites: [balloon(dpr, "#f0d68a", "#a9832a"), balloon(dpr, "#e7e5ee", "#8d8a99"), balloon(dpr, "#d9566a", "#7c1e2e")], motion: "rise", per: 1.6, max: 3, size: [0.8, 1.1], speed: [22, 36], alpha: [0.85, 0.95], sway: 8 },
    ],
  }),
};

interface Swag { x: number; span: number; sag: number }
interface Item { x: number; y: number; sp: Sprite; thread: number; ph: number; slope: number }
interface Part { g: Group; sp: Sprite; x: number; y: number; s: number; v: number; a: number; rot: number; vr: number; ph: number; dir: number }

export default function SeasonDecor({ season }: { season: Decor }) {
  const airRef = useRef<HTMLCanvasElement>(null);
  const wireRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const air = airRef.current, wire = wireRef.current;
    if (!air || !wire) return;
    const actx = air.getContext("2d"), wctx = wire.getContext("2d");
    if (!actx || !wctx) return;

    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let W = 0, H = 0, dpr = 1, wireH = 0, seededW = 0, mobile = false;
    let theme: Theme | null = null;
    let glow: Sprite | null = null;
    let swags: Swag[] = [];
    let items: Item[] = [];
    let parts: Part[] = [];
    let raf = 0, last = 0, t = 0;

    const fit = (c: HTMLCanvasElement, ctx: G, w: number, h: number) => {
      c.width = Math.round(w * dpr); c.height = Math.round(h * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    /** Низ закріпленої шапки (і панелі категорій на телефоні): звідси висить шнур. */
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

    const swagAt = (x: number) => swags.find((s) => x >= s.x && x <= s.x + s.span) ?? swags[swags.length - 1];
    const wireYAt = (x: number) => { const s = swagAt(x); const u = Math.min(1, Math.max(0, (x - s.x) / s.span)); return WIRE_Y + s.sag * 4 * u * (1 - u); };
    const slopeAt = (x: number) => { const s = swagAt(x); const u = Math.min(1, Math.max(0, (x - s.x) / s.span)); return Math.atan((s.sag * 4 * (1 - 2 * u)) / s.span); };

    const spawn = (g: Group, r: () => number, anywhere: boolean): Part => {
      const s = g.size[0] + r() * (g.size[1] - g.size[0]);
      const depth = (s - g.size[0]) / (g.size[1] - g.size[0] || 1); // більша — ближча: швидша й яскравіша
      const sp = g.sprites[Math.floor(r() * g.sprites.length)];
      const dir = r() < 0.5 ? -1 : 1;
      const p: Part = {
        g, sp, s, dir, x: r() * W, y: r() * H,
        v: g.speed[0] + (g.speed[1] - g.speed[0]) * (0.35 + 0.65 * depth) * (0.7 + r() * 0.3),
        a: g.alpha[0] + (g.alpha[1] - g.alpha[0]) * depth,
        rot: g.spin ? r() * TAU : 0, vr: g.spin ? (r() - 0.5) * 2 * g.spin : 0, ph: r() * TAU,
      };
      if (!anywhere) { // нова частинка зʼявляється з-за краю екрана, а не «з нічого»
        const pad = sp.h * s + 10;
        if (g.motion === "fall") p.y = -pad;
        else if (g.motion === "rise") p.y = H + pad;
        else if (g.motion === "fly") { p.x = dir > 0 ? -pad * 2 : W + pad * 2; p.y = H * (0.12 + r() * 0.5); }
      } else if (g.motion === "fly") { p.y = H * (0.12 + r() * 0.5); }
      return p;
    };

    const layout = () => {
      const w = document.documentElement.clientWidth, h = window.innerHeight;
      if (!w || !h) return;
      wire.style.top = `${underHeader()}px`;
      const sameW = w === seededW;
      if (sameW && h === H) return; // на телефоні висота «дихає» (ховається рядок адреси) — нічого не перекладаємо
      W = w; H = h;
      const nextDpr = Math.min(window.devicePixelRatio || 1, 2);
      if (!theme || nextDpr !== dpr) { dpr = nextDpr; theme = THEMES[season](dpr); glow = theme.glow ? glowSprite(theme.glow.rgb, dpr) : null; }
      mobile = W < 700;
      wireH = wire.clientHeight;
      fit(air, actx, W, H); fit(wire, wctx, W, wireH);
      if (sameW) return;
      seededW = W;

      const r = mulberry(31 + Math.round(W / 40)); // та сама ширина — той самий шнур
      const n = Math.max(2, Math.round(W / (mobile ? 150 : 190)));
      const span = (W + 40) / n;
      swags = Array.from({ length: n }, (_, k) => ({ x: -20 + k * span, span, sag: (mobile ? 6 : 9) + r() * (mobile ? 3 : 5) }));
      const step = theme.step[mobile ? 0 : 1], k = mobile ? 0.78 : 0.92; // підвіска зі шнуром має вміститися в смугу під шапкою
      items = [];
      let i = 0;
      for (let x = theme.bunting ? -6 : step * 0.5; x < W + (theme.bunting ? 20 : -step * 0.25); x += step, i++) {
        const base = theme.items[theme.bunting ? i % theme.items.length : Math.floor(r() * theme.items.length)];
        const sp: Sprite = { c: base.c, w: base.w * k, h: base.h * k };
        items.push({ x, y: wireYAt(x), sp, thread: theme.bunting ? 0 : 1 + r() * (mobile ? 3 : 5), ph: r() * TAU, slope: slopeAt(x) });
      }

      const area = (W * H) / 1e6;
      parts = [];
      for (const g of theme.groups) {
        const count = Math.min(g.max, Math.max(g.motion === "fly" || g.per < 3 ? 1 : 4, Math.round(g.per * area * (mobile ? 1.5 : 1))));
        for (let q = 0; q < count; q++) parts.push(spawn(g, Math.random, true));
      }
    };

    const drawWire = (still: boolean) => {
      if (!theme) return;
      const c = wctx;
      c.clearRect(0, 0, W, wireH);
      theme.corners?.(c, W, mobile);
      c.strokeStyle = theme.wire; c.lineWidth = 1.2; c.lineCap = "round";
      for (const s of swags) { // парабола провисання
        c.beginPath(); c.moveTo(s.x, WIRE_Y); c.quadraticCurveTo(s.x + s.span / 2, WIRE_Y + s.sag * 2, s.x + s.span, WIRE_Y); c.stroke();
      }
      const gl = theme.glow;
      if (gl && glow) {
        c.globalCompositeOperation = "lighter";
        for (const it of items) {
          const lvl = still ? 0.8 : 1 - gl.flicker * (0.5 + 0.3 * Math.sin(t * 7.3 + it.ph * 5) + 0.2 * Math.sin(t * 17.1 + it.ph * 9));
          const r = gl.r * (mobile ? 0.86 : 1) * (0.9 + 0.1 * lvl);
          c.globalAlpha = 0.62 * lvl;
          c.drawImage(glow.c, it.x - r, it.y + it.thread + gl.y * (it.sp.h / theme.items[0].h) - r, r * 2, r * 2);
        }
        c.globalCompositeOperation = "source-over"; c.globalAlpha = 1;
      }
      for (const it of items) {
        const ang = still ? 0 : theme.swing * (Math.sin(t * 1.15 + it.ph) * 0.7 + Math.sin(t * 2.6 + it.ph * 2.3) * 0.3);
        c.save();
        c.translate(it.x, it.y);
        if (theme.bunting) c.rotate(it.slope * 0.4 + ang * 0.5); else c.rotate(ang); // прапорець тягне донизу власна вага
        if (it.thread) {
          c.strokeStyle = theme.wire; c.lineWidth = 0.8;
          c.beginPath(); c.moveTo(0, 0); c.lineTo(0, it.thread); c.stroke();
        }
        c.drawImage(it.sp.c, -it.sp.w / 2, it.thread, it.sp.w, it.sp.h);
        c.restore();
      }
    };

    const drawAir = (dt: number) => {
      const c = actx;
      c.clearRect(0, 0, W, H);
      const wind = Math.sin(t * 0.23) * 10 + Math.sin(t * 0.071 + 1.3) * 8; // повільно міняється для всіх разом
      for (let i = 0; i < parts.length; i++) {
        const p = parts[i], g = p.g;
        const sway = (g.sway ?? 0) * Math.sin(t * 0.9 + p.ph);
        let sy = 1, alpha = p.a;
        if (g.motion === "fall") { p.y += p.v * dt; p.x += (sway + wind * 0.8) * dt; }
        else if (g.motion === "rise") { p.y -= p.v * dt; p.x += (sway + wind * 0.4) * dt; }
        else if (g.motion === "float") { p.y -= p.v * dt * 0.6; p.x += (sway + wind * 0.25) * dt; }
        else { p.x += p.dir * p.v * dt; p.y += Math.sin(t * 2.1 + p.ph) * 22 * dt; sy = 0.45 + 0.55 * Math.abs(Math.sin(t * 9 + p.ph)); }
        p.rot += p.vr * dt;
        if (g.tumble) sy = Math.cos(t * (1.3 + (p.ph % 1)) + p.ph);
        if (g.twinkle) alpha *= 0.35 + 0.65 * Math.abs(Math.sin(t * (0.8 + (p.ph % 1.5)) + p.ph));
        const w = p.sp.w * p.s, h = p.sp.h * p.s, pad = Math.max(w, h) + 12;
        if (p.y > H + pad || p.y < -pad || p.x > W + pad * 3 || p.x < -pad * 3) { parts[i] = spawn(g, Math.random, false); if (g.motion !== "fly") parts[i].x = Math.random() * W; continue; }
        c.globalAlpha = alpha;
        c.globalCompositeOperation = g.additive ? "lighter" : "source-over";
        c.setTransform(dpr, 0, 0, dpr, p.x * dpr, p.y * dpr);
        if (p.rot) c.rotate(p.rot);
        if (g.motion === "fly") c.scale(p.dir, sy); else if (sy !== 1) c.scale(1, Math.abs(sy) < 0.12 ? 0.12 : sy);
        c.drawImage(p.sp.c, -w / 2, -h / 2, w, h);
      }
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.globalAlpha = 1; c.globalCompositeOperation = "source-over";
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000 || 0); // після паузи вкладки — без стрибка
      last = now; t += dt;
      drawWire(false);
      drawAir(dt);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (!W || !H) return;
      if (reduce.matches) { actx.clearRect(0, 0, W, H); drawWire(true); return; }
      if (document.hidden) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };
    const relayout = () => { layout(); start(); };

    const ro = new ResizeObserver(relayout);
    ro.observe(document.documentElement);
    window.addEventListener("resize", relayout);
    document.addEventListener("visibilitychange", start);
    reduce.addEventListener("change", start);
    relayout();

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      window.removeEventListener("resize", relayout);
      document.removeEventListener("visibilitychange", start);
      reduce.removeEventListener("change", start);
    };
  }, [season]);

  return createPortal(
    <>
      <canvas ref={airRef} className="sny sny-snow" aria-hidden />
      <canvas ref={wireRef} className="sny sny-wire" aria-hidden />
    </>,
    document.body,
  );
}
