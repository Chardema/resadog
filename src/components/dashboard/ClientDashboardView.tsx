"use client";

import Link from "next/link";
import Image from "next/image";
import { motion } from "framer-motion";
import {
  AlertCircle,
  ArrowRight,
  BadgeEuro,
  CalendarDays,
  CalendarPlus,
  CheckCircle2,
  Clock,
  Gift,
  Heart,
  History,
  PawPrint,
  Settings,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import { HoursProposalBanner, type HoursProposalBannerItem } from "@/components/booking/HoursProposalBanner";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { useReferralEnabled } from "@/components/parrainage/ReferralFlag";
import { getReferralText } from "@/lib/parrainage-texts";
import { getServiceLabel } from "@/lib/services";
import { calculatePremiumDiscount } from "@/lib/loyalty";
import { formatBookingAmount, formatGermanDateRange, formatLongBookingDate, formatPawCount, pawsLabel } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";

// Accueil de l’espace client (/dashboard), sans chargement de données : la
// page passe les réservations et la fidélité, le test du dictionnaire
// allemand rend chaque état. Les textes sont en français et traduits par le
// LanguageProvider. En allemand seulement, dates et montants sont mis en
// forme dans la langue et protégés (data-no-translate), et les phrases à
// nombres sont coupées en fragments traduisibles ; l’anglais et l’espagnol
// gardent l’affichage d’origine.

export interface DashboardBooking {
  id: string;
  startDate: string;
  endDate: string;
  serviceType: string;
  status: string;
  pets: {
    name: string;
    imageUrl?: string | null;
  }[];
  pet?: {
    name: string;
    imageUrl?: string | null;
  } | null;
  totalPrice: number;
  // Plan acompte + solde (spec 07) : absent pour une réservation payée en une fois.
  balance?: { state: string } | null;
  // Garderie : nouveaux horaires proposés, écart à payer (absent sinon).
  hoursProposal?: { gapCents: number; deadlineAt: string };
}

export interface DashboardData {
  upcomingBookings: DashboardBooking[];
  loyalty: {
    paws: number;
    tier: { name: string };
    nextTier?: { name: string } | null;
    nextReward: { label: string } | null;
    pawsToNextReward: number;
    nextRewardProgress: number;
  };
  subscription: {
    status: string;
  } | null;
  currentPeriodEnd: string | null;
  cancellationEffectiveAt: string | null;
  cancelAtPeriodEnd: boolean;
  stats: {
    completedBookings: number;
    totalSpent: number;
    nextBookingCount: number;
  };
}

export const ACTIVE_BOOKING_STATUSES = ["PENDING", "ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS"] as const;

export const statusLabels: Record<string, { label: string; className: string; icon: typeof Clock }> = {
  PENDING: {
    label: "Demande envoyée",
    className: "bg-amber-100 text-amber-800",
    icon: Clock,
  },
  ACCEPTING: {
    label: "Validation en cours",
    className: "bg-amber-100 text-amber-800",
    icon: Clock,
  },
  CANCELLING: {
    label: "Annulation en cours",
    className: "bg-orange-100 text-orange-800",
    icon: Clock,
  },
  CONFIRMED: {
    label: "Confirmée",
    className: "bg-emerald-100 text-emerald-800",
    icon: CheckCircle2,
  },
  IN_PROGRESS: {
    label: "En cours",
    className: "bg-blue-100 text-blue-800",
    icon: PawPrint,
  },
  COMPLETED: {
    label: "Terminée",
    className: "bg-gray-100 text-gray-700",
    icon: CheckCircle2,
  },
  CANCELLED: {
    label: "Annulée",
    className: "bg-red-100 text-red-800",
    icon: X,
  },
  EXPIRED: {
    label: "Demande expirée",
    className: "bg-gray-100 text-gray-700",
    icon: AlertCircle,
  },
};

// « 12 déc. » ; allemand : « 12. Dez. »
function formatDate(date: string, locale: Locale) {
  return new Date(date).toLocaleDateString(locale === "de" ? "de-DE" : "fr-FR", {
    day: locale === "de" ? "numeric" : "2-digit",
    month: "short",
  });
}

function formatCurrency(amount: number, locale: Locale) {
  return new Intl.NumberFormat(locale === "de" ? "de-DE" : "fr-FR", {
    style: "currency",
    currency: "EUR",
    maximumFractionDigits: 2,
  }).format(amount);
}

function getBookingPets(booking: DashboardBooking) {
  return booking.pets.length > 0 ? booking.pets : booking.pet ? [booking.pet] : [];
}

function getPetNames(booking: DashboardBooking) {
  const pets = getBookingPets(booking);
  return pets.length > 0 ? pets.map((pet) => pet.name).join(", ") : "Animal à confirmer";
}

function getStatusMeta(status: string) {
  return statusLabels[status] || {
    label: status,
    className: "bg-gray-100 text-gray-700",
    icon: AlertCircle,
  };
}

// Valeur affichée telle quelle (nom, date, montant) : protégée du traducteur
// en allemand seulement.
export function Keep({ children }: { children: React.ReactNode }) {
  const { locale } = useLanguage();
  return locale === "de" ? <span data-no-translate>{children}</span> : <>{children}</>;
}

// Noms des animaux : le repli « Animal à confirmer » reste traduisible.
function PetNames({ booking }: { booking: DashboardBooking }) {
  return getBookingPets(booking).length > 0 ? <Keep>{getPetNames(booking)}</Keep> : <>{getPetNames(booking)}</>;
}

export function DashboardLoading() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-[#FDFbf7]">
      <div className="flex flex-col items-center gap-4">
        <PawPrint className="h-12 w-12 animate-bounce text-orange-500" />
        <p className="font-medium text-gray-500">Chargement de votre espace...</p>
      </div>
    </div>
  );
}

export function ClientDashboardView({
  data,
  userName,
  showSubscriptionSuccess,
  onCloseSubscriptionSuccess,
}: {
  data: DashboardData | null;
  userName?: string | null;
  showSubscriptionSuccess: boolean;
  onCloseSubscriptionSuccess: () => void;
}) {
  const { locale } = useLanguage();
  const de = locale === "de";
  const referralEnabled = useReferralEnabled();
  const isSubscribed = data?.subscription?.status === "ACTIVE";
  const hasCanceledSub = data?.subscription?.status === "CANCELED";
  const nextBooking = data?.upcomingBookings[0] || null;
  const pendingBookings = data?.upcomingBookings.filter((booking) => booking.status === "PENDING").length || 0;
  // Solde en échec encore payable en ligne (plan acompte + solde).
  const balanceDueBooking = data?.upcomingBookings.find((booking) => booking.balance?.state === "PAYABLE") || null;
  // Garderie : modifications d’horaires dont l’écart reste à payer (maquette H5).
  const hoursProposals: HoursProposalBannerItem[] = (data?.upcomingBookings || []).flatMap((booking) => booking.hoursProposal ? [{
    bookingId: booking.id,
    petNames: getPetNames(booking),
    startDate: booking.startDate.slice(0, 10),
    gapCents: booking.hoursProposal.gapCents,
    deadlineAt: booking.hoursProposal.deadlineAt,
  }] : []);
  const firstName = userName?.split(" ")[0] || "";
  const premiumReferenceAmount = nextBooking?.totalPrice || 81;
  const premiumQuote = calculatePremiumDiscount(premiumReferenceAmount);
  const premiumSavings = premiumQuote.discountAmount;
  const premiumTotal = premiumQuote.finalAmount;
  const premiumPaws = Math.floor(premiumTotal * 2);
  const completed = data?.stats.completedBookings || 0;
  const tierName = data?.loyalty.tier.name || "Bronze";

  return (
    <div className="min-h-screen bg-[#FDFbf7] pb-24">

      <main className="container relative z-10 mx-auto px-4 pt-28 sm:px-6 md:pt-32">
        <div className="mb-8 flex flex-col gap-4 md:flex-row md:items-end md:justify-between">
          <div>
            <motion.p
              initial={{ opacity: 0, y: 16 }}
              animate={{ opacity: 1, y: 0 }}
              className="mb-2 text-sm font-bold uppercase tracking-wide text-orange-600"
            >
              Espace client
            </motion.p>
            <motion.h1
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              className="text-3xl font-extrabold text-gray-950 md:text-5xl"
            >
              Bon retour, <span className="text-orange-600">{firstName ? <Keep>{firstName}</Keep> : "bonjour"}</span>
            </motion.h1>
            <motion.p
              initial={{ opacity: 0, y: 18 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.08 }}
              className="mt-2 max-w-2xl text-base text-gray-600 md:text-lg"
            >
              Vos réservations, vos Pattes et les actions utiles au même endroit.
            </motion.p>
          </div>

          <div className="flex flex-col gap-2 sm:flex-row">
            <Link
              href="/booking"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-gray-950 px-4 py-2 text-sm font-bold text-white shadow-sm hover:bg-orange-800"
            >
              <CalendarPlus className="h-4 w-4" />
              Nouvelle réservation
            </Link>
            <Link
              href="/profile#subscription"
              className="inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-gray-800 shadow-sm hover:border-orange-200 hover:text-orange-700"
            >
              <Settings className="h-4 w-4" />
              Compte
            </Link>
          </div>
        </div>

        {/* Au-dessus de tout le reste de l’accueil (maquette H5). */}
        <HoursProposalBanner items={hoursProposals} />

        {showSubscriptionSuccess && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            className="relative mb-6 flex flex-col items-stretch justify-between gap-4 rounded-lg border border-green-200 bg-green-50 px-4 py-4 text-left text-green-900 shadow-sm md:flex-row md:items-center md:px-6"
          >
            <div>
              <p className="pr-8 text-lg font-bold">Premium activé</p>
              <p className="text-sm text-green-700">Remise de 10 % plafonnée à 20 € par réservation, Pattes doublées et priorité vacances sont actives.</p>
            </div>
            <Link href="/booking" className="inline-flex min-h-11 items-center justify-center rounded-md bg-green-700 px-4 py-2 text-sm font-bold text-white hover:bg-green-800">
              Réserver avec Premium
            </Link>
            <button
              type="button"
              onClick={onCloseSubscriptionSuccess}
              aria-label="Fermer le message"
              className="absolute right-3 top-3 p-1 text-green-800"
            >
              <X className="h-5 w-5" />
            </button>
          </motion.div>
        )}

        {data?.cancelAtPeriodEnd && data.subscription?.status === "ACTIVE" && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 flex flex-col items-start justify-between gap-4 rounded-lg border border-yellow-200 bg-yellow-50 px-5 py-4 text-yellow-900 shadow-sm md:flex-row md:items-center"
          >
            <div>
              <p className="font-bold">Résiliation en cours</p>
              <p className="text-sm text-yellow-800">
                Premium se terminera le <Keep>{new Date(data.cancellationEffectiveAt || data.currentPeriodEnd!).toLocaleDateString(de ? "de-DE" : "fr-FR")}</Keep>. Vos Pattes restent conservées.
              </p>
            </div>
            <Link href="/profile#subscription" className="rounded-md bg-yellow-700 px-4 py-2 text-sm font-bold text-white hover:bg-yellow-800">
              Gérer
            </Link>
          </motion.div>
        )}

        {balanceDueBooking && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            role="alert"
            className="mb-6 flex flex-col items-start justify-between gap-4 rounded-lg border border-red-200 bg-red-50 px-5 py-4 text-red-900 shadow-sm md:flex-row md:items-center"
          >
            <div>
              <p className="font-bold">Solde de réservation à régler</p>
              <p className="text-sm text-red-800">
                Le prélèvement automatique du solde de la garde de <PetNames booking={balanceDueBooking} /> n&apos;a pas abouti. Réglez-le en ligne pour conserver la réservation.
              </p>
            </div>
            <Link href={`/dashboard/bookings/${balanceDueBooking.id}/pay`} className="rounded-md bg-red-700 px-4 py-2 text-sm font-bold text-white hover:bg-red-800">
              Régler le solde
            </Link>
          </motion.div>
        )}

        {hasCanceledSub && (
          <motion.div
            initial={{ opacity: 0, y: -16 }}
            animate={{ opacity: 1, y: 0 }}
            className="mb-6 flex flex-col items-start justify-between gap-4 rounded-lg border border-gray-200 bg-white px-5 py-4 text-gray-800 shadow-sm md:flex-row md:items-center"
          >
            <div>
              <p className="font-bold">Premium est inactif</p>
              <p className="text-sm text-gray-600">Le programme fidélité gratuit reste disponible.</p>
            </div>
            <Link href="/subscriptions" className="rounded-md bg-orange-800 px-4 py-2 text-sm font-bold text-white hover:bg-orange-900">
              Réactiver Premium
            </Link>
          </motion.div>
        )}

        <section className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-6">
          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm lg:col-span-7"
          >
            <div className="flex flex-col gap-5 md:flex-row md:items-start md:justify-between">
              <div>
                <p className="text-sm font-bold uppercase tracking-wide text-gray-500">Prochaine réservation</p>
                {nextBooking ? (
                  <>
                    <h2 className="mt-2 text-2xl font-extrabold text-gray-950">
                      {getServiceLabel(nextBooking.serviceType)}
                    </h2>
                    <p className="mt-1 text-gray-600">
                      <PetNames booking={nextBooking} /> · <Keep>{formatLongBookingDate(nextBooking.startDate, locale)}
                      {formatDate(nextBooking.startDate, locale) !== formatDate(nextBooking.endDate, locale) ? `${locale === "fr" ? " au " : " – "}${formatLongBookingDate(nextBooking.endDate, locale)}` : ""}</Keep>
                    </p>
                  </>
                ) : (
                  <>
                    <h2 className="mt-2 text-2xl font-extrabold text-gray-950">Rien de prévu</h2>
                    <p className="mt-1 text-gray-600">Aucune réservation active à venir pour le moment.</p>
                  </>
                )}
              </div>

              {nextBooking && (
                <StatusPill status={nextBooking.status} />
              )}
            </div>

            <div className="mt-6 grid gap-3 sm:grid-cols-3">
              <MetricCard label="À venir" value={data?.stats.nextBookingCount || 0} icon={CalendarDays} />
              <MetricCard label="En attente" value={pendingBookings} icon={Clock} tone="amber" />
              <MetricCard label="Dépensé validé" value={formatBookingAmount(Math.round(data?.stats.totalSpent || 0), locale)} icon={BadgeEuro} tone="green" />
            </div>

            <div className="mt-6 flex flex-col gap-3 sm:flex-row">
              <Link href="/booking" className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md bg-gray-950 px-4 py-2 text-sm font-bold text-white hover:bg-orange-800">
                Réserver
                <ArrowRight className="h-4 w-4" />
              </Link>
              <Link href="/history" className="inline-flex min-h-11 flex-1 items-center justify-center gap-2 rounded-md border border-gray-200 bg-white px-4 py-2 text-sm font-bold text-gray-800 hover:border-orange-200 hover:text-orange-700">
                Voir l&apos;historique
                <History className="h-4 w-4" />
              </Link>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.05 }}
            className="overflow-hidden rounded-lg border border-orange-200 bg-gradient-to-br from-white via-orange-50 to-amber-50 shadow-sm lg:col-span-5"
          >
            <div className="border-b border-orange-200/70 p-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="text-sm font-bold uppercase tracking-wide text-orange-700">Fidélité</p>
                  <h2 className="mt-2 text-3xl font-extrabold text-gray-950">{formatPawCount(data?.loyalty.paws || 0, locale)} {pawsLabel(data?.loyalty.paws || 0, locale)}</h2>
                  {/* Allemand : « Niveau Or » d’un bloc (« Stufe Gold »), le mot « Or » seul étant ambigu. */}
                  <p className="mt-1 text-sm text-gray-600">{de ? `Niveau ${tierName}` : <>Niveau {tierName}</>}</p>
                </div>
                <div className="rounded-md bg-white px-3 py-2 text-sm font-bold text-orange-700 shadow-sm">
                  {isSubscribed ? "Premium actif" : "Gratuit"}
                </div>
              </div>

              <div className="mt-5">
                <div className="mb-2 flex justify-between text-xs font-bold text-gray-600">
                  <span>{data?.loyalty.nextReward ? "Prochaine récompense" : "Toutes les récompenses atteintes"}</span>
                  {/* Allemand : espace insécable avant « % » (« 12 % »). */}
                  <span>{data?.loyalty.nextRewardProgress || 100}{de ? "\u00a0%" : "%"}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-orange-100">
                  <div
                    className="h-full rounded-full bg-orange-600"
                    style={{ width: `${data?.loyalty.nextRewardProgress || 100}%` }}
                  />
                </div>
                <p className="mt-2 text-sm text-gray-600">
                  {data?.loyalty.nextReward
                    ? de
                      ? <><Keep>{formatPawCount(data.loyalty.pawsToNextReward, locale)}</Keep> {pawsLabel(data.loyalty.pawsToNextReward, locale, "Pattes avant")} {data.loyalty.nextReward.label}.</>
                      : `${formatPawCount(data.loyalty.pawsToNextReward, locale)} Pattes avant ${data.loyalty.nextReward.label}.`
                    : "Vous avez atteint le dernier palier fidélité."}
                </p>
              </div>
            </div>

            <div className="grid divide-y divide-orange-200/70 bg-white/70 sm:grid-cols-2 sm:divide-x sm:divide-y-0">
              <div className="p-5">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-md bg-gray-950 text-white">
                  <ShieldCheck className="h-5 w-5" />
                </div>
                <p className="font-bold text-gray-950">Premium</p>
                <p className="mt-1 text-sm text-gray-600">
                  {isSubscribed ? "-10 % jusqu’à 20 € et Pattes doublées sur vos réservations." : "Passez à -10 % jusqu’à 20 € et doublez vos Pattes."}
                </p>
                <Link href={isSubscribed ? "/profile#subscription" : "/subscriptions"} className="mt-4 inline-flex items-center gap-2 text-sm font-bold text-orange-700 hover:text-orange-900">
                  {isSubscribed ? "Gérer Premium" : "Découvrir"}
                  <ArrowRight className="h-4 w-4" />
                </Link>
              </div>
              <div className="p-5">
                <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-md bg-orange-100 text-orange-700">
                  <Sparkles className="h-5 w-5" />
                </div>
                <p className="font-bold text-gray-950">Avantage immédiat</p>
                <p className="mt-1 text-sm text-gray-600">
                  {de
                    ? nextBooking
                      ? <>Sur votre prochaine réservation, Premium économiserait <Keep>{formatCurrency(premiumSavings, locale)}</Keep> et rapporterait <Keep>{formatPawCount(premiumPaws, locale)}</Keep> Pattes.</>
                      : <>Exemple à <Keep>{formatCurrency(premiumReferenceAmount, locale)}</Keep> : <Keep>{formatCurrency(premiumSavings, locale)}</Keep> économisés et <Keep>{formatPawCount(premiumPaws, locale)}</Keep> Pattes.</>
                    : nextBooking
                      ? `Sur votre prochaine réservation, Premium économiserait ${formatCurrency(premiumSavings, locale)} et rapporterait ${formatPawCount(premiumPaws, locale)} Pattes.`
                      : `Exemple à ${formatCurrency(premiumReferenceAmount, locale)} : ${formatCurrency(premiumSavings, locale)} économisés et ${formatPawCount(premiumPaws, locale)} Pattes.`}
                </p>
              </div>
            </div>
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="rounded-lg border border-gray-200 bg-white p-5 shadow-sm lg:col-span-7"
          >
            <div className="mb-4 flex items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-extrabold text-gray-950">Réservations à venir</h2>
                <p className="text-sm text-gray-600">Demandes en attente, confirmées ou en cours uniquement.</p>
              </div>
              <Link href="/booking" aria-label="Ajouter une réservation" className="rounded-md border border-gray-200 p-2 text-gray-700 hover:border-orange-200 hover:text-orange-700">
                <CalendarPlus className="h-5 w-5" />
              </Link>
            </div>

            {data?.upcomingBookings.length === 0 ? (
              <EmptyState />
            ) : (
              <div className="space-y-3">
                {data?.upcomingBookings.slice(0, 5).map((booking) => (
                  <BookingRow key={booking.id} booking={booking} />
                ))}
              </div>
            )}
          </motion.div>

          <motion.div
            initial={{ opacity: 0, y: 18 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.15 }}
            className="grid gap-4 lg:col-span-5"
          >
            <ActionCard
              title="Mes animaux"
              description="Profils, santé, habitudes et informations utiles."
              href="/pets"
              icon={Heart}
            />
            <ActionCard
              title="Profil & fidélité"
              description="Pattes, Premium, informations client et factures."
              href="/profile"
              icon={Settings}
            />
            <ActionCard
              title="Historique"
              description={de
                // Allemand : pluriel pour 0 et à partir de 2 (« 0 abgeschlossene Betreuungen »).
                ? <><Keep>{completed}</Keep> {completed === 1 ? "prestation terminée." : "prestations terminées."}</>
                : `${completed} prestation${completed > 1 ? "s" : ""} terminée${completed > 1 ? "s" : ""}.`}
              href="/history"
              icon={History}
              tone="orange"
            />
            {referralEnabled && (
              <div data-no-translate>
                <ActionCard
                  title={getReferralText(locale, "title")}
                  description={getReferralText(locale, "subtitle")}
                  href="/dashboard/parrainage"
                  icon={Gift}
                />
              </div>
            )}
          </motion.div>
        </section>
      </main>
    </div>
  );
}

function StatusPill({ status }: { status: string }) {
  const meta = getStatusMeta(status);
  const Icon = meta.icon;

  return (
    <span className={`inline-flex items-center gap-2 rounded-full px-3 py-1.5 text-sm font-bold ${meta.className}`}>
      <Icon className="h-4 w-4" />
      {meta.label}
    </span>
  );
}

function MetricCard({
  label,
  value,
  icon: Icon,
  tone = "gray",
}: {
  label: string;
  value: string | number;
  icon: typeof CalendarDays;
  tone?: "gray" | "amber" | "green";
}) {
  const toneClasses = {
    gray: "bg-gray-50 text-gray-700",
    amber: "bg-amber-50 text-amber-800",
    green: "bg-emerald-50 text-emerald-800",
  }[tone];

  return (
    <div className={`rounded-lg p-4 ${toneClasses}`}>
      <Icon className="mb-3 h-5 w-5" />
      <p className="text-2xl font-extrabold">{value}</p>
      <p className="mt-1 text-xs font-bold uppercase tracking-wide opacity-75">{label}</p>
    </div>
  );
}

function BookingRow({ booking }: { booking: DashboardBooking }) {
  const { locale } = useLanguage();
  const pets = getBookingPets(booking);
  const imageUrl = pets[0]?.imageUrl;
  const start = formatDate(booking.startDate, locale);
  const end = formatDate(booking.endDate, locale);
  // Allemand : « 18.–21. Dez. », « 28. Dez. – 2. Jan. ».
  const dates = locale === "de"
    ? formatGermanDateRange(booking.startDate, booking.endDate, false)
    : `${start}${start !== end ? ` - ${end}` : ""}`;

  return (
    <div className="flex items-center gap-4 rounded-lg border border-gray-100 bg-gray-50 p-4">
      <div className="relative flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-md bg-white text-gray-500 shadow-sm">
        {imageUrl ? (
          <Image src={imageUrl} alt="" fill sizes="48px" className="object-cover" />
        ) : (
          <PawPrint className="h-5 w-5" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div className="min-w-0">
            <p className="truncate font-bold text-gray-950"><PetNames booking={booking} /></p>
            <p className="text-sm text-gray-600">
              {getServiceLabel(booking.serviceType)} · <Keep>{dates}</Keep>
            </p>
          </div>
          {booking.balance?.state === "PAYABLE" ? (
            <div className="flex flex-wrap items-center gap-2">
              <Link href={`/dashboard/bookings/${booking.id}/pay`} className="rounded-md bg-red-700 px-3 py-1.5 text-sm font-bold text-white hover:bg-red-800">
                Régler le solde
              </Link>
              <StatusPill status={booking.status} />
            </div>
          ) : (
            <StatusPill status={booking.status} />
          )}
        </div>
      </div>
    </div>
  );
}

function EmptyState() {
  return (
    <div className="rounded-lg border border-dashed border-gray-200 bg-gray-50 p-8 text-center">
      <PawPrint className="mx-auto h-10 w-10 text-gray-300" />
      <p className="mt-3 font-bold text-gray-800">Aucune réservation active</p>
      <p className="mt-1 text-sm text-gray-500">Les réservations terminées ou annulées restent dans l&apos;historique.</p>
      <Link href="/booking" className="mt-4 inline-flex min-h-11 items-center justify-center rounded-md bg-gray-950 px-4 py-2 text-sm font-bold text-white hover:bg-orange-800">
        Créer une réservation
      </Link>
    </div>
  );
}

function ActionCard({
  title,
  description,
  href,
  icon: Icon,
  tone = "white",
}: {
  title: string;
  description: React.ReactNode;
  href: string;
  icon: typeof Heart;
  tone?: "white" | "orange";
}) {
  const className = tone === "orange"
    ? "border-orange-100 bg-orange-50 hover:border-orange-200"
    : "border-gray-200 bg-white hover:border-orange-200";

  return (
    <Link
      href={href}
      className={`flex min-h-[112px] items-center justify-between gap-4 rounded-lg border p-5 shadow-sm transition ${className}`}
    >
      <div className="flex items-center gap-4">
        <span className="flex h-12 w-12 items-center justify-center rounded-md bg-white text-orange-700 shadow-sm">
          <Icon className="h-6 w-6" />
        </span>
        <span>
          <span className="block text-lg font-extrabold text-gray-950">{title}</span>
          <span className="mt-1 block text-sm text-gray-600">{description}</span>
        </span>
      </div>
      <ArrowRight className="h-5 w-5 text-gray-500" />
    </Link>
  );
}
