"use client";

import { useEffect, useRef } from "react";
import Link from "next/link";
import { Icon } from "./icons";
import { TEXTS } from "@/data/site";
import { DEVELOPER } from "@/data/developer";
import { useContacts } from "@/features/publicData";
import { sitePhones, telHref } from "@/lib/contacts";

// «Доставка і оплата» — окремої сторінки немає, умови описані в оферті
const INFO_LINKS = [
  { label: "Доставка і оплата", href: "/oferta" },
  { label: "Про нас", href: "/about" },
  { label: "Контакти", href: "/#map" },
  { label: "Публічна оферта", href: "/oferta" },
  { label: "Політика конфіденційності", href: "/privacy" },
];

// Компактний футер: стилі — .ft* у globals.css (на телефоні все в один стовпчик, посилання рядком)
export default function Footer() {
  const contacts = useContacts();
  const ref = useRef<HTMLElement>(null);

  // поки футер на екрані — ховаємо мобільний FAB «Фільтр» (стиль html.ft-visible .filter-fab), щоб не закривав текст
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const io = new IntersectionObserver(([e]) => document.documentElement.classList.toggle("ft-visible", e.isIntersecting));
    io.observe(el);
    return () => { io.disconnect(); document.documentElement.classList.remove("ft-visible"); };
  }, []);
  const socials = ([
    ["Instagram", Icon.Instagram, contacts.instagram],
    ["Telegram", Icon.Telegram, contacts.telegram],
    ["Facebook", Icon.Facebook, contacts.facebook],
  ] as const).filter(([, , href]) => href);

  return (
    <footer className="ft" ref={ref}>
      <div className="ft-in">
        <div className="ft-top">
          <div className="ft-brand">
            <div className="ft-name">
              Sushi<span>·</span>Syndicate
            </div>
            <p className="ft-tagline">{TEXTS.footerTagline}</p>
          </div>

          <div className="ft-contacts">
            <div className="ft-phones">
              {sitePhones(contacts).map((ph) => (
                <a key={ph} href={telHref(ph)}>{ph}</a>
              ))}
            </div>
            <div className="ft-addr">{contacts.address} · {contacts.hours}</div>
            {socials.length > 0 && (
              <div className="ft-social">
                {socials.map(([label, IconC, href]) => (
                  <a key={label} href={href} aria-label={label}>
                    <IconC width="15" height="15" />
                  </a>
                ))}
              </div>
            )}
          </div>

          <nav className="ft-links" aria-label="Інформація">
            {INFO_LINKS.map((it) => (
              <Link key={it.label} href={it.href}>{it.label}</Link>
            ))}
          </nav>
        </div>

        <div className="ft-bottom">
          <span>© 2025 SUSHI SYNDICATE · ТУЛЬЧИН, ВІННИЦЬКА ОБЛАСТЬ</span>
          <span className="ft-dev">
            {DEVELOPER.pitch} —{" "}
            <a href={DEVELOPER.href} target="_blank" rel="noopener noreferrer">
              <Icon.Telegram width="13" height="13" />
              {DEVELOPER.handle}
            </a>
          </span>
          <span className="ft-tag">{TEXTS.tagline}</span>
        </div>
      </div>
    </footer>
  );
}
