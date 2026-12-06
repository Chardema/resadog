import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import {
  acknowledgeHoursProposalTodo,
  hoursProposalInclude,
  listHoursProposalTodo,
  needsHoursProposalCall,
  sweepHoursProposals,
  type HoursProposal,
} from "@/lib/day-care-hours-gap";

async function requireTeam() {
  const session = await auth();
  if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) return null;
  return session.user;
}

// CALL : en attente, garde dans moins de 24 h (Mégane appelle) ; LATE :
// paiement reçu hors délai, remboursé ; STATUS : en attente, payée, refusée,
// expirée ou annulée.
type TodoKind = "CALL" | "LATE" | "STATUS";

const summarize = (proposal: HoursProposal, kind: TodoKind, acknowledgeable: boolean) => ({
  id: proposal.id,
  bookingId: proposal.bookingId,
  kind,
  acknowledgeable,
  status: proposal.status,
  clientName: proposal.booking.client.name || proposal.booking.client.email,
  clientPhone: proposal.booking.client.phone || null,
  petNames: (proposal.booking.pets.length > 0 ? proposal.booking.pets : proposal.booking.pet ? [proposal.booking.pet] : []).map((pet) => pet.name),
  startDate: proposal.booking.startDate.toISOString().slice(0, 10),
  previousStartTime: proposal.previousStartTime,
  previousEndTime: proposal.previousEndTime,
  newStartTime: proposal.newStartTime,
  newEndTime: proposal.newEndTime,
  newTotalCents: proposal.newTotalCents,
  gapCents: proposal.gapCents,
  deadlineAt: proposal.deadlineAt.toISOString(),
  reminderSentAt: proposal.reminderSentAt?.toISOString() ?? null,
  closedByName: proposal.closedByName,
  closeReason: proposal.closeReason,
  lateRefundStatus: proposal.lateRefundStatus,
});

// « À faire » de l'équipe (maquette H2-A). Le chargement constate d'abord les
// expirations et les relances (point Dev 1 : même si personne n'ouvre la fiche
// du client), puis classe : « À traiter » (Mégane appelle, paiement hors
// délai) et « À suivre » (en attente, payée, refusée, expirée, annulée).
export async function GET() {
  if (!(await requireTeam())) return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  const now = new Date();
  await sweepHoursProposals({ now });
  const [todo, awaiting] = await Promise.all([
    listHoursProposalTodo(),
    prisma.bookingHoursProposal.findMany({
      where: { status: "AWAITING_PAYMENT" },
      include: hoursProposalInclude,
      orderBy: { deadlineAt: "asc" },
      take: 50,
    }),
  ]);
  const toHandle = [
    ...awaiting.filter((proposal) => needsHoursProposalCall(proposal, now)).map((proposal) => summarize(proposal, "CALL", false)),
    ...todo.filter((proposal) => proposal.latePaymentIntentId).map((proposal) => summarize(proposal, "LATE", true)),
  ];
  const toFollow = [
    ...awaiting.filter((proposal) => !needsHoursProposalCall(proposal, now)).map((proposal) => summarize(proposal, "STATUS", false)),
    ...todo.filter((proposal) => !proposal.latePaymentIntentId).map((proposal) => summarize(proposal, "STATUS", true)),
  ];
  return NextResponse.json({ today: now.toISOString(), toHandle, toFollow });
}

const ackSchema = z.object({ id: z.string().min(1).max(64) });

// « Vu » : l'élément sort de « À faire ».
export async function PATCH(request: NextRequest) {
  if (!(await requireTeam())) return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  const parsed = ackSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Requête invalide." }, { status: 400 });
  const done = await acknowledgeHoursProposalTodo(parsed.data.id);
  return NextResponse.json({ success: done });
}
