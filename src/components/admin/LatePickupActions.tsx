"use client";

import { useRef, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import type { getLatePickupState, previewLatePickup } from "@/lib/retard-reprise-server";
import { formatLatePickupDuration } from "@/lib/retard-reprise-texts";

type State = Awaited<ReturnType<typeof getLatePickupState>>;
type Fee = State["fees"][number];
type Preview = Awaited<ReturnType<typeof previewLatePickup>>;
type Step = "input" | "review" | "confirm";

const euros = (cents: number) => `${cents / 100} €`;
const frenchDate = (key: string) => key.split("-").reverse().join("/");
const CAP_LABELS = { DOG: "Plafond chien", CAT: "Plafond chat", MIXED: "Plafond au total" } as const;

// Date et heure de Paris, quel que soit le fuseau de l'appareil.
const parisNow = () =>
  new Intl.DateTimeFormat("sv-SE", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit",
  }).format(new Date()).split(" ");

const FIELD = "mt-1 block w-full rounded border border-gray-300 p-2";
const PRIMARY = "bg-orange-800 hover:bg-orange-900";

function Row({ label, value, strong = false }: { label: string; value: ReactNode; strong?: boolean }) {
  return (
    <div className={`flex justify-between gap-4 py-2 ${strong ? "text-lg font-bold" : ""}`}>
      <dt>{label}</dt>
      <dd className="text-right font-semibold">{value}</dd>
    </div>
  );
}

/** Saisie de l'heure réelle, calcul, puis débit validé ou supplément offert. */
export function LatePickupActions({ bookingId }: { bookingId: string }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [state, setState] = useState<State | null>(null);
  const [step, setStep] = useState<Step>("input");
  const [preview, setPreview] = useState<Preview | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState("");
  const [pickupDate, setPickupDate] = useState("");
  const [actualDate, setActualDate] = useState("");
  const [actualTime, setActualTime] = useState("");
  const [agreed, setAgreed] = useState(false);
  const [agreedDate, setAgreedDate] = useState("");
  const [agreedTime, setAgreedTime] = useState("");
  const [agreedNote, setAgreedNote] = useState("");

  const url = `/api/admin/bookings/${bookingId}/late-pickup`;
  const fee = state?.fees.find((item) => item.pickupDate === pickupDate);
  const together = (state?.petNames.length || 0) > 1;

  async function request(init?: RequestInit) {
    setWorking(true);
    setError("");
    try {
      const response = await fetch(url, init);
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Traitement non confirmé");
      return data;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Traitement non confirmé");
      return null;
    } finally {
      setWorking(false);
    }
  }

  const post = (body: Record<string, unknown>) =>
    request({ method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

  const input = {
    pickupDate, actualDate, actualTime,
    ...(agreed ? { agreedDate: agreedDate || pickupDate, agreedTime: agreedTime || null, agreedNote } : {}),
  };

  function choosePickup(date: string) {
    setPickupDate(date);
    setActualDate(date);
    setStep("input");
    setPreview(null);
    setError("");
  }

  async function open() {
    dialog.current?.showModal();
    setState(null);
    setStep("input");
    setPreview(null);
    setActualTime("");
    setAgreed(false);
    setAgreedDate("");
    setAgreedTime("");
    setAgreedNote("");
    const data: State | null = await request();
    if (!data) return;
    setState(data);
    // La reprise du jour, sinon la dernière déjà passée.
    const today = parisNow()[0];
    choosePickup(data.pickupDates.findLast((date) => date <= today) || data.pickupDates[0] || "");
  }

  async function showPreview() {
    const data = await post({ action: "preview", ...input });
    if (!data) return;
    setPreview(data.preview);
    setStep("review");
  }

  async function decide(action: "charge" | "waive" | "waive_refused" | "verify" | "email") {
    const data = await post(
      action === "charge"
        ? { action, ...input, expectedAmountCents: preview?.amountCents }
        : action === "waive" ? { action, ...input } : { action, pickupDate }
    );
    const updated: Fee | undefined = data?.fee;
    if (updated) {
      setState((current) => current && { ...current, fees: [...current.fees.filter((item) => item.pickupDate !== updated.pickupDate), updated] });
      return;
    }
    // Réponse perdue : l'état enregistré fait foi, jamais un second débit.
    const saved = await fetch(url).then((response) => (response.ok ? response.json() : null)).catch(() => null);
    if (saved) setState(saved);
  }

  const callClient = state?.clientPhone && (
    <a href={`tel:${state.clientPhone.replace(/[^\d+]/g, "")}`} className="rounded-md border border-gray-300 bg-white px-4 py-2 text-center text-sm font-medium text-gray-700 hover:bg-gray-50">Appeler le client</a>
  );

  return (
    <>
      <Button type="button" variant="outline" className="w-full" onClick={open}>Retard à la reprise</Button>
      <dialog
        ref={dialog}
        aria-labelledby={`late-pickup-${bookingId}`}
        className="fixed inset-0 m-auto max-h-[90vh] w-[min(94vw,520px)] overflow-y-auto rounded-xl p-6 text-left shadow-xl backdrop:bg-black/50"
        onCancel={(event) => { if (working) event.preventDefault(); }}
      >
        <h2 id={`late-pickup-${bookingId}`} className="text-xl font-bold">
          {!fee && step === "review" ? "Vérifier le montant" : !fee && step === "confirm" ? `Débiter ${euros(preview?.amountCents || 0)} ?` : "Retard à la reprise"}
        </h2>
        {state && <p className="mt-1 text-sm text-gray-600">{[state.petNames.join(" et "), state.clientName].filter(Boolean).join(" · ")}</p>}
        {!state && !error && <p className="mt-4 text-sm">Chargement…</p>}

        {state && (fee || step === "input") && state.pickupDates.length > 1 && (
          <label className="mt-4 block text-sm font-medium">Jour de reprise
            <select value={pickupDate} disabled={working} onChange={(event) => choosePickup(event.target.value)} className={FIELD}>
              {state.pickupDates.map((date) => <option key={date} value={date}>{frenchDate(date)}</option>)}
            </select>
          </label>
        )}

        {fee?.status === "CHARGED" && (
          <div className="mt-4 rounded-lg bg-green-50 p-4 text-sm text-green-950">
            <p className="font-bold">Supplément débité : {euros(fee.amountCents)}</p>
            <p className="mt-1">{fee.emailSent ? "Détail envoyé au client par e-mail." : "E-mail au client non confirmé."}</p>
          </div>
        )}
        {fee?.status === "WAIVED" && (
          <div className="mt-4 rounded-lg bg-green-50 p-4 text-sm text-green-950">
            <p className="font-bold">Supplément offert</p>
            <p className="mt-1">0 € enregistré. Aucun débit possible pour cette reprise. {fee.emailSent ? "E-mail envoyé au client." : "E-mail au client non confirmé."}</p>
          </div>
        )}
        {fee?.status === "REFUSED" && (
          <div className="mt-4 rounded-lg bg-red-50 p-4 text-sm text-red-950">
            <p className="font-bold">Débit non effectué</p>
            <p className="mt-1">Paiement refusé ou authentification demandée. Aucune nouvelle tentative automatique.</p>
          </div>
        )}
        {fee?.status === "PROCESSING" && (
          <div className="mt-4 rounded-lg bg-amber-50 p-4 text-sm text-amber-950">
            <p className="font-bold">Paiement à vérifier</p>
            <p className="mt-1">Ne relancez pas le débit. Vérifiez d’abord le paiement.</p>
          </div>
        )}
        {fee && <p className="mt-2 text-xs text-gray-500">Décision {fee.decidedByName ? `de ${fee.decidedByName} ` : ""}le {new Date(fee.decidedAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris", dateStyle: "short", timeStyle: "short" })}</p>}

        {state && !fee && state.blocked && <p className="mt-4 rounded-lg bg-amber-50 p-4 text-sm text-amber-950">{state.blocked}</p>}

        {state && !fee && !state.blocked && step === "input" && (
          <form className="mt-4 space-y-4" onSubmit={(event) => { event.preventDefault(); void showPreview(); }}>
            <p className="text-sm">{together ? "Reprise commune prévue" : "Reprise prévue"} <strong>{state.expectedTime || "heure manquante"}</strong></p>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium">Date réelle<input required type="date" value={actualDate} min={pickupDate} onChange={(event) => setActualDate(event.target.value)} className={FIELD} /></label>
              <label className="block text-sm font-medium">Heure réelle de reprise<input required type="time" value={actualTime} onChange={(event) => setActualTime(event.target.value)} className={FIELD} /></label>
            </div>
            <label className="flex gap-2 text-sm"><input type="checkbox" checked={agreed} onChange={(event) => setAgreed(event.target.checked)} />Un autre horaire a été convenu, ou une période est déjà réglée</label>
            {agreed && (
              <div className="space-y-4 rounded-lg border border-gray-200 p-3">
                <p className="text-xs text-gray-600">Un simple avertissement de retard ne change pas l’horaire prévu.</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <label className="block text-sm font-medium">Date convenue<input type="date" value={agreedDate || pickupDate} min={pickupDate} onChange={(event) => setAgreedDate(event.target.value)} className={FIELD} /></label>
                  <label className="block text-sm font-medium">Heure convenue<input required type="time" value={agreedTime} onChange={(event) => setAgreedTime(event.target.value)} className={FIELD} /></label>
                </div>
                <label className="block text-sm font-medium">Trace de l’accord<input required value={agreedNote} maxLength={500} onChange={(event) => setAgreedNote(event.target.value)} placeholder="Appel, message, période réglée" className={FIELD} /></label>
              </div>
            )}
            <p className="text-sm text-gray-600">La saisie ne débite rien.</p>
            <Button type="submit" disabled={working} className={`w-full ${PRIMARY}`}>{working ? "Calcul…" : "Voir le calcul"}</Button>
          </form>
        )}

        {!fee && preview && step === "review" && (
          <>
            <dl className="mt-4 divide-y divide-gray-200 text-sm">
              <Row label={together ? "Reprise commune prévue" : "Reprise prévue"} value={`${preview.expectedDate === actualDate ? "" : `${frenchDate(preview.expectedDate)} `}${preview.expectedTime}`} />
              <Row label="Reprise réelle" value={`${preview.expectedDate === actualDate ? "" : `${frenchDate(actualDate)} `}${actualTime}`} />
              <Row label="Au-delà des 15 min" value={formatLatePickupDuration(preview.billableMinutes, "fr")} />
              <Row label="Heures commencées" value={`${preview.startedHours} × 5 €`} />
              <Row label={CAP_LABELS[preview.cap]} value={euros(preview.capCents)} />
              {preview.alreadyCents > 0 && <Row label="Déjà compté, autre réservation" value={`− ${euros(preview.alreadyCents)}`} />}
              <Row strong label={preview.alreadyCents > 0 ? "Reste du supplément" : together ? "Un seul supplément" : "Supplément"} value={euros(preview.amountCents)} />
            </dl>
            {preview.amountCents === 0 && (
              <p className="mt-3 rounded-lg bg-green-50 p-3 text-sm text-green-950">
                {preview.alreadyWaived
                  ? "Supplément déjà offert pour cette reprise, sur une autre réservation du client."
                  : preview.alreadyCents
                    ? "Rien à ajouter : le supplément de cette reprise est déjà compté sur une autre réservation du client."
                    : "Aucun supplément : les 15 premières minutes sont gratuites."}
              </p>
            )}
            {preview.amountCents > 0 && !preview.hasCard && (
              <div className="mt-3 rounded-lg bg-red-50 p-3 text-sm text-red-950"><p className="font-bold">Débit non effectué</p><p>Carte absente. Aucun débit possible.</p></div>
            )}
            <div className="mt-4 grid gap-2">
              {preview.amountCents > 0 && preview.hasCard && <Button type="button" disabled={working} className={PRIMARY} onClick={() => setStep("confirm")}>Valider et débiter {euros(preview.amountCents)}</Button>}
              {preview.amountCents > 0 && !preview.hasCard && callClient}
              {preview.amountCents > 0 && <Button type="button" variant="outline" disabled={working} onClick={() => decide("waive")}>Offrir le supplément</Button>}
              <Button type="button" variant="ghost" disabled={working} onClick={() => setStep("input")}>Corriger l’heure</Button>
            </div>
          </>
        )}

        {!fee && preview && step === "confirm" && (
          <>
            <p className="mt-4 text-sm">Carte {preview.cardLast4 ? `•••• ${preview.cardLast4} ` : ""}autorisée à la réservation. Le détail sera envoyé par e-mail.</p>
            <div className="mt-4 grid gap-2">
              <Button type="button" disabled={working} className={PRIMARY} onClick={() => decide("charge")}>{working ? "Débit en cours…" : `Oui, débiter ${euros(preview.amountCents)}`}</Button>
              <Button type="button" variant="outline" disabled={working} onClick={() => setStep("review")}>Retour</Button>
            </div>
          </>
        )}

        {error && <p role="alert" className="mt-4 rounded bg-amber-50 p-3 text-sm text-amber-950">{error}</p>}

        <div className="mt-4 grid gap-2">
          {fee?.status === "PROCESSING" && <Button type="button" disabled={working} className={PRIMARY} onClick={() => decide("verify")}>{working ? "Vérification…" : "Vérifier le paiement"}</Button>}
          {fee?.status === "REFUSED" && callClient}
          {fee?.status === "REFUSED" && <Button type="button" variant="outline" disabled={working} onClick={() => decide("waive_refused")}>Offrir le supplément</Button>}
          {(fee?.status === "CHARGED" || fee?.status === "WAIVED") && !fee.emailSent && <Button type="button" variant="outline" disabled={working} onClick={() => decide("email")}>Renvoyer l’e-mail</Button>}
          <Button type="button" variant="ghost" disabled={working} onClick={() => dialog.current?.close()}>Fermer</Button>
        </div>
      </dialog>
    </>
  );
}
