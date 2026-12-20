"use client";

import { usePublicCategories, usePublicNavSpecials } from "@/features/publicData";
import { useIsMobile } from "@/features/useIsMobile";
import type { NavCategory } from "@/lib/types";

type NavFilter = NonNullable<NavCategory["filter"]>;

export default function MobileCategoryBar({
  active,
  onNavClick,
}: {
  active: NavFilter | null;
  onNavClick: (cat: NavCategory) => void;
}) {
  const isMobile = useIsMobile();
  const cats = usePublicCategories({ navOnly: true });
  const specials = usePublicNavSpecials();
  if (!isMobile) return null;

  const navItems: NavCategory[] = [
    ...specials,
    ...cats.map((c) => ({ id: c.id, label: c.name, filter: { category: c.slug } })),
  ];

  const isActive = (c: NavCategory) => {
    if (!active || !c.filter) return false;
    if (c.filter.category) return active.category === c.filter.category;
    if (c.filter.badge) return active.badge === c.filter.badge;
    return false;
  };

  return (
    <div
      className="silver-strip"
      data-season-under /* сезонна гірлянда висить під цією панеллю */
      style={{
        // закріплена під шапкою (над пошуком); висота — var(--mcat-h) у globals.css
        position: "fixed", left: 10, right: 10, top: "var(--header-h)", zIndex: 99,
        backdropFilter: "blur(14px)", borderRadius: 14,
      }}
    >
      <div
        className="no-scrollbar"
        style={{ display: "flex", gap: 6, overflowX: "auto", padding: "8px 10px", scrollSnapType: "x proximity" }}
      >
        {navItems.map((c) => {
          const act = isActive(c);
          return (
            <button
              key={c.id}
              onClick={() => onNavClick(c)}
              style={{
                flexShrink: 0, scrollSnapAlign: "start",
                padding: "9px 16px", borderRadius: 10, cursor: "pointer", whiteSpace: "nowrap",
                background: act ? "var(--accent)" : "var(--bg-elevated)",
                border: `1px solid ${act ? "var(--accent)" : "var(--border-light)"}`,
                color: act ? "var(--on-accent)" : "var(--text-primary)", fontFamily: "var(--font-body)",
                fontSize: 13, fontWeight: act ? 600 : 500, letterSpacing: 0.5,
                transition: "background 0.15s, color 0.15s",
              }}
            >
              {c.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
