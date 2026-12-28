import { NextRequest, NextResponse } from "next/server";
import { Prisma } from "@prisma/client";
import { auth } from "@/lib/auth";
import { prisma } from "@/lib/db/prisma";
import { sweepHoursProposals } from "@/lib/day-care-hours-gap";
import { z } from "zod";
import { distributedRateLimit } from "@/lib/rate-limit";
import { buildSpecialRequests, extractServiceDetails, stripServiceDetails } from "@/lib/booking-details";
import { getFirstBookingOfferFinalAmount, resolveBookingTotal } from "@/lib/booking-discounts";
import { getFirstBookingEligibility } from "@/lib/first-booking-offer";
import { getBookingExtraNightDiscount, isExtraNightEnabled } from "@/lib/extra-night";
import {
  assessIsolatedNightInDb,
} from "@/lib/nuit-isolee-server";
import { hasIsolatedNightChanged, isIsolatedNightEnabled, ISOLATED_NIGHT_CHANGED_CODE } from "@/lib/nuit-isolee";
import { getIsolatedNightText } from "@/lib/nuit-isolee-texts";
import { getReferralFinalAmount, isReferralEnabled } from "@/lib/parrainage";
import { getRefereeOffer, linkReferralBooking } from "@/lib/parrainage-server";
import { checkResidentCommune, getResidentFinalAmount, isResidentOfferEnabled, isResidentOfferService } from "@/lib/residents";
import { getResidentOfferUsageForUser } from "@/lib/residents-server";
import { isLatePickupEnabled, isLatePickupService, LATE_PICKUP_CONSENT_REQUIRED_CODE } from "@/lib/retard-reprise";
import { LATE_PICKUP_TEXTS } from "@/lib/retard-reprise-texts";
import { getReturnCodeFloorNote, isReturnCodeEnabled, RETURN_CODE_LOST_CODE } from "@/lib/code-retour";
import { quoteReturnCodeForUser } from "@/lib/code-retour-server";
import { getReturnCodeText } from "@/lib/code-retour-texts";
import { getStoredPricingSummary } from "@/lib/booking-pricing-summary";
import { parisAppointment } from "@/lib/booking-dates";
import { calculateBookingPrice, calculateSameDayDurationMinutes, getIsolatedNightDiscount, isValidDayCareSchedule, MAX_VISIT_DURATION_MINUTES } from "@/lib/pricing";
import { calculateCouponDiscount, getCouponRefusal } from "@/lib/coupon-pricing";
import { hasExpectedTotalChanged, PRICE_CHANGED_CODE, type CouponReasonCode, type CouponRefusal } from "@/lib/coupon-codes";
import { getServicePetLimitError, isHourlyServiceType, isOvernightServiceType, SERVICE_TYPES } from "@/lib/services";
import {
  getAvailabilityRequest,
  getDateKeysInRange,
  getHourlyBookingConflicts,
  parseUTCDate,
} from "@/lib/booking-availability";
import { findUnavailableDatesInDb } from "@/lib/booking-availability-server";
import { getPetProfileCompletion, isPetBirthDateVerified } from "@/lib/pets";
import { getBalanceAmountDue, getBalancePaymentStateFor } from "@/lib/payment-plan";
import { formatBookingPrice, formatEuroAmount } from "@/lib/booking-locale-format";

// Textes français d'avant les codes, gardés en repli pour la page.
const COUPON_REFUSAL_TEXT: Record<Exclude<CouponReasonCode, "COUPON_COMMON_DATES_REQUIRED">, (min?: number) => string> = {
  COUPON_INVALID: () => "Code promo invalide",
  COUPON_INACTIVE: () => "Ce code promo n'est plus actif",
  COUPON_NOT_YET_VALID: () => "Ce code promo n'est pas encore valide",
  COUPON_EXPIRED: () => "Ce code promo a expiré",
  COUPON_MAX_USES: () => "Ce code promo a atteint sa limite d'utilisation",
  COUPON_MIN_AMOUNT: (min) => `Montant minimum de ${formatBookingPrice(min ?? 0, "fr")}\u00a0€ requis`,
  COUPON_ACCOUNT_RESTRICTED: () => "Ce code promo n'est pas valide pour votre compte",
  COUPON_SERVICE_NOT_APPLICABLE: () => "Ce code promo n'est pas valide pour ce service",
};

class CouponRefusalError extends Error {
  constructor(readonly refusal: CouponRefusal) {
    super(COUPON_REFUSAL_TEXT[refusal.reasonCode as keyof typeof COUPON_REFUSAL_TEXT](refusal.reasonParams?.min));
  }
}

function sameBookingPets(
  existingPets: Array<{ id: string }>,
  legacyPetId: string | null,
  requestedPetIds: string[]
) {
  const existingIds = existingPets.length > 0
    ? existingPets.map((pet) => pet.id)
    : (legacyPetId ? [legacyPetId] : []);

  if (existingIds.length !== requestedPetIds.length) return false;

  const existingKey = [...existingIds].sort().join("|");
  const requestedKey = [...requestedPetIds].sort().join("|");
  return existingKey === requestedKey;
}

const visitSlotSchema = z.object({
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date de passage invalide"),
  startTime: z.string().regex(/^\d{2}:\d{2}$/, "Heure de passage invalide"),
  duration: z.number().int().refine((duration) => [30, 60, 90, MAX_VISIT_DURATION_MINUTES].includes(duration), {
    message: "La durée doit être de 30 min, 1h, 1h30 ou 2h maximum",
  }),
});

// Schéma de validation pour la création de réservation
const createBookingSchema = z.object({
  petIds: z.array(z.string()).min(1, "Au moins un animal est requis"),
  pricingPetIds: z.array(z.string()).min(1).optional(),
  startDate: z.string().min(1, "La date de début est requise"),
  endDate: z.string().min(1, "La date de fin est requise"),
  startTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Heure de début invalide").optional(),
  endTime: z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Heure de fin invalide").optional(),
  serviceType: z.enum(SERVICE_TYPES),
  // Conservés temporairement pour les anciens clients, mais jamais utilisés côté serveur.
  totalPrice: z.number().nonnegative().optional(),
  expectedLastMinuteFee: z.number().nonnegative().optional(),
  // Offre 1re réservation affichée par le navigateur : seulement comparée à
  // l'éligibilité calculée ici, jamais utilisée pour le prix.
  expectFirstBookingOffer: z.boolean().optional(),
  // Total affiché par la page : seulement comparé au total calculé ici.
  expectedTotal: z.number().nonnegative().optional(),
  // Nuit supplémentaire cochée dans le tunnel : dates déjà prolongées.
  extraNight: z.enum(["BEFORE", "AFTER"]).optional(),
  // Nuit isolée : le navigateur affichait la remise. Le serveur décide seul.
  expectIsolatedNight: z.boolean().optional(),
  // Offre résidents : adresse de résidence déclarée. Commune et usage unique
  // sont vérifiés ici ; rien n'est consommé avant l'autorisation du paiement.
  residentAddress: z.string().trim().min(1).max(300).optional(),
  // Code de retour saisi : bénéficiaire, code et crédit vérifiés ici ; rien
  // n'est consommé avant l'autorisation du paiement ou l'acceptation.
  returnCode: z.string().trim().min(1).max(40).optional(),
  // Retard à la reprise : case cochée (l'accord lui-même est enregistré au paiement).
  latePickupAccepted: z.boolean().optional(),
  depositAmount: z.number().nonnegative().optional(),
  notes: z.string().optional(),
  promoCode: z.string().optional(),
  paymentMethod: z.enum(["PAYPAL", "WERO", "BANK_TRANSFER"]).optional(),
  serviceDetails: z.object({
    visitSlots: z.array(visitSlotSchema).optional(),
    serviceAddress: z.string().trim().min(8).max(300).optional(),
  }).optional(),
});

export async function POST(request: NextRequest) {
  try {
    // Vérifier l'authentification
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Vous devez être connecté pour créer une réservation" },
        { status: 401 }
      );
    }

    // Rate limiting : 10 réservations par user par heure
    const { success: rateLimitOk } = await distributedRateLimit(`booking:${session.user.id}`, { maxRequests: 10, windowSeconds: 3600 });
    if (!rateLimitOk) {
      return NextResponse.json(
        { error: "Trop de réservations. Réessayez plus tard." },
        { status: 429 }
      );
    }

    // Parser et valider les données
    const body = await request.json();
    
    // Support backward compatibility if frontend sends single petId
    if (body.petId && !body.petIds) {
      body.petIds = [body.petId];
    }

    const validatedData = createBookingSchema.parse(body);
    if (isLatePickupEnabled() && isLatePickupService(validatedData.serviceType) && !validatedData.latePickupAccepted) {
      return NextResponse.json(
        { error: LATE_PICKUP_TEXTS.fr.consentError, code: LATE_PICKUP_CONSENT_REQUIRED_CODE },
        { status: 400 }
      );
    }

    const {
      petIds,
      pricingPetIds,
      startDate,
      endDate,
      startTime,
      endTime,
      serviceType,
      notes,
      promoCode,
      paymentMethod,
      serviceDetails,
    } = validatedData;

    const isHourlyService = isHourlyServiceType(serviceType);
    const visitSlots = serviceDetails?.visitSlots || [];
    const pricingContextIds = pricingPetIds || petIds;

    // Les animaux du contexte tarifaire sont gardés ensemble : la limite porte sur leur total.
    const petLimitError = getServicePetLimitError(serviceType, new Set([...petIds, ...pricingContextIds]).size);
    if (petLimitError) {
      return NextResponse.json({ error: petLimitError }, { status: 400 });
    }

    // Convertir les dates en UTC pour éviter les problèmes de fuseau horaire
    const start = parseUTCDate(startDate);
    const end = parseUTCDate(endDate);

    // Vérifier que la période est cohérente. La garderie et la garde à domicile
    // répètent les mêmes horaires de journée sur chaque date de la plage.
    if (isOvernightServiceType(serviceType) ? end <= start : end < start) {
      return NextResponse.json(
        { error: isOvernightServiceType(serviceType) ? "La date de fin doit être après la date de début" : "La date de fin ne peut pas être avant la date de début" },
        { status: 400 }
      );
    }

    if (
      serviceType === "DAY_CARE"
      && !isValidDayCareSchedule({ startDate, endDate, startTime, endTime })
    ) {
      return NextResponse.json(
        { error: "La garderie doit se terminer le même jour, avec une heure de fin après l’heure de début" },
        { status: 400 }
      );
    }

    if (
      serviceType === "HOUSE_SITTING"
      && calculateSameDayDurationMinutes({ startTime, endTime }) <= 0
    ) {
      return NextResponse.json(
        { error: "La garde à domicile doit commencer et se terminer le même jour, avec une heure de fin après l’heure de début. Les nuitées ne sont pas proposées." },
        { status: 400 }
      );
    }

    if (isHourlyService && visitSlots.length === 0) {
      return NextResponse.json(
        { error: "Ajoutez au moins un passage avec une date, une heure et une durée" },
        { status: 400 }
      );
    }

    if (isHourlyService && !serviceDetails?.serviceAddress) {
      return NextResponse.json(
        { error: "Indiquez l'adresse complète où la prestation doit avoir lieu" },
        { status: 400 }
      );
    }

    const selectedDateKeys = isHourlyService
      ? [...new Set(visitSlots.map((slot) => slot.date))].sort()
      : getDateKeysInRange(start, end);

    const todayInParis = new Intl.DateTimeFormat("en-CA", {
      timeZone: "Europe/Paris",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(new Date());
    if (selectedDateKeys.some((dateKey) => dateKey < todayInParis)) {
      return NextResponse.json({ error: "Une réservation ne peut pas commencer dans le passé" }, { status: 400 });
    }

    if (isHourlyService && selectedDateKeys.some((dateKey) => {
      const slotDate = parseUTCDate(dateKey);
      return slotDate < start || slotDate > end;
    })) {
      return NextResponse.json(
        { error: "Certains passages sont en dehors de la période demandée" },
        { status: 400 }
      );
    }

    // Vérifier que TOUS les animaux appartiennent bien à l'utilisateur
    const contextPetsFromDb = await prisma.pet.findMany({
      where: {
        id: { in: pricingContextIds },
        ownerId: session.user.id,
      },
    });

    if (contextPetsFromDb.length !== pricingContextIds.length || petIds.some((id) => !pricingContextIds.includes(id))) {
      return NextResponse.json(
        { error: "Certains animaux n'existent pas ou ne vous appartiennent pas" },
        { status: 404 }
      );
    }

    const incompletePets = contextPetsFromDb
      .map((pet) => ({ pet, completion: getPetProfileCompletion(pet) }))
      .filter(({ completion }) => !completion.isComplete);

    if (incompletePets.length > 0) {
      const details = incompletePets
        .map(({ pet, completion }) => `${pet.name} (${completion.missingFields.map((field) => field.label).join(", ")})`)
        .join(" ; ");
      return NextResponse.json(
        {
          error: `Complétez le profil à 100 % avant de réserver : ${details}.`,
          code: "PET_PROFILE_INCOMPLETE",
        },
        { status: 409 }
      );
    }

    const unverifiedPetNames = contextPetsFromDb
      .filter((pet) => !isPetBirthDateVerified(pet))
      .map((pet) => pet.name);
    if (unverifiedPetNames.length > 0) {
      console.warn("[bookings] creation refused: unverified pet", {
        userId: session.user.id,
        petIds: contextPetsFromDb
          .filter((pet) => !isPetBirthDateVerified(pet))
          .map((pet) => pet.id),
      });
      return NextResponse.json(
        {
          error: `Réservation impossible : la date de naissance doit être validée par l'équipe pour ${unverifiedPetNames.join(", ")}. Vous recevrez un e-mail dès que vous pourrez réserver.`,
          code: "PET_BIRTH_DATE_UNVERIFIED",
        },
        { status: 409 }
      );
    }

    const pricingContextPets = pricingContextIds
      .map((id) => contextPetsFromDb.find((pet) => pet.id === id))
      .filter((pet) => pet !== undefined);
    const pets = petIds
      .map((id) => pricingContextPets.find((pet) => pet.id === id))
      .filter((pet) => pet !== undefined);

    if (serviceType === "DOG_WALKING" && pets.some((pet) => pet.species === "CAT")) {
      return NextResponse.json(
        { error: "La promenade chat n'est pas proposée par défaut. Contactez-nous pour une demande spécifique." },
        { status: 400 }
      );
    }

    const requestedAt = new Date();
    const appointments = isHourlyService
      ? visitSlots.map(slot => parisAppointment(slot.date, slot.startTime))
      : [parisAppointment(startDate, startTime)];
    if (appointments.some(date => !date || date <= requestedAt)) {
      return NextResponse.json({ error: "Choisissez une date et une heure de début futures (heure de Paris)." }, { status: 400 });
    }
    const priceResult = calculateBookingPrice({
      serviceType,
      pets,
      pricingContextPets,
      startDate,
      endDate,
      startTime,
      endTime,
      visitSlots,
      requestedAt,
    });

    if ((validatedData.expectedLastMinuteFee ?? 0) !== priceResult.lastMinuteFee) {
      return NextResponse.json({ error: "Le délai avant la prestation a changé. Vérifiez le supplément de dernière minute de 10 € dans le récapitulatif, puis validez à nouveau." }, { status: 409 });
    }

    if (priceResult.total <= 0) {
      return NextResponse.json({ error: "Le tarif de cette réservation est invalide" }, { status: 400 });
    }

    // Nuit supplémentaire : remise de la nuit en candidat du non-cumul,
    // recalculée ici. Réglage coupé ou choix non recevable : refus, rien n'est créé.
    const extraNightDiscount = validatedData.extraNight
      ? getBookingExtraNightDiscount({
          enabled: isExtraNightEnabled(),
          side: validatedData.extraNight,
          serviceType,
          pets: pricingContextPets,
          startDate,
          endDate,
          startTime,
          endTime,
          extendedQuantity: priceResult.quantity,
          requestedAt,
        })
      : null;
    if (validatedData.extraNight && extraNightDiscount === null) {
      return NextResponse.json(
        {
          error: "La nuit supplémentaire n’est pas disponible pour cette demande. Retirez-la, puis validez de nouveau.",
          code: "EXTRA_NIGHT_UNAVAILABLE",
        },
        { status: 400 }
      );
    }

    // Nuit isolée : éligibilité lue dans le calendrier réel (nuits voisines),
    // jamais fournie par le navigateur.
    const isolatedNight = await assessIsolatedNightInDb(prisma, {
      enabled: isIsolatedNightEnabled(),
      serviceType,
      pets: pets.map((pet) => ({ id: pet.id, species: pet.species })),
      startDate,
      endDate,
      startTime,
      quantity: priceResult.quantity,
      now: requestedAt,
    });
    const isolatedNightDiscount = isolatedNight.eligible ? isolatedNight.discount : null;

    // Les remises de grille (long séjour, offres), les coupons et Premium ne se cumulent pas.
    // Toutes les options sont comparées au même prix avant remises de toute la réservation
    // et la plus avantageuse est retenue.
    const priceBeforeDiscounts = priceResult.priceBeforeDiscounts;
    let couponCandidate: {
      code: string;
      discountType: "PERCENTAGE" | "FIXED_AMOUNT" | "CUSTOM_TOTAL";
      finalAmount: number;
    } | null = null;
    if (promoCode) {
      if (pricingContextIds.length !== petIds.length) {
        return NextResponse.json(
          {
            error: "Les codes promo nécessitent des dates communes à tous les animaux",
            reasonCode: "COUPON_COMMON_DATES_REQUIRED" satisfies CouponReasonCode,
          },
          { status: 400 }
        );
      }

      const coupon = await prisma.coupon.findUnique({
        where: { code: promoCode.toUpperCase() },
      });
      const refusal = getCouponRefusal(coupon, {
        now: new Date(),
        userEmail: session.user.email || "",
        priceBeforeDiscounts,
        serviceType,
      });
      if (refusal || !coupon) throw new CouponRefusalError(refusal ?? { reasonCode: "COUPON_INVALID" });

      couponCandidate = {
        code: coupon.code,
        discountType: coupon.discountType,
        finalAmount: calculateCouponDiscount({
          totalAmount: priceBeforeDiscounts,
          discountType: coupon.discountType,
          discountValue: coupon.discountValue,
          quantity: priceResult.quantity,
        }).finalAmount,
      };
    }

    const activePremium = await prisma.userSubscription.findUnique({
      where: { userId: session.user.id },
      select: { status: true },
    });
    const isPremium = activePremium?.status === "ACTIVE";
    // Offre 1re réservation : éligibilité décidée ici uniquement (compte, e-mail
    // vérifié, aucune réservation consommante), en concurrence avec le reste.
    const firstBooking = await getFirstBookingEligibility({ userId: session.user.id, serviceType, requestedAt });
    // Parrainage : avantage du filleul décidé ici uniquement (code rattaché,
    // avantage non échu, première garde, seuil hors options et suppléments).
    // Réglage coupé : aucune requête, aucun candidat.
    const referralOffer = isReferralEnabled() ? await getRefereeOffer(session.user.id, requestedAt) : null;
    const referralFinalAmount = getReferralFinalAmount({ active: referralOffer?.active === true, price: priceResult });
    // Offre résidents : commune lue dans l'adresse déclarée (sans justificatif),
    // usage unique par e-mail normalisé. Réglage coupé ou adresse absente :
    // aucune requête, aucun candidat.
    const residentCommune = isResidentOfferEnabled() && validatedData.residentAddress && isResidentOfferService(serviceType)
      ? checkResidentCommune(validatedData.residentAddress)
      : null;
    const residentUsage = residentCommune === "MATCH" ? await getResidentOfferUsageForUser(session.user.id) : null;
    const residentFinalAmount = getResidentFinalAmount({
      enabled: residentCommune !== null,
      serviceType,
      commune: residentCommune,
      available: residentUsage === "AVAILABLE",
      price: priceResult,
    });
    // Code de retour : bénéficiaire identifié ici (compte connecté), une nuit
    // d'hébergement, un seul animal. Réglage coupé ou code absent : aucune
    // requête, aucun candidat. Refus : rien n'est créé, message sans détail (C3).
    const returnCodeQuote = isReturnCodeEnabled() && validatedData.returnCode
      ? await quoteReturnCodeForUser({
          userId: session.user.id,
          code: validatedData.returnCode,
          now: requestedAt,
          serviceType,
          pets,
          price: priceResult,
        })
      : null;
    if (returnCodeQuote && !returnCodeQuote.ok) {
      console.info("[code de retour] refusé :", returnCodeQuote.reason);
      return NextResponse.json(
        { error: getReturnCodeText("fr", "c3"), code: RETURN_CODE_LOST_CODE },
        { status: 409 }
      );
    }
    const returnCodePlan = returnCodeQuote?.ok ? returnCodeQuote.plan : null;
    const resolveWithFirstBooking = (eligible: boolean, isolatedDiscount: number | null = isolatedNightDiscount) => resolveBookingTotal({
      price: priceResult,
      firstBookingFinalAmount: getFirstBookingOfferFinalAmount({ serviceType, priceBeforeDiscounts, eligible }),
      coupon: couponCandidate,
      isPremium,
      extraNightDiscount,
      isolatedNightDiscount: isolatedDiscount,
      referralFinalAmount,
      residentFinalAmount,
      returnCode: returnCodeQuote?.ok ? returnCodeQuote.candidate : null,
    });
    const { selected: selectedDiscount, finalTotal, storedDiscount } = resolveWithFirstBooking(firstBooking.eligible);

    // Le navigateur a affiché un autre total (droit perdu ou acquis entre-temps) :
    // le client revalide le nouveau prix avant toute création.
    const browserExpectsFirstBooking = validatedData.expectFirstBookingOffer === true;
    if (
      browserExpectsFirstBooking !== firstBooking.eligible
      && resolveWithFirstBooking(browserExpectsFirstBooking).finalTotal !== finalTotal
    ) {
      return NextResponse.json(
        {
          error: firstBooking.eligible
            ? "L’offre 1re réservation s’applique à votre demande, le total a donc changé. Vérifiez le nouveau prix dans le récapitulatif, puis validez de nouveau."
            : "L’offre 1re réservation ne s’applique plus à votre compte, le total a donc changé. Vérifiez le nouveau prix dans le récapitulatif, puis validez de nouveau.",
          code: "FIRST_BOOKING_OFFER_CHANGED",
          firstBookingEligible: firstBooking.eligible,
        },
        { status: 409 }
      );
    }
    // Nuit isolée : le navigateur affichait la remise, une nuit voisine s'est
    // libérée depuis. Rien n'est créé : nouveau total, nouvel accord (I3).
    if (
      pets.length === 1
      && hasIsolatedNightChanged({
        browserExpects: validatedData.expectIsolatedNight === true,
        eligible: isolatedNight.eligible,
        totalWith: resolveWithFirstBooking(firstBooking.eligible, getIsolatedNightDiscount(pets[0].species)).finalTotal,
        totalWithout: finalTotal,
      })
    ) {
      return NextResponse.json(
        {
          error: getIsolatedNightText("fr", "i3"),
          code: ISOLATED_NIGHT_CHANGED_CODE,
          newTotal: finalTotal,
        },
        { status: 409 }
      );
    }
    // Total affiché par la page (dernière minute comprise) : un écart de plus
    // de 0,01 € avec le total enregistré refuse la demande. Absent (onglet
    // ouvert avant ce contrôle) : pas de contrôle.
    if (
      validatedData.expectedTotal !== undefined
      && hasExpectedTotalChanged(validatedData.expectedTotal, finalTotal)
    ) {
      return NextResponse.json(
        {
          code: PRICE_CHANGED_CODE,
          newTotal: finalTotal,
          error: `Le prix a changé : le total est maintenant de ${formatEuroAmount(finalTotal, "fr")}.`,
        },
        { status: 409 }
      );
    }
    const premiumDiscount = selectedDiscount.premiumDiscount;

    // Conserver le détail des réductions au moment où le prix est calculé.
    // Cette trace sert à présenter les remises sur les factures des nouvelles réservations,
    // même si la grille tarifaire évolue avant l'encaissement.
    const totalDiscountAmount = Math.max(
      0,
      Math.round((priceBeforeDiscounts - selectedDiscount.finalAmount) * 100) / 100
    );
    const invoicePricingNote = totalDiscountAmount > 0
      ? `Détail facturation: prix avant remises ${(priceBeforeDiscounts + priceResult.lastMinuteFee).toFixed(2)} EUR ; remises -${totalDiscountAmount.toFixed(2)} EUR ; prix net ${finalTotal.toFixed(2)} EUR`
      : `Détail facturation: prix net ${finalTotal.toFixed(2)} EUR`;

    const bookingSpecialRequests = buildSpecialRequests(notes, serviceDetails);
    // Texte du client recopié dans la note : sur une seule ligne, les mentions
    // relues ensuite sont toujours en début de ligne.
    const residentAddressNote = validatedData.residentAddress?.replace(/\s+/g, " ");
    const bookingNotes = [
      paymentMethod ? `Mode de paiement: ${paymentMethod}` : null,
      selectedDiscount.appliedCouponCode ? `Code promo: ${selectedDiscount.appliedCouponCode}` : null,
      isPremium ? "Premium actif: Pattes doublées" : null,
      premiumDiscount ? `Avantage Premium: -${premiumDiscount.discountAmount}€` : null,
      validatedData.extraNight === "BEFORE" ? "Nuit supplémentaire : avant la garde" : null,
      validatedData.extraNight === "AFTER" ? "Nuit supplémentaire : après la garde" : null,
      selectedDiscount.source === "ISOLATED_NIGHT" ? "Nuit isolée: -15 % sur cette nuit" : null,
      selectedDiscount.source === "REFERRAL" ? `Parrainage: -${selectedDiscount.discountAmount}€` : null,
      selectedDiscount.source === "RESIDENT" ? `Offre résidents Bussy-Saint-Georges: -${selectedDiscount.discountAmount}€ (commune déclarée par le client, essai, sans justificatif) ; adresse: ${residentAddressNote}` : null,
      selectedDiscount.source === "RETURN_CODE" && returnCodePlan
        ? `Code Bon retour ${returnCodePlan.code}: -${(returnCodePlan.codeDiscountCents / 100).toFixed(2)}€ sur une nuit${selectedDiscount.returnCodeCreditUsedCents > 0 ? ` ; crédit parrainage utilisé -${(selectedDiscount.returnCodeCreditUsedCents / 100).toFixed(2)}€, reste ${(returnCodePlan.creditRemainingCents / 100).toFixed(2)}€` : ""}`
        : null,
      selectedDiscount.source === "RETURN_CODE" && returnCodePlan ? getReturnCodeFloorNote(returnCodePlan) : null,
      invoicePricingNote + (priceResult.lastMinuteFee > 0 ? " ; supplément réservation de dernière minute 10.00 EUR inclus, après remises" : ""),
    ].filter(Boolean).join("\n") || null;

    // Calcul du code de retour enregistré sur la demande, relu au paiement et
    // à l'acceptation. Réglage coupé : colonne non touchée.
    const returnCodeData = isReturnCodeEnabled()
      ? { returnCodePlan: selectedDiscount.source === "RETURN_CODE" && returnCodePlan ? returnCodePlan : Prisma.DbNull }
      : {};

    const pendingDuplicateCandidates = await prisma.booking.findMany({
      where: {
        clientId: session.user.id,
        status: "PENDING",
        serviceType,
        startDate: start,
        endDate: end,
        startTime: startTime || null,
        endTime: endTime || null,
        notes: bookingNotes,
        specialRequests: bookingSpecialRequests,
      },
      include: {
        pets: { select: { id: true, name: true, breed: true } },
        pet: { select: { id: true } },
        payment: { select: { status: true, stripePaymentId: true } },
        client: { select: { name: true, email: true } },
      },
      orderBy: { createdAt: "desc" },
    });

    const exactPendingDuplicates = pendingDuplicateCandidates.filter((booking) =>
      sameBookingPets(booking.pets, booking.petId, petIds)
    );

    const duplicateWithStripePayment = exactPendingDuplicates.find((booking) =>
      Boolean(booking.payment?.stripePaymentId) || booking.payment?.status === "SUCCEEDED"
    );

    if (duplicateWithStripePayment) {
      return NextResponse.json(
        {
          error: "Une réservation identique est déjà en attente. Retrouvez-la dans votre dashboard ou contactez-nous si vous souhaitez la modifier.",
        },
        { status: 409 }
      );
    }

    const reusableDuplicate = exactPendingDuplicates[0];
    if (reusableDuplicate) {
      const booking = await prisma.booking.update({
        where: { id: reusableDuplicate.id },
        data: {
          totalPrice: finalTotal,
          depositAmount: finalTotal,
          ...storedDiscount,
          ...returnCodeData,
        },
        include: {
          pets: { select: { name: true, breed: true } },
          client: { select: { name: true, email: true } },
        },
      });
      if (referralOffer?.active && referralFinalAmount !== null) await linkReferralBooking(referralOffer.referralId, booking.id);

      return NextResponse.json({
        success: true,
        reusedExistingBooking: true,
        booking: {
          id: booking.id,
          startDate: booking.startDate.toISOString(),
          endDate: booking.endDate.toISOString(),
          serviceType: booking.serviceType,
          status: booking.status,
          totalPrice: booking.totalPrice,
          depositAmount: booking.depositAmount,
          serviceDetails: extractServiceDetails(booking.specialRequests),
          specialRequests: stripServiceDetails(booking.specialRequests),
          pets: booking.pets,
          client: booking.client,
        },
        message: "Une réservation identique existe déjà. Elle va être réutilisée pour le paiement.",
      });
    }

    // Règle de disponibilité partagée avec la vérification du tunnel et
    // l'acceptation admin (hébergement : un seul animal par nuit, le jour du
    // départ libre ; hébergement et garderie se bloquent le même jour).
    const availabilityRequest = isHourlyService
      ? {
          serviceType,
          dayKeys: selectedDateKeys,
          occupiedKeys: selectedDateKeys,
          slots: visitSlots.map((slot) => ({
            date: slot.date,
            startTime: slot.startTime,
            duration: slot.duration,
          })),
        }
      : getAvailabilityRequest({
          id: "",
          startDate: start,
          endDate: end,
          startTime: startTime || null,
          endTime: endTime || null,
          serviceType,
          specialRequests: null,
        });
    const unavailableDateEntries = await findUnavailableDatesInDb(prisma, availabilityRequest);

    if (unavailableDateEntries.some(({ reason }) => reason === "BLOCKED")) {
      return NextResponse.json(
        {
          error: `Certaines dates ne sont pas disponibles.`,
        },
        { status: 400 }
      );
    }

    if (unavailableDateEntries.length > 0) {
      return NextResponse.json(
        {
          error: isHourlyService
            ? "Certains créneaux horaires sont déjà réservés."
            : "Certaines dates sont déjà réservées.",
        },
        { status: 400 }
      );
    }

    // Vérifier les conflits réels pour les animaux (tous services confondus).
    const potentiallyConflictingBookings = await prisma.booking.findMany({
      where: {
        pets: { some: { id: { in: petIds } } },
        status: { in: ["ACCEPTING", "CANCELLING", "CONFIRMED", "IN_PROGRESS"] },
        OR: [
          {
            AND: [{ startDate: { lte: start } }, { endDate: { gte: start } }],
          },
          {
            AND: [{ startDate: { lte: end } }, { endDate: { gte: end } }],
          },
          {
            AND: [{ startDate: { gte: start } }, { endDate: { lte: end } }],
          },
        ],
      },
    });

    const conflictingBookings = isHourlyService
      ? potentiallyConflictingBookings.filter((booking) => {
          if (isHourlyServiceType(booking.serviceType)) {
            return getHourlyBookingConflicts(
              [booking],
              visitSlots.map((slot) => ({
                date: slot.date,
                startTime: slot.startTime,
                duration: slot.duration,
              }))
            ).length > 0;
          }

          const bookingDates = getDateKeysInRange(booking.startDate, booking.endDate);
          return selectedDateKeys.some((dateKey) => bookingDates.includes(dateKey));
        })
      : potentiallyConflictingBookings;

    if (conflictingBookings.length > 0) {
      return NextResponse.json(
        {
          error: "Une réservation confirmée existe déjà pour l'un de ces animaux sur cette période",
        },
        { status: 400 }
      );
    }

    const booking = await prisma.booking.create({
        data: {
          startDate: start,
          endDate: end,
          startTime: startTime || null,
          endTime: endTime || null,
          status: "PENDING",
          serviceType,
          totalPrice: finalTotal,
          depositPaid: false,
          depositAmount: finalTotal,
          ...storedDiscount,
          ...returnCodeData,
          specialRequests: bookingSpecialRequests,
          notes: bookingNotes,
          clientId: session.user.id,
          pets: {
            connect: petIds.map((id) => ({ id })),
          },
          petId: petIds[0],
        },
        include: {
          pets: { select: { name: true, breed: true } },
          client: { select: { name: true, email: true } },
        },
    });
    // Garde retenue pour le crédit du parrain, quel que soit l'avantage retenu.
    if (referralOffer?.active && referralFinalAmount !== null) await linkReferralBooking(referralOffer.referralId, booking.id);

    return NextResponse.json({
      success: true,
      booking: {
        id: booking.id,
        startDate: booking.startDate.toISOString(),
        endDate: booking.endDate.toISOString(),
        serviceType: booking.serviceType,
        status: booking.status,
        totalPrice: booking.totalPrice,
        depositAmount: booking.depositAmount,
        serviceDetails: extractServiceDetails(booking.specialRequests),
        specialRequests: stripServiceDetails(booking.specialRequests),
        pets: booking.pets,
        client: booking.client,
      },
      message: "Réservation créée avec succès! En attente de confirmation du gardien.",
    });
  } catch (error) {
    // Gérer les erreurs de validation Zod
    if (error instanceof z.ZodError) {
      return NextResponse.json(
        {
          error: "Données invalides",
          details: error.issues.map((e) => e.message),
        },
        { status: 400 }
      );
    }

    if (error instanceof CouponRefusalError) {
      return NextResponse.json(
        {
          error: error.message,
          reasonCode: error.refusal.reasonCode,
          ...(error.refusal.reasonParams ? { reasonParams: error.refusal.reasonParams } : {}),
        },
        { status: 400 }
      );
    }

    console.error("Erreur lors de la création de la réservation:", error);

    return NextResponse.json(
      {
        error:
          error instanceof Error
            ? error.message
            : "Une erreur est survenue lors de la création de la réservation",
      },
      { status: 500 }
    );
  }
}

// GET: Récupérer les réservations de l'utilisateur connecté
export async function GET() {
  try {
    const session = await auth();

    if (!session?.user?.id) {
      return NextResponse.json(
        { error: "Vous devez être connecté" },
        { status: 401 }
      );
    }

    // Ouverture de l'espace client : expiration et relance des modifications
    // d'horaires en attente constatées ici (aucune tâche planifiée).
    await sweepHoursProposals({ clientId: session.user.id });

    // Récupérer toutes les réservations de l'utilisateur
    const bookings = await prisma.booking.findMany({
      where: {
        clientId: session.user.id,
      },
      include: {
        pets: {
          select: {
            name: true,
            breed: true,
          },
        },
        // Fallback for old bookings
        pet: {
          select: {
            name: true,
            breed: true,
          }
        },
        // Plan acompte + solde (spec 07) : vide pour les réservations FULL.
        installments: {
          where: { kind: "BALANCE" },
          select: { status: true, amount: true, dueAt: true },
        },
        payment: {
          select: { capturedAmount: true, paidAt: true },
        },
        // Garderie : modification d'horaires en attente du paiement de l'écart.
        hoursProposals: {
          where: { status: "AWAITING_PAYMENT" },
          select: { gapCents: true, deadlineAt: true },
          take: 1,
        },
      },
      orderBy: {
        startDate: "desc",
      },
    });

    const now = new Date();
    // Champs ajoutés seulement aux réservations DEPOSIT_BALANCE : la réponse
    // des réservations FULL reste identique.
    const getBalanceSummary = (b: (typeof bookings)[number]) => {
      if (b.paymentPlan !== "DEPOSIT_BALANCE") return {};
      // Échéance créée à l'acceptation : rien à afficher pour une demande en attente.
      const installment = b.installments[0];
      if (!installment) return { paymentPlan: b.paymentPlan, balance: null };
      const { amountDue } = getBalanceAmountDue({
        balanceAmount: installment.amount,
        depositAmount: b.payment?.capturedAmount || b.depositAmount || 0,
        depositPaidAt: b.payment?.paidAt ?? null,
        startDate: b.startDate,
      });
      return {
        paymentPlan: b.paymentPlan,
        balance: {
          amountDue,
          dueAt: installment.dueAt.toISOString(),
          state: getBalancePaymentStateFor({ installmentStatus: installment.status, bookingStatus: b.status, startDate: b.startDate }, now),
        },
      };
    };

    return NextResponse.json({
      bookings: bookings.map((b) => ({
        ...getBalanceSummary(b),
        id: b.id,
        startDate: b.startDate.toISOString(),
        endDate: b.endDate.toISOString(),
        serviceType: b.serviceType,
        status: b.status,
        totalPrice: b.totalPrice,
        depositAmount: b.depositAmount,
        depositPaid: b.depositPaid,
        // Remise enregistrée à la création ; null pour les anciennes réservations.
        pricingSummary: getStoredPricingSummary(b),
        serviceDetails: extractServiceDetails(b.specialRequests),
        specialRequests: stripServiceDetails(b.specialRequests),
        // Combine old and new pets logic
        pets: b.pets.length > 0 ? b.pets : (b.pet ? [b.pet] : []),
        createdAt: b.createdAt.toISOString(),
        ...(b.hoursProposals[0] ? {
          hoursProposal: { gapCents: b.hoursProposals[0].gapCents, deadlineAt: b.hoursProposals[0].deadlineAt.toISOString() },
        } : {}),
      })),
    });
  } catch (error) {
    console.error("Erreur lors de la récupération des réservations:", error);
    return NextResponse.json(
      { error: "Une erreur est survenue" },
      { status: 500 }
    );
  }
}
