import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { hhmm, isOrderStatus, type OrderStatus } from "@/lib/orderStatus";

/** Те, що бачить клієнт за посиланням стеження (без персональних даних). */
export interface TrackedOrder {
  status: OrderStatus;
  deliveryType: "delivery" | "pickup";
  readyTime: string | null;
  paid: boolean;
  total: number;
  createdAt: string;
  scheduledDate: string | null;
  scheduledTime: string | null;
  /** клієнт уже підписаний на статус у Telegram */
  telegram: boolean;
  items: { name: string; quantity: number }[];
}

export async function fetchTrackedOrder(token: string): Promise<TrackedOrder | null> {
  const { data: o, error } = await createAdminClient()
    .from("orders")
    .select("status, delivery_type, ready_time, paid_at, total, created_at, scheduled_date, scheduled_time, tg_chat_id, items:order_items(product_name, quantity)")
    .eq("track_token", token)
    .maybeSingle();
  if (error) { console.error("order track:", error.message); return null; }
  if (!o || !isOrderStatus(o.status)) return null;
  return {
    status: o.status,
    deliveryType: o.delivery_type === "delivery" ? "delivery" : "pickup",
    readyTime: hhmm(o.ready_time),
    paid: !!o.paid_at,
    total: Number(o.total),
    createdAt: o.created_at,
    scheduledDate: o.scheduled_date,
    scheduledTime: hhmm(o.scheduled_time),
    telegram: o.tg_chat_id != null,
    items: ((o.items ?? []) as { product_name: string; quantity: number }[]).map((i) => ({ name: i.product_name, quantity: i.quantity })),
  };
}
