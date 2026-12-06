import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import {
  DAY_CARE_HOURS_NOTE_MAX_LENGTH,
  formatEuros,
  planDayCareHoursChange,
  type DayCareHoursPlan,
} from "@/lib/day-care-hours-change";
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
} as const;

class PlanRefused extends Error {
  constructor(readonly plan: DayCareHoursPlan) {
    super("refused");
  }
}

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
  const booking = await prisma.booking.findUnique({ where: { id: bookingId }, include: bookingInclude });
  if (!booking) return NextResponse.json({ error: "Réservation non trouvée" }, { status: 404 });
  const plan = planDayCareHoursChange({ ...booking, pets: booking.pets.length > 0 ? booking.pets : booking.pet ? [booking.pet] : [] }, parsed.data);
  return NextResponse.json({ plan });
}

// Écart nul : horaires changés, trace, e-mail d'information au client.
// Écart non nul : refus, rien n'est modifié (aucun appel Stripe dans cette route).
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
      return { plan, change, booking, pets };
    });
  } catch (error) {
    if (error instanceof PlanRefused) {
      const { plan } = error;
      return NextResponse.json(
        { error: plan.ok ? plan.refusal : plan.error, plan },
        { status: refusalStatus(plan) }
      );
    }
    console.error("Modification des horaires de garderie impossible:", error);
    return NextResponse.json({ error: "Modification impossible." }, { status: 500 });
  }
  if (!result) return NextResponse.json({ error: "Réservation non trouvée" }, { status: 404 });

  const { plan, change, booking, pets } = result;
  // Les horaires sont déjà changés : un échec d'envoi est signalé, pas annulé.
  let emailSent = false;
  try {
    const sent = await sendDayCareHoursChangedEmail(booking.client.email, {
      clientName: booking.client.name || "",
      petName: pets.map((pet) => pet.name).join(", "),
      startDate: booking.startDate.toISOString().slice(0, 10),
      endDate: booking.endDate.toISOString().slice(0, 10),
      before: { ...plan.before },
      after: { startTime: plan.after.startTime, endTime: plan.after.endTime, total: plan.before.total },
      note,
    }, `day-care-hours-${change.id}`);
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
    message: `Horaires modifiés : ${plan.after.startTime}–${plan.after.endTime}, prix inchangé (${formatEuros(plan.before.total)}). ${emailSent ? "Le client a reçu un e-mail d'information." : "E-mail au client non envoyé (hors production ou erreur d'envoi) : prévenez-le directement."}`,
  });
}
