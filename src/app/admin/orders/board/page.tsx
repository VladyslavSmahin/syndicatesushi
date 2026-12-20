import { redirect } from "next/navigation";

// Дошка замовлень тепер — головна адмінки (/admin). Старі посилання, закладки й пуші ведуть туди ж,
// фільтр дати (?date=…) зберігаємо.
export default async function OrdersBoardRedirect({ searchParams }: { searchParams: Promise<{ date?: string }> }) {
  const { date } = await searchParams;
  redirect(date && /^(all|\d{4}-\d{2}-\d{2})$/.test(date) ? `/admin?date=${date}` : "/admin");
}
