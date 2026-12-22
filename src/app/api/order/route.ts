import { NextResponse, after } from "next/server";
import { sendTelegramMessageId, esc } from "@/lib/telegram";
import { orderKeyboard } from "@/lib/orderButtons.server";
import { notifyStaffNewOrder } from "@/lib/push.server";
import { createAdminClient } from "@/lib/supabase/admin";
import { createClient } from "@/lib/supabase/server";
import { rateLimit, clientIp } from "@/lib/rateLimit";
import { parseContacts } from "@/lib/contacts";
import { isPhoneValid } from "@/lib/phone";
import { notifyCustomerOrder } from "@/lib/orderNotify.server";
import { activePromo, timeToMinutes, type PromoRule } from "@/lib/promoPrice";
import { kyivNow, addDays, parseHours, toMinutes, PICKUP_DAYS_AHEAD, PICKUP_STEP_MIN } from "@/lib/kyivTime";
import { findReferrer, referralBlock, firstName, REFERRAL_PERCENT, REFERRAL_MIN_TOTAL, activeCertificate, claimCertificate, referrerOfUser, releaseCertificate, bindCertificate } from "@/lib/referral.server";

interface IncomingItem {
  id: string;        // uuid товару з каталогу
  name: string;
  price: number;
  qty: number;
}

interface OrderBody {
  delivery: "delivery" | "pickup";
  name: string;
  phone: string;
  address?: string;
  comment?: string;
  /** на коли (і доставка, і самовивіз): день (YYYY-MM-DD) і час (HH:MM; порожньо = якнайшвидше / по готовності) */
  scheduleDate?: string;
  scheduleTime?: string;
  /** старі назви полів (вкладки, відкриті до оновлення сайту) — лише самовивіз */
  pickupDate?: string;
  pickupTime?: string;
  /** кількість паличок (0 = не потрібні; не передано — у замовленні немає страв, до яких їх дають) */
  cutlery?: number;
  /** скільки з них навчальних (0…cutlery) */
  cutleryTraining?: number;
  /** старе поле (вкладки, відкриті до оновлення сайту): усі палички одного виду */
  cutleryKind?: "regular" | "training";
  promo?: string;
  /** списати сертифікат «Приведи друга» (лише для залогіненого, не разом із промокодом) */
  useCertificate?: boolean;
  consent?: boolean;
  /** «Не телефонуйте мені для підтвердження замовлення» */
  noCall?: boolean;
  items: IncomingItem[];
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// екранує спецсимволи LIKE (%, _, \), щоб ввід не змінював семантику пошуку
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (m) => "\\" + m);

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/;

/** «2026-08-30» + «18:30» → «30.08 о 18:30» (сьогодні/завтра — словами, за київським часом). */
function formatSchedule(date: string, time: string, asapLabel: string): string {
  const today = kyivNow().date;
  const [y, m, d] = date.split("-");
  const day = date === today ? "сьогодні" : date === addDays(today, 1) ? "завтра" : `${d}.${m}.${y}`;
  return time ? `${day} о ${time}` : `${day}, ${asapLabel}`;
}

/** Рядок або відсутнє значення; інше (число, обʼєкт…) — невалідний ввід. */
const optStr = (v: unknown): v is string | undefined | null => v == null || typeof v === "string";

const TG_LIMIT = 4000; // ліміт Telegram — 4096 символів, лишаємо запас
/** Обрізає вже екрановану HTML-стрічку, не розриваючи сутність на кшталт «&amp;». */
const cutEscaped = (s: string, n: number) =>
  s.length > n ? s.slice(0, Math.max(0, n - 1)).replace(/&[a-z#0-9]*$/i, "") + "…" : s;

const MAX_CUTLERY = 6;      // макс. наборів приборів
const MAX_LINE_ITEMS = 100; // макс. різних позицій у замовленні
const MAX_QTY = 100;        // макс. кількість однієї позиції
const MAX_PROMO_LEN = 50;   // макс. довжина промокоду

export async function POST(req: Request) {
  const rl = rateLimit(`order:${clientIp(req)}`, 6, 60_000); // 6 замовлень / хв з IP
  if (!rl.ok) {
    return NextResponse.json({ ok: false, error: "rate_limited" }, { status: 429, headers: { "Retry-After": String(rl.retryAfter) } });
  }

  let body: OrderBody;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  }

  if (!body || typeof body !== "object") {
    return NextResponse.json({ ok: false, error: "bad_json" }, { status: 400 });
  }
  const { delivery, name, phone, address, comment, cutlery, cutleryTraining, cutleryKind, promo, consent, items } = body;
  const noCall = body.noCall === true;
  const scheduleDate = body.scheduleDate ?? body.pickupDate;
  const scheduleTime = body.scheduleTime ?? body.pickupTime;

  // строгі типи: не-рядок у текстовому полі — це 400, а не падіння на .trim()
  if (!optStr(name) || !optStr(phone) || !optStr(address) || !optStr(comment) || !optStr(promo) || !optStr(scheduleDate) || !optStr(scheduleTime)) {
    return NextResponse.json({ ok: false, error: "bad_fields" }, { status: 400 });
  }
  if (delivery !== "delivery" && delivery !== "pickup") {
    return NextResponse.json({ ok: false, error: "bad_delivery" }, { status: 400 });
  }
  if (!name?.trim() || !phone?.trim() || !Array.isArray(items) || items.length === 0) {
    return NextResponse.json({ ok: false, error: "missing_fields" }, { status: 400 });
  }
  if (items.length > MAX_LINE_ITEMS) {
    return NextResponse.json({ ok: false, error: "too_many_items" }, { status: 400 });
  }
  if (items.some((i) => !i || typeof i !== "object" || typeof i.id !== "string")) {
    return NextResponse.json({ ok: false, error: "bad_items" }, { status: 400 });
  }
  if (consent !== true) {
    return NextResponse.json({ ok: false, error: "consent_required" }, { status: 400 });
  }
  // номер обовʼязковий і справжній за форматом (0XX XXX XX XX) — за ним перевіряємо, чи людина замовляла
  if (!isPhoneValid(phone)) {
    return NextResponse.json({ ok: false, error: "phone_invalid" }, { status: 400 });
  }
  if (delivery === "delivery" && !address?.trim()) {
    return NextResponse.json({ ok: false, error: "address_required" }, { status: 400 });
  }

  // ліміти довжини текстових полів (анти-спам/абʼюз)
  if (name.length > 100 || phone.length > 30 || (address?.length ?? 0) > 300 || (comment?.length ?? 0) > 1000 || (promo?.length ?? 0) > MAX_PROMO_LEN) {
    return NextResponse.json({ ok: false, error: "field_too_long" }, { status: 400 });
  }

  // палички: ціле число в межах 0…MAX_CUTLERY, з них навчальних — 0…кількість; решту ігноруємо
  const cutleryQty = Math.min(MAX_CUTLERY, Math.max(0, Math.floor(Number(cutlery) || 0)));
  const trainingQty = cutleryKind === "training" ? cutleryQty : Math.min(cutleryQty, Math.max(0, Math.floor(Number(cutleryTraining) || 0)));
  // у коментар/бот іде готовий текст, не вільний рядок клієнта.
  // 0 явно — клієнт сам підтвердив, що палички не потрібні (кухні варто це бачити)
  const cutleryText = cutleryQty > 0
    ? `${cutleryQty} шт${trainingQty > 0 ? `, з них навчальних: ${trainingQty}` : ""}`
    : cutlery === 0 ? "не потрібні" : "";

  const supabase = createAdminClient();

  // ---- На коли: дата в межах [сьогодні; +7 днів] і час не в минулому (за київським часом) ----
  // Самовивіз — день обовʼязковий (пікер завжди його передає). Доставка — без дня = якнайшвидше.
  let schedule = "";
  const date = scheduleDate ?? "";
  const time = scheduleTime ?? "";
  if (delivery === "pickup" || date) {
    const now = kyivNow();
    if (!DATE_RE.test(date) || date < now.date || date > addDays(now.date, PICKUP_DAYS_AHEAD)) {
      return NextResponse.json({ ok: false, error: "pickup_date_invalid" }, { status: 400 });
    }
    if (time && !TIME_RE.test(time)) {
      return NextResponse.json({ ok: false, error: "pickup_time_invalid" }, { status: 400 });
    }
    // години роботи — з налаштувань контактів (як і в пікері на сайті)
    const { data: contactsRow } = await supabase.from("settings").select("value").eq("key", "contacts").maybeSingle();
    const [open, close] = parseHours(parseContacts(contactsRow?.value).hours);
    if (time) {
      const t = toMinutes(time);
      if (t < open || t > close - PICKUP_STEP_MIN) {
        return NextResponse.json({ ok: false, error: "pickup_time_invalid" }, { status: 400 });
      }
      // без запасу на приготування: невеликий розсинхрон годинника клієнта не має блокувати замовлення
      if (date === now.date && t < now.minutes) {
        return NextResponse.json({ ok: false, error: "pickup_time_passed" }, { status: 400 });
      }
    } else if (date === now.date && now.minutes >= close) {
      // «по готовності» на сьогодні, коли заклад уже зачинився
      return NextResponse.json({ ok: false, error: "pickup_time_passed" }, { status: 400 });
    }
    schedule = formatSchedule(date, time, delivery === "pickup" ? "по готовності" : "якнайшвидше");
  }

  // ---- Акаунт клієнта (якщо залогінений на сайті) — замовлення потрапить в історію ----
  let userId: string | null = null;
  try {
    const { data: { user } } = await (await createClient()).auth.getUser();
    userId = user?.id ?? null;
  } catch { /* без сесії — гостьове замовлення */ }

  // ---- Авторитетні ціни з БД (захист від підміни ціни на клієнті) ----
  const ids = [...new Set(items.map((i) => i.id).filter((id) => UUID_RE.test(id)))];
  const fromDb = new Map<string, { name: string; price: number }>();
  const promoPrice = new Map<string, number>(); // авторитетна акційна ціна по товару
  if (ids.length) {
    const { data: prods } = await supabase
      .from("products")
      .select("id, name, price, is_available, deleted_at, category:categories(is_active)")
      .in("id", ids);
    for (const p of prods ?? []) {
      // товар у вимкненій категорії на сайті не показується — і замовити його не можна
      const cat = p.category as { is_active: boolean } | { is_active: boolean }[] | null;
      const catActive = (Array.isArray(cat) ? cat[0]?.is_active : cat?.is_active) !== false;
      if (p.is_available && !p.deleted_at && catActive) fromDb.set(p.id, { name: p.name, price: Number(p.price) });
    }
    // активні акції на ці товари — щоб ціна замовлення збігалася з тією, що бачить клієнт
    const { data: promos } = await supabase
      .from("promos")
      .select("product_id, promo_price, is_active, valid_from, valid_until, daily_from, daily_until")
      .in("product_id", ids)
      .eq("is_active", true);
    // ті самі правила, що й на сайті (дати + щоденне вікно за київським часом)
    const rules = new Map<string, PromoRule[]>();
    for (const pr of promos ?? []) {
      if (!pr.product_id) continue;
      const list = rules.get(pr.product_id) ?? [];
      list.push({ price: Number(pr.promo_price), from: pr.valid_from, until: pr.valid_until, dailyFrom: timeToMinutes(pr.daily_from), dailyTo: timeToMinutes(pr.daily_until) });
      rules.set(pr.product_id, list);
    }
    const now = new Date();
    for (const [pid, list] of rules) {
      const db = fromDb.get(pid);
      const pr = db && activePromo(list, db.price, now);
      if (pr) promoPrice.set(pid, pr.price);
    }
  }

  // Кожна позиція мусить резолвитись у доступний товар з БД.
  // Ціна й назва — ВИКЛЮЧНО з БД (ніколи з клієнта), інакше — відмова.
  // Недоступні позиції повертаємо списком — клієнт прибере їх із кошика.
  const badIds = [...new Set(items.filter((i) => !fromDb.has(i.id)).map((i) => i.id))];
  if (badIds.length) {
    return NextResponse.json({ ok: false, error: "item_unavailable", badIds }, { status: 400 });
  }
  const lineItems: { productId: string; name: string; price: number; qty: number }[] = [];
  for (const i of items) {
    const db = fromDb.get(i.id)!;
    const qty = Math.floor(Number(i.qty) || 0);
    if (qty < 1 || qty > MAX_QTY) {
      return NextResponse.json({ ok: false, error: "invalid_qty" }, { status: 400 });
    }
    const promoP = promoPrice.get(i.id);
    lineItems.push({
      productId: i.id,
      name: db.name,
      // акційна ціна, якщо вона є й нижча за каталожну
      price: promoP != null ? Math.min(db.price, promoP) : db.price,
      qty,
    });
  }
  const subtotal = lineItems.reduce((s, i) => s + i.price * i.qty, 0);

  // ---- Промокод (валідація + знижка на сервері) ----
  let promoCodeId: string | null = null;
  let discount = 0;
  const code = promo?.trim().toUpperCase();
  if (code) {
    const { data: pc } = await supabase
      .from("promo_codes")
      .select("id, discount_type, discount_value, is_active, valid_until, usage_limit, used_count")
      .ilike("code", escapeLike(code))
      .maybeSingle();
    const valid = pc && pc.is_active
      && (!pc.valid_until || new Date(pc.valid_until) > new Date())
      && (pc.usage_limit == null || pc.used_count < pc.usage_limit);
    if (valid) {
      promoCodeId = pc!.id;
      const v = Number(pc!.discount_value);
      discount = pc!.discount_type === "percent" ? Math.round((subtotal * v) / 100) : v;
      discount = Math.min(discount, subtotal);
    }
  }

  // ---- Запрошення друга: −10% на перше замовлення від 1500 грн ----
  // Код у полі промокоду (якщо це не звичайний промокод) або — без коду — клієнт, що зареєструвався за посиланням друга.
  let referrerId: string | null = null;
  let referralLine: string | null = null;
  if (!promoCodeId && (code || userId)) {
    try {
      const auto = !code;
      const ref = code ? await findReferrer(supabase, code) : await referrerOfUser(supabase, userId!);
      if (ref) {
        const block = await referralBlock(supabase, ref, { userId, phone });
        const who = esc(firstName(ref.name) ?? "клієнта");
        const codeTxt = auto ? "реєстрація за посиланням" : `код ${esc(code!)}`;
        if (!block && subtotal < REFERRAL_MIN_TOTAL) {
          referralLine = `🎁 <b>Запрошення:</b> від ${who} (${codeTxt}) не застосовано — сума менше ${REFERRAL_MIN_TOTAL} грн`;
        } else if (!block) {
          referrerId = ref.id;
          discount = Math.min(subtotal, Math.round((subtotal * REFERRAL_PERCENT) / 100));
          referralLine = `🎁 <b>Запрошення:</b> від ${who} (${codeTxt}) — −${REFERRAL_PERCENT}% на перше замовлення`;
        } else if (!auto) {
          referralLine = `🎁 <b>Запрошення:</b> ${codeTxt} від ${who} не застосовано — ${block === "self" ? "власний код" : "це не перше замовлення"}`;
        }
      }
    } catch (e) {
      console.error("referral check failed:", (e as Error).message);
    }
  }

  // ---- Сертифікат «Приведи друга» (100 грн на замовлення від 1000 грн) — не разом із промокодом ----
  let certId: string | null = null;
  let certLine: string | null = null;
  if (body.useCertificate === true && userId && !promoCodeId && !referrerId) {
    try {
      const cert = await activeCertificate(supabase, userId);
      if (cert && subtotal >= cert.minOrder && await claimCertificate(supabase, cert.id)) {
        certId = cert.id;
        discount = Math.min(subtotal, cert.amount);
        certLine = `🎟 <b>Сертифікат:</b> −${discount} грн (за запрошеного друга)`;
      } else if (cert) {
        certLine = `🎟 <b>Сертифікат:</b> не застосовано — сума менше ${cert.minOrder} грн`;
      }
    } catch (e) {
      console.error("certificate failed:", (e as Error).message);
    }
  }

  // ---- Доставка ----
  // Вартість доставки рахується менеджером окремо (від 100 грн, залежно від відстані),
  // тому в замовленні delivery_cost = 0, а адреса йде в Telegram/адмінку для прорахунку.
  const deliveryCost = 0;

  const total = Math.max(0, subtotal - discount);

  // ---- Запис замовлення в БД (service role обходить RLS) ----
  let orderId: string | null = null;
  let phoneNorm: string | null = null; // нормалізований номер (рахує БД) — для пошуку акаунта
  let createdAt: string | null = null;  // час запису — від нього рахуємо номер замовлення по рахунку
  let dbSaved = false;
  try {
    const { data: order, error } = await supabase
      .from("orders")
      .insert({
        customer_name: name.trim(),
        phone: phone.trim(),
        delivery_type: delivery,
        address: delivery === "delivery" ? address?.trim() ?? null : null,
        comment: [cutleryText && `Палички: ${cutleryText}`, comment?.trim()].filter(Boolean).join("\n") || null,
        scheduled_date: schedule ? date : null,
        scheduled_time: schedule && time ? time : null,
        user_id: userId,
        subtotal,
        promo_code_id: promoCodeId,
        ...(referrerId ? { referrer_id: referrerId } : {}),
        ...(certId ? { certificate_id: certId } : {}),
        discount,
        delivery_cost: deliveryCost,
        total,
        pd_consent_at: new Date().toISOString(),
        no_call: noCall,
      })
      .select("id, phone_norm, created_at")
      .single();
    if (error) throw error;
    orderId = order.id;
    phoneNorm = order.phone_norm;
    createdAt = order.created_at;

    const { error: itemsErr } = await supabase.from("order_items").insert(
      lineItems.map((i) => ({ order_id: orderId, product_id: i.productId, product_name: i.name, price: i.price, quantity: i.qty }))
    );
    if (itemsErr) throw itemsErr;
    dbSaved = true;
  } catch (e) {
    console.error("order insert failed:", (e as Error).message);
  }
  // ---- Стеження: токен посилання /order/<токен>; якщо цей номер уже підписаний на бота — статуси підуть у Telegram ----
  // Окремим запитом (не в insert): поки міграцію 20261220130000 не застосовано, колонок немає —
  // замовлення все одно має зберегтися, просто без стеження.
  let trackToken: string | null = null;
  let tgLinked = false;
  if (dbSaved && orderId) {
    try {
      const { data: t } = await supabase.from("orders").select("track_token").eq("id", orderId).maybeSingle();
      trackToken = (t as { track_token?: string } | null)?.track_token ?? null;
      if (trackToken && phoneNorm) {
        const { data: tc } = await supabase.from("telegram_clients").select("chat_id")
          .eq("phone_norm", phoneNorm).order("last_seen_at", { ascending: false }).limit(1);
        if (tc?.length) {
          const { error: linkErr } = await supabase.from("orders").update({ tg_chat_id: tc[0].chat_id }).eq("id", orderId);
          tgLinked = !linkErr;
        }
      }
    } catch (e) {
      console.error("order tracking setup failed:", (e as Error).message);
    }
  }

  // сертифікат: привʼязуємо до замовлення, а якщо замовлення не збереглося — повертаємо клієнту
  if (certId) {
    try { if (orderId) await bindCertificate(supabase, certId, orderId); else await releaseCertificate(supabase, certId); }
    catch (e) { console.error("certificate bind failed:", (e as Error).message); }
  }

  // перше замовлення з акаунта: підставляємо ім'я/номер у порожній профіль (номер — непідтверджений)
  if (dbSaved && userId) {
    try {
      const { data: cust } = await supabase.from("customers").select("name, phone").eq("id", userId).maybeSingle();
      if (cust) {
        const patch: Record<string, string> = {};
        if (!cust.name?.trim()) patch.name = name.trim();
        if (!cust.phone?.trim()) patch.phone = phone.trim();
        if (Object.keys(patch).length) {
          const { error: pErr } = await supabase.from("customers").update(patch).eq("id", userId);
          // номер уже в іншому акаунті (один номер — один акаунт): імʼя зберігаємо, номер у профіль не пишемо
          if (pErr && patch.phone && patch.name) await supabase.from("customers").update({ name: patch.name }).eq("id", userId);
        }
      }
    } catch (e) {
      console.error("customer profile fill failed:", (e as Error).message);
    }
  }

  // ---- Чи є в людини акаунт на сайті (для Telegram) ----
  let accountLine = "👤 <b>Акаунт:</b> немає";
  try {
    if (userId) {
      const { data: c } = await supabase.from("customers").select("email").eq("id", userId).maybeSingle();
      accountLine = `👤 <b>Акаунт:</b> замовлено з акаунта${c?.email ? ` (${esc(c.email)})` : ""}`;
    } else if (phoneNorm) {
      const { data: cs } = await supabase.from("customers").select("email").eq("phone_norm", phoneNorm).limit(1);
      if (cs?.length) accountLine = `👤 <b>Акаунт:</b> є на сайті${cs[0].email ? ` (${esc(cs[0].email)})` : ""}, але замовив без входу`;
    }
  } catch { /* не критично — лишаємо «немає» */ }

  // ---- Яке це замовлення по рахунку: у клієнта (акаунт або номер, без скасованих) і загалом на сайті ----
  // Рахуємо «до цього моменту включно» за created_at, а не загальну кількість —
  // щоб два одночасні замовлення не отримали однаковий номер і ювілейне не загубилось.
  let personalNo: number | null = null;
  let monthNo: number | null = null; // яке це замовлення клієнта за календарний місяць (Київ) — для бонусів за повтори
  let siteNo: number | null = null;
  if (dbSaved && createdAt) {
    try {
      const owner = [userId && `user_id.eq.${userId}`, phoneNorm && `phone_norm.eq.${phoneNorm}`].filter(Boolean).join(",");
      // початок місяця за Києвом: опівночі UTC Київ уже на 2–3 год попереду — на стільки й відступаємо
      const [ky, km] = kyivNow(new Date(createdAt)).date.split("-").map(Number);
      const utcMidnight = Date.UTC(ky, km - 1, 1);
      const monthStart = new Date(utcMidnight - kyivNow(new Date(utcMidnight)).minutes * 60_000).toISOString();
      const [mine, month, all] = await Promise.all([
        owner
          ? supabase.from("orders").select("id", { count: "exact", head: true })
              .or(owner).neq("status", "canceled").lte("created_at", createdAt)
          : null,
        owner
          ? supabase.from("orders").select("id", { count: "exact", head: true })
              .or(owner).neq("status", "canceled").lte("created_at", createdAt).gte("created_at", monthStart)
          : null,
        supabase.from("orders").select("id", { count: "exact", head: true }).lte("created_at", createdAt),
      ]);
      personalNo = mine?.count ?? null;
      monthNo = month?.count ?? null;
      siteNo = all.count ?? null;
    } catch { /* не критично — просто без номерів */ }
  }
  const personalLine = personalNo ? `🔢 <b>Замовлення клієнта:</b> ${personalNo === 1 ? "перше" : monthNo ? `№ ${monthNo} цього місяця (№ ${personalNo} загалом)` : `№ ${personalNo}`}` : null;
  const jubileeLines = siteNo && siteNo % 100 === 0
    ? [`🎉🎉🎉 <b>Замовлення № ${siteNo} з сайту!</b> Вітаємо! 🥳\n`]
    : [];

  // ---- Сповіщення в Telegram (за авторитетними цінами) ----
  const lines = lineItems.map((i) => `• ${esc(i.name)} × ${i.qty} — ${i.price * i.qty} грн`);
  const buildMsg = (commentHtml: string, itemLines: string[]) => [
    ...jubileeLines,
    "🍣 <b>НОВЕ ЗАМОВЛЕННЯ</b>",
    "",
    `👤 <b>Ім'я:</b> ${esc(name)}`,
    `📞 <b>Телефон:</b> ${esc(phone)}`,
    noCall ? "📵 <b>НЕ ТЕЛЕФОНУВАТИ</b> — клієнт просить не дзвонити для підтвердження" : null,
    accountLine,
    personalLine,
    `🚚 <b>Спосіб:</b> ${delivery === "delivery" ? "Доставка" : "Самовивіз"}`,
    delivery === "delivery" && address ? `📍 <b>Адреса:</b> ${esc(address)}` : null,
    `🕒 <b>${delivery === "delivery" ? "Доставити" : "Забрати"}:</b> ${esc(schedule || "якнайшвидше")}`,
    cutleryText ? `🥢 <b>Палички:</b> ${cutleryText}` : null,
    certLine,
    referralLine ?? (code ? `🎟 <b>Промокод:</b> ${esc(code)}${discount ? ` (−${discount} грн)` : " (не застосовано)"}` : null),
    commentHtml ? `💬 <b>Коментар:</b> ${commentHtml}` : null,
    "",
    "<b>Позиції:</b>",
    ...itemLines,
    "",
    discount ? `Сума: ${subtotal} грн · Знижка: −${discount} грн` : null,
    deliveryCost > 0 ? `🚚 <b>Доставка:</b> ${deliveryCost} грн` : null,
    `💰 <b>Разом:</b> ${total} грн`,
    !dbSaved ? "\n⚠️ <i>Замовлення не збереглося в БД — перевірте адмінку</i>" : null,
  ]
    .filter(Boolean)
    .join("\n");

  // Telegram не приймає повідомлення довші за 4096 символів: спершу скорочуємо
  // коментар, потім — список позицій (повні дані все одно є в адмінці).
  let commentHtml = comment?.trim() ? esc(comment.trim()) : "";
  let itemLines = lines;
  let msg = buildMsg(commentHtml, itemLines);
  if (msg.length > TG_LIMIT && commentHtml) {
    commentHtml = cutEscaped(commentHtml, Math.max(100, commentHtml.length - (msg.length - TG_LIMIT)));
    msg = buildMsg(commentHtml, itemLines);
  }
  for (let keep = lines.length - 1; msg.length > TG_LIMIT && keep > 0; keep--) {
    itemLines = [...lines.slice(0, keep), `… та ще ${lines.length - keep} поз. (див. адмінку)`];
    msg = buildMsg(commentHtml, itemLines);
  }

  // під повідомленням — кнопки статусу (лише якщо замовлення є в базі: інакше міняти нічого)
  const staffMsgId = await sendTelegramMessageId(msg, dbSaved && orderId ? { reply_markup: orderKeyboard(orderId, "new") } : {});
  const sent = staffMsgId !== null;
  if (staffMsgId && dbSaved && orderId) {
    // окремим запитом: поки міграцію 20261220170000 не застосовано, колонки немає — замовлення це не ламає
    const { error: msgErr } = await supabase.from("orders").update({ staff_msg_id: staffMsgId }).eq("id", orderId);
    if (msgErr) console.error("order staff_msg_id:", msgErr.message);
  }

  // замовлення нікуди не дійшло (ні БД, ні Telegram) — чесна помилка, клієнт НЕ очистить кошик
  if (!dbSaved && !sent) {
    return NextResponse.json({ ok: false, error: "save_failed" }, { status: 502 });
  }

  // Пуш персоналу (застосунок «SS Адмінка») — після відповіді клієнту, щоб не затримувати оформлення
  if (dbSaved) {
    after(() => notifyStaffNewOrder({ id: orderId, total, delivery, name: name.trim(), when: schedule || null, items: lineItems.length }));
    // клієнт уже в боті — одразу пишемо йому «замовлення отримано»
    if (tgLinked && orderId) { const id = orderId; after(() => notifyCustomerOrder(id, "received")); }
  }

  // серверна сума — клієнт покаже її, якщо вона відрізняється від тієї, що бачив у кошику;
  // trackToken — посилання стеження (null, якщо замовлення не збереглося в БД); telegram — статуси вже йдуть у бот
  return NextResponse.json({ ok: true, orderId, total, trackToken, telegram: tgLinked });
}
