// Textes allemands du tunnel de réservation qui engagent La Patte Dorée (case
// CGV, barème d'annulation, règles de présence, langue de réponse). Rédigés à
// la main d'après les textes français de src/app/(site)/booking/page.tsx et
// src/lib/booking-attendance.ts, qui font foi : toute modification du français
// doit être reportée ici. Le reste du tunnel passe par le dictionnaire
// src/lib/i18n.de.ts. Hors des dossiers lus par scripts/generate-translations.mjs
// (sinon ces phrases seraient prises pour des sources françaises).

export const GERMAN_REPLY_NOTE = "Mégane antwortet auf Französisch oder Englisch.";

export const GERMAN_FULL_CANCELLATION_SUMMARY =
  "Eine Stornierung ist bis spätestens 48 Std. vor Beginn der Betreuung kostenlos. Danach werden 50 % des Betrags einbehalten. Ihre gesetzlichen Rechte bleiben unberührt.";

export const GERMAN_DEPOSIT_CANCELLATION_SUMMARY =
  "Bei dieser Buchung mit Zahlung in zwei Raten ist eine Stornierung bis spätestens 7 Tage vor Beginn der Betreuung kostenlos. Danach wird die Anzahlung einbehalten; bei einer Stornierung weniger als 48 Std. vor Beginn werden 50 % des Gesamtbetrags einbehalten. Ihre gesetzlichen Rechte bleiben unberührt.";

export const GERMAN_ATTENDANCE_SUMMARY =
  "Bitte informieren Sie uns, sobald eine Verspätung absehbar ist. Bei der Abgabe: Wenn Sie 30 Minuten nach der vereinbarten Uhrzeit weder erschienen sind noch sich gemeldet haben und auf eine schriftliche Nachfrage nicht antworten, kann die Buchung manuell storniert werden. Es kann eine dem entstandenen Schaden angemessene Entschädigung einbehalten werden, höchstens in Höhe des gebuchten Preises. Deckt der berechtigte Einbehalt diesen Preis vollständig ab, erfolgt keine Erstattung. Ihre gesetzlichen Rechte bleiben unberührt. Bei der Abholung gilt eine Toleranz von 15 Minuten. Danach ist eine Verlängerung möglich, deren Preis vorher vereinbart wird; es erfolgt keine automatische Abbuchung.";
export const GERMAN_ATTENDANCE_DROP_OFF_SUMMARY = GERMAN_ATTENDANCE_SUMMARY.slice(0, GERMAN_ATTENDANCE_SUMMARY.indexOf(" Bei der Abholung"));

export const GERMAN_PREMIUM_POSTPONEMENT =
  "Mit Premium können Sie vorrangig eine Verschiebung anfragen, spätestens 24 Std. vorher und je nach Verfügbarkeit.";

// Case à cocher : « J'accepte les CGV de … dans leur version du … ». Les liens
// sont posés par la page entre ces morceaux.
export const GERMAN_LEGAL_CONSENT = {
  before: "Ich akzeptiere die ",
  terms: (commercialName: string) => `Allgemeinen Geschäftsbedingungen (AGB) von ${commercialName}`,
  version: (versionDate: string) => ` in der Fassung vom ${versionDate} (maßgeblich ist der französische Originaltext) und bestätige, dass ich die `,
  privacy: "Datenschutzerklärung",
  after: " zur Kenntnis genommen habe.",
};

/** « 2026-09-13 » → « 13. September 2026 ». */
export function formatGermanLegalVersion(version: string) {
  const [year, month, day] = version.split("-").map(Number);
  return new Intl.DateTimeFormat("de-DE", { day: "numeric", month: "long", year: "numeric", timeZone: "UTC" }).format(
    new Date(Date.UTC(year, month - 1, day))
  );
}
