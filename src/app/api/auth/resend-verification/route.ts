import { NextResponse, after } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/db/prisma";
import { distributedRateLimit } from "@/lib/rate-limit";
import { issueEmailVerification } from "@/lib/auth/email-verification";
import { getClientIp, normalizeEmail } from "@/lib/auth/password";
import { parseReturnKey } from "@/lib/auth/return-key";

const schema = z.object({ email: z.string().email(), retour: z.unknown().optional() });
const genericMessage =
  "Si cette adresse correspond à un compte non vérifié, un nouvel email vient d'être envoyé.";
const HOURLY_LIMIT_MESSAGE = "Trop de demandes. Réessayez dans une heure.";
const DAILY_LIMIT_MESSAGE = "Trop de tentatives. Réessayez plus tard.";

export async function POST(request: Request) {
  try {
    const { email, retour } = schema.parse(await request.json());
    const normalizedEmail = normalizeEmail(email);
    // Clé de retour du nouveau lien : liste fermée, sinon aucune.
    const returnKey = parseReturnKey(retour);
    const ip = getClientIp(request);
    // Trois limites, toutes comptées avant de chercher le compte : la réponse
    // est la même, que le compte existe ou non.
    const [ipAndEmail, emailOnly, ipOnly] = await Promise.all([
      distributedRateLimit(`resend-verification:${ip}:${normalizedEmail}`, { maxRequests: 3, windowSeconds: 3600 }),
      distributedRateLimit(`resend-verification-address:${normalizedEmail}`, { maxRequests: 5, windowSeconds: 86400 }),
      distributedRateLimit(`resend-verification-ip:${ip}`, { maxRequests: 10, windowSeconds: 3600 }),
    ]);
    if (!emailOnly.success) {
      return NextResponse.json({ error: DAILY_LIMIT_MESSAGE }, { status: 429 });
    }
    if (!ipAndEmail.success || !ipOnly.success) {
      return NextResponse.json({ error: HOURLY_LIMIT_MESSAGE }, { status: 429 });
    }

    // Recherche du compte et envoi après la réponse : sa durée ne dit pas si
    // le compte existe.
    after(async () => {
      try {
        const user = await prisma.user.findFirst({
          where: { email: { equals: normalizedEmail, mode: "insensitive" } },
          select: { id: true, email: true, name: true, emailVerified: true },
        });
        if (!user || user.emailVerified) return;
        await issueEmailVerification({
          userId: user.id,
          email: user.email,
          name: user.name,
          returnKey,
        });
      } catch (error) {
        // La réponse est déjà partie, identique pour tous.
        console.error("Email de vérification non envoyé:", error);
      }
    });

    return NextResponse.json({ success: true, message: genericMessage });
  } catch (error) {
    if (error instanceof z.ZodError) {
      return NextResponse.json({ error: "Adresse email invalide." }, { status: 400 });
    }
    console.error("Erreur renvoi vérification:", error);
    return NextResponse.json(
      { error: "Impossible d'envoyer l'email pour le moment." },
      { status: 500 }
    );
  }
}
