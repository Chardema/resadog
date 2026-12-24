"use client";

import Link from "next/link";
import { motion } from "framer-motion";
import { Keep } from "@/components/dashboard/ClientDashboardView";
import { PhotoPackCard } from "@/components/photo-pack/PhotoPackCard";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatEuroAmount, formatGermanDateRange } from "@/lib/booking-locale-format";
import { canResumeBooking } from "@/lib/booking-resume";
import { LEGAL_INFORMATION } from "@/lib/legal";
import { getCouponDiscountLabel } from "@/lib/offers";
import type { PhotoPackView } from "@/lib/photo-pack";

// Historique des réservations (/history), sans chargement de données : la page
// passe les réservations et l’état de l’annulation, le test du dictionnaire
// allemand rend chaque état. Les textes sont en français et traduits par le
// LanguageProvider. En allemand seulement, dates et montants sont mis en forme
// dans la langue et protégés (data-no-translate), et les phrases à nombres
// sont coupées en fragments traduisibles ; l’anglais et l’espagnol gardent
// l’affichage d’origine. Les montants sont aussi typographiés en français
// (« 81 € », « 81,50 € ») ; la remise prend un vrai signe moins dans toutes
// les langues (« −9,00 € ») ; le total suit formatEuroAmount : « 81.50 € »
// en anglais, « 81,50 € » en espagnol (espace insécable).

export interface HistoryBooking {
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
    couponCode?: string | null;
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
  // Pack photos : absent sans pack ni proposition possible.
  photoPack?: PhotoPackView;
}

// Deux décimales, espace insécable : « 81,00 € » (allemand : de-DE).
const formatHistoryAmount = (amount: number, de = false) =>
  `${amount.toLocaleString(de ? "de-DE" : "fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`;
const formatGermanAmount = (amount: number) => formatHistoryAmount(amount, true);

// Allemand : « 2. Nov. 2026 », espaces insécables (« 5. Dez. » n’est jamais
// coupé en fin de ligne) ; plages « 18.–21. Dez. 2026 » (formatGermanDateRange).
const formatGermanDate = (date: string, options?: Intl.DateTimeFormatOptions) =>
  new Date(date).toLocaleDateString("de-DE", { day: "numeric", month: "short", year: "numeric", ...options }).replace(/ /g, "\u00a0");

export const SERVICE_LABELS: Record<string, string> = {
  BOARDING: "Pension",
  HOUSE_SITTING: "Garde au domicile",
  DAY_CARE: "Garderie",
  DROP_IN: "Visite",
  DOG_WALKING: "Promenade",
};

export const STATUS_LABELS: Record<string, { label: string; color: string }> = {
  PENDING: { label: "En attente", color: "bg-orange-100 text-orange-700" },
  ACCEPTING: { label: "Validation en cours", color: "bg-orange-100 text-orange-700" },
  CANCELLING: { label: "Annulation en cours", color: "bg-orange-100 text-orange-700" },
  CONFIRMED: { label: "Confirmée", color: "bg-green-100 text-green-700" },
  IN_PROGRESS: { label: "En cours", color: "bg-blue-100 text-blue-700" },
  COMPLETED: { label: "Terminée", color: "bg-gray-100 text-gray-700" },
  CANCELLED: { label: "Annulée", color: "bg-red-100 text-red-700" },
  EXPIRED: { label: "Demande expirée", color: "bg-gray-100 text-gray-700" },
};

export const HISTORY_FILTERS = [
  { key: "all", label: "Toutes" },
  { key: "active", label: "En cours" },
  { key: "past", label: "Terminées" },
  { key: "CANCELLED", label: "Annulées" },
];

export function filterHistoryBookings(bookings: HistoryBooking[], filter: string) {
  return bookings.filter((b) => {
    if (filter === "all") return true;
    if (filter === "past") return ["COMPLETED", "CANCELLED", "EXPIRED"].includes(b.status);
    if (filter === "active") return ["PENDING", "ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS"].includes(b.status);
    return b.status === filter;
  });
}

function getRescheduleMailto(booking: HistoryBooking) {
  const reference = `#${booking.id.slice(-8).toUpperCase()}`;
  const subject = encodeURIComponent(`Demande de report Premium ${reference}`);
  const body = encodeURIComponent(
    `Bonjour,\n\nJe souhaite demander le report de la réservation ${reference} prévue à partir du ${new Date(booking.startDate).toLocaleDateString("fr-FR")}.\n\nMerci.`
  );
  return `mailto:${LEGAL_INFORMATION.contactEmail}?subject=${subject}&body=${body}`;
}

// Code promo : libellé écrit dans la langue, code jamais traduit (rien à
// protéger en français) ; les autres remises passent par le traducteur.
function DiscountLabel({ label, couponCode }: { label: string; couponCode?: string | null }) {
  const { locale } = useLanguage();
  if (!couponCode) return <>{label}</>;
  const text = getCouponDiscountLabel(couponCode, locale);
  return locale === "fr" ? <>{text}</> : <span data-no-translate>{text}</span>;
}

export function BookingHistoryView({
  bookings,
  filter,
  onFilterChange,
  now = new Date(),
  bookingToCancel,
  cancelConfirmed,
  cancelLoading,
  cancelError,
  onAskCancel,
  onCancelConfirmedChange,
  onConfirmCancel,
  onCloseCancel,
}: {
  bookings: HistoryBooking[];
  filter: string;
  onFilterChange: (filter: string) => void;
  now?: Date;
  bookingToCancel: HistoryBooking | null;
  cancelConfirmed: boolean;
  cancelLoading: boolean;
  cancelError: string;
  onAskCancel: (booking: HistoryBooking) => void;
  onCancelConfirmedChange: (confirmed: boolean) => void;
  onConfirmCancel: () => void;
  onCloseCancel: () => void;
}) {
  const { locale } = useLanguage();
  const de = locale === "de";
  const filteredBookings = filterHistoryBookings(bookings, filter);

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
          {HISTORY_FILTERS.map(({ key, label }) => (
            <button
              key={key}
              onClick={() => onFilterChange(key)}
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
                        <p className="font-bold text-gray-900">{booking.pets.length > 0 ? <Keep>{petNames}</Keep> : petNames}</p>
                        {de ? (
                          // « Übernachtung bei der Tiersitterin · 12.–15. Dez. 2026 »
                          <p className="text-sm text-gray-500">
                            {SERVICE_LABELS[booking.serviceType] || booking.serviceType}{" · "}
                            <Keep>{formatGermanDateRange(booking.startDate, booking.endDate, true)}</Keep>
                          </p>
                        ) : (
                          <p className="text-sm text-gray-500">
                            {SERVICE_LABELS[booking.serviceType] || booking.serviceType} · {" "}
                            {new Date(booking.startDate).toLocaleDateString("fr-FR")} au{" "}
                            {new Date(booking.endDate).toLocaleDateString("fr-FR")}
                          </p>
                        )}
                        {visitSlots.length > 0 && (de ? (
                          // « 2 Besuche · nächster: 12. Dez. 2026 um 10:00 (30 Min.) »
                          <p className="text-xs text-blue-700 font-medium mt-1">
                            <Keep>{visitSlots.length}</Keep> {visitSlots.length > 1 ? "passages" : "passage"} · prochain : <Keep>{formatGermanDate(visitSlots[0].date)}</Keep> à <Keep>{`${visitSlots[0].startTime} (${visitSlots[0].duration} Min.)`}</Keep>
                          </p>
                        ) : (
                          <p className="text-xs text-blue-700 font-medium mt-1">
                            {visitSlots.length} passage{visitSlots.length > 1 ? "s" : ""} · prochain : {new Date(visitSlots[0].date).toLocaleDateString("fr-FR")} à {visitSlots[0].startTime} ({visitSlots[0].duration} min)
                          </p>
                        ))}
                        {booking.serviceDetails?.serviceAddress && (
                          <p className="mt-1 text-xs text-gray-600">Adresse : <Keep>{booking.serviceDetails.serviceAddress}</Keep></p>
                        )}
                        {booking.balance?.state === "SCHEDULED" && (de ? (
                          // « Restzahlung von 81,00 € wird automatisch abgebucht am 12. Dez. 2026 »
                          <p className="mt-1 text-xs text-gray-600">
                            Solde de <Keep>{formatGermanAmount(booking.balance.amountDue)}</Keep> prélevé automatiquement le <Keep>{formatGermanDate(booking.balance.dueAt, { timeZone: "Europe/Paris" })}</Keep>
                          </p>
                        ) : (
                          <p className="mt-1 text-xs text-gray-600">
                            Solde de {formatHistoryAmount(booking.balance.amountDue)} prélevé automatiquement le {new Date(booking.balance.dueAt).toLocaleDateString("fr-FR", { timeZone: "Europe/Paris" })}
                          </p>
                        ))}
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

                    {/* Sur mobile, les actions passent à la ligne plutôt que d’écraser le détail de la remise. */}
                    <div className="flex flex-wrap items-center gap-4">
                      <div className="text-right">
                        <p className="font-bold text-gray-900">{de ? <Keep>{formatEuroAmount(booking.totalPrice, "de")}</Keep> : formatEuroAmount(booking.totalPrice, locale)}</p>
                        {booking.pricingSummary?.discountLabel && booking.pricingSummary.discountAmount > 0 && (de ? (
                          <div className="mt-0.5 min-w-[11rem] text-[11px] leading-4 text-gray-500">
                            <p>Prix avant remise : <Keep>{formatGermanAmount(booking.pricingSummary.priceBeforeDiscounts)}</Keep></p>
                            <p className="text-emerald-700"><DiscountLabel label={booking.pricingSummary.discountLabel} couponCode={booking.pricingSummary.couponCode} /><Keep>: −{formatGermanAmount(booking.pricingSummary.discountAmount)}</Keep></p>
                            {booking.pricingSummary.lastMinuteFee > 0 && (
                              <p>Dernière minute : <Keep>+{formatGermanAmount(booking.pricingSummary.lastMinuteFee)}</Keep></p>
                            )}
                          </div>
                        ) : (
                          <div className="mt-0.5 min-w-[11rem] text-[11px] leading-4 text-gray-500">
                            <p>Prix avant remise : {formatHistoryAmount(booking.pricingSummary.priceBeforeDiscounts)}</p>
                            <p className="text-emerald-700"><DiscountLabel label={booking.pricingSummary.discountLabel} couponCode={booking.pricingSummary.couponCode} /> : −{formatHistoryAmount(booking.pricingSummary.discountAmount)}</p>
                            {booking.pricingSummary.lastMinuteFee > 0 && (
                              <p>Dernière minute : +{formatHistoryAmount(booking.pricingSummary.lastMinuteFee)}</p>
                            )}
                          </div>
                        ))}
                      </div>
                      {booking.status === "ACCEPTING" ? (
                        // Sous la pastille : la demande est acceptée, seul le paiement reste à confirmer.
                        <div className="flex max-w-[16rem] flex-col items-start gap-1">
                          <span className={`px-3 py-1 rounded-full text-xs font-bold ${statusInfo.color}`}>
                            {statusInfo.label}
                          </span>
                          <p className="text-xs text-gray-600">
                            Mégane a accepté votre demande. Le paiement est en cours de confirmation.
                          </p>
                        </div>
                      ) : (
                        <span
                          className={`px-3 py-1 rounded-full text-xs font-bold ${statusInfo.color}`}
                        >
                          {statusInfo.label}
                        </span>
                      )}
                      {["PENDING", "CONFIRMED"].includes(booking.status) && new Date(booking.startDate) > now && (
                        <div className="flex flex-col items-end gap-1">
                          <a
                            href={getRescheduleMailto(booking)}
                            className="text-sm font-bold text-blue-700 hover:text-blue-900"
                          >
                            Demander un report
                          </a>
                          <button
                            type="button"
                            onClick={() => onAskCancel(booking)}
                            className="text-sm font-bold text-red-600 hover:text-red-800"
                          >
                            {/* Allemand : « Stornieren » ; « Annuler » seul donne « Abbrechen » (formulaires). */}
                            {de ? "Annuler la réservation" : "Annuler"}
                          </button>
                        </div>
                      )}
                      {/* Garde terminée seulement (C21) : la page de réservation relit la garde côté serveur. */}
                      {canResumeBooking(booking) && (
                        <div className="flex flex-col items-start gap-1">
                          <Link
                            href={`/booking?garde=${encodeURIComponent(booking.id)}`}
                            className="inline-flex min-h-11 items-center rounded-full bg-orange-800 px-4 py-2 text-sm font-bold text-white hover:bg-orange-900"
                          >
                            Reprendre la même garde
                          </Link>
                          <p className="text-xs text-gray-600">
                            Choisissez de nouvelles dates. Le prix est celui d’aujourd’hui.
                          </p>
                        </div>
                      )}
                    </div>
                  </div>
                  {booking.photoPack && (booking.photoPack.canAdd || booking.photoPack.display !== "NONE") && (
                    <div className="mt-4 max-w-xl">
                      {/* Garde annulée entre-temps : la carte repart de l'état relu. */}
                      <PhotoPackCard
                        key={`${booking.status}-${booking.photoPack.display}`}
                        view={booking.photoPack}
                        variant="HISTORY"
                        placement="HISTORY"
                      />
                    </div>
                  )}
                </motion.div>
              );
            })}
          </div>
        )}

        {bookingToCancel && (
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 p-4" role="dialog" aria-modal="true">
            {/* Petit écran (375 × 553 à 375 × 667) : la fenêtre ne dépasse pas 90 % de la
                hauteur visible (dvh, barres du navigateur déduites), le texte défile, la
                case à cocher et les boutons restent visibles en dessous, l’un sous l’autre
                (« Buchung behalten » passait sur deux lignes). */}
            <div className="flex max-h-[90dvh] w-full max-w-lg flex-col rounded-lg bg-white shadow-2xl">
              <div className="min-h-0 overflow-y-auto overscroll-contain px-6 pt-6">
                <h2 className="text-xl font-bold text-gray-900">Annuler cette réservation ?</h2>
                {/* Demande pas encore acceptée : annulation gratuite quel que soit le délai. */}
                {bookingToCancel.status === "PENDING" ? (
                  <p className="mt-3 text-sm text-gray-600">
                    {bookingToCancel.paymentPlan === "DEPOSIT_BALANCE"
                      ? "Cette demande n’a pas encore été acceptée : son annulation est gratuite, quel que soit le délai avant le début. L’autorisation de l’acompte sur votre carte est levée ou l’acompte est remboursé intégralement, et le solde n’est pas prélevé."
                      : "Cette demande n’a pas encore été acceptée : son annulation est gratuite, quel que soit le délai avant le début. L’autorisation sur votre carte est levée ou le paiement est remboursé intégralement."}
                  </p>
                ) : bookingToCancel.paymentPlan === "DEPOSIT_BALANCE" ? (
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
                {/* Dégradé collé en bas de la zone qui défile : il recouvre le texte tant
                    qu’il reste une suite, puis se pose sur un espace blanc en fin de texte. */}
                <div aria-hidden="true" className="pointer-events-none sticky bottom-0 h-6 bg-gradient-to-t from-white to-white/0" />
              </div>
              {/* Case hors de la zone qui défile : toujours visible au-dessus des boutons,
                  sinon le bouton rouge reste désactivé sans raison apparente (375 × 553). */}
              <div className="shrink-0 border-t border-gray-100 px-6 pt-4">
                <label className="flex items-start gap-3 text-sm text-gray-700">
                  <input
                    type="checkbox"
                    checked={cancelConfirmed}
                    onChange={(event) => onCancelConfirmedChange(event.target.checked)}
                    className="mt-0.5 h-4 w-4 shrink-0"
                  />
                  Je confirme l’annulation de cette réservation.
                </label>
                {cancelError && <p className="mt-3 text-sm font-semibold text-red-600">{cancelError}</p>}
              </div>
              <div className="flex shrink-0 flex-col gap-3 px-6 pb-6 pt-4 sm:flex-row">
                {/* Désactivé : texte rouge foncé sur rose pâle (contraste AA), pas de transparence. */}
                <button
                  type="button"
                  onClick={onConfirmCancel}
                  disabled={!cancelConfirmed || cancelLoading}
                  className="min-h-11 rounded-lg bg-red-600 px-4 py-2 font-bold leading-tight text-white disabled:cursor-not-allowed disabled:bg-red-100 disabled:text-red-800 sm:flex-1"
                >
                  {cancelLoading ? "Annulation..." : "Confirmer l’annulation"}
                </button>
                <button
                  type="button"
                  onClick={onCloseCancel}
                  className="min-h-11 rounded-lg border border-gray-200 px-4 py-2 font-bold leading-tight text-gray-700"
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
