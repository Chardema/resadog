import { isPaymentPlanEnabled } from "@/lib/payment-plan";
import { hasLiveOffer } from "@/lib/offers";
import {
  isLatePickupEnabled,
  LATE_PICKUP_LEGAL_DOCUMENT_VERSION,
  LATE_PICKUP_LEGAL_DOCUMENT_VERSION_LABEL,
} from "@/lib/retard-reprise";

export const LEGAL_INFORMATION = {
  brandName: "La Patte Dorée",
  commercialName: "MM Services",
  ownerName: "Mégane Mélique",
  legalForm: "Entrepreneur individuel",
  publicationDirector: "Mégane Mélique",
  contactEmail: "contact@lapatte-doree.fr",
  privacyEmail: "contact@lapatte-doree.fr",
  phone: "07 64 46 12 70",
  phoneE164: "+33764461270",
  taxStatus: "FRANCHISE_BASE",
  vatMention: "TVA non applicable, article 293 B du Code général des impôts",
  siren: "108 969 825",
  siret: "108 969 825 00018",
  rneRegistrationDate: "3 septembre 2026",
  activityStartDate: "23 août 2026",
  address: "29 boulevard des 100 Arpents, 77600 Bussy-Saint-Georges, France",
  activity:
    "Garde d’animaux à domicile, visites, promenades et soins courants aux animaux confiés",
  excludedActivities: "Actes vétérinaires et toilettage exclus",
  acaced: {
    number: "2026/f9c3-6ee5",
    categories: ["Chien", "Chat"],
    evaluationDate: "3 juin 2026",
    issueDate: "8 juin 2026",
  },
  host: {
    name: "Vercel Inc.",
    address: "440 N Barranca Avenue #4133, Covina, CA 91723, États-Unis",
    phone: "+1 559 288 7060",
    url: "https://vercel.com",
  },
} as const;

// CGV du plan acompte + solde (spec 07) : publiées seulement quand
// isPaymentPlanEnabled() est vrai. Mettre la date à jour le jour de l'activation
// en production, après relecture juridique. Plan fermé : version actuelle inchangée.
// À ajuster au jour de la fusion de l'activation (avec le libellé ci-dessous).
export const PAYMENT_PLAN_LEGAL_DOCUMENT_VERSION = "2026-11-27";
export const PAYMENT_PLAN_LEGAL_DOCUMENT_VERSION_LABEL = "27 novembre 2026";
export const STANDARD_LEGAL_DOCUMENT_VERSION = "2026-09-13";
export const STANDARD_LEGAL_DOCUMENT_VERSION_LABEL = "13 septembre 2026";
// CGV des offres ciblées (offre semaine, 1re réservation, forfait garderie, non-cumul étendu) : publiées seulement
// quand une offre est active. Mettre la date à jour le jour de l'activation,
// après relecture. Offres coupées : version actuelle inchangée.
export const OFFERS_LEGAL_DOCUMENT_VERSION = "2026-11-30";
export const OFFERS_LEGAL_DOCUMENT_VERSION_LABEL = "30 novembre 2026";

// Version la plus récente parmi les clauses publiées. Le réglage du retard à la
// reprise n'existe que côté serveur : un composant client passe la valeur reçue
// de sa page (useLatePickupEnabled), sinon les deux versions divergeraient.
function getCurrentLegalVersion(latePickup: boolean) {
  const versions: Array<[string, string]> = [
    isPaymentPlanEnabled()
      ? [PAYMENT_PLAN_LEGAL_DOCUMENT_VERSION, PAYMENT_PLAN_LEGAL_DOCUMENT_VERSION_LABEL]
      : [STANDARD_LEGAL_DOCUMENT_VERSION, STANDARD_LEGAL_DOCUMENT_VERSION_LABEL],
  ];
  if (hasLiveOffer()) versions.push([OFFERS_LEGAL_DOCUMENT_VERSION, OFFERS_LEGAL_DOCUMENT_VERSION_LABEL]);
  if (latePickup) versions.push([LATE_PICKUP_LEGAL_DOCUMENT_VERSION, LATE_PICKUP_LEGAL_DOCUMENT_VERSION_LABEL]);
  return versions.reduce((latest, version) => version[0] > latest[0] ? version : latest);
}
// Fonctions (et non constantes) : la version suit l'environnement à l'appel.
export const getLegalDocumentVersion = (latePickup = isLatePickupEnabled()) => getCurrentLegalVersion(latePickup)[0];
export const getLegalDocumentVersionLabel = (latePickup = isLatePickupEnabled()) => getCurrentLegalVersion(latePickup)[1];
// Version des CGV qui a introduit l'engagement Premium de trois mois : ne suit
// pas les versions ultérieures des CGV.
export const PREMIUM_COMMITMENT_VERSION_LABEL = "13 septembre 2026";
// Version propre à la politique cookies : la mettre à jour ne change pas la
// version des CGV acceptée lors des paiements (getLegalDocumentVersion()).
export const COOKIES_POLICY_VERSION_LABEL = "16 novembre 2026";
// Seules les sessions Checkout créées avec cette version déclenchent l'envoi
// automatique d'une facture de réservation. Les anciennes restent intactes.
export const BOOKING_INVOICE_VERSION = "2026-09-06";

export type BusinessTaxStatus = "FRANCHISE_BASE" | "VAT_SUBJECT";

// Pied de facture en quatre lignes par thème : identité ; SIREN et SIRET ;
// adresse ; mentions et contact. Dans une ligne, les éléments sont joints par « · ».
export function getInvoiceLegalFooter() {
  return [
    [LEGAL_INFORMATION.commercialName, LEGAL_INFORMATION.brandName, `${LEGAL_INFORMATION.ownerName}, entrepreneur individuel`],
    [`SIREN ${LEGAL_INFORMATION.siren}`, `SIRET ${LEGAL_INFORMATION.siret}`],
    [LEGAL_INFORMATION.address],
    [
      LEGAL_INFORMATION.vatMention,
      "Paiement par carte encaissé à la confirmation de la réservation",
      LEGAL_INFORMATION.contactEmail,
      LEGAL_INFORMATION.phone,
    ],
  ]
    .map((line) => line.filter(Boolean).join(" · "))
    .filter(Boolean)
    .join("\n");
}
