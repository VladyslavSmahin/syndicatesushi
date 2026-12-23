"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";
import { snowField } from "@/lib/snow-field";

// Новорічна забавка: ведеш пальцем чи мишею по снігу на картці — скочується куля, і що більше снігу зібрала, то вона
// більша; сніг за нею зникає і згодом наростає знову (SeasonNewYear). Кулі ставлять одна на одну.
// Три кулі — сніговик отримує моркву, шарф і капелюх; кожна наступна куля робить його вищим (до MAX).
// Складеного сніговика можна підняти: відпустили вище LIFT — падає й розвалюється на сніг, нижче — падає,
// трохи пружинить і лишається стояти. Нічого не зберігається — лише до перезавантаження сторінки.
// Шар лежить у сторінці (прокручується разом із нею), як замети в SeasonNewYear; місце кулі привʼязане до картки.

const TAU = Math.PI * 2;
const MAX = 7;          // найвищий сніговик, куль
const LIFT = 20;        // з якої висоти сніговик уже розбивається, px
const GRAVITY = 2600;   // px/с²

const BALL = 0.8;       // радіус звичайної кулі, часток R
const PACK = 1.5;       // скільки площі кулі дає одиниця зібраного снігу
const S_MIN = 0.3, S_MAX = 1.3; // найменша й найбільша куля відносно звичайної
const STRIP_UP = 24;    // на скільки смуга, де можна катати, виступає над карткою, px

/** s — розміри куль знизу догори (1 — звичайна); rot — поворот самотньої кулі. */
interface Item { id: number; el: HTMLElement; fx: number; s: number[]; rot: number; x: number; y: number }
/** Сніговик у польоті: q — стиснення від удару (0 — звичайна форма). */
interface Fall { id: number; x: number; y: number; q: number }

/** Те, що тримають. el — картка, по якій котиться куля (null — у повітрі); area — зібраний сніг; made — куля вже є;
 *  px, py — де щойно був палець, vx, vy — куди він рухається (згладжено): так відрізняємо «тягнуть угору» від тремтіння руки. */
interface Grab { id: number; ox: number; oy: number; el: HTMLElement | null; x: number; area: number; rot: number; made: boolean; px: number; py: number; vx: number; vy: number }

/** Радіуси куль знизу догори й центри над точкою опори (y вгору — відʼємний). */
function geom(s: number[], R: number) {
  const n = s.length;
  if (n === 1) return { r: [R * BALL * s[0]], cy: [-R * BALL * s[0] * 0.92] };
  const base = R * (1 + 0.05 * Math.max(0, n - 3)), r: number[] = [], cy: number[] = [];
  for (let i = 0; i < n; i++) {
    r.push(base * (1 - 0.42 * (i / (n - 1))) * Math.min(1.2, Math.max(0.65, s[i])));
    cy.push(i ? cy[i - 1] - r[i - 1] - r[i] * 0.6 : -r[0] * 0.92);
  }
  return { r, cy };
}

/** Розмір полотна для вежі: із запасом на руки-гілочки й капелюх. */
function box(s: number[], R: number) {
  const n = s.length, { r, cy } = geom(s, R), full = n >= 3, head = r[n - 1];
  const w = Math.ceil(Math.max(2 * r[0], full ? 4.3 * r[n - 2] : 0) + 6);
  const h = Math.ceil(-(cy[n - 1] - head) + (full ? head * 1.15 : 0) + 4);
  return { w, h, r, cy, full };
}

function draw(cv: HTMLCanvasElement, s: number[], R: number, rot: number) {
  const n = s.length, { w, h, r, cy, full } = box(s, R), dpr = Math.min(window.devicePixelRatio || 1, 2);
  cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr);
  cv.style.width = `${w}px`; cv.style.height = `${h}px`;
  const g = cv.getContext("2d");
  if (!g) return;
  g.scale(dpr, dpr);
  const cx = w / 2, yb = h - 2;
  const ball = (y: number, rr: number) => {
    const gr = g.createRadialGradient(cx - rr * 0.35, yb + y - rr * 0.42, rr * 0.08, cx, yb + y, rr);
    gr.addColorStop(0, "#ffffff"); gr.addColorStop(0.55, "#edf1f8"); gr.addColorStop(1, "#a5b3cb");
    g.fillStyle = gr;
    g.beginPath(); g.arc(cx, yb + y, rr, 0, TAU); g.fill();
  };
  const dot = (x: number, y: number, rr: number) => { g.beginPath(); g.arc(x, y, rr, 0, TAU); g.fill(); };
  // тінь на поверхні
  g.fillStyle = "rgba(0,0,0,0.3)";
  g.beginPath(); g.ellipse(cx, yb, r[0] * 0.85, 2, 0, 0, TAU); g.fill();
  if (full) { // руки-гілочки — за тулубом (куля під головою)
    const ra = r[n - 2], ya = yb + cy[n - 2];
    g.strokeStyle = "#3b2a1b"; g.lineWidth = Math.max(1, ra * 0.14); g.lineCap = "round";
    g.beginPath();
    g.moveTo(cx - ra * 0.8, ya - ra * 0.1); g.lineTo(cx - ra * 2.0, ya - ra * 0.9);
    g.moveTo(cx - ra * 1.55, ya - ra * 0.6); g.lineTo(cx - ra * 1.75, ya - ra * 1.15);
    g.moveTo(cx + ra * 0.8, ya - ra * 0.1); g.lineTo(cx + ra * 2.05, ya - ra * 0.7);
    g.moveTo(cx + ra * 1.6, ya - ra * 0.48); g.lineTo(cx + ra * 2.0, ya - ra * 1.05);
    g.stroke();
  }
  for (let i = 0; i < n; i++) {
    if (i) { // тінь від верхньої кулі на нижній
      g.fillStyle = "rgba(58,74,108,0.32)";
      g.beginPath(); g.ellipse(cx, yb + cy[i] + r[i] * 0.86, r[i] * 0.82, r[i] * 0.26, 0, 0, TAU); g.fill();
    }
    ball(cy[i], r[i]);
  }
  if (n === 1) { // вмʼятини на снігу обертаються разом із кулею — видно, що вона котиться
    g.fillStyle = "rgba(104,124,162,0.34)";
    for (const [a, d, k] of [[0.4, 0.55, 0.2], [2.3, 0.62, 0.16], [4.1, 0.45, 0.24], [5.3, 0.7, 0.12]]) {
      g.beginPath(); g.ellipse(cx + Math.cos(a + rot) * d * r[0], yb + cy[0] + Math.sin(a + rot) * d * r[0], k * r[0], k * r[0] * 0.6, a + rot + 1.57, 0, TAU); g.fill();
    }
  }
  if (!full) return;
  const rh = r[n - 1], yh = yb + cy[n - 1];
  // шарф
  g.fillStyle = "#8a2e2a";
  g.beginPath(); g.ellipse(cx, yh + rh * 0.84, rh * 0.98, rh * 0.3, 0, 0, TAU); g.fill();
  g.beginPath(); g.roundRect(cx + rh * 0.3, yh + rh * 0.84, rh * 0.42, rh * 1.15, rh * 0.12); g.fill();
  g.fillStyle = "rgba(0,0,0,0.22)"; g.fillRect(cx + rh * 0.3, yh + rh * 1.55, rh * 0.42, rh * 0.14);
  // вуглинки: ґудзики на кожній кулі тулуба й очі
  g.fillStyle = "#15110e";
  for (let i = 1; i < n - 1; i++) { dot(cx - r[i] * 0.04, yb + cy[i] - r[i] * 0.2, R * 0.065); dot(cx - r[i] * 0.02, yb + cy[i] + r[i] * 0.35, R * 0.065); }
  dot(cx - rh * 0.38, yh - rh * 0.2, R * 0.06); dot(cx + rh * 0.28, yh - rh * 0.2, R * 0.06);
  // морква
  g.fillStyle = "#e8842c";
  g.beginPath(); g.moveTo(cx - rh * 0.05, yh + rh * 0.02); g.lineTo(cx + rh * 0.98, yh + rh * 0.22); g.lineTo(cx - rh * 0.05, yh + rh * 0.32); g.closePath(); g.fill();
  // капелюх: трохи набакир
  g.save();
  g.translate(cx - rh * 0.06, yh - rh * 0.74); g.rotate(-0.14);
  g.fillStyle = "#1a1614";
  g.beginPath(); g.ellipse(0, 0, rh * 1.02, rh * 0.2, 0, 0, TAU); g.fill();
  g.beginPath(); g.roundRect(-rh * 0.62, -rh * 0.98, rh * 1.24, rh * 1.0, rh * 0.1); g.fill();
  g.fillStyle = "#8a2e2a"; g.fillRect(-rh * 0.62, -rh * 0.3, rh * 1.24, rh * 0.2);
  g.fillStyle = "rgba(255,255,255,0.1)"; g.fillRect(-rh * 0.5, -rh * 0.9, rh * 0.16, rh * 0.56);
  g.restore();
}

function Figure({ s, R, rot }: { s: number[]; R: number; rot: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) draw(ref.current, s, R, rot); }, [s, R, rot]);
  return <canvas ref={ref} className="snb-fig" aria-hidden />;
}

/** Верх картки біля екрана: тут лежить сніг, який можна катати (координати сторінки). */
interface Strip { el: HTMLElement; x: number; y: number; w: number }

export default function SnowBuild() {
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState<{ id: number; x: number; y: number; rot: number; air: boolean } | null>(null);
  const [strips, setStrips] = useState<Strip[]>([]);
  const [fall, setFall] = useState<Fall | null>(null);
  const [R, setR] = useState(15);
  const [on, setOn] = useState(false);
  const [hint, setHint] = useState<{ x: number; y: number } | null>(null);
  const itemsRef = useRef<Item[]>([]);
  const idRef = useRef(1);
  const grab = useRef<Grab | null>(null);
  const fallRaf = useRef(0); // 0 — ніхто не падає
  itemsRef.current = items;
  useEffect(() => () => cancelAnimationFrame(fallRaf.current), []);

  const place = (el: HTMLElement, fx: number) => {
    const b = el.getBoundingClientRect();
    return { x: b.left + window.scrollX + fx * b.width, y: b.top + window.scrollY };
  };
  useEffect(() => {
    const reduce = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => { setOn(!reduce.matches); setR(window.innerWidth < 700 ? 13 : 16); };
    sync();
    reduce.addEventListener("change", sync);
    window.addEventListener("resize", sync);
    return () => { reduce.removeEventListener("change", sync); window.removeEventListener("resize", sync); };
  }, []);

  // положення на сторінці: картки зсуваються (довантажився вміст, змінилась ширина) — кулі їдуть за ними
  useEffect(() => {
    if (!on) return;
    const relayout = () => {
      if (grab.current) return; // смугу чи кулю саме тримають
      let changed = false;
      const next: Item[] = [];
      for (const it of itemsRef.current) {
        if (!it.el.isConnected) { changed = true; continue; }
        const b = it.el.getBoundingClientRect();
        const x = b.left + window.scrollX + it.fx * b.width, y = b.top + window.scrollY;
        if (Math.abs(x - it.x) > 0.5 || Math.abs(y - it.y) > 0.5) { changed = true; next.push({ ...it, x, y }); } else next.push(it);
      }
      if (changed) setItems(next);
      const H = window.innerHeight, sx = window.scrollX, sy = window.scrollY, list: Strip[] = [];
      document.querySelectorAll<HTMLElement>(".menu-card").forEach((el) => {
        const b = el.getBoundingClientRect();
        if (b.width >= 120 && b.top > -H && b.top < H * 2) list.push({ el, x: Math.round(b.left + sx), y: Math.round(b.top + sy), w: Math.round(b.width) });
      });
      setStrips((cur) => (cur.length === list.length && cur.every((c, i) => c.el === list[i].el && c.x === list[i].x && c.y === list[i].y && c.w === list[i].w) ? cur : list));
    };
    relayout();
    const a = window.setInterval(relayout, 400);
    const ro = new ResizeObserver(relayout);
    ro.observe(document.documentElement);
    return () => { clearInterval(a); ro.disconnect(); };
  }, [on]);

  // Телефон: рух навскоси від снігу браузер вважає прокруткою сторінки й забирає дотик собі. Якщо ведуть помітно вбік —
  // лишаємо дотик кулі; майже вертикальний рух і далі прокручує сторінку. (React вішає touchmove пасивно, тому напряму.)
  const layer = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = layer.current;
    if (!on || !el) return;
    let x = 0, y = 0, mode: "" | "roll" | "scroll" = "";
    const start = (e: TouchEvent) => { x = e.touches[0].clientX; y = e.touches[0].clientY; mode = e.touches.length === 1 && (e.target as HTMLElement).classList.contains("snb-strip") ? "" : "scroll"; };
    const move = (e: TouchEvent) => {
      if (!mode) {
        const dx = Math.abs(e.touches[0].clientX - x), dy = Math.abs(e.touches[0].clientY - y);
        if (dx + dy < 3) return;
        mode = dx > dy * 0.5 ? "roll" : "scroll";
      }
      if (mode === "roll" && e.cancelable) e.preventDefault();
    };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", move, { passive: false });
    return () => { el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", move); };
  }, [on]);

  // підказка — один раз за відвідування: біля першої картки, що потрапила на екран; зникає, щойно скотили кулю
  const rolled = items.length > 0;
  useEffect(() => {
    if (!on) return;
    const KEY = "snb-roll-hint";
    const done = () => { try { sessionStorage.setItem(KEY, "1"); } catch { /* приватний режим */ } setHint(null); };
    if (rolled) { done(); return; }
    try { if (sessionStorage.getItem(KEY)) return; } catch { return; }
    let hide = 0;
    const look = window.setInterval(() => {
      const c = [...document.querySelectorAll<HTMLElement>(".menu-card")].map((el) => el.getBoundingClientRect())
        .find((b) => b.width >= 120 && b.top > 200 && b.top < window.innerHeight - 160);
      if (!c) return;
      clearInterval(look);
      setHint({ x: Math.max(8, Math.min(c.left + 8, window.innerWidth - 228)) + window.scrollX, y: c.top + window.scrollY + 14 });
      hide = window.setTimeout(done, 9000);
    }, 700);
    return () => { clearInterval(look); clearTimeout(hide); };
  }, [on, rolled]);

  /** Куди лягає куля, відпущена в точці (x, y) сторінки: на іншу кулю чи сніговика, на картку або назад. */
  const drop = useCallback((id: number, x: number, y: number) => {
    const list = itemsRef.current, me = list.find((i) => i.id === id);
    if (!me) return;
    let best: Item | null = null, bd = 1e9;
    for (const t of list) {
      if (t.id === id) continue;
      const { h } = box(t.s, R), dx = Math.abs(x - t.x);
      if (dx < 36 && y > t.y - h - 46 && y < t.y + 14 && dx < bd) { best = t; bd = dx; }
    }
    if (best) {
      if (best.s.length >= MAX) return; // вище вже не втримається — куля повертається
      const target = best.id;
      setItems(list.filter((i) => i.id !== id).map((i) => (i.id === target ? { ...i, s: [...i.s, me.s[0]] } : i)));
      return;
    }
    const sy = window.scrollY, sx = window.scrollX;
    let card: HTMLElement | null = null, cd = 170, cfx = 0;
    document.querySelectorAll<HTMLElement>(".menu-card").forEach((el) => {
      const b = el.getBoundingClientRect(), d = Math.abs(b.top + sy - y);
      if (b.width < 120 || x < b.left + sx || x > b.right + sx || d >= cd) return;
      card = el; cd = d; cfx = Math.min(0.9, Math.max(0.1, (x - b.left - sx) / b.width));
    });
    if (!card) return;
    const el: HTMLElement = card;
    setItems(list.map((i) => (i.id === id ? { ...i, el, fx: cfx, ...place(el, cfx) } : i)));
  }, [R]);

  /** Сніговик розвалюється в точці (x, y) на сніг: грудки й пил малює SeasonNewYear, вони осідають у замети. */
  const crumble = (it: Item, x: number, y: number) => {
    const { r, cy } = geom(it.s, R);
    snowField.current?.burst({ x, y, balls: r.map((rr, k) => ({ r: rr, cy: cy[k] })) });
    setItems((cur) => cur.filter((i) => i.id !== it.id));
  };

  /** На що впаде сніговик, відпущений у точці (x, y): найближча картка під ним, але не нижче, ніж він стояв. */
  const groundUnder = (it: Item, x: number, y: number) => {
    let g = it.y;
    document.querySelectorAll<HTMLElement>(".menu-card").forEach((el) => {
      const b = el.getBoundingClientRect(), top = b.top + window.scrollY, left = b.left + window.scrollX;
      if (b.width >= 120 && x >= left && x <= left + b.width && top >= y && top < g) g = top;
    });
    return g;
  };

  /** Падіння: smash — розбивається об поверхню, інакше підскакує, пружинить і стоїть далі. */
  const letFall = (it: Item, x0: number, y0: number, smash: boolean) => {
    const b = it.el.getBoundingClientRect(), left = b.left + window.scrollX;
    const fx = Math.min(0.9, Math.max(0.1, (x0 - left) / b.width));
    const x = smash ? x0 : left + fx * b.width, ground = smash ? groundUnder(it, x0, y0) : it.y;
    let y = y0, v = 0, q = 0, qv = y0 >= ground ? 1.8 : 0, last = performance.now(); // просто торкнулись — ледь хитнеться
    const stop = () => { fallRaf.current = 0; setFall(null); };
    const step = (now: number) => {
      if (!itemsRef.current.some((i) => i.id === it.id)) { stop(); return; } // картка зникла разом зі сніговиком
      const dt = Math.min(0.032, Math.max(0, now - last) / 1000);
      last = now;
      if (y < ground || v < 0) { v += GRAVITY * dt; y += v * dt; }
      if (y >= ground && v > 0) {
        y = ground;
        if (smash) { stop(); crumble(it, x, ground); return; }
        qv += v * 0.011;
        v = v > 90 ? -v * 0.38 : 0;
      }
      for (let k = 0; k < 4; k++) { qv += (-900 * q - 13 * qv) * (dt / 4); q += qv * (dt / 4); } // згасна пружина
      if (y >= ground && v === 0 && Math.abs(q) < 0.003 && Math.abs(qv) < 0.08) {
        stop();
        setItems((cur) => cur.map((i) => (i.id === it.id ? { ...i, fx, ...place(i.el, fx) } : i)));
        return;
      }
      setFall({ id: it.id, x, y, q });
      fallRaf.current = requestAnimationFrame(step);
    };
    setFall({ id: it.id, x, y, q });
    fallRaf.current = requestAnimationFrame(step);
  };

  const free = (e: RPointerEvent) => !grab.current && !fallRaf.current && !(e.pointerType === "mouse" && e.button !== 0);
  const radius = (s: number) => R * BALL * s;

  const onDown = (e: RPointerEvent<HTMLElement>, it: Item) => {
    if (!free(e)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const one = it.s.length === 1;
    grab.current = {
      id: it.id, ox: it.x - e.clientX - window.scrollX, oy: it.y - e.clientY - window.scrollY,
      el: one ? it.el : null, x: it.x, area: (Math.PI * radius(it.s[0]) ** 2) / PACK, rot: it.rot, made: true, px: e.clientX, py: e.clientY, vx: 0, vy: 0,
    };
    setDrag({ id: it.id, x: it.x, y: it.y, rot: it.rot, air: !one });
  };
  /** Торкнулись снігу на картці: куля зʼявиться, щойно поведуть убік і збереться перший сніг. */
  const onStrip = (e: RPointerEvent<HTMLElement>, st: Strip) => {
    if (!free(e)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    grab.current = { id: idRef.current++, ox: 0, oy: st.y - e.clientY - window.scrollY, el: st.el, x: e.clientX + window.scrollX, area: 0, rot: 0, made: false, px: e.clientX, py: e.clientY, vx: 0, vy: 0 };
  };

  /** Розмір кулі (1 — звичайна) з area зібраного снігу. */
  const sizeOf = (area: number) => Math.min(S_MAX, Math.max(S_MIN, Math.sqrt((area * PACK) / Math.PI) / radius(1)));

  /** Котимо кулю по картці g.el до x: збирає сніг на шляху, росте, обертається, впирається в сусідні кулі. */
  const roll = (g: Grab, el: HTMLElement, wanted: number) => {
    const b = el.getBoundingClientRect(), left = b.left + window.scrollX, top = b.top + window.scrollY;
    const s0 = sizeOf(g.area), r0 = radius(s0);
    let x = Math.min(left + b.width - r0, Math.max(left + r0, wanted));
    for (const t of itemsRef.current) {
      if (t.id === g.id || t.el !== el) continue;
      const gap = (r0 + geom(t.s, R).r[0]) * 0.96;
      if (g.x <= t.x) x = Math.min(x, t.x - gap); else x = Math.max(x, t.x + gap);
    }
    const dx = x - g.x;
    if (s0 < S_MAX && Math.abs(dx) > 0.5) {
      const from = Math.min(g.x, x) - r0 * 0.5 - window.scrollX, to = Math.max(g.x, x) + r0 * 0.5 - window.scrollX;
      g.area += snowField.current?.take(el, from, to) ?? 0;
    }
    g.x = x; g.rot += dx / r0;
    const s = sizeOf(g.area);
    if (!g.made) {
      if (g.area < 6) return; // снігу ще замало, щоб зліпити кулю
      g.made = true;
      const it: Item = { id: g.id, el, fx: (x - left) / b.width, s: [s], rot: g.rot, x, y: top };
      setItems((cur) => [...cur, it]);
    } else setItems((cur) => cur.map((i) => (i.id === g.id && i.s[0] !== s ? { ...i, s: [s] } : i)));
    setDrag({ id: g.id, x, y: top, rot: g.rot, air: false });
  };

  /** Картка, на яку щойно опустили кулю, — далі вона котиться. Поряд з іншою кулею не прилипає: її, мабуть, ставлять зверху. */
  const landing = (id: number, x: number, y: number) => {
    if (itemsRef.current.some((t) => t.id !== id && Math.abs(t.x - x) < 36 && Math.abs(t.y - y) < 60)) return null;
    for (const el of document.querySelectorAll<HTMLElement>(".menu-card")) {
      const b = el.getBoundingClientRect(), left = b.left + window.scrollX, top = b.top + window.scrollY;
      if (b.width >= 120 && x > left && x < left + b.width && y > top - 3 && y < top + 40) return el;
    }
    return null;
  };

  const onMove = (e: RPointerEvent<HTMLElement>) => {
    const g = grab.current;
    if (!g) return;
    const x = e.clientX + window.scrollX + g.ox, y = e.clientY + window.scrollY + g.oy;
    const it = itemsRef.current.find((i) => i.id === g.id);
    if (it && it.s.length > 1) { setDrag({ id: g.id, x, y: Math.min(y, it.y), rot: 0, air: true }); return; } // крізь картку вниз не протягнути
    g.vx = g.vx * 0.6 + (e.clientX - g.px) * 0.4; g.vy = g.vy * 0.6 + (e.clientY - g.py) * 0.4;
    g.px = e.clientX; g.py = e.clientY;
    if (g.el) {
      const b = g.el.getBoundingClientRect(), up = b.top + window.scrollY - y;
      const lifting = up > 16 || (up > 5 && -g.vy > Math.abs(g.vx) * 0.4); // тягнуть угору, хай і навскоси
      if (!g.made || !lifting) roll(g, g.el, x);
      if (!g.made || !lifting) return; // (перша жменя снігу могла зібратися щойно — підніметься з наступним рухом)
      if (sizeOf(g.area) < 0.7) { // відірвали, майже не котивши: зачерпуємо жменю снігу довкола
        const cx = g.x - window.scrollX;
        g.area += snowField.current?.take(g.el, cx - R * 1.8, cx + R * 1.8) ?? 0;
        const size = Math.min(0.9, sizeOf(g.area));
        setItems((cur) => cur.map((i) => (i.id === g.id ? { ...i, s: [Math.max(i.s[0], size)] } : i)));
      }
      g.el = null;
      setDrag({ id: g.id, x, y, rot: g.rot, air: true });
      return;
    }
    const el = landing(g.id, x, y);
    if (el) { g.el = el; g.x = x; roll(g, el, x); } else setDrag({ id: g.id, x, y, rot: g.rot, air: true });
  };
  const onUp = (e: RPointerEvent<HTMLElement>, cancel = false) => {
    const g = grab.current;
    if (!g) return;
    grab.current = null;
    setDrag(null);
    if (!g.made) return;
    const x = e.clientX + window.scrollX + g.ox, y = e.clientY + window.scrollY + g.oy;
    const it = itemsRef.current.find((i) => i.id === g.id);
    if (it && it.s.length > 1) { if (cancel) letFall(it, it.x, it.y, false); else letFall(it, x, Math.min(y, it.y), it.y - y > LIFT); return; }
    if (g.el) { // лишається там, куди докотили
      const el = g.el, b = el.getBoundingClientRect(), fx = (g.x - b.left - window.scrollX) / b.width;
      setItems((cur) => cur.map((i) => (i.id === g.id ? { ...i, el, fx, rot: g.rot, ...place(el, fx) } : i)));
    } else if (!cancel) drop(g.id, x, y - R * 0.7);
  };
  /** З клавіатури: куля стає на найближчу іншу кулю чи сніговика. */
  const stackNearest = (it: Item) => {
    let best: Item | null = null, bd = 1e9;
    for (const t of itemsRef.current) {
      const d = Math.hypot(t.x - it.x, t.y - it.y);
      if (t.id !== it.id && t.s.length < MAX && d < bd) { best = t; bd = d; }
    }
    if (best) drop(it.id, best.x, best.y - 4);
  };

  if (!on || typeof document === "undefined") return null;
  return createPortal(
    <div className="snb" ref={layer}>
      {strips.map((st, i) => (
        <div key={i} className="snb-strip" aria-hidden style={{ width: st.w, transform: `translate(${st.x}px,${st.y - STRIP_UP}px)` }}
          onPointerDown={(e) => onStrip(e, st)} onPointerMove={onMove} onPointerUp={(e) => onUp(e)} onPointerCancel={(e) => onUp(e, true)} />
      ))}
      {items.map((it) => {
        const d = drag?.id === it.id ? drag : null, f = fall?.id === it.id ? fall : null, { w, h: fig } = box(it.s, R), n = it.s.length;
        const h = Math.max(28, fig), bw = Math.max(40, w), // маленьку кулю теж має бути легко взяти пальцем
          x = (d ?? f ?? it).x - bw / 2, y = (d ?? f ?? it).y - h + 2;
        const squash = f ? ` scale(${(1 + f.q * 0.6).toFixed(3)},${(1 - f.q).toFixed(3)})` : "";
        return (
          <button key={it.id} type="button"
            className={`snb-item${d ? (d.air ? " drag" : " fall") : f ? " fall" : ""}`}
            style={{ width: bw, height: h + 10, transformOrigin: `50% ${h - 2}px`, transform: `translate(${Math.round(x)}px,${Math.round(y)}px)${squash}` }}
            aria-label={n === 1 ? "Снігова куля — перетягніть на іншу, щоб скласти сніговика" : n < 3 ? `Вежа з ${n} куль — підніміть і відпустіть, щоб розсипати` : "Сніговик — підніміть і відпустіть, щоб розсипати"}
            onPointerDown={(e) => onDown(e, it)} onPointerMove={onMove} onPointerUp={(e) => onUp(e)} onPointerCancel={(e) => onUp(e, true)}
            onKeyDown={(e) => { if (e.key !== "Enter" && e.key !== " ") return; e.preventDefault(); if (n === 1) stackNearest(it); else if (!fallRaf.current) crumble(it, it.x, it.y); }}>
            <span key={n} className="snb-pop"><Figure s={it.s} R={R} rot={d?.rot ?? it.rot} /></span>
          </button>
        );
      })}
      {hint && (
        <div className="snb-hint" style={{ transform: `translate(${Math.round(hint.x)}px,${Math.round(hint.y)}px)` }}>
          Проведіть по снігу — скотиться куля. Складіть три — буде сніговик
        </div>
      )}
    </div>,
    document.body,
  );
}
