"use client";

import { useEffect, useMemo, useState } from "react";
import Modal from "@/components/admin/Modal";
import AdminSelect from "@/components/admin/AdminSelect";
import OrderHandle from "@/components/admin/OrderHandle";
import { useDragOrder } from "@/components/admin/useDragOrder";
import CatalogDownloadModal from "@/components/admin/CatalogDownloadModal";
import { downscaleImage } from "@/lib/clientImage";
import { computePortion, sumPortions } from "@/features/nutrition";
import {
  useDbProducts, useDbIngredients, useDbCategories, useDbSubcategories,
  dbCreateProduct, dbUpdateProduct, dbSetAvailable, dbSetShowInMenu, dbSoftDelete, dbCreateIngredient, dbUploadImage, dbReorderProducts,
  type DbProduct, type ProductInput,
} from "@/features/admin/db";
import { useAdminAuth } from "@/features/admin/AdminAuthContext";
import BulkPriceTool from "@/components/admin/BulkPriceTool";
import { dbLogPriceChange } from "@/features/admin/priceHistory";
import type { Badge } from "@/lib/types";
import s from "@/components/admin/admin.module.css";

const BADGES: Badge[] = ["", "ХІТ", "НОВЕ"];
const SET_SLUG = "сети";
const ROLL_SLUG = "роли";

interface Draft {
  categoryId: string; subcategoryId: string;
  name: string; price: number; weight: string; pieces: string; badge: Badge;
  desc: string; composition: string; fullDesc: string; photo: string | null; isAvailable: boolean; showInMenu: boolean;
  ingredientIds: string[]; ingredientGrams: Record<string, number>; setItemIds: string[];
}

const emptyDraft = (categoryId: string): Draft => ({
  categoryId, subcategoryId: "", name: "", price: 0, weight: "", pieces: "", badge: "",
  desc: "", composition: "", fullDesc: "", photo: null, isAvailable: true, showInMenu: true,
  ingredientIds: [], ingredientGrams: {}, setItemIds: [],
});

const toInput = (d: Draft): ProductInput => ({
  categoryId: d.categoryId || null, subcategoryId: d.subcategoryId || null,
  name: d.name.trim(), price: d.price, weight: d.weight, pieces: d.pieces, badge: d.badge,
  desc: d.desc, composition: d.composition, fullDesc: d.fullDesc, photo: d.photo, isAvailable: d.isAvailable, showInMenu: d.showInMenu,
  ingredientIds: d.ingredientIds, ingredientGrams: d.ingredientGrams, setItemIds: d.setItemIds,
});

export default function ProductsPage() {
  const { products: dbProducts, loading, refetch } = useDbProducts();
  // локальна копія — щоб перетягування відображалось миттєво, до відповіді БД
  const [products, setProducts] = useState<DbProduct[]>([]);
  useEffect(() => { setProducts(dbProducts); }, [dbProducts]);
  const { ingredients, refetch: refetchIngredients } = useDbIngredients();
  const { categories } = useDbCategories();
  const { subcategories } = useDbSubcategories();
  const { user } = useAdminAuth();
  const isAdmin = user?.role === "admin";

  const [editing, setEditing] = useState<DbProduct | null>(null);
  // телефон: рядки товарів згорнуті (назва, ціна, дії); тап по назві — розгорнути склад/наявність/вагу
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const toggleExpanded = (id: string) =>
    setExpanded((prev) => { const n = new Set(prev); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const [draft, setDraft] = useState<Draft | null>(null);
  const [newIng, setNewIng] = useState("");
  const [saving, setSaving] = useState(false);
  const [photoBusy, setPhotoBusy] = useState(false);
  const [showCatalog, setShowCatalog] = useState(false);
  const [catFilter, setCatFilter] = useState<string>("all"); // id категорії | "all" | "__none__"
  const [subFilter, setSubFilter] = useState<string>("all"); // id підкатегорії | "all" | "__none__"
  const [query, setQuery] = useState("");
  // ?q=… — перехід зі статистики (топ товарів) одразу з пошуком
  useEffect(() => {
    const q = new URLSearchParams(window.location.search).get("q");
    if (q) setQuery(q);
  }, []);
  const [badgeFilter, setBadgeFilter] = useState<string>("all"); // "all" | "__any__" | "__none__" | Badge
  const pickCat = (id: string) => { setCatFilter(id); setSubFilter("all"); };

  const active = useMemo(() => products.filter((p) => !p.deletedAt), [products]);
  const setyCat = useMemo(() => categories.find((c) => c.slug === SET_SLUG), [categories]);
  const roliCat = useMemo(() => categories.find((c) => c.slug === ROLL_SLUG), [categories]);

  const draftSubs = useMemo(
    () => (draft ? subcategories.filter((sc) => sc.categoryId === draft.categoryId) : []),
    [subcategories, draft]
  );
  const ingById = useMemo(() => new Map(ingredients.map((i) => [i.id, i] as const)), [ingredients]);
  const prodById = useMemo(() => new Map(products.map((p) => [p.id, p] as const)), [products]);
  const portion = draft ? computePortion(draft.ingredientGrams, ingById) : null;

  // сумарна грамовка порції (сума грамовок інгредієнтів); 0 якщо не задано
  const totalGrams = (p: DbProduct) => Object.values(p.ingredientGrams).reduce((sum, g) => sum + (Number(g) || 0), 0);
  // вага сета рахується автоматично як сума грамовок ролів, що до нього входять
  const setGramsTotal = (ids: string[]) =>
    ids.reduce((sum, id) => { const r = prodById.get(id); return sum + (r ? totalGrams(r) : 0); }, 0);
  // авто-грамовка (реальна сума): для сета — сума ролів, для решти — сума інгредієнтів
  const displayGrams = (p: DbProduct) => (p.setItemIds.length ? setGramsTotal(p.setItemIds) : totalGrams(p));
  // що показувати як вагу: ручне значення поля «Вага» = істина; авто — лише фолбек
  const effectiveWeight = (p: DbProduct) => p.weight.trim() || `${displayGrams(p)} г`;

  const isSetDraft = !!draft && !!setyCat && draft.categoryId === setyCat.id;
  // авто-вага драфта: для сета — сума ролів, для решти — сума грамовок інгредієнтів.
  // КБЖУ рахується окремо з грамів, тож ручна правка поля «Вага» його не змінює.
  const draftSetGrams = draft ? setGramsTotal(draft.setItemIds) : 0;
  // КБЖУ сета = сума порцій ролів, що входять до нього (так само рахує сайт і PDF-каталог)
  const draftSetPortion = draft
    ? sumPortions(draft.setItemIds
        .map((id) => prodById.get(id))
        .filter((r): r is DbProduct => !!r)
        .map((r) => computePortion(r.ingredientGrams, ingById)))
    : null;
  const draftAutoWeight = isSetDraft ? draftSetGrams : (portion?.weight ?? 0);
  // доступні роли для складу сету (категорія «Роли», не сам редагований сет)
  const rollOptions = useMemo(
    () => active.filter((p) => roliCat && p.categoryId === roliCat.id && p.id !== editing?.id)
      .sort((a, b) => a.name.localeCompare(b.name, "uk")),
    [active, roliCat, editing]
  );

  const ingName = (id: string) => ingredients.find((i) => i.id === id)?.name ?? "";
  const prodName = (id: string) => prodById.get(id)?.name ?? "—";

  // товари обраної категорії (база для підкатегорійних чипів) та її підкатегорії
  const catProducts = useMemo(
    () => (catFilter !== "all" && catFilter !== "__none__" ? active.filter((p) => p.categoryId === catFilter) : []),
    [active, catFilter]
  );
  const activeSubs = useMemo(
    () => (catFilter !== "all" && catFilter !== "__none__" ? subcategories.filter((sc) => sc.categoryId === catFilter) : []),
    [subcategories, catFilter]
  );

  // фільтр за категорією + підкатегорією + пошук + групування
  const filtered = useMemo(() => {
    let list = active;
    if (catFilter === "__none__") list = list.filter((p) => !p.categoryId);
    else if (catFilter !== "all") {
      list = list.filter((p) => p.categoryId === catFilter);
      if (subFilter === "__none__") list = list.filter((p) => !p.subcategoryId);
      else if (subFilter !== "all") list = list.filter((p) => p.subcategoryId === subFilter);
    }
    if (badgeFilter === "__any__") list = list.filter((p) => !!p.badge);
    else if (badgeFilter === "__none__") list = list.filter((p) => !p.badge);
    else if (badgeFilter !== "all") list = list.filter((p) => p.badge === badgeFilter);
    const q = query.trim().toLowerCase();
    if (q) {
      list = list.filter((p) =>
        p.name.toLowerCase().includes(q) ||
        p.composition.toLowerCase().includes(q) ||
        p.setItemIds.some((id) => prodById.get(id)?.name.toLowerCase().includes(q)) ||
        p.ingredientIds.some((id) => ingredients.find((i) => i.id === id)?.name.toLowerCase().includes(q))
      );
    }
    return list;
  }, [active, catFilter, subFilter, query, prodById, ingredients, badgeFilter]);
  const groups = useMemo(() => {
    const gs = categories
      .map((c) => ({ id: c.id, name: c.name, items: filtered.filter((p) => p.categoryId === c.id) }))
      .filter((g) => g.items.length);
    const noCat = filtered.filter((p) => !p.categoryId);
    if (noCat.length) gs.push({ id: "__none__", name: "Без категорії", items: noCat });
    return gs;
  }, [categories, filtered]);

  // Перетягування рядків міняє sort_order у межах групи (категорії).
  // Під час пошуку вимкнено: видно лише частину групи, і порядок би поплив.
  const reorderLocked = !!query.trim();
  const applyOrder = async (ids: string[]) => {
    setProducts((prev) => {
      const byId = new Map(prev.map((p) => [p.id, p] as const));
      const moved = ids.map((id) => byId.get(id)).filter((p): p is DbProduct => !!p);
      const rest = prev.filter((p) => !ids.includes(p.id));
      // ставимо перевпорядковану групу на місце першого її елемента
      const at = prev.findIndex((p) => ids.includes(p.id));
      const next = [...rest];
      next.splice(at, 0, ...moved);
      return next;
    });
    await dbReorderProducts(ids);
    refetch();
  };
  const drag = useDragOrder(applyOrder);

  const openNew = () => {
    setEditing(null);
    const cat = catFilter !== "all" && catFilter !== "__none__" ? catFilter : categories[0]?.id ?? "";
    setDraft(emptyDraft(cat));
  };
  const openEdit = (p: DbProduct) => {
    setEditing(p);
    setDraft({
      categoryId: p.categoryId ?? "", subcategoryId: p.subcategoryId ?? "",
      name: p.name, price: p.price, weight: p.weight, pieces: p.pieces, badge: p.badge,
      desc: p.desc, composition: p.composition, fullDesc: p.fullDesc, photo: p.photo, isAvailable: p.isAvailable, showInMenu: p.showInMenu,
      ingredientIds: [...p.ingredientIds], ingredientGrams: { ...p.ingredientGrams }, setItemIds: [...p.setItemIds],
    });
  };
  const close = () => { setDraft(null); setEditing(null); setNewIng(""); };

  // «Склад» формується автоматично з обраних інгредієнтів (для сетів — з ролів)
  const compositionAuto = !draft
    ? ""
    : (setyCat && draft.categoryId === setyCat.id)
      ? setComposition(draft.setItemIds.map((id) => prodById.get(id)?.name ?? "").filter(Boolean))
      : draft.ingredientIds.map((id) => ingName(id)).filter(Boolean).join(", ").toLowerCase();

  const save = async () => {
    if (!draft || !draft.name.trim()) return;
    setSaving(true);
    // якщо «Вага» не задана вручну — підставляємо авто-розрахунок (сума ролів / інгредієнтів)
    const weight = draft.weight.trim() || (draftAutoWeight > 0 ? `${draftAutoWeight} г` : "");
    const input = { ...toInput(draft), weight, composition: compositionAuto };
    const err = editing ? await dbUpdateProduct(editing.id, input) : await dbCreateProduct(input);
    setSaving(false);
    if (err) { alert("Помилка збереження: " + err); return; }
    if (editing && draft.price !== editing.price) {
      await dbLogPriceChange("single", editing.name, [{ productId: editing.id, name: editing.name, from: editing.price, to: draft.price }]);
    }
    close();
    refetch();
  };

  const toggleAvailable = async (p: DbProduct) => { await dbSetAvailable(p.id, !p.isAvailable); refetch(); };
  const toggleShowInMenu = async (p: DbProduct) => { await dbSetShowInMenu(p.id, !p.showInMenu); refetch(); };
  const remove = async (p: DbProduct) => { await dbSoftDelete(p.id); refetch(); };

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => (d ? { ...d, [k]: v } : d));

  const handlePhotoFile = async (file?: File) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) { alert("Оберіть зображення."); return; }
    // завантаження в R2 з конвертацією у WebP; у БД зберігається URL
    setPhotoBusy(true);
    // стискаємо у браузері до відправки (обхід ліміту тіла запиту Vercel ~4.5 МБ)
    const prepared = await downscaleImage(file, 1600, 0.82);
    if (prepared.size > 4 * 1024 * 1024) {
      setPhotoBusy(false);
      alert("Фото завелике навіть після стиснення. Оберіть інше або менше за розміром.");
      return;
    }
    const r = await dbUploadImage(prepared, "products");
    setPhotoBusy(false);
    if (r.error) { alert("Помилка завантаження: " + r.error); return; }
    set("photo", r.url ?? null);
  };

  const toggleIng = (id: string) =>
    setDraft((d) => {
      if (!d) return d;
      const has = d.ingredientIds.includes(id);
      const grams = { ...d.ingredientGrams };
      if (has) delete grams[id];
      return { ...d, ingredientIds: has ? d.ingredientIds.filter((x) => x !== id) : [...d.ingredientIds, id], ingredientGrams: grams };
    });

  const setGram = (id: string, value: string) =>
    setDraft((d) => {
      if (!d) return d;
      const grams = { ...d.ingredientGrams };
      if (value.trim() === "") delete grams[id]; else grams[id] = Number(value);
      return { ...d, ingredientGrams: grams };
    });

  const addNewIngredient = async () => {
    const n = newIng.trim();
    if (!n) return;
    const existing = ingredients.find((i) => i.name.toLowerCase() === n.toLowerCase());
    const ing = existing ?? (await dbCreateIngredient(n));
    if (!ing) { alert("Не вдалося додати інгредієнт"); return; }
    if (!existing) await refetchIngredients();
    setDraft((d) => (d && !d.ingredientIds.includes(ing.id) ? { ...d, ingredientIds: [...d.ingredientIds, ing.id] } : d));
    setNewIng("");
  };

  // один і той самий рол можна додати кілька разів — прибираємо за позицією у списку
  const addSetItem = (id: string) => setDraft((d) => (d && id ? { ...d, setItemIds: [...d.setItemIds, id] } : d));
  const removeSetItemAt = (index: number) =>
    setDraft((d) => (d ? { ...d, setItemIds: d.setItemIds.filter((_, i) => i !== index) } : d));
  const setItemsTotal = draft ? draft.setItemIds.reduce((sum, id) => sum + (prodById.get(id)?.price ?? 0), 0) : 0;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 20 }}>
      <BulkPriceTool products={active} ingredients={ingredients} categories={categories} subcategories={subcategories} onApplied={refetch} />

      {/* фільтр за категорією — на телефоні слайдер в один рядок */}
      <div className={s.presetRow}>
        <button className={`chip square ${catFilter === "all" ? "active" : ""}`} onClick={() => pickCat("all")}>
          Усі ({active.length})
        </button>
        {categories.map((c) => {
          const n = active.filter((p) => p.categoryId === c.id).length;
          if (!n) return null;
          return (
            <button key={c.id} className={`chip square ${catFilter === c.id ? "active" : ""}`} onClick={() => pickCat(c.id)}>
              {c.name} ({n})
            </button>
          );
        })}
      </div>

      {/* фільтр за підкатегорією (як на сайті) — горизонтальний слайдер в один рядок */}
      {activeSubs.length > 0 && (
        <div style={{ display: "flex", gap: 8, alignItems: "center", overflowX: "auto", flexWrap: "nowrap", paddingLeft: 4, paddingBottom: 4, scrollbarWidth: "thin" }}>
          <button className={`chip square ${subFilter === "all" ? "active" : ""}`} style={{ flexShrink: 0 }} onClick={() => setSubFilter("all")}>
            Усі ({catProducts.length})
          </button>
          {activeSubs.map((sc) => {
            const n = catProducts.filter((p) => p.subcategoryId === sc.id).length;
            if (!n) return null;
            return (
              <button key={sc.id} className={`chip square ${subFilter === sc.id ? "active" : ""}`} style={{ flexShrink: 0 }} onClick={() => setSubFilter(sc.id)}>
                {sc.name} ({n})
              </button>
            );
          })}
          {(() => {
            const n = catProducts.filter((p) => !p.subcategoryId).length;
            return n ? (
              <button className={`chip square ${subFilter === "__none__" ? "active" : ""}`} style={{ flexShrink: 0 }} onClick={() => setSubFilter("__none__")}>
                Без підкатегорії ({n})
              </button>
            ) : null;
          })()}
        </div>
      )}

      <div className={s.card}>
        {/* шапка: телефон — 2 компактні рядки (назва + кнопки / пошук + бейдж), ПК — один рядок */}
        <div className={`${s.cardHead} ${s.prodHead}`}>
          <div className={s.cardTitle} style={{ gridArea: "title" }}>Товари ({filtered.length})</div>
          <div className={s.prodHeadActions}>
            <button className={`${s.btn} ${s.btnGhost} ${s.btnSmall}`} onClick={() => setShowCatalog(true)} disabled={!products.length}
              title="Завантажити каталог у PDF" aria-label="Каталог PDF">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden style={{ marginRight: 4, verticalAlign: "-2px" }}>
                <path d="M12 3v12M7 10l5 5 5-5M5 21h14" />
              </svg>PDF
            </button>
            <button className={`${s.btn} ${s.btnSmall}`} onClick={openNew} disabled={!categories.length}>+ Товар</button>
          </div>
          <div className={s.prodHeadFilters}>
            <div style={{ position: "relative", flex: 1, minWidth: 0 }}>
              <input className={s.input} placeholder="Пошук за назвою / складом…" value={query}
                onChange={(e) => setQuery(e.target.value)} style={{ width: "100%", paddingRight: query ? 30 : undefined }} />
              {query && (
                <button type="button" onClick={() => setQuery("")} aria-label="Очистити"
                  style={{ position: "absolute", right: 8, top: "50%", transform: "translateY(-50%)", background: "transparent", border: "none", color: "var(--text-secondary)", cursor: "pointer", fontSize: 16, lineHeight: 1 }}>×</button>
              )}
            </div>
            <div style={{ flex: "0 0 136px" }}>
              <AdminSelect
                value={badgeFilter}
                onChange={setBadgeFilter}
                options={[
                  { value: "all", label: "Усі бейджі" },
                  { value: "__any__", label: `З бейджем (${active.filter((p) => p.badge).length})` },
                  ...BADGES.filter(Boolean).map((b) => ({ value: b, label: `${b} (${active.filter((p) => p.badge === b).length})` })),
                  { value: "__none__", label: `Без бейджа (${active.filter((p) => !p.badge).length})` },
                ]}
              />
            </div>
          </div>
        </div>
        <div className={s.tableWrap}>
          <table className={s.table}>
            <thead>
              <tr><th>Назва</th><th>Ціна</th><th>Склад</th><th>Бейдж</th><th>В наявності</th><th>В меню</th><th style={{ textAlign: "right" }}>Дії</th></tr>
            </thead>
            <tbody>
              {loading ? (
                <tr><td colSpan={7} style={{ padding: 20, color: "var(--text-secondary)" }}>Завантаження…</td></tr>
              ) : groups.length === 0 ? (
                <tr><td colSpan={7} style={{ padding: 20, color: "var(--text-secondary)" }}>Немає товарів.</td></tr>
              ) : groups.map((g) => {
                const ids = g.items.map((p) => p.id);
                return (
                <GroupRows key={g.id} name={g.name} count={g.items.length}>
                  {g.items.map((p, i) => (
                    <tr
                      key={p.id}
                      {...(reorderLocked ? {} : drag.rowProps(ids, p.id))}
                      className={`${s.rowCollapsible} ${expanded.has(p.id) ? s.rowOpen : ""} ${drag.dragId === p.id ? s.dragging : ""} ${drag.overId === p.id ? s.dropTarget : ""}`}
                    >
                      <td>
                        <div className={s.rowMain} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                          <OrderHandle
                            handleProps={drag.handleProps(p.id)}
                            disabled={reorderLocked}
                            canUp={i > 0}
                            canDown={i < ids.length - 1}
                            onUp={() => drag.move(ids, p.id, -1)}
                            onDown={() => drag.move(ids, p.id, 1)}
                          />
                          <div className={s.rowThumb} style={{ width: 38, height: 38, borderRadius: 6, flexShrink: 0, border: "1px solid var(--border)", background: p.photo ? `#0A0908 url(${p.photo}) center/cover no-repeat` : "var(--bg-elevated)" }} />
                          <span className={s.rowName} onClick={() => toggleExpanded(p.id)}
                            style={{ fontFamily: "var(--font-display)", fontSize: 15, fontWeight: 600, flex: 1, minWidth: 0 }}>
                            {p.name}
                            <span className={s.expandChevron} aria-hidden>{expanded.has(p.id) ? "▴" : "▾"}</span>
                          </span>
                          {/* моб.: бейдж + ціна + дії у верхньому рядку */}
                          <span className={s.cardMeta}>
                            {p.badge && <span className={`${s.pill} ${s.pillEditor}`}>{p.badge}</span>}
                            <span style={{ fontWeight: 700, whiteSpace: "nowrap" }}>{p.price} грн</span>
                          </span>
                          <span className={s.mobileIcons}>
                            <RowIconActions onEdit={() => openEdit(p)} onDelete={isAdmin ? () => remove(p) : undefined} />
                          </span>
                        </div>
                      </td>
                      <td data-label="Ціна" className={s.colHideMobile}>{p.price} грн</td>
                      <td className={s.composCell} style={{ color: "var(--text-secondary)", fontSize: 11, maxWidth: 320 }}>
                        {p.setItemIds.length
                          ? `🍱 ${setComposition(p.setItemIds.map(prodName))}`
                          : p.ingredientIds.length ? p.ingredientIds.map(ingName).filter(Boolean).join(", ") : "—"}
                      </td>
                      <td data-label="Бейдж" className={s.colHideMobile}>{p.badge ? <span className={`${s.pill} ${s.pillEditor}`}>{p.badge}</span> : "—"}</td>
                      <td data-label="В наявності">
                        <button className={`${s.pill} ${p.isAvailable ? s.pillOn : s.pillOff}`} style={{ cursor: "pointer", border: "none" }}
                          onClick={() => toggleAvailable(p)}>
                          {p.isAvailable ? "Так" : "Ні"}
                        </button>
                      </td>
                      <td data-label="В меню">
                        <button className={`${s.pill} ${p.showInMenu ? s.pillOn : s.pillOff}`} style={{ cursor: "pointer", border: "none" }}
                          title="Ні — товар не видно на сайті, але його можна додати в склад сету"
                          onClick={() => toggleShowInMenu(p)}>
                          {p.showInMenu ? "Так" : "Ні"}
                        </button>
                      </td>
                      <td>
                        <div className={s.rowActions}>
                          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--text-secondary)", whiteSpace: "nowrap", marginRight: "auto" }}>{effectiveWeight(p)}</span>
                          <span className={s.desktopIcons}>
                            <RowIconActions onEdit={() => openEdit(p)} onDelete={isAdmin ? () => remove(p) : undefined} />
                          </span>
                        </div>
                      </td>
                    </tr>
                  ))}
                </GroupRows>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      {draft && (
        <Modal
          title={editing ? "Редагувати товар" : "Новий товар"}
          onClose={close}
          footer={
            <>
              <button className={`${s.btn} ${s.btnGhost}`} onClick={close}>Скасувати</button>
              <button className={s.btn} onClick={save} disabled={!draft.name.trim() || saving}>{saving ? "Збереження…" : "Зберегти"}</button>
            </>
          }
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 14 }}>
            <Field label="Фото товару">
              <div style={{ display: "flex", gap: 14, alignItems: "center" }}>
                <div style={{ width: 96, height: 96, flexShrink: 0, borderRadius: 8, overflow: "hidden", border: "1px solid var(--border-light)", background: draft.photo ? `#0A0908 url(${draft.photo}) center/cover no-repeat` : "var(--bg-elevated)", display: "flex", alignItems: "center", justifyContent: "center", color: "var(--text-secondary)", fontSize: 10 }}>
                  {!draft.photo && "Немає"}
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
                  <label className={`${s.btn} ${s.btnGhost} ${s.btnSmall}`} style={{ cursor: photoBusy ? "wait" : "pointer", textAlign: "center", opacity: photoBusy ? 0.6 : 1 }}>
                    {photoBusy ? "Завантаження…" : draft.photo ? "Замінити" : "Завантажити"}
                    <input type="file" accept="image/*" hidden disabled={photoBusy} onChange={(e) => handlePhotoFile(e.target.files?.[0])} />
                  </label>
                  {draft.photo && (
                    <button type="button" className={`${s.btn} ${s.btnDanger} ${s.btnSmall}`} onClick={() => set("photo", null)}>Прибрати</button>
                  )}
                </div>
              </div>
            </Field>

            <Field label="Назва">
              <input className={s.input} value={draft.name} onChange={(e) => set("name", e.target.value)} />
            </Field>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
              <Field label="Категорія" grow>
                <AdminSelect
                  value={draft.categoryId}
                  onChange={(v) => setDraft((d) => (d ? { ...d, categoryId: v, subcategoryId: "" } : d))}
                  options={categories.map((c) => ({ value: c.id, label: c.name }))}
                  placeholder="Оберіть категорію"
                />
              </Field>
              {!isSetDraft && draftSubs.length > 0 && (
                <Field label="Підкатегорія" grow>
                  <AdminSelect
                    value={draft.subcategoryId}
                    onChange={(v) => set("subcategoryId", v)}
                    options={[{ value: "", label: "— Без підкатегорії —" }, ...draftSubs.map((sc) => ({ value: sc.id, label: sc.name }))]}
                    placeholder="— Без підкатегорії —"
                  />
                </Field>
              )}
              <Field label="Ціна, грн">
                <input className={`${s.input} no-spin`} type="number" value={draft.price || ""} onChange={(e) => set("price", e.target.value === "" ? 0 : Number(e.target.value))} />
              </Field>
            </div>
            <div style={{ display: "flex", gap: 14, flexWrap: "wrap" }}>
              <Field label="Вага, гр" grow>
                <input className={s.input} placeholder={draftAutoWeight > 0 ? `${draftAutoWeight} г (авто)` : "290 г"}
                  value={draft.weight} onChange={(e) => set("weight", e.target.value)} />
                {draftAutoWeight > 0 && (
                  <span className={s.hint} style={{ fontSize: 11, marginTop: 4 }}>
                    {draft.weight.trim() ? (
                      <>Вручну (це значення — істина). Реальна грамовка: {draftAutoWeight} г ·{" "}
                        <button type="button" onClick={() => set("weight", "")}
                          style={{ background: "none", border: "none", padding: 0, color: "var(--accent)", cursor: "pointer", font: "inherit", textDecoration: "underline" }}>
                          скинути до реальної
                        </button>
                      </>
                    ) : (
                      <>Буде збережено реальну грамовку: {draftAutoWeight} г. КБЖУ рахується з грамовки і не залежить від цього поля.</>
                    )}
                  </span>
                )}
              </Field>
              <Field label="Кількість" grow>
                <input className={s.input} placeholder="8 шт" value={draft.pieces} onChange={(e) => set("pieces", e.target.value)} />
              </Field>
              <Field label="Бейдж">
                <AdminSelect
                  value={draft.badge}
                  onChange={(v) => set("badge", v as Badge)}
                  options={BADGES.map((b) => ({ value: b, label: b || "— Без бейджа —" }))}
                  placeholder="— Без бейджа —"
                />
              </Field>
            </div>

            {/* напр. рол лише для складу сетів: у меню сайту його не видно, у сет додати можна */}
            <label style={{ display: "flex", alignItems: "flex-start", gap: 8, color: "var(--text-primary)", fontSize: 13, lineHeight: 1.4, cursor: "pointer" }}>
              <input type="checkbox" checked={draft.showInMenu} onChange={(e) => set("showInMenu", e.target.checked)} style={{ marginTop: 2 }} />
              <span>
                Показувати в меню
                <span style={{ display: "block", fontSize: 11, color: "var(--text-secondary)" }}>Вимкніть для ролів, що йдуть лише в склад сетів: на сайті їх не буде, у сет додати можна.</span>
              </span>
            </label>

            {isSetDraft ? (
              <Field label="Ролы в сеті">
                <AdminSelect
                  value={null}
                  onChange={addSetItem}
                  options={rollOptions.map((r) => ({ value: r.id, label: r.name, hint: `${r.price} грн${r.showInMenu ? "" : " · не в меню"}` }))}
                  placeholder="+ Додати рол у сет"
                  searchPlaceholder="Почніть вводити назву рола…"
                  emptyText="Такого рола ще немає. Спершу створіть його як окремий товар у категорії «Роли» (якщо він лише для сетів — вимкніть «Показувати в меню»), а потім додайте сюди."
                  resetOnPick
                  keepOpen
                />

                {draft.setItemIds.length > 0 ? (
                  <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 6 }}>
                    {draft.setItemIds.map((id, i) => (
                      <div key={`${id}-${i}`} style={{ display: "flex", alignItems: "center", gap: 10, padding: "8px 12px", background: "var(--bg-elevated)", border: "1px solid var(--border)", borderRadius: 6 }}>
                        <span style={{ flex: 1, fontSize: 13, color: "var(--text-primary)" }}>{prodName(id)}</span>
                        <span style={{ fontSize: 12, color: "var(--text-secondary)", whiteSpace: "nowrap" }}>{(() => { const r = prodById.get(id); return r ? totalGrams(r) : 0; })()} г</span>
                        <span style={{ fontSize: 12, color: "var(--text-secondary)", whiteSpace: "nowrap" }}>{prodById.get(id)?.price ?? 0} грн</span>
                        <button type="button" className={`${s.btn} ${s.btnDanger} ${s.btnSmall}`} onClick={() => removeSetItemAt(i)}>Прибрати</button>
                      </div>
                    ))}
                    <div style={{ marginTop: 4, fontSize: 12, color: "var(--text-secondary)" }}>
                      Ролів у сеті: <b>{draft.setItemIds.length}</b> · сума за прайсом ролів: {setItemsTotal} грн · авто-вага: <b>{draftSetGrams} г</b>
                    </div>
                    {draftSetPortion && draftSetPortion.weight > 0 && (
                      <div style={{ marginTop: 4, fontSize: 12, color: "var(--text-secondary)" }}>
                        КБЖУ сета (сума ролів): <b>{draftSetPortion.kcal} ккал</b> · Б {draftSetPortion.protein} · Ж {draftSetPortion.fat} · В {draftSetPortion.carbs}
                      </div>
                    )}
                  </div>
                ) : (
                  <p className={s.hint} style={{ fontSize: 11, marginTop: 8 }}>Додайте роли зі списку (категорія «Роли»). Один рол можна додати кілька разів.</p>
                )}
              </Field>
            ) : (
              <Field label="Інгредієнти та грамовка">
                <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 10 }}>
                  {ingredients.map((ing) => {
                    const activeChip = draft.ingredientIds.includes(ing.id);
                    return (
                      <button key={ing.id} type="button" onClick={() => toggleIng(ing.id)} className={`chip ${activeChip ? "active" : ""}`}>
                        {ing.name}
                      </button>
                    );
                  })}
                </div>
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input className={s.input} placeholder="Новий інгредієнт…" value={newIng}
                    onChange={(e) => setNewIng(e.target.value)}
                    onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); addNewIngredient(); } }} />
                  <button type="button" className={`${s.btn} ${s.btnGhost}`} onClick={addNewIngredient} disabled={!newIng.trim()}>+ Додати</button>
                </div>

                {draft.ingredientIds.length > 0 && (
                  <div style={{ marginTop: 14, borderTop: "1px solid var(--border)", paddingTop: 14, display: "flex", flexDirection: "column", gap: 8 }}>
                    <span className={s.fieldLabel}>Грамовка на порцію (г)</span>
                    {draft.ingredientIds.map((id) => (
                      <div key={id} style={{ display: "flex", alignItems: "center", gap: 10 }}>
                        <span style={{ flex: 1, fontSize: 13, color: "var(--text-primary)" }}>{ingName(id)}</span>
                        <input className={`${s.input} no-spin`} type="number" min="0" step="1" placeholder="0" style={{ width: 96 }}
                          value={draft.ingredientGrams[id] || ""} onChange={(e) => setGram(id, e.target.value)} />
                        <span style={{ fontSize: 12, color: "var(--text-secondary)", width: 12 }}>г</span>
                      </div>
                    ))}
                    {portion && portion.weight > 0 && (
                      <div style={{ marginTop: 8, padding: "12px 14px", background: "var(--bg-elevated)", border: "1px solid var(--border-light)", borderRadius: 6, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
                        <div style={{ fontSize: 13, color: "var(--text-primary)" }}>
                          Порція: <b>{portion.weight} г</b> · {portion.kcal} ккал · Б {portion.protein} · Ж {portion.fat} · В {portion.carbs}
                        </div>
                        <button type="button" className={`${s.btn} ${s.btnGhost} ${s.btnSmall}`} onClick={() => set("weight", `${portion.weight} г`)}>
                          Підставити у «Вага»
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </Field>
            )}

            <Field label="Склад">
              <input className={s.input} value={compositionAuto} readOnly disabled style={{ opacity: 0.7 }}
                placeholder={isSetDraft ? "Додайте роли вище" : "Оберіть інгредієнти вище"} />
              <span className={s.hint} style={{ fontSize: 11, marginTop: 4 }}>
                Підтягується автоматично з обраних {isSetDraft ? "ролів" : "інгредієнтів"}.
              </span>
            </Field>
          </div>
        </Modal>
      )}

      {showCatalog && (
        <CatalogDownloadModal
          products={products}
          categories={categories}
          subcategories={subcategories}
          ingredients={ingredients}
          onClose={() => setShowCatalog(false)}
        />
      )}
    </div>
  );
}

/** «Філадельфія, Каліфорнія, Філадельфія» → «Філадельфія ×2, Каліфорнія». */
function setComposition(names: string[]): string {
  const out: { name: string; n: number }[] = [];
  for (const n of names) {
    const row = out.find((o) => o.name === n);
    if (row) row.n += 1; else out.push({ name: n, n: 1 });
  }
  return out.map((o) => (o.n > 1 ? `${o.name} ×${o.n}` : o.name)).join(", ");
}

function GroupRows({ name, count, children }: { name: string; count: number; children: React.ReactNode }) {
  return (
    <>
      <tr>
        <td colSpan={7} style={{ background: "var(--bg-elevated)", padding: "8px 14px", fontFamily: "var(--font-display)", fontWeight: 700, fontSize: 13, letterSpacing: 0.5, color: "var(--accent)", borderTop: "1px solid var(--border-light)" }}>
          {name} <span style={{ color: "var(--text-secondary)", fontWeight: 400 }}>· {count}</span>
        </td>
      </tr>
      {children}
    </>
  );
}

function Field({ label, children, grow }: { label: string; children: React.ReactNode; grow?: boolean }) {
  return (
    <div className={s.field} style={grow ? { flex: 1, minWidth: 160 } : undefined}>
      <span className={s.fieldLabel}>{label}</span>
      {children}
    </div>
  );
}

/** Дії рядка іконками: олівець — редагувати, червоний кошик — видалити (лише admin). */
function RowIconActions({ onEdit, onDelete }: { onEdit: () => void; onDelete?: () => void }) {
  return (
    <>
      <button type="button" className={s.iconBtn} onClick={onEdit} title="Редагувати" aria-label="Редагувати">
        <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
          <path d="M12 20h9" /><path d="M16.5 3.5a2.1 2.1 0 0 1 3 3L7 19l-4 1 1-4Z" />
        </svg>
      </button>
      {onDelete && (
        <button type="button" className={`${s.iconBtn} ${s.iconBtnDanger}`} onClick={onDelete} title="Видалити" aria-label="Видалити">
          <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
            <path d="M3 6h18" /><path d="M8 6V4h8v2" /><path d="M19 6l-1 14H6L5 6" /><path d="M10 11v6M14 11v6" />
          </svg>
        </button>
      )}
    </>
  );
}
