import { NextRequest, NextResponse } from "next/server";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { buildBookingResume } from "@/lib/booking-resume";

const NO_STORE = { "Cache-Control": "no-store" };

function json(body: Record<string, unknown>, status: number) {
  return NextResponse.json(body, { status, headers: NO_STORE });
}

// « Reprendre la même garde » (/booking?garde=<identifiant>) : la garde est
// relue ici, jamais depuis l'adresse. Garde absente, d'un autre client ou non
// reprenable : même réponse, sans raison, pour ne rien révéler (C19, C20).
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ bookingId: string }> }
) {
  try {
    const session = await auth();
    if (!session?.user?.id) return json({ error: "Non connecté" }, 401);

    const { bookingId } = await params;
    const booking = bookingId
      ? await prisma.booking.findUnique({
          where: { id: bookingId },
          select: {
            clientId: true,
            status: true,
            serviceType: true,
            startDate: true,
            endDate: true,
            startTime: true,
            endTime: true,
            pets: true,
            pet: true,
          },
        })
      : null;

    const resume = buildBookingResume(booking, session.user.id);
    if (!resume) return json({ resumable: false }, 404);
    return json({ resumable: true, ...resume }, 200);
  } catch (error) {
    console.error("Booking resume check failed:", error);
    return json({ resumable: false }, 500);
  }
}
