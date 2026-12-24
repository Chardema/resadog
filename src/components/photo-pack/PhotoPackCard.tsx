"use client";

import Link from "next/link";
import { useEffect, useId, useRef, useState } from "react";
import { Camera, Check, Download, FileText, LoaderCircle } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { getTodayDateKey } from "@/lib/booking-dates";
import { LEGAL_INFORMATION } from "@/lib/legal";
import { PHOTO_PACK_TERMS_PATH, type PhotoPackDisplay, type PhotoPackPlacement, type PhotoPackView } from "@/lib/photo-pack";
import {
  formatPackDate,
  formatPackWeekday,
  photoPackPrice,
  photoPackStayLabel,
  photoPackText,
  type PhotoPackTextKey,
} from "@/lib/photo-pack-texts";

// Pack photos côté client : encadré de la confirmation, carte de l'historique
// et page du pack. Textes du dictionnaire photo-pack-texts, hors traduction
// automatique. L'adresse du transfert n'arrive jamais ici : le bouton passe
// par une route qui vérifie la connexion et la propriété.

export type PhotoPackCardVariant = "CONFIRMATION" | "HISTORY" | "PAGE";
/** Retour de la page de paiement (?etat=…). */
export type PhotoPackReturn = "RETURNED" | "CANCELLED" | null;

const POLL_MS = 3_000;
const POLL_MAX = 20;

const PRIMARY = "inline-flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-orange-800 px-4 py-3 text-center text-lg font-bold text-white hover:bg-orange-900 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-700";
const SECONDARY = "inline-flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white px-4 py-2 text-center text-base font-semibold text-gray-900 hover:bg-gray-50";
const TEXT_LINK = "inline-flex min-h-11 items-center gap-2 text-base font-semibold text-orange-800 underline underline-offset-4 hover:text-orange-900";

const BADGES: Partial<Record<PhotoPackDisplay, { key: PhotoPackTextKey; className: string }>> = {
  REQUESTED: { key: "requestedBadge", className: "bg-amber-50 text-amber-900" },
  PAID: { key: "paidBadge", className: "bg-emerald-50 text-emerald-800" },
  PREPARING: { key: "preparingBadge", className: "bg-amber-50 text-amber-900" },
  DELIVERED: { key: "deliveredBadge", className: "bg-emerald-50 text-emerald-800" },
  LINK_EXPIRED: { key: "expiredTitle", className: "bg-gray-100 text-gray-800" },
  RELEASED: { key: "releasedBadge", className: "bg-gray-100 text-gray-800" },
  REFUNDED: { key: "refundedBadge", className: "bg-gray-100 text-gray-800" },
  REMOVED: { key: "removedBadge", className: "bg-gray-100 text-gray-800" },
};

const REFUND_REASONS: Record<string, PhotoPackTextKey> = {
  MINIMUM_NOT_MET: "reasonMINIMUM_NOT_MET",
  BOOKING_CANCELLED: "reasonBOOKING_CANCELLED",
  WITHDRAWAL: "reasonWITHDRAWAL",
};

export function PhotoPackCard({
  view: initialView,
  variant,
  placement,
  returned = null,
  onDeclined,
}: {
  view: PhotoPackView;
  variant: PhotoPackCardVariant;
  placement: PhotoPackPlacement;
  returned?: PhotoPackReturn;
  onDeclined?: () => void;
}) {
  const { locale } = useLanguage();
  const [view, setView] = useState(initialView);
  const [open, setOpen] = useState(variant === "PAGE");
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<PhotoPackTextKey | null>(null);
  const [showReturn, setShowReturn] = useState(returned !== null);
  const headingRef = useRef<HTMLHeadingElement>(null);
  const shownRef = useRef(false);
  const id = useId();
  const api = `/api/bookings/${encodeURIComponent(view.bookingId)}/photo-pack`;

  const t = (key: PhotoPackTextKey, values?: Record<string, string>) => photoPackText(locale, key, values);
  const animal = view.petName;
  const prix = photoPackPrice(view.priceCents, locale);
  const waiting = view.checking || (view.notReady && variant !== "HISTORY");
  const offering = view.canAdd && !view.checking;

  // Retour de la page de paiement : le message reçoit le focus.
  useEffect(() => {
    if (returned) headingRef.current?.focus();
  }, [returned]);

  useEffect(() => {
    if (!offering || shownRef.current) return;
    shownRef.current = true;
    void fetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "shown", placement }),
    }).then((response) => response.text()).catch(() => undefined);
  }, [api, offering, placement]);

  // Demande ou paiement pas encore enregistré : relecture, sans rechargement.
  useEffect(() => {
    if (!waiting) return;
    let tries = 0;
    const timer = setInterval(async () => {
      tries += 1;
      if (tries >= POLL_MAX) clearInterval(timer);
      const response = await fetch(`${api}?sync=1`, { cache: "no-store" }).catch(() => null);
      const data = await response?.json().catch(() => null);
      if (data?.photoPack) setView(data.photoPack);
    }, POLL_MS);
    return () => clearInterval(timer);
  }, [api, waiting]);

  const pay = async () => {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "checkout", consent: accepted, placement }),
      });
      const data = await response.json().catch(() => null);
      if (response.ok && typeof data?.url === "string") {
        window.location.assign(data.url);
        return;
      }
      setError(data?.error === "NOT_READY" ? "notReady" : response.status === 409 && data?.error !== "BUSY" ? "unavailable" : "loadError");
    } catch {
      setError("loadError");
    }
    setBusy(false);
  };

  const decline = () => {
    void fetch(api, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "decline", placement }),
      keepalive: true,
    }).catch(() => undefined);
    setShowReturn(false);
    setOpen(false);
    setView((current) => ({ ...current, declined: true }));
    onDeclined?.();
  };

  const Heading = variant === "PAGE" ? "h1" : "h3";
  const heading = (text: string) => (
    <Heading ref={headingRef} tabIndex={-1} className="flex items-start gap-2 text-lg font-bold text-gray-950 outline-none">
      <Camera aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-orange-800" />
      <span className="min-w-0 break-words">{text}</span>
    </Heading>
  );
  const badge = BADGES[view.display];
  const pill = badge && (
    <span className={`inline-flex rounded-full px-3 py-1 text-sm font-semibold ${badge.className}`}>{t(badge.key)}</span>
  );
  const shell = (children: React.ReactNode, highlighted = false) => (
    <section
      data-no-translate
      aria-label={t("name")}
      className={`space-y-3 rounded-2xl bg-white p-4 text-left text-base text-gray-700 ${highlighted ? "border-2 border-amber-400/70" : "border border-gray-200"}`}
    >
      {children}
    </section>
  );
  const news = <p className="rounded-xl bg-[#f6eee2] p-3 text-gray-800">{t("news")}</p>;
  const line = (label: string, value: string, strong = false) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5">
      <dt className={strong ? "font-bold text-gray-950" : "text-gray-600"}>{label}</dt>
      <dd className="ml-auto text-right font-bold text-gray-950">{value}</dd>
    </div>
  );

  if (view.checking) {
    return shell(<>
      {heading(t("pageTitle", { animal }))}
      <p role="status" className="flex items-start gap-2">
        <LoaderCircle aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 animate-spin motion-reduce:animate-none" />
        {t("checking")}
      </p>
    </>);
  }

  // Page quittée ou paiement non abouti : la garde n'est pas touchée.
  if (showReturn && view.display === "NONE") {
    return shell(<>
      <div role="status" className="space-y-3">
        {heading(t("notAddedTitle"))}
        <p>{t(view.accepted ? "notAddedAccepted" : "notAddedPending")}</p>
      </div>
      {view.canAdd && (
        <>
          <button type="button" onClick={() => { setShowReturn(false); setOpen(true); }} className={PRIMARY}>{t("retry")}</button>
          <button type="button" onClick={decline} className={SECONDARY}>{t("noThanks")}</button>
        </>
      )}
    </>, true);
  }

  if (view.display === "NONE" && view.notReady) {
    if (variant === "HISTORY") return null;
    return shell(<>
      {heading(t("offerTitle", { animal }))}
      <p role="status">{t("notReady")}</p>
    </>, true);
  }

  if (offering) {
    const removed = view.display === "REMOVED";
    const contents = (
      <ul className="space-y-1.5">
        {(["content1", "content2", "content3"] as const).map((key) => (
          <li key={key} className="flex items-start gap-2">
            <Check aria-hidden="true" className="mt-0.5 h-5 w-5 shrink-0 text-emerald-700" />
            <span>{t(key, { animal })}</span>
          </li>
        ))}
      </ul>
    );
    const removedNote = removed && (
      <div className="space-y-2">
        {pill}
        <p>{t(view.accepted ? "removedAccepted" : "removedPending")}</p>
      </div>
    );

    if (!open) {
      return shell(<>
        {heading(t("offerTitle", { animal }))}
        {removedNote}
        <p className="font-semibold text-gray-950">{t("offerPrice", { prix })}</p>
        {news}
        {variant !== "HISTORY" && contents}
        {!view.accepted && <p>{t("pendingNote", { prix })}</p>}
        <button type="button" onClick={() => setOpen(true)} aria-expanded={false} className={PRIMARY}>
          {t(variant === "HISTORY" ? "add" : "addWithPrice", { prix })}
        </button>
        {variant === "CONFIRMATION" && (
          <div className="space-y-1 text-center">
            <button type="button" onClick={decline} className={SECONDARY}>{t("noThanks")}</button>
            <p className="text-sm text-gray-600">{t("afterNo")}</p>
          </div>
        )}
      </>, variant !== "HISTORY");
    }

    return shell(<>
      {heading(t(variant === "PAGE" ? "pageTitle" : "confirmTitle", { animal }))}
      <p>
        {photoPackStayLabel(locale, view, true)}
        {!view.accepted && <> · <strong>{t("waiting")}</strong></>}
      </p>
      {removedNote}
      {contents}
      {news}
      <dl className="divide-y divide-gray-200 border-y border-gray-200">
        {line(t(view.accepted ? "carePaid" : "careAuthorized"), photoPackPrice(view.careCents, locale))}
        {line(t("name"), prix)}
        {line(t(view.accepted ? "payNow" : "authorizeNow"), prix, true)}
      </dl>
      <p>{t(view.accepted ? "cardPay" : "cardAuthorize", { prix })}</p>
      <p className="text-sm text-gray-600">{t("noDiscount")} {t("fullRefund")}</p>
      <label htmlFor={`${id}-accord`} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-xl border border-gray-300 p-3 text-gray-950">
        <input
          id={`${id}-accord`}
          type="checkbox"
          required
          checked={accepted}
          onChange={(event) => setAccepted(event.target.checked)}
          className="mt-0.5 h-6 w-6 shrink-0 accent-orange-800"
        />
        <span>{t("consent", { prix })}</span>
      </label>
      <a href={PHOTO_PACK_TERMS_PATH} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>
        <span>{t("readTerms")} {t("newTab")}</span>
      </a>
      {error && <p role="alert" className="rounded-xl bg-red-50 p-3 font-semibold text-red-800">{t(error)}</p>}
      <button type="button" onClick={pay} disabled={!accepted || busy} className={PRIMARY}>
        {busy ? t("opening") : t(view.accepted ? "payButton" : "authorizeButton", { prix })}
      </button>
      {variant !== "PAGE" && (
        <button type="button" onClick={() => setOpen(false)} aria-expanded className={SECONDARY}>{t("collapse")}</button>
      )}
    </>, true);
  }

  const invoice = view.invoiceUrl && (
    <a href={view.invoiceUrl} target="_blank" rel="noopener noreferrer" className={TEXT_LINK}>
      <FileText aria-hidden="true" className="h-5 w-5" />{t("invoice")}
    </a>
  );
  const date = view.linkExpiresOn ? formatPackDate(view.linkExpiresOn, locale) : "";
  const downloadButton = (
    <a href={`${api}/telecharger`} target="_blank" rel="noopener noreferrer" className={PRIMARY}>
      <Download aria-hidden="true" className="h-5 w-5 shrink-0" />
      <span>{t("download")} <span className="text-base font-semibold">{t("newTab")}</span></span>
    </a>
  );
  const status = (title: string, children: React.ReactNode) => shell(<>
    <div role={returned ? "status" : undefined} className="space-y-3">
      {pill}
      {heading(title)}
      {children}
    </div>
    {invoice}
  </>);

  switch (view.display) {
    case "REQUESTED":
      return status(t("requestedTitle"), <><p>{t("requestedText", { prix })}</p><p>{t("requestedDelay")}</p></>);
    case "PAID":
      return status(t("paidTitle"), <><p>{t("paidText", { prix })}</p><p>{t("paidRefund")}</p></>);
    case "PREPARING":
      return status(
        t("preparingTitle", { date: formatPackWeekday(getTodayDateKey(new Date(view.deliveryBefore)), locale) }),
        <><p>{t("preparingText")}</p><p>{t("paidRefund")}</p></>
      );
    case "DELIVERED":
      return status(t("deliveredTitle", { animal }), <>
        <p>{t("deliveredNews")}</p>
        {downloadButton}
        <p className="font-bold text-gray-950">{t("validUntil", { date })}</p>
        <p>{t("downloadHelp")}</p>
        {view.hasPassword && <p>{t("password")}</p>}
      </>);
    case "LINK_EXPIRED":
      return status(t("deliveredTitle", { animal }), <>
        <p>{t(view.resend === "POSSIBLE" ? "expiredText" : "expiredOn", { date })}</p>
        <p>{t(view.resend === "POSSIBLE" ? "expiredDetail" : view.resend === "USED" ? "resendUsed" : "resendTooLate")}</p>
        <a href={`mailto:${LEGAL_INFORMATION.contactEmail}`} className={TEXT_LINK}>{LEGAL_INFORMATION.contactEmail}</a>
      </>);
    case "RELEASED":
      return status(t("releasedTitle"), <p>{t("releasedText", { prix })}</p>);
    case "REFUNDED":
      return status(t("refundedTitle", { prix }), <>
        <p>{t(REFUND_REASONS[view.refundReason ?? ""] ?? "reasonOTHER")}</p>
        <p>{t("refundedDelay")}</p>
        {view.canDownload && <>
          <p className="font-bold text-gray-950">{t("refundedDownload", { date })}</p>
          {downloadButton}
          <p>{t("downloadHelp")}</p>
          {view.hasPassword && <p>{t("password")}</p>}
        </>}
      </>);
    case "REMOVED":
      return status(t("removedTitle"), <p>{t(view.accepted ? "removedAccepted" : "removedPending")}</p>);
    default:
      return variant === "PAGE" ? shell(<>{heading(t("pageTitle", { animal }))}<p role="status">{t("unavailable")}</p></>) : null;
  }
}

/** Page du pack : retours de paiement et bouton des e-mails. */
export function PhotoPackPageView({ view, placement, returned }: { view: PhotoPackView; placement: PhotoPackPlacement; returned: PhotoPackReturn }) {
  const { locale } = useLanguage();
  return (
    <div data-no-translate className="min-h-screen bg-[#FDFbf7] px-5 pb-32 pt-28 md:pb-16 md:pt-36">
      <div className="mx-auto w-full max-w-lg space-y-4">
        <Link href="/history" className={TEXT_LINK}>{photoPackText(locale, "backToBookings")}</Link>
        {/* Nouvel état lu côté serveur au retour : la carte repart de zéro. */}
        <PhotoPackCard key={`${returned}-${view.display}`} view={view} variant="PAGE" placement={placement} returned={returned} />
        <Link href="/dashboard" className={SECONDARY}>{photoPackText(locale, "goToDashboard")}</Link>
      </div>
    </div>
  );
}
