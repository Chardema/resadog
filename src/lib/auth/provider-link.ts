import { prisma } from "@/lib/db/prisma";
import { normalizeEmail } from "@/lib/auth/password";

/**
 * Confirme l'adresse d'un compte après une connexion Google ou Apple.
 *
 * Si l'adresse n'était pas encore confirmée, un mot de passe éventuel a pu
 * être choisi par quelqu'un d'autre que le titulaire de l'adresse. Dans la
 * même transaction que la confirmation :
 * - le mot de passe est effacé (le titulaire peut en redéfinir un avec
 *   « mot de passe oublié ») et les autres sessions sont fermées (sessions en
 *   base et JWT, via sessionVersion) ;
 * - les jetons en attente de vérification d'adresse et de réinitialisation
 *   de mot de passe sont supprimés.
 *
 * Sans effet pour un compte déjà confirmé. Un compte sans mot de passe (créé
 * par Google ou Apple, ou par une réservation directe) est seulement
 * confirmé. Doit être appelée avant l'émission du JWT de la connexion en
 * cours pour que celui-ci porte la version de session à jour.
 *
 * @returns true si le compte vient d'être confirmé par cet appel.
 */
export async function confirmEmailFromProvider(userId: string) {
  return prisma.$transaction(async (transaction) => {
    const user = await transaction.user.findUnique({
      where: { id: userId },
      select: { email: true, emailVerified: true, passwordHash: true },
    });
    if (!user || user.emailVerified) return false;
    const hadPassword = user.passwordHash !== null;

    // Mise à jour conditionnelle : une seule connexion concurrente l'applique.
    const { count } = await transaction.user.updateMany({
      where: { id: userId, emailVerified: null },
      data: {
        passwordHash: null,
        ...(hadPassword && { sessionVersion: { increment: 1 } }),
        emailVerified: new Date(),
      },
    });
    if (count === 0) return false;

    const email = normalizeEmail(user.email);
    if (hadPassword) await transaction.session.deleteMany({ where: { userId } });
    await transaction.verificationToken.deleteMany({
      where: {
        identifier: { in: [`email-verification:${email}`, `password-reset:${email}`] },
      },
    });
    return true;
  });
}
