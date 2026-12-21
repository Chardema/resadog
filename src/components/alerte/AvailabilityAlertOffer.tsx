"use client";

import { useId, useRef, useState } from "react";
import { BellRing, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useLanguage } from "@/components/providers/LanguageProvider";
import type { AlertSpecies } from "@/lib/availability-alert";
import {
  alertServiceName,
  alertSpeciesName,
  alertText,
  formatAlertDates,
  formatAlertDateSpan,
} from "@/lib/availability-alert-texts";
import type { PublicCalendarServiceType } from "@/lib/public-calendar";

type FormState = "idle" | "sending" | "sent" | "rate_limited" | "error";

/**
 * Offre d'alerte sous le calendrier (planche 17) : période complète, puis
 * formulaire (adresse, case à cocher vide par défaut). Textes du dictionnaire
 * de l'alerte, hors traduction automatique de la page. Pas de <form> : l'offre
 * est rendue dans le formulaire du tunnel, qu'un envoi imbriqué déclencherait.
 */
export function AvailabilityAlertOffer({ serviceType, species, startDate, endDate, initiallyOpen = false }: {
  serviceType: PublicCalendarServiceType;
  species: AlertSpecies;
  startDate: string;
  endDate: string;
  initiallyOpen?: boolean;
}) {
  const { locale } = useLanguage();
  const ids = useId();
  const [open, setOpen] = useState(initiallyOpen);
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [state, setState] = useState<FormState>("idle");
  const emailRef = useRef<HTMLInputElement>(null);
  const text = (key: Parameters<typeof alertText>[1], values?: Record<string, string>) => alertText(locale, key, values);

  const dates = formatAlertDates(startDate, endDate, locale, "short");
  const fullLabel = dates.singleDay
    ? text("fullDay", { date: dates.fin })
    : text("fullRange", { debut: dates.debut, fin: dates.fin });

  const submit = async () => {
    if (!consent || state === "sending" || !emailRef.current?.reportValidity()) return;
    setState("sending");
    try {
      const response = await fetch("/api/alertes-disponibilite", {
        method: "POST",
        cache: "no-store",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, serviceType, species, startDate, endDate, locale, consent }),
      });
      setState(response.ok ? "sent" : response.status === 429 ? "rate_limited" : "error");
    } catch {
      setState("error");
    }
  };

  return (
    <div data-no-translate data-availability-alert className="space-y-3 rounded-xl border border-orange-200 bg-orange-50/60 p-4 text-sm text-gray-800">
      {!initiallyOpen && (
        <div className="space-y-2">
          <p className="font-semibold text-gray-900">{fullLabel}</p>
          <p>{text("fullHint")}</p>
          {!open && (
            <Button type="button" variant="outline" className="h-auto min-h-11 w-full gap-2 whitespace-normal rounded-xl sm:w-auto" onClick={() => setOpen(true)}>
              <BellRing className="size-4 shrink-0" aria-hidden="true" />
              {text("notifyMe")}
            </Button>
          )}
        </div>
      )}

      {open && state === "sent" && (
        <p role="status" className="flex items-start gap-2 rounded-lg bg-white p-3 font-medium text-gray-900">
          <CheckCircle2 className="mt-0.5 size-5 shrink-0 text-green-700" aria-hidden="true" />
          <span>{text("sent")}</span>
        </p>
      )}

      {open && state !== "sent" && (
        <div role="group" aria-label={fullLabel} className="space-y-3 rounded-lg bg-white p-3">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1">
            <dt className="text-gray-600">{text("service")}</dt>
            <dd className="min-w-0 break-words font-medium text-gray-900">{alertServiceName(serviceType, locale)}</dd>
            <dt className="text-gray-600">{text("petLabel")}</dt>
            <dd className="min-w-0 break-words font-medium text-gray-900">{alertSpeciesName(species, locale)}</dd>
            <dt className="text-gray-600">{text("dates")}</dt>
            <dd className="min-w-0 break-words font-medium text-gray-900">{formatAlertDateSpan(startDate, endDate, locale)}</dd>
          </dl>
          <div className="space-y-1">
            <label htmlFor={`${ids}-address`} className="block font-medium text-gray-900">{text("emailLabel")}</label>
            <Input
              ref={emailRef}
              id={`${ids}-address`}
              type="email"
              autoComplete="email"
              required
              maxLength={254}
              value={email}
              onChange={(event) => setEmail(event.target.value)}
              className="bg-white"
            />
          </div>
          <label htmlFor={`${ids}-consent`} className="flex items-start gap-3">
            <input
              id={`${ids}-consent`}
              type="checkbox"
              required
              checked={consent}
              onChange={(event) => setConsent(event.target.checked)}
              className="mt-0.5 size-5 shrink-0 accent-orange-700"
            />
            <span>{text("consent")}</span>
          </label>
          <p className="text-xs text-gray-600">{text("formNote")}</p>
          {(state === "rate_limited" || state === "error") && (
            <p role="alert" className="font-medium text-red-700">{text(state === "rate_limited" ? "tooMany" : "error")}</p>
          )}
          <Button type="button" onClick={submit} className="h-auto min-h-11 w-full whitespace-normal rounded-xl bg-orange-800 font-bold hover:bg-orange-900" disabled={!consent || state === "sending"}>
            {state === "sending" ? text("loading") : text("submit")}
          </Button>
        </div>
      )}
    </div>
  );
}
