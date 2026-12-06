"use client";

import { useEffect, useState } from "react";
import { CheckCircle2, Clock3, Mail, TriangleAlert } from "lucide-react";
import { HoursProposalPill } from "@/components/admin/HoursProposalPill";
import { useParkHours } from "@/components/booking/useParkHours";
import { buildDateRange } from "@/lib/booking-dates";
import { formatClockTime } from "@/lib/booking-locale-format";
import {
  DAY_CARE_HOURS_NOTE_MAX_LENGTH,
  formatEuros,
  formatSignedEuros,
  type DayCareHoursPlan,
} from "@/lib/day-care-hours-change";
import { getHoursGapDeadline } from "@/lib/day-care-hours-gap-rules";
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
  client?: { name?: string | null } | null;
  pets?: { name: string }[];
};

type PickupMode = "PARK_DAY" | "PARK_CLOSING" | "CUSTOM";

const clock = (time: string) => formatClockTime(time, "fr");
// Heures liées à la fermeture du parc : « 22 h 00 » comme « 22 h 30 ».
const parkClock = (time: string) => formatClockTime(time, "fr", true);
const range = (start: string, end: string) => `${clock(start)} à ${clock(end)}`;
const formatDateTime = (value: string) => new Date(value).toLocaleString("fr-FR", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris",
});
const formatDay = (dateKey: string) => new Date(`${dateKey}T12:00:00Z`).toLocaleDateString("fr-FR", {
  weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
});
// « ven. 11, 20 h » (heure de Paris)
const formatDeadline = (date: Date) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("fr-FR", {
    timeZone: "Europe/Paris", weekday: "short", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return `${parts.weekday} ${parts.day}, ${clock(`${parts.hour}:${parts.minute}`)}`;
};

/**
 * Horaires d'une garderie confirmée (maquettes G3 et H2-B). Le serveur
 * recalcule le prix. Écart nul : horaires changés, trace, e-mail
 * d'information. Écart positif : modification proposée, appliquée quand le
 * client a payé l'écart dans son espace. Écart négatif : refusé (PR suivante).
 * Un seul geste d'argent par écran (proposer ou annuler), avec confirmation.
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
  // « CANCEL », ou « PROPOSE:<horaires> » : la confirmation tombe si les horaires changent.
  const [confirming, setConfirming] = useState<string | null>(null);
  const [resend, setResend] = useState<{ busy: boolean; error?: string; done?: { changeId: string; message: string } }>({ busy: false });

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
  const clientName = booking.client?.name?.trim() || "le client";
  const petNames = (booking.pets || []).map((pet) => pet.name).join(", ");
  const dayLabel = dates.length > 1 ? `du ${formatDay(dates[0])} au ${formatDay(dates[dates.length - 1])}` : formatDay(dates[0]);
  const proposing = planOk?.action === "PROPOSE" && planOk.gap !== null;
  const confirmingPropose = confirming === `PROPOSE:${previewKey}`;
  // Dernier changement dont l'e-mail n'est pas parti (horaires toujours en place).
  const unsent = history[0] && !history[0].clientNotifiedAt
    && history[0].newStartTime === booking.startTime && history[0].newEndTime === booking.endTime ? history[0] : null;

  const choose = (next: PickupMode) => {
    setMode(next);
    if (next === "PARK_DAY") setEndTime(PARK_DAY_END_TIME);
    if (next === "PARK_CLOSING" && parkPickupTime) setEndTime(parkPickupTime);
  };

  async function cancelPending() {
    if (busy || !pending) return;
    setConfirming(null);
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
    // Écart à payer : confirmation avant que la demande parte au client.
    if (proposing && !confirmingPropose) {
      setConfirming(`PROPOSE:${previewKey}`);
      return;
    }
    setConfirming(null);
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

  async function resendHoursEmail(changeId: string) {
    if (resend.busy) return;
    setResend({ busy: true });
    try {
      const response = await fetch(`/api/admin/bookings/${booking.id}/hours/resend-email`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ changeId, requestId: crypto.randomUUID() }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) throw new Error(result?.error || "Renvoi impossible.");
      const message = result?.message || "E-mail d’horaires renvoyé au client.";
      setResend({ busy: false, done: { changeId, message } });
      await onUpdated(message);
    } catch (requestError) {
      setResend({ busy: false, error: requestError instanceof Error ? requestError.message : "Renvoi impossible." });
    }
  }

  const chipClass = (selected: boolean) => `min-h-11 rounded-lg border px-3 py-2 text-sm font-semibold ${selected ? "border-orange-700 bg-orange-50 text-orange-900" : "border-gray-300 bg-white text-gray-800"}`;

  return (
    <div className="space-y-3" data-no-translate>
      {unsent && unsent.id !== resend.done?.changeId && (
        <div role="alert" className="space-y-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="flex gap-2 font-semibold">
            <TriangleAlert className="mt-0.5 h-4 w-4 shrink-0" />
            <span>Le client n’a pas reçu l’e-mail des nouveaux horaires ({range(unsent.newStartTime, unsent.newEndTime)}). Renvoyez-le, ou prévenez-le directement.</span>
          </p>
          <button type="button" onClick={() => void resendHoursEmail(unsent.id)} disabled={resend.busy} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md border border-amber-400 bg-white px-3 py-2 text-sm font-bold text-amber-950 hover:bg-amber-100 disabled:cursor-not-allowed disabled:opacity-60">
            <Mail className="h-4 w-4" />
            {resend.busy ? "Envoi…" : "Renvoyer l’e-mail d’horaires"}
          </button>
          {resend.error && <p className="rounded-md border border-red-200 bg-white p-2 font-semibold text-red-800">{resend.error}</p>}
        </div>
      )}
      {resend.done && history[0]?.id === resend.done.changeId && (
        <p role="status" className="flex gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm font-semibold text-emerald-900">
          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
          <span>{resend.done.message}</span>
        </p>
      )}
      {(parkPlan.kind === "OK" || parkPlan.kind === "AFTER_MIDNIGHT") && (
        <p className="flex gap-2 rounded-lg border border-gray-200 bg-white p-3 text-sm text-gray-700">
          <Clock3 className="mt-0.5 h-4 w-4 shrink-0 text-orange-700" />
          <span>
            <strong className="text-gray-950">Fermeture du parc {dates.length > 1 ? "la plus tardive" : "ce jour-là"} : {parkClock(parkPlan.latest.closingTime)}{parkPlan.latest.closingMinutes >= 24 * 60 ? " le lendemain" : ""}</strong><br />
            Horaires indicatifs, source non officielle.{" "}
            {parkPlan.kind === "OK" ? `Reprise « jusqu’à la fermeture » : ${parkClock(parkPlan.pickupTime)}.` : "La reprise passerait minuit : garderie impossible jusqu’à la fermeture."}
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
        <div className="rounded-lg border border-gray-200 p-3 text-sm">
          <p className="font-bold text-gray-950">Modifications avec écart</p>
          <ul className="mt-2 space-y-2 text-gray-700">
            {proposals.map((proposal) => (
              <li key={proposal.id} className="flex items-start justify-between gap-3">
                <span>
                  {formatDateTime(proposal.createdAt)} : {range(proposal.newStartTime, proposal.newEndTime)}, écart {formatSignedEuros(proposal.gapCents / 100)}
                  {proposal.status === "AWAITING_PAYMENT" && ` · limite ${formatDateTime(proposal.deadlineAt)}${proposal.clientNotifiedAt ? "" : " · e-mail non envoyé"}${proposal.reminderSentAt ? " · relance envoyée" : ""}`}
                  {proposal.closeReason && ` · ${proposal.closeReason}`}
                  {proposal.lateRefundStatus && ` · paiement tardif, remboursement ${proposal.lateRefundStatus}`}
                </span>
                <HoursProposalPill kind={proposal.status} />
              </li>
            ))}
          </ul>
          {pending && confirming !== "CANCEL" && (
            <button type="button" disabled={busy} onClick={() => setConfirming("CANCEL")} className="mt-3 min-h-11 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 text-sm font-bold text-gray-950 disabled:opacity-50">
              Annuler la modification en attente
            </button>
          )}
          {pending && confirming === "CANCEL" && (
            <div role="alertdialog" aria-label="Annuler la modification ?" className="mt-3 space-y-2 rounded-xl border border-gray-200 bg-white p-4">
              <p className="text-lg font-bold text-gray-950">Annuler la modification ?</p>
              <p className="text-gray-700">{clientName} n’aura rien à payer et ne pourra plus payer l’écart de {formatEuros(pending.gapCents / 100)}. Les horaires d’origine restent valables.</p>
              <button type="button" disabled={busy} onClick={() => void cancelPending()} className="min-h-12 w-full rounded-lg bg-orange-800 px-3 py-2 font-bold text-white disabled:opacity-50">Oui, annuler la modification</button>
              <button type="button" disabled={busy} onClick={() => setConfirming(null)} className="min-h-12 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-bold text-gray-950">Pas maintenant</button>
            </div>
          )}
        </div>
      )}

      {pending ? null : !open ? (
        <button type="button" onClick={() => { setOpen(true); setConfirming(null); setStartTime(booking.startTime || "09:00"); setEndTime(booking.endTime || "18:00"); setMode("CUSTOM"); setError(""); }} className="inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-md bg-orange-800 px-3 py-2 text-sm font-bold text-white hover:bg-orange-900">
          <Clock3 className="h-4 w-4" />
          Modifier les horaires
        </button>
      ) : (
        <div className="space-y-3 rounded-lg border border-gray-300 bg-stone-50 p-3">
          <div>
            <div className="flex items-center justify-between gap-2">
              <p className="text-xl font-bold text-gray-950">Modifier les horaires</p>
              <button type="button" disabled={busy} onClick={() => { setOpen(false); setError(""); setConfirming(null); }} className="-my-2 -mr-2 min-h-11 px-2 text-sm font-semibold text-orange-800">Fermer</button>
            </div>
            <p className="text-sm text-gray-600">{petNames ? `${petNames} · ` : ""}{dayLabel}</p>
          </div>
          <label className="block text-sm font-semibold">
            Heure de dépôt
            <input type="time" value={startTime} onChange={(event) => setStartTime(event.target.value)} className="mt-1 block min-h-11 w-full rounded-md border bg-white p-2" disabled={busy} />
          </label>
          <div>
            <p className="text-sm font-semibold">Heure de reprise</p>
            <div className="mt-1 flex flex-wrap gap-2">
              <button type="button" aria-pressed={mode === "PARK_DAY"} className={chipClass(mode === "PARK_DAY")} onClick={() => choose("PARK_DAY")}>Jusqu’à {clock(PARK_DAY_END_TIME)}</button>
              {parkPickupTime && <button type="button" aria-pressed={mode === "PARK_CLOSING"} className={chipClass(mode === "PARK_CLOSING")} onClick={() => choose("PARK_CLOSING")}>Jusqu’à la fermeture du parc : {parkClock(parkPickupTime)}</button>}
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
            <dl className="rounded-xl border border-gray-200 bg-white p-4 text-sm">
              <div className="flex justify-between gap-3 py-1"><dt className="text-gray-600">Avant</dt><dd className="text-right font-semibold text-gray-950">{range(planOk.before.startTime, planOk.before.endTime)} · {formatEuros(planOk.before.total)}</dd></div>
              <div className="flex justify-between gap-3 py-1"><dt className="text-gray-600">Maintenant</dt><dd className="text-right font-semibold text-gray-950">{range(planOk.after.startTime, planOk.after.endTime)} · {planOk.after.total === null ? "non calculable" : formatEuros(planOk.after.total)}</dd></div>
              <div className="mt-2 flex items-center justify-between gap-3 border-t border-gray-200 pt-3">
                <dt className="font-bold text-gray-950">{proposing ? `Écart à payer par ${clientName}` : "Écart"}</dt>
                <dd className={`text-xl font-bold ${planOk.gap === 0 ? "text-emerald-700" : "text-orange-800"}`}>{planOk.gap === null ? "?" : formatSignedEuros(planOk.gap)}</dd>
              </div>
            </dl>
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
              <p className="flex gap-2 rounded-xl bg-orange-50 p-3 text-sm leading-6 text-gray-800">
                <Mail className="mt-1 h-4 w-4 shrink-0" />
                {proposing ? (
                  <span>{clientName} reçoit un e-mail. Le paiement de l’écart se fait <strong>sur le site</strong>, depuis son espace client, avant le <strong>{formatDeadline(getHoursGapDeadline(booking.startDate))}</strong>. Jusque-là, ses horaires d’origine restent valables.</span>
                ) : (
                  <span>Prix inchangé : {clientName} reçoit un e-mail d’information avec les anciens et les nouveaux horaires.</span>
                )}
              </p>
              <p className="text-sm text-gray-600">Rien n’est envoyé avant votre validation.</p>
            </>
          )}

          {planError && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-2 text-sm font-semibold text-red-800">{planError}</p>}
          {!changed && <p className="text-sm text-gray-600">Choisissez de nouveaux horaires pour voir le prix.</p>}

          {confirmingPropose && proposing && planOk?.gap != null ? (
            <div role="alertdialog" aria-label={`Demander ${formatEuros(planOk.gap)} à ${clientName} ?`} className="space-y-2 rounded-xl border border-gray-200 bg-white p-4 text-sm">
              <p className="text-lg font-bold text-gray-950">Demander {formatEuros(planOk.gap)} à {clientName} ?</p>
              <p className="text-gray-700">{clientName} reçoit l’e-mail tout de suite. Les horaires changent seulement quand l’écart est payé.</p>
              <button type="button" disabled={busy} onClick={() => void submit()} className="min-h-12 w-full rounded-lg bg-orange-800 px-3 py-2 font-bold text-white disabled:opacity-50">{busy ? "Envoi…" : `Oui, prévenir ${clientName}`}</button>
              <button type="button" disabled={busy} onClick={() => setConfirming(null)} className="min-h-12 w-full rounded-lg border border-gray-300 bg-white px-3 py-2 font-bold text-gray-950">Pas maintenant</button>
            </div>
          ) : (
            // Collé au-dessus de la barre de navigation mobile (AppNav) ; en bas sur grand écran.
            <div className="sticky bottom-[calc(4.5rem+env(safe-area-inset-bottom))] z-10 -mx-3 -mb-3 flex items-center justify-between gap-3 rounded-b-lg border-t border-gray-200 bg-white p-3 md:bottom-0">
              {proposing && planOk?.gap != null && (
                <p className="text-sm text-gray-600">Écart à payer par {clientName}<br /><span className="text-xl font-bold text-gray-950">{formatSignedEuros(planOk.gap)}</span></p>
              )}
              <button type="button" onClick={() => void submit()} disabled={busy || !canSubmit} className={`min-h-12 rounded-lg bg-orange-800 px-4 py-2 text-base font-bold text-white disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-600 ${proposing ? "" : "w-full"}`}>
                {busy ? "Enregistrement…" : "Valider et prévenir"}
              </button>
            </div>
          )}
          {error && <p role="alert" className="rounded-md border border-red-200 bg-red-50 p-2 text-sm font-semibold text-red-800">{error}</p>}
        </div>
      )}
    </div>
  );
}
