"use client";

import { useEffect, useState } from "react";
import { CUSTOMER_STATUS_SHORT, UUID_RE, isActiveOrder, isOrderStatus, type OrderStatus } from "@/lib/orderStatus";

const KEY = "ss_last_order";
const KEEP_MS = 36 * 60 * 60 * 1000; // довше півтори доби замовлення «в роботі» не буває — далі не питаємо сервер
const POLL_MS = 45_000;

/** Запамʼятати щойно оформлене замовлення (токен стеження) — щоб показати його статус, коли людина повернеться на сайт. */
export function rememberOrder(token: string) {
  try { localStorage.setItem(KEY, JSON.stringify({ token, at: Date.now() })); } catch { /* приватний режим */ }
  window.dispatchEvent(new Event("ss:order")); // плашка в цій же вкладці підхопить одразу
}

function readOrder(): string | null {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? "null") as { token?: unknown; at?: unknown } | null;
    if (!v || typeof v.token !== "string" || !UUID_RE.test(v.token) || typeof v.at !== "number") return null;
    if (Date.now() - v.at > KEEP_MS) { localStorage.removeItem(KEY); return null; }
    return v.token;
  } catch { return null; }
}

/**
 * Рядок «Ваше замовлення: Готується · о 18:30» для гостя, що повернувся на сайт після оформлення.
 * Показується, лише поки замовлення в роботі; веде на сторінку стеження. Без замовлення — нічого не рендерить.
 */
export default function ActiveOrderChip() {
  const [token, setToken] = useState<string | null>(null);
  const [state, setState] = useState<{ status: OrderStatus; readyTime: string | null } | null>(null);

  useEffect(() => {
    const sync = () => setToken(readOrder());
    sync();
    // замовлення оформили в цій же вкладці (кошик) або в сусідній
    window.addEventListener("storage", sync);
    window.addEventListener("ss:order", sync);
    return () => { window.removeEventListener("storage", sync); window.removeEventListener("ss:order", sync); };
  }, []);

  useEffect(() => {
    if (!token) { setState(null); return; }
    let stop = false;
    const forget = () => {
      try { localStorage.removeItem(KEY); } catch { /* ignore */ }
      if (!stop) setToken(null);
    };
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`/api/order-track?token=${token}`, { cache: "no-store" });
        if (res.status === 404) { forget(); return; }
        const j = (await res.json()) as { ok?: boolean; order?: { status?: unknown; readyTime?: string | null } };
        if (stop || !j.ok || !isOrderStatus(j.order?.status)) return;
        if (!isActiveOrder(j.order.status)) { forget(); return; }
        setState({ status: j.order.status, readyTime: j.order.readyTime ?? null });
      } catch { /* мережа — наступного разу */ }
    };
    load();
    const id = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => { stop = true; clearInterval(id); document.removeEventListener("visibilitychange", load); };
  }, [token]);

  if (!token || !state) return null;
  return (
    <a className="aoc" href={`/order/${token}`}>
      <i aria-hidden />
      <span className="aoc-label">Ваше замовлення</span>
      <b>{CUSTOMER_STATUS_SHORT[state.status]}</b>
      {state.readyTime && state.status !== "ready" && <span className="aoc-time">о {state.readyTime}</span>}
      <span className="aoc-go" aria-hidden>→</span>
    </a>
  );
}
