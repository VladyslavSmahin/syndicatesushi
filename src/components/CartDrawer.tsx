"use client";

import { useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import Link from "next/link";
import { Icon } from "./icons";
import { ASSET_ICONS } from "@/data/site";
import { useCart, type PriceChange, MAX_QTY } from "@/features/cart/CartContext";
import { usePublicCatalog, useOrderableProducts, useGloss, useContacts } from "@/features/publicData";
import PickupPicker from "./PickupPicker";
import { dayOptions, firstPickupDay, isPickupStillValid, weekdayLabel } from "@/lib/kyivTime";
import type { Product, CartItem } from "@/lib/types";
import { useScrollLock } from "@/lib/scrollLock";
import ThumbImg from "./ThumbImg";
import { formatPhone, isPhoneValid, phoneDigits } from "@/lib/phone";
import { telegramTrackUrl } from "@/lib/orderStatus";
import { rememberOrder } from "@/components/ActiveOrderChip";
import { useCustomerProfile, updateCustomerPhone, useIsSignedIn, fetchActiveCertificates, signUpCustomer, type MyCertificate } from "@/features/account";
import { EMAIL_RE, MIN_PASSWORD, signUpErrorText } from "./AuthForm";
import PasswordInput from "./PasswordInput";
import { readRef, clearRef } from "@/lib/referral";

const EXTRAS_CATEGORY = "додатково";
// категорії, до яких дають палички (безкоштовно)
const CUTLERY_CATEGORIES = ["сети", "роли", "hot/wok", "боули"];
const CUTLERY_MAX = 6;

const qtyBtn: CSSProperties = {
  width: 32, height: 32, background: "transparent", border: "none", color: "var(--text-primary)",
  cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center",
};

type Step = "cart" | "checkout" | "done";
type Delivery = "delivery" | "pickup";

// ліміти довжини полів — ті самі, що перевіряє /api/order
const MAX_NAME = 100;
const MAX_PHONE = 30;
const MAX_ADDRESS = 300;
const MAX_COMMENT = 1000;
const MAX_PROMO = 50;

const PICKUP_RESET_MSG = "Обраний час уже минув — оберіть, будь ласка, новий.";
const GENERIC_ERROR = "Не вдалося надіслати замовлення. Спробуйте ще раз або зателефонуйте нам.";

/** Код помилки /api/order → зрозуміле повідомлення для клієнта. */
function orderErrorText(code: string | undefined, status: number): string {
  if (status === 429 || code === "rate_limited") return "Забагато спроб поспіль. Зачекайте хвилину й спробуйте ще раз.";
  switch (code) {
    case "missing_fields": return "Заповніть ім'я й телефон та перевірте, що в кошику є товари.";
    case "field_too_long": return "Задовгий текст в одному з полів (ім'я, телефон, адреса чи коментар). Скоротіть, будь ласка.";
    case "invalid_qty": return `Некоректна кількість товару: від 1 до ${MAX_QTY} шт однієї позиції.`;
    case "too_many_items": return "Забагато різних позицій в одному замовленні. Розбийте його на кілька або зателефонуйте нам.";
    case "item_unavailable": return "Деякі товари вже недоступні — ми прибрали їх з кошика. Перевірте замовлення й підтвердіть ще раз.";
    case "phone_invalid": return "Перевірте номер телефону: 10 цифр, наприклад 093 728 42 98.";
    case "consent_required": return "Підтвердіть згоду на обробку персональних даних.";
    case "address_required": return "Вкажіть адресу доставки.";
    case "pickup_date_invalid": return "Обраний день уже недоступний — оберіть, будь ласка, інший.";
    case "pickup_time_passed": return PICKUP_RESET_MSG;
    case "pickup_time_invalid": return "Обраний час поза годинами роботи — оберіть, будь ласка, інший.";
    case "save_failed": return "Не вдалося зберегти замовлення. Спробуйте ще раз або зателефонуйте нам.";
    case "bad_json": case "bad_fields": case "bad_items": case "bad_delivery":
      return "Не вдалося обробити замовлення. Оновіть сторінку й спробуйте ще раз.";
    default: return GENERIC_ERROR;
  }
}

export default function CartDrawer({ isOpen, onClose }: { isOpen: boolean; onClose: () => void }) {
  const { items, total, changeQty, remove, clear, add, syncCatalog, removeUnavailable, removedNotice, dismissRemovedNotice, priceChanges, dismissPriceChanges } = useCart();
  const catalog = usePublicCatalog();
  const contacts = useContacts();
  // звіряємо кошик (localStorage) з актуальним каталогом: ціни, назви, зниклі товари
  // звіряємо з усім, що можна замовити (меню + приховані товари з банерів), інакше товар із банера зникав би з кошика
  const orderable = useOrderableProducts();
  useEffect(() => { syncCatalog(orderable); }, [orderable, syncCatalog]);
  const extras = useMemo(
    () => catalog.filter((p) => p.category === EXTRAS_CATEGORY).sort((a, b) => a.price - b.price),
    [catalog]
  );
  const [step, setStep] = useState<Step>("cart");
  // категорія товару за id — щоб зрозуміти, чи потрібні прибори
  const catById = useMemo(() => new Map(catalog.map((p) => [p.id, p.category] as const)), [catalog]);

  const [delivery, setDelivery] = useState<Delivery>("delivery");
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [comment, setComment] = useState("");
  const [commentOpen, setCommentOpen] = useState(true);
  // залогінений клієнт — ім'я з профілю (лише в порожнє поле), номер із профілю — завжди
  // (один раз при завантаженні профілю: він головніший за номер, що лишився в полі з минулого замовлення)
  const profile = useCustomerProfile(isOpen);
  // гість (точно без входу, не «ще перевіряємо») — показуємо запрошення створити акаунт
  const signedIn = useIsSignedIn();
  // Гостю при «Підтвердити» — маленьке вікно: «Бонуси для своїх — створити акаунт на ці дані?».
  // Так → лише пошта й пароль (ім'я й телефон — із замовлення), акаунт → далі замовлення.
  // Ні → замовлення одразу; у цій сесії більше не питаємо.
  const [accOffer, setAccOffer] = useState<"closed" | "ask" | "form">("closed");
  const [accEmail, setAccEmail] = useState("");
  const [accPassword, setAccPassword] = useState("");
  const [accBusy, setAccBusy] = useState(false);
  const [accError, setAccError] = useState("");
  // створений під час оформлення акаунт — для тексту на екрані «Дякуємо»
  const [accCreated, setAccCreated] = useState<{ email: string; needsConfirmation: boolean } | null>(null);
  const [offerDeclined, setOfferDeclined] = useState(() => {
    try { return sessionStorage.getItem("ss_acc_promo_hidden") === "1"; } catch { return false; }
  });
  const declineOffer = () => {
    setOfferDeclined(true);
    try { sessionStorage.setItem("ss_acc_promo_hidden", "1"); } catch { /* ignore */ }
  };
  // «Не телефонуйте мені для підтвердження замовлення»
  const [noCall, setNoCall] = useState(false);
  const [doneNoCall, setDoneNoCall] = useState(false);
  // стеження за щойно оформленим замовленням: токен посилання й чи статуси вже йдуть у Telegram
  const [doneTrack, setDoneTrack] = useState<{ token: string; telegram: boolean } | null>(null);
  const phoneFromProfile = useRef<string | null>(null);
  useEffect(() => {
    if (!profile) return;
    if (profile.name) setName((v) => v || profile.name!.slice(0, MAX_NAME));
    if (profile.phone && phoneFromProfile.current !== profile.id) {
      phoneFromProfile.current = profile.id;
      setPhone(formatPhone(profile.phone));
    }
  }, [profile]);
  // клієнт змінив номер відносно профілю — питаємо, чи оновити його в профілі (null — ще не відповів)
  const [savePhoneToProfile, setSavePhoneToProfile] = useState<boolean | null>(null);
  const profileDigits = profile?.phone ? phoneDigits(profile.phone) : "";
  const phoneDiffers = !!profileDigits && isPhoneValid(phone) && phoneDigits(phone) !== profileDigits;
  // на коли (і доставка, і самовивіз): дата (за замовчуванням — найближчий день зі слотами,
  // за київським часом) і час ("" = якнайшвидше / по готовності)
  const [pickupDate, setPickupDate] = useState(() => firstPickupDay(contacts.hours));
  const [pickupTime, setPickupTime] = useState("");
  const [pickupChosen, setPickupChosen] = useState(false); // клієнт сам обирав день/час у пікері
  const [pickupMsg, setPickupMsg] = useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  // сума з сервера після успішного замовлення (якщо відрізняється від показаної)
  const [serverTotal, setServerTotal] = useState<number | null>(null);
  const [promo, setPromo] = useState("");
  // застосований промокод (підтверджений сервером) + повідомлення/стан перевірки
  // referral — код запрошення друга (імʼя того, хто запросив), а не звичайний промокод
  // minTotal — знижка діє лише від цієї суми (код друга: від 1500 грн)
  const [promoInfo, setPromoInfo] = useState<{ code: string; discountType: "percent" | "fixed"; value: number; referral?: string | null; minTotal?: number } | null>(null);
  // сертифікат «Приведи друга» залогіненого клієнта (100 грн на замовлення від 1000 грн): є — пропонуємо увімкнути
  const [cert, setCert] = useState<MyCertificate | null>(null);
  const [useCert, setUseCert] = useState(false);
  const [promoMsg, setPromoMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [promoChecking, setPromoChecking] = useState(false);
  const [promoOpen, setPromoOpen] = useState(false); // поле промокоду згорнуте за замовчуванням
  // палички: null = клієнт ще не обрав кількість (тоді перед оформленням питаємо, чи точно 0)
  const [cutlery, setCutlery] = useState<number | null>(null);
  const [cutleryTraining, setCutleryTraining] = useState(0); // скільки з них навчальних
  const [cutleryAsk, setCutleryAsk] = useState(false); // показане питання «точно без паличок?»
  const [consent, setConsent] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");

  /** Перевіряє, чи обраний день/час самовивозу ще актуальні (час іде, поки кошик відкритий
   *  чи вкладка висить у фоні). Якщо ні — скидає на найближчий день «по готовності».
   *  Повертає true, якщо довелося скинути. */
  const revalidatePickup = (): boolean => {
    if (isPickupStillValid(pickupDate, pickupTime, contacts.hours)) return false;
    setPickupDate(firstPickupDay(contacts.hours));
    setPickupTime("");
    // скидання дефолтного значення — тихо; обраного клієнтом — з проханням обрати знову
    if (pickupChosen) setPickupMsg(PICKUP_RESET_MSG);
    setPickupChosen(false);
    return true;
  };

  useScrollLock(isOpen);
  useEffect(() => {
    if (!isOpen) {
      setStep("cart"); // скидаємо крок при закритті (щоб «Готово» не залипало)
      setServerTotal(null);
      return;
    }
    revalidatePickup(); // кошик могли відкрити через години/дні після попереднього вибору
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  // прийшли за посиланням друга — на оформленні код підставляється сам (сервер перевірить, чи це перше замовлення).
  // Хук — до «if (!isOpen) return null» (порядок хуків не має залежати від того, чи відкритий кошик);
  // applyPromo оголошено нижче, тому кличемо через ref.
  useEffect(() => {
    if (!isOpen || step !== "checkout" || promo.trim() || promoInfo) return;
    const ref = readRef();
    if (!ref) return;
    setPromo(ref); // поле не розгортаємо: застосований код видно в заголовку «🎁 Код друга»
    applyPromoRef.current?.(ref);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step, isOpen]);
  const applyPromoRef = useRef<((code?: string) => Promise<void>) | null>(null);

  // на оформленні — підтягуємо активний сертифікат (лише для залогіненого)
  useEffect(() => {
    if (!isOpen || step !== "checkout" || !signedIn) return;
    let alive = true;
    fetchActiveCertificates().then((c) => { if (alive) setCert(c[0] ?? null); }).catch(() => {});
    return () => { alive = false; };
  }, [isOpen, step, signedIn]);

  if (!isOpen) return null;

  // знижка рахується наживо з поточної суми (працює при зміні кількості)
  const promoBelowMin = !!promoInfo?.minTotal && total < promoInfo.minTotal;
  const certOk = !!cert && !promoInfo && total >= cert.minOrder;
  const discount = promoInfo
    ? (promoBelowMin ? 0 : Math.min(total, promoInfo.discountType === "percent" ? Math.round((total * promoInfo.value) / 100) : promoInfo.value))
    : useCert && certOk ? Math.min(total, cert!.amount) : 0;
  // вартість доставки рахується менеджером окремо (від 100 грн, залежно від відстані)
  const payable = Math.max(0, total - discount);

  // зміна поля промокоду — скидаємо застосований код і повідомлення
  const onPromoChange = (v: string) => {
    setPromo(v);
    if (promoInfo) setPromoInfo(null);
    if (promoMsg) setPromoMsg(null);
  };

  // перевірка промокоду на сервері (без створення замовлення)
  const applyPromo = async (codeArg?: string) => {
    const code = (codeArg ?? promo).trim();
    if (!code || promoChecking) return;
    setPromoChecking(true);
    setPromoMsg(null);
    try {
      const res = await fetch("/api/promo/check", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, subtotal: total, phone: isPhoneValid(phone) ? phone : undefined }),
      });
      const j = await res.json();
      if (res.status === 429) { setPromoMsg({ ok: false, text: "Забагато спроб, зачекайте хвилину." }); return; }
      if (j.valid) {
        const referral = j.referral ? (j.referral.name ?? "друга") : null;
        const minTotal = typeof j.minTotal === "number" ? j.minTotal : undefined;
        setPromoInfo({ code, discountType: j.discountType, value: j.value, referral, minTotal });
        setUseCert(false); // промокод і сертифікат разом не діють
        setPromoMsg({ ok: true, text: referral
          ? `Код друга (${referral}): −${j.value}% на перше замовлення від ${minTotal ?? 0} грн`
          : `Промокод застосовано: −${j.discount} грн` });
      } else {
        setPromoInfo(null);
        setPromoMsg({ ok: false, text: j.reason === "not_first" ? "Код друга діє лише на перше замовлення." : j.reason === "self" ? "Це ваш власний код — поділіться ним із друзями." : "Промокод неактуальний." });
        if (j.reason && codeArg) clearRef();
      }
    } catch {
      setPromoMsg({ ok: false, text: "Не вдалося перевірити промокод." });
    } finally {
      setPromoChecking(false);
    }
  };

  applyPromoRef.current = applyPromo;

  const needsCutlery = items.some((i) => CUTLERY_CATEGORIES.includes(catById.get(i.id) ?? ""));
  const cutleryQty = cutlery ?? 0;
  const pickCutlery = (n: number) => { setCutlery(n); setCutleryTraining((t) => Math.min(t, n)); setCutleryAsk(false); };
  const goCheckout = () => {
    setCutleryAsk(false);
    setStep("checkout");
  };
  // кількість паличок не обрано — не пускаємо далі, поки клієнт не підтвердить, що вони не потрібні
  const onCheckout = () => { if (needsCutlery && cutlery === null) setCutleryAsk(true); else goCheckout(); };

  const addrOk = delivery === "pickup" || !!address.trim();
  const phoneOk = isPhoneValid(phone);
  // номер змінили відносно профілю — спершу відповісти, чи міняти його в профілі
  const phoneChoicePending = phoneDiffers && savePhoneToProfile === null;
  const canSubmit = !!name.trim() && phoneOk && addrOk && consent && !phoneChoicePending;

  const fullAddress = delivery === "delivery" ? address.trim() : "";

  // причина, чому кнопка «Підтвердити» неактивна (показуємо користувачу)
  const submitHint =
    !name.trim() ? "Вкажіть ім'я"
    : !phone.trim() ? "Вкажіть телефон"
    : !phoneOk ? "Перевірте номер"
    : phoneChoicePending ? "Номер у профілі?"
    : delivery === "delivery" && !address.trim() ? "Вкажіть адресу"
    : !consent ? "Поставте згоду ✓"
    : "";

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!canSubmit || submitting) return;
    // гість — спершу пропонуємо акаунт (раз за сесію), потім замовлення
    if (signedIn === false && !offerDeclined && !accCreated) {
      setAccError("");
      setAccOffer("ask");
      return;
    }
    void placeOrder();
  };

  /** «Ні» — оформлюємо без акаунта */
  const skipAccount = () => {
    declineOffer();
    setAccOffer("closed");
    void placeOrder();
  };

  /** «Так» → пошта + пароль: створюємо акаунт на дані із замовлення, потім оформлюємо замовлення */
  const createAccountAndOrder = async () => {
    const em = accEmail.trim().toLowerCase();
    if (!EMAIL_RE.test(em)) { setAccError("Вкажіть коректну пошту."); return; }
    if (accPassword.length < MIN_PASSWORD) { setAccError(`Пароль — щонайменше ${MIN_PASSWORD} символів.`); return; }
    setAccBusy(true);
    setAccError("");
    try {
      const { error: suError, needsConfirmation } = await signUpCustomer({ email: em, password: accPassword, name: name.trim(), phone: phone.trim() });
      if (suError) { setAccError(signUpErrorText(suError)); return; }
      setAccCreated({ email: em, needsConfirmation });
      setAccOffer("closed");
      setAccPassword("");
      // замовлення прив'яжеться до кабінету за номером телефону (і за сесією, якщо пошту не треба підтверджувати)
      void placeOrder();
    } catch {
      setAccError("Не вдалося створити акаунт. Спробуйте ще раз або оформіть без акаунта.");
    } finally {
      setAccBusy(false);
    }
  };

  const placeOrder = async () => {
    if (submitting) return;
    setError("");
    // слот міг минути, поки клієнт заповнював форму — просимо обрати знову
    if (revalidatePickup()) {
      setPickupMsg(PICKUP_RESET_MSG);
      setError(PICKUP_RESET_MSG);
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch("/api/order", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          delivery, name, phone, address: fullAddress, comment,
          scheduleDate: pickupDate,
          scheduleTime: pickupTime,
          cutlery: needsCutlery ? cutleryQty : undefined,
          cutleryTraining: needsCutlery ? Math.min(cutleryTraining, cutleryQty) : undefined,
          promo: promoInfo?.code ?? "", useCertificate: useCert && certOk, consent, noCall, items,
        }),
      });
      const j = (await res.json().catch(() => ({}))) as { ok?: boolean; error?: string; badIds?: unknown; total?: unknown; trackToken?: unknown; telegram?: unknown };
      if (!res.ok || !j.ok) {
        if (j.error === "item_unavailable" && Array.isArray(j.badIds)) {
          removeUnavailable(j.badIds.filter((x): x is string => typeof x === "string"));
        }
        if (j.error === "pickup_date_invalid" || j.error === "pickup_time_passed" || j.error === "pickup_time_invalid") {
          // сервер (київський час) не прийняв вибір — скидаємо на найближчий доступний
          setPickupDate(firstPickupDay(contacts.hours));
          setPickupTime("");
          setPickupChosen(false);
          setPickupMsg(orderErrorText(j.error, res.status));
        }
        setError(orderErrorText(j.error, res.status));
        return;
      }
      // показуємо серверну суму, якщо вона відрізняється від тієї, що бачив клієнт
      setServerTotal(typeof j.total === "number" && j.total !== payable ? j.total : null);
      setDoneNoCall(noCall);
      setNoCall(false);
      if (typeof j.trackToken === "string") {
        setDoneTrack({ token: j.trackToken, telegram: j.telegram === true });
        rememberOrder(j.trackToken); // щоб статус було видно, коли людина повернеться на сайт
      } else setDoneTrack(null);
      setStep("done");
      // клієнт погодився оновити номер у профілі (тихо: замовлення вже прийняте)
      if (phoneDiffers && savePhoneToProfile && profile) updateCustomerPhone(profile.id, phone.trim()).catch(() => {});
      setSavePhoneToProfile(null);
      // наступне замовлення — знову з номером із профілю (навіть якщо це було «лише для цього замовлення»)
      phoneFromProfile.current = null;
      clear();
      if (promoInfo?.referral) clearRef();
      setUseCert(false); setCert(null);
      setPromo(""); setPromoInfo(null); setPromoMsg(null); setPromoOpen(false); setCutlery(null); setCutleryTraining(0);
      setPickupMsg(""); setPickupChosen(false);
    } catch {
      setError(GENERIC_ERROR);
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <>
      <div onClick={onClose} className="fade-in"
        style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.7)", backdropFilter: "blur(4px)", zIndex: 900 }} />
      <aside className="slide-in"
        style={{ position: "fixed", top: 0, right: 0, bottom: 0, width: "min(440px, 100%)", background: "var(--bg-card)", borderLeft: "1px solid var(--border)", zIndex: 950, display: "flex", flexDirection: "column" }}>
        <div className="cd-head" style={{ padding: "16px 24px", borderBottom: "1px solid var(--border)", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 0 }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ASSET_ICONS.logo} alt="Sushi Syndicate" className="cd-logo" />
            <h3 style={{ fontFamily: "var(--font-display)", fontSize: 24, fontWeight: 700, color: "var(--text-primary)", letterSpacing: 0.5, lineHeight: 1.15, margin: 0, minWidth: 0 }}>
              {step === "checkout" ? <><span className="cd-emoji">🍣 </span>Майже готово — лишились деталі</> : step === "done" ? "Готово" : "Кошик"}
            </h3>
          </div>
          <button onClick={onClose} aria-label="Закрити"
            className="cd-x" style={{ width: 36, height: 36, flexShrink: 0, background: "transparent", border: "1px solid var(--border-light)", color: "var(--text-primary)", cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center" }}>
            <Icon.Close width="14" height="14" />
          </button>
        </div>

        {step === "done" ? (
          <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", padding: "40px 32px", textAlign: "center" }}>
            <div style={{ fontFamily: "var(--font-display)", fontSize: 30, fontWeight: 700, color: "var(--accent)", marginBottom: 14 }}>Дякуємо!</div>
            <p style={{ fontSize: 13, color: "var(--text-primary)", lineHeight: 1.7, maxWidth: 280 }}>
              {doneNoCall
                ? <>Замовлення прийнято. Як ви просили, телефонувати для підтвердження не будемо.</>
                : <>Замовлення прийнято. Найближчим часом ми зв&apos;яжемося з вами для підтвердження.</>}
            </p>
            {doneTrack && (
              <div style={{ marginTop: 18, paddingTop: 18, borderTop: "1px solid var(--border)", maxWidth: 300, display: "flex", flexDirection: "column", alignItems: "center", gap: 10 }}>
                <p style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6, margin: 0 }}>
                  {doneTrack.telegram
                    ? <>Статус замовлення напишемо вам у Telegram. Його також видно на сайті.</>
                    : <>Статус замовлення і час готовності — на сайті{telegramTrackUrl(doneTrack.token) ? <> або в Telegram: натисніть кнопку, а в боті — <b style={{ color: "var(--text-primary)" }}>Start</b></> : null}.</>}
                </p>
                {!doneTrack.telegram && telegramTrackUrl(doneTrack.token) && (
                  <a className="btn-secondary" href={telegramTrackUrl(doneTrack.token)!} target="_blank" rel="noopener noreferrer">Стежити в Telegram</a>
                )}
                <a href={`/order/${doneTrack.token}`} style={{ fontSize: 13, color: "var(--accent)", borderBottom: "1px dashed currentColor" }}>Статус на сайті</a>
              </div>
            )}
            {accCreated && (
              <p style={{ fontSize: 12, color: "var(--text-secondary)", lineHeight: 1.6, maxWidth: 300, marginTop: 10 }}>
                🎁 Акаунт створено.{" "}
                {accCreated.needsConfirmation
                  ? <>Підтвердіть пошту — лист уже на <b style={{ color: "var(--text-primary)" }}>{accCreated.email}</b>. Після цього замовлення з&apos;явиться в кабінеті.</>
                  : <>Замовлення — у вашому кабінеті.</>}
              </p>
            )}
            {serverTotal != null && (
              <p style={{ fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6, maxWidth: 280, marginTop: 12 }}>
                Сума замовлення за актуальними цінами: <b style={{ color: "var(--text-primary)" }}>{serverTotal} грн</b>
              </p>
            )}
            <button className="btn-primary" style={{ marginTop: 28 }} onClick={onClose}>Чудово</button>
          </div>
        ) : items.length === 0 ? (
          <div style={{ flex: 1, overflowY: "auto", padding: "8px 28px", display: "flex", flexDirection: "column" }}>
            {removedNotice && <RemovedNotice onClose={dismissRemovedNotice} />}
            <div style={{ display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", color: "var(--text-secondary)", padding: "48px 0 24px" }}>
              <div style={{ marginBottom: 16, opacity: 0.4 }}><Icon.Cart width="48" height="48" /></div>
              <p style={{ fontFamily: "var(--font-display)", fontStyle: "italic", fontSize: 18 }}>Кошик порожній</p>
              <p style={{ fontSize: 11, marginTop: 8, letterSpacing: 1 }}>Оберіть страви з меню</p>
            </div>
            <ExtrasBlock extras={extras} items={items} add={add} />
          </div>
        ) : step === "cart" ? (
          <>
            <div style={{ flex: 1, overflowY: "auto", padding: "8px 28px" }}>
              {removedNotice && <RemovedNotice onClose={dismissRemovedNotice} />}
              {priceChanges.length > 0 && <PriceNotice changes={priceChanges} onClose={dismissPriceChanges} />}
              {items.map((item) => {
                // фото беремо з каталогу за id (у кошику в localStorage його немає)
                const photo = catalog.find((p) => p.id === item.id)?.photo;
                return (
                <div key={item.id} style={{ padding: "18px 0", borderBottom: "1px solid var(--border)" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 12, marginBottom: 10 }}>
                    <span className="mini-thumb">
                      {photo && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <ThumbImg src={photo} alt="" loading="lazy" />
                      )}
                    </span>
                    <div style={{ flex: 1, minWidth: 0, paddingRight: 4 }}>
                      <div style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 600, color: "var(--text-primary)", lineHeight: 1.2 }}>{item.name}</div>
                      <div style={{ fontSize: 10, color: "var(--text-secondary)", marginTop: 6, letterSpacing: 1 }}>
                        {item.oldPrice && <span style={{ textDecoration: "line-through", marginRight: 5 }}>{item.oldPrice}</span>}
                        <span style={{ color: item.oldPrice ? "var(--accent)" : "var(--text-secondary)" }}>{item.price} грн</span>
                      </div>
                    </div>
                    <button onClick={() => remove(item.id)} aria-label="Видалити"
                      style={{ background: "transparent", border: "none", color: "var(--text-secondary)", cursor: "pointer", padding: 4 }}>
                      <Icon.Trash width="16" height="16" />
                    </button>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", paddingLeft: 60 /* під назвою, а не під мініатюрою */ }}>
                    <div style={{ display: "flex", alignItems: "center", border: "1px solid var(--border-light)" }}>
                      <button onClick={() => changeQty(item.id, -1)} aria-label="Менше" style={qtyBtn}><Icon.Minus width="12" height="12" /></button>
                      <span style={{ minWidth: 32, textAlign: "center", fontSize: 13, color: "var(--text-primary)" }}>{item.qty}</span>
                      <button onClick={() => changeQty(item.id, +1)} disabled={item.qty >= MAX_QTY} aria-label="Додати ще"
                        style={{ ...qtyBtn, ...(item.qty >= MAX_QTY ? { opacity: 0.35, cursor: "not-allowed" } : null) }}>
                        <Icon.Plus width="12" height="12" />
                      </button>
                    </div>
                    <div style={{ fontFamily: "var(--font-display)", fontSize: 17, fontWeight: 700, color: "var(--text-primary)" }}>{item.price * item.qty} грн</div>
                  </div>
                </div>
                );
              })}
              <ExtrasBlock extras={extras} items={items} add={add} />
            </div>
            <div style={{ borderTop: "1px solid var(--border)", padding: "22px 28px 28px" }}>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "baseline", marginBottom: 20 }}>
                <span style={{ fontSize: 11, letterSpacing: 3, textTransform: "uppercase", color: "var(--text-secondary)" }}>Разом</span>
                <span style={{ fontFamily: "var(--font-display)", fontSize: 30, fontWeight: 700, color: "var(--text-primary)" }}>{total} грн</span>
              </div>
              {needsCutlery && (
                <div style={{ marginBottom: 18 }}>
                  {/* базовий набір іде в комплекті; більше — платно, з «Додатково» вище */}
                  <p style={{ fontSize: 12, lineHeight: 1.5, color: "var(--text-secondary)", margin: "0 0 12px" }}>
                    <b style={{ color: "var(--text-primary)", fontWeight: 600 }}>У комплекті — стандартний набір: соєвий соус, імбир і васабі.</b>{" "}
                    Потрібно більше — додайте вище в «Додатково».
                  </p>
                  <CutleryRow value={cutlery} onChange={pickCutlery} training={cutleryTraining} onTraining={setCutleryTraining} attention={cutleryAsk} />
                  {cutleryAsk && (
                    <div role="alert" style={{ marginTop: 10, padding: "10px 12px", border: "1px solid var(--accent)", fontSize: 12, lineHeight: 1.5, color: "var(--text-primary)" }}>
                      Оберіть кількість паличок. Чи точно палички не потрібні?
                      <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                        <button type="button" onClick={() => { setCutlery(0); setCutleryTraining(0); goCheckout(); }} style={askBtn}>Так, без паличок</button>
                        <button type="button" onClick={() => setCutleryAsk(false)} style={askBtn}>Оберу кількість</button>
                      </div>
                    </div>
                  )}
                </div>
              )}
              <button className="btn-primary" style={{ width: "100%" }} onClick={onCheckout}>Оформити замовлення</button>
            </div>
          </>
        ) : (
          <form onSubmit={handleSubmit} style={{ flex: 1, display: "flex", flexDirection: "column", overflow: "hidden" }}>
            <div className="co-body" style={{ flex: 1, overflowY: "auto", padding: "20px 28px", display: "flex", flexDirection: "column", gap: 12 }}>
              <div style={{ display: "flex", gap: 8 }}>
                {([["delivery", "Доставка"], ["pickup", "Самовивіз"]] as const).map(([val, label]) => (
                  <button key={val} type="button" onClick={() => { setDelivery(val); revalidatePickup(); }} className="co-seg"
                    style={{ flex: 1, padding: "12px 0", cursor: "pointer", fontFamily: "var(--font-body)", fontSize: 11, letterSpacing: 2, textTransform: "uppercase",
                      background: delivery === val ? "var(--bg-elevated)" : "transparent",
                      border: `1px solid ${delivery === val ? "var(--accent)" : "var(--border-light)"}`,
                      color: delivery === val ? "var(--accent)" : "var(--text-secondary)" }}>
                    {label}
                  </button>
                ))}
              </div>

              {/* імʼя та телефон — в один рядок, кожне поле не тягне цілу ширину */}
              <div style={{ display: "flex", gap: 8 }}>
                <input className="form-input" placeholder="Ім'я *" value={name} maxLength={MAX_NAME}
                  onChange={(e) => setName(e.target.value)} style={{ flex: 1, minWidth: 0 }} />
                <input className="form-input" type="tel" inputMode="numeric" autoComplete="tel"
                  placeholder="093 728 42 98" value={phone} maxLength={MAX_PHONE}
                  onChange={(e) => { setPhone(formatPhone(e.target.value)); setSavePhoneToProfile(null); }} style={{ flex: 1, minWidth: 0 }} />
              </div>

              {phoneDiffers && profile && (
                <div style={{ fontSize: 12, lineHeight: 1.5, color: "var(--text-secondary)", border: `1px solid ${savePhoneToProfile === null ? "var(--accent)" : "var(--border-light)"}`, padding: "10px 12px" }}>
                  <div style={{ color: "var(--text-primary)", marginBottom: 6 }}>Змінити номер у профілі?</div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", fontSize: 13 }}>
                    <span style={{ textDecoration: "line-through", opacity: 0.7 }}>{formatPhone(profile.phone!)}</span>
                    <span aria-hidden>→</span>
                    <b style={{ color: "var(--accent)" }}>{phone}</b>
                    <button type="button" onClick={() => { setPhone(formatPhone(profile.phone!)); setSavePhoneToProfile(null); }}
                      style={{ marginLeft: "auto", background: "none", border: "none", padding: 0, color: "var(--text-secondary)", textDecoration: "underline", cursor: "pointer", fontSize: 12 }}>
                      Повернути старий
                    </button>
                  </div>
                  <div style={{ display: "flex", gap: 6, marginTop: 8, flexWrap: "wrap" }}>
                    {([[true, "Так, змінити в профілі"], [false, "Ні, лише для цього замовлення"]] as const).map(([v, l]) => (
                      <button key={l} type="button" onClick={() => setSavePhoneToProfile(v)}
                        style={{
                          flex: "1 1 auto", padding: "8px 10px", cursor: "pointer", fontFamily: "var(--font-body)", fontSize: 10, letterSpacing: 1, textTransform: "uppercase",
                          background: savePhoneToProfile === v ? "var(--bg-elevated)" : "transparent",
                          border: `1px solid ${savePhoneToProfile === v ? "var(--accent)" : "var(--border-light)"}`,
                          color: savePhoneToProfile === v ? "var(--accent)" : "var(--text-secondary)",
                        }}>{l}</button>
                    ))}
                  </div>
                </div>
              )}

              <PickupRow
                delivery={delivery}
                date={pickupDate}
                time={pickupTime}
                hours={contacts.hours}
                message={pickupMsg}
                onOpen={() => { if (!revalidatePickup()) setPickupMsg(""); setPickerOpen(true); }}
              />

              {delivery === "delivery" && (
                <input className="form-input" placeholder="Адреса доставки * (вулиця, будинок, квартира)"
                  value={address} onChange={(e) => setAddress(e.target.value)} autoComplete="off" maxLength={MAX_ADDRESS} />
              )}

              <div>
                <div style={{ display: "flex", gap: 18, flexWrap: "wrap" }}>
                <button
                  type="button"
                  onClick={() => setPromoOpen((v) => !v)}
                  style={{
                    display: "flex", alignItems: "center", gap: 6, background: "transparent", border: "none",
                    padding: 0, cursor: "pointer", fontFamily: "var(--font-body)", fontSize: 11,
                    letterSpacing: 1.5, textTransform: "uppercase",
                    color: promoInfo ? "var(--accent)" : "var(--text-secondary)",
                  }}
                >
                  {promoInfo ? `${promoInfo.referral ? "🎁 Код друга" : `Промокод ${promoInfo.code}`} · ${promoBelowMin ? `від ${promoInfo.minTotal} грн` : `−${discount} грн`}` : "У мене є промокод"}
                  <span aria-hidden style={{ fontSize: 11, transition: "transform 0.2s", transform: promoOpen ? "rotate(180deg)" : "none" }}>▾</span>
                </button>
                <button type="button" onClick={() => setCommentOpen((v) => !v)}
                  style={{
                    display: "flex", alignItems: "center", gap: 6, background: "transparent", border: "none",
                    padding: 0, cursor: "pointer", fontFamily: "var(--font-body)", fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase",
                    color: comment.trim() ? "var(--accent)" : "var(--text-secondary)",
                  }}>
                  {comment.trim() ? "Коментар ✓" : "Коментар"}
                  <span aria-hidden style={{ fontSize: 11, transition: "transform 0.2s", transform: commentOpen ? "rotate(180deg)" : "none" }}>▾</span>
                </button>
                </div>

                {promoOpen && (
                <div style={{ marginTop: 10 }}>
                <div style={{ position: "relative" }}>
                  <input
                    className="form-input"
                    placeholder="Промокод"
                    value={promo}
                    maxLength={MAX_PROMO}
                    onChange={(e) => onPromoChange(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); applyPromo(); } }}
                    style={{ paddingRight: 124, textTransform: "uppercase" }}
                  />
                  <button
                    type="button"
                    onClick={() => applyPromo()}
                    disabled={!promo.trim() || promoChecking || !!promoInfo}
                    style={{
                      position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)",
                      padding: "8px 16px", fontSize: 11, letterSpacing: 1.5, textTransform: "uppercase",
                      border: "1px solid var(--border-light)", borderRadius: 4, cursor: "pointer",
                      background: promoInfo ? "transparent" : "var(--bg-elevated)",
                      color: promoInfo ? "var(--accent)" : "var(--text-primary)",
                      opacity: !promo.trim() || promoChecking ? 0.5 : 1, transition: "all 0.2s",
                    }}
                  >
                    {promoChecking ? "…" : promoInfo ? "✓" : "Застосувати"}
                  </button>
                </div>
                {promoMsg && (
                  <p style={{ fontSize: 11, marginTop: 6, lineHeight: 1.4, color: promoMsg.ok ? "var(--accent)" : "#E0726A" }}>{promoMsg.text}</p>
                )}
                {promoBelowMin && (
                  <p style={{ fontSize: 11, marginTop: 4, lineHeight: 1.4, color: "var(--gold)" }}>Додайте ще на {promoInfo!.minTotal! - total} грн, щоб знижка спрацювала.</p>
                )}
                </div>
                )}
              </div>
              {cert && !promoInfo && (
                <button type="button" className={`co-cert${useCert && certOk ? " on" : ""}`} disabled={!certOk}
                  onClick={() => setUseCert((v) => !v)} aria-pressed={useCert && certOk}>
                  <span className="co-cert-ico" aria-hidden>🎟</span>
                  <span className="co-cert-txt">
                    <b>Сертифікат −{cert.amount} грн</b>
                    <small>{certOk ? (useCert ? "Застосовано до цього замовлення" : "Натисніть, щоб застосувати") : `Діє на замовлення від ${cert.minOrder} грн (бракує ${cert.minOrder - total} грн)`}</small>
                  </span>
                  <span className="co-cert-check" aria-hidden>{useCert && certOk ? "✓" : ""}</span>
                </button>
              )}
              {commentOpen && (
                <textarea className="form-input" placeholder="Коментар до замовлення" value={comment} onChange={(e) => setComment(e.target.value)} maxLength={MAX_COMMENT} rows={2} autoFocus style={{ minHeight: 0 }} />
              )}
            </div>

            <div className="co-foot" style={{ borderTop: "1px solid var(--border)", padding: "20px 28px 28px" }}>
              {error && <p style={{ fontSize: 11, color: "#E0726A", marginBottom: 14, lineHeight: 1.5 }}>{error}</p>}

              {discount > 0 && (
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 12, color: "var(--accent)", marginBottom: 6 }}>
                  <span>Знижка{promoInfo ? ` (${promoInfo.code})` : useCert ? " (сертифікат)" : ""}</span>
                  <span>−{discount} грн</span>
                </div>
              )}
              <div className="co-total" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 12 }}>
                <span style={{ fontSize: 11, letterSpacing: 3, textTransform: "uppercase", color: "var(--text-secondary)" }}>
                  До сплати
                  {delivery === "delivery" && (
                    <span style={{ display: "block", fontSize: 10, letterSpacing: 0.5, textTransform: "none", marginTop: 2 }}>+ доставка від 100 грн (за відстанню)</span>
                  )}
                </span>
                <span style={{ fontFamily: "var(--font-display)", fontSize: 28, fontWeight: 700, color: "var(--text-primary)" }}>{payable} грн</span>
              </div>
              {/* прохання не дзвонити — менеджер бачить у Telegram і на дошці замовлень */}
              <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 8, cursor: "pointer", fontSize: 11, lineHeight: 1.3, color: "var(--text-secondary)" }}>
                <input type="checkbox" checked={noCall} onChange={(e) => setNoCall(e.target.checked)}
                  style={{ width: 16, height: 16, flexShrink: 0, accentColor: "var(--accent)", cursor: "pointer" }} />
                <span>Не телефонуйте мені для підтвердження замовлення</span>
              </label>
              {/* згода — в один рядок; повні тексти — за посиланнями */}
              <label style={{ display: "flex", gap: 8, alignItems: "center", marginBottom: 12, cursor: "pointer", fontSize: 11, lineHeight: 1.3, color: "var(--text-secondary)" }}>
                <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)}
                  style={{ width: 16, height: 16, flexShrink: 0, accentColor: "var(--accent)", cursor: "pointer" }} />
                <span>
                  Погоджуюсь з{" "}
                  <Link href="/privacy" target="_blank" style={{ color: "var(--accent)", textDecoration: "underline" }}>обробкою даних</Link>
                  {" "}і{" "}
                  <Link href="/oferta" target="_blank" style={{ color: "var(--accent)", textDecoration: "underline" }}>офертою</Link>
                </span>
              </label>
              <div style={{ display: "flex", gap: 10 }}>
                <button type="button" className="btn-secondary" style={{ flex: "0 0 auto" }} onClick={() => setStep("cart")} disabled={submitting}>Назад</button>
                {/* чого бракує — пишемо прямо на неактивній кнопці (без окремого рядка) */}
                <button type="submit" className="btn-primary" style={{ flex: 1, whiteSpace: "nowrap", overflow: "hidden", textOverflow: "ellipsis" }} disabled={!canSubmit || submitting}>
                  {submitting ? "Надсилаємо…" : submitHint || "Підтвердити"}
                </button>
              </div>
            </div>
          </form>
        )}

        {/* Гість натиснув «Підтвердити» — пропозиція створити акаунт на дані із замовлення */}
        {accOffer !== "closed" && step === "checkout" && (
          <div className="acc-offer-backdrop" onClick={() => !accBusy && skipAccount()}>
            <div className="acc-promo acc-offer" role="dialog" aria-modal="true" aria-labelledby="acc-offer-title" onClick={(e) => e.stopPropagation()}>
              <span className="acc-promo-gift" aria-hidden>🎁</span>
              <div style={{ flex: 1, minWidth: 0 }}>
                <b id="acc-offer-title">Бонуси й подарунки — для своїх</b>
                {accOffer === "ask" ? (
                  <>
                    <span>Скоро — бали й призи для гостей з акаунтом. Створити акаунт на ці дані — {name.trim()}, {phone.trim()}? Знадобляться лише пошта й пароль.</span>
                    <div className="acc-offer-actions">
                      <button type="button" className="acc-promo-btn" onClick={() => { setAccOffer("form"); setAccError(""); }}>Так, створити</button>
                      <button type="button" className="acc-offer-skip" onClick={skipAccount}>Ні, оформити без акаунта</button>
                    </div>
                  </>
                ) : (
                  <form className="acc-offer-form" onSubmit={(e) => { e.preventDefault(); void createAccountAndOrder(); }}>
                    <span>Ім&apos;я й телефон візьмемо із замовлення. Після реєстрації надішлемо лист — підтвердіть пошту.</span>
                    <input className="form-input" type="email" placeholder="Пошта *" value={accEmail} maxLength={200} autoComplete="email"
                      onChange={(e) => setAccEmail(e.target.value)} disabled={accBusy} autoFocus required />
                    <PasswordInput className="form-input" placeholder={`Пароль (від ${MIN_PASSWORD} символів) *`} value={accPassword} maxLength={72}
                      autoComplete="new-password" onChange={(e) => setAccPassword(e.target.value)} disabled={accBusy} required />
                    {accError && <span className="acc-offer-error" role="alert">{accError}</span>}
                    <div className="acc-offer-actions">
                      <button type="submit" className="acc-promo-btn" disabled={accBusy}>{accBusy ? "Створюємо…" : "Створити й оформити"}</button>
                      <button type="button" className="acc-offer-skip" onClick={skipAccount} disabled={accBusy}>Без акаунта</button>
                    </div>
                  </form>
                )}
              </div>
              <button type="button" className="acc-promo-x" aria-label="Закрити й оформити без акаунта" onClick={skipAccount} disabled={accBusy}>×</button>
            </div>
          </div>
        )}
      </aside>

      {pickerOpen && (
        <PickupPicker
          delivery={delivery}
          date={pickupDate}
          time={pickupTime}
          hours={contacts.hours}
          onApply={(d, t) => { setPickupDate(d); setPickupTime(t); setPickupChosen(true); setPickupMsg(""); setError(""); setPickerOpen(false); }}
          onClose={() => setPickerOpen(false)}
        />
      )}
    </>
  );
}

const askBtn: CSSProperties = {
  flex: "1 1 auto", padding: "8px 10px", cursor: "pointer", fontFamily: "var(--font-body)", fontSize: 10, letterSpacing: 1, textTransform: "uppercase",
  background: "transparent", border: "1px solid var(--border-light)", color: "var(--text-primary)",
};

/** Палички (безкоштовні): кількість (null — ще не обрано) і скільки з них навчальних — два компактні дропдауни. */
function CutleryRow({ value, onChange, training, onTraining, attention }: { value: number | null; onChange: (n: number) => void; training: number; onTraining: (n: number) => void; attention: boolean }) {
  const qty = value ?? 0;
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
      <span style={{ fontSize: 10, letterSpacing: 2, textTransform: "uppercase", color: attention ? "var(--accent)" : "var(--text-secondary)", marginRight: "auto", whiteSpace: "nowrap" }}>
        🥢 Палички
      </span>
      <MiniDropdown width={92} label={value === null ? "Скільки?" : `${value} шт`} attention={attention}
        options={Array.from({ length: CUTLERY_MAX + 1 }, (_, i) => i).map((n) => ({ key: String(n), label: n === 0 ? "Не потрібні" : `${n} шт`, on: n === value, pick: () => onChange(n) }))} />
      {qty > 0 && (
        <MiniDropdown width={132} label={`навчальних: ${Math.min(training, qty)}`}
          options={Array.from({ length: qty + 1 }, (_, i) => i).map((n) => ({ key: String(n), label: `навчальних: ${n}`, on: n === training, pick: () => onTraining(n) }))} />
      )}
    </div>
  );
}

function MiniDropdown({ label, options, width, attention }: { label: string; width: number; attention?: boolean; options: { key: string; label: string; on: boolean; pick: () => void }[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent | TouchEvent) => { if (!ref.current?.contains(e.target as Node)) setOpen(false); };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("touchstart", onDown);
    return () => { document.removeEventListener("mousedown", onDown); document.removeEventListener("touchstart", onDown); };
  }, [open]);
  return (
    // ширина — «бажана», на вузькому екрані стискається (мінімум ~⅔), щоб рядок не вилазив за край
    <div ref={ref} style={{ position: "relative", flex: `0 1 ${width}px`, minWidth: Math.round(width * 0.62) }}>
      <button type="button" onClick={() => setOpen((v) => !v)} aria-haspopup="listbox" aria-expanded={open}
        style={{
          width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 6,
          padding: "var(--co-ctl-py, 12px) 12px", cursor: "pointer", background: "var(--bg-card)",
          border: `1px solid ${open || attention ? "var(--accent)" : "var(--border-light)"}`,
          color: "var(--text-primary)", fontFamily: "var(--font-body)", fontSize: 13, fontWeight: 300,
        }}>
        <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
        <span aria-hidden style={{ color: "var(--text-secondary)", fontSize: 11, transition: "transform 0.2s", transform: open ? "rotate(180deg)" : "none" }}>▾</span>
      </button>
      {open && (
        // відкривається вгору: рядок стоїть унизу форми, вниз місця може не бути
        <div role="listbox" style={{
          position: "absolute", right: 0, bottom: "calc(100% + 6px)", minWidth: "100%", zIndex: 10, maxHeight: 220, overflowY: "auto",
          background: "var(--bg-card)", border: "1px solid var(--border-light)", boxShadow: "0 12px 32px rgba(0,0,0,0.55)", padding: 4,
        }}>
          {options.map((o) => (
            <button key={o.key} type="button" role="option" aria-selected={o.on} onClick={() => { o.pick(); setOpen(false); }}
              style={{ width: "100%", padding: "9px 10px", textAlign: "left", cursor: "pointer", background: "transparent", border: "none",
                fontFamily: "var(--font-body)", fontSize: 13, whiteSpace: "nowrap", color: o.on ? "var(--accent)" : "var(--text-primary)" }}>
              {o.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

/** Повідомлення: частину товарів прибрано з кошика, бо їх більше немає в меню. */
function RemovedNotice({ onClose }: { onClose: () => void }) {
  return (
    <div role="status"
      style={{
        display: "flex", alignItems: "flex-start", gap: 10, margin: "12px 0 4px", padding: "10px 12px",
        border: "1px solid var(--border-light)", background: "var(--bg-elevated)",
        fontSize: 12, lineHeight: 1.5, color: "var(--text-primary)",
      }}>
      <span style={{ flex: 1 }}>Деякі товари більше недоступні й прибрані з кошика.</span>
      <button type="button" onClick={onClose} aria-label="Закрити повідомлення"
        style={{ background: "transparent", border: "none", color: "var(--text-secondary)", cursor: "pointer", fontSize: 16, lineHeight: 1, padding: 0 }}>×</button>
    </div>
  );
}

/** Повідомлення: ціни в кошику оновлено до актуальних (напр. повтор старого замовлення). */
function PriceNotice({ changes, onClose }: { changes: PriceChange[]; onClose: () => void }) {
  return (
    <div role="status"
      style={{
        display: "flex", alignItems: "flex-start", gap: 10, margin: "12px 0 4px", padding: "10px 12px",
        border: "1px solid var(--border-light)", background: "var(--bg-elevated)",
        fontSize: 12, lineHeight: 1.5, color: "var(--text-primary)",
      }}>
      <span style={{ flex: 1 }}>
        Ціни оновлено до актуальних:
        {changes.map((c) => (
          <span key={c.name} style={{ display: "block", color: "var(--text-secondary)" }}>
            {c.name}: {c.from} → <b style={{ color: c.to > c.from ? "var(--gold)" : "var(--accent)", fontWeight: 500 }}>{c.to} грн</b>
          </span>
        ))}
      </span>
      <button type="button" onClick={onClose} aria-label="Закрити повідомлення"
        style={{ background: "transparent", border: "none", color: "var(--text-secondary)", cursor: "pointer", fontSize: 16, lineHeight: 1, padding: 0 }}>×</button>
    </div>
  );
}

/** Рядок «коли забрати / доставити»: дата + час, обидві кнопки відкривають той самий пікер. */
function PickupRow({ delivery, date, time, hours, message, onOpen }: { delivery: Delivery; date: string; time: string; hours: string; message: string; onOpen: () => void }) {
  const dayLabel = dayOptions(hours).find((d) => d.value === date)?.label ?? weekdayLabel(date);
  return (
    <div>
      <span style={{ display: "block", fontSize: 10, letterSpacing: 2, textTransform: "uppercase", color: "var(--text-secondary)", marginBottom: 6 }}>
        {delivery === "delivery" ? "Коли доставити" : "Коли забрати"}
      </span>
      <div style={{ display: "flex", gap: 8 }}>
        <PickupButton label={dayLabel} onClick={onOpen} />
        <PickupButton label={time || (delivery === "delivery" ? "Якнайшвидше" : "По готовності")} onClick={onOpen} accent={!!time} />
      </div>
      {message && <p style={{ fontSize: 11, color: "#E0726A", marginTop: 6, lineHeight: 1.5 }}>{message}</p>}
    </div>
  );
}

function PickupButton({ label, onClick, accent = false }: { label: string; onClick: () => void; accent?: boolean }) {
  return (
    <button type="button" onClick={onClick}
      style={{
        flex: 1, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8,
        padding: "var(--co-ctl-py, 14px) 14px", cursor: "pointer", textAlign: "left",
        background: "var(--bg-card)", border: "1px solid var(--border-light)",
        color: accent ? "var(--accent)" : "var(--text-primary)",
        fontFamily: "var(--font-body)", fontSize: 13, fontWeight: 300,
      }}>
      <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
      <span aria-hidden style={{ flexShrink: 0, color: "var(--text-secondary)", fontSize: 11 }}>▾</span>
    </button>
  );
}

function ExtrasBlock({ extras, items, add }: { extras: Product[]; items: CartItem[]; add: (p: Product) => void }) {
  const [open, setOpen] = useState(true); // відкрито одразу — допи часто додають «по дорозі»
  const title = useGloss("cart_extras");
  if (!extras.length) return null;
  const qtyOf = (id: string) => items.find((i) => i.id === id)?.qty ?? 0;
  const inCart = extras.reduce((n, p) => n + qtyOf(p.id), 0);
  return (
    <div style={{ borderTop: "1px solid var(--border)", marginTop: 6, paddingTop: 14 }}>
      <button type="button" onClick={() => setOpen((o) => !o)}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 8, background: "transparent", border: "none", cursor: "pointer", padding: 0, marginBottom: open ? 10 : 0 }}>
        <span style={{ fontSize: 11, letterSpacing: 3, textTransform: "uppercase", color: "var(--text-secondary)" }}>{title}</span>
        {inCart > 0 && <span style={{ fontSize: 11, color: "var(--accent)", fontWeight: 700 }}>· {inCart}</span>}
        <span style={{ marginLeft: "auto", color: "var(--text-secondary)", fontSize: 13, transition: "transform 0.2s", transform: open ? "rotate(180deg)" : "none" }}>▾</span>
      </button>
      {open && (
      // компактно: 2 колонки коротких рядків «назва · ціна  +»
      <div className="extras-grid">
        {extras.map((p) => {
          const q = qtyOf(p.id);
          return (
            <button key={p.id} type="button" onClick={() => add(p)} aria-label={`Додати ${p.name}`} className={`extra-chip${q > 0 ? " on" : ""}`}
              title={p.weight ? `${p.name} · ${p.weight}` : p.name}>
              <span className="extra-name">{q > 0 && <b>×{q} </b>}{p.name}</span>
              <span className="extra-price">{p.price} ₴</span>
              <span className="extra-plus" aria-hidden>+</span>
            </button>
          );
        })}
      </div>
      )}
    </div>
  );
}
