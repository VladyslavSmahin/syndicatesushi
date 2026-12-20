import type { Metadata } from "next";
import { notFound } from "next/navigation";
import InfoPageShell from "@/components/InfoPageShell";
import OrderTrack from "@/components/OrderTrack";
import { fetchTrackedOrder } from "@/lib/orderTrack.server";
import { UUID_RE } from "@/lib/orderStatus";

// Сторінка стеження за замовленням за секретним посиланням (без входу в акаунт).
// Не кешуємо й не індексуємо: статус живий, а посилання — особисте.
export const dynamic = "force-dynamic";
export const metadata: Metadata = {
  title: "Ваше замовлення — Sushi Syndicate",
  robots: { index: false, follow: false },
};

export default async function OrderPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  if (!UUID_RE.test(token)) notFound();
  const order = await fetchTrackedOrder(token);
  if (!order) notFound();
  return (
    <InfoPageShell title="Ваше замовлення">
      <OrderTrack token={token} initial={order} />
    </InfoPageShell>
  );
}
