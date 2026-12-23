"use client";

import { useCallback, useEffect, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { createPortal } from "react-dom";

// Новорічна забавка: на картках меню зʼявляються снігові кулі, їх можна перетягувати й ставити одна на одну.
// Три кулі — сніговик отримує моркву, шарф і капелюх; кожна наступна куля робить його вищим (до MAX).
// Натиск на складеного сніговика розсипає його на кулі. Нічого не зберігається — лише до перезавантаження сторінки.
// Шар лежить у сторінці (прокручується разом із нею), як замети в SeasonNewYear; місце кулі привʼязане до картки.

const TAU = Math.PI * 2;
const MAX = 7;          // найвищий сніговик, куль
const TOP_MIN = 170;    // вище (під шапкою й гірляндою) кулі не зʼявляються, px від верху екрана

interface Item { id: number; el: HTMLElement; fx: number; n: number; x: number; y: number }

/** Радіуси куль знизу догори й центри над точкою опори (y вгору — відʼємний). */
function geom(n: number, R: number) {
  if (n === 1) return { r: [R * 0.8], cy: [-R * 0.8 * 0.92] };
  const base = R * (1 + 0.05 * Math.max(0, n - 3)), r: number[] = [], cy: number[] = [];
  for (let i = 0; i < n; i++) {
    r.push(base * (1 - 0.42 * (i / (n - 1))));
    cy.push(i ? cy[i - 1] - r[i - 1] - r[i] * 0.6 : -r[0] * 0.92);
  }
  return { r, cy };
}

/** Розмір полотна для вежі з n куль: із запасом на руки-гілочки й капелюх. */
function box(n: number, R: number) {
  const { r, cy } = geom(n, R), full = n >= 3, head = r[n - 1];
  const w = Math.ceil(Math.max(2 * r[0], full ? 4.3 * r[n - 2] : 0) + 6);
  const h = Math.ceil(-(cy[n - 1] - head) + (full ? head * 1.15 : 0) + 4);
  return { w, h, r, cy, full };
}

function draw(cv: HTMLCanvasElement, n: number, R: number) {
  const { w, h, r, cy, full } = box(n, R), dpr = Math.min(window.devicePixelRatio || 1, 2);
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

function Figure({ n, R }: { n: number; R: number }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => { if (ref.current) draw(ref.current, n, R); }, [n, R]);
  return <canvas ref={ref} className="snb-fig" aria-hidden />;
}

/** Картки, які зараз на екрані й на яких є місце для кулі. */
const visibleCards = () => {
  const H = window.innerHeight, out: HTMLElement[] = [];
  document.querySelectorAll<HTMLElement>(".menu-card").forEach((el) => {
    const b = el.getBoundingClientRect();
    if (b.width >= 120 && b.top > TOP_MIN && b.top < H - 30) out.push(el);
  });
  return out;
};

export default function SnowBuild() {
  const [items, setItems] = useState<Item[]>([]);
  const [drag, setDrag] = useState<{ id: number; x: number; y: number } | null>(null);
  const [R, setR] = useState(15);
  const [on, setOn] = useState(false);
  const [hint, setHint] = useState(false);
  const itemsRef = useRef<Item[]>([]);
  const idRef = useRef(1);
  const grab = useRef<{ id: number; ox: number; oy: number } | null>(null);
  itemsRef.current = items;

  const place = (el: HTMLElement, fx: number) => {
    const b = el.getBoundingClientRect();
    return { x: b.left + window.scrollX + fx * b.width, y: b.top + window.scrollY };
  };
  /** Вільне місце на картці: не ближче 46 px до іншої кулі чи сніговика на ній. */
  const freeFx = (el: HTMLElement, list: Item[]) => {
    const b = el.getBoundingClientRect(), w = b.width, men: number[] = [];
    document.querySelectorAll<HTMLElement>(".sny-man").forEach((m) => { // намальовані сніговики на цій самій картці
      const r = m.getBoundingClientRect();
      if (r.width && Math.abs(r.bottom - b.top) < 30) men.push(r.left + r.width / 2);
    });
    for (let k = 0; k < 8; k++) {
      const fx = 0.16 + Math.random() * 0.56;
      const x = b.left + fx * w;
      if (!list.some((i) => i.el === el && Math.abs(i.fx - fx) * w < 46) && !men.some((m) => Math.abs(m - x) < 44)) return fx;
    }
    return null;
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
      const H = window.innerHeight;
      let changed = false;
      const next: Item[] = [];
      for (const it of itemsRef.current) {
        if (!it.el.isConnected) { changed = true; continue; }
        const b = it.el.getBoundingClientRect();
        // самотня куля далеко за екраном зникає — нові зʼявляться там, де зараз дивляться
        if (it.n === 1 && grab.current?.id !== it.id && (b.top < -H * 1.5 || b.top > H * 2.5 || b.width < 60)) { changed = true; continue; }
        const x = b.left + window.scrollX + it.fx * b.width, y = b.top + window.scrollY;
        if (Math.abs(x - it.x) > 0.5 || Math.abs(y - it.y) > 0.5) { changed = true; next.push({ ...it, x, y }); } else next.push(it);
      }
      if (changed) setItems(next);
    };
    const spawn = () => {
      if (document.hidden || grab.current) return;
      const list = itemsRef.current, H = window.innerHeight;
      const loose = list.filter((i) => { if (i.n !== 1) return false; const t = i.el.getBoundingClientRect().top; return t > 0 && t < H; }).length;
      if (loose >= (window.innerWidth < 700 ? 3 : 4) || list.length >= 12) return;
      const cards = visibleCards();
      if (!cards.length) return;
      const el = cards[(Math.random() * cards.length) | 0], fx = freeFx(el, list);
      if (fx === null) return;
      setItems((cur) => [...cur, { id: idRef.current++, el, fx, n: 1, ...place(el, fx) }]);
    };
    const a = window.setInterval(relayout, 400), b = window.setInterval(spawn, 1400);
    const ro = new ResizeObserver(relayout);
    ro.observe(document.documentElement);
    return () => { clearInterval(a); clearInterval(b); ro.disconnect(); };
  }, [on]);

  useEffect(() => {
    const busy = new Set(items.filter((i) => i.n > 1).map((i) => i.el));
    document.querySelectorAll<HTMLElement>("[data-snb]").forEach((el) => { if (!busy.has(el)) delete el.dataset.snb; });
    busy.forEach((el) => { el.dataset.snb = "1"; });
  }, [items]);

  // підказка — один раз за відвідування, поки не склали першу пару
  useEffect(() => {
    const seen = () => { try { return !!sessionStorage.getItem("snb-hint"); } catch { return true; } };
    const done = () => { try { sessionStorage.setItem("snb-hint", "1"); } catch { /* приватний режим */ } setHint(false); };
    if (!items.length) return;
    if (items.some((i) => i.n > 1)) { done(); return; } // уже склали — підказка не потрібна
    if (seen()) return;
    setHint(true);
    const t = window.setTimeout(done, 9000);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [items.length > 0, items.some((i) => i.n > 1)]);

  /** Куди лягає куля, відпущена в точці (x, y) сторінки: на іншу кулю чи сніговика, на картку або назад. */
  const drop = useCallback((id: number, x: number, y: number) => {
    const list = itemsRef.current, me = list.find((i) => i.id === id);
    if (!me) return;
    let best: Item | null = null, bd = 1e9;
    for (const t of list) {
      if (t.id === id) continue;
      const { h } = box(t.n, R), dx = Math.abs(x - t.x);
      if (dx < 36 && y > t.y - h - 46 && y < t.y + 14 && dx < bd) { best = t; bd = dx; }
    }
    if (best) {
      if (best.n >= MAX) return; // вище вже не втримається — куля повертається
      const target = best.id;
      setItems(list.filter((i) => i.id !== id).map((i) => (i.id === target ? { ...i, n: i.n + 1 } : i)));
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

  /** Сніговик розсипається на кулі — вони розкочуються по картках поруч. */
  const crumble = (it: Item) => {
    const cards = visibleCards();
    if (!cards.includes(it.el)) cards.push(it.el);
    const list = itemsRef.current.filter((i) => i.id !== it.id);
    for (let k = 0; k < it.n; k++) {
      const el = k === 0 ? it.el : cards[(Math.random() * cards.length) | 0];
      const fx = freeFx(el, list) ?? (k === 0 ? it.fx : null);
      if (fx !== null) list.push({ id: idRef.current++, el, fx, n: 1, ...place(el, fx) });
    }
    setItems(list);
  };

  const onDown = (e: RPointerEvent<HTMLButtonElement>, it: Item) => {
    if (it.n !== 1 || (e.pointerType === "mouse" && e.button !== 0)) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    const px = e.clientX + window.scrollX, py = e.clientY + window.scrollY;
    grab.current = { id: it.id, ox: it.x - px, oy: it.y - py };
    setDrag({ id: it.id, x: it.x, y: it.y });
  };
  const onMove = (e: RPointerEvent<HTMLButtonElement>) => {
    const g = grab.current;
    if (!g) return;
    setDrag({ id: g.id, x: e.clientX + window.scrollX + g.ox, y: e.clientY + window.scrollY + g.oy });
  };
  const onUp = (e: RPointerEvent<HTMLButtonElement>, cancel = false) => {
    const g = grab.current;
    if (!g) return;
    grab.current = null;
    setDrag(null);
    if (!cancel) drop(g.id, e.clientX + window.scrollX + g.ox, e.clientY + window.scrollY + g.oy - R * 0.7);
  };
  /** З клавіатури: куля стає на найближчу іншу кулю чи сніговика. */
  const stackNearest = (it: Item) => {
    let best: Item | null = null, bd = 1e9;
    for (const t of itemsRef.current) {
      const d = Math.hypot(t.x - it.x, t.y - it.y);
      if (t.id !== it.id && t.n < MAX && d < bd) { best = t; bd = d; }
    }
    if (best) drop(it.id, best.x, best.y - 4);
  };

  if (!on || typeof document === "undefined") return null;
  const first = items.find((i) => i.n === 1);
  return createPortal(
    <div className="snb">
      {items.map((it) => {
        const d = drag?.id === it.id ? drag : null, { w, h } = box(it.n, R);
        const bw = Math.max(40, w), x = (d?.x ?? it.x) - bw / 2, y = (d?.y ?? it.y) - h + 2;
        return (
          <button key={it.id} type="button"
            className={`snb-item${it.n === 1 ? " ball" : ""}${d ? " drag" : ""}`}
            style={{ width: bw, height: h + 10, transform: `translate(${Math.round(x)}px,${Math.round(y)}px)` }}
            aria-label={it.n === 1 ? "Снігова куля — перетягніть на іншу, щоб скласти сніговика" : it.n < 3 ? `Вежа з ${it.n} куль — натисніть, щоб розсипати` : "Сніговик — натисніть, щоб розсипати"}
            onPointerDown={(e) => onDown(e, it)} onPointerMove={onMove} onPointerUp={(e) => onUp(e)} onPointerCancel={(e) => onUp(e, true)}
            onClick={() => { if (it.n > 1) crumble(it); }}
            onKeyDown={(e) => { if (it.n === 1 && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); stackNearest(it); } }}>
            <span key={it.n} className="snb-pop"><Figure n={it.n} R={R} /></span>
          </button>
        );
      })}
      {hint && first && !drag && (
        <div className="snb-hint" style={{ transform: `translate(${Math.round(Math.max(8, Math.min(first.x - 20, window.innerWidth - 228)))}px,${Math.round(first.y + 10)}px)` }}>
          Перетягніть кулю на іншу — складеться сніговик
        </div>
      )}
    </div>,
    document.body,
  );
}
