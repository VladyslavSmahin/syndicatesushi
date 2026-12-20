"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useDbOrders, dbSetOrderStatus, dbAcceptOrder, dbSetOrderReadyTime, dbSetOrderPaid, dbOrderEvents, orderScheduleLabel, type DbOrder, type OrderEvent, type OrderStatus } from "@/features/admin/db";
import { ORDER_FLOW, ORDER_STATUS_LABEL, READY_PRESETS_MIN, addMinutes, canMoveStatus, isOrderStatus } from "@/lib/orderStatus";
import { kyivNow } from "@/lib/kyivTime";
import s from "@/components/admin/admin.module.css";

// Колонки дошки = робочий потік замовлення (значення статусів — як у БД, див. lib/orderStatus).
// Кожне переміщення клієнт бачить на сайті (/order/…), у пуші та в Telegram-боті, якщо підписався.
const COLUMNS: { value: OrderStatus; label: string; accent: string }[] = [
  { value: "new", label: "Нові", accent: "#E0A24A" },
  { value: "confirmed", label: "В процесі", accent: "#4A9DE0" },
  { value: "ready", label: "Готово", accent: "#5BB85B" },
  { value: "done", label: "Видано", accent: "#6F9A8D" },
  { value: "canceled", label: "Скасовані", accent: "#8A8A8A" },
];
// «на котру буде готове»: швидкі кнопки від поточного часу (хвилини)
const READY_PRESETS = READY_PRESETS_MIN;
/** сьогоднішня дата (локальна) у форматі поля дати */
const today = () => new Date().toLocaleDateString("en-CA");
const plusMinutes = (min: number) => {
  const t = Math.min(23 * 60 + 59, kyivNow().minutes + min);
  return `${String(Math.floor(t / 60)).padStart(2, "0")}:${String(t % 60).padStart(2, "0")}`;
};

// Головна адмінки: дошка замовлень (перший таб; решта табів — в AdminShell).
export default function OrdersBoardPage() {
  const { orders, loading, refetch, hasTracking } = useDbOrders();
  // локальна копія для миттєвого drag&drop (оптимістично), синхронізується з БД
  const [local, setLocal] = useState<DbOrder[]>([]);
  const [dragId, setDragId] = useState<string | null>(null);
  const [overCol, setOverCol] = useState<OrderStatus | null>(null);
  const pending = useRef<Set<string>>(new Set());
  // телефон: колонки гортаються по одній, вкладка підсвічує видиму
  const boardRef = useRef<HTMLDivElement>(null);
  const [visibleCol, setVisibleCol] = useState(0);
  const onBoardScroll = () => {
    const el = boardRef.current;
    const step = el ? ((el.children[1] as HTMLElement | undefined)?.offsetLeft ?? el.clientWidth) : 0; // ширина колонки з проміжком
    if (el && step) setVisibleCol(Math.round(el.scrollLeft / step));
  };
  const showCol = (i: number) => {
    const el = boardRef.current;
    el?.scrollTo({ left: (el.children[i] as HTMLElement | undefined)?.offsetLeft ?? 0, behavior: "smooth" });
  };
  // фільтр за датою; дефолт — сьогодні (виставляємо на клієнті, щоб не ламати гідрацію)
  const [dateFilter, setDateFilter] = useState<string>("");
  // ?date=YYYY-MM-DD — перехід зі статистики за конкретний день
  useEffect(() => {
    const d = new URLSearchParams(window.location.search).get("date");
    setDateFilter(d === "all" ? "" : d && /^\d{4}-\d{2}-\d{2}$/.test(d) ? d : today());
  }, []);

  useEffect(() => { setLocal(orders); }, [orders]);

  const byCol = useMemo(() => {
    const map: Record<OrderStatus, DbOrder[]> = { new: [], confirmed: [], ready: [], done: [], canceled: [] };
    for (const o of local) {
      // фільтр за датою замовлення (локальна дата)
      if (dateFilter && new Date(o.createdAt).toLocaleDateString("en-CA") !== dateFilter) continue;
      map[o.status].push(o);
    }
    return map;
  }, [local, dateFilter]);

  // «В процесі» — спершу питаємо, на котру буде готове (вікно AcceptDialog)
  const [accepting, setAccepting] = useState<DbOrder | null>(null);

  const move = async (id: string, to: OrderStatus, readyTime?: string | null) => {
    const cur = local.find((o) => o.id === id);
    if (!cur || !canMoveStatus(cur.status, to)) return; // цикл іде лише вперед
    if (to === "confirmed" && hasTracking && readyTime === undefined) { setAccepting(cur); return; }
    setLocal((prev) => prev.map((o) => (o.id === id ? { ...o, status: to, ...(readyTime ? { readyTime } : {}) } : o)));
    // телефон: дошка одразу зсувається — ліворуч новий статус замовлення, праворуч наступний крок
    if (to !== "canceled" && window.matchMedia("(max-width: 700px)").matches) showCol(COLUMNS.findIndex((c) => c.value === to));
    pending.current.add(id);
    try {
      if (to === "confirmed" && hasTracking) await dbAcceptOrder(id, readyTime ?? null);
      else await dbSetOrderStatus(id, to);
    } catch {
      setLocal((prev) => prev.map((o) => (o.id === id ? cur : o))); // відкат
    } finally {
      pending.current.delete(id);
      if (pending.current.size === 0) refetch(); // підтягуємо з БД, коли всі переміщення завершені
    }
  };

  // зміна поля картки (час готовності / оплата): оптимістично, з відкатом
  const patch = async (id: string, next: Partial<DbOrder>, save: () => Promise<void>) => {
    const cur = local.find((o) => o.id === id);
    if (!cur) return;
    setLocal((prev) => prev.map((o) => (o.id === id ? { ...o, ...next } : o)));
    try { await save(); }
    catch { setLocal((prev) => prev.map((o) => (o.id === id ? cur : o))); }
  };
  const setReady = (id: string, time: string | null) => patch(id, { readyTime: time }, () => dbSetOrderReadyTime(id, time));
  const setPaid = (id: string, paid: boolean) => patch(id, { paid }, () => dbSetOrderPaid(id, paid));

  const onDrop = (to: OrderStatus) => {
    if (dragId) move(dragId, to);
    setDragId(null);
    setOverCol(null);
  };

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 16, height: "100%" }}>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <input type="date" className={s.input} value={dateFilter} onChange={(e) => setDateFilter(e.target.value)}
            style={{ width: "auto", padding: "7px 10px", fontSize: 12 }} title="Фільтр за датою замовлення" />
          {dateFilter && <button className={`${s.btn} ${s.btnGhost} ${s.btnSmall}`} onClick={() => setDateFilter("")}>Всі дати</button>}
          {dateFilter !== today() && <button className={`${s.btn} ${s.btnGhost} ${s.btnSmall}`} onClick={() => setDateFilter(today())}>Сьогодні</button>}
        </div>
      </div>

      <div className={s.boardTabs} role="tablist">
        {COLUMNS.map((col, i) => (
          <button key={col.value} type="button" role="tab" aria-selected={i === visibleCol || i === visibleCol + 1}
            className={`${s.boardTab} ${i === visibleCol || i === visibleCol + 1 ? s.boardTabActive : ""}`} onClick={() => showCol(i)}>
            <span style={{ width: 8, height: 8, borderRadius: 8, background: col.accent }} />
            {col.label} · {byCol[col.value].length}
          </button>
        ))}
      </div>

      <div ref={boardRef} className={s.board} onScroll={onBoardScroll}>
        {COLUMNS.map((col) => {
          const list = byCol[col.value];
          const isOver = overCol === col.value;
          return (
            <div key={col.value} className={s.boardCol}
              onDragOver={(e) => { e.preventDefault(); setOverCol(col.value); }}
              onDragLeave={(e) => { if (e.currentTarget === e.target) setOverCol(null); }}
              onDrop={() => onDrop(col.value)}
              style={{
                background: "var(--bg-card)", border: `1px solid ${isOver ? col.accent : "var(--border)"}`,
                borderRadius: 10, display: "flex", flexDirection: "column", minHeight: 200,
                transition: "border-color 0.15s", outline: isOver ? `2px solid ${col.accent}55` : "none",
              }}>
              <div style={{ padding: "12px 14px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", gap: 8 }}>
                <span style={{ width: 8, height: 8, borderRadius: 8, background: col.accent }} />
                <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 14, color: "var(--text-primary)" }}>{col.label}</span>
                <span className={s.hint} style={{ marginLeft: "auto", fontSize: 12 }}>{list.length}</span>
              </div>
              <div style={{ padding: 10, display: "flex", flexDirection: "column", gap: 10, flex: 1 }}>
                {loading && local.length === 0 ? (
                  <p className={s.hint} style={{ fontSize: 12, padding: 6 }}>Завантаження…</p>
                ) : list.length === 0 ? (
                  <p className={s.hint} style={{ fontSize: 12, padding: 6, opacity: 0.6 }}>Порожньо</p>
                ) : (
                  list.map((o) => (
                    <BoardCard key={o.id} order={o} accent={col.accent}
                      onDragStart={() => setDragId(o.id)} onDragEnd={() => { setDragId(null); setOverCol(null); }}
                      onNext={nextOf(o.status) ? () => move(o.id, nextOf(o.status)!) : undefined}
                      nextLabel={COLUMNS.find((c) => c.value === nextOf(o.status))?.label}
                      onCancel={o.status !== "canceled" && o.status !== "done" ? () => { if (confirm(`Скасувати замовлення — ${o.customerName}, ${o.total} грн?`)) move(o.id, "canceled"); } : undefined}
                      tracking={hasTracking} onReady={(t) => setReady(o.id, t)} onPaid={(v) => setPaid(o.id, v)} />
                  ))
                )}
              </div>
            </div>
          );
        })}
      </div>
      {accepting && (
        <AcceptDialog order={accepting} onClose={() => setAccepting(null)}
          onAccept={(t) => { const id = accepting.id; setAccepting(null); move(id, "confirmed", t); }} />
      )}
    </div>
  );
}

/** Вікно «Коли буде готове?» при переведенні в «В процесі». За замовчуванням — час, який обрав клієнт (якщо обрав). */
function AcceptDialog({ order, onAccept, onClose }: { order: DbOrder; onAccept: (time: string | null) => void; onClose: () => void }) {
  const [time, setTime] = useState(order.readyTime ?? order.scheduledTime ?? "");
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <div role="dialog" aria-modal="true" aria-label="Коли буде готове" onClick={onClose}
      style={{ position: "fixed", inset: 0, zIndex: 1000, background: "rgba(0,0,0,0.6)", display: "flex", alignItems: "center", justifyContent: "center", padding: 16 }}>
      <div onClick={(e) => e.stopPropagation()}
        style={{ width: "100%", maxWidth: 380, background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 12, padding: 18, display: "flex", flexDirection: "column", gap: 12 }}>
        <div>
          <p style={{ margin: 0, fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 16, color: "var(--text-primary)" }}>Коли буде готове?</p>
          <p className={s.hint} style={{ margin: "4px 0 0", fontSize: 12 }}>{order.customerName} · {order.total} грн. Клієнт побачить цей час у повідомленні.</p>
        </div>
        {order.scheduledTime && (
          <p style={{ margin: 0, fontSize: 12, color: "var(--accent)" }}>
            🕒 Клієнт просив {order.deliveryType === "delivery" ? "доставити" : "забрати"}: {orderScheduleLabel(order)}
          </p>
        )}
        <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap", fontSize: 12 }}>
          <span style={{ color: "var(--text-secondary)" }}>Готове о</span>
          <input type="time" className={`${s.input} ${s.readyInput}`} value={time} onChange={(e) => setTime(e.target.value)} aria-label="На котру буде готове" autoFocus />
          {/* кроки — від часу, який просив клієнт; якщо він часу не обирав — від «зараз» */}
          <span style={{ color: "var(--text-secondary)" }}>{order.scheduledTime ? `або ${order.scheduledTime} +` : "або через"}</span>
          {READY_PRESETS.map((m) => {
            const v = order.scheduledTime ? addMinutes(order.scheduledTime, m) : plusMinutes(m);
            return <button key={m} type="button" className={s.readyChip} data-on={time === v || undefined} onClick={() => setTime(v)} title={`Готове о ${v}`}>{m}</button>;
          })}
          <span style={{ color: "var(--text-secondary)" }}>хв</span>
        </div>
        <div style={{ display: "flex", gap: 8, flexWrap: "wrap", justifyContent: "flex-end" }}>
          <button type="button" className={`${s.btn} ${s.btnGhost} ${s.btnSmall}`} onClick={onClose}>Не зараз</button>
          <button type="button" className={`${s.btn} ${s.btnGhost} ${s.btnSmall}`} onClick={() => onAccept(null)}>Прийняти без часу</button>
          <button type="button" className={`${s.btn} ${s.btnSmall}`} disabled={!time} onClick={() => onAccept(time)}>Прийняти{time ? ` — о ${time}` : ""}</button>
        </div>
      </div>
    </div>
  );
}

const evTime = (iso: string) => new Date(iso).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const stLabel = (v: string | null) => (isOrderStatus(v) ? ORDER_STATUS_LABEL[v] : v ?? "—");
const evText = (e: OrderEvent) =>
  e.kind === "status" ? `${stLabel(e.from)} → ${stLabel(e.to)}`
    : e.kind === "ready_time" ? (e.to ? `Готове о ${e.to}` : "Час готовності прибрано")
      : e.to === "yes" ? "Оплачено" : "Знято «Оплачено»";
const evWho = (e: OrderEvent) => (e.source === "telegram" ? `${e.actor ?? "хтось"} · Telegram` : e.source === "site" ? `${e.actor ?? "акаунт"} · сайт` : "система");

/** Історія картки (відкривається маленькою «і» внизу картки): хто й коли що змінив. Вантажиться лише коли відкрили. */
function OrderHistory({ order }: { order: DbOrder }) {
  const [events, setEvents] = useState<OrderEvent[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    let alive = true;
    setFailed(false);
    dbOrderEvents(order.id).then((e) => { if (alive) setEvents(e); }).catch(() => { if (alive) setFailed(true); });
    return () => { alive = false; };
  }, [order.id, order.status, order.readyTime, order.paid]); // картка змінилась — історію перечитуємо
  return (
        <div className={s.historyList}>
          <div><span>{evTime(order.createdAt)}</span><span>Замовлення створено</span></div>
          {failed ? <div><span /><span>Не вдалося завантажити історію</span></div>
            : !events ? <div><span /><span>Завантаження…</span></div>
              : events.length === 0 ? <div><span /><span>Змін ще не було</span></div>
                : events.map((e, i) => (
                  <div key={i}><span>{evTime(e.at)}</span><span>{evText(e)} <em>{evWho(e)}</em></span></div>
                ))}
        </div>
  );
}

// стрілка веде робочим потоком лише вперед; скасувати — окремою кнопкою в картці (доки не видано)
const nextOf = (st: OrderStatus): OrderStatus | null => { const i = ORDER_FLOW.indexOf(st); return i >= 0 && i < ORDER_FLOW.length - 1 ? ORDER_FLOW[i + 1] : null; };

/** «Буде готове о»: швидкі кнопки від поточного часу або точний час; збереження — окремою кнопкою, щоб клієнту не летіло по повідомленню на кожну цифру. */
function ReadyTime({ value, onSave }: { value: string | null; onSave: (t: string | null) => void }) {
  const [draft, setDraft] = useState(value ?? "");
  useEffect(() => { setDraft(value ?? ""); }, [value]);
  const changed = draft !== (value ?? "");
  return (
    <div className={s.readyRow}>
      <span style={{ color: "var(--text-secondary)" }}>Готове о</span>
      <input type="time" className={`${s.input} ${s.readyInput}`} value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="На котру буде готове" />
      {changed
        ? <button type="button" className={s.readyChip} data-on onClick={() => onSave(draft || null)}>{draft ? "Повідомити" : "Прибрати"}</button>
        : !value && (
          <span className={s.readyChips} role="group" aria-label="Буде готове через, хвилин">
            <span style={{ color: "var(--text-secondary)" }}>через</span>
            {READY_PRESETS.map((m) => (
              <button key={m} type="button" className={s.readyChip} onClick={() => onSave(plusMinutes(m))} title={`Буде готове через ${m} хв`}>{m}</button>
            ))}
            <span style={{ color: "var(--text-secondary)" }}>хв</span>
          </span>
        )}
    </div>
  );
}

function BoardCard({ order, accent, onDragStart, onDragEnd, onNext, nextLabel, onCancel, tracking, onReady, onPaid }: {
  order: DbOrder; accent: string;
  onDragStart: () => void; onDragEnd: () => void;
  onNext?: () => void; nextLabel?: string;
  onCancel?: () => void;
  /** у БД є поля стеження (час готовності, оплата, Telegram) */
  tracking: boolean; onReady: (t: string | null) => void; onPaid: (v: boolean) => void;
}) {
  // час готовності має сенс, поки замовлення не готове
  const cooking = order.status === "new" || order.status === "confirmed";
  const time = new Date(order.createdAt).toLocaleString("uk-UA", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
  const qty = order.items.reduce((n, it) => n + it.quantity, 0);
  const [history, setHistory] = useState(false);
  return (
    <div draggable onDragStart={onDragStart} onDragEnd={onDragEnd} className={s.boardCard}
      style={{
        background: "var(--bg-elevated)", border: "1px solid var(--border)", borderLeft: `3px solid ${accent}`,
        borderRadius: 8, padding: "10px 12px", cursor: "grab", userSelect: "none",
        display: "flex", flexDirection: "column", gap: 6,
      }}>
      <div style={{ display: "flex", alignItems: "baseline", justifyContent: "space-between", gap: 8 }}>
        <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 14, color: "var(--text-primary)" }}>{order.customerName}</span>
        <span style={{ fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 14, color: accent }}>{order.total} грн</span>
      </div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 11, color: "var(--text-secondary)" }}>
        <a href={`tel:${order.phone}`} style={{ color: "var(--accent)" }}>{order.phone}</a>
        <span>· {order.deliveryType === "delivery" ? "🛵 Доставка" : "🏠 Самовивіз"}</span>
        <span>· {qty} шт</span>
      </div>
      {order.noCall && (
        <p style={{ fontSize: 11, margin: 0, fontWeight: 700, color: "var(--gold)" }}>📵 Не телефонувати — клієнт просить не дзвонити для підтвердження</p>
      )}
      {orderScheduleLabel(order) && (
        <p className={s.hint} style={{ fontSize: 11, margin: 0, color: order.scheduledTime ? "var(--accent)" : undefined }}>
          🕒 {order.deliveryType === "delivery" ? "Доставити" : "Забрати"}: {orderScheduleLabel(order)}
        </p>
      )}
      {order.address && <p className={s.hint} style={{ fontSize: 11, margin: 0 }}>📍 {order.address}</p>}
      {tracking && cooking && <ReadyTime value={order.readyTime} onSave={onReady} />}
      {tracking && !cooking && order.readyTime && <p className={s.hint} style={{ fontSize: 11, margin: 0 }}>Готове о {order.readyTime}</p>}
      {tracking && (
        <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
          <button type="button" className={s.readyChip} data-on={order.paid || undefined}
            aria-pressed={order.paid} onClick={() => onPaid(!order.paid)}>
            {order.paid ? "Оплачено" : "Не оплачено"}
          </button>
          {order.telegram && <span className={s.hint} style={{ fontSize: 11 }} title="Клієнт отримує статус у Telegram-боті">Стежить у Telegram</span>}
        </div>
      )}
      <details style={{ fontSize: 11 }}>
        <summary style={{ cursor: "pointer", color: "var(--text-secondary)" }}>Склад ({order.items.length})</summary>
        <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
          {order.items.map((it, i) => (
            <div key={i} style={{ display: "flex", justifyContent: "space-between", gap: 8, color: "var(--text-primary)" }}>
              <span>{it.name} ×{it.quantity}</span><span style={{ color: "var(--text-secondary)" }}>{it.price * it.quantity} грн</span>
            </div>
          ))}
          {order.comment && <p className={s.hint} style={{ fontSize: 11, marginTop: 4 }}>💬 {order.comment}</p>}
          {onCancel && (
            <button type="button" className={`${s.btn} ${s.btnDanger} ${s.btnSmall}`} style={{ alignSelf: "flex-start", marginTop: 6 }} onClick={onCancel}>
              Скасувати замовлення
            </button>
          )}
        </div>
      </details>
      <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8, marginTop: 2, flexWrap: "wrap" }}>
        <span className={s.hint} style={{ fontSize: 10, display: "inline-flex", alignItems: "center", gap: 6 }}>{time}
          <button type="button" className={s.historyBtn} aria-expanded={history} aria-label="Історія змін замовлення" title="Історія змін" onClick={() => setHistory((v) => !v)}>і</button>
        </span>
        <div style={{ display: "flex", gap: 6 }}>
          <button type="button" className={`${s.boardMoveBtn} ${s.boardMoveBtnNext}`} disabled={!onNext} onClick={onNext}
            aria-label={nextLabel ? `Перемістити: ${nextLabel}` : "Далі за статусом"}>
            {nextLabel && <span className={s.boardMoveLabel}>{nextLabel}</span>}›
          </button>
        </div>
      </div>
      {history && <OrderHistory order={order} />}
    </div>
  );
}
