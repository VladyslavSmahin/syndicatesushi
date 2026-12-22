import "server-only";

// Концепція програми лояльності для /admin/loyalty. Лише сервер: тут фінанси бізнесу, у клієнтський бандл
// не потрапляє — сторінка віддає пункти тільки адміну. Джерело — docs/business/loyalty-concept-v0.1.html
// і BUSINESS.md. `key` пункту — прив'язка коментарів (таблиця loyalty_comments): не перейменовувати.
//
// kind — як показати пункт: kpi — плитка з великим числом, level — сходинка рівня (amount — поріг),
// step — крок місячної механіки, row — рядок списку. Сусідні пункти одного kind ідуть однією сіткою.

export type LoyaltyTag = "власники" | "перевірено" | "підтвердити" | "гіпотеза";
export type LoyaltyItem = {
  key: string;
  kind: "kpi" | "level" | "step" | "row";
  title: string;
  value?: string;
  amount?: number;
  /** поріг цього ж рівня для працівника (персонал бере зі знижкою, тож набирає на 50% більше) */
  staff?: number;
  text?: string;
  tag?: LoyaltyTag;
  bars?: { label: string; value: number; caption: string }[];
};
export type LoyaltySection = { key: string; title: string; note?: string; items: LoyaltyItem[] };

/** Чек для оцінки «скільки замовлень до рівня» — орієнтир власників */
export const LOYALTY_CHECK = 1000;

export const LOYALTY_SECTIONS: LoyaltySection[] = [
  {
    key: "numbers",
    title: "Показники",
    items: [
      { key: "numbers.turnover", kind: "kpi", title: "Оборот / міс", value: "~500 000 ₴", tag: "власники" },
      { key: "numbers.orders", kind: "kpi", title: "Замовлень / міс", value: "500+", tag: "власники" },
      { key: "numbers.check", kind: "kpi", title: "Середній чек", value: "950–1 000 ₴", tag: "власники" },
      { key: "numbers.check-site", kind: "kpi", title: "Середній чек на сайті", value: "1 051 ₴", text: "медіана 965 ₴ · 117 замовлень, 12.06–06.11", tag: "перевірено" },
      { key: "numbers.profit", kind: "kpi", title: "Чистий прибуток", value: "17–20%", text: "~85–100 тис ₴ / міс", tag: "власники" },
      { key: "numbers.repeat", kind: "kpi", title: "Повертаються", value: "~60%", text: "постійний — 2–3 замовлення / міс", tag: "власники" },
      { key: "numbers.promo", kind: "kpi", title: "Акційних замовлень", value: "15–20%", tag: "власники" },
      { key: "numbers.sets", kind: "kpi", title: "Собівартість сетів", value: "~80%", text: "маржа ~20% до інших витрат", tag: "власники" },
      { key: "numbers.premium", kind: "kpi", title: "Преміальний рол", value: "350 → 500 ₴", text: "собівартість → ціна", tag: "власники" },
      { key: "numbers.packing", kind: "kpi", title: "Пакування", value: "~50 ₴", text: "на замовлення", tag: "власники" },
      { key: "numbers.courier", kind: "kpi", title: "Кур'єр", value: "30–50 ₴", text: "чи покриває його доставка — з'ясувати", tag: "власники" },
      { key: "numbers.statuses", kind: "kpi", title: "У статусі «new»", value: "116 / 120", text: "оплачені замовлення поки не відрізнити", tag: "перевірено" },
    ],
  },
  {
    key: "levels",
    title: "Постійні досягнення",
    note: "За оплаченим оборотом через сайт за весь час. Подарунок — до наступного замовлення. Клієнтові подарунки наперед не називаємо: на сайті лише «тут буде подарунок». Що саме дарувати — видно тут, і це можна міняти по ситуації. Подарунки — від Насті (20.12), погоджено 21.12.",
    items: [
      { key: "levels.beginner", kind: "level", title: "Початківець", amount: 2000, staff: 3000, text: "Вода" },
      { key: "levels.bronze", kind: "level", title: "Бронза", amount: 5000, staff: 7500, text: "Філадельфія з лососем" },
      { key: "levels.silver", kind: "level", title: "Срібло", amount: 10000, staff: 15000, text: "Бургер з лососем" },
      { key: "levels.gold", kind: "level", title: "Золото", amount: 20000, staff: 30000, text: "Сет Syndicate" },
      { key: "levels.platinum", kind: "level", title: "Платина", amount: 35000, staff: 52500, text: "Сет «Нічний» на 4 роли" },
      { key: "levels.diamond", kind: "level", title: "Діамант", amount: 50000, staff: 75000, text: "Сет Syndicate на 4 роли" },
      { key: "levels.vip", kind: "level", title: "VIP", amount: 80000, staff: 120000, text: "Сет XXL на 8 ролів і VIP-статус (назавжди)" },
    ],
  },
  {
    key: "vip",
    title: "VIP-статус",
    items: [
      { key: "vip.threshold", kind: "kpi", title: "Поріг", value: "80 000 ₴", text: "за весь час, а не за місяць чи рік · персонал — 120 000 ₴" },
      { key: "vip.confirm", kind: "kpi", title: "Підтвердження", value: "Не потрібне", text: "поки що статус дається раз і не знімається" },
      {
        key: "vip.compare",
        kind: "kpi",
        title: "Замовлень на місяць, якби поріг був за рік",
        text: "при чеку 950 ₴ · зараз поріг — за весь час, це лише для порівняння",
        bars: [
          { label: "30 000 ₴", value: 2.6, caption: "2,6" },
          { label: "50 000 ₴", value: 4.4, caption: "4,4" },
          { label: "80 000 ₴", value: 7, caption: "7" },
        ],
      },
      { key: "vip.perks", kind: "row", title: "Привілеї", text: "День народження, періодичні подарунки, закриті пропозиції. Без великої постійної знижки." },
    ],
  },
  {
    key: "monthly",
    title: "Повторні замовлення за місяць",
    note: "Лічильник обнуляється 1-го числа. Рахуються видані замовлення від 2 000 ₴. Знижка діє на наступне замовлення, будь-яке. Яке це замовлення клієнта за місяць — видно в повідомленні про замовлення в Telegram.",
    items: [
      { key: "monthly.1-2", kind: "step", title: "1–2", text: "Лише прогрес" },
      { key: "monthly.3", kind: "step", title: "3", text: "Вода в подарунок" },
      { key: "monthly.4", kind: "step", title: "4", text: "Знижка −5% на замовлення" },
      { key: "monthly.5", kind: "step", title: "5", text: "Знижка −10% на замовлення" },
      {
        key: "monthly.small-checks",
        kind: "row",
        title: "Невеликий чек — скромніший подарунок",
        text: "Замовлення до 2 000 ₴ у лічильник не йдуть. Чи давати за дрібні замовлення щось скромніше — не вирішено. Ідея Кості: сувеніри з 3D-принтера (брелоки тощо).",
        tag: "підтвердити",
      },
      { key: "monthly.one-reward", kind: "row", title: "Скільки нагород за місяць", text: "Зараз клієнт отримує кожен крок: 3-тє, 4-те і 5-те замовлення. Лишити так чи давати одну — за найвищим кроком?", tag: "підтвердити" },
      { key: "monthly.stage", kind: "row", title: "Запуск", text: "Рахуємо з грудня 2026. Усе видається вручну: Клієнти → Подарунки. Знижку −5% / −10% сайт сам не застосовує — її дає співробітник." },
    ],
  },
  {
    key: "rules",
    title: "Правила",
    items: [
      { key: "rules.channel", kind: "row", title: "Хто бере участь", text: "Поки що всі замовлення на номер телефону — і з акаунта, і без реєстрації. У картці клієнта видно, скільки з акаунта, а скільки без." },
      { key: "rules.progress", kind: "row", title: "Що йде в прогрес", text: "Лише замовлення зі статусом «Видано», за весь час. Сума товарів без доставки; оплачене сертифікатом чи з промокодом теж рахується." },
      { key: "rules.rewards", kind: "row", title: "Термін нагороди", text: "Поки що не згоряє. Видає співробітник вручну: Клієнти → Подарунки → «Видано»." },
      { key: "rules.stacking", kind: "row", title: "Не сумується", text: "Знижка за повтори не поєднується з акцією, промокодом і сертифікатом." },
    ],
  },
  {
    key: "extra",
    title: "Додаткові механіки",
    items: [
      { key: "extra.signup", kind: "row", title: "Реєстрація", text: "Невеликий бонус." },
      { key: "extra.first-order", kind: "row", title: "Перше замовлення", text: "Невеликий подарунок, не дорогий." },
      { key: "extra.birthday", kind: "row", title: "День народження", text: "У концепції — для VIP; в ідеях — −10% кожному.", tag: "підтвердити" },
      { key: "extra.review", kind: "row", title: "Відгук", text: "Невеликий бонус, раз за відгук." },
      { key: "extra.site", kind: "row", title: "Замовлення через сайт", text: "Окрема мотивація замість Instagram і телефону." },
      { key: "extra.referral", kind: "row", title: "Запроси друга", text: "Не пріоритет." },
    ],
  },
  {
    key: "staff",
    title: "Персонал",
    items: [
      { key: "staff.count", kind: "kpi", title: "Працівників", value: "7", text: "окремо в статистиці" },
      { key: "staff.discount", kind: "kpi", title: "Знижка", value: "15%", text: "звичайне меню, без акцій і сумування" },
      { key: "staff.loyalty", kind: "kpi", title: "Пороги для персоналу", value: "+50%", text: "щоб отримати той самий рівень, працівник набирає в півтора раза більше: 80 000 → 120 000 ₴" },
      { key: "staff.sets", kind: "row", title: "Ризик на сетах", text: "Собівартість ~80% — знижка 15% майже з'їдає маржу. Модель (знижка / програма / вибір) — погодити." },
    ],
  },
  {
    key: "todo",
    title: "До запуску",
    items: [
      { key: "todo.costs", kind: "row", title: "Собівартість кожного подарунка" },
      { key: "todo.margins", kind: "row", title: "Валовий прибуток: роли, сети, преміум; реальна доставка" },
      { key: "todo.budget", kind: "row", title: "Бюджет програми на місяць" },
      { key: "todo.thresholds", kind: "row", title: "Пороги рівнів і VIP на реальних даних" },
      { key: "todo.statuses", kind: "row", title: "Закривати замовлення у «виконано»" },
      { key: "todo.abuse", kind: "row", title: "Захист від зловживань" },
    ],
  },
];
