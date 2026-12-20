"use client";

import { useEffect, useRef, useState } from "react";
import { useStaffRole } from "@/features/account";
import { SEASONS, SEASON_DATES, SEASON_LABEL, currentSeason, previewSeason, seasonByDate, type Season } from "@/lib/season";

type Choice = Season | "off" | "auto";

/**
 * Перегляд сезонних тем — лише для admin: кнопка-іконка в шапці з маленьким меню. Нічого не зберігає і не змінює
 * сайт для відвідувачів: тема міняється тільки в цій вкладці й повертається до «за датою» після оновлення сторінки.
 */
export default function SeasonPreview({ className }: { className?: string }) {
  const role = useStaffRole();
  const [value, setValue] = useState<Choice>("auto");
  const [auto, setAuto] = useState<Season | null>(null);
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const byDate = seasonByDate();
    const current = currentSeason();
    setAuto(byDate);
    if (current !== byDate) setValue(current ?? "off"); // відкрито з ?season=…
  }, []);
  useEffect(() => {
    if (!open) return;
    const out = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", out);
    document.addEventListener("keydown", esc);
    return () => { document.removeEventListener("pointerdown", out); document.removeEventListener("keydown", esc); };
  }, [open]);
  if (role !== "admin") return null;

  const options: { v: Choice; label: string; hint?: string }[] = [
    { v: "auto", label: `За датою · ${auto ? SEASON_LABEL[auto] : "без теми"}` },
    ...SEASONS.map((s) => ({ v: s as Choice, label: SEASON_LABEL[s], hint: SEASON_DATES[s] })),
    { v: "off", label: "Без теми" },
  ];
  const pick = (v: Choice) => {
    setValue(v);
    setOpen(false);
    if (v === "auto") previewSeason(auto);
    else if (v === "off") previewSeason(null);
    else previewSeason(v);
  };

  return (
    <div ref={box} className={`season-preview${className ? ` ${className}` : ""}`}>
      <button type="button" className="hdr-btn theme-btn" aria-haspopup="menu" aria-expanded={open}
        aria-label="Перегляд сезонної теми" title="Перегляд сезонної теми — бачите лише ви" onClick={() => setOpen((o) => !o)}>
        <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
          <path d="M12 2.5v19M3.8 7.25l16.4 9.5M20.2 7.25 3.8 16.75M9.6 4.4 12 6.6l2.4-2.2M9.6 19.6 12 17.4l2.4 2.2M4.2 11.2l3.1-.9-.8-3.1M19.8 12.8l-3.1.9.8 3.1M19.8 11.2l-3.1-.9.8-3.1M4.2 12.8l3.1.9-.8 3.1" />
        </svg>
      </button>
      {open && (
        <div className="season-menu" role="menu" aria-label="Сезонна тема">
          <div className="season-menu-note">Перегляд теми · бачите лише ви</div>
          {options.map((o) => (
            <button key={o.v} type="button" role="menuitemradio" aria-checked={value === o.v} className="season-menu-item" onClick={() => pick(o.v)}>
              {o.label}
              {o.hint && <small>{o.hint}</small>}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
