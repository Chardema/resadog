"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { AlertTriangle, CalendarCheck, CreditCard, LoaderCircle, LogIn, LogOut } from "lucide-react";
import { AcceptanceGateNotice } from "@/components/admin/AcceptanceGateNotice";
import { ScheduleAlertNotice } from "@/components/admin/ScheduleAlertNotice";
import { getAcceptButtonDescribedBy } from "@/lib/booking-acceptance-gate";
import { REFUSAL_OTHER, REFUSAL_REASONS, TODAY_TEXTS, getRefusalReason } from "@/lib/admin-today";
import type { AdminTodayData, TodayRequestView } from "@/lib/admin-today-server";

type Sheet = { kind: "ACCEPT" | "REFUSE"; request: TodayRequestView } | null;

const TAG_CLASSES: Record<TodayRequestView["tag"]["kind"], string> = {
  ADDRESS: "bg-amber-50 text-amber-900 ring-amber-200",
  TO_COMPLETE: "bg-orange-50 text-orange-900 ring-orange-200",
  COMPLETE: "bg-emerald-50 text-emerald-900 ring-emerald-200",
  IN_PROGRESS: "bg-gray-100 text-gray-800 ring-gray-200",
};

const bookingHref = (bookingId: string) => `/admin/bookings?bookingId=${encodeURIComponent(bookingId)}`;

function BlockTitle({ id, children, count }: { id: string; children: string; count: number }) {
  return (
    <h2 id={id} className="flex items-center gap-2 text-lg font-bold text-gray-950">
      {children}
      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-sm font-semibold text-gray-700">{count}</span>
    </h2>
  );
}

/**
 * Écran « à faire aujourd'hui » (lot 3, R1). Conçu pour le téléphone : une
 * colonne, cibles de 44 px. Accepter et refuser passent par la route
 * existante ; le serveur reste seul juge (porte, capacité, capture unique).
 */
export function AdminTodayScreen({ data }: { data: AdminTodayData }) {
  const router = useRouter();
  const [sheet, setSheet] = useState<Sheet>(null);
  const [reasonChoice, setReasonChoice] = useState("");
  const [reasonOther, setReasonOther] = useState("");
  const [working, setWorking] = useState(false);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  // Un double clic ne doit envoyer qu'une seule demande (la capture reste unique côté serveur).
  const submitting = useRef(false);

  const empty = data.requests.length === 0 && data.moments.length === 0 && data.alerts.length === 0 && data.follow.length === 0;

  const openSheet = (kind: "ACCEPT" | "REFUSE", request: TodayRequestView) => {
    setReasonChoice("");
    setReasonOther("");
    setError("");
    setNotice("");
    setSheet({ kind, request });
  };

  const closeSheet = () => {
    if (!working) setSheet(null);
  };

  // Échap ferme la fenêtre ; l'écouteur n'existe que fenêtre ouverte et ne ferme rien pendant un envoi.
  const sheetOpen = sheet !== null;
  useEffect(() => {
    if (!sheetOpen || working) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSheet(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [sheetOpen, working]);

  const refusalReason = getRefusalReason(reasonChoice, reasonOther);

  const submit = async () => {
    if (!sheet || submitting.current) return;
    if (sheet.kind === "REFUSE" && !refusalReason) return;
    submitting.current = true;
    setWorking(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/bookings/${sheet.request.id}/status`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(
          sheet.kind === "ACCEPT"
            ? { status: "CONFIRMED" }
            : { status: "CANCELLED", reason: refusalReason, confirmed: true }
        ),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok) {
        // T10, autorisation expirée, échec de capture : message du serveur tel quel.
        throw new Error(result?.error || "Impossible de modifier cette réservation.");
      }
      if (sheet.kind === "ACCEPT") {
        setNotice(
          result?.confirmationEmailSent === false
            ? `Réservation acceptée, mais l'email n'a pas pu partir : ${result?.confirmationEmailError || "erreur Resend"}`
            : "Réservation acceptée. Le paiement a été capturé si nécessaire et l'email de confirmation a été envoyé."
        );
      } else {
        const released = result?.cancellationPayment?.action === "AUTHORIZATION_RELEASED";
        const paymentNotice = released
          ? "Garde annulée. L'autorisation bancaire a été libérée, sans débit pour le client."
          : "Garde annulée. Aucun paiement n'était à rembourser.";
        setNotice(result?.rejectionEmailSent === false
          ? `${paymentNotice} L'e-mail de refus n'a pas pu partir : ${result?.rejectionEmailError || "erreur Resend"}`
          : paymentNotice);
      }
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Impossible de modifier cette réservation.");
    } finally {
      submitting.current = false;
      setWorking(false);
      setSheet(null);
      // C6 : l'écran se met à jour, que l'action ait réussi ou non.
      router.refresh();
    }
  };

  return (
    <div className="mx-auto w-full max-w-3xl space-y-5 overflow-x-hidden">
      <header>
        <h1 className="text-2xl font-bold tracking-tight text-gray-950">{data.heading}</h1>
        <p className="mt-1 text-sm font-semibold text-gray-600 first-letter:uppercase">{data.dateLabel}</p>
      </header>

      {(notice || error) && (
        <p
          role={error ? "alert" : "status"}
          className={`break-words rounded-lg border p-3 text-sm font-semibold ${error ? "border-red-200 bg-red-50 text-red-900" : "border-emerald-200 bg-emerald-50 text-emerald-900"}`}
        >
          {error || notice}
        </p>
      )}

      {empty && (
        <p className="rounded-lg border border-gray-200 bg-white p-5 text-center text-base font-semibold text-gray-700">
          {TODAY_TEXTS.nothingToDo}
        </p>
      )}

      {data.requests.length > 0 && (
        <section aria-labelledby="today-to-answer" className="space-y-3">
          <BlockTitle id="today-to-answer" count={data.requests.length}>{TODAY_TEXTS.toAnswer}</BlockTitle>
          <ul className="space-y-3">
            {data.requests.map((request) => {
              const failures = request.gate?.failures.length ?? 0;
              return (
                <li key={request.id} className={`space-y-3 rounded-lg border bg-white p-4 shadow-sm ${request.urgency ? "border-red-300" : "border-gray-200"}`}>
                  {request.urgency && (
                    <p className="flex items-start gap-2 text-sm font-bold text-red-800">
                      <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0" />
                      {request.urgency}
                    </p>
                  )}
                  <div className="min-w-0">
                    <p className="break-words text-base font-bold text-gray-950">{request.petNames} · {request.clientName}</p>
                    <p className="mt-1 break-words text-sm text-gray-700">{request.serviceLabel}</p>
                    <p className="break-words text-sm text-gray-700">{request.stay}</p>
                    <p className="mt-1 text-sm font-semibold text-gray-950">{request.amount}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${TAG_CLASSES[request.tag.kind]}`}>{request.tag.label}</span>
                  </div>
                  <p className="flex items-start gap-2 text-xs text-gray-600">
                    <CreditCard aria-hidden="true" className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                    {request.cardHold}
                  </p>
                  {request.canAnswer && <ScheduleAlertNotice days={request.scheduleAlert} />}
                  {request.gate && <AcceptanceGateNotice gate={request.gate} bookingId={request.id} />}
                  <div className={`grid gap-2 ${request.canAnswer ? "grid-cols-3" : "grid-cols-1"}`}>
                    <Link
                      href={bookingHref(request.id)}
                      className="inline-flex min-h-11 items-center justify-center rounded-md border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-900 hover:bg-gray-50"
                    >
                      Voir
                    </Link>
                    {request.canAnswer && (
                      <>
                        <button
                          type="button"
                          onClick={() => openSheet("REFUSE", request)}
                          disabled={working}
                          className="inline-flex min-h-11 items-center justify-center rounded-md border border-gray-300 bg-white px-3 text-sm font-semibold text-gray-950 hover:bg-gray-50 disabled:opacity-50"
                        >
                          Refuser
                        </button>
                        <button
                          type="button"
                          onClick={() => openSheet("ACCEPT", request)}
                          disabled={working || failures > 0}
                          aria-describedby={getAcceptButtonDescribedBy(request.id, failures)}
                          className="inline-flex min-h-11 items-center justify-center rounded-md bg-emerald-700 px-3 text-sm font-semibold text-white hover:bg-emerald-800 disabled:cursor-not-allowed disabled:bg-gray-300 disabled:text-gray-700"
                        >
                          Accepter
                        </button>
                      </>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {(data.moments.length > 0 || data.alerts.length > 0) && (
        <section aria-labelledby="today-today" className="space-y-3">
          <BlockTitle id="today-today" count={data.moments.length}>{TODAY_TEXTS.today}</BlockTitle>
          {data.moments.length > 0 && (
            <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
              {data.moments.map((moment) => (
                <li key={moment.key}>
                  <Link href={bookingHref(moment.bookingId)} className="flex min-h-11 items-start gap-3 p-3 hover:bg-gray-50">
                    {moment.kind === "ARRIVAL"
                      ? <LogIn aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-emerald-700" />
                      : <LogOut aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-orange-700" />}
                    <span className="min-w-0">
                      <span className="block break-words text-sm font-bold text-gray-950">{moment.text}</span>
                      <span className="block break-words text-xs text-gray-600">{moment.detail}</span>
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {data.alerts.map((alert) => (
            <div key={alert.bookingId} className="space-y-1">
              <p className="break-words text-sm font-semibold text-gray-800">{alert.label}</p>
              <ScheduleAlertNotice days={alert.days} />
            </div>
          ))}
        </section>
      )}

      {data.follow.length > 0 && (
        <section aria-labelledby="today-to-follow" className="space-y-3">
          <BlockTitle id="today-to-follow" count={data.follow.length}>{TODAY_TEXTS.toFollow}</BlockTitle>
          <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200 bg-white">
            {data.follow.map((item) => (
              <li key={item.key}>
                <Link href={bookingHref(item.bookingId)} className="flex min-h-11 items-start gap-3 p-3 hover:bg-gray-50">
                  <CalendarCheck aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-gray-600" />
                  <span className="min-w-0">
                    <span className="block break-words text-sm font-bold text-gray-950">{item.title}</span>
                    <span className="block break-words text-xs text-gray-600">{item.detail}</span>
                    <span className="mt-1 block break-words text-xs font-semibold text-gray-800">{item.label}</span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {sheet && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/40 sm:items-center" onClick={closeSheet}>
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="today-sheet-title"
            className="max-h-[90vh] w-full max-w-lg overflow-y-auto rounded-t-2xl bg-white p-5 shadow-xl sm:rounded-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            {sheet.kind === "ACCEPT" ? (
              <>
                <p id="today-sheet-title" className="break-words text-base font-semibold leading-7 text-gray-950">
                  {sheet.request.confirmText}
                </p>
                <div className="mt-5 grid gap-2">
                  <button
                    type="button"
                    onClick={submit}
                    disabled={working}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-emerald-700 px-4 text-sm font-semibold text-white hover:bg-emerald-800 disabled:opacity-60"
                  >
                    {working && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
                    Oui, accepter
                  </button>
                  <button
                    type="button"
                    onClick={closeSheet}
                    disabled={working}
                    className="inline-flex min-h-11 items-center justify-center rounded-md border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-900 hover:bg-gray-50 disabled:opacity-60"
                  >
                    Pas maintenant
                  </button>
                </div>
              </>
            ) : (
              <>
                <h2 id="today-sheet-title" className="text-lg font-bold text-gray-950">Refuser</h2>
                <p className="mt-1 break-words text-sm text-gray-700">{sheet.request.petNames} · {sheet.request.clientName}</p>
                <fieldset className="mt-4">
                  <legend className="text-sm font-bold text-gray-900">Motif envoyé au client</legend>
                  <div className="mt-2 space-y-2">
                    {REFUSAL_REASONS.map((reason) => (
                      <label key={reason} className="flex min-h-11 items-center gap-3 rounded-lg border border-gray-200 px-3 text-sm text-gray-900">
                        <input
                          type="radio"
                          name="refusal-reason"
                          value={reason}
                          checked={reasonChoice === reason}
                          onChange={() => setReasonChoice(reason)}
                          className="h-4 w-4 accent-red-600"
                        />
                        {reason}
                      </label>
                    ))}
                  </div>
                </fieldset>
                {reasonChoice === REFUSAL_OTHER && (
                  <textarea
                    aria-label="Motif envoyé au client"
                    value={reasonOther}
                    onChange={(event) => setReasonOther(event.target.value)}
                    className="mt-3 h-24 w-full resize-none rounded-lg border border-gray-300 p-3 text-sm outline-none focus:border-gray-950"
                    maxLength={500}
                    required
                  />
                )}
                <div className="mt-5 grid gap-2">
                  <button
                    type="button"
                    onClick={submit}
                    disabled={working || !refusalReason}
                    className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-red-600 px-4 text-sm font-semibold text-white hover:bg-red-700 disabled:opacity-60"
                  >
                    {working && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}
                    Refuser et libérer le paiement
                  </button>
                  <button
                    type="button"
                    onClick={closeSheet}
                    disabled={working}
                    className="inline-flex min-h-11 items-center justify-center rounded-md border border-gray-300 bg-white px-4 text-sm font-semibold text-gray-900 hover:bg-gray-50 disabled:opacity-60"
                  >
                    Retour
                  </button>
                </div>
              </>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
