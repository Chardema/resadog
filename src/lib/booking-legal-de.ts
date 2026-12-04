// Textes allemands du tunnel de réservation qui engagent La Patte Dorée (case
// CGV, barème d'annulation, règles de présence, langue de réponse). Rédigés à
// la main d'après les textes français de src/app/(site)/booking/page.tsx et
// src/lib/booking-attendance.ts, qui font foi : toute modification du français
// doit être reportée ici. Le reste du tunnel passe par le dictionnaire
// src/lib/i18n.de.ts. Hors des dossiers lus par scripts/generate-translations.mjs
// (sinon ces phrases seraient prises pour des sources françaises).

export const GERMAN_REPLY_NOTE = "Mégane antwortet auf Französisch oder Englisch.";

export const GERMAN_FULL_CANCELLATION_SUMMARY =
  "Die Stornierung ist bis mindestens 48 Std. vor Beginn der Betreuung kostenlos. Danach werden 50 % des Betrags einbehalten, vorbehaltlich der gesetzlichen Rechte.";

export const GERMAN_DEPOSIT_CANCELLATION_SUMMARY =
  "Für diese in zwei Raten bezahlte Buchung ist die Stornierung bis mindestens 7 Tage vor Beginn der Betreuung kostenlos; danach wird die Anzahlung einbehalten, und bei weniger als 48 Std. vor Beginn werden 50 % des Gesamtbetrags einbehalten, vorbehaltlich der gesetzlichen Rechte.";

export const GERMAN_ATTENDANCE_SUMMARY =
  "Bitte informieren Sie uns, sobald eine Verspätung absehbar ist. Bei der Abgabe kann die Buchung manuell storniert werden, wenn Sie nach 30 Minuten weder erschienen sind noch sich gemeldet haben und auf eine schriftliche Nachfrage nicht geantwortet haben. Eine dem Schaden angemessene Entschädigung kann einbehalten werden, höchstens bis zum gebuchten Preis; keine Erstattung, wenn der berechtigte Einbehalt diesen Preis abdeckt, vorbehaltlich der gesetzlichen Rechte. Bei der Abholung: 15 Minuten Toleranz, danach eine Verlängerung, die vorher zu vereinbaren und zu beziffern ist, ohne automatische Abbuchung.";

export const GERMAN_PREMIUM_POSTPONEMENT =
  "Mit Premium können Sie bevorzugt eine Verschiebung beantragen, mindestens 24 Std. vorher und je nach Verfügbarkeit.";

// Case à cocher : « J'accepte les CGV de … dans leur version du … ». Les liens
// sont posés par la page entre ces morceaux.
export const GERMAN_LEGAL_CONSENT = {
  before: "Ich akzeptiere die ",
  terms: (commercialName: string) => `Allgemeinen Geschäftsbedingungen (AGB) von ${commercialName}`,
  version: (versionDate: string) => ` in der Fassung vom ${versionDate} (französischer Originaltext) und bestätige, dass ich die `,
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
