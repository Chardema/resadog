"use client";

import Link from "next/link";
import { useSession } from "next-auth/react";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { motion } from "framer-motion";
import { LEGAL_INFORMATION } from "@/lib/legal";
import { formatBookingAmount } from "@/lib/booking-locale-format";

interface Booking {
  id: string;
  startDate: string;
  endDate: string;
  status: string;
  serviceType: string;
  serviceDetails?: {
    serviceAddress?: string;
    visitSlots?: {
      date: string;
      startTime: string;
      duration: number;
    }[];
  } | null;
  pets: { name: string; breed?: string }[];
  totalPrice: number;
  createdAt: string;
  // Remise retenue à la création (absente pour les anciennes réservations).
  pricingSummary?: {
    priceBeforeDiscounts: number;
    discountLabel: string | null;
    discountAmount: number;
    lastMinuteFee: number;
  } | null;
  // Plan acompte + solde (spec 07) : absents pour une réservation payée en une fois.
  paymentPlan?: "DEPOSIT_BALANCE";
  balance?: {
    amountDue: number;
    dueAt: string;
    state: "PAYABLE" | "PAID" | "SCHEDULED" | "IN_PROGRESS" | "CLOSED";
  } | null;
}

const formatHistoryAmount = (amount: number) =>
  amount.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

const SERVICE_LABELS: Record<string, string> = {
  BOARDING: "Pension",
  HOUSE_SITTING: "Garde au domicile",
  DAY_CARE: "Garderie",
  DROP_IN: "Visite",
  DOG_WALKING: "Promenade",
};

const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  PENDING: { label: "En attente", color: "bg-orange-100 text-orange-700" },
  ACCEPTING: { label: "Validation en cours", color: "bg-orange-100 text-orange-700" },
  CANCELLING: { label: "Annulation en cours", color: "bg-orange-100 text-orange-700" },
  CONFIRMED: { label: "Confirmée", color: "bg-green-100 text-green-700" },
  IN_PROGRESS: { label: "En cours", color: "bg-blue-100 text-blue-700" },
  COMPLETED: { label: "Terminée", color: "bg-gray-100 text-gray-700" },
  CANCELLED: { label: "Annulée", color: "bg-red-100 text-red-700" },
  EXPIRED: { label: "Demande expirée", color: "bg-gray-100 text-gray-700" },
};

function getRescheduleMailto(booking: Booking) {
  const reference = `#${booking.id.slice(-8).toUpperCase()}`;
  const subject = encodeURIComponent(`Demande de report Premium ${reference}`);
  const body = encodeURIComponent(
    `Bonjour,\n\nJe souhaite demander le report de la réservation ${reference} prévue à partir du ${new Date(booking.startDate).toLocaleDateString("fr-FR")}.\n\nMerci.`
  );
  return `mailto:${LEGAL_INFORMATION.contactEmail}?subject=${subject}&body=${body}`;
}

export default function HistoryPage() {
  const { status } = useSession();
  const router = useRouter();
  const [bookings, setBookings] = useState<Booking[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [filter, setFilter] = useState<string>("all");
  const [bookingToCancel, setBookingToCancel] = useState<Booking | null>(null);
  const [cancelConfirmed, setCancelConfirmed] = useState(false);
  const [cancelLoading, setCancelLoading] = useState(false);
  const [cancelError, setCancelError] = useState("");

  useEffect(() => {
    if (status === "unauthenticated") {
      router.push("/auth/signin");
    } else if (status === "authenticated") {
      fetchBookings();
    }
  }, [status, router]);

  const fetchBookings = async () => {
    try {
      const res = await fetch("/api/bookings");
      if (res.ok) {
        const data = await res.json();
        setBookings(data.bookings || []);
      }
    } catch (error) {
      console.error("Erreur chargement historique:", error);
    } finally {
      setIsLoading(false);
    }
  };

  const filteredBookings = bookings.filter((b) => {
    if (filter === "all") return true;
    if (filter === "past") return ["COMPLETED", "CANCELLED", "EXPIRED"].includes(b.status);
    if (filter === "active") return ["PENDING", "ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS"].includes(b.status);
    return b.status === filter;
  });

  const cancelBooking = async () => {
    if (!bookingToCancel || !cancelConfirmed) return;
    setCancelLoading(true);
    setCancelError("");
    try {
      const response = await fetch(`/api/bookings/${bookingToCancel.id}/cancel`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ confirmed: true }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Annulation impossible");
      setBookingToCancel(null);
      setCancelConfirmed(false);
      await fetchBookings();
    } catch (error) {
      setCancelError(error instanceof Error ? error.message : "Erreur de connexion");
    } finally {
      setCancelLoading(false);
    }
  };

  if (status === "loading" || isLoading) {
    return (
      <div className="min-h-screen bg-[#FDFbf7] flex items-center justify-center">
        <div className="text-6xl animate-bounce">🐾</div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[#FDFbf7] pb-24">

      <main className="container mx-auto px-6 pt-32">
        <div className="mb-8 flex flex-col md:flex-row md:justify-between md:items-end gap-4">
          <div>
            <motion.h1
              initial={{ opacity: 0, y: 20 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-4xl font-extrabold text-gray-900 mb-2"
            >
              Historique
            </motion.h1>
            <p className="text-gray-500">Toutes vos réservations</p>
          </div>
          <Link
            href="/dashboard"
            className="text-sm font-bold text-gray-600 hover:text-orange-600 bg-white px-4 py-2 rounded-full shadow-sm hover:shadow-md transition-all self-start"
          >
            ← Retour au dashboard
          </Link>
        </div>

        {/* Filtres */}
        <div className="flex flex-wrap gap-2 mb-8">
          {[
            { key: "all", label: "Toutes" },
            { key: "active", label: "En cours" },
            { key: "past", label: "Terminées" },
            { key: "CANCELLED", label: "Annulées" },
          ].map(({ key, label }) => (
            <button
              key={key}
              onClick={() => setFilter(key)}
              className={`px-4 py-2 rounded-full text-sm font-bold transition-all ${
                filter === key
                  ? "bg-gray-900 text-white shadow-md"
                  : "bg-white text-gray-600 hover:bg-gray-100 border border-gray-200"
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {/* Liste */}
        {filteredBookings.length === 0 ? (
          <div className="text-center py-20">
            <div className="text-6xl mb-4 grayscale">📂</div>
            <p className="text-gray-500 font-medium">Aucune réservation trouvée</p>
          </div>
        ) : (
          <div className="space-y-4">
            {filteredBookings.map((booking, index) => {
              const statusInfo = STATUS_LABELS[booking.status] || STATUS_LABELS.PENDING;
              const petNames = booking.pets.map((p) => p.name).join(", ") || "Animal";
              const visitSlots = booking.serviceDetails?.visitSlots?.filter((slot) => slot.date) || [];

              return (
                <motion.div
                  key={booking.id}
                  initial={{ opacity: 0, y: 20 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: index * 0.05 }}
                  className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm hover:shadow-md transition-all"
                >
                  <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-4">
                      <div className="w-12 h-12 bg-orange-50 rounded-xl flex items-center justify-center text-2xl flex-shrink-0">
                        {booking.serviceType === "BOARDING" && "🏠"}
                        {booking.serviceType === "HOUSE_SITTING" && "🛏️"}
                        {booking.serviceType === "DAY_CARE" && "☀️"}
                        {booking.serviceType === "DROP_IN" && "🚪"}
                        {booking.serviceType === "DOG_WALKING" && "🐾"}
                      </div>
                      <div>
                        <p className="font-bold text-gray-900">{petNames}</p>
                        <p className="text-sm text-gray-500">
                          {SERVICE_LABELS[booking.serviceType] || booking.serviceType} — {" "}
                          {new Date(booking.startDate).toLocaleDateString("fr-FR")} au{" "}
                          {new Date(booking.endDate).toLocaleDateString("fr-FR")}
                        </p>
                        {visitSlots.length > 0 && (
                          <p className="text-xs text-blue-700 font-medium mt-1">
                            {visitSlots.length} passage{visitSlots.length > 1 ? "s" : ""} · prochain : {new Date(visitSlots[0].date).toLocaleDateString("fr-FR")} à {visitSlots[0].startTime} ({visitSlots[0].duration} min)
                          </p>
                        )}
                        {booking.serviceDetails?.serviceAddress && (
                          <p className="mt-1 text-xs text-gray-600">Adresse : {booking.serviceDetails.serviceAddress}</p>
                        )}
                        {booking.balance?.state === "SCHEDULED" && (
                          <p className="mt-1 text-xs text-gray-600">
                            Solde de {booking.balance.amountDue.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} € prélevé automatiquement le {new Date(booking.balance.dueAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}
                          </p>
                        )}
                        {booking.balance?.state === "PAYABLE" && (
                          <Link
                            href={`/dashboard/bookings/${booking.id}/pay`}
                            className="mt-2 inline-flex rounded-md bg-orange-700 px-3 py-1.5 text-xs font-bold text-white hover:bg-orange-800"
                          >
                            Régler le solde
                          </Link>
                        )}
                      </div>
                    </div>

                    <div className="flex items-center gap-4">
                      <div className="text-right">
                        <p className="font-bold text-gray-900">{formatBookingAmount(booking.totalPrice, "fr")}</p>
                        {booking.pricingSummary?.discountLabel && booking.pricingSummary.discountAmount > 0 && (
                          <div className="mt-0.5 text-[11px] leading-4 text-gray-500">
                            <p>Prix avant remise : {formatHistoryAmount(booking.pricingSummary.priceBeforeDiscounts)} €</p>
                            <p className="text-emerald-700">{booking.pricingSummary.discountLabel} : −{formatHistoryAmount(booking.pricingSummary.discountAmount)} €</p>
                            {booking.pricingSummary.lastMinuteFee > 0 && (
                              <p>Dernière minute : +{formatHistoryAmount(booking.pricingSummary.lastMinuteFee)} €</p>
                            )}
                          </div>
                        )}
                      </div>
                      <span
                        className={`px-3 py-1 rounded-full text-xs font-bold ${statusInfo.color}`}
                      >
                        {statusInfo.label}
                      </span>
                      {["PENDING", "CONFIRMED"].includes(booking.status) && new Date(booking.startDate) > new Date() && (
                        <div className="flex flex-col items-end gap-1">
                          <a
                            href={getRescheduleMailto(booking)}
                            className="text-sm font-bold text-blue-700 hover:text-blue-900"
                          >
                            Demander un report
                          </a>
                          <button
                            type="button"
                            onClick={() => {
                              setBookingToCancel(booking);
                              setCancelConfirmed(false);
                              setCancelError("");
                            }}
                            className="text-sm font-bold text-red-600 hover:text-red-800"
                          >
                            Annuler
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </motion.div>
              );
            })}
          </div>
        )}

        {bookingToCancel && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            <div className="w-full max-w-lg rounded-lg bg-white p-6 shadow-2xl">
              <h2 className="text-xl font-bold text-gray-900">Annuler cette réservation ?</h2>
              {bookingToCancel.paymentPlan === "DEPOSIT_BALANCE" ? (
                <p className="mt-3 text-sm text-gray-600">
                  Réservation payée en deux fois : au moins 7 jours avant le début, l’acompte est libéré ou remboursé intégralement et le solde n’est pas prélevé.
                  Entre 7 jours et 48 h avant, l’acompte est conservé et le solde déjà prélevé est remboursé. À moins de 48 h, 50 % du montant total est retenu.
                  Ces règles s’appliquent sous réserve de vos droits légaux, dont la rétractation de 14 jours.
                  Si vous êtes Premium, vous pouvez demander en priorité un report au moins 24 h avant, sous réserve de disponibilité ; ce report n’est pas une annulation remboursable.
                </p>
              ) : (
                <p className="mt-3 text-sm text-gray-600">
                  Au moins 48 h avant la prestation, le paiement est restitué intégralement.
                  En dessous de ce délai, 50% du paiement est retenu. Une non-présentation reste due en totalité.
                  Si vous êtes Premium, vous pouvez demander en priorité un report au moins 24 h avant, sous réserve de disponibilité ; ce report n’est pas une annulation remboursable.
                </p>
              )}
              <a
                href={getRescheduleMailto(bookingToCancel)}
                className="mt-3 inline-flex text-sm font-bold text-blue-700 underline underline-offset-4"
              >
                Demander un report à la place
              </a>
              <label className="mt-5 flex items-start gap-3 text-sm text-gray-700">
                <input
                  type="checkbox"
                  checked={cancelConfirmed}
                  onChange={(event) => setCancelConfirmed(event.target.checked)}
                  className="mt-1"
                />
                Je confirme l&apos;annulation de cette réservation.
              </label>
              {cancelError && <p className="mt-3 text-sm font-semibold text-red-600">{cancelError}</p>}
              <div className="mt-6 flex gap-3">
                <button
                  type="button"
                  onClick={cancelBooking}
                  disabled={!cancelConfirmed || cancelLoading}
                  className="h-11 flex-1 rounded-lg bg-red-600 px-4 font-bold text-white disabled:opacity-40"
                >
                  {cancelLoading ? "Annulation..." : "Confirmer l'annulation"}
                </button>
                <button
                  type="button"
                  onClick={() => setBookingToCancel(null)}
                  className="h-11 rounded-lg border border-gray-200 px-4 font-bold text-gray-700"
                >
                  Garder
                </button>
              </div>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
