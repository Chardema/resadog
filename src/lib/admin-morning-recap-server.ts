import { prisma } from "@/lib/db/prisma";
import { loadAdminToday } from "@/lib/admin-today-server";
import { buildMorningRecapContent, getMorningRecapKey } from "@/lib/admin-morning-recap";
import { getTodayDateKey } from "@/lib/booking-dates";
import { sendMorningRecapEmail } from "@/lib/email";

export type MorningRecapResult = {
  // sent : parti ; nothing : rien à signaler (C11) ; already-sent : rejeu du
  // même jour (C12) ; not-sent : envoi coupé hors production ; failed : échec journalisé (C14).
  status: "sent" | "nothing" | "already-sent" | "not-sent" | "failed";
  key: string;
};

/**
 * Récapitulatif du matin, lancé par la tâche quotidienne. Ne lève jamais :
 * une erreur est journalisée et ne doit pas casser le nettoyage (C14).
 */
export async function sendMorningRecap({ now = new Date() }: { now?: Date } = {}): Promise<MorningRecapResult> {
  const key = getMorningRecapKey(getTodayDateKey(now));
  try {
    // Rejeu du même jour : un e-mail déjà parti n'est pas renvoyé.
    const alreadySent = await prisma.emailLog.findFirst({
      where: { idempotencyKey: key, status: "SENT" },
      select: { id: true },
    });
    if (alreadySent) return { status: "already-sent", key };

    const today = await loadAdminToday(now);
    const content = buildMorningRecapContent({
      // Seules les demandes qu'on peut accepter ou refuser attendent une réponse.
      requests: today.requests.filter((request) => request.canAnswer),
      moments: today.moments,
    });
    if (!content) return { status: "nothing", key };

    const sent = await sendMorningRecapEmail(content, key);
    return { status: sent ? "sent" : "not-sent", key };
  } catch (error) {
    console.error("Récapitulatif du matin non envoyé:", error);
    return { status: "failed", key };
  }
}
