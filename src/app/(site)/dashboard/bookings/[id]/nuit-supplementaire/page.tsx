import { notFound, redirect } from "next/navigation";
import { auth } from "@/lib/auth";
import { extraNightPath, isExtraNightEnabled, isOtherDiscountBetter } from "@/lib/extra-night";
import { getClientExtraNightOffer } from "@/lib/extra-night-server";
import type { ExtraNightSide } from "@/lib/pricing";
import {
  ExtraNightProposalView,
  type ExtraNightProposalOption,
  type ExtraNightProposalState,
} from "@/components/extra-night/ExtraNightProposalView";

// Nuit supplémentaire proposée par l'e-mail de confirmation. Lecture seule :
// l'ouverture du lien (y compris par un lecteur automatique de liens)
// n'appelle jamais Stripe et n'écrit rien. Le paiement n'est créé qu'au clic
// sur « Valider et payer », par la route extra-night (POST).
export const dynamic = "force-dynamic";

const SIDE_PARAM: Record<string, ExtraNightSide> = { avant: "BEFORE", apres: "AFTER" };

export default async function ExtraNightPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ cote?: string; etat?: string; retour?: string }>;
}) {
  if (!isExtraNightEnabled()) notFound();
  const { id } = await params;
  const { cote, etat, retour } = await searchParams;
  const path = extraNightPath(id);
  const session = await auth();
  if (!session?.user?.id) redirect(`/auth/signin?${new URLSearchParams({ callbackUrl: path })}`);

  const loaded = await getClientExtraNightOffer(id, session.user.id);
  if (!loaded) notFound();
  const { booking, row, record, offer } = loaded;
  const pets = row.pets.length > 0 ? row.pets : row.pet ? [row.pet] : [];

  const options: ExtraNightProposalOption[] = offer.eligible
    ? offer.options.filter((option) => option.available).map((option) => ({
      side: option.side,
      startDate: option.quote.startDate,
      endDate: option.quote.endDate,
      nightStart: option.quote.nightStart,
      nightEnd: option.quote.nightEnd,
      nightFullCents: option.quote.nightPriceCents,
      nightCents: option.quote.nightPriceCents - option.quote.nightDiscountCents,
      nightDiscountCents: option.quote.nightDiscountCents,
      priceBeforeDiscountsCents: option.quote.priceBeforeDiscountsCents,
      discountAmountCents: option.quote.discountAmountCents,
      newTotalCents: option.newTotalCents,
      amountDueCents: option.amountDueCents,
      otherDiscountBetter: isOtherDiscountBetter(option.quote),
    }))
    : [];

  // Retour de Stripe (?retour=1) ou réponse de la route (?etat=…) : le
  // résultat lu en base prime ; sans résultat, vérification en cours.
  const returning = retour === "1" || Boolean(etat);
  let state: ExtraNightProposalState;
  if (record?.status === "PAID") state = "APPLIED";
  else if (record?.status === "ISOLATED") state = "ISOLATED";
  else if (etat === "verification" || (returning && record?.status === "AWAITING_PAYMENT")) state = "PENDING";
  else if (etat === "indisponible" || (returning && record?.status === "UNAVAILABLE")) state = "UNAVAILABLE";
  else if (etat === "echec" || (returning && record?.status === "FAILED")) state = "FAILED";
  else if (options.length > 0) state = "OFFER";
  else if (offer.eligible) state = "UNAVAILABLE";
  else state = "CLOSED";

  const requested = cote ? SIDE_PARAM[cote] : undefined;
  const selected = options.find((option) => option.side === requested)
    ?? options.find((option) => option.side === "AFTER")
    ?? options[0]
    ?? null;

  return (
    <ExtraNightProposalView
      state={state}
      petName={pets.map((pet) => pet.name).join(", ")}
      original={{ startDate: booking.startDate, endDate: booking.endDate, totalCents: Math.round(booking.totalPrice * 100) }}
      startTime={booking.startTime}
      endTime={booking.endTime}
      options={options}
      selectedSide={selected?.side ?? null}
      action={`/api/bookings/${encodeURIComponent(id)}/extra-night`}
      path={path}
    />
  );
}
