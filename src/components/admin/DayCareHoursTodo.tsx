"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { formatClockTime } from "@/lib/booking-locale-format";
import { formatSignedEuros } from "@/lib/day-care-hours-change";

type Item = {
  id: string;
  bookingId: string;
  status: string;
  clientName: string;
  petNames: string[];
  startDate: string;
  newStartTime: string;
  newEndTime: string;
  gapCents: number;
  deadlineAt: string;
  reminderSentAt: string | null;
  closeReason: string | null;
  latePaymentIntentId: string | null;
  lateRefundStatus: string | null;
};

const TODO_LABELS: Record<string, string> = {
  PAID: "Écart payé, horaires changés",
  REFUSED: "Refusée par le client",
  EXPIRED: "Expirée, horaires d'origine conservés",
  CANCELLED: "Annulée",
};

const clock = (time: string) => formatClockTime(time, "fr");
const formatDateTime = (value: string) => new Date(value).toLocaleString("fr-FR", {
  day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Europe/Paris",
});

/**
 * « À faire » des modifications d'horaires de garderie avec écart de prix.
 * PROVISOIRE : rendu minimal en attendant les maquettes (pastilles G3-C/G3-D).
 * L'ouverture constate expirations et relances côté serveur (aucun cron).
 */
export function DayCareHoursTodo() {
  const [todo, setTodo] = useState<Item[]>([]);
  const [awaiting, setAwaiting] = useState<Item[]>([]);
  const [error, setError] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/admin/day-care-hours-proposals");
      if (!response.ok) throw new Error();
      const data = await response.json();
      setTodo(data.todo || []);
      setAwaiting(data.awaiting || []);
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

  if (!error && todo.length === 0 && awaiting.length === 0) return null;

  const describe = (item: Item) =>
    `${item.clientName} · ${item.petNames.join(", ")} · ${item.startDate} · ${clock(item.newStartTime)} à ${clock(item.newEndTime)} · écart ${formatSignedEuros(item.gapCents / 100)}`;

  return (
    <section className="rounded-lg border border-orange-200 bg-orange-50 p-4 text-orange-950" data-provisional="day-care-hours-todo">
      <p className="font-bold">À faire : horaires de garderie</p>
      {error && <p className="mt-1 text-sm">{error}</p>}
      {todo.length > 0 && (
        <ul className="mt-2 space-y-2 text-sm">
          {todo.map((item) => (
            <li key={item.id} className="flex flex-col gap-2 rounded-md bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
              <span>
                <strong>{item.latePaymentIntentId ? `Paiement hors délai remboursé (${item.lateRefundStatus || "en cours"})` : TODO_LABELS[item.status] || item.status}</strong>
                {" · "}{describe(item)}{item.closeReason ? ` · ${item.closeReason}` : ""}
              </span>
              <span className="flex gap-2">
                <Link href="/admin/bookings" className="rounded-md border border-orange-800 px-3 py-1.5 font-semibold">Ouvrir</Link>
                <button type="button" onClick={() => void acknowledge(item.id)} className="rounded-md bg-orange-800 px-3 py-1.5 font-semibold text-white">Vu</button>
              </span>
            </li>
          ))}
        </ul>
      )}
      {awaiting.length > 0 && (
        <ul className="mt-2 space-y-1 text-sm">
          {awaiting.map((item) => (
            <li key={item.id}>
              <strong>En attente de paiement</strong> · {describe(item)} · limite {formatDateTime(item.deadlineAt)}{item.reminderSentAt ? " · relance envoyée" : ""}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
