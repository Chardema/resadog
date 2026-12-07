import { formatEuroAmount, MINUS_SIGN } from "@/lib/booking-locale-format";
import type { Locale } from "@/lib/i18n-core";
import {
  CAT_24_HOUR_RATE,
  DOG_24_HOUR_RATE,
  DOG_CARE_PERIOD_MINUTES,
  DOG_DAY_CARE_MAX_MINUTES,
  DOG_DAY_CARE_RATE,
  EXTRA_DURATION,
  getServiceDisplayPrice,
} from "@/lib/pricing";
import { PREMIUM_SUBSCRIPTION } from "@/lib/subscription-pricing";

// Phrases de /tarifs qui contiennent des montants, écrites en entier dans
// chaque langue (« tarifs-phrases-en-morceaux.md ») : le traducteur du DOM
// traduit un nœud de texte à la fois, il ne peut pas changer l'ordre des mots
// autour d'un montant (« 29,97 gesamt € »). Le composant PricingSentence les
// affiche dans un élément data-no-translate, selon la langue de la page.
// Hors des dossiers lus par scripts/generate-translations.mjs, comme
// legal-hours-gap.ts : aucune clé de dictionnaire.
// Français : le texte d'avant, à l'identique. Allemand : textes du relecteur
// (6/12). Anglais et espagnol : proposés par Dev, sens identique au français,
// personne ne les relit.
// Montants (formatEuroAmount : « 9,99 € », « 9.99 € ») et durées viennent des
// constantes de prix ; espaces insécables avant « € », dans « −10 % », dans
// les durées (« 10 h 01 », « 10 Std. 01 Min. »), après « höchstens » et
// après « Ab » (à 320 px, « Ab » restait seul en fin de ligne).

export type PricingSentenceValues = {
  premiumMonthlyPrice: number;
  premiumCommitmentMonths: number;
  premiumCommitmentTotal: number;
  premiumDiscountPercent: number;
  premiumMaximumDiscount: number;
  dropInBaseMinutes: number;
  dropInExtraRate: number;
  dropInIncrementMinutes: number;
  walkingDogPrice: number;
  walkingBaseMinutes: number;
  walkingExtraRate: number;
  walkingIncrementMinutes: number;
  dayCareMaxMinutes: number;
  carePeriodMinutes: number;
  dogDayCarePrice: number;
  dog24HourPrice: number;
  catDayCarePrice: number;
  cat24HourPrice: number;
};

export function getPricingSentenceValues(): PricingSentenceValues {
  const dropIn = getServiceDisplayPrice("DROP_IN");
  const walking = getServiceDisplayPrice("DOG_WALKING");
  return {
    premiumMonthlyPrice: PREMIUM_SUBSCRIPTION.monthlyPrice,
    premiumCommitmentMonths: PREMIUM_SUBSCRIPTION.minimumCommitmentMonths,
    premiumCommitmentTotal: PREMIUM_SUBSCRIPTION.minimumCommitmentTotal,
    premiumDiscountPercent: Math.round(PREMIUM_SUBSCRIPTION.discountRate * 100),
    premiumMaximumDiscount: PREMIUM_SUBSCRIPTION.maximumDiscountPerBooking,
    dropInBaseMinutes: dropIn.durationMinutes || EXTRA_DURATION.DROP_IN.baseDuration,
    dropInExtraRate: EXTRA_DURATION.DROP_IN.extraRate,
    dropInIncrementMinutes: EXTRA_DURATION.DROP_IN.increment,
    walkingDogPrice: walking.dogPrice,
    walkingBaseMinutes: walking.durationMinutes || EXTRA_DURATION.DOG_WALKING.baseDuration,
    walkingExtraRate: EXTRA_DURATION.DOG_WALKING.extraRate,
    walkingIncrementMinutes: EXTRA_DURATION.DOG_WALKING.increment,
    dayCareMaxMinutes: DOG_DAY_CARE_MAX_MINUTES,
    carePeriodMinutes: DOG_CARE_PERIOD_MINUTES,
    dogDayCarePrice: DOG_DAY_CARE_RATE,
    dog24HourPrice: DOG_24_HOUR_RATE,
    catDayCarePrice: getServiceDisplayPrice("DAY_CARE").catPrice,
    cat24HourPrice: CAT_24_HOUR_RATE,
  };
}

export type PricingSentenceName = "premium" | "catDropIn" | "dogWalking" | "dogDayCare" | "catDayCare";

// Premium : `lead` (« Premium ») est affiché en gras, `text` le suit.
export type PricingSentence = { lead?: string; text: string };

// Nombre de mois d'engagement écrit en lettres (« trois mois », « drei
// Monaten »), en chiffres au-delà de douze.
const NUMBER_WORDS: Record<Locale, string[]> = {
  fr: ["zéro", "un", "deux", "trois", "quatre", "cinq", "six", "sept", "huit", "neuf", "dix", "onze", "douze"],
  en: ["zero", "one", "two", "three", "four", "five", "six", "seven", "eight", "nine", "ten", "eleven", "twelve"],
  es: ["cero", "un", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez", "once", "doce"],
  de: ["null", "einem", "zwei", "drei", "vier", "fünf", "sechs", "sieben", "acht", "neun", "zehn", "elf", "zwölf"],
};
const numberWord = (value: number, locale: Locale) => NUMBER_WORDS[locale][value] ?? String(value);

// Durée d'un seuil de garderie, d'un seul tenant : « 10 h », « 10 h 01 »
// (français, espagnol), « 10 hours », « 10 hours 1 minute » (anglais),
// « 10 Std. », « 10 Std. 01 Min. » (allemand, textes du relecteur).
function formatThreshold(totalMinutes: number, locale: Locale) {
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  const mm = String(minutes).padStart(2, "0");
  if (locale === "en") {
    const hoursText = `${hours} ${hours === 1 ? "hour" : "hours"}`;
    return minutes === 0 ? hoursText : `${hoursText} ${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
  }
  if (locale === "de") return minutes === 0 ? `${hours} Std.` : `${hours} Std. ${mm} Min.`;
  return minutes === 0 ? `${hours} h` : `${hours} h ${mm}`;
}

// « −10 % » (« −10% » en anglais), vrai signe moins.
function formatDiscount(percent: number, locale: Locale) {
  return `${MINUS_SIGN}${percent}${locale === "en" ? "" : " "}%`;
}

export function getPricingSentence(
  name: PricingSentenceName,
  locale: Locale,
  values: PricingSentenceValues = getPricingSentenceValues()
): PricingSentence {
  const euro = (amount: number) => formatEuroAmount(amount, locale);
  const duration = (minutes: number) => formatThreshold(minutes, locale);
  const v = values;

  switch (name) {
    case "premium": {
      const monthly = euro(v.premiumMonthlyPrice);
      const months = numberWord(v.premiumCommitmentMonths, locale);
      const total = euro(v.premiumCommitmentTotal);
      const discount = formatDiscount(v.premiumDiscountPercent, locale);
      const maximum = euro(v.premiumMaximumDiscount);
      const text = {
        fr: ` : ${monthly} par mois, engagement initial de ${months} mois (${total} au total), puis renouvellement mensuel sans engagement ; ${discount} jusqu’à ${maximum} par réservation.`,
        en: `: ${monthly} per month, initial commitment of ${months} months (${total} in total), then monthly renewal with no commitment; ${discount} up to ${maximum} per booking.`,
        es: `: ${monthly} al mes, compromiso inicial de ${months} meses (${total} en total), después renovación mensual sin compromiso; ${discount} hasta ${maximum} por reserva.`,
        de: `: ${monthly} pro Monat, Mindestlaufzeit von ${months} Monaten (insgesamt ${total}), danach monatliche Verlängerung ohne weitere Bindung; Rabatt ${discount}, höchstens ${maximum} pro Buchung.`,
      }[locale];
      return { lead: "Premium", text };
    }
    case "catDropIn": {
      const base = v.dropInBaseMinutes;
      const extra = euro(v.dropInExtraRate);
      const increment = v.dropInIncrementMinutes;
      const text = {
        fr: `Tarif de départ pour ${base} minutes, puis ${extra} par tranche supplémentaire de ${increment} minutes commencée.`,
        en: `Starting price for ${base} minutes, then ${extra} for each additional ${increment} minutes started.`,
        es: `Precio inicial para ${base} minutos, después ${extra} por cada tramo adicional de ${increment} minutos iniciado.`,
        de: `Startpreis für ${base} Minuten, danach ${extra} je weitere angefangene ${increment} Minuten.`,
      }[locale];
      return { text };
    }
    case "dogWalking": {
      const price = euro(v.walkingDogPrice);
      const base = v.walkingBaseMinutes;
      const extra = euro(v.walkingExtraRate);
      const increment = v.walkingIncrementMinutes;
      const text = {
        fr: `Chien : ${price} les ${base} premières minutes, puis ${extra} par tranche supplémentaire de ${increment} minutes commencée. Promenade de chat : sur demande.`,
        en: `Dog: ${price} for the first ${base} minutes, then ${extra} for each additional ${increment} minutes started. Cat walks: on request.`,
        es: `Perro: ${price} los primeros ${base} minutos, después ${extra} por cada tramo adicional de ${increment} minutos iniciado. Paseo de gatos: bajo petición.`,
        de: `Hund: ${price} für die ersten ${base} Minuten, danach ${extra} je weitere angefangene ${increment} Minuten. Katze: Spaziergang auf Anfrage.`,
      }[locale];
      return { text };
    }
    case "dogDayCare":
    case "catDayCare": {
      const dog = name === "dogDayCare";
      const upTo = duration(v.dayCareMaxMinutes);
      const from = duration(v.dayCareMaxMinutes + 1);
      const period = duration(v.carePeriodMinutes);
      const secondPeriodStart = duration(v.carePeriodMinutes + 1);
      const dayPrice = euro(dog ? v.dogDayCarePrice : v.catDayCarePrice);
      const fullPrice = euro(dog ? v.dog24HourPrice : v.cat24HourPrice);
      const twoPeriods = euro(v.dog24HourPrice * 2);
      const text = {
        fr: `Jusqu’à ${upTo} le même jour : ${dayPrice}. De ${from} à ${period} : ${fullPrice}.`,
        en: `Up to ${upTo} on the same day: ${dayPrice}. From ${from} to ${period}: ${fullPrice}.`,
        es: `Hasta ${upTo} el mismo día: ${dayPrice}. De ${from} a ${period}: ${fullPrice}.`,
        de: `Bis ${upTo} am selben Tag: ${dayPrice}. Von ${from} bis ${period}: ${fullPrice}.`,
      }[locale];
      if (!dog) return { text };
      const secondPeriod = {
        fr: ` À ${secondPeriodStart}, une deuxième période commence, soit ${twoPeriods}.`,
        en: ` At ${secondPeriodStart}, a second period starts, for a total of ${twoPeriods}.`,
        es: ` A las ${secondPeriodStart} comienza un segundo periodo, con un total de ${twoPeriods}.`,
        de: ` Ab ${secondPeriodStart} beginnt ein zweiter Zeitraum: insgesamt ${twoPeriods}.`,
      }[locale];
      return { text: `${text}${secondPeriod}` };
    }
  }
}
