import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import {
  findClientHoursProposal,
  HOURS_PROPOSAL_SYSTEM_NAME,
  hoursProposalPath,
  sweepHoursProposals,
} from "@/lib/day-care-hours-gap";
import { LEGAL_INFORMATION } from "@/lib/legal";
import { HoursProposalView, type HoursProposalViewState } from "@/components/booking/HoursProposalView";

// Garderie : modification d'horaires proposée par l'équipe, écart à payer
// (maquette H1). La page n'appelle jamais Stripe : la session Checkout est
// créée au clic, par la route hours-proposal/checkout. L'ouverture constate
// une expiration éventuelle.
export const dynamic = "force-dynamic";

export default async function HoursProposalPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; paid?: string }>;
}) {
  const { id } = await params;
  const { error, paid } = await searchParams;
  const path = hoursProposalPath(id);
  const session = await auth();
  if (!session?.user?.id) {
    // Le fragment « #email=… » du lien de l'e-mail suit la redirection.
    redirect(`/auth/signin?${new URLSearchParams({ callbackUrl: path, motif: "modification" })}`);
  }

  // Pas de relance depuis la fiche du client : il la lit déjà.
  await sweepHoursProposals({ bookingId: id, clientId: session.user.id, remind: false });
  const proposal = await findClientHoursProposal(id, session.user.id);
  if (!proposal) notFound();

  const { booking } = proposal;
  const pets = booking.pets.length > 0 ? booking.pets : booking.pet ? [booking.pet] : [];
  const awaiting = proposal.status === "AWAITING_PAYMENT";
  const state: HoursProposalViewState = awaiting
    ? (paid === "1" ? "JUST_PAID" : "AWAITING")
    : proposal.status === "PAID" ? "PAID"
      : proposal.status === "REFUSED" ? "REFUSED"
        : proposal.status === "EXPIRED" ? "EXPIRED"
          : "CANCELLED";
  const receipt = proposal.hoursChangeId
    ? await prisma.bookingHoursChange.findUnique({ where: { id: proposal.hoursChangeId }, select: { clientNotifiedAt: true } })
    : null;
  // Horaires d'origine toujours ceux de la réservation (pas annulée ni changée).
  const originalValid = booking.status === "CONFIRMED"
    && booking.startTime === proposal.previousStartTime
    && booking.endTime === proposal.previousEndTime;

  return (
    <HoursProposalView
      state={state}
      bookingStatus={booking.status}
      petNames={pets.map((pet) => pet.name).join(", ")}
      startDate={booking.startDate.toISOString().slice(0, 10)}
      endDate={booking.endDate.toISOString().slice(0, 10)}
      before={{ startTime: proposal.previousStartTime, endTime: proposal.previousEndTime, totalCents: proposal.previousTotalCents }}
      after={{ startTime: proposal.newStartTime, endTime: proposal.newEndTime, totalCents: proposal.newTotalCents }}
      gapCents={proposal.gapCents}
      deadlineAt={proposal.deadlineAt.toISOString()}
      note={proposal.clientNote}
      cancelledBySitter={proposal.status === "CANCELLED" && proposal.closedByName !== HOURS_PROPOSAL_SYSTEM_NAME}
      originalValid={originalValid}
      receiptEmail={receipt?.clientNotifiedAt ? booking.client.email : null}
      errorCode={error ?? null}
      actionBase={`/api/bookings/${encodeURIComponent(proposal.bookingId)}/hours-proposal`}
      phoneE164={LEGAL_INFORMATION.phoneE164}
    />
  );
}
