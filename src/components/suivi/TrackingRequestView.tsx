"use client";

import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Check, Clock3, Mail, Phone, X } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { hoursProposalFormatters } from "@/components/booking/HoursProposalView";
import { formatBookingAmount, formatClockTime } from "@/lib/booking-locale-format";
import type { TrackingMissingItem, TrackingState, TrackingView } from "@/lib/booking-tracking-view";
import { LEGAL_INFORMATION } from "@/lib/legal";
import { getServiceLabel } from "@/lib/services";

// Page privée de suivi (maquettes 07b et 07c). Lecture seule : aucun bouton ne
// modifie la demande (C30, C31). N'affiche que le prénom, la prestation, les
// dates, l'état (T22), ce qui manque (T24, T25), le montant lu sur la demande,
// T3, l'appel à Mégane et T14. Textes fixes en français, traduits par le
// LanguageProvider ; ceux qui portent un prénom ou un montant passent par t()
// puis data-no-translate.

const BADGES: Record<TrackingState, { label: string; className: string; icon: "clock" | "check" | "x" }> = {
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

const primaryButton = "flex min-h-12 w-full items-center justify-center rounded-xl bg-orange-700 px-4 py-3 text-center font-bold text-white hover:bg-orange-800";
const secondaryButton = "flex min-h-12 w-full items-center justify-center gap-2 rounded-xl border border-stone-200 bg-white px-4 py-3 text-center font-bold text-gray-900 hover:border-orange-300";

function CallMegane() {
  return (
    <a href={`tel:${LEGAL_INFORMATION.phoneE164}`} className={secondaryButton}>
      <Phone className="h-4 w-4" aria-hidden="true" />
      Appeler Mégane
    </a>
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
  const canComplete = view.missing.some((item) => item.kind !== "verification");
  // « ven. 18 déc., 9 h » ; sans heure (anciennes demandes) : le jour seul.
  const moment = (dateKey: string, time: string | null) =>
    time ? `${format.shortDay(dateKey)}, ${formatClockTime(time, locale)}` : format.shortDay(dateKey);
  const missingPrefix = t("Il manque : {liste}.").split("{liste}")[0].trim();
  // « Refaire ma demande » : /booking ne lit aujourd'hui que la prestation
  // (?service=). Dates et animal : PR 9 (C41).
  const rebookHref = `/booking?service=${encodeURIComponent(view.serviceType)}`;

  return (
    <div className="space-y-4">
      <div>
        <div className="flex items-center gap-3">
          <span className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${badge.className}`}>
            <BadgeIcon className="h-4 w-4" aria-hidden="true" />
          </span>
          <h1 className="text-2xl font-extrabold text-gray-950">{badge.label}</h1>
        </div>
        {(view.state === "TO_COMPLETE" || view.state === "COMPLETE") && (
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

      {view.missing.length > 0 && (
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
          {t("{montant} € débités à l’acceptation.").replace("{montant} €", formatBookingAmount(view.chargedAtAcceptance, locale))}
        </p>
      )}
      {closed && view.nothingCharged && <p className="text-sm text-gray-700">Rien n’a été débité.</p>}

      {canComplete && (
        // Espace client : la connexion reste demandée, le lien n'ouvre
        // aucune session (C34).
        <Link href="/pets" className={primaryButton}>Compléter le dossier</Link>
      )}
      {closed && <Link href={rebookHref} className={primaryButton}>Refaire ma demande</Link>}
      <CallMegane />

      <p className="text-sm leading-6 text-gray-600">
        Pour annuler ou changer votre demande, écrivez à Mégane. Ce lien sert à suivre votre demande : ne le partagez pas.
      </p>
    </div>
  );
}

type ResendState = "idle" | "form" | "sending" | "sent" | "error";

// Page unique pour un lien expiré, inconnu ou mal formé (T15, C32) : rien
// n'indique si le lien a existé. Renvoi (T16) : même réponse pour toute adresse.
export function InvalidTrackingLink({ initialState = "idle" }: { initialState?: ResendState }) {
  const [state, setState] = useState<ResendState>(initialState);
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
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className="min-h-12 w-full rounded-xl border border-stone-300 bg-white px-4 text-base text-gray-950 focus:border-orange-500 focus:outline-none"
          />
          {error && <p className="text-sm font-semibold text-red-700" role="alert">{error}</p>}
          <button type="submit" className={primaryButton} disabled={state === "sending"}>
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
