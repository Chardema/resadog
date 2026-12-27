import type { Locale } from "@/lib/i18n-core";

// Clauses des CGV du retard à la reprise, publiées seulement avec le réglage.
// Le français (document v3 du 18/12, tel quel) fait foi ; les traductions sont
// à faire relire par un juriste avant activation. Copie datée de la version
// publiée : docs/legal/cgv-3-bis-2026-12-24-source.txt.

export const LATE_PICKUP_CLAUSE = {
  fr: {
    heading: "Article 3 bis. Retard à la reprise",
    paragraphs: [
      "Prévenez-nous dès que vous pensez être en retard. En garderie ou en hébergement, les 15 premières minutes après l’heure de reprise confirmée sont gratuites. Ensuite, chaque heure commencée coûte 5 €, dans la limite de 45 € pour un chien ou 35 € pour un chat par reprise. Si vous récupérez un chien et un chat ensemble en garderie, le plafond est de 45 € au total. Les horaires sont ceux de Paris.",
      "Lors de la réservation, vous autorisez séparément le débit de ce supplément sur la carte enregistrée pour cette réservation. L’équipe note l’heure réelle de reprise et vérifie le montant. Elle peut vous offrir le supplément. Si elle le valide, le montant est débité sans nouvelle demande d’accord. Vous recevez le détail par e-mail. Nous continuons à veiller sur votre animal et contactons si nécessaire la personne de confiance que vous avez désignée.",
    ],
    otherFees: "Les autres suppléments acceptés sont réglés au moyen d’un lien de paiement sécurisé envoyé au client.",
    balance: "L’autorisation de prélever le solde ne couvre pas les retards. Seule l’autorisation distincte donnée à la réservation permet de débiter un retard à la reprise.",
  },
  en: {
    heading: "Article 3 bis. Late pick-up",
    paragraphs: [
      "Let us know as soon as you think you will be late. For day care or boarding, the first 15 minutes after the confirmed pick-up time are free. After that, each started hour costs €5, up to €45 for a dog or €35 for a cat per pick-up. If you pick up a dog and a cat together from day care, the cap is €45 in total. All times are Paris time.",
      "When booking, you separately authorise this fee to be charged to the card saved for that booking. The team records the actual pick-up time and checks the amount. It may waive the fee. If it approves the fee, the amount is charged without asking for your agreement again. You receive the details by email. We continue to look after your pet and, if necessary, contact the trusted person you have named. In case of any discrepancy, the French version prevails.",
    ],
    otherFees: "Other accepted fees are paid through a secure payment link sent to the client.",
    balance: "The authorisation to collect the balance does not cover late pick-ups. Only the separate authorisation given when booking allows a late pick-up to be charged.",
  },
  es: {
    heading: "Artículo 3 bis. Retraso en la recogida",
    paragraphs: [
      "Avísenos en cuanto crea que va a retrasarse. En guardería o alojamiento, los primeros 15 minutos después de la hora de recogida confirmada son gratuitos. Después, cada hora iniciada cuesta 5 €, con un máximo de 45 € para un perro o 35 € para un gato por recogida. Si recoge a un perro y un gato juntos en la guardería, el máximo es de 45 € en total. Los horarios son los de París.",
      "Al reservar, usted autoriza por separado el cargo de este suplemento en la tarjeta guardada para esa reserva. El equipo anota la hora real de recogida y verifica el importe. Puede no cobrarle el suplemento. Si lo valida, el importe se carga sin volver a pedir su acuerdo. Recibirá el detalle por correo electrónico. Seguimos cuidando de su animal y, si es necesario, contactamos con la persona de confianza que usted haya designado. En caso de discrepancia, prevalece la versión francesa.",
    ],
    otherFees: "Los demás suplementos aceptados se pagan mediante un enlace de pago seguro enviado al cliente.",
    balance: "La autorización para cobrar el saldo no cubre los retrasos. Solo la autorización independiente dada al reservar permite cargar un retraso en la recogida.",
  },
  de: {
    heading: "Artikel 3 bis. Verspätete Abholung",
    paragraphs: [
      "Sagen Sie uns Bescheid, sobald Sie eine Verspätung absehen. Bei Tagesbetreuung oder Übernachtung sind die ersten 15 Minuten nach der bestätigten Abholzeit kostenlos. Danach kostet jede angefangene Stunde 5 €, höchstens 45 € für einen Hund oder 35 € für eine Katze je Abholung. Wenn Sie einen Hund und eine Katze zusammen aus der Tagesbetreuung abholen, gilt ein Höchstbetrag von insgesamt 45 €. Es gilt die Pariser Zeit.",
      "Bei der Buchung erlauben Sie gesondert, diesen Zuschlag von der für diese Buchung gespeicherten Karte abzubuchen. Das Team notiert die tatsächliche Abholzeit und prüft den Betrag. Es kann Ihnen den Zuschlag erlassen. Gibt es ihn frei, wird der Betrag ohne erneute Zustimmung abgebucht. Sie erhalten die Berechnung per E-Mail. Wir kümmern uns weiter um Ihr Tier und kontaktieren bei Bedarf die von Ihnen benannte Vertrauensperson. Bei Abweichungen ist die französische Fassung maßgeblich.",
    ],
    otherFees: "Andere akzeptierte Zuschläge werden über einen sicheren Zahlungslink bezahlt, der dem Kunden zugesandt wird.",
    balance: "Die Ermächtigung zum Einzug des Restbetrags gilt nicht für Verspätungen. Nur die gesonderte Ermächtigung bei der Buchung erlaubt die Abbuchung bei verspäteter Abholung.",
  },
} as const satisfies Record<Locale, { heading: string; paragraphs: readonly string[]; otherFees: string; balance: string }>;

/** Clause française archivée avec chaque accord. */
export const LATE_PICKUP_CLAUSE_ARCHIVE = [...LATE_PICKUP_CLAUSE.fr.paragraphs, LATE_PICKUP_CLAUSE.fr.balance].join("\n\n");
