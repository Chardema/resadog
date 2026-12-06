import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import {
  acknowledgeHoursProposalTodo,
  hoursProposalInclude,
  listHoursProposalTodo,
  sweepHoursProposals,
  type HoursProposal,
} from "@/lib/day-care-hours-gap";

async function requireTeam() {
  const session = await auth();
  if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) return null;
  return session.user;
}

const summarize = (proposal: HoursProposal) => ({
  id: proposal.id,
  bookingId: proposal.bookingId,
  status: proposal.status,
  clientName: proposal.booking.client.name || proposal.booking.client.email,
  petNames: (proposal.booking.pets.length > 0 ? proposal.booking.pets : proposal.booking.pet ? [proposal.booking.pet] : []).map((pet) => pet.name),
  startDate: proposal.booking.startDate.toISOString().slice(0, 10),
  previousStartTime: proposal.previousStartTime,
  previousEndTime: proposal.previousEndTime,
  newStartTime: proposal.newStartTime,
  newEndTime: proposal.newEndTime,
  gapCents: proposal.gapCents,
  deadlineAt: proposal.deadlineAt.toISOString(),
  reminderSentAt: proposal.reminderSentAt?.toISOString() ?? null,
  closeReason: proposal.closeReason,
  latePaymentIntentId: proposal.latePaymentIntentId,
  lateRefundStatus: proposal.lateRefundStatus,
  teamAttentionAt: proposal.teamAttentionAt?.toISOString() ?? null,
});

// « À faire » de l'équipe (PROVISOIRE, en attendant les maquettes) : écarts
// payés, refusés, expirés, paiements tardifs remboursés ; et modifications en
// attente. L'ouverture constate expirations et relances (aucun cron).
export async function GET() {
  if (!(await requireTeam())) return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  await sweepHoursProposals();
  const [todo, awaiting] = await Promise.all([
    listHoursProposalTodo(),
    prisma.bookingHoursProposal.findMany({
      where: { status: "AWAITING_PAYMENT" },
      include: hoursProposalInclude,
      orderBy: { deadlineAt: "asc" },
      take: 50,
    }),
  ]);
  return NextResponse.json({ todo: todo.map(summarize), awaiting: awaiting.map(summarize) });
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
