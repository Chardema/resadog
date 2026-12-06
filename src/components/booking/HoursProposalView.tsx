"use client";

import { useEffect } from "react";
import Link from "next/link";
import { Check, ChevronLeft, Clock3, Phone, ShieldCheck, X } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { BOOKING_DATE_LOCALES, formatBookingAmount, formatClockTime } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";

// Fiche de la garde dans l'espace client quand Mégane propose de nouveaux
// horaires avec un écart à payer (maquette H1, états A à E). Les textes sont
// en français et traduits par le LanguageProvider ; dates, heures et montants
// sont mis en forme ici dans la langue du site (data-no-translate).

export type HoursProposalViewState = "AWAITING" | "JUST_PAID" | "PAID" | "REFUSED" | "EXPIRED" | "CANCELLED";

type Slot = { startTime: string; endTime: string; totalCents: number };

const TO: Record<Locale, string> = { fr: "à", en: "to", es: "a", de: "bis" };
const QUOTES: Record<Locale, [string, string]> = { fr: ["« ", " »"], en: ["“", "”"], es: ["«", "»"], de: ["„", "“"] };

const BOOKING_STATUS: Record<string, { label: string; className: string }> = {
  CONFIRMED: { label: "Confirmée", className: "bg-emerald-50 text-emerald-800" },
  IN_PROGRESS: { label: "En cours", className: "bg-emerald-50 text-emerald-800" },
  COMPLETED: { label: "Terminée", className: "bg-stone-200 text-stone-800" },
  CANCELLED: { label: "Annulée", className: "bg-stone-200 text-stone-800" },
};

// Message de la fiche pour le code ?error=… renvoyé par le paiement ou le refus.
const ERROR_MESSAGES: Record<string, string> = {
  PAID: "L’écart est déjà payé.",
  CLOSED: "Cette modification n’est plus en attente : les horaires de votre réservation ne changent pas.",
  IN_PROGRESS: "Votre paiement est en cours de traitement. Revenez dans quelques minutes.",
  BUSY: "Une page de paiement est déjà en cours d’ouverture. Réessayez dans quelques minutes.",
  TOO_LATE: "La limite de paiement en ligne est dépassée. Contactez-nous si besoin.",
  NOT_PAYABLE: "Cet écart ne peut pas être payé en ligne pour le moment. Contactez-nous.",
  NOT_FOUND: "Cette modification n’est plus en attente : les horaires de votre réservation ne changent pas.",
  STRIPE: "Le service de paiement est momentanément indisponible. Réessayez dans quelques minutes.",
};

const NBSP = "\u00a0";

// Partagés avec le bandeau de l’accueil (HoursProposalBanner).
export function hoursProposalFormatters(locale: Locale) {
  const dateLocale = BOOKING_DATE_LOCALES[locale];
  // Allemand : « 12. Dezember » et « 12. Dez. » ne se coupent pas après le jour
  // (l’heure a déjà son insécable avant « Uhr »).
  const germanDayNbsp = (text: string) => locale === "de" ? text.replace(/(\d+\.) /g, `$1${NBSP}`) : text;
  // « samedi 12 décembre », « Saturday 12 December », « sábado 12 de diciembre », « Samstag, 12. Dezember »
  const day = (dateKey: string) => {
    const text = new Date(`${dateKey}T12:00:00Z`).toLocaleDateString(dateLocale, { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
    return locale === "es" ? text.replace(",", "") : germanDayNbsp(text);
  };
  // « sam. 12 déc. », « Sat 12 Dec », « sáb 12 dic », « Sa., 12. Dez. »
  // (allemand : « Sa., » ne finit pas la ligne sans sa date).
  const shortDay = (dateKey: string) => {
    const text = new Date(`${dateKey}T12:00:00Z`).toLocaleDateString(dateLocale, { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
    return locale === "es" ? text.replace(",", "") : germanDayNbsp(locale === "de" ? text.replace(", ", `,${NBSP}`) : text);
  };
  // Heure d’un bloc : « 19 h 30 », « 7:30 pm ».
  const clock = (time: string) => formatClockTime(time, locale).replace(/ /g, NBSP);
  const amount = (cents: number) => formatBookingAmount(cents / 100, locale, true).replace(/ /g, NBSP);
  // Allemand : « 09:30–19:30 Uhr », plus court que deux fois « Uhr ».
  const range = (slot: Slot) => locale === "de"
    ? `${slot.startTime}–${clock(slot.endTime)}`
    : `${clock(slot.startTime)}${NBSP}${TO[locale]}${NBSP}${clock(slot.endTime)}`;
  const deadlineWith = (iso: string, format: (dateKey: string) => string) => {
    const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
    }).formatToParts(new Date(iso)).map((part) => [part.type, part.value]));
    return `${format(`${parts.year}-${parts.month}-${parts.day}`)}, ${clock(`${parts.hour}:${parts.minute}`)}`;
  };
  // « vendredi 11 décembre, 20 h » ; court : « ven. 11 déc., 20 h »
  const deadline = (iso: string) => deadlineWith(iso, day);
  const shortDeadline = (iso: string) => deadlineWith(iso, shortDay);
  return { day, shortDay, amount, range, deadline, shortDeadline };
}

const Value = ({ children, className }: { children: React.ReactNode; className?: string }) => (
  <span data-no-translate className={className}>{children}</span>
);

const Pill = ({ children, className }: { children: React.ReactNode; className: string }) => (
  <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${className}`}>{children}</span>
);

export function HoursProposalView({
  state,
  bookingStatus,
  petNames,
  startDate,
  endDate,
  before,
  after,
  gapCents,
  deadlineAt,
  note,
  cancelledBySitter,
  originalValid,
  receiptEmail,
  errorCode,
  actionBase,
  phoneE164,
}: {
  state: HoursProposalViewState;
  bookingStatus: string;
  petNames: string;
  startDate: string;
  endDate: string;
  before: Slot;
  after: Slot;
  gapCents: number;
  deadlineAt: string;
  note: string | null;
  cancelledBySitter: boolean;
  originalValid: boolean;
  receiptEmail: string | null;
  errorCode: string | null;
  actionBase: string;
  phoneE164: string;
}) {
  const { locale } = useLanguage();
  const { day, amount, range, deadline } = hoursProposalFormatters(locale);

  // Lien de l'e-mail ouvert déjà connecté : l'adresse du fragment s'efface.
  useEffect(() => {
    if (window.location.hash.startsWith("#email=")) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, []);
  const status = BOOKING_STATUS[bookingStatus];
  const error = errorCode ? ERROR_MESSAGES[errorCode] ?? ERROR_MESSAGES.NOT_PAYABLE : null;
  const dates = startDate === endDate ? day(startDate) : `${day(startDate)} – ${day(endDate)}`;
  const colon = locale === "fr" ? " : " : ": ";
  // Horaire et prix d’un bloc (« 09:30–19:30 Uhr · 35 € ») : ni le prix seul
  // ni la fin de l’horaire ne passent à la ligne.
  const priced = (slot: Slot) => `${range(slot)}${NBSP}·${NBSP}${amount(slot.totalCents)}`;
  const original = <Value className="whitespace-nowrap font-semibold text-gray-950">{priced(before)}</Value>;
  const callHref = `tel:${phoneE164}`;

  const row = (label: string, value: React.ReactNode, strong = false) => (
    <div className="flex items-baseline justify-between gap-4 py-1.5">
      <dt className={strong ? "font-bold text-gray-950" : "text-gray-600"}>{label}</dt>
      <dd className="text-right font-bold text-gray-950">{value}</dd>
    </div>
  );

  const backButton = (
    <Link href="/dashboard" className="flex min-h-14 w-full items-center justify-center rounded-xl border border-gray-300 bg-white text-lg font-bold text-gray-950 hover:bg-gray-50">
      Retour à mes réservations
    </Link>
  );

  let content: React.ReactNode;
  let footer: React.ReactNode = backButton;

  if (state === "AWAITING" || state === "JUST_PAID") {
    content = (
      <>
        <section className="mt-5 rounded-2xl border-2 border-amber-400/70 bg-white p-4">
          <Pill className="bg-amber-100 text-amber-900"><Clock3 className="h-4 w-4" />Modification proposée</Pill>
          <h2 className="mt-3 text-xl font-bold leading-snug text-gray-950">Mégane propose de nouveaux horaires</h2>
          <dl className="mt-3 rounded-xl border border-gray-200 px-4 py-2 text-base">
            {row("Avant", <Value>{range(before)} · {amount(before.totalCents)}</Value>)}
            {row("Maintenant", <Value>{range(after)} · {amount(after.totalCents)}</Value>)}
            <div className="mt-1 flex items-center justify-between gap-4 border-t border-gray-200 pb-1.5 pt-3">
              <dt className="font-bold text-gray-950">Écart à payer</dt>
              <dd className="text-2xl font-bold text-orange-800"><Value>{amount(gapCents)}</Value></dd>
            </div>
          </dl>
          {note && (
            <p className="mt-3 text-base leading-6 text-gray-800">
              <strong>{locale === "fr" ? "Mot de Mégane" : "Mot de Mégane (en français)"}</strong>
              <Value>{colon}{QUOTES[locale][0]}{note}{QUOTES[locale][1]}</Value>
            </p>
          )}
        </section>
        {state === "JUST_PAID" ? (
          <p role="status" className="mt-4 flex gap-3 rounded-2xl bg-emerald-50 p-4 text-base leading-6 text-emerald-900">
            <Check className="mt-1 h-5 w-5 shrink-0" />
            <span><strong>Paiement reçu.</strong> La confirmation des nouveaux horaires vous est envoyée par e-mail dans quelques instants.</span>
          </p>
        ) : (
          <p className="mt-4 flex gap-3 rounded-2xl bg-amber-50 p-4 text-base leading-6 text-amber-950">
            <ShieldCheck className="mt-1 h-5 w-5 shrink-0 text-amber-800" />
            <span>
              <strong>Vos horaires d’origine restent valables{locale === "de" && ","}</strong> tant que vous n’avez pas payé. À payer avant le <Value>{deadline(deadlineAt)}</Value>.
            </span>
          </p>
        )}
      </>
    );
    if (state === "AWAITING") {
      footer = (
        <>
          <form method="POST" action={`${actionBase}/checkout`}>
            <button type="submit" className="min-h-14 w-full rounded-xl bg-orange-800 px-4 text-lg font-bold text-white hover:bg-orange-900">
              Payer l’écart de <Value>{amount(gapCents)}</Value>
            </button>
          </form>
          <form method="POST" action={`${actionBase}/refuse`} className="mt-2">
            <button type="submit" className="min-h-14 w-full rounded-xl border border-gray-300 bg-white px-4 text-lg font-bold text-gray-950 hover:bg-gray-50">
              Refuser la modification
            </button>
          </form>
          <p className="mt-2 text-center text-sm text-gray-600">Paiement sécurisé par Stripe, depuis le site seulement.</p>
        </>
      );
    }
  } else if (state === "PAID") {
    content = (
      <>
        <p role="status" className="mt-5 flex gap-3 rounded-2xl bg-emerald-50 p-4 text-base leading-6 text-emerald-900">
          <Check className="mt-1 h-5 w-5 shrink-0" />
          <span>
            <strong>Modification payée.</strong><br />
            Vos nouveaux horaires sont en vigueur.
            {receiptEmail && <> Un reçu est parti à <Value>{receiptEmail}</Value>.</>}
          </span>
        </p>
        <dl className="mt-4 rounded-2xl border border-gray-200 bg-white px-4 py-2 text-base">
          {row("Horaires", <Value>{range(after)}</Value>)}
          {row("Prix de la garde", <Value>{amount(after.totalCents)}</Value>)}
          {row("Écart payé", <Value>{amount(gapCents)}</Value>)}
        </dl>
        <h2 className="mt-6 text-lg font-bold text-gray-950">Historique</h2>
        <p className="mt-2 rounded-2xl border border-gray-200 bg-white p-4 text-base font-semibold text-gray-950">
          Horaires d’origine<Value>{colon}</Value><Value className="whitespace-nowrap">{priced(before)}</Value>
        </p>
      </>
    );
  } else if (state === "REFUSED") {
    content = (
      <>
        <p role="status" className="mt-5 flex gap-3 rounded-2xl bg-[#f6eee2] p-4 text-base leading-6 text-gray-900">
          <X className="mt-1 h-5 w-5 shrink-0" />
          <span><strong>Vous avez refusé la modification.</strong><br />Mégane est prévenue.</span>
        </p>
        <dl className="mt-4 rounded-2xl border border-gray-200 bg-white px-4 py-2 text-base">
          {row("Vos horaires", <Value>{range(before)}</Value>)}
          {row("Prix de la garde", <Value>{amount(before.totalCents)}</Value>)}
        </dl>
        <p className="mt-4 text-base leading-6 text-gray-600">Vous restez plus longtemps que prévu ? Appelez Mégane avant.</p>
      </>
    );
    footer = (
      <a href={callHref} className="flex min-h-14 w-full items-center justify-center gap-2 rounded-xl bg-orange-800 text-lg font-bold text-white hover:bg-orange-900">
        <Phone className="h-5 w-5" />
        Appeler Mégane
      </a>
    );
  } else if (state === "EXPIRED") {
    content = (
      <section className="mt-5 rounded-2xl bg-white p-4 shadow-sm">
        <Pill className="bg-stone-200 text-stone-800">Modification expirée</Pill>
        <h2 className="mt-3 text-xl font-bold text-gray-950">Le délai pour payer est passé</h2>
        <p className="mt-2 text-base leading-6 text-gray-600">
          C’était jusqu’au <Value>{deadline(deadlineAt)}</Value>.
          {originalValid && <> Vos horaires d’origine restent valables<Value>{colon}</Value>{original}.</>}
        </p>
        <a href={callHref} className="mt-4 flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-gray-300 bg-white text-base font-bold text-gray-950 hover:bg-gray-50">
          <Phone className="h-5 w-5" />
          Appeler Mégane pour changer
        </a>
      </section>
    );
  } else {
    content = (
      <section className="mt-5 rounded-2xl bg-white p-4 shadow-sm">
        <Pill className="bg-stone-200 text-stone-800">Modification annulée</Pill>
        <h2 className="mt-3 text-xl font-bold text-gray-950">{cancelledBySitter ? "Mégane a annulé la modification" : "La modification est annulée"}</h2>
        <p className="mt-2 text-base leading-6 text-gray-600">
          Rien n’est à payer.
          {originalValid && <> Vos horaires d’origine restent valables<Value>{colon}</Value>{original}.</>}
        </p>
      </section>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFbf7] px-5 pb-32 pt-28 md:pb-16 md:pt-36">
      <div className="mx-auto w-full max-w-lg">
        <Link href="/dashboard" className="inline-flex min-h-11 items-center gap-1 text-base font-semibold text-orange-800">
          <ChevronLeft className="h-4 w-4" />
          Mes réservations
        </Link>
        <div className="mt-2 flex items-start justify-between gap-3">
          <h1 className="text-2xl font-extrabold leading-tight text-gray-950">Garderie de <Value>{petNames}</Value></h1>
          {status && <Pill className={`mt-1 shrink-0 ${status.className}`}>{status.label}</Pill>}
        </div>
        <p className="mt-1 text-base text-gray-600"><Value>{dates}</Value></p>

        {error && (
          <p role="alert" className="mt-4 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-medium text-red-800">{error}</p>
        )}

        {content}

        {/* Dans le flux, après la règle : la barre de navigation mobile du site reste libre. */}
        <div className="mt-6">{footer}</div>
      </div>
    </div>
  );
}
