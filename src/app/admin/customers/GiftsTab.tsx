"use client";

import { useMemo, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { rewardReason, type LoyaltyReward, type LoyaltyState } from "@/lib/loyalty";
import { giftTitle } from "@/features/admin/loyaltyGifts";
import s from "@/components/admin/admin.module.css";

// Вкладка «Подарунки»: клієнти, яким за бонусною програмою вже щось належить і ще не видано.
// Видали подарунок — натиснули «Видано», рядок зникає. Запис лишається в loyalty_rewards (хто й коли видав).

export interface GiftClient { key: string; name: string; phone: string; state: LoyaltyState; pending: LoyaltyReward[] }

const money = (n: number) => `${Math.round(n).toLocaleString("uk-UA")} грн`;

export default function GiftsTab({ clients, onGiven, onOpen }: {
  clients: GiftClient[];
  onGiven: (phoneNorm: string, key: string) => void;
  onOpen: (key: string) => void;
}) {
  const supabase = useMemo(() => createClient(), []);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");

  const give = async (c: GiftClient, r: LoyaltyReward) => {
    const title = giftTitle(r);
    if (!window.confirm(`${c.name}: видано «${title}»?`)) return;
    setBusy(c.key + r.key); setError("");
    const { error } = await supabase.from("loyalty_rewards")
      .upsert({ phone_norm: c.key, key: r.key, title, given_at: new Date().toISOString() }, { onConflict: "phone_norm,key" });
    setBusy(null);
    if (error) setError(`Не збережено: ${error.message}`); else onGiven(c.key, r.key);
  };

  if (!clients.length) return <p className={s.hint} style={{ padding: 14, margin: 0 }}>Зараз нікому нічого не належить — усе видано.</p>;

  return (
    <div style={{ display: "flex", flexDirection: "column" }}>
      {error && <p className={s.error} style={{ margin: 0, padding: "10px 12px" }}>{error}</p>}
      {clients.map((c) => (
        <div key={c.key} style={{ padding: "10px 12px", borderTop: "1px solid var(--border)", display: "flex", flexDirection: "column", gap: 6 }}>
          <button type="button" onClick={() => onOpen(c.key)}
            style={{ display: "flex", alignItems: "baseline", gap: 8, flexWrap: "wrap", padding: 0, background: "none", border: "none", cursor: "pointer", textAlign: "left", color: "inherit", font: "inherit" }}>
            <b style={{ fontFamily: "var(--font-display)", fontSize: 15 }}>{c.name}</b>
            {c.state.staff && <span className={`${s.pill} ${s.pillOff}`}>персонал</span>}
            <span style={{ fontSize: 13, color: "var(--text-secondary)" }}>{c.phone} · видано на {money(c.state.sum)}</span>
          </button>
          {c.pending.map((r) => (
            <div key={r.key} style={{ display: "flex", alignItems: "center", gap: 10 }}>
              <span style={{ flex: 1, minWidth: 0, fontSize: 14, lineHeight: 1.35 }}>
                🎁 <b>{giftTitle(r)}</b> <span style={{ color: "var(--text-secondary)" }}>— {rewardReason(r)}</span>
              </span>
              <button className={`${s.btn} ${s.btnSmall}`} disabled={busy === c.key + r.key} onClick={() => give(c, r)}>
                {busy === c.key + r.key ? "…" : "Видано"}
              </button>
            </div>
          ))}
        </div>
      ))}
    </div>
  );
}
