"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { Phone } from "lucide-react";
import { HoursProposalPill } from "@/components/admin/HoursProposalPill";
import { formatClockTime } from "@/lib/booking-locale-format";
import { formatEuros, formatSignedEuros } from "@/lib/day-care-hours-change";

type Item = {
  id: string;
  bookingId: string;
  kind: "CALL" | "LATE" | "STATUS";
  acknowledgeable: boolean;
  status: string;
  clientName: string;
  clientPhone: string | null;
  petNames: string[];
  startDate: string;
  newTotalCents: number;
  gapCents: number;
  deadlineAt: string;
  reminderSentAt: string | null;
  closedByName: string | null;
  lateRefundStatus: string | null;
};

const STATUS_TITLES: Record<string, string> = {
  AWAITING_PAYMENT: "modification en attente",
  PAID: "modification payée",
  REFUSED: "modification refusée",
  EXPIRED: "modification expirée",
  CANCELLED: "modification annulée",
};

const parisParts = (value: string) => Object.fromEntries(new Intl.DateTimeFormat("fr-FR", {
  timeZone: "Europe/Paris", weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
}).formatToParts(new Date(value)).map((part) => [part.type, part.value]));

// « ven. 11, 20 h »
const formatDeadline = (value: string) => {
  const parts = parisParts(value);
  return `${parts.weekday} ${parts.day}, ${formatClockTime(`${parts.hour}:${parts.minute}`, "fr")}`;
};

const formatToday = (value: string) => new Date(value).toLocaleDateString("fr-FR", {
  timeZone: "Europe/Paris", weekday: "long", day: "numeric", month: "long",
});

function describe(item: Item) {
  const pets = item.petNames.join(", ");
  if (item.kind === "CALL") {
    return {
      title: `${pets} · garde dans moins de 24 h`,
      pill: "TO_HANDLE",
      detail: `${item.clientName} n’a pas payé l’écart (${formatSignedEuros(item.gapCents / 100)}). Pas de relance si près de la garde : appelez ${item.clientName}. Limite : ${formatDeadline(item.deadlineAt)}.`,
    };
  }
  if (item.kind === "LATE") {
    return {
      title: `${pets} · paiement hors délai`,
      pill: "TO_HANDLE",
      detail: item.lateRefundStatus === "FAILED" || item.lateRefundStatus === "CANCELED"
        ? `Remboursement automatique impossible : remboursez ${formatEuros(item.gapCents / 100)} à la main dans Stripe et prévenez ${item.clientName}.`
        : `Paiement reçu après la clôture, remboursé en entier. Horaires d’origine conservés. Prévenez ${item.clientName}.`,
    };
  }
  const detail = item.status === "AWAITING_PAYMENT"
    ? `${item.clientName} a jusqu’au ${formatDeadline(item.deadlineAt)}. Écart : ${formatSignedEuros(item.gapCents / 100)}.${item.reminderSentAt ? " Relance envoyée." : ""}`
    : item.status === "PAID"
      ? `Nouveau prix : ${formatEuros(item.newTotalCents / 100)}.`
      : item.status === "CANCELLED" && item.closedByName
        ? `Annulée par ${item.closedByName}. Horaires d’origine conservés.`
        : "Horaires d’origine conservés.";
  return { title: `${pets} · ${STATUS_TITLES[item.status] || item.status}`, pill: item.status, detail };
}

/**
 * « À faire » des modifications d'horaires de garderie avec écart de prix
 * (maquette H2-A). Le chargement constate expirations et relances côté
 * serveur (aucun cron). « À traiter » d'abord, puis « À suivre ».
 */
export function DayCareHoursTodo() {
  const [today, setToday] = useState<string | null>(null);
  const [toHandle, setToHandle] = useState<Item[]>([]);
  const [toFollow, setToFollow] = useState<Item[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/day-care-hours-proposals");
      if (!response.ok) throw new Error();
      const data = await response.json();
      setToday(data.today || null);
      setToHandle(data.toHandle || []);
      setToFollow(data.toFollow || []);
      setError("");
    } catch {
      setError("« À faire » des horaires de garderie indisponible.");
    }
  }, []);

  useEffect(() => { void load(); }, [load]);

  async function acknowledge(id: string) {
    await fetch("/api/admin/day-care-hours-proposals", {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id }),
    }).catch(() => null);
    await load();
  }

  if (!error && toHandle.length === 0 && toFollow.length === 0) return null;

  const card = (item: Item) => {
    const { title, pill, detail } = describe(item);
    return (
      <li key={`${item.kind}-${item.id}`} className="rounded-xl border border-gray-200 bg-white p-4">
        <div className="flex items-start justify-between gap-3">
          <p className="font-bold text-gray-950">{title}</p>
          <HoursProposalPill kind={pill} />
        </div>
        <p className="mt-1 text-sm leading-6 text-gray-600">{detail}</p>
        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-semibold">
          {item.kind === "CALL" && item.clientPhone && (
            <a href={`tel:${item.clientPhone.replace(/\s+/g, "")}`} className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-gray-300 px-3 text-gray-950">
              <Phone className="h-4 w-4" />
              Appeler {item.clientName}
            </a>
          )}
          <Link href={`/admin/bookings?bookingId=${encodeURIComponent(item.bookingId)}`} className="inline-flex min-h-11 items-center text-orange-800">Ouvrir la réservation</Link>
          {item.acknowledgeable && (
            <button type="button" onClick={() => void acknowledge(item.id)} className="min-h-11 text-gray-600">Vu, retirer</button>
          )}
        </div>
      </li>
    );
  };

  const heading = (label: string, count: number) => (
    <div className="mt-5 flex items-center justify-between">
      <h3 className="text-lg font-bold text-gray-950">{label}</h3>
      <span className="grid h-7 min-w-7 place-items-center rounded-full bg-amber-100 px-2 text-sm font-bold text-amber-900">{count}</span>
    </div>
  );

  return (
    <section className="rounded-lg border border-gray-200 bg-[#FDFbf7] p-5 shadow-sm">
      <h2 className="text-2xl font-bold tracking-tight text-gray-950">À faire aujourd’hui</h2>
      {today && <p className="text-sm text-gray-600">{formatToday(today)}</p>}
      {error && <p role="alert" className="mt-3 rounded-md border border-red-200 bg-red-50 p-2 text-sm font-semibold text-red-800">{error}</p>}
      {toHandle.length > 0 && (
        <>
          {heading("À traiter", toHandle.length)}
          <ul className="mt-2 space-y-2">{toHandle.map(card)}</ul>
        </>
      )}
      {toFollow.length > 0 && (
        <>
          {heading("À suivre", toFollow.length)}
          <ul className="mt-2 space-y-2">{toFollow.map(card)}</ul>
        </>
      )}
    </section>
  );
}
