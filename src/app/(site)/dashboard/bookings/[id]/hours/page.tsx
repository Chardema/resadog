import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { findClientHoursProposal, hoursProposalPath, sweepHoursProposals } from "@/lib/day-care-hours-gap";

// Garderie : modification d'horaires proposée par l'équipe, écart à payer.
// PROVISOIRE : rendu minimal et fonctionnel en attendant les maquettes de
// Patte Dorée · Design (bloc « modification proposée »). La page n'appelle
// jamais Stripe : la session Checkout est créée au clic, par la route
// hours-proposal/checkout. L'ouverture constate une expiration éventuelle.
export const dynamic = "force-dynamic";

const ERROR_MESSAGES: Record<string, string> = {
  PAID: "L'écart est déjà payé.",
  CLOSED: "Cette modification n'est plus en attente : les horaires de votre réservation ne changent pas.",
  IN_PROGRESS: "Votre paiement est en cours de traitement. Revenez dans quelques minutes.",
  BUSY: "Une page de paiement est déjà en cours d'ouverture. Réessayez dans quelques minutes.",
  TOO_LATE: "La limite de paiement en ligne est dépassée. Contactez-nous si besoin.",
  NOT_PAYABLE: "Cet écart ne peut pas être payé en ligne pour le moment. Contactez-nous.",
  NOT_FOUND: "Cette modification n'est plus en attente : les horaires de votre réservation ne changent pas.",
  STRIPE: "Le service de paiement est momentanément indisponible. Réessayez dans quelques minutes.",
};

const STATUS_MESSAGES: Record<string, string> = {
  PAID: "Écart payé : les nouveaux horaires sont confirmés.",
  REFUSED: "Vous avez refusé la modification : vos horaires d'origine restent valables.",
  EXPIRED: "L'écart n'a pas été payé avant la limite : vos horaires d'origine restent valables.",
  CANCELLED: "La modification a été annulée : vos horaires d'origine restent valables.",
};

const formatAmount = (cents: number) =>
  `${(cents / 100).toLocaleString("fr-FR", { minimumFractionDigits: 0, maximumFractionDigits: 2 })} €`;

const formatParis = (date: Date, withTime = false) =>
  date.toLocaleString("fr-FR", {
    timeZone: "Europe/Paris",
    dateStyle: "long",
    ...(withTime ? { timeStyle: "short" as const } : {}),
  });

export default async function HoursProposalPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; paid?: string; refused?: string }>;
}) {
  const { id } = await params;
  const { error, paid } = await searchParams;
  const session = await auth();
  if (!session?.user?.id) redirect(`/auth/signin?callbackUrl=${encodeURIComponent(hoursProposalPath(id))}`);

  // Pas de relance depuis la fiche du client : il la lit déjà.
  await sweepHoursProposals({ bookingId: id, clientId: session.user.id, remind: false });
  const proposal = await findClientHoursProposal(id, session.user.id);
  if (!proposal) notFound();

  const awaiting = proposal.status === "AWAITING_PAYMENT";
  const justPaid = paid === "1" && awaiting;
  const reference = `#${proposal.bookingId.slice(-8).toUpperCase()}`;
  const errorMessage = error ? ERROR_MESSAGES[error] ?? ERROR_MESSAGES.NOT_PAYABLE : null;
  const action = (path: string) => `/api/bookings/${encodeURIComponent(proposal.bookingId)}/hours-proposal/${path}`;

  return (
    <div className="min-h-screen bg-[#FDFbf7] px-6 pb-16 pt-28 md:pt-36">
      <div className="mx-auto w-full max-w-lg rounded-3xl border border-orange-100 bg-white p-8 shadow-xl md:p-10">
        <h1 className="mb-2 text-3xl font-extrabold text-gray-900">Modification proposée</h1>
        <p className="mb-6 text-sm text-gray-500">
          Réservation <span className="font-mono font-bold text-gray-900">{reference}</span> · {formatParis(proposal.booking.startDate)}
        </p>

        <dl className="mb-6 space-y-3 rounded-2xl border border-gray-100 bg-gray-50 p-5 text-sm">
          <div className="flex justify-between gap-4">
            <dt className="text-gray-500">Horaires actuels</dt>
            <dd className="font-medium text-gray-900">{proposal.previousStartTime} – {proposal.previousEndTime} · {formatAmount(proposal.previousTotalCents)}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-gray-500">Horaires proposés</dt>
            <dd className="font-bold text-gray-900">{proposal.newStartTime} – {proposal.newEndTime} · {formatAmount(proposal.newTotalCents)}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-gray-200 pt-3">
            <dt className="font-bold text-gray-900">Écart à payer</dt>
            <dd className="font-bold text-gray-900">+{formatAmount(proposal.gapCents)}</dd>
          </div>
          {awaiting && (
            <div className="flex justify-between gap-4">
              <dt className="text-gray-500">Date limite</dt>
              <dd className="font-medium text-gray-900">{formatParis(proposal.deadlineAt, true)}</dd>
            </div>
          )}
        </dl>

        {proposal.clientNote && (
          <p className="mb-6 rounded-xl border border-gray-100 p-4 text-sm text-gray-700">{proposal.clientNote}</p>
        )}

        {errorMessage && (
          <p role="alert" className="mb-6 rounded-xl border border-red-100 bg-red-50 p-4 text-sm font-medium text-red-800">
            {errorMessage}
          </p>
        )}

        {justPaid ? (
          <p className="mb-6 rounded-xl border border-green-100 bg-green-50 p-4 text-sm font-medium text-green-800">
            Paiement reçu : la confirmation des nouveaux horaires vous est envoyée par e-mail dans quelques instants.
          </p>
        ) : awaiting ? (
          <>
            <p className="mb-6 text-sm leading-relaxed text-gray-600">
              Pour accepter les nouveaux horaires, payez l&apos;écart par carte avant la date limite. Tant que l&apos;écart n&apos;est pas payé, vos horaires actuels restent valables. Vous pouvez aussi refuser la modification.
            </p>
            <form method="POST" action={action("checkout")} className="mb-3">
              <button type="submit" className="h-14 w-full rounded-xl bg-gray-900 text-lg font-bold text-white shadow-xl transition-colors hover:bg-orange-600">
                Payer l&apos;écart de {formatAmount(proposal.gapCents)}
              </button>
            </form>
            <form method="POST" action={action("refuse")}>
              <button type="submit" className="h-12 w-full rounded-xl border border-gray-300 bg-white text-base font-bold text-gray-800 hover:bg-gray-50">
                Refuser la modification
              </button>
            </form>
          </>
        ) : (
          <p className="mb-6 rounded-xl border border-gray-100 bg-gray-50 p-4 text-sm font-medium text-gray-700">
            {STATUS_MESSAGES[proposal.status]}
          </p>
        )}

        <Link href="/dashboard" className="mt-6 block text-center text-sm font-bold text-gray-700 hover:text-orange-700">
          Retour à mon espace
        </Link>
      </div>
    </div>
  );
}
