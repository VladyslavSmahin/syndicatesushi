import { SETS_CATEGORY } from "@/lib/categorySeo";
import type { Product } from "@/lib/types";

/** Сети — від дорогих до дешевих (за ціною, яку бачить клієнт, тобто з урахуванням акції).
 *  Решта товарів лишається на своїх місцях; за однакової ціни порядок з адмінки зберігається. */
export function sortSetsByPrice(catalog: Product[]): Product[] {
  const sets = catalog.filter((p) => p.category === SETS_CATEGORY).sort((a, b) => b.price - a.price);
  let i = 0;
  return catalog.map((p) => (p.category === SETS_CATEGORY ? sets[i++] : p));
}
