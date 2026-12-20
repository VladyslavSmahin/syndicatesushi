"use client";

import { useEffect, useState } from "react";
import type { TrackedOrder } from "@/lib/orderTrack.server";
import { CUSTOMER_STATUS_SHORT, ORDER_FLOW, customerStatusText, isActiveOrder, telegramTrackUrl, type OrderStatus } from "@/lib/orderStatus";

const POLL_MS = 30_000; // як часто перечитуємо статус, поки замовлення в роботі
// кроки, які бачить клієнт («Отримано» — це вже сам факт сторінки, тому починаємо з нього як пройденого)
const STEPS: OrderStatus[] = ORDER_FLOW;

/** Живий статус замовлення за токеном: кроки, час готовності, склад, підписка на Telegram. */
export default function OrderTrack({ token, initial }: { token: string; initial: TrackedOrder }) {
  const [order, setOrder] = useState(initial);
  const active = isActiveOrder(order.status);

  useEffect(() => {
    if (!active) return;
    let stop = false;
    const load = async () => {
      if (document.hidden) return;
      try {
        const res = await fetch(`/api/order-track?token=${token}`, { cache: "no-store" });
        const j = (await res.json()) as { ok?: boolean; order?: TrackedOrder };
        if (!stop && j.ok && j.order) setOrder(j.order);
      } catch { /* мережа зникла — спробуємо наступного разу */ }
    };
    const id = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => { stop = true; clearInterval(id); document.removeEventListener("visibilitychange", load); };
  }, [token, active]);

  const text = customerStatusText(order.status, { deliveryType: order.deliveryType, readyTime: order.readyTime });
  const canceled = order.status === "canceled";
  const at = STEPS.indexOf(order.status);
  const tgUrl = telegramTrackUrl(token);

  return (
    <div className="ot">
      <section className="ot-now" aria-live="polite">
        <div className="eyebrow">{order.deliveryType === "delivery" ? "Доставка" : "Самовивіз"} · {order.total} грн{order.paid ? " · оплачено" : ""}</div>
        <h2 className="ot-title">{text.title}</h2>
        <p className="ot-body">{text.body}</p>
        {order.readyTime && active && order.status !== "ready" && (
          <p className="ot-time"><span>Буде готове о</span><b>{order.readyTime}</b></p>
        )}
      </section>

      {!canceled && (
        <ol className="ot-steps" aria-label="Етапи замовлення">
          {STEPS.map((st, i) => (
            <li key={st} className={i < at ? "done" : i === at ? "now" : ""} aria-current={i === at ? "step" : undefined}>
              <i aria-hidden />
              <span>{CUSTOMER_STATUS_SHORT[st]}</span>
            </li>
          ))}
        </ol>
      )}

      {active && tgUrl && (
        <section className="ot-tg">
          {order.telegram ? (
            <p>Статус надходить вам у Telegram — напишемо, щойно щось зміниться.</p>
          ) : (
            <>
              <p>Не хочете тримати сторінку відкритою? Натисніть кнопку, а в Telegram — <b>Start</b>: бот напише, коли замовлення приймуть і коли воно буде готове.</p>
              <a className="btn-primary" href={tgUrl} target="_blank" rel="noopener noreferrer">Стежити в Telegram</a>
            </>
          )}
        </section>
      )}

      <section className="ot-items">
        <h3>Склад замовлення</h3>
        <ul>
          {order.items.map((it, i) => (
            <li key={i}><span>{it.name}</span><span>× {it.quantity}</span></li>
          ))}
        </ul>
        {active && <p className="ot-note">Сторінка оновлюється сама. Посилання на неї можна зберегти.</p>}
      </section>
    </div>
  );
}
