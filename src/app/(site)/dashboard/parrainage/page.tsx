import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { isReferralEnabled, normalizeReferralCode } from "@/lib/parrainage";
import { getOrCreateReferralCode, getRefereeOffer, listReferrals } from "@/lib/parrainage-server";
import { ReferralView } from "@/components/parrainage/ReferralView";

// Parrainage : code et lien à partager, parrainages du client (statut et
// crédit seulement) et saisie d'un code reçu. Réglage absent : 404.
export const dynamic = "force-dynamic";

const PATH = "/dashboard/parrainage";

export default async function ReferralPage({ searchParams }: { searchParams: Promise<{ code?: string }> }) {
  if (!isReferralEnabled()) notFound();
  const { code: sharedCode } = await searchParams;
  const session = await auth();
  if (!session?.user?.id) {
    const callbackUrl = sharedCode ? `${PATH}?${new URLSearchParams({ code: sharedCode })}` : PATH;
    redirect(`/auth/signin?${new URLSearchParams({ callbackUrl })}`);
  }

  const now = new Date();
  const [code, rows, offer] = await Promise.all([
    getOrCreateReferralCode(session.user.id),
    listReferrals(session.user.id, now),
    getRefereeOffer(session.user.id, now),
  ]);

  return (
    <ReferralView
      code={code}
      sharedCode={sharedCode ? normalizeReferralCode(sharedCode).slice(0, 40) : ""}
      offer={offer ? { active: offer.active, expiresAt: offer.expiresAt.toISOString(), reason: offer.reason } : null}
      rows={rows.map((row) => ({
        id: row.id,
        status: row.status,
        credit: row.credit
          ? {
              code: row.credit.code,
              amount: row.credit.amount,
              issuedAt: row.credit.issuedAt.toISOString(),
              expiresAt: row.credit.expiresAt.toISOString(),
            }
          : null,
      }))}
    />
  );
}
