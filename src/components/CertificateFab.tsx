"use client";

import { useCallback, useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import {
  CERTS_CHANGED_EVENT, CERT_OPEN_EVENT, fetchActiveCertificates, giftCertificate, useIsSignedIn, type MyCertificate,
} from "@/features/account";
import { formatPhone, isPhoneValid } from "@/lib/phone";
import { Icon } from "./icons";

/** Які сертифікати клієнт уже «розпакував» (відкривав вікно) — у цьому браузері. */
const SEEN_KEY = "ss_cert_seen";
const readSeen = (): string[] => {
  try { const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? "[]"); return Array.isArray(v) ? v.filter((x) => typeof x === "string") : []; } catch { return []; }
};

const GIFT_ERRORS: Record<string, string> = {
  bad_phone: "Перевірте номер: потрібен український мобільний, наприклад 093 123 45 67.",
  self: "Це ваш номер. Вкажіть номер людини, якій даруєте.",
  not_found: "Клієнта з таким номером на сайті ще немає. Попросіть його зареєструватися й вказати цей номер у профілі — тоді зможете подарувати.",
  not_yours: "Цей сертифікат уже використано або передано. Оновіть сторінку.",
  rate_limited: "Забагато спроб. Спробуйте ще раз за кілька хвилин.",
  auth: "Увійдіть в акаунт, щоб подарувати сертифікат.",
  network: "Немає звʼязку. Перевірте інтернет і спробуйте ще раз.",
};

type Step = "main" | "use" | "gift" | "confirm" | "done";

/** Плаваючий конверт справа (над «Обраним»): у клієнта є активний сертифікат. Червона крапка — ще не відкривав.
 *  Тап — вікно: використати (як) або подарувати зареєстрованому клієнту за номером телефону. */
export default function CertificateFab() {
  const pathname = usePathname() ?? "";
  const signedIn = useIsSignedIn();
  const [certs, setCerts] = useState<MyCertificate[]>([]);
  const [seen, setSeen] = useState<string[]>([]);
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<Step>("main");
  const [certId, setCertId] = useState<string | null>(null);
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const load = useCallback(() => {
    if (!signedIn) { setCerts([]); return; }
    fetchActiveCertificates().then(setCerts).catch(() => {});
  }, [signedIn]);
  useEffect(() => { setSeen(readSeen()); }, []);
  useEffect(() => { load(); }, [load, pathname]);

  const show = useCallback((id?: string) => {
    setStep("main"); setErr(null); setPhone(""); setCertId(id ?? null); setOpen(true);
  }, []);
  // картка сертифіката в кабінеті відкриває це саме вікно
  useEffect(() => {
    const onOpen = (e: Event) => show((e as CustomEvent<string>).detail);
    window.addEventListener(CERT_OPEN_EVENT, onOpen);
    return () => window.removeEventListener(CERT_OPEN_EVENT, onOpen);
  }, [show]);

  // відкрили вікно — сертифікати «розпаковано», крапка зникає
  useEffect(() => {
    if (!open || !certs.length) return;
    const next = [...new Set([...readSeen(), ...certs.map((c) => c.id)])].slice(-50);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(next)); } catch { /* приватний режим */ }
    setSeen(next);
  }, [open, certs]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (/^\/(admin|auth)/.test(pathname)) return null;
  const cert = certs.find((c) => c.id === certId) ?? certs[0];
  if (!cert && !(open && step === "done")) return null;

  const fresh = certs.some((c) => !seen.includes(c.id));
  const n = certs.length;
  const close = () => setOpen(false);

  const gift = async () => {
    if (!cert || busy) return;
    setBusy(true); setErr(null);
    const e = await giftCertificate(cert.id, phone);
    setBusy(false);
    if (e) { setErr(GIFT_ERRORS[e] ?? "Не вдалося подарувати. Спробуйте ще раз трохи згодом."); setStep("gift"); return; }
    setStep("done");
    load();
    window.dispatchEvent(new Event(CERTS_CHANGED_EVENT));
  };

  return (
    <>
      {cert && (
        <button type="button" className={`cert-fab fade-in${fresh ? " new" : ""}`} onClick={() => show()}
          aria-label={fresh ? "У вас новий сертифікат" : "Ваш сертифікат"} title="Сертифікат">
          <svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <rect x="3" y="5.5" width="18" height="13" rx="2" />
            <path d="M3.5 7l8.5 6.5L20.5 7" />
          </svg>
          {fresh && <span className="cert-fab-dot" aria-hidden />}
        </button>
      )}

      {open && (
        <div className="cert-overlay" onClick={close}>
          <div className="cert-sheet" role="dialog" aria-modal="true" aria-labelledby="cert-title" onClick={(e) => e.stopPropagation()}>
            <button type="button" className="cert-x" onClick={close} aria-label="Закрити"><Icon.Close width="16" height="16" /></button>

            {step === "main" && cert && (
              <>
                <h2 id="cert-title" className="cert-title">{cert.gifted ? "Вам подарували сертифікат" : "У вас є сертифікат"}</h2>
                <div className="cert-ticket">
                  <b>−{cert.amount} грн</b>
                  <span>на замовлення від {cert.minOrder} грн{n > 1 ? ` · усього сертифікатів: ${n}` : ""}</span>
                </div>
                <p className="cert-text">Використайте його самі або подаруйте комусь із друзів.</p>
                <div className="cert-actions">
                  <button type="button" className="btn-primary" onClick={() => setStep("use")}>Використати</button>
                  <button type="button" className="btn-secondary" onClick={() => { setErr(null); setStep("gift"); }}>Подарувати</button>
                </div>
              </>
            )}

            {step === "use" && cert && (
              <>
                <h2 id="cert-title" className="cert-title">Як використати</h2>
                <p className="cert-text">
                  Додайте в кошик страв на <b>{cert.minOrder} грн</b> або більше. Під час оформлення натисніть <b>«Сертифікат −{cert.amount} грн»</b> — сума зменшиться.
                </p>
                <p className="cert-text">Один сертифікат діє на одне замовлення і не поєднується з промокодом.</p>
                <div className="cert-actions">
                  {pathname === "/"
                    ? <button type="button" className="btn-primary" onClick={close}>До меню</button>
                    : <a className="btn-primary" href="/" style={{ display: "flex", alignItems: "center", justifyContent: "center", textDecoration: "none" }}>До меню</a>}
                  <button type="button" className="btn-secondary" onClick={() => setStep("main")}>Назад</button>
                </div>
              </>
            )}

            {step === "gift" && cert && (
              <form onSubmit={(e) => { e.preventDefault(); if (!isPhoneValid(phone)) { setErr(GIFT_ERRORS.bad_phone); return; } setErr(null); setStep("confirm"); }}
                style={{ display: "contents" }}>
                <h2 id="cert-title" className="cert-title">Подарувати сертифікат</h2>
                <p className="cert-text">Вкажіть номер телефону людини. Вона має бути зареєстрована на сайті з цим номером у профілі.</p>
                <input className="cert-input" type="tel" inputMode="tel" autoComplete="off" autoFocus placeholder="093 123 45 67" aria-label="Номер телефону отримувача"
                  value={phone} onChange={(e) => { setPhone(e.target.value); setErr(null); }} />
                {err && <p className="cert-err" role="alert">{err}</p>}
                <div className="cert-actions">
                  <button type="submit" className="btn-primary">Далі</button>
                  <button type="button" className="btn-secondary" onClick={() => setStep("main")}>Назад</button>
                </div>
              </form>
            )}

            {step === "confirm" && cert && (
              <>
                <h2 id="cert-title" className="cert-title">Подарувати на {formatPhone(phone)}?</h2>
                <p className="cert-text">Сертифікат на <b>{cert.amount} грн</b> перейде клієнту з цим номером і зникне з вашого профілю. Забрати подарунок назад не вийде.</p>
                <div className="cert-actions">
                  <button type="button" className="btn-primary" disabled={busy} onClick={gift}>{busy ? "Даруємо…" : "Подарувати"}</button>
                  <button type="button" className="btn-secondary" disabled={busy} onClick={() => setStep("gift")}>Змінити номер</button>
                </div>
              </>
            )}

            {step === "done" && (
              <>
                <h2 id="cert-title" className="cert-title">Сертифікат подаровано</h2>
                <p className="cert-text">Отримувач побачить конверт із сертифікатом, щойно зайде на сайт у свій акаунт.</p>
                <div className="cert-actions">
                  <button type="button" className="btn-primary" onClick={close}>Готово</button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </>
  );
}
