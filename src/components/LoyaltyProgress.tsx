"use client";

import { useEffect, useState } from "react";
import { LOYALTY_MONTH_MIN, LOYALTY_MONTH_STEPS } from "@/lib/loyalty";

// Прогрес бонусної програми в кабінеті: рівні за сумою виданих замовлень і повтори за місяць.
// Що саме в подарунок — клієнтові не показуємо, лише що він чекає.

interface Data {
  sum: number; staff: boolean; monthCount: number; waiting: number;
  levels: { key: string; title: string; amount: number; reached: boolean }[];
  next: { title: string; amount: number; left: number } | null;
}
const grn = (n: number) => `${Math.round(n).toLocaleString("uk-UA")} грн`;

export default function LoyaltyProgress() {
  const [d, setD] = useState<Data | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    fetch("/api/loyalty/me").then((r) => r.json()).then((j) => { if (alive) { if (j?.ok) setD(j); else setFailed(true); } }).catch(() => alive && setFailed(true));
    return () => { alive = false; };
  }, []);

  if (failed) return <p style={{ margin: 0, fontSize: 14, color: "var(--text-secondary)" }}>Не вдалося завантажити прогрес. Оновіть сторінку.</p>;
  if (!d) return <span className="skel" style={{ height: 132, borderRadius: 10, display: "block" }} />;

  const reached = d.levels.filter((l) => l.reached);
  const cur = reached[reached.length - 1];
  const prev = cur?.amount ?? 0;
  // частка шляху між поточним і наступним рівнем: шкала поділена на рівні відрізки, щоб 2 000 і 80 000 читались однаково
  const part = d.next ? Math.min(1, Math.max(0, (d.sum - prev) / (d.next.amount - prev))) : 1;
  const fill = ((reached.length + (d.next ? part : 0)) / d.levels.length) * 100;
  const nextStep = LOYALTY_MONTH_STEPS.find((s) => s > d.monthCount);

  return (
    <div style={{ border: "1px solid var(--border-light)", borderRadius: 10, background: "var(--bg-card)", padding: "14px 14px 12px", display: "flex", flexDirection: "column", gap: 12 }}>
      {d.waiting > 0 && (
        <p style={{ margin: 0, padding: "9px 11px", borderRadius: 8, border: "1px solid var(--accent)", fontSize: 14, lineHeight: 1.4, color: "var(--text-primary)" }}>
          🎁 {d.waiting === 1 ? "На вас чекає подарунок" : `На вас чекають подарунки: ${d.waiting}`}. Нагадайте про це під час наступного замовлення.
        </p>
      )}
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontFamily: "var(--font-display)", fontSize: 22, lineHeight: 1.1, color: "var(--text-primary)" }}>{cur ? cur.title : "Старт"}</span>
        <span style={{ fontSize: 14, color: "var(--text-secondary)" }}>замовлено на {grn(d.sum)}</span>
      </div>
      <div>
        <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(fill)} aria-label="Прогрес до наступного рівня"
          style={{ position: "relative", height: 6, borderRadius: 3, background: "var(--border-light)" }}>
          <div style={{ position: "absolute", inset: 0, width: `${fill}%`, borderRadius: 3, background: "var(--accent)", transition: "width 0.6s ease" }} />
          {d.levels.map((l, i) => (
            <span key={l.key} title={`${l.title} — ${grn(l.amount)}`} style={{
              position: "absolute", top: "50%", left: `${((i + 1) / d.levels.length) * 100}%`, width: 10, height: 10, borderRadius: "50%",
              transform: "translate(-50%, -50%)", background: l.reached ? "var(--accent)" : "var(--bg-card)", border: `2px solid ${l.reached ? "var(--accent)" : "var(--border)"}`,
            }} />
          ))}
        </div>
        <p style={{ margin: "10px 0 0", fontSize: 14, lineHeight: 1.45, color: "var(--text-secondary)" }}>
          {d.next
            ? <>Ще <b style={{ color: "var(--text-primary)" }}>{grn(Math.ceil(d.next.left))}</b> до рівня «{d.next.title}» — там подарунок.</>
            : "Ви на найвищому рівні — дякуємо, що з нами!"}
        </p>
      </div>
      <p style={{ margin: 0, paddingTop: 10, borderTop: "1px solid var(--border-light)", fontSize: 14, lineHeight: 1.45, color: "var(--text-secondary)" }}>
        Цього місяця замовлень від {grn(LOYALTY_MONTH_MIN)}: <b style={{ color: "var(--text-primary)" }}>{d.monthCount}</b>.{" "}
        {nextStep ? `На ${nextStep}-му — бонус.` : "Усі бонуси місяця отримано."}
      </p>
      <p style={{ margin: 0, fontSize: 12, lineHeight: 1.4, color: "var(--text-secondary)" }}>
        Рахуються видані замовлення на ваш номер, без вартості доставки.
      </p>
    </div>
  );
}
