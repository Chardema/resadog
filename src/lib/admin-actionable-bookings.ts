import type { Prisma } from "@prisma/client";

/**
 * Règle unique « demande à traiter » de l'admin (vue d'ensemble et écran des
 * réservations) : une demande dont le paiement est finalisé (autorisation
 * Stripe créée), ou une acceptation ou une annulation en cours. Une demande
 * PENDING sans autorisation est un brouillon de Checkout non finalisé.
 */
export const ACTIONABLE_IN_PROGRESS_STATUSES = ["ACCEPTING", "CANCELLING"] as const;

export const ACTIONABLE_BOOKING_WHERE: Prisma.BookingWhereInput = {
  OR: [
    { status: "PENDING", payment: { is: { stripePaymentId: { not: null } } } },
    { status: { in: [...ACTIONABLE_IN_PROGRESS_STATUSES] } },
  ],
};

/** Brouillons exclus : tout sauf les PENDING sans paiement finalisé. */
export const ADMIN_VISIBLE_BOOKING_WHERE: Prisma.BookingWhereInput = {
  OR: [{ status: { not: "PENDING" } }, ACTIONABLE_BOOKING_WHERE],
};

export function isActionableBooking(booking: {
  status: string;
  payment?: { stripePaymentId?: string | null } | null;
}) {
  if (booking.status === "PENDING") return Boolean(booking.payment?.stripePaymentId);
  return (ACTIONABLE_IN_PROGRESS_STATUSES as readonly string[]).includes(booking.status);
}
