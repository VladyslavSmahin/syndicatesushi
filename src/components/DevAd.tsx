import { Icon } from "./icons";
import { DEVELOPER } from "@/data/developer";

/**
 * Рекламний рядок розробника в герої (під адресою): один рядок у «кодовому» стилі,
 * клік одразу відкриває Telegram. Стилі — .dev-ad* у globals.css.
 */
export default function DevAd() {
  return (
    <div className="dev-ad">
      <a className="dev-ad-toggle" href={DEVELOPER.href} target="_blank" rel="noopener noreferrer" aria-label={`Реклама: ${DEVELOPER.teaser} — написати в Telegram`}>
        <i>Реклама</i>
        <b aria-hidden="true">{"</>"}</b>
        <span>{DEVELOPER.teaser}</span>
        <Icon.Telegram width="13" height="13" aria-hidden="true" />
      </a>
    </div>
  );
}
