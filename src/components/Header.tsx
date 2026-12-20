"use client";

import ThemeToggle from "./ThemeToggle";
import { useEffect, useState } from "react";
import { Icon } from "./icons";
import BrandMark from "./BrandMark";
import AdminLink from "./AdminLink";
import SeasonPreview from "./SeasonPreview";
import { ASSET_ICONS } from "@/data/site";
import { useCart } from "@/features/cart/CartContext";
import { usePublicCategories, usePublicNavSpecials, useContacts } from "@/features/publicData";
import type { NavCategory } from "@/lib/types";
import { sitePhones, telHref } from "@/lib/contacts";
import { navHref } from "@/lib/categorySeo";

export default function Header({
  onCartOpen,
  onNavClick,
  menuOpen,
  onMenuToggle,
  onAccountClick,
  signedIn,
}: {
  /** кабінет: вхід модалкою або перехід на /account */
  onAccountClick: () => void;
  signedIn: boolean;
  onCartOpen: () => void;
  onNavClick: (cat: NavCategory) => void;
  menuOpen: boolean;
  onMenuToggle: () => void;
}) {
  const contacts = useContacts();
  const { count } = useCart();
  const cats = usePublicCategories({ navOnly: true });
  const specials = usePublicNavSpecials();
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const handler = () => setScrolled(window.scrollY > 30);
    handler();
    window.addEventListener("scroll", handler);
    return () => window.removeEventListener("scroll", handler);
  }, []);

  const navItems: NavCategory[] = [
    ...specials,
    ...cats.map((c) => ({ id: c.id, label: c.name, filter: { category: c.slug } })),
  ];

  return (
    <header
      style={{
        position: "fixed", top: 0, left: 0, right: 0, zIndex: 100,
        background: scrolled ? "var(--glass-strong)" : "var(--glass)",
        backdropFilter: "blur(14px)",
        borderBottom: `1px solid ${scrolled ? "var(--border)" : "transparent"}`,
        transition: "background 0.3s, border-color 0.3s",
      }}
    >
      <div
        className="hdr-row"
        style={{
          maxWidth: 1440, margin: "0 auto", padding: "0 var(--page-pad)", height: "var(--header-h)",
          display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16,
        }}
      >
        {/* Brand */}
        <div style={{ display: "flex", alignItems: "center", gap: 32 }}>
          <BrandMark href="#" onClick={() => window.scrollTo({ top: 0, behavior: "smooth" })} />
        </div>

        {/* Desktop nav */}
        <nav className="desktop-only" style={{ display: "flex", alignItems: "center", gap: 0, flexWrap: "wrap", justifyContent: "center" }}>
          {navItems.map((c) => (
            <a key={c.id} href={navHref(c)} className="nav-link" onClick={(e) => { e.preventDefault(); onNavClick(c); }}>
              {c.label.toUpperCase()}
            </a>
          ))}
        </nav>

        {/* Right */}
        <div style={{ display: "flex", alignItems: "center", gap: "var(--header-gap, 16px)", justifyContent: "flex-end" }}>
          <div className="desktop-only" style={{ textAlign: "right" }}>
            {sitePhones(contacts).map((ph, i) => (
              <a key={ph} href={telHref(ph)} style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end", whiteSpace: "nowrap", textDecoration: "none", marginTop: i ? 2 : 0 }}>
                <Icon.Phone width="13" height="13" style={{ color: "var(--accent)", visibility: i ? "hidden" : "visible" }} />
                <span style={{ fontSize: 13, fontWeight: 400, color: "var(--text-primary)", letterSpacing: 0.5 }}>{ph}</span>
              </a>
            ))}
            <div style={{ display: "flex", alignItems: "center", gap: 8, justifyContent: "flex-end", marginTop: 4, whiteSpace: "nowrap" }}>
              <Icon.Clock width="11" height="11" style={{ color: "var(--text-secondary)" }} />
              <span style={{ fontSize: 11, fontWeight: 400, color: "var(--text-secondary)", letterSpacing: 1 }}>{contacts.hours}</span>
            </div>
          </div>

          {/* пошук — полем угорі Hero (див. Hero), у шапці лише кабінет */}
          {/* «Адмінка» (лише співробітникам) — на мобільному в бургер-меню (у шапці мало місця) */}
          <AdminLink className="desktop-only" />
          {/* перегляд сезонних тем — лише admin, нічого не зберігає */}
          <SeasonPreview className="desktop-only" />
          {/* перемикач теми: на ПК — у шапці, на телефоні — у бургер-меню (у шапці мало місця) */}
          <ThemeToggle className="desktop-only" />
          <button
            type="button"
            onClick={onAccountClick}
            aria-label="Особистий кабінет"
            title={signedIn ? "Особистий кабінет" : "Увійти / зареєструватися"}
            className="hdr-btn"
            style={{
              display: "flex", width: 44, height: 44, border: `1px solid ${signedIn ? "var(--accent)" : "var(--border-light)"}`,
              background: "transparent", color: signedIn ? "var(--accent)" : "var(--text-primary)", cursor: "pointer",
              alignItems: "center", justifyContent: "center", flexShrink: 0,
            }}
          >
            <Icon.User width="20" height="20" />
          </button>

          <button
            onClick={onCartOpen}
            aria-label="Кошик"
            className="hdr-btn"
            style={{
              position: "relative", width: 44, height: 44, border: "1px solid var(--border-light)", background: "transparent",
              cursor: "pointer", display: "flex", alignItems: "center", justifyContent: "center", transition: "all 0.2s", flexShrink: 0,
            }}
          >
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={ASSET_ICONS.cart} alt="Кошик" style={{ width: 22, height: 22, filter: "var(--icon-filter)", display: "block" }} />
            {count > 0 && (
              <span
                style={{
                  position: "absolute", top: -6, right: -6, minWidth: 18, height: 18, padding: "0 5px",
                  background: "var(--accent)", borderRadius: 9, fontSize: 9, fontWeight: 500,
                  color: "var(--on-accent)", display: "flex", alignItems: "center", justifyContent: "center",
                }}
              >
                {count}
              </span>
            )}
          </button>

          {/* Burger (mobile only) — лише перемикає меню (рендериться на рівні сторінки) */}
          <button
            className="burger hdr-btn"
            onClick={onMenuToggle}
            aria-label="Меню"
            aria-expanded={menuOpen}
            style={{
              width: 44, height: 44, border: "1px solid var(--border-light)",
              background: menuOpen ? "var(--bg-elevated)" : "transparent",
              color: "var(--text-primary)", cursor: "pointer", alignItems: "center", justifyContent: "center", flexShrink: 0,
            }}
          >
            {menuOpen ? <Icon.Close width="18" height="18" /> : <Burger />}
          </button>
        </div>
      </div>
    </header>
  );
}

function Burger() {
  return (
    <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round">
      <path d="M4 7h16M4 12h16M4 17h16" />
    </svg>
  );
}
