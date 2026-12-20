"use client";

import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import type { Season } from "@/lib/season";

// Сезонний декор для всіх тем, крім новорічної (та має власний компонент SeasonNewYear зі снігом і заметами).
// Одне полотно на весь екран, прозоре для кліків. У кожної теми СВОЯ композиція, а не спільна гірлянда:
//   valentine    — червона нитка під шапкою сама вимальовує серце; знизу зрідка спливають серця
//   march8       — Міжнародний жіночий день: тюльпани виростають із верхніх кутів; пелюстки
//   easter       — вербові гілки з котиками звисають із кутів, на стрічках — писанки
//   sushiday     — норен (завіса біля входу до японського закладу) під шапкою, колишеться
//   independence — вишивка хрестиком: орнамент «вишивається» зліва направо
//   halloween    — павутина в кутах, павук на нитці, зграя кажанів, туман, очі в темряві
//   birthday     — залп конфеті, серпантин із кутів, кульки
// Усе намальоване кодом, без картинок. Анімація зупиняється, коли вкладка прихована;
// prefers-reduced-motion — один нерухомий кадр без частинок.

type Decor = Exclude<Season, "newyear">;
type G = CanvasRenderingContext2D;

/** Розміри екрана й місце під шапкою. top — низ закріпленої шапки, band — висота смуги, яку тема резервує під нею. */
interface Env { W: number; H: number; top: number; band: number; mobile: boolean; r: () => number }
interface Scene { draw(c: G, t: number, dt: number, still: boolean, e: Env): void }
type Maker = (e: Env) => Scene;

const TAU = Math.PI * 2;
const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);
const ease = (v: number) => { const x = clamp01(v); return x * x * (3 - 2 * x); };

function mulberry(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let x = Math.imul(a ^ (a >>> 15), 1 | a);
    x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x;
    return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
  };
}

function heartPath(g: G, cx: number, cy: number, s: number) {
  g.beginPath();
  g.moveTo(cx, cy + s * 0.46);
  g.bezierCurveTo(cx - s * 0.72, cy - s * 0.02, cx - s * 0.42, cy - s * 0.62, cx, cy - s * 0.24);
  g.bezierCurveTo(cx + s * 0.42, cy - s * 0.62, cx + s * 0.72, cy - s * 0.02, cx, cy + s * 0.46);
  g.closePath();
}

// ---------- День закоханих: червона нитка, що вимальовує серце ----------

const valentine: Maker = (e0) => {
  const mk = (init: boolean) => ({ x: Math.random() * e0.W, y: init ? Math.random() * e0.H : e0.H + 30, s: 9 + Math.random() * 15, v: 8 + Math.random() * 12, ph: Math.random() * TAU, a: 0.1 + Math.random() * 0.16 });
  const hearts = Array.from({ length: e0.mobile ? 5 : 9 }, () => mk(true));
  return {
    draw(c, t, dt, still, e) {
      if (!still) {
        for (let i = 0; i < hearts.length; i++) {
          const h = hearts[i];
          h.y -= h.v * dt; h.x += Math.sin(t * 0.6 + h.ph) * 6 * dt;
          if (h.y < e.top - 30) hearts[i] = mk(false);
          const fade = clamp01((h.y - e.top) / 160); // до шапки серце тане
          c.globalAlpha = h.a * fade;
          c.fillStyle = "#e85a6e";
          heartPath(c, h.x, h.y, h.s); c.fill();
        }
        c.globalAlpha = 1;
      }
      // нитка: йде під шапкою, посередині пірнає й обводить серце одним розчерком
      const k = (e.mobile ? 13 : 17) / 16, cx = e.W / 2;
      const lineY = e.top + 9, yc = e.top + e.band * 0.42, tipY = yc + 17 * k;
      const pts: number[] = [];
      const wave = (x: number) => (still ? 0 : Math.sin(x * 0.012 + t * 0.7) * 2.2);
      const dip = (x: number) => { const u = ease(1 - Math.abs(x - cx) / 90); return lineY + wave(x) * (1 - u) + (tipY - lineY) * u; };
      for (let x = -10; x < cx; x += 6) pts.push(x, dip(x));
      for (let i = 0; i <= 48; i++) {
        const th = Math.PI + (i / 48) * TAU, s = Math.sin(th);
        pts.push(cx + 16 * s * s * s * k, yc - (13 * Math.cos(th) - 5 * Math.cos(2 * th) - 2 * Math.cos(3 * th) - Math.cos(4 * th)) * k);
      }
      for (let x = cx + 6; x <= e.W + 10; x += 6) pts.push(x, dip(x));
      const n = Math.max(2, Math.floor((pts.length / 2) * (still ? 1 : ease(t / 2.8))));
      c.beginPath(); c.moveTo(pts[0], pts[1]);
      for (let i = 1; i < n; i++) c.lineTo(pts[i * 2], pts[i * 2 + 1]);
      c.lineCap = "round"; c.lineJoin = "round";
      c.shadowColor = "rgba(232,70,96,0.55)"; c.shadowBlur = 7;
      c.strokeStyle = "#e2475e"; c.lineWidth = 1.5; c.stroke();
      c.shadowBlur = 0;
    },
  };
};

// ---------- Міжнародний жіночий день (8 березня): тюльпани в кутах ----------
// Мімоза й «свято весни» — радянська подача, яка в Україні відходить; тюльпани — те, що дарують зараз.
// Бузковий серед кольорів — колір Міжнародного жіночого дня.

const TULIPS: [string, string][] = [["#d9587c", "#f08aa4"], ["#8d68c4", "#b497e0"], ["#d8d2c6", "#f6f1e7"], ["#e0664a", "#f39a78"]];

interface Tulip { a: number; L: number; bend: number; col: [string, string]; s: number; ph: number }

/** Букет, покладений у кут: стебла віялом від кута вниз і всередину. */
function bouquet(r: () => number, n: number, len: number, size: number): Tulip[] {
  return Array.from({ length: n }, (_, i) => ({
    a: 0.2 + (i / Math.max(1, n - 1)) * 0.78 + (r() - 0.5) * 0.08, L: len * (0.72 + r() * 0.28), bend: (r() - 0.5) * 0.5,
    col: TULIPS[i % TULIPS.length], s: size * (0.9 + r() * 0.25), ph: r() * TAU,
  }));
}

function drawBouquet(c: G, list: Tulip[], p: number, t: number, still: boolean) {
  for (const tu of list) {
    const sway = still ? 0 : Math.sin(t * 0.7 + tu.ph) * 0.018, a = tu.a + sway;
    const ex = Math.cos(a) * tu.L, ey = Math.sin(a) * tu.L;
    const mx = ex * 0.5 - Math.sin(a) * tu.L * tu.bend * 0.3, my = ey * 0.5 + Math.cos(a) * tu.L * tu.bend * 0.3;
    const at = (u: number) => ({ x: 2 * (1 - u) * u * mx + u * u * ex, y: 2 * (1 - u) * u * my + u * u * ey });
    c.strokeStyle = "#5d8a52"; c.lineCap = "round"; c.lineWidth = Math.max(1.4, tu.s * 0.13);
    c.beginPath(); c.moveTo(0, 0);
    for (let u = 0.05; u <= p + 0.001; u += 0.05) { const q = at(u); c.lineTo(q.x, q.y); }
    c.stroke();
    const lg = ease((p - 0.35) / 0.3); // лист
    if (lg > 0) {
      const q = at(0.42), la = a + (tu.bend > 0 ? -0.55 : 0.55), ll = tu.L * 0.34 * lg;
      c.save(); c.translate(q.x, q.y); c.rotate(la);
      c.fillStyle = "#4f7a47"; c.beginPath(); c.moveTo(0, 0); c.quadraticCurveTo(ll * 0.5, -tu.s * 0.32, ll, 0); c.quadraticCurveTo(ll * 0.5, tu.s * 0.2, 0, 0); c.fill();
      c.restore();
    }
    const bg = ease((p - 0.72) / 0.28); // бутон розкривається останнім
    if (bg > 0) {
      const q = at(Math.min(1, p)), q0 = at(Math.min(1, p) - 0.06), s = tu.s * bg;
      c.save(); c.translate(q.x, q.y); c.rotate(Math.atan2(q.y - q0.y, q.x - q0.x) + Math.PI / 2);
      c.fillStyle = tu.col[0];
      for (const sd of [-1, 1]) { c.beginPath(); c.ellipse(sd * s * 0.24, -s * 0.46, s * 0.3, s * 0.58, sd * 0.28, 0, TAU); c.fill(); }
      c.fillStyle = tu.col[1];
      c.beginPath(); c.moveTo(0, s * 0.14); c.bezierCurveTo(-s * 0.46, s * 0.04, -s * 0.4, -s * 0.76, 0, -s * 1.02); c.bezierCurveTo(s * 0.4, -s * 0.76, s * 0.46, s * 0.04, 0, s * 0.14); c.fill();
      c.fillStyle = "rgba(255,255,255,0.22)"; c.beginPath(); c.ellipse(-s * 0.1, -s * 0.5, s * 0.07, s * 0.3, 0.1, 0, TAU); c.fill();
      c.restore();
    }
  }
}

const march8: Maker = (e0) => {
  const m = e0.mobile;
  // справа букет менший: там поле пошуку
  const L = bouquet(e0.r, m ? 3 : 4, m ? 96 : 200, m ? 13 : 20), R = bouquet(e0.r, 2, m ? 70 : 120, m ? 11 : 16);
  const mk = (init: boolean) => ({ x: Math.random() * e0.W, y: init ? Math.random() * e0.H : -20, v: 16 + Math.random() * 16, s: 5 + Math.random() * 5, ph: Math.random() * TAU, vr: (Math.random() - 0.5) * 1.6, a: 0.4 + Math.random() * 0.35, col: TULIPS[Math.floor(Math.random() * 3)][1] });
  const petals = Array.from({ length: m ? 5 : 9 }, () => mk(true));
  return {
    draw(c, t, dt, still, e) {
      if (!still) {
        for (let i = 0; i < petals.length; i++) {
          const p = petals[i];
          p.y += p.v * dt; p.x += (Math.sin(t * 0.8 + p.ph) * 14 + 5) * dt; p.ph += p.vr * dt;
          if (p.y > e.H + 20) petals[i] = mk(false);
          c.save(); c.translate(p.x, p.y); c.rotate(p.ph); c.scale(1, 0.25 + 0.75 * Math.abs(Math.cos(t * 1.4 + p.ph)));
          c.globalAlpha = p.a; c.fillStyle = p.col;
          c.beginPath(); c.ellipse(0, 0, p.s, p.s * 0.62, 0, 0, TAU); c.fill();
          c.restore();
        }
        c.globalAlpha = 1;
      }
      c.save(); c.translate(-6, e.top - 4); drawBouquet(c, L, still ? 1 : ease(t / 2.4), t, still); c.restore();
      c.save(); c.translate(e.W + 6, e.top - 4); c.scale(-1, 1); drawBouquet(c, R, still ? 1 : ease((t - 0.5) / 2.4), t + 2, still); c.restore();
    },
  };
};

// ---------- Великдень: верба й писанки на стрічках ----------

const EGGS: [string, string, string][] = [["#c8452f", "#f3e3c2", "#2b2a28"], ["#d9a02b", "#7a2a1c", "#f6efe0"], ["#2f6f73", "#f1d27a", "#f6efe0"], ["#7b3f8a", "#f3e3c2", "#e3a93a"]];

function pysanka(c: G, x: number, y: number, s: number, col: [string, string, string]) {
  c.save(); c.translate(x, y);
  c.beginPath(); c.moveTo(0, -s); c.bezierCurveTo(s * 0.78, -s, s * 0.86, s * 0.95, 0, s); c.bezierCurveTo(-s * 0.86, s * 0.95, -s * 0.78, -s, 0, -s); c.closePath();
  const g = c.createLinearGradient(-s, -s, s, s); g.addColorStop(0, "rgba(255,255,255,0.25)"); g.addColorStop(1, "rgba(0,0,0,0.4)");
  c.fillStyle = col[0]; c.fill(); c.save(); c.clip();
  c.fillStyle = col[1]; c.fillRect(-s, -s * 0.16, s * 2, s * 0.42); // пояс
  c.strokeStyle = col[2]; c.lineWidth = Math.max(0.8, s * 0.09); c.beginPath(); // зиґзаґ на поясі
  for (let i = -4; i <= 4; i++) c.lineTo((i * s) / 4.5, i % 2 ? s * 0.2 : -s * 0.1);
  c.stroke();
  c.fillStyle = col[1];
  for (let i = -1; i <= 1; i++) { c.beginPath(); c.arc(i * s * 0.34, -s * 0.5, s * 0.08, 0, TAU); c.fill(); c.beginPath(); c.arc(i * s * 0.36, s * 0.56, s * 0.08, 0, TAU); c.fill(); }
  c.fillStyle = g; c.fillRect(-s, -s, s * 2, s * 2); // обʼєм
  c.restore(); c.restore();
}

const easter: Maker = (e0) => {
  const r = e0.r, m = e0.mobile;
  const mkSide = (dir: 1 | -1) => Array.from({ length: m ? 2 : 4 }, (_, i) => ({
    x0: (dir > 0 ? 0 : e0.W) + dir * (8 + i * (m ? 22 : 38) + r() * 10), dir,
    // справа гілки коротші й без писанок: там поле пошуку
    L: ((m ? 62 : 120) + r() * (m ? 26 : 60) - i * (m ? 8 : 14)) * (dir < 0 && !m ? 0.6 : 1), bend: (m ? 5 : 22) + r() * (m ? 8 : 22), ph: r() * TAU,
    egg: i % 2 === 0 && (m || dir > 0) ? EGGS[Math.floor(r() * EGGS.length)] : null,
  }));
  const strands = [...mkSide(1), ...mkSide(-1)];
  const mk = (init: boolean) => ({ x: Math.random() * e0.W, y: init ? Math.random() * e0.H : e0.H + 10, v: 5 + Math.random() * 9, s: 1 + Math.random() * 1.8, ph: Math.random() * TAU });
  const motes = Array.from({ length: m ? 8 : 16 }, () => mk(true));
  return {
    draw(c, t, dt, still, e) {
      if (!still) {
        c.fillStyle = "#fff3c4";
        for (let i = 0; i < motes.length; i++) {
          const p = motes[i]; p.y -= p.v * dt; p.x += Math.sin(t * 0.5 + p.ph) * 5 * dt;
          if (p.y < e.top) motes[i] = mk(false);
          c.globalAlpha = 0.18 + 0.3 * Math.abs(Math.sin(t * 0.9 + p.ph));
          c.beginPath(); c.arc(p.x, p.y, p.s, 0, TAU); c.fill();
        }
        c.globalAlpha = 1;
      }
      const wind = still ? 0 : Math.sin(t * 0.55) * 0.6 + Math.sin(t * 0.21 + 1) * 0.4;
      for (const s of strands) {
        const at = (u: number) => {
          const sw = still ? 0 : (wind * 12 + Math.sin(t * 1.3 + s.ph) * 4) * u * u;
          return { x: s.x0 + s.dir * s.bend * Math.sin(u * 1.35) + sw, y: e.top - 2 + s.L * u };
        };
        c.strokeStyle = "#8a6a45"; c.lineCap = "round"; c.lineWidth = 1.5;
        c.beginPath(); c.moveTo(s.x0, e.top - 2);
        for (let u = 0.05; u <= 1.001; u += 0.05) { const p = at(u); c.lineTo(p.x, p.y); }
        c.stroke();
        const n = Math.floor(s.L / 15);
        for (let i = 1; i <= n; i++) { // котики
          const u = i / (n + 0.4), p = at(u), q = at(u + 0.02), ang = Math.atan2(q.y - p.y, q.x - p.x), side = i % 2 ? 1 : -1;
          c.save(); c.translate(p.x, p.y); c.rotate(ang + side * 0.5);
          c.fillStyle = "rgba(240,236,224,0.22)"; c.beginPath(); c.ellipse(5, side * 2, 7, 4.2, 0, 0, TAU); c.fill();
          c.fillStyle = "#e6e1d3"; c.beginPath(); c.ellipse(5, side * 2, 4.6, 2.6, 0, 0, TAU); c.fill();
          c.fillStyle = "#fbf8ef"; c.beginPath(); c.ellipse(4.4, side * 1.5, 2.2, 1.1, 0, 0, TAU); c.fill();
          c.restore();
        }
        if (s.egg) { // писанка на стрічці
          const p = at(0.62), es = m ? 7 : 11, drop = m ? 10 : 24, sw = still ? 0 : Math.sin(t * 1.1 + s.ph) * 3;
          c.strokeStyle = "rgba(226,90,70,0.9)"; c.lineWidth = 1;
          c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x + sw, p.y + drop); c.stroke();
          pysanka(c, p.x + sw, p.y + drop + es, es, s.egg);
        }
      }
    },
  };
};

// ---------- День суші: норен ----------

const sushiday: Maker = (e0) => {
  const pw = e0.mobile ? 62 : 104, n = Math.ceil(e0.W / pw), w = e0.W / n;
  return {
    draw(c, t, _dt, still, e) {
      const yt = e.top + 4, yb = e.top + e.band - 3, h = yb - yt;
      for (let i = 0; i < n; i++) {
        const sw = still ? 0 : Math.sin(t * 0.9 - i * 0.55) * 2.6 + Math.sin(t * 0.33 + i * 1.7) * 1.8; // хвиля вітру йде вздовж завіси
        const x0 = i * w + 1, x1 = (i + 1) * w - 1, lift = Math.abs(sw) * 0.5;
        const g = c.createLinearGradient(0, yt, 0, yb); g.addColorStop(0, "#22407a"); g.addColorStop(1, "#16294f");
        c.fillStyle = g;
        c.beginPath(); c.moveTo(x0, yt); c.lineTo(x1, yt);
        c.quadraticCurveTo(x1 + sw * 0.4, yt + h * 0.5, x1 + sw, yb - lift);
        c.quadraticCurveTo((x0 + x1) / 2 + sw, yb - lift + 2.5, x0 + sw, yb - lift);
        c.quadraticCurveTo(x0 + sw * 0.4, yt + h * 0.5, x0, yt);
        c.fill();
        // складка-тінь і герб: кільце з серединкою — зріз ролу
        c.fillStyle = "rgba(0,0,0,0.16)"; c.fillRect(x1 - 5 + sw * 0.5, yt, 4, h - lift - 2);
        const mx = (x0 + x1) / 2 + sw * 0.55, my = yt + h * 0.52, mr = h * (e.mobile ? 0.24 : 0.27);
        c.strokeStyle = "rgba(244,240,230,0.92)"; c.fillStyle = "rgba(244,240,230,0.92)";
        if (i % 2 === 0) {
          c.lineWidth = Math.max(1.6, mr * 0.3); c.beginPath(); c.arc(mx, my, mr, 0, TAU); c.stroke();
          c.beginPath(); c.arc(mx, my, mr * 0.36, 0, TAU); c.fill();
        } else { // хвилі сейґайха
          c.lineWidth = 1.1;
          for (let q = -1; q <= 1; q++) for (const rr of [mr * 0.95, mr * 0.55]) { c.beginPath(); c.arc(mx + q * mr * 1.1, yb - lift - 3, rr, Math.PI, TAU); c.stroke(); }
        }
      }
      // бамбукова жердина
      c.strokeStyle = "#b99b63"; c.lineWidth = 3; c.lineCap = "butt";
      c.beginPath(); c.moveTo(0, yt); c.lineTo(e.W, yt); c.stroke();
      c.strokeStyle = "rgba(70,52,24,0.7)"; c.lineWidth = 1;
      for (let x = 40; x < e.W; x += 132) { c.beginPath(); c.moveTo(x, yt - 1.5); c.lineTo(x, yt + 1.5); c.stroke(); }
    },
  };
};

// ---------- День Незалежності: вишивка хрестиком ----------

const BLUE = "#4f93ea", YELLOW = "#f5c531";

/** Колір клітинки орнаменту (ромби з хрестиками між ними, зверху й знизу — облямівка); null — порожньо. */
function stitch(i: number, j: number): string | null {
  if (j === 0 || j === 10) return BLUE;
  if (j === 1 || j === 9) return i % 2 === 0 ? YELLOW : null;
  const x = (i % 12) - 5, y = j - 5, d = Math.abs(x) + Math.abs(y);
  if (x === 6) return Math.abs(y) <= 1 ? YELLOW : null;
  if (y === 0 && Math.abs(x) === 5) return YELLOW;
  if (d === 3) return BLUE;
  if (d === 1) return YELLOW;
  if (d === 0) return BLUE;
  return null;
}

const independence: Maker = (e0) => {
  const cell = e0.mobile ? 3 : 4, rows = 11, dpr = Math.min(window.devicePixelRatio || 1, 2);
  const strip = document.createElement("canvas");
  strip.width = Math.ceil(e0.W * dpr); strip.height = rows * cell * dpr;
  const g = strip.getContext("2d")!;
  g.scale(dpr, dpr); g.lineCap = "round"; g.lineWidth = cell * 0.32;
  const cols = Math.ceil(e0.W / cell), shift = Math.floor((cols % 12) / 2); // орнамент симетричний відносно середини
  for (let i = 0; i < cols; i++) for (let j = 0; j < rows; j++) {
    const col = stitch(i + 12 - shift, j); if (!col) continue;
    const x = i * cell, y = j * cell, p = cell * 0.2;
    g.strokeStyle = col;
    g.beginPath(); g.moveTo(x + p, y + p); g.lineTo(x + cell - p, y + cell - p); g.moveTo(x + cell - p, y + p); g.lineTo(x + p, y + cell - p); g.stroke();
  }
  const sh = rows * cell;
  return {
    draw(c, t, _dt, still, e) {
      const y = e.top + Math.max(3, (e.band - sh) / 2), p = still ? 1 : ease(t / 3.4), edge = e.W * p;
      if (edge >= 1) c.drawImage(strip, 0, 0, edge * dpr, strip.height, 0, y, edge, sh);
      if (still) return;
      if (p < 1) { // голка: блік на краю вишитого
        c.fillStyle = "rgba(255,255,255,0.9)"; c.beginPath(); c.arc(edge, y + sh / 2 + Math.sin(t * 24) * sh * 0.4, 1.6, 0, TAU); c.fill();
      } else { // зрідка ниткою пробігає відблиск
        const u = ((t - 3.4) % 9) / 1.6;
        if (u < 1) {
          const x = Math.max(0, Math.min(e.W - 90, -90 + (e.W + 180) * u));
          c.save(); c.globalCompositeOperation = "lighter"; c.globalAlpha = 0.5 * Math.sin(u * Math.PI);
          c.drawImage(strip, x * dpr, 0, 90 * dpr, strip.height, x, y, 90, sh);
          c.restore();
        }
      }
    },
  };
};

// ---------- Геловін: павутина, павук, кажани, туман, очі ----------

function web(c: G, x: number, y: number, L: number, dir: 1 | -1) {
  const N = 6, a = (k: number) => (k / (N - 1)) * (Math.PI / 2);
  c.strokeStyle = "rgba(205,205,222,0.34)"; c.lineWidth = 0.8;
  for (let k = 0; k < N; k++) { c.beginPath(); c.moveTo(x, y); c.lineTo(x + dir * Math.cos(a(k)) * L, y + Math.sin(a(k)) * L); c.stroke(); }
  for (const f of [0.26, 0.46, 0.66, 0.86]) {
    c.beginPath();
    for (let k = 0; k < N; k++) {
      const px = x + dir * Math.cos(a(k)) * L * f, py = y + Math.sin(a(k)) * L * f;
      if (!k) { c.moveTo(px, py); continue; }
      const am = (a(k) + a(k - 1)) / 2; // нитка між спицями провисає до центру
      c.quadraticCurveTo(x + dir * Math.cos(am) * L * f * 0.84, y + Math.sin(am) * L * f * 0.84, px, py);
    }
    c.stroke();
  }
}

function bat(c: G, x: number, y: number, s: number, flap: number, dir: number) {
  c.save(); c.translate(x, y); c.scale(dir * s, s);
  c.beginPath();
  for (const f of [1, -1]) {
    const wy = -4 * flap; // крило: вгору-вниз
    c.moveTo(0, -1.5);
    c.quadraticCurveTo(f * 5, -6 + wy, f * 11, -2 + wy);
    c.quadraticCurveTo(f * 9, 0.5 + wy * 0.5, f * 7.5, 2 + wy * 0.4);
    c.quadraticCurveTo(f * 6, 0.5 + wy * 0.3, f * 4.5, 2.6);
    c.quadraticCurveTo(f * 3, 1, f * 1.6, 3);
    c.lineTo(0, 2.4);
  }
  c.fill();
  c.beginPath(); c.ellipse(0, 0.4, 1.9, 2.8, 0, 0, TAU); c.fill();
  c.beginPath(); c.moveTo(-1.6, -1.6); c.lineTo(-1.1, -4); c.lineTo(-0.2, -2); c.lineTo(0.2, -2); c.lineTo(1.1, -4); c.lineTo(1.6, -1.6); c.fill();
  c.restore();
}

const halloween: Maker = (e0) => {
  const m = e0.mobile, r = e0.r;
  const fog = Array.from({ length: m ? 3 : 5 }, (_, i) => ({ x: r() * e0.W, v: (6 + r() * 8) * (i % 2 ? 1 : -1), R: (m ? 150 : 280) + r() * 120, ph: r() * TAU }));
  const flock = Array.from({ length: m ? 4 : 7 }, () => ({ dx: (r() - 0.5) * 150, dy: (r() - 0.5) * 70, s: 1 + r() * 0.9, ph: r() * TAU }));
  let eyes = { x: 0, y: 0, at: -99 }, nextEyes = 3;
  return {
    draw(c, t, _dt, still, e) {
      // туман унизу
      for (const f of fog) {
        const span = e.W + f.R * 2, x = still ? f.x : (((f.x + f.v * t) % span) + span) % span - f.R;
        const y = e.H - 10 + Math.sin(t * 0.3 + f.ph) * 14;
        c.save(); c.translate(x, y); c.scale(1, 0.42);
        const g = c.createRadialGradient(0, 0, 0, 0, 0, f.R);
        g.addColorStop(0, "rgba(160,150,185,0.13)"); g.addColorStop(1, "rgba(160,150,185,0)");
        c.fillStyle = g; c.fillRect(-f.R, -f.R, f.R * 2, f.R * 2); c.restore();
      }
      const LR = m ? 76 : 150, LL = m ? 52 : 100;
      web(c, e.W + 2, e.top - 2, LR, -1); web(c, -2, e.top - 2, LL, 1);
      // павук: спускається з правої павутини, висить, повертається
      const cyc = still ? 0.5 : (t % 16) / 16, down = cyc < 0.3 ? ease(cyc / 0.3) : cyc < 0.62 ? 1 : 1 - ease((cyc - 0.62) / 0.3);
      const ax = e.W - LR * 0.5, ay = e.top + LR * 0.42, sy = ay + 14 + down * Math.min(e.H * 0.34, m ? 190 : 300), sx = ax + (still ? 0 : Math.sin(t * 1.4) * 3 * down);
      c.strokeStyle = "rgba(205,205,222,0.5)"; c.lineWidth = 0.7; c.beginPath(); c.moveTo(ax, ay); c.lineTo(sx, sy - 5); c.stroke();
      c.strokeStyle = "#0d0c11"; c.lineWidth = 1.1; c.lineCap = "round";
      const wig = still ? 0 : Math.sin(t * 9) * 0.8 * (cyc < 0.3 || cyc > 0.62 ? 1 : 0.15);
      for (let k = 0; k < 4; k++) for (const sd of [1, -1]) {
        const ky = -3 + k * 2.4, w2 = k % 2 ? wig : -wig;
        c.beginPath(); c.moveTo(sx, sy + ky * 0.4); c.lineTo(sx + sd * 6, sy + ky - 3 + w2); c.lineTo(sx + sd * 9.5, sy + ky + 3 + w2); c.stroke();
      }
      // тонкий світлий контур — щоб павука було видно на темному фоні
      c.fillStyle = "#0d0c11"; c.strokeStyle = "rgba(205,205,222,0.45)"; c.lineWidth = 0.7;
      c.beginPath(); c.ellipse(sx, sy + 1.5, 4.2, 5.2, 0, 0, TAU); c.fill(); c.stroke();
      c.beginPath(); c.arc(sx, sy - 4, 2.6, 0, TAU); c.fill(); c.stroke();
      c.fillStyle = "#d9362b"; c.beginPath(); c.arc(sx, sy + 2, 1.2, 0, TAU); c.fill();
      if (still) return;
      // зграя кажанів пролітає дугою раз на ~13 с
      const u = (t % 13) / 5.5;
      if (u < 1) {
        const dir = Math.floor(t / 13) % 2 ? -1 : 1, bx = dir > 0 ? -160 + (e.W + 320) * u : e.W + 160 - (e.W + 320) * u, by = e.top + e.H * 0.2 - Math.sin(u * Math.PI) * e.H * 0.08;
        c.fillStyle = "rgba(122,108,150,0.85)";
        for (const b of flock) bat(c, bx + b.dx * (m ? 0.6 : 1), by + b.dy + Math.sin(t * 2 + b.ph) * 8, b.s * (m ? 0.8 : 1.1), Math.sin(t * 13 + b.ph), dir);
      }
      // очі в темряві біля країв
      if (t > nextEyes) { eyes = { x: (Math.random() < 0.5 ? 0.04 + Math.random() * 0.06 : 0.9 + Math.random() * 0.06) * e.W, y: e.top + (0.3 + Math.random() * 0.5) * (e.H - e.top), at: t }; nextEyes = t + 7 + Math.random() * 6; }
      const age = t - eyes.at;
      if (age < 3.6) {
        const a = ease(age / 0.5) * ease((3.6 - age) / 0.5), blink = age > 1.7 && age < 1.85 ? 0.1 : 1;
        c.globalAlpha = a; c.fillStyle = "#ffb52e"; c.shadowColor = "rgba(255,160,30,0.9)"; c.shadowBlur = 8;
        for (const sd of [-1, 1]) { c.beginPath(); c.ellipse(eyes.x + sd * 6, eyes.y, 3.2, 2 * blink, sd * 0.25, 0, TAU); c.fill(); }
        c.shadowBlur = 0; c.fillStyle = "#1a1208";
        for (const sd of [-1, 1]) { c.beginPath(); c.ellipse(eyes.x + sd * 6, eyes.y, 0.8, 1.7 * blink, 0, 0, TAU); c.fill(); }
        c.globalAlpha = 1;
      }
    },
  };
};

// ---------- День народження закладу: конфеті, серпантин, кульки ----------

const PARTY = ["#e8c15a", "#ef6f6c", "#4fb6ac", "#a58be0", "#f4f1ea"];

const birthday: Maker = (e0) => {
  const m = e0.mobile, r = e0.r;
  const conf = Array.from({ length: m ? 56 : 110 }, (_, i) => {
    const left = i % 2 === 0, ang = (left ? -1.05 : -2.09) + (Math.random() - 0.5) * 0.7, sp = (m ? 620 : 900) * (0.55 + Math.random() * 0.6);
    return { x: left ? -6 : e0.W + 6, y: e0.H * 0.9, vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp, rot: Math.random() * TAU, vr: (Math.random() - 0.5) * 12, w: 5 + Math.random() * 5, h: 3 + Math.random() * 3, col: PARTY[i % PARTY.length], ph: Math.random() * TAU };
  });
  const ribbons = [1, -1].flatMap((dir) => Array.from({ length: m ? 2 : 3 }, (_, i) => ({ x0: (dir > 0 ? 0 : e0.W) + dir * (14 + i * (m ? 20 : 34)), L: ((m ? 54 : 130) + r() * (m ? 26 : 70)) * (dir < 0 && !m ? 0.6 : 1), A: 5 + r() * 4, k: 0.2 + r() * 0.07, col: PARTY[(i + (dir > 0 ? 0 : 2)) % PARTY.length], ph: r() * TAU })));
  interface Balloon { x: number; y: number; R: number; v: number; col: string; ph: number }
  const balloons: Balloon[] = [];
  let next = 2.2;
  return {
    draw(c, t, dt, still, e) {
      // серпантин: спіральні стрічки з кутів
      c.lineCap = "round";
      for (const s of ribbons) {
        const sw = still ? 0 : Math.sin(t * 0.8 + s.ph) * 5;
        let px = s.x0, py = e.top - 2;
        for (let y = 2; y <= s.L; y += 2) {
          const u = y / s.L, ph = y * s.k + (still ? 0 : t * 0.9) + s.ph;
          const x = s.x0 + Math.sin(ph) * s.A * (0.5 + u * 0.7) + sw * u * u, yy = e.top - 2 + y;
          const front = Math.cos(ph) > 0; // виток спіралі: передня частина яскрава, задня — темніша й тонша
          c.globalAlpha = front ? 0.95 : 0.5; c.lineWidth = front ? 3 : 2; c.strokeStyle = s.col;
          c.beginPath(); c.moveTo(px, py); c.lineTo(x, yy); c.stroke();
          px = x; py = yy;
        }
      }
      c.globalAlpha = 1;
      if (still) return;
      // кульки: по одній, зрідка
      if (t > next && balloons.length < (m ? 2 : 3)) {
        balloons.push({ x: (0.08 + Math.random() * 0.84) * e.W, y: e.H + 40, R: (m ? 13 : 17) + Math.random() * 6, v: 26 + Math.random() * 16, col: PARTY[Math.floor(Math.random() * 4)], ph: Math.random() * TAU });
        next = t + 4 + Math.random() * 4;
      }
      for (let i = balloons.length - 1; i >= 0; i--) {
        const b = balloons[i]; b.y -= b.v * dt;
        const x = b.x + Math.sin(t * 0.7 + b.ph) * 14;
        if (b.y < e.top - 80) { balloons.splice(i, 1); continue; }
        c.globalAlpha = 0.9 * clamp01((b.y - e.top + 40) / 120);
        c.strokeStyle = "rgba(230,225,215,0.5)"; c.lineWidth = 0.8; c.beginPath(); c.moveTo(x, b.y + b.R * 1.2);
        for (let q = 1; q <= 6; q++) c.lineTo(x + Math.sin(t * 2 + q * 1.1 + b.ph) * 3, b.y + b.R * 1.2 + q * 8);
        c.stroke();
        c.fillStyle = b.col; c.beginPath(); c.ellipse(x, b.y, b.R * 0.86, b.R * 1.06, 0, 0, TAU); c.fill();
        c.beginPath(); c.moveTo(x - 3, b.y + b.R * 1.02); c.lineTo(x + 3, b.y + b.R * 1.02); c.lineTo(x, b.y + b.R * 1.25); c.fill();
        c.fillStyle = "rgba(255,255,255,0.35)"; c.beginPath(); c.ellipse(x - b.R * 0.32, b.y - b.R * 0.4, b.R * 0.16, b.R * 0.3, -0.5, 0, TAU); c.fill();
      }
      c.globalAlpha = 1;
      // залп конфеті з нижніх кутів — один раз, коли тема зʼявилась
      if (t > 0.25 && t < 7) for (const p of conf) {
        p.vy += 620 * dt; p.vx *= 1 - 1.3 * dt; p.vy *= 1 - 0.9 * dt;
        p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt;
        if (p.y > e.H + 20) continue;
        c.save(); c.translate(p.x, p.y); c.rotate(p.rot); c.scale(1, Math.cos(t * 7 + p.ph));
        c.globalAlpha = clamp01((7 - t) / 1.5); c.fillStyle = p.col; c.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
        c.restore();
      }
      c.globalAlpha = 1;
    },
  };
};

const SCENES: Record<Decor, Maker> = { valentine, march8, easter, sushiday, independence, halloween, birthday };

export default function SeasonDecor({ season }: { season: Decor }) {
  const ref = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const c = cv.getContext("2d")!;
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    let raf = 0, last = 0, t = 0, frame = 0, dpr = 1, seededW = 0;
    let env: Env | null = null, scene: Scene | null = null;

    /** Низ закріпленої шапки (і панелі категорій на телефоні): звідси починається декор. */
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

    const layout = () => {
      const W = document.documentElement.clientWidth, H = window.innerHeight;
      if (!W || !H) return;
      dpr = Math.min(window.devicePixelRatio || 1, 2);
      if (cv.width !== Math.round(W * dpr) || cv.height !== Math.round(H * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
      const band = parseFloat(getComputedStyle(document.documentElement).getPropertyValue("--season-band")) || 0;
      const next: Env = { W, H, top: underHeader(), band, mobile: W < 700, r: mulberry(31 + Math.round(W / 40)) };
      // на телефоні висота «дихає» (ховається рядок адреси) — сцену будуємо заново лише коли змінилась ширина
      if (!scene || W !== seededW) { seededW = W; env = next; scene = SCENES[season](next); t = 0; }
      else if (env) { env.H = H; env.top = next.top; env.band = band; }
    };

    const paint = (dt: number, still: boolean) => {
      if (!env || !scene) return;
      c.setTransform(dpr, 0, 0, dpr, 0, 0);
      c.clearRect(0, 0, env.W, env.H);
      scene.draw(c, t, dt, still, env);
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const dt = Math.min(0.05, (now - last) / 1000 || 0); // після паузи вкладки — без стрибка
      last = now; t += dt;
      if (env && ++frame % 45 === 0) env.top = underHeader(); // шапка могла змінити висоту
      paint(dt, false);
    };

    const start = () => {
      cancelAnimationFrame(raf);
      if (!env) return;
      if (reduce.matches) { paint(0, true); return; }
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

  return createPortal(<canvas ref={ref} className="sny sny-snow" aria-hidden />, document.body);
}
