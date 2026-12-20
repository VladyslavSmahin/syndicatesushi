"use client";

import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { currentSeason, previewSeason, seasonByDate, type Season } from "@/lib/season";
import SeasonNewYear from "./SeasonNewYear";
import SeasonDecor from "./SeasonDecor";

/**
 * Сезонний декор на всіх сторінках сайту (новорічна тема — SeasonNewYear, решта — SeasonDecor) (стоїть у кореневому layout). Не показується в адмінці й на сторінці 404
 * (там власна піксельна хуртовина). Сезон визначає скрипт у <head> (lib/season) — тут лише читаємо його після монтування.
 */
export default function SeasonLayer() {
  const pathname = usePathname();
  const admin = pathname.startsWith("/admin");
  const wasAdmin = useRef(admin);
  const [season, setSeason] = useState<Season | null>(null);
  const [skip, setSkip] = useState(false);
  useEffect(() => {
    const read = () => setSeason(currentSeason());
    read();
    window.addEventListener("ss-season", read); // admin перемкнув перегляд теми в шапці
    return () => window.removeEventListener("ss-season", read);
  }, []);
  useEffect(() => {
    // скрипт у <head> в адмінці сезон не ставить: якщо на сайт перейшли з адмінки без перезавантаження — ставимо за датою
    if (wasAdmin.current && !admin && !currentSeason()) previewSeason(seasonByDate());
    wasAdmin.current = admin;
    setSkip(!!document.querySelector(".nf404"));
  }, [pathname, admin]);
  // key — на кожній сторінці шапка своя (висота, панель категорій): розкладаємо декор заново
  if (!season || admin || skip) return null;
  return season === "newyear" ? <SeasonNewYear key={pathname} /> : <SeasonDecor key={`${season}:${pathname}`} season={season} />;
}
