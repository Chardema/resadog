"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Clock3, Loader2, Mail, Phone, X } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { hoursProposalFormatters } from "@/components/booking/HoursProposalView";
import { formatBookingAmount, formatClockTime } from "@/lib/booking-locale-format";
import type { TrackingMissingItem, TrackingState, TrackingView } from "@/lib/booking-tracking-view";
import { LEGAL_INFORMATION } from "@/lib/legal";
import { formatPlanAmount, getPaymentPlanSummary, toPaymentPlanLocale } from "@/lib/payment-plan-text";
import { getServiceLabel } from "@/lib/services";

// Page privée de suivi (maquettes 07b et 07c). Lecture seule : aucun bouton ne
// modifie la demande (C30, C31). N'affiche que le prénom, la prestation, les
// dates, l'état (T22), ce qui manque (T24, T25), le montant lu sur la demande,
// T3, l'appel à Mégane et T14. Textes fixes en français, traduits par le
// LanguageProvider ; ceux qui portent un prénom ou un montant passent par t()
// puis data-no-translate.

const BADGES: Record<TrackingState, { label: string; className: string; icon: "clock" | "check" | "x" }> = {
  ADDRESS: { label: "Adresse à confirmer", className: "bg-amber-100 text-amber-900", icon: "clock" },
  TO_COMPLETE: { label: "Dossier à compléter", className: "bg-amber-100 text-amber-900", icon: "clock" },
  COMPLETE: { label: "Dossier complet, en attente de Mégane", className: "bg-emerald-50 text-emerald-800", icon: "check" },
  ACCEPTED: { label: "Demande acceptée", className: "bg-emerald-50 text-emerald-800", icon: "check" },
  DECLINED: { label: "Demande refusée", className: "bg-red-50 text-red-800", icon: "x" },
  CANCELLED: { label: "Demande annulée", className: "bg-stone-200 text-stone-800", icon: "x" },
  EXPIRED: { label: "Demande expirée", className: "bg-red-50 text-red-800", icon: "clock" },
};

const MISSING_LABELS: Record<TrackingMissingItem["kind"], string> = {
  profile: "fiche de {animal} à compléter",
  proof: "justificatif de date de naissance",
  verification: "vérification par Mégane",
};

// Contour de focus net : gris foncé, plus de 3:1 sur le blanc et sur le fond crème.
const focusRing = "focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-900";

const primaryButton = `flex min-h-12 w-full items-center justify-center gap-2 rounded-xl bg-orange-700 px-4 py-3 text-center font-bold text-white hover:bg-orange-800 disabled:cursor-not-allowed disabled:opacity-60 ${focusRing}`;
const secondaryButton = `flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-3 text-center font-bold text-gray-900 hover:border-orange-300 ${focusRing}`;

export function CallMegane() {
  return (
    <a href={`tel:${LEGAL_INFORMATION.phoneE164}`} className={secondaryButton}>
      <Phone className="h-4 w-4" aria-hidden="true" />
      Appeler Mégane
    </a>
  );
}

// T14 : « écrivez à Mégane » est le lien pour écrire (adresse du pied de page).
// La phrase vient du dictionnaire ; le verbe et « Mégane » sont repérés dans
// la langue courante.
function FooterHelp() {
  const { t } = useLanguage();
  const text = t("Pour annuler ou changer votre demande, écrivez à Mégane. Ce lien sert à suivre votre demande : ne le partagez pas.");
  const match = /(?:écrivez à|write to|escriba a|schreiben Sie) Mégane|Mégane/.exec(text);
  return (
    <p className="text-sm leading-6 text-gray-600">
      {match ? text.slice(0, match.index) : text}
      {match && (
        <a href={`mailto:${LEGAL_INFORMATION.contactEmail}`} className={`font-semibold text-orange-800 underline ${focusRing}`}>
          {match[0]}
        </a>
      )}
      {match && text.slice(match.index + match[0].length)}
    </p>
  );
}

export function TrackingRequestView({ view }: { view: TrackingView }) {
  const { t, locale } = useLanguage();
  const format = hoursProposalFormatters(locale);
  const animal = view.petNames.join(", ");
  const badge = BADGES[view.state];
  const BadgeIcon = badge.icon === "check" ? Check : badge.icon === "x" ? X : Clock3;
  const closed = view.state === "DECLINED" || view.state === "CANCELLED" || view.state === "EXPIRED";
  const onlyVerification = view.missing.length > 0 && view.missing.every((item) => item.kind === "verification");
  // Fiche de l'animal à compléter (connexion demandée par la page de la fiche, C34).
  const completeItem = view.missing.find((item) => item.kind !== "verification");
  const pending = view.state === "ADDRESS" || view.state === "TO_COMPLETE" || view.state === "COMPLETE";
  const addressUnconfirmed = pending && !view.emailConfirmed;
  const balanceLine = view.balance
    ? getPaymentPlanSummary(
        { depositAmount: view.chargedAtAcceptance ?? 0, balanceAmount: view.balance.amount, balanceDueDate: view.balance.dueDate },
        toPaymentPlanLocale(locale),
      ).lines[1]
    : null;
  // « ven. 18 déc., 9 h » ; sans heure (anciennes demandes) : le jour seul.
  const moment = (dateKey: string, time: string | null) =>
    time ? `${format.shortDay(dateKey)}, ${formatClockTime(time, locale)}` : format.shortDay(dateKey);
  const missingPrefix = t("Il manque : {liste}.").split("{liste}")[0].trim();
  // « Refaire ma demande » : /booking ne lit aujourd'hui que la prestation
  // (?service=). Dates et animal : PR 9 (C41).
  const rebookHref = `/booking?service=${encodeURIComponent(view.serviceType)}`;

  return (
    <div className="space-y-4">
      <div>
        {onlyVerification ? (
          // 07b D : l'état en petite pastille, la demande en titre.
          <div className="space-y-3">
            <span className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${badge.className}`}>
              <BadgeIcon className="h-3.5 w-3.5" aria-hidden="true" />
              {badge.label}
            </span>
            <h1 className="text-2xl font-extrabold leading-8 text-gray-950" data-no-translate>
              {t("Demande pour {animal}").replace(/\{animal\}/g, animal)}
            </h1>
          </div>
        ) : (
          // Icône alignée sur la première ligne du titre (32 px = leading-8).
          <div className="flex items-start gap-3">
            <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full ${badge.className}`}>
              <BadgeIcon className="h-4 w-4" aria-hidden="true" />
            </span>
            <h1 className="text-2xl font-extrabold leading-8 text-gray-950">{badge.label}</h1>
          </div>
        )}
        {(view.state === "ADDRESS" || view.state === "TO_COMPLETE" || view.state === "COMPLETE") && (
          <p className="mt-2 font-semibold text-gray-900">Réponse en principe sous 48 h, une fois votre dossier complet.</p>
        )}
      </div>

      {onlyVerification && (
        <div className="flex gap-3 rounded-xl bg-emerald-50 p-4 text-sm leading-6 text-emerald-900">
          <Check className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>Dossier envoyé. Mégane doit encore vérifier le justificatif.</p>
        </div>
      )}

      <section className="rounded-xl border border-stone-200 bg-white p-4 shadow-sm">
        <h2 className="font-bold text-gray-950">
          {getServiceLabel(view.serviceType)}
          <span data-no-translate>{` · ${animal}`}</span>
        </h2>
        <dl className="mt-3 space-y-2 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-gray-600">Arrivée</dt>
            <dd className="text-right font-semibold text-gray-950" data-no-translate>{moment(view.startDate, view.startTime)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-gray-600">Départ</dt>
            <dd className="text-right font-semibold text-gray-950" data-no-translate>{moment(view.endDate, view.endTime)}</dd>
          </div>
        </dl>
        <div className="mt-4 flex items-baseline justify-between gap-4 border-t border-stone-200 pt-4">
          <span className="text-lg font-bold text-gray-950">Total</span>
          <span className="text-lg font-bold text-gray-950" data-no-translate>{formatBookingAmount(view.totalPrice, locale)}</span>
        </div>
      </section>

      {view.missing.length > 0 && !onlyVerification && (
        <section className="rounded-xl border border-stone-200 bg-white p-4">
          <h2 className="text-sm font-bold text-gray-950" data-no-translate>{missingPrefix}</h2>
          <ul className="mt-2 space-y-1.5 text-sm font-semibold text-gray-900" data-no-translate>
            {view.missing.map((item, index) => (
              <li key={`${item.kind}-${item.animal}-${index}`} className="flex items-start gap-2">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" aria-hidden="true" />
                {t(MISSING_LABELS[item.kind]).replace(/\{animal\}/g, item.animal)}
              </li>
            ))}
          </ul>
        </section>
      )}

      {view.state === "ACCEPTED" && view.chargedAtAcceptance !== null && (
        <p className="text-sm text-gray-700" data-no-translate>
          {t("{montant} € débités à l’acceptation.").replace("{montant} €", formatPlanAmount(view.chargedAtAcceptance ?? 0, toPaymentPlanLocale(locale)))}
        </p>
      )}
      {balanceLine && <p className="text-sm text-gray-700" data-no-translate>{balanceLine}</p>}
      {view.state === "EXPIRED" && view.expiredIncomplete && (
        <p className="text-sm text-gray-700">Le dossier n’était pas complet avant la fin de la réservation de votre carte.</p>
      )}
      {closed && view.nothingCharged && <p className="text-sm text-gray-700">Rien n’a été débité.</p>}

      {pending && (
        <div className="flex gap-3 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>Votre carte est réservée environ 7 jours à partir de votre demande. Passé ce moment, la demande est fermée et rien n’est débité.</p>
        </div>
      )}

      {addressUnconfirmed && (
        // T33
        <div className="flex gap-3 rounded-xl bg-amber-50 p-4 text-sm leading-6 text-amber-900">
          <Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>Votre adresse e-mail n’est pas encore confirmée. Confirmez-la pour vous connecter et pour que Mégane puisse accepter votre demande.</p>
        </div>
      )}

      {(view.state === "ADDRESS" || (addressUnconfirmed && onlyVerification)) && (
        // « Adresse à confirmer », ou vérification seule (aucun « Compléter le
        // dossier » : sans ce bouton, aucun chemin depuis la page). Chemin existant : la connexion propose « Renvoyer l'email » d'un
        // compte non vérifié. /auth/verify-email/sent demande l'adresse dans
        // l'URL : la page de suivi ne la connaît pas (C31).
        <Link href="/auth/signin" className={primaryButton}>Confirmer mon adresse</Link>
      )}
      {completeItem && (
        // Fiche de l'animal : la connexion reste demandée, le lien n'ouvre
        // aucune session (C34).
        <Link href={`/pets/${encodeURIComponent(completeItem.petId)}/edit`} className={primaryButton}>Compléter le dossier</Link>
      )}
      {closed && <Link href={rebookHref} className={primaryButton}>Refaire ma demande</Link>}
      <CallMegane />

      <FooterHelp />
    </div>
  );
}

type ResendState = "idle" | "form" | "sending" | "sent" | "error";

// Page unique pour un lien expiré, inconnu ou mal formé (T15, C32) : rien
// n'indique si le lien a existé. Renvoi (T16) : même réponse pour toute adresse.
export function InvalidTrackingLink({ initialState = "idle" }: { initialState?: ResendState }) {
  const [state, setState] = useState<ResendState>(initialState);
  const emailRef = useRef<HTMLInputElement>(null);
  const formOpen = state === "form";
  // Le curseur arrive dans le champ à l'ouverture du formulaire.
  useEffect(() => {
    if (formOpen) emailRef.current?.focus();
  }, [formOpen]);
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setState("sending");
    setError(null);
    try {
      const response = await fetch("/api/suivi/renvoi", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email }),
      });
      if (response.ok) return setState("sent");
      const data = await response.json().catch(() => null);
      setError(typeof data?.error === "string" ? data.error : "Impossible d'envoyer l'email pour le moment.");
      setState("error");
    } catch {
      setError("Impossible d'envoyer l'email pour le moment.");
      setState("error");
    }
  };

  return (
    <div className="space-y-4">
      <h1 className="text-2xl font-extrabold text-gray-950">Ce lien n’est plus valable.</h1>
      {state === "idle" && (
        <button type="button" className={primaryButton} onClick={() => setState("form")}>
          Recevoir un nouveau lien
        </button>
      )}
      {(state === "form" || state === "sending" || state === "error") && (
        <form className="space-y-3" onSubmit={submit}>
          <label className="block text-sm font-semibold text-gray-900" htmlFor="suivi-email">E-mail</label>
          <input
            id="suivi-email"
            ref={emailRef}
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="min-h-12 w-full rounded-xl border border-stone-300 bg-white px-4 text-base text-gray-950 focus:border-gray-900 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-gray-900"
          />
          {error && <p className="text-sm font-semibold text-red-700" role="alert">{error}</p>}
          <button type="submit" className={primaryButton} disabled={state === "sending"} aria-busy={state === "sending"}>
            {state === "sending" && <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />}
            Recevoir un nouveau lien
          </button>
        </form>
      )}
      {state === "sent" && (
        <div className="flex gap-3 rounded-xl bg-emerald-50 p-4 text-sm leading-6 text-emerald-900" role="status">
          <Mail className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
          <p>Si une demande existe pour cette adresse, un e-mail vient de partir.</p>
        </div>
      )}
      <CallMegane />
    </div>
  );
}
