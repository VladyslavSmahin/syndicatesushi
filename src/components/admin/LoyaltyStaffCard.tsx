"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { LOYALTY_STAFF_FACTOR } from "@/lib/loyalty";
import s from "@/components/admin/admin.module.css";

// Персонал у бонусній програмі: номери працівників. Доступу в адмінку це не дає —
// лише позначає, що для цього номера пороги рівнів на 50% вищі (персонал бере зі знижкою).

interface Row { id: string; phone: string; phone_norm: string | null; name: string | null; created_at: string }

export default function LoyaltyStaffCard() {
  const supabase = useMemo(() => createClient(), []);
  const [rows, setRows] = useState<Row[] | null>(null);
  const [phone, setPhone] = useState("");
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    const { data, error } = await supabase.from("loyalty_staff").select("id, phone, phone_norm, name, created_at").order("created_at");
    if (error) setError(error.message); else setRows((data ?? []) as Row[]);
  }, [supabase]);
  useEffect(() => { load(); }, [load]);

  const add = async (e: React.FormEvent) => {
    e.preventDefault();
    setError("");
    if (phone.replace(/\D/g, "").length < 9) { setError("Вкажіть номер телефону повністю"); return; }
    const { error } = await supabase.from("loyalty_staff").insert({ phone: phone.trim(), name: name.trim() || null });
    if (error) { setError(error.code === "23505" ? "Цей номер уже в списку" : error.message); return; }
    setPhone(""); setName(""); load();
  };
  const remove = async (id: string) => {
    const { error } = await supabase.from("loyalty_staff").delete().eq("id", id);
    if (error) setError(error.message); else load();
  };

  return (
    <div className={s.card}>
      <div className={s.cardHead}><div className={s.cardTitle}>Персонал у бонусній програмі{rows ? ` (${rows.length})` : ""}</div></div>
      <div style={{ padding: "14px 16px", display: "flex", flexDirection: "column", gap: 12 }}>
        <p className={s.hint} style={{ margin: 0 }}>
          Працівник замовляє на сайті як звичайний клієнт. Додайте його номер — і пороги рівнів для нього стануть на {Math.round((LOYALTY_STAFF_FACTOR - 1) * 100)}% вищими.
          Доступу в адмінку це не дає.
        </p>
        <form onSubmit={add} className={s.formRow}>
          <div className={s.field} style={{ flex: "1 1 150px" }}>
            <span className={s.fieldLabel}>Телефон</span>
            <input className={s.input} type="tel" inputMode="tel" placeholder="093 123 45 67" value={phone} onChange={(e) => { setPhone(e.target.value); setError(""); }} />
          </div>
          <div className={s.field} style={{ flex: "1 1 150px" }}>
            <span className={s.fieldLabel}>Ім’я</span>
            <input className={s.input} placeholder="Лера" maxLength={100} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <button className={s.btn} type="submit" disabled={!phone.trim()}>Додати</button>
        </form>
        {error && <p className={s.error} style={{ margin: 0 }}>{error}</p>}
        {rows === null ? <p className={s.hint} style={{ margin: 0 }}>Завантаження…</p>
          : rows.length === 0 ? <p className={s.hint} style={{ margin: 0 }}>Поки що нікого не додано.</p>
          : (
            <div style={{ display: "flex", flexDirection: "column" }}>
              {rows.map((r) => (
                <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 0", borderTop: "1px solid var(--border)" }}>
                  <span style={{ flex: 1, minWidth: 0, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                    <b>{r.name || "Без імені"}</b> <span style={{ color: "var(--text-secondary)" }}>{r.phone}</span>
                  </span>
                  <button className={`${s.btn} ${s.btnDanger} ${s.btnSmall}`} onClick={() => remove(r.id)}>Прибрати</button>
                </div>
              ))}
            </div>
          )}
      </div>
    </div>
  );
}
