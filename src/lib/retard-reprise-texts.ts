import type { Locale } from "@/lib/i18n-core";
import { LEGAL_INFORMATION } from "@/lib/legal";
import { LATE_PICKUP_CAP_CENTS, type LatePickupCalculation, type LatePickupCap } from "@/lib/retard-reprise";

// Textes du retard à la reprise. Français : document v3 du 18/12, tel quel.
// Anglais, espagnol, allemand : planches de maquettes ; à relire avant
// diffusion. La clause des CGV est dans legal-late-pickup.ts.

export const LATE_PICKUP_TEXTS = {
  fr: {
    title: "Retard à la reprise",
    pricing: "Les 15 premières minutes de retard sont gratuites. Ensuite, chaque heure commencée coûte 5 €, avec un maximum de 45 € pour un chien ou 35 € pour un chat par reprise. Si vous récupérez un chien et un chat ensemble en garderie, le plafond est de 45 € au total. Après vérification par l’équipe, le supplément est débité sur la carte enregistrée. Vous recevez le détail par e-mail.",
    consent: "J’autorise La Patte Dorée à enregistrer ma carte et à la débiter en cas de retard à la reprise de mon animal. Après 15 minutes gratuites, chaque heure commencée coûte 5 €, dans la limite de {plafond} par reprise. L’équipe vérifie le montant avant le débit. Je recevrai le détail par e-mail.",
    consentLink: "Lire l’article 3 bis",
    consentError: "Pour réserver, cochez la case qui autorise le débit en cas de retard.",
    capTotal: "{montant} au total",
    reminder: "Pensez à récupérer votre animal demain à {heure} (heure de Paris). En cas de retard, prévenez-nous au {telephone}. Les 15 premières minutes sont gratuites. Ensuite, chaque heure commencée coûte 5 €, dans la limite de {plafond}. Après validation par l’équipe, le supplément est débité sur votre carte enregistrée. Vous recevez le détail par e-mail.",
    reminderDropOff: "Dépôt demain à {heure}.",
    subjectCharged: "Votre supplément de {montant} pour la reprise du {date}",
    subjectWaived: "Supplément offert pour la reprise du {date}",
    greeting: "Bonjour {nom},",
    greetingNoName: "Bonjour,",
    atTime: "à {heure}",
    atDateTime: "le {date} à {heure}",
    planned: "La reprise était prévue {prevue}. Vous avez récupéré votre animal {reelle}.",
    plannedTogether: "La reprise de {animaux} était prévue {prevue}. Vous les avez récupérés ensemble {reelle}.",
    remaining: "Après les 15 minutes gratuites, il reste {duree}.",
    hoursOne: "Cela représente 1 heure commencée à 5 €{unique}.",
    hoursMany: "Cela représente {heures} heures commencées à 5 €{unique}.",
    hoursCapped: "Cela représente {heures} heures commencées à 5 €{unique}, soit {brut} avant plafond.",
    singleFee: ", en un seul supplément",
    capDog: "Le plafond est de 45 € pour un chien.",
    capCat: "Le plafond est de 35 € pour un chat.",
    capMixed: "Le plafond est de 45 € au total pour votre chien et votre chat.",
    capDogReached: "Le plafond pour un chien est de 45 €.",
    capCatReached: "Le plafond pour un chat est de 35 €.",
    charged: "Nous avons débité {montant} sur votre carte enregistrée.",
    waivedRest: "Nous vous offrons le reste. Vous n’avez rien de plus à payer.",
    alreadyCounted: "{deja} sont déjà comptés sur votre autre réservation pour cette reprise.",
    waived: "Nous vous offrons ce supplément. Vous n’avez rien à payer.",
    question: "Pour toute question, contactez-nous au {telephone}.",
  },
  en: {
    title: "Late pick-up",
    pricing: "The first 15 minutes late are free. After that, each started hour costs €5, up to €45 for a dog or €35 for a cat per pick-up. If you pick up a dog and a cat together from day care, the cap is €45 in total. Once our team has checked it, the fee is charged to your saved card. You receive the details by email.",
    consent: "I authorise La Patte Dorée to save my card and to charge it if I am late picking up my pet. After 15 free minutes, each started hour costs €5, up to {plafond} per pick-up. The team checks the amount before charging. I will receive the details by email.",
    consentLink: "Read article 3 bis",
    consentError: "To book, tick the box authorising the charge in case of late pick-up.",
    capTotal: "{montant} in total",
    reminder: "Remember to pick up your pet tomorrow at {heure} (Paris time). If you are running late, let us know on {telephone}. The first 15 minutes are free. After that, each started hour costs €5, up to {plafond}. Once our team has approved it, the fee is charged to your saved card. You receive the details by email.",
    reminderDropOff: "Drop-off tomorrow at {heure}.",
    subjectCharged: "Your {montant} fee for the pick-up on {date}",
    subjectWaived: "Fee waived for the pick-up on {date}",
    greeting: "Hello {nom},",
    greetingNoName: "Hello,",
    atTime: "at {heure}",
    atDateTime: "on {date} at {heure}",
    planned: "Pick-up was scheduled {prevue}. You picked up your pet {reelle}.",
    plannedTogether: "Pick-up of {animaux} was scheduled {prevue}. You picked them up together {reelle}.",
    remaining: "After the 15 free minutes, {duree} remains.",
    hoursOne: "That is 1 started hour at €5{unique}.",
    hoursMany: "That is {heures} started hours at €5{unique}.",
    hoursCapped: "That is {heures} started hours at €5{unique}, or {brut} before the cap.",
    singleFee: ", as a single fee",
    capDog: "The cap for a dog is €45.",
    capCat: "The cap for a cat is €35.",
    capMixed: "The cap is €45 in total for your dog and cat.",
    capDogReached: "The cap for a dog is €45.",
    capCatReached: "The cap for a cat is €35.",
    charged: "We have charged {montant} to your saved card.",
    waivedRest: "We are waiving the rest. You have nothing more to pay.",
    alreadyCounted: "{deja} is already counted on your other booking for this pick-up.",
    waived: "We are waiving this fee. You have nothing to pay.",
    question: "For any question, contact us on {telephone}.",
  },
  es: {
    title: "Retraso en la recogida",
    pricing: "Los primeros 15 minutos de retraso son gratuitos. Después, cada hora iniciada cuesta 5 €, con un máximo de 45 € para un perro o 35 € para un gato por recogida. Si recoge a un perro y un gato juntos en la guardería, el máximo es de 45 € en total. Una vez verificado por el equipo, el suplemento se carga en la tarjeta guardada. Recibirá el detalle por correo electrónico.",
    consent: "Autorizo a La Patte Dorée a guardar mi tarjeta y a cargar en ella el suplemento si me retraso en recoger a mi animal. Tras 15 minutos gratuitos, cada hora iniciada cuesta 5 €, con un máximo de {plafond} por recogida. El equipo verifica el importe antes del cargo. Recibiré el detalle por correo electrónico.",
    consentLink: "Leer el artículo 3 bis",
    consentError: "Para reservar, marque la casilla que autoriza el cargo en caso de retraso.",
    capTotal: "{montant} en total",
    reminder: "Recuerde recoger a su animal mañana a las {heure} (hora de París). Si va con retraso, avísenos al {telephone}. Los primeros 15 minutos son gratuitos. Después, cada hora iniciada cuesta 5 €, con un máximo de {plafond}. Una vez validado por el equipo, el suplemento se carga en su tarjeta guardada. Recibirá el detalle por correo electrónico.",
    reminderDropOff: "Entrega mañana a las {heure}.",
    subjectCharged: "Su suplemento de {montant} por la recogida del {date}",
    subjectWaived: "Suplemento no cobrado por la recogida del {date}",
    greeting: "Hola, {nom}:",
    greetingNoName: "Hola:",
    atTime: "a las {heure}",
    atDateTime: "el {date} a las {heure}",
    planned: "La recogida estaba prevista {prevue}. Usted recogió a su animal {reelle}.",
    plannedTogether: "La recogida de {animaux} estaba prevista {prevue}. Usted los recogió juntos {reelle}.",
    remaining: "Tras los 15 minutos gratuitos, quedan {duree}.",
    hoursOne: "Esto supone 1 hora iniciada a 5 €{unique}.",
    hoursMany: "Esto supone {heures} horas iniciadas a 5 €{unique}.",
    hoursCapped: "Esto supone {heures} horas iniciadas a 5 €{unique}, es decir, {brut} antes del máximo.",
    singleFee: ", en un solo suplemento",
    capDog: "El máximo para un perro es de 45 €.",
    capCat: "El máximo para un gato es de 35 €.",
    capMixed: "El máximo es de 45 € en total por su perro y su gato.",
    capDogReached: "El máximo para un perro es de 45 €.",
    capCatReached: "El máximo para un gato es de 35 €.",
    charged: "Hemos cargado {montant} en su tarjeta guardada.",
    waivedRest: "No le cobramos el resto. No tiene que pagar nada más.",
    alreadyCounted: "Ya se han contabilizado {deja} en su otra reserva por esta recogida.",
    waived: "No le cobramos este suplemento. No tiene que pagar nada.",
    question: "Para cualquier duda, contáctenos en el {telephone}.",
  },
  de: {
    title: "Verspätete Abholung",
    pricing: "Die ersten 15 Minuten Verspätung sind kostenlos. Danach kostet jede angefangene Stunde 5 €, höchstens 45 € für einen Hund oder 35 € für eine Katze je Abholung. Wenn Sie einen Hund und eine Katze zusammen aus der Tagesbetreuung abholen, gilt ein Höchstbetrag von insgesamt 45 €. Nach Prüfung durch das Team wird der Zuschlag von der gespeicherten Karte abgebucht. Sie erhalten die Berechnung per E-Mail.",
    consent: "Ich ermächtige La Patte Dorée, meine Karte zu speichern und zu belasten, wenn ich mein Tier verspätet abhole. Nach 15 kostenlosen Minuten kostet jede angefangene Stunde 5 €, höchstens {plafond} je Abholung. Das Team prüft den Betrag vor der Abbuchung. Ich erhalte die Berechnung per E-Mail.",
    consentLink: "Artikel 3 bis lesen",
    consentError: "Um zu buchen, kreuzen Sie das Kästchen an, das die Abbuchung bei Verspätung erlaubt.",
    capTotal: "insgesamt {montant}",
    reminder: "Bitte denken Sie daran, Ihr Tier morgen um {heure} Uhr (Pariser Zeit) abzuholen. Wenn Sie sich verspäten, sagen Sie uns unter {telephone} Bescheid. Die ersten 15 Minuten sind kostenlos. Danach kostet jede angefangene Stunde 5 €, höchstens {plafond}. Nach Freigabe durch das Team wird der Zuschlag von Ihrer gespeicherten Karte abgebucht. Sie erhalten die Berechnung per E-Mail.",
    reminderDropOff: "Abgabe morgen um {heure} Uhr.",
    subjectCharged: "Ihr Zuschlag von {montant} für die Abholung am {date}",
    subjectWaived: "Zuschlag erlassen für die Abholung am {date}",
    greeting: "Hallo {nom},",
    greetingNoName: "Hallo,",
    atTime: "um {heure} Uhr",
    atDateTime: "am {date} um {heure} Uhr",
    planned: "Die Abholung war für {prevue} geplant. Sie haben Ihr Tier {reelle} abgeholt.",
    plannedTogether: "Die Abholung von {animaux} war für {prevue} geplant. Sie haben {tous} {reelle} zusammen abgeholt.",
    remaining: "Nach den 15 kostenlosen Minuten beträgt die restliche Verspätung {duree}",
    hoursOne: "Das ist 1 angefangene Stunde zu 5 €{unique}.",
    hoursMany: "Das sind {heures} angefangene Stunden zu je 5 €{unique}.",
    hoursCapped: "Das sind {heures} angefangene Stunden zu je 5 €{unique}, also {brut} vor der Begrenzung.",
    singleFee: ", in einem einzigen Zuschlag",
    capDog: "Der Höchstbetrag für einen Hund beträgt 45 €.",
    capCat: "Der Höchstbetrag für eine Katze beträgt 35 €.",
    capMixed: "Der Höchstbetrag für Hund und Katze beträgt insgesamt 45 €.",
    capDogReached: "Der Höchstbetrag für einen Hund beträgt 45 €.",
    capCatReached: "Der Höchstbetrag für eine Katze beträgt 35 €.",
    charged: "Wir haben {montant} von Ihrer gespeicherten Karte abgebucht.",
    waivedRest: "Wir erlassen Ihnen den Rest. Sie müssen nichts weiter bezahlen.",
    alreadyCounted: "{deja} sind für diese Abholung bereits bei Ihrer anderen Buchung berücksichtigt.",
    waived: "Wir erlassen Ihnen diesen Zuschlag. Sie müssen nichts bezahlen.",
    question: "Bei Fragen erreichen Sie uns unter {telephone}.",
  },
} as const satisfies Record<Locale, Record<string, string>>;

export type LatePickupTextKey = keyof (typeof LATE_PICKUP_TEXTS)["fr"];

export function getLatePickupText(locale: Locale, key: LatePickupTextKey, values: Record<string, string> = {}) {
  return Object.entries(values).reduce<string>(
    (text, [name, value]) => text.replaceAll(`{${name}}`, value),
    LATE_PICKUP_TEXTS[locale][key]
  );
}

/** « 10 € » ; « €10 » en anglais, comme dans les textes relus de ce supplément. */
export function formatLatePickupAmount(cents: number, locale: Locale) {
  return locale === "en" ? `€${cents / 100}` : `${cents / 100} €`;
}

/** Seul plafond applicable : « 45 € », « 35 € » ou « 45 € au total ». */
export function formatLatePickupCap(cap: LatePickupCap, locale: Locale) {
  const amount = formatLatePickupAmount(LATE_PICKUP_CAP_CENTS[cap], locale);
  return cap === "MIXED" ? getLatePickupText(locale, "capTotal", { montant: amount }) : amount;
}

/** Texte exact de la case, conservé avec l'accord. */
export const getLatePickupConsentText = (cap: LatePickupCap, locale: Locale) =>
  getLatePickupText(locale, "consent", { plafond: formatLatePickupCap(cap, locale) });

export const isLatePickupLocale = (value: unknown): value is Locale =>
  typeof value === "string" && Object.hasOwn(LATE_PICKUP_TEXTS, value);

export const latePickupPhone = (locale: Locale) => (locale === "fr" ? LEGAL_INFORMATION.phone : "+33 7 64 46 12 70");

/** « 1 h 01 », « 45 min » ; « 1 Std. 01 Min. » en allemand, point final compris. */
export function formatLatePickupDuration(minutes: number, locale: Locale) {
  const hours = Math.floor(minutes / 60);
  const rest = minutes % 60;
  if (locale === "de") {
    if (!hours) return `${rest} Min.`;
    return `${hours} Std.${rest ? ` ${String(rest).padStart(2, "0")} Min.` : ""}`;
  }
  if (!hours) return `${rest} min`;
  return `${hours} h${rest ? ` ${String(rest).padStart(2, "0")}` : ""}`;
}

/** « 21/12/2026 », « 21.12.2026 » en allemand. */
export function formatLatePickupDate(dateKey: string, locale: Locale) {
  return dateKey.split("-").reverse().join(locale === "de" ? "." : "/");
}

export type LatePickupEmailInput = LatePickupCalculation & {
  locale: Locale;
  cap: LatePickupCap;
  petNames: string[];
  pickupDate: string;
  expectedDate: string;
  expectedTime: string;
  actualDate: string;
  actualTime: string;
  // Part du même supplément déjà comptée sur une autre réservation du client.
  alreadyCents?: number;
  // Débit confirmé, ou supplément offert : jamais un débit en attente.
  outcome: "CHARGED" | "WAIVED";
  clientName?: string | null;
};

/** Objet et paragraphes du détail envoyé au client, dans la langue de son accord. */
export function getLatePickupEmailContent(input: LatePickupEmailInput) {
  const { locale, cap, petNames } = input;
  const text = (key: LatePickupTextKey, values?: Record<string, string>) => getLatePickupText(locale, key, values);
  const moment = (date: string, time: string) =>
    date === input.pickupDate
      ? text("atTime", { heure: time })
      : text("atDateTime", { date: formatLatePickupDate(date, locale), heure: time });
  const together = petNames.length > 1;
  const times = { prevue: moment(input.expectedDate, input.expectedTime), reelle: moment(input.actualDate, input.actualTime) };
  // « war für 18:00 Uhr geplant », « war für den 22.12.2026 um 18:00 Uhr geplant ».
  if (locale === "de") times.prevue = times.prevue.replace(/^um /, "").replace(/^am /, "den ");
  const names = new Intl.ListFormat(locale === "en" ? "en-GB" : locale, { type: "conjunction" }).format(petNames);

  const duration = formatLatePickupDuration(input.billableMinutes, locale);
  let remaining = text("remaining", { duree: duration });
  // « queda 1 h 01 », « quedan 8 h 01 ».
  if (locale === "es" && input.billableMinutes >= 60 && input.billableMinutes < 120) remaining = remaining.replace("quedan", "queda");
  const hoursKey = input.capped ? "hoursCapped" : input.startedHours === 1 ? "hoursOne" : "hoursMany";
  const capKey = cap === "MIXED"
    ? "capMixed"
    : cap === "DOG"
      ? input.capped ? "capDogReached" : "capDog"
      : input.capped ? "capCatReached" : "capCat";

  const date = formatLatePickupDate(input.pickupDate, locale);
  const amount = formatLatePickupAmount(input.amountCents, locale);
  const charged = input.outcome === "CHARGED";
  return {
    subject: charged ? text("subjectCharged", { montant: amount, date }) : text("subjectWaived", { date }),
    greeting: input.clientName?.trim() ? text("greeting", { nom: input.clientName.trim() }) : text("greetingNoName"),
    detail: [
      together
        ? text("plannedTogether", { ...times, animaux: names, tous: petNames.length === 2 ? "beide" : "alle" })
        : text("planned", times),
      remaining,
      text(hoursKey, {
        heures: String(input.startedHours),
        unique: together ? text("singleFee") : "",
        brut: formatLatePickupAmount(input.grossCents, locale),
      }),
      text(capKey),
      ...(input.alreadyCents ? [text("alreadyCounted", { deja: formatLatePickupAmount(input.alreadyCents, locale) })] : []),
    ].join(" "),
    outcome: charged ? text("charged", { montant: amount }) : text(input.alreadyCents ? "waivedRest" : "waived"),
    question: text("question", { telephone: latePickupPhone(locale).replace(/ /g, "\u00a0") }),
  };
}
