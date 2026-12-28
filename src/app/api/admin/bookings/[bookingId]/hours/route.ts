import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { getBookingDateKeys } from "@/lib/booking-availability";
import { hasOtherServiceConflictInDb, lockCapacityDates } from "@/lib/booking-availability-server";
import { prisma } from "@/lib/db/prisma";
import {
  DAY_CARE_HOURS_NOTE_MAX_LENGTH,
  formatEuros,
  hoursChangeEmailInput,
  planDayCareHoursChange,
  type DayCareHoursPlan,
} from "@/lib/day-care-hours-change";
import {
  createHoursProposal,
  findAwaitingHoursProposal,
  getHoursGapProposalBlocker,
  HoursProposalPendingError,
  isAwaitingProposalConflict,
  notifyHoursProposal,
  sweepHoursProposals,
} from "@/lib/day-care-hours-gap";
import { formatParisDateTime } from "@/lib/day-care-hours-gap-rules";
import { sendDayCareHoursChangedEmail } from "@/lib/email";

const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Heure invalide.");
const schema = z.object({
  startTime: time,
  endTime: time,
  note: z.string().trim().max(DAY_CARE_HOURS_NOTE_MAX_LENGTH, "Message trop long.").optional(),
});

const bookingInclude = {
  pets: { select: { id: true, name: true, species: true, age: true, birthDate: true } },
  pet: { select: { id: true, name: true, species: true, age: true, birthDate: true } },
  client: { select: { name: true, email: true } },
  payment: { select: { status: true } },
} as const;

const BOARDING_SAME_DAY = "Un hébergement est accepté ce jour-là (arrivée et départ compris) : la garderie ne peut pas changer d’horaires. Réglez d’abord ce conflit de dates.";

class PlanRefused extends Error {
  constructor(readonly plan: DayCareHoursPlan, readonly reason?: string) {
    super("refused");
  }
}

// « vendredi 11 décembre, 20 h »
const formatDeadline = (date: Date) => formatParisDateTime(date, "long");

async function requireTeam() {
  const session = await auth();
  if (!session?.user?.id || (session.user.role !== "ADMIN" && session.user.role !== "SITTER")) return null;
  return session.user;
}

const refusalStatus = (plan: DayCareHoursPlan) => (!plan.ok && plan.code === "INVALID_HOURS" ? 400 : 409);

// Aperçu Avant / Maintenant / écart, sans rien modifier.
export async function GET(request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  if (!(await requireTeam())) return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  const parsed = schema.safeParse({
    startTime: request.nextUrl.searchParams.get("startTime"),
    endTime: request.nextUrl.searchParams.get("endTime"),
  });
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const { bookingId } = await params;
  // Ouverture de la fiche : expiration et relance constatées ici (aucun cron).
  await sweepHoursProposals({ bookingId });
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: bookingInclude });
  if (!booking) return NextResponse.json({ error: "Réservation non trouvée" }, { status: 404 });
  const plan = planDayCareHoursChange({ ...booking, pets: booking.pets.length > 0 ? booking.pets : booking.pet ? [booking.pet] : [] }, parsed.data);
  const pending = await findAwaitingHoursProposal(prisma, bookingId);
  const blocker = pending
    ? new HoursProposalPendingError().message
    : plan.ok && plan.allowed && await hasOtherServiceConflictInDb(prisma, booking) ? BOARDING_SAME_DAY
    : plan.ok && plan.action === "PROPOSE" ? getHoursGapProposalBlocker(booking, new Date()) : null;
  return NextResponse.json({ plan, blocker });
}

// Écart nul : horaires changés, trace, e-mail d'information au client.
// Écart positif : modification proposée (en attente du paiement du client,
// horaires d'origine conservés), e-mail avec lien vers l'espace client.
// Écart négatif ou non calculable : refus. Aucun appel Stripe dans cette route.
export async function PATCH(request: NextRequest, { params }: { params: Promise<{ bookingId: string }> }) {
  const user = await requireTeam();
  if (!user?.id) return NextResponse.json({ error: "Accès non autorisé" }, { status: 403 });
  const parsed = schema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: parsed.error.issues[0].message }, { status: 400 });
  const { bookingId } = await params;
  const note = parsed.data.note || null;

  let result;
  try {
    result = await prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM "Booking" WHERE id = ${bookingId} FOR UPDATE`;
      const booking = await tx.booking.findUnique({ where: { id: bookingId }, include: bookingInclude });
      if (!booking) return null;
      const pets = booking.pets.length > 0 ? booking.pets : booking.pet ? [booking.pet] : [];
      const plan = planDayCareHoursChange({ ...booking, pets }, parsed.data);
      if (!plan.ok || !plan.allowed) throw new PlanRefused(plan);
      // Une seule modification en attente : aucune autre tant qu'elle n'est pas close.
      if (await findAwaitingHoursProposal(tx, bookingId)) throw new HoursProposalPendingError();
      // Mêmes verrous et même règle que l'acceptation d'une garde.
      await lockCapacityDates(tx, booking.serviceType, getBookingDateKeys(booking));
      if (await hasOtherServiceConflictInDb(tx, booking)) throw new PlanRefused(plan, BOARDING_SAME_DAY);
      if (plan.action === "PROPOSE") {
        const blocker = getHoursGapProposalBlocker(booking, new Date());
        if (blocker) throw new PlanRefused(plan, blocker);
        const proposal = await createHoursProposal(tx, {
          booking,
          plan: { before: plan.before, after: { ...plan.after, total: plan.after.total! } },
          user: { id: user.id!, name: user.name || user.email || "Équipe" },
          note,
        });
        return { kind: "PROPOSED" as const, plan, proposal };
      }
      await tx.booking.update({
        where: { id: bookingId },
        data: { startTime: plan.after.startTime, endTime: plan.after.endTime },
      });
      const change = await tx.bookingHoursChange.create({
        data: {
          bookingId,
          changedById: user.id!,
          changedByName: user.name || user.email || "Équipe",
          previousStartTime: plan.before.startTime,
          previousEndTime: plan.before.endTime,
          newStartTime: plan.after.startTime,
          newEndTime: plan.after.endTime,
          previousTotal: plan.before.total,
          newTotal: plan.before.total,
          clientNote: note,
        },
      });
      return { kind: "APPLIED" as const, plan, change, booking, pets };
    });
  } catch (error) {
    if (error instanceof PlanRefused) {
      const { plan } = error;
      return NextResponse.json(
        { error: error.reason ?? (plan.ok ? plan.refusal : plan.error), plan },
        { status: error.reason ? 409 : refusalStatus(plan) }
      );
    }
    if (error instanceof HoursProposalPendingError || isAwaitingProposalConflict(error)) {
      return NextResponse.json({ error: new HoursProposalPendingError().message }, { status: 409 });
    }
    console.error("Modification des horaires de garderie impossible:", error);
    return NextResponse.json({ error: "Modification impossible." }, { status: 500 });
  }
  if (!result) return NextResponse.json({ error: "Réservation non trouvée" }, { status: 404 });

  if (result.kind === "PROPOSED") {
    const { plan, proposal } = result;
    let emailSent = false;
    try {
      emailSent = await notifyHoursProposal(proposal.id);
    } catch (error) {
      console.error("E-mail de modification proposée non envoyé:", error);
    }
    return NextResponse.json({
      success: true,
      proposed: true,
      emailSent,
      plan,
      message: `Modification proposée : le client doit payer l’écart de ${formatEuros(proposal.gapCents / 100)} dans son espace client avant le ${formatDeadline(proposal.deadlineAt)}. Les horaires d’origine restent valables d’ici là. ${emailSent ? "Le client a reçu un e-mail avec un lien vers son espace client." : "E-mail au client non envoyé (hors production ou erreur d’envoi) : prévenez-le directement."}`,
    });
  }

  const { plan, change, booking, pets } = result;
  // Les horaires sont déjà changés : un échec d'envoi est signalé, pas annulé.
  let emailSent = false;
  try {
    const sent = await sendDayCareHoursChangedEmail(booking.client.email, hoursChangeEmailInput({ ...booking, pets }, change), `day-care-hours-${change.id}`);
    emailSent = Boolean(sent);
    if (emailSent) {
      await prisma.bookingHoursChange.update({ where: { id: change.id }, data: { clientNotifiedAt: new Date() } });
    }
  } catch (error) {
    console.error("E-mail d'horaires modifiés non envoyé:", error);
  }

  return NextResponse.json({
    success: true,
    emailSent,
    plan,
    message: `Horaires modifiés : ${plan.after.startTime}–${plan.after.endTime}, prix inchangé (${formatEuros(plan.before.total)}). ${emailSent ? "Le client a reçu un e-mail d’information." : "E-mail au client non envoyé (hors production ou erreur d’envoi) : prévenez-le directement."}`,
  });
}
