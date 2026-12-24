import { dateKeyToLocalDate } from "@/lib/booking-dates";
import { BOOKING_DATE_LOCALES, formatEuroAmount, formatLetterDate } from "@/lib/booking-locale-format";
import {
  applyEnglishSpanishTypography,
  applyFrenchTypography,
  applyGermanTypography,
  type Locale,
} from "@/lib/i18n-core";
import { PHOTO_PACK_NAMES } from "@/lib/photo-pack";

// Textes du pack photos (écrans, paiement, e-mails), hors traduction
// automatique de la page. Une ligne par texte : français, anglais, espagnol,
// allemand. La case d'accord et les conditions engagent : à faire relire avant
// l'activation, et changer PHOTO_PACK_CONSENT_VERSION si « consent » change.

const LOCALE_INDEX = { fr: 0, en: 1, es: 2, de: 3 } as const satisfies Record<Locale, number>;
type Texts = readonly [fr: string, en: string, es: string, de: string];

export const PHOTO_PACK_TEXTS = {
  name: [PHOTO_PACK_NAMES.fr, PHOTO_PACK_NAMES.en, PHOTO_PACK_NAMES.es, PHOTO_PACK_NAMES.de],

  // Proposition
  offerTitle: ["Un pack photos pour {animal} ?", "A photo pack for {animal}?", "¿Un pack de fotos para {animal}?", "Ein Fotopaket für {animal}?"],
  offerPrice: ["{prix} par réservation, en plus de la garde", "{prix} per booking, on top of the stay", "{prix} por reserva, además de la estancia", "{prix} pro Buchung, zusätzlich zur Betreuung"],
  news: ["Les photos de nouvelles pendant la garde restent incluses. Le pack s’y ajoute.", "Photo updates during the stay are still included. The pack comes on top.", "Las fotos de novedades durante la estancia siguen incluidas. El pack se suma a ellas.", "Die Fotos und Nachrichten während der Betreuung bleiben inbegriffen. Das Fotopaket kommt zusätzlich."],
  content1: ["8 à 10 photos de {animal}, prises avec l’appareil photo de Mégane", "8 to 10 photos of {animal}, taken with Mégane’s camera", "8 a 10 fotos de {animal}, tomadas con la cámara de Mégane", "8 bis 10 Fotos von {animal}, aufgenommen mit der Kamera von Mégane"],
  content2: ["JPEG non retouchés, livrés sous 72 h après la garde, disponibles 15 jours", "Unedited JPEGs, delivered within 72 h after the stay, available for 15 days", "JPEG sin retocar, entregados en 72 h tras la estancia, disponibles durante 15 días", "Unbearbeitete JPEG-Dateien, Lieferung innerhalb von 72 Stunden nach der Betreuung, 15 Tage verfügbar"],
  content3: ["Au moins 8 photos nettes, sinon remboursé en totalité", "At least 8 sharp photos, otherwise fully refunded", "Al menos 8 fotos nítidas, si no, reembolso total", "Mindestens 8 scharfe Fotos, andernfalls vollständige Erstattung"],
  addWithPrice: ["Ajouter le pack · {prix}", "Add the pack · {prix}", "Añadir el pack · {prix}", "Fotopaket hinzufügen · {prix}"],
  add: ["Ajouter le pack photos", "Add the photo pack", "Añadir el pack de fotos", "Fotopaket hinzufügen"],
  noThanks: ["Non merci", "No thanks", "No, gracias", "Nein, danke"],
  afterNo: ["Vous le retrouverez dans votre historique.", "You will find it in your history.", "Lo encontrará en su historial.", "Sie finden es später in Ihrem Verlauf."],
  pendingNote: ["Pendant l’attente, le pack se règle comme la garde : {prix} autorisés, débités seulement si Mégane accepte.", "While you wait, the pack is paid the same way as the stay: {prix} authorised, charged only if Mégane accepts.", "Durante la espera, el pack se paga igual que la estancia: {prix} autorizados, cobrados solo si Mégane acepta.", "Bis zur Antwort gilt für das Fotopaket dasselbe wie für die Betreuung: {prix} werden autorisiert und nur abgebucht, wenn Mégane annimmt."],

  // Confirmation avant la page de paiement
  confirmTitle: ["Confirmer le pack photos", "Confirm the photo pack", "Confirmar el pack de fotos", "Fotopaket bestätigen"],
  collapse: ["Réduire", "Show less", "Ocultar", "Einklappen"],
  pageTitle: ["Pack photos de {animal}", "Photo pack for {animal}", "Pack de fotos de {animal}", "Fotopaket für {animal}"],
  waiting: ["en attente de Mégane", "waiting for Mégane", "a la espera de Mégane", "wartet auf Mégane"],
  care: ["Garde", "Stay", "Estancia", "Betreuung"],
  careAuthorized: ["Garde (autorisée)", "Stay (authorised)", "Estancia (autorizada)", "Betreuung (autorisiert)"],
  carePaid: ["Garde (déjà réglée)", "Stay (already paid)", "Estancia (ya pagada)", "Betreuung (bereits bezahlt)"],
  authorizeNow: ["À autoriser maintenant", "To authorise now", "A autorizar ahora", "Jetzt zu autorisieren"],
  payNow: ["À payer maintenant", "To pay now", "A pagar ahora", "Jetzt zu bezahlen"],
  cardAuthorize: ["Vous saisirez votre carte sur la page de paiement sécurisée. {prix} seront autorisés : rien n’est débité avant l’accord de Mégane.", "You will enter your card on the secure payment page. {prix} will be authorised: nothing is charged before Mégane accepts.", "Introducirá su tarjeta en la página de pago segura. Se autorizarán {prix}: no se cobra nada hasta que Mégane acepte.", "Sie geben Ihre Karte auf der sicheren Zahlungsseite ein. Dabei werden {prix} autorisiert: Es wird nichts abgebucht, bevor Mégane Ihre Anfrage annimmt."],
  cardPay: ["Paiement en une fois, par carte, sur la page sécurisée Stripe.", "Single card payment on the secure Stripe page.", "Pago único con tarjeta en la página segura de Stripe.", "Einmalige Kartenzahlung auf der sicheren Seite von Stripe."],
  noDiscount: ["Aucune remise ne s’applique au pack.", "No discount applies to the pack.", "No se aplica ningún descuento al pack.", "Für das Fotopaket gilt kein Rabatt."],
  fullRefund: ["Pack remboursé à 100 % si la garde est refusée ou annulée.", "The pack is 100% refunded if the booking is declined or cancelled.", "Pack reembolsado al 100 % si la reserva se rechaza o se cancela.", "Das Fotopaket wird zu 100 % erstattet, wenn Ihre Anfrage abgelehnt oder die Buchung storniert wird."],
  consent: ["J’ajoute le pack photos ({prix}), dont les photos seront prises pendant ma garde. Je demande que le pack soit réalisé avant la fin du délai de rétractation de 14 jours. Je reconnais que je perdrai ce droit une fois le pack entièrement livré.", "I am adding the photo pack ({prix}), whose photos will be taken during my pet’s stay. I request that the pack be carried out before the end of the 14-day withdrawal period. I acknowledge that I will lose this right once the pack has been fully delivered.", "Añado el pack de fotos ({prix}), cuyas fotos se harán durante la estancia de mi animal. Solicito que el pack se realice antes del final del plazo de desistimiento de 14 días. Reconozco que perderé este derecho una vez entregado el pack por completo.", "Ich füge das Fotopaket ({prix}) hinzu, dessen Fotos während der Betreuung meines Tieres aufgenommen werden. Ich verlange, dass das Paket vor Ablauf der 14-tägigen Widerrufsfrist ausgeführt wird. Ich bestätige, dass ich dieses Recht verliere, sobald das Paket vollständig geliefert ist."],
  readTerms: ["Lire les conditions du pack photos (article 5 bis)", "Read the photo pack terms (article 5 bis)", "Leer las condiciones del pack de fotos (artículo 5 bis)", "Bedingungen des Fotopakets lesen (Artikel 5 bis)"],
  authorizeButton: ["Autoriser {prix}", "Authorise {prix}", "Autorizar {prix}", "{prix} autorisieren"],
  payButton: ["Payer {prix}", "Pay {prix}", "Pagar {prix}", "{prix} bezahlen"],
  opening: ["Ouverture de la page de paiement…", "Opening the payment page…", "Abriendo la página de pago…", "Zahlungsseite wird geöffnet…"],

  // Retours et erreurs
  notAddedTitle: ["Le pack n’a pas été ajouté.", "The pack was not added.", "El pack no se ha añadido.", "Das Fotopaket wurde nicht hinzugefügt."],
  notAddedPending: ["Votre demande de garde est bien envoyée et n’est pas touchée. Rien n’a été débité pour le pack.", "Your booking request has been sent and is not affected. Nothing was charged for the pack.", "Su solicitud de reserva se ha enviado y no se ve afectada. No se ha cobrado nada por el pack.", "Ihre Buchungsanfrage wurde gesendet und bleibt unverändert. Für das Fotopaket wurde nichts abgebucht."],
  notAddedAccepted: ["Votre garde reste confirmée. Rien n’a été débité pour le pack.", "Your booking is still confirmed. Nothing was charged for the pack.", "Su reserva sigue confirmada. No se ha cobrado nada por el pack.", "Ihre Buchung bleibt bestätigt. Für das Fotopaket wurde nichts abgebucht."],
  retry: ["Réessayer", "Try again", "Intentar de nuevo", "Erneut versuchen"],
  notReady: ["Nous enregistrons votre demande de garde. Vous pourrez ajouter le pack dans un instant.", "We are saving your booking request. You can add the pack in a moment.", "Estamos registrando su solicitud de reserva. Podrá añadir el pack en un momento.", "Ihre Buchungsanfrage wird gerade gespeichert. Sie können das Fotopaket gleich hinzufügen."],
  checking: ["Paiement en cours de vérification. Cette page se met à jour toute seule.", "Payment being checked. This page updates by itself.", "Verificando el pago. Esta página se actualiza sola.", "Die Zahlung wird geprüft. Diese Seite aktualisiert sich von selbst."],
  unavailable: ["Le pack photos ne peut pas être ajouté à cette réservation.", "The photo pack cannot be added to this booking.", "No se puede añadir el pack de fotos a esta reserva.", "Das Fotopaket kann zu dieser Buchung nicht hinzugefügt werden."],
  loadError: ["Impossible de lire l’état du pack photos. Réessayez dans un instant.", "The photo pack status could not be read. Try again in a moment.", "No se ha podido leer el estado del pack de fotos. Inténtelo de nuevo en un momento.", "Der Status des Fotopakets konnte nicht geladen werden. Versuchen Sie es gleich noch einmal."],
  goToDashboard: ["Aller à mon tableau de bord", "Go to my dashboard", "Ir a mi panel", "Zu meinem Dashboard"],
  backToBookings: ["Retour à mes réservations", "Back to my bookings", "Volver a mis reservas", "Zurück zu meinen Buchungen"],
  viewPack: ["Voir le pack photos", "See the photo pack", "Ver el pack de fotos", "Fotopaket ansehen"],
  invoice: ["Voir la facture du pack", "See the pack invoice", "Ver la factura del pack", "Rechnung zum Fotopaket ansehen"],

  // États
  requestedBadge: ["Pack demandé", "Pack requested", "Pack solicitado", "Fotopaket angefragt"],
  requestedTitle: ["Pack photos demandé", "Photo pack requested", "Pack de fotos solicitado", "Fotopaket angefragt"],
  requestedText: ["{prix} autorisés. Rien n’est débité avant l’accord de Mégane. Remboursé à 100 % si la garde est refusée ou annulée.", "{prix} authorised. Nothing is charged before Mégane accepts. 100% refunded if the booking is declined or cancelled.", "{prix} autorizados. No se cobra nada hasta que Mégane acepte. Reembolso del 100 % si la reserva se rechaza o se cancela.", "{prix} autorisiert. Es wird nichts abgebucht, bevor Mégane annimmt. 100 % Erstattung, wenn Ihre Anfrage abgelehnt oder die Buchung storniert wird."],
  requestedDelay: ["Mégane vous répond en principe sous 48 h.", "Mégane normally replies within 48 h.", "Mégane responde normalmente en 48 h.", "Mégane antwortet in der Regel innerhalb von 48 Stunden."],
  paidBadge: ["Pack payé", "Pack paid", "Pack pagado", "Fotopaket bezahlt"],
  paidTitle: ["Mégane prendra les photos pendant la garde", "Mégane will take the photos during the stay", "Mégane hará las fotos durante la estancia", "Mégane macht die Fotos während der Betreuung"],
  paidText: ["{prix} payés. Vous recevrez un e-mail quand les photos seront prêtes, sous 72 h après la fin de la garde.", "{prix} paid. You will get an email when the photos are ready, within 72 h after the stay ends.", "{prix} pagados. Recibirá un e-mail cuando las fotos estén listas, en 72 h tras el final de la estancia.", "{prix} bezahlt. Sie erhalten eine E-Mail, sobald die Fotos fertig sind, innerhalb von 72 Stunden nach Ende der Betreuung."],
  paidRefund: ["Remboursé en totalité si la garde est annulée ou si moins de 8 photos nettes sont livrées.", "Fully refunded if the booking is cancelled or if fewer than 8 sharp photos are delivered.", "Reembolso total si la reserva se cancela o si se entregan menos de 8 fotos nítidas.", "Vollständige Erstattung, wenn die Betreuung storniert wird oder weniger als 8 scharfe Fotos geliefert werden."],
  preparingBadge: ["En préparation", "In preparation", "En preparación", "In Vorbereitung"],
  preparingTitle: ["Livraison avant le {date}", "Delivery before {date}", "Entrega antes del {date}", "Lieferung bis {date}"],
  preparingText: ["La garde est terminée. Mégane trie les photos. Vous recevez un e-mail dès qu’elles sont prêtes.", "The stay is over. Mégane is sorting the photos. You will get an email as soon as they are ready.", "La estancia ha terminado. Mégane está seleccionando las fotos. Recibirá un e-mail en cuanto estén listas.", "Die Betreuung ist beendet. Mégane wählt die Fotos aus. Sie erhalten eine E-Mail, sobald sie fertig sind."],
  deliveredBadge: ["Livré", "Delivered", "Entregado", "Geliefert"],
  deliveredTitle: ["Les photos de {animal} sont prêtes", "{animal}’s photos are ready", "Las fotos de {animal} están listas", "Die Fotos von {animal} sind fertig"],
  deliveredNews: ["En plus des nouvelles reçues pendant la garde.", "On top of the updates you received during the stay.", "Además de las novedades recibidas durante la estancia.", "Zusätzlich zu den Nachrichten während der Betreuung."],
  download: ["Télécharger mes photos", "Download my photos", "Descargar mis fotos", "Meine Fotos herunterladen"],
  newTab: ["(nouvel onglet)", "(new tab)", "(nueva pestaña)", "(neuer Tab)"],
  validUntil: ["Lien valable jusqu’au {date}", "Link valid until {date}", "Enlace válido hasta el {date}", "Link gültig bis {date}"],
  downloadHelp: ["Le bouton ouvre SwissTransfer, un site de transfert de fichiers. Téléchargez les photos avant cette date : ensuite le lien expire et ne peut pas être réactivé.", "The button opens SwissTransfer, a file transfer website. Download the photos before this date: after that the link expires and cannot be reactivated.", "El botón abre SwissTransfer, un sitio de transferencia de archivos. Descargue las fotos antes de esa fecha: después el enlace caduca y no se puede reactivar.", "Die Schaltfläche öffnet SwissTransfer, einen Dienst zum Versenden von Dateien. Bitte laden Sie die Fotos vor diesem Datum herunter: Danach läuft der Link ab und kann nicht reaktiviert werden."],
  password: ["Mégane vous a donné un mot de passe : saisissez-le sur la page de téléchargement.", "Mégane gave you a password: enter it on the download page.", "Mégane le ha dado una contraseña: introdúzcala en la página de descarga.", "Mégane hat Ihnen ein Passwort mitgeteilt: Geben Sie es auf der Download-Seite ein."],
  expiredTitle: ["Le lien a expiré", "The link has expired", "El enlace ha caducado", "Der Link ist abgelaufen"],
  expiredText: ["Le lien de téléchargement a expiré le {date}. Écrivez-nous, Mégane vous en renvoie un.", "The download link expired on {date}. Write to us and Mégane will send you a new one.", "El enlace de descarga caducó el {date}. Escríbanos, Mégane le enviará otro.", "Der Download-Link ist am {date} abgelaufen. Schreiben Sie uns, dann schickt Mégane Ihnen einen neuen."],
  expiredDetail: ["Sans nouveau paiement. Une seule fois, sur demande dans le mois suivant l’expiration.", "No new payment. Once only, on request within one month after expiry.", "Sin nuevo pago. Una sola vez, a petición en el plazo de un mes desde la caducidad.", "Ohne erneute Zahlung. Einmalig, auf Anfrage innerhalb eines Monats nach Ablauf."],
  expiredOn: ["Le lien de téléchargement a expiré le {date}.", "The download link expired on {date}.", "El enlace de descarga caducó el {date}.", "Der Download-Link ist am {date} abgelaufen."],
  resendUsed: ["Un nouveau lien vous a déjà été donné. Il n’est prévu qu’une seule fois.", "You have already been given a new link. This is only provided once.", "Ya se le ha facilitado un nuevo enlace. Solo se ofrece una vez.", "Sie haben bereits einen neuen Link erhalten. Dies ist nur einmal vorgesehen."],
  resendTooLate: ["Un nouveau lien pouvait être demandé dans le mois suivant l’expiration. Ce délai est passé.", "A new link could be requested within one month after expiry. That period has now ended.", "Se podía pedir un nuevo enlace en el plazo de un mes desde la caducidad. Ese plazo ha terminado.", "Ein neuer Link konnte innerhalb eines Monats nach Ablauf angefordert werden. Diese Frist ist verstrichen."],
  releasedBadge: ["Pack non débité", "Pack not charged", "Pack no cobrado", "Fotopaket nicht abgebucht"],
  releasedTitle: ["Rien n’a été débité", "Nothing was charged", "No se ha cobrado nada", "Es wurde nichts abgebucht"],
  releasedText: ["La garde a été refusée, a expiré ou a été annulée avant l’accord de Mégane. L’autorisation de {prix} est libérée. Votre banque peut mettre quelques jours à la faire disparaître.", "The booking was declined or cancelled, or expired, before Mégane accepted. The {prix} authorisation is released. Your bank may take a few days to remove it.", "La reserva se rechazó, caducó o se canceló antes de que Mégane aceptara. La autorización de {prix} queda liberada. Su banco puede tardar unos días en hacerla desaparecer.", "Die Anfrage wurde abgelehnt, ist abgelaufen oder wurde storniert, bevor Mégane sie angenommen hat. Die Autorisierung über {prix} ist aufgehoben. Ihre Bank kann einige Tage brauchen, bis sie nicht mehr angezeigt wird."],
  refundedBadge: ["Pack remboursé", "Pack refunded", "Pack reembolsado", "Fotopaket erstattet"],
  refundedTitle: ["{prix} remboursés", "{prix} refunded", "{prix} reembolsados", "{prix} erstattet"],
  refundedDelay: ["Votre banque peut mettre quelques jours à l’afficher.", "Your bank may take a few days to show it.", "Su banco puede tardar unos días en mostrarlo.", "Ihre Bank kann einige Tage brauchen, bis der Betrag angezeigt wird."],
  refundedDownload: ["Vos photos restent téléchargeables jusqu’au {date}.", "You can still download your photos until {date}.", "Puede seguir descargando sus fotos hasta el {date}.", "Sie können Ihre Fotos weiterhin bis zum {date} herunterladen."],
  reasonMINIMUM_NOT_MET: ["Raison : moins de 8 photos nettes livrées sous 72 h.", "Reason: fewer than 8 sharp photos delivered within 72 h.", "Motivo: menos de 8 fotos nítidas entregadas en 72 h.", "Grund: weniger als 8 scharfe Fotos innerhalb von 72 Stunden geliefert."],
  reasonBOOKING_CANCELLED: ["Raison : garde annulée ou non honorée.", "Reason: booking cancelled or not attended.", "Motivo: reserva cancelada o no realizada.", "Grund: Betreuung storniert oder nicht wahrgenommen."],
  reasonWITHDRAWAL: ["Raison : vous avez exercé votre droit de rétractation.", "Reason: you withdrew from the purchase.", "Motivo: ha ejercido su derecho de desistimiento.", "Grund: Sie haben den Kauf widerrufen."],
  reasonOTHER: ["Remboursement décidé par La Patte Dorée.", "Refund decided by La Patte Dorée.", "Reembolso decidido por La Patte Dorée.", "Erstattung durch La Patte Dorée."],
  removedBadge: ["Pack retiré", "Pack removed", "Pack retirado", "Fotopaket entfernt"],
  removedTitle: ["Le pack n’a pas pu être ajouté", "The pack could not be added", "No se ha podido añadir el pack", "Das Fotopaket konnte nicht hinzugefügt werden"],
  removedAccepted: ["Le paiement du pack n’a pas abouti. Rien n’a été débité pour le pack. Votre garde reste confirmée et vous continuez à recevoir des nouvelles pendant la garde.", "Payment for the pack did not go through. Nothing was charged for the pack. Your booking is still confirmed and you will still receive updates during the stay.", "El pago del pack no se ha completado. No se ha cobrado nada por el pack. Su reserva sigue confirmada y seguirá recibiendo novedades durante la estancia.", "Die Zahlung für das Fotopaket konnte nicht abgeschlossen werden. Für das Fotopaket wurde nichts abgebucht. Ihre Buchung bleibt bestätigt, und Sie erhalten weiterhin Nachrichten während der Betreuung."],
  removedPending: ["Le paiement du pack n’a pas abouti. Rien n’a été débité pour le pack. Votre demande de garde n’est pas touchée.", "Payment for the pack did not go through. Nothing was charged for the pack. Your booking request is not affected.", "El pago del pack no se ha completado. No se ha cobrado nada por el pack. Su solicitud de reserva no se ve afectada.", "Die Zahlung für das Fotopaket konnte nicht abgeschlossen werden. Für das Fotopaket wurde nichts abgebucht. Ihre Buchungsanfrage bleibt unverändert."],

  // Page de paiement Stripe
  stripeLine: ["{nom} · {animal} · {garde}", "{nom} · {animal} · {garde}", "{nom} · {animal} · {garde}", "{nom} · {animal} · {garde}"],
  stripeAuthorize: ["8 à 10 photos, sous 72 h après la garde. Autorisation : débit à l’accord de Mégane.", "8 to 10 photos, within 72 h after the stay. Authorisation only: charged when Mégane accepts.", "8 a 10 fotos, en 72 h tras la estancia. Solo autorización: se cobra cuando Mégane acepta.", "8 bis 10 Fotos, innerhalb von 72 Stunden nach der Betreuung. Nur Autorisierung: Abbuchung, sobald Mégane annimmt."],
  stripePay: ["8 à 10 photos, sous 72 h après la garde. Débit immédiat.", "8 to 10 photos, within 72 h after the stay. Charged immediately.", "8 a 10 fotos, en 72 h tras la estancia. Cobro inmediato.", "8 bis 10 Fotos, innerhalb von 72 Stunden nach der Betreuung. Sofortige Abbuchung."],

  // Libellé de la garde
  dayCareOn: ["garderie du {date}", "day care on {date}", "guardería del {date}", "Tagesbetreuung am {date}"],
  dayCareRange: ["garderie du {debut} au {fin}", "day care from {debut} to {fin}", "guardería del {debut} al {fin}", "Tagesbetreuung vom {debut} bis {fin}"],
  boardingRange: ["hébergement du {debut} au {fin}", "boarding from {debut} to {fin}", "alojamiento del {debut} al {fin}", "Übernachtung vom {debut} bis {fin}"],
  boardingOn: ["hébergement du {date}", "boarding on {date}", "alojamiento del {date}", "Übernachtung am {date}"],

  // Ligne du rappel de la veille et bloc de l'e-mail de confirmation (M1)
  eveOffer: ["Un pack photos pour {animal} ? {prix}, en plus de la garde. Les photos de nouvelles restent incluses, le pack s’y ajoute.", "A photo pack for {animal}? {prix}, on top of the stay. Photo updates are still included, the pack comes on top.", "¿Un pack de fotos para {animal}? {prix}, además de la estancia. Las fotos de novedades siguen incluidas, el pack se suma.", "Ein Fotopaket für {animal}? {prix} zusätzlich zur Betreuung. Fotos und Nachrichten während der Betreuung bleiben inbegriffen."],
  confirmHeading: ["Un pack photos pour {animal} ?", "A photo pack for {animal}?", "¿Un pack de fotos para {animal}?", "Ein Fotopaket für {animal}?"],
  confirmNext: ["Le bouton ouvre votre réservation. Vous pourrez y ajouter le pack ou l’ignorer : rien à faire si vous n’en voulez pas.", "The button opens your booking. You can add the pack there or ignore it: nothing to do if you don’t want it.", "El botón abre su reserva. Allí podrá añadir el pack o ignorarlo: no tiene que hacer nada si no lo quiere.", "Die Schaltfläche öffnet Ihre Buchung. Dort können Sie das Fotopaket hinzufügen. Wenn Sie keines möchten, müssen Sie nichts tun."],

  // E-mails
  openBooking: ["Ouvrir ma réservation", "Open my booking", "Abrir mi reserva", "Meine Buchung öffnen"],
  seeBooking: ["Voir ma réservation", "See my booking", "Ver mi reserva", "Meine Buchung ansehen"],
  m2Subject: ["Pack photos ajouté : garde de {animal}, {date}", "Photo pack added: {animal}’s booking, {date}", "Pack de fotos añadido: reserva de {animal}, {date}", "Fotopaket hinzugefügt: Betreuung von {animal}, {date}"],
  m2Title: ["Pack photos ajouté", "Photo pack added", "Pack de fotos añadido", "Fotopaket hinzugefügt"],
  m2Body: ["Merci, le pack photos est ajouté à la garde de {animal}. {prix} payés.", "Thank you, the photo pack has been added to {animal}’s booking. {prix} paid.", "Gracias, el pack de fotos se ha añadido a la reserva de {animal}. {prix} pagados.", "Vielen Dank, das Fotopaket ({prix}) ist bezahlt und zur Betreuung von {animal} hinzugefügt."],
  m2Next: ["Mégane prendra les photos pendant la garde. Vous recevrez un autre e-mail quand elles seront prêtes, au plus tard 72 h après la fin de la garde.", "Mégane will take the photos during the stay. You will get another email when they are ready, no later than 72 h after the stay ends.", "Mégane hará las fotos durante la estancia. Recibirá otro e-mail cuando estén listas, a más tardar 72 h después de que termine la estancia.", "Mégane fotografiert {animal} während der Betreuung. Sobald die Fotos fertig sind, erhalten Sie eine weitere E-Mail, spätestens 72 Stunden nach Ende der Betreuung."],
  m2News: ["Vous continuez à recevoir des nouvelles de {animal} pendant la garde. Le pack s’y ajoute.", "You still receive updates about {animal} during the stay. The pack comes on top.", "Sigue recibiendo novedades de {animal} durante la estancia. El pack se suma a ellas.", "Sie erhalten während der Betreuung weiterhin Nachrichten über {animal}. Das Fotopaket kommt zusätzlich."],
  m2Refund: ["Le pack est remboursé en totalité si la garde est annulée ou si moins de 8 photos nettes sont livrées.", "The pack is fully refunded if the booking is cancelled or if fewer than 8 sharp photos are delivered.", "El pack se reembolsa por completo si la reserva se cancela o si se entregan menos de 8 fotos nítidas.", "Das Fotopaket wird vollständig erstattet, wenn die Betreuung storniert wird oder weniger als 8 scharfe Fotos geliefert werden."],
  m2Invoice: ["La facture du pack est disponible dans votre réservation.", "The pack invoice is available in your booking.", "La factura del pack está disponible en su reserva.", "Die Rechnung zum Fotopaket finden Sie in Ihrer Buchung."],
  m3Body: ["Mégane a livré les photos de {animal}, en plus des nouvelles reçues pendant sa garde.", "Mégane has delivered {animal}’s photos, on top of the updates you received during the stay.", "Mégane ha entregado las fotos de {animal}, además de las novedades recibidas durante la estancia.", "Mégane hat die Fotos von {animal} bereitgestellt, zusätzlich zu den Nachrichten, die Sie während der Betreuung erhalten haben."],
  m3Next: ["Vos photos sont disponibles jusqu’au {date}. Connectez-vous, ouvrez la réservation et téléchargez-les avant cette date : ensuite le lien expire et ne peut pas être réactivé.", "Your photos are available until {date}. Log in, open your booking and download them before then: after that the link expires and cannot be reactivated.", "Sus fotos están disponibles hasta el {date}. Inicie sesión, abra la reserva y descárguelas antes: después el enlace caduca y no se puede reactivar.", "Ihre Fotos sind bis zum {date} verfügbar. Melden Sie sich an, öffnen Sie Ihre Buchung und laden Sie die Fotos vor diesem Datum herunter: Danach läuft der Link ab und kann nicht reaktiviert werden."],
  m3Link: ["Le lien de téléchargement n’est affiché que dans votre espace client, après connexion. Il ouvre SwissTransfer.", "The download link is only shown in your account, after you log in. It opens SwissTransfer.", "El enlace de descarga solo se muestra en su área de cliente, tras iniciar sesión. Abre SwissTransfer.", "Der Download-Link wird nur in Ihrem Kundenbereich angezeigt und öffnet SwissTransfer."],
  m3Use: ["Les photos sont pour votre usage personnel et familial. Pour un autre usage, demandez l’accord écrit de La Patte Dorée.", "The photos are for your personal and family use. For any other use, ask La Patte Dorée for written permission.", "Las fotos son para su uso personal y familiar. Para otro uso, pida el permiso escrito de La Patte Dorée.", "Die Fotos sind für Ihren persönlichen und familiären Gebrauch bestimmt. Für jede andere Nutzung benötigen Sie die schriftliche Zustimmung von La Patte Dorée."],
  m4Title: ["Votre lien pour les photos de {animal} expire dans {n} jours", "Your link to {animal}’s photos expires in {n} days", "El enlace a las fotos de {animal} caduca en {n} días", "Ihr Link zu den Fotos von {animal} läuft in {n} Tagen ab"],
  m4Body: ["Votre lien expire dans {n} jours, le {date}. Si vous n’avez pas encore téléchargé vos photos de {animal}, elles vous attendent dans votre réservation.", "Your link expires in {n} days, on {date}. If you have not yet downloaded {animal}’s photos, they are waiting in your booking.", "Su enlace caduca en {n} días, el {date}. Si aún no ha descargado las fotos de {animal}, le esperan en su reserva.", "Ihr Link zu den Fotos von {animal} läuft in {n} Tagen ab, am {date}. Wenn Sie die Fotos noch nicht heruntergeladen haben, finden Sie sie in Ihrer Buchung."],
  m4TitleTomorrow: ["Votre lien pour les photos de {animal} expire demain", "Your link to {animal}’s photos expires tomorrow", "El enlace a las fotos de {animal} caduca mañana", "Ihr Link zu den Fotos von {animal} läuft morgen ab"],
  m4BodyTomorrow: ["Votre lien expire demain, le {date}. Si vous n’avez pas encore téléchargé vos photos de {animal}, elles vous attendent dans votre réservation.", "Your link expires tomorrow, on {date}. If you have not yet downloaded {animal}’s photos, they are waiting in your booking.", "Su enlace caduca mañana, el {date}. Si aún no ha descargado las fotos de {animal}, le esperan en su reserva.", "Ihr Link zu den Fotos von {animal} läuft morgen, am {date}, ab. Wenn Sie die Fotos noch nicht heruntergeladen haben, finden Sie sie in Ihrer Buchung."],
  m4Next: ["Après cette date, le lien ne marchera plus et les photos ne seront plus disponibles. Si vous les avez déjà téléchargées, vous pouvez ignorer ce message.", "After that date, the link will no longer work and the photos will no longer be available. If you have already downloaded them, you can ignore this message.", "Pasada esa fecha, el enlace dejará de funcionar y las fotos ya no estarán disponibles. Si ya las ha descargado, puede ignorar este mensaje.", "Nach diesem Datum funktioniert der Link nicht mehr und die Fotos sind nicht mehr verfügbar. Haben Sie die Fotos schon heruntergeladen, können Sie diese Nachricht ignorieren."],
  m5Subject: ["Pack photos remboursé : garde de {animal}", "Photo pack refunded: {animal}’s booking", "Pack de fotos reembolsado: reserva de {animal}", "Fotopaket erstattet: Betreuung von {animal}"],
  m5Title: ["Pack photos remboursé", "Photo pack refunded", "Pack de fotos reembolsado", "Fotopaket erstattet"],
  m5Body: ["Mégane n’a pas pu livrer 8 photos nettes de {animal} dans les 72 h. Nous en sommes désolés.", "Mégane could not deliver 8 sharp photos of {animal} within 72 h. We are sorry.", "Mégane no ha podido entregar 8 fotos nítidas de {animal} en 72 h. Lo sentimos.", "Mégane konnte innerhalb von 72 Stunden keine 8 scharfen Fotos von {animal} liefern. Das tut uns leid."],
  m5Next: ["Le pack ({prix}) est remboursé en totalité sur la carte utilisée pour le payer. Votre banque peut mettre quelques jours à l’afficher.", "The pack ({prix}) is fully refunded to the card used to pay for it. Your bank may take a few days to show it.", "El pack ({prix}) se reembolsa por completo a la tarjeta utilizada para pagarlo. Su banco puede tardar unos días en mostrarlo.", "Das Fotopaket ({prix}) wird vollständig auf die Karte erstattet, mit der Sie es bezahlt haben. Ihre Bank kann einige Tage brauchen, bis der Betrag angezeigt wird."],
  m6Subject: ["Pack photos remboursé : garde annulée", "Photo pack refunded: booking cancelled", "Pack de fotos reembolsado: reserva cancelada", "Fotopaket erstattet: Betreuung storniert"],
  m6Body: ["Votre réservation ({garde}) est annulée. Le pack photos de {animal} est remboursé en totalité.", "Your booking ({garde}) is cancelled. {animal}’s photo pack is fully refunded.", "Su reserva ({garde}) se ha cancelado. El pack de fotos de {animal} se reembolsa por completo.", "Ihre Buchung ({garde}) wurde storniert. Das Fotopaket für {animal} wird vollständig erstattet."],
  m6Next: ["Le pack est remboursé même si une retenue s’applique à la garde. Votre banque peut mettre quelques jours à l’afficher.", "The pack is refunded even if a cancellation charge applies to the booking. Your bank may take a few days to show it.", "El pack se reembolsa aunque se aplique una retención a la reserva. Su banco puede tardar unos días en mostrarlo.", "Das Fotopaket wird auch dann erstattet, wenn für die Betreuung ein Teil des Betrags einbehalten wird. Ihre Bank kann einige Tage brauchen, bis der Betrag angezeigt wird."],
  m7Subject: ["Garde confirmée : le pack photos n’a pas pu être ajouté", "Booking confirmed: the photo pack could not be added", "Reserva confirmada: no se ha podido añadir el pack de fotos", "Betreuung bestätigt: Das Fotopaket konnte nicht hinzugefügt werden"],
  m7Body: ["Le paiement du pack photos n’a pas abouti, le pack n’est donc pas ajouté. Rien n’a été débité pour le pack. Votre garde est confirmée, et vous continuez à recevoir des nouvelles de {animal} pendant la garde.", "Payment for the photo pack did not go through, so the pack is not added. Nothing was charged for the pack. Your booking is confirmed, and you still receive updates about {animal} during the stay.", "El pago del pack de fotos no se ha completado, por lo que el pack no se ha añadido. No se ha cobrado nada por el pack. Su reserva está confirmada y sigue recibiendo novedades de {animal} durante la estancia.", "Ihre Buchung ist bestätigt. Die Zahlung für das Fotopaket konnte nicht abgeschlossen werden, daher wurde das Fotopaket nicht hinzugefügt. Für das Fotopaket wurde nichts abgebucht. Fotos und Nachrichten während der Betreuung erhalten Sie weiterhin."],
  m7Next: ["Vous pourrez ajouter le pack photos depuis votre réservation si vous le souhaitez.", "You can add the photo pack from your booking if you wish.", "Podrá añadir el pack de fotos desde su reserva si lo desea.", "Sie können das Fotopaket in Ihrer Buchung hinzufügen, wenn Sie möchten."],
} as const satisfies Record<string, Texts>;

export type PhotoPackTextKey = keyof typeof PHOTO_PACK_TEXTS;

const TYPOGRAPHY: Record<Locale, (value: string) => string> = {
  fr: applyFrenchTypography,
  en: applyEnglishSpanishTypography,
  es: applyEnglishSpanishTypography,
  de: applyGermanTypography,
};

export function photoPackText(locale: Locale, key: PhotoPackTextKey, values: Record<string, string> = {}) {
  let text: string = PHOTO_PACK_TEXTS[key][LOCALE_INDEX[locale]];
  // « photos d’Oslo », et non « photos de Oslo ».
  if (locale === "fr" && /^[aeiouyàâäéèêëîïôöùûü]/i.test(values.animal ?? "")) {
    text = text.replaceAll("de {animal}", "d’{animal}");
  }
  for (const [name, value] of Object.entries(values)) text = text.replaceAll(`{${name}}`, () => value);
  return TYPOGRAPHY[locale](text);
}

export const photoPackPrice = (cents: number, locale: Locale) => formatEuroAmount(cents / 100, locale);

const formatDay = (dateKey: string, locale: Locale, options: Intl.DateTimeFormatOptions) =>
  formatLetterDate(dateKeyToLocalDate(dateKey), BOOKING_DATE_LOCALES[locale], options);

/** « samedi 12 décembre ». */
export const formatPackWeekday = (dateKey: string, locale: Locale) =>
  formatDay(dateKey, locale, { weekday: "long", day: "numeric", month: "long" });

/** « 29 décembre 2026 ». */
export const formatPackDate = (dateKey: string, locale: Locale) =>
  formatDay(dateKey, locale, { day: "numeric", month: "long", year: "numeric" });

/** « garderie du samedi 12 décembre », « hébergement du 12 décembre au 15 décembre ». */
export function photoPackStayLabel(
  locale: Locale,
  stay: { serviceType: string; startDate: string; endDate: string },
  capitalized = false
) {
  const dayCare = stay.serviceType === "DAY_CARE";
  const day = (key: string) => formatDay(key, locale, { day: "numeric", month: "long" });
  const label = stay.startDate === stay.endDate
    ? photoPackText(locale, dayCare ? "dayCareOn" : "boardingOn", { date: formatPackWeekday(stay.startDate, locale) })
    : photoPackText(locale, dayCare ? "dayCareRange" : "boardingRange", { debut: day(stay.startDate), fin: day(stay.endDate) });
  return capitalized ? label.charAt(0).toUpperCase() + label.slice(1) : label;
}
