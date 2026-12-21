import { formatEuroAmount } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";

// Textes de la nuit isolée (planche 19). Français : textes I1 à I3 et libellés
// de la planche, tels quels. Anglais, espagnol, allemand : traductions des
// documents v2/22 et v2/24, reprises sans changement ; les phrases ajoutées
// pour le tunnel (variante chat, repères du calendrier) sont listées dans le
// fichier de relecture. Aucune mention « Aucun débit au clic » ni « Complément
// débité 0 € » (retirées à la demande).

export const ISOLATED_NIGHT_TEXTS = {
  fr: {
    i1: "Cette nuit est libre entre deux séjours. Profitez de 15 % de remise en réservant cette nuit seule.",
    i2: "Votre garde commence dans moins de 24 h. Le supplément de dernière minute de {montant} s’ajoute après la remise.",
    i3: "Une nuit voisine vient de se libérer. La remise ne s’applique plus. Vérifiez le nouveau prix avant de payer.",
    n3: "Votre réservation reste inchangée. Cette nuit n’est plus disponible.",
    badge: "Nuit isolée · −15 %",
    rule: "1 seule nuit libre entre deux nuits occupées.",
    window: "Réservable seule de J-7 à J (heure de Paris).",
    rateDog: "Tarif chien (1 période)",
    rateCat: "Tarif chat (1 période)",
    discount: "Remise nuit isolée (−15 %)",
    total: "Total (hors suppléments)",
    recheck: "Les deux nuits voisines sont revérifiées au paiement.",
    lastMinuteTitle: "Nuit isolée · Dernière minute",
    subtotal: "Sous-total remisé",
    lastMinute: "Supplément dernière minute",
    payTotal: "Total à régler",
    changedTitle: "Prix modifié avant paiement",
    changedAction: "Confirmez le nouveau prix",
    previousTotal: "Ancien total (nuit isolée)",
    standardRateDog: "Tarif normal chien",
    standardRateCat: "Tarif normal chat",
    newTotal: "Nouveau total",
    legend: "Nuit isolée · −15 %",
  },
  en: {
    i1: "This night is free between two stays. Get 15% off by booking this night on its own.",
    i2: "Your stay starts in less than 24 h. The last-minute supplement of {montant} is added after the discount.",
    i3: "A neighbouring night has just become free. The discount no longer applies. Check the new price before you pay.",
    n3: "Your booking is unchanged. This night is no longer available.",
    badge: "Single night · −15%",
    rule: "Only 1 free night between two booked nights.",
    window: "Can be booked on its own from 7 days before to the day itself (Paris time).",
    rateDog: "Dog rate (1 period)",
    rateCat: "Cat rate (1 period)",
    discount: "Single-night discount (−15%)",
    total: "Total (excluding supplements)",
    recheck: "The two neighbouring nights are checked again at payment.",
    lastMinuteTitle: "Single night · Last minute",
    subtotal: "Discounted subtotal",
    lastMinute: "Last-minute supplement",
    payTotal: "Total to pay",
    changedTitle: "Price changed before payment",
    changedAction: "Confirm the new price",
    previousTotal: "Previous total (single night)",
    standardRateDog: "Standard dog rate",
    standardRateCat: "Standard cat rate",
    newTotal: "New total",
    legend: "Single night · −15%",
  },
  es: {
    i1: "Esta noche está libre entre dos estancias. Aproveche un 15 % de descuento reservando esta noche sola.",
    i2: "Su cuidado comienza en menos de 24 h. El suplemento de última hora de {montant} se añade después del descuento.",
    i3: "Una noche contigua acaba de quedar libre. El descuento ya no se aplica. Compruebe el nuevo precio antes de pagar.",
    n3: "Su reserva no ha cambiado. Esta noche ya no está disponible.",
    badge: "Noche suelta · −15 %",
    rule: "Una sola noche libre entre dos noches ocupadas.",
    window: "Se puede reservar sola desde 7 días antes hasta el mismo día (hora de París).",
    rateDog: "Tarifa de perro (1 período)",
    rateCat: "Tarifa de gato (1 período)",
    discount: "Descuento noche suelta (−15 %)",
    total: "Total (sin suplementos)",
    recheck: "Las dos noches contiguas se vuelven a comprobar al pagar.",
    lastMinuteTitle: "Noche suelta · Última hora",
    subtotal: "Subtotal con descuento",
    lastMinute: "Suplemento de última hora",
    payTotal: "Total a pagar",
    changedTitle: "Precio modificado antes del pago",
    changedAction: "Confirme el nuevo precio",
    previousTotal: "Total anterior (noche suelta)",
    standardRateDog: "Tarifa normal de perro",
    standardRateCat: "Tarifa normal de gato",
    newTotal: "Nuevo total",
    legend: "Noche suelta · −15 %",
  },
  de: {
    i1: "Diese Nacht ist zwischen zwei Aufenthalten frei. Sparen Sie 15 %, wenn Sie diese Nacht einzeln buchen.",
    i2: "Ihre Betreuung beginnt in weniger als 24 Std. Der Last-Minute-Zuschlag von {montant} wird nach dem Rabatt hinzugerechnet.",
    i3: "Eine benachbarte Nacht ist gerade frei geworden. Der Rabatt gilt nicht mehr. Prüfen Sie den neuen Preis, bevor Sie zahlen.",
    n3: "Ihre Buchung bleibt unverändert. Diese Nacht ist nicht mehr verfügbar.",
    badge: "Einzelne Nacht · −15 %",
    rule: "Nur 1 freie Nacht zwischen zwei belegten Nächten.",
    window: "Einzeln buchbar ab 7 Tage vorher bis zum Tag selbst (Pariser Zeit).",
    rateDog: "Hundetarif (1 Zeitraum)",
    rateCat: "Katzentarif (1 Zeitraum)",
    discount: "Rabatt Einzelnacht (−15 %)",
    total: "Gesamt (ohne Zuschläge)",
    recheck: "Die beiden Nachbarnächte werden bei der Zahlung erneut geprüft.",
    lastMinuteTitle: "Einzelne Nacht · Last Minute",
    subtotal: "Zwischensumme nach Rabatt",
    lastMinute: "Last-Minute-Zuschlag",
    payTotal: "Zu zahlender Gesamtbetrag",
    changedTitle: "Preis vor der Zahlung geändert",
    changedAction: "Bestätigen Sie den neuen Preis",
    previousTotal: "Bisheriger Gesamtbetrag (Einzelnacht)",
    standardRateDog: "Normaler Hundetarif",
    standardRateCat: "Normaler Katzentarif",
    newTotal: "Neuer Gesamtbetrag",
    legend: "Einzelne Nacht · −15 %",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type IsolatedNightTextKey = keyof (typeof ISOLATED_NIGHT_TEXTS)["fr"];

export function getIsolatedNightText(locale: Locale, key: IsolatedNightTextKey, values: Record<string, string> = {}) {
  return Object.entries(values).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, value),
    ISOLATED_NIGHT_TEXTS[locale][key]
  );
}

export const isolatedNightPrice = (amount: number, locale: Locale) => formatEuroAmount(amount, locale);
