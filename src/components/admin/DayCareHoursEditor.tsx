"use client";

import { useEffect, useState } from "react";
import { Clock3, Mail, TriangleAlert } from "lucide-react";
import { useParkHours } from "@/components/booking/useParkHours";
import { buildDateRange } from "@/lib/booking-dates";
import { formatClockTime } from "@/lib/booking-locale-format";
import {
  DAY_CARE_HOURS_NOTE_MAX_LENGTH,
  formatEuros,
  formatSignedEuros,
  type DayCareHoursPlan,
} from "@/lib/day-care-hours-change";
import { PARK_DAY_END_TIME } from "@/lib/day-care-pickup";
import { planParkPickup } from "@/lib/park-hours";

type HoursChange = {
  id: string;
  changedByName: string;
  previousStartTime: string;
  previousEndTime: string;
  newStartTime: string;
  newEndTime: string;
  previousTotal: number;
  newTotal: number;
  clientNotifiedAt?: string | null;
  createdAt: string;
};

type HoursProposal = {
  id: string;
  status: string;
  newStartTime: string;
  newEndTime: string;
  gapCents: number;
  deadlineAt: string;
  reminderSentAt?: string | null;
  clientNotifiedAt?: string | null;
  closedByName?: string | null;
  closeReason?: string | null;
  lateRefundStatus?: string | null;
  createdAt: string;
};

// PROVISOIRE : pastilles simples en attendant les maquettes G3-C / G3-D.
const PROPOSAL_STATUS_LABELS: Record<string, string> = {
  AWAITING_PAYMENT: "En attente de paiement",
  PAID: "Payée",
  REFUSED: "Refusée",
  EXPIRED: "Expirée",
  CANCELLED: "Annulée",
};

type EditableBooking = {
  id: string;
  status: string;
  serviceType: string;
  startDate: string;
  endDate: string;
  startTime?: string | null;
  endTime?: string | null;
  totalPrice: number;
  hoursChanges?: HoursChange[];
  hoursProposals?: HoursProposal[];
};

type PickupMode = "PARK_DAY" | "PARK_CLOSING" | "CUSTOM";

const clock = (time: string) => formatClockTime(time, "fr");
const range = (start: string, end: string) => `${clock(start)} à ${clock(end)}`;
const formatDateTime = (value: string) => new Date(value).toLocaleString("fr-FR", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris",
});

/**
 * Horaires d'une garderie confirmée (maquette G3). Le serveur recalcule le
 * prix. Écart nul : horaires changés, trace, e-mail d'information. Écart
 * positif : modification proposée, appliquée quand le client a payé l'écart
 * dans son espace. Écart négatif : refusé (PR suivante).
 */
export function DayCareHoursEditor({ booking, onUpdated }: {
  booking: EditableBooking;
  onUpdated: (message: string) => Promise<void>;
}) {
  const [open, setOpen] = useState(false);
  const [startTime, setStartTime] = useState(booking.startTime || "09:00");
  const [endTime, setEndTime] = useState(booking.endTime || "18:00");
  const [mode, setMode] = useState<PickupMode>("CUSTOM");
  const [note, setNote] = useState("");
  const [preview, setPreview] = useState<{ key: string; plan: DayCareHoursPlan | null; blocker?: string | null; error?: string } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  const dates = buildDateRange(booking.startDate.slice(0, 10), booking.endDate.slice(0, 10));
  const parkPlan = planParkPickup(dates, useParkHours(booking.status === "CONFIRMED" ? dates : []));
  const parkPickupTime = parkPlan.kind === "OK" ? parkPlan.pickupTime : null;
  const previewKey = `${startTime}-${endTime}`;
  const changed = startTime !== booking.startTime || endTime !== booking.endTime;

  useEffect(() => {
    if (!open || !changed) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      fetch(`/api/admin/bookings/${booking.id}/hours?startTime=${encodeURIComponent(startTime)}&endTime=${encodeURIComponent(endTime)}`)
        .then(async (response) => {
          const data = await response.json().catch(() => null);
          if (cancelled) return;
          setPreview({ key: previewKey, plan: data?.plan ?? null, blocker: data?.blocker ?? null, error: response.ok ? undefined : data?.error || "Aperçu impossible." });
        })
        .catch(() => { if (!cancelled) setPreview({ key: previewKey, plan: null, error: "Aperçu impossible." }); });
    }, 250);
    return () => { cancelled = true; window.clearTimeout(timer); };
  }, [open, changed, booking.id, startTime, endTime, previewKey]);

  if (booking.serviceType !== "DAY_CARE" || booking.status !== "CONFIRMED") return null;

  const current = preview?.key === previewKey ? preview : null;
  const plan = changed ? current?.plan ?? null : null;
  const planOk = plan?.ok ? plan : null;
  const planError = changed ? (plan && !plan.ok ? plan.error : current?.error) : "";
  const blocker = changed ? current?.blocker ?? null : null;
  const canSubmit = Boolean(planOk?.allowed) && !blocker;
  const history = booking.hoursChanges || [];
  const proposals = booking.hoursProposals || [];
  const pending = proposals.find((proposal) => proposal.status === "AWAITING_PAYMENT") || null;

  const choose = (next: PickupMode) => {
    setMode(next);
    if (next === "PARK_DAY") setEndTime(PARK_DAY_END_TIME);
    if (next === "PARK_CLOSING" && parkPickupTime) setEndTime(parkPickupTime);
  };

  async function cancelPending() {
    if (busy || !pending) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/bookings/${booking.id}/hours/proposal`, { method: "DELETE" });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "Annulation impossible.");
      await onUpdated(result?.message || "Modification annulée.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Annulation impossible.");
    } finally {
      setBusy(false);
    }
  }

  async function submit() {
    if (busy || !canSubmit) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/bookings/${booking.id}/hours`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ startTime, endTime, note: note.trim() || undefined }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "Modification impossible.");
      setOpen(false);
      setNote("");
      await onUpdated(result?.message || "Horaires modifiés.");
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Modification impossible.");
    } finally {
      setBusy(false);
    }
  }

  const chipClass = (selected: boolean) => `min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold ${selected ? "border-orange-700 bg-orange-50 text-orange-900" : "border-gray-300 bg-white text-gray-800"}`;

  return (
    <div className="space-y-3" data-no-translate>
      {(parkPlan.kind === "OK" || parkPlan.kind === "AFTER_MIDNIGHT") && (
        <p className="flex gap-2 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-700">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-orange-700" />
          <span>
            <strong className="text-gray-950">Fermeture du parc {dates.length > 1 ? "la plus tardive" : "ce jour-là"} : {clock(parkPlan.latest.closingTime)}{parkPlan.latest.closingMinutes >= 24 * 60 ? " le lendemain" : ""}</strong><br />
            Horaires indicatifs, source non officielle.{" "}
            {parkPlan.kind === "OK" ? `Reprise « jusqu'à la fermeture » : ${clock(parkPlan.pickupTime)}.` : "La reprise passerait minuit : garderie impossible jusqu'à la fermeture."}
          </span>
        </p>
      )}

      <div className="rounded-lg border border-gray-200 p-3 text-sm">
        <p className="font-bold text-gray-950">Historique des horaires</p>
        {history.length === 0 ? (
          <p className="mt-1 text-gray-500">Aucune modification</p>
        ) : (
          <ul className="mt-1 space-y-1 text-gray-700">
            {history.map((change) => (
              <li key={change.id}>
                {formatDateTime(change.createdAt)} · {change.changedByName} : {range(change.previousStartTime, change.previousEndTime)} ({formatEuros(change.previousTotal)}) → {range(change.newStartTime, change.newEndTime)} ({formatEuros(change.newTotal)}){change.clientNotifiedAt ? " · client prévenu par e-mail" : " · e-mail non envoyé"}
              </li>
            ))}
          </ul>
        )}
      </div>

      {proposals.length > 0 && (
        <div className="rounded-lg border border-gray-200 p-3 text-sm" data-provisional="hours-proposals">
          <p className="font-bold text-gray-950">Modifications avec écart</p>
          <ul className="mt-1 space-y-1 text-gray-700">
            {proposals.map((proposal) => (
              <li key={proposal.id}>
                <span className="mr-1 rounded border border-gray-300 px-1.5 py-0.5 text-xs font-bold">{PROPOSAL_STATUS_LABELS[proposal.status] || proposal.status}</span>
                {formatDateTime(proposal.createdAt)} : {clock(proposal.newStartTime)} à {clock(proposal.newEndTime)}, écart {formatSignedEuros(proposal.gapCents / 100)}
                {proposal.status === "AWAITING_PAYMENT" && ` · limite ${formatDateTime(proposal.deadlineAt)}${proposal.clientNotifiedAt ? "" : " · e-mail non envoyé"}${proposal.reminderSentAt ? " · relance envoyée" : ""}`}
                {proposal.closeReason && ` · ${proposal.closeReason}`}
                {proposal.lateRefundStatus && ` · paiement tardif, remboursement ${proposal.lateRefundStatus}`}
              </li>
            ))}
          </ul>
          {pending && (
            <button type="button" disabled={busy} onClick={() => void cancelPending()} className="mt-2 min-h-11 w-full rounded-md border border-orange-800 px-3 py-2 text-sm font-bold text-orange-900 disabled:opacity-50">
              Annuler la modification en attente
            </button>
          )}
        </div>
      )}

      {!open ? (
        <button type="button" onClick={() => { setOpen(true); setStartTime(booking.startTime || "09:00"); setEndTime(booking.endTime || "18:00"); setMode("CUSTOM"); setError(""); }} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-orange-800 px-3 py-2 text-sm font-bold text-white hover:bg-orange-900">
          <Clock3 className="h-4 w-4" />
          Modifier les horaires
        </button>
      ) : (
        <div className="space-y-3 rounded-lg border border-gray-300 bg-stone-50 p-3">
          <div className="flex items-center justify-between gap-2">
            <p className="text-base font-bold text-gray-950">Modifier les horaires</p>
            <button type="button" disabled={busy} onClick={() => { setOpen(false); setError(""); }} className="-my-2 -mr-2 min-h-11 px-2 text-sm font-semibold text-orange-800">Fermer</button>
          </div>
          <label className="block text-sm font-semibold">
            Heure de dépôt
            <input type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} className="mt-1 block min-h-11 w-full rounded-md border bg-white p-2" disabled={busy} />
          </label>
          <div>
            <p className="text-sm font-semibold">Heure de reprise</p>
            <div className="mt-1 flex flex-wrap gap-2">
              <button type="button" aria-pressed={mode === "PARK_DAY"} className={chipClass(mode === "PARK_DAY")} onClick={() => choose("PARK_DAY")}>Jusqu&apos;à {clock(PARK_DAY_END_TIME)}</button>
              {parkPickupTime && <button type="button" aria-pressed={mode === "PARK_CLOSING"} className={chipClass(mode === "PARK_CLOSING")} onClick={() => choose("PARK_CLOSING")}>Jusqu&apos;à la fermeture du parc : {clock(parkPickupTime)}</button>}
              <button type="button" aria-pressed={mode === "CUSTOM"} className={chipClass(mode === "CUSTOM")} onClick={() => choose("CUSTOM")}>Autre heure</button>
            </div>
            {mode === "CUSTOM" && (
              <label className="mt-2 block text-sm font-semibold">
                Reprise à
                <input type="time" value={endTime} onChange={(event) => setEndTime(event.target.value)} className="mt-1 block min-h-11 w-full rounded-md border bg-white p-2" disabled={busy} />
              </label>
            )}
          </div>

          {planOk && (
            <table className="w-full rounded-lg bg-white text-sm">
              <thead>
                <tr className="text-left text-gray-500"><th className="p-2 font-normal" /><th className="p-2 font-semibold">Avant</th><th className="p-2 font-bold text-gray-950">Maintenant</th></tr>
              </thead>
              <tbody>
                <tr><td className="p-2 text-gray-500">Horaires</td><td className="p-2">{range(planOk.before.startTime, planOk.before.endTime)}</td><td className="p-2 font-bold">{range(planOk.after.startTime, planOk.after.endTime)}</td></tr>
                <tr><td className="p-2 text-gray-500">Prix</td><td className="p-2">{formatEuros(planOk.before.total)}</td><td className="p-2 font-bold">{planOk.after.total === null ? "non calculable" : formatEuros(planOk.after.total)}</td></tr>
                <tr className="border-t"><td className="p-2 font-bold" colSpan={2}>Écart</td><td className={`p-2 text-lg font-bold ${planOk.gap === 0 ? "text-emerald-700" : "text-orange-800"}`}>{planOk.gap === null ? "?" : formatSignedEuros(planOk.gap)}</td></tr>
              </tbody>
            </table>
          )}

          {planOk && !planOk.allowed && (
            <p role="alert" className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{planOk.refusal}</span>
            </p>
          )}

          {blocker && (
            <p role="alert" className="flex gap-2 rounded-md border border-amber-300 bg-amber-50 p-3 text-sm font-semibold text-amber-950">
              <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{blocker}</span>
            </p>
          )}

          {canSubmit && (
            <>
              <label className="block text-sm font-semibold">
                Message pour le client (facultatif)
                <textarea value={note} maxLength={DAY_CARE_HOURS_NOTE_MAX_LENGTH} onChange={(event) => setNote(event.target.value)} rows={2} placeholder="Ex. : reprise après la fermeture du parc" className="mt-1 block w-full rounded-md border bg-white p-2 font-normal" disabled={busy} />
              </label>
              <p className="flex gap-2 rounded-md bg-orange-50 p-3 text-sm text-gray-800">
                <Mail className="mt-0.5 h-4 w-4 shrink-0" />
                {planOk?.action === "PROPOSE" ? (
                  <span>Le prix monte : le client reçoit un e-mail avec un lien vers son espace client, où il paie l&apos;écart ou refuse. Les horaires d&apos;origine restent valables tant que l&apos;écart n&apos;est pas payé (limite : la veille à 20 h). <strong>Rien n&apos;est envoyé avant votre validation.</strong></span>
                ) : (
                  <span>Prix inchangé : le client reçoit un e-mail d&apos;information avec les anciens et les nouveaux horaires. <strong>Rien n&apos;est envoyé avant votre validation.</strong></span>
                )}
              </p>
            </>
          )}

          {planError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-2 text-sm font-semibold text-red-800">{planError}</p>}
          {!changed && <p className="text-sm text-gray-600">Choisissez de nouveaux horaires pour voir le prix.</p>}

          <button type="button" onClick={() => void submit()} disabled={busy || !canSubmit} className="min-h-11 w-full rounded-md bg-orange-800 px-3 py-2 text-sm font-bold text-white disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-600">
            {busy ? "Enregistrement…" : "Valider et prévenir"}
          </button>
          {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-2 text-sm font-semibold text-red-800">{error}</p>}
        </div>
      )}
    </div>
  );
}
