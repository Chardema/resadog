# Nuit supplémentaire

Hébergement d'un seul animal : une nuit de plus juste avant ou juste après la garde, à −20 % sur cette nuit, du côté où la place est libre. Deux entrées :

- dans le tunnel, sous le total à payer, avant toute demande ;
- depuis l'e-mail de confirmation d'une garde confirmée, par le lien « Voir la proposition ».

## Réglage

`NUIT_SUPPLEMENTAIRE_ACTIVE` (variable serveur). Seule la valeur `true` active la fonctionnalité ; absente ou autre valeur, elle est désactivée.

Réglage désactivé :

- le tunnel est strictement celui d'avant (aucune option sous le total, aucun fournisseur ajouté) ;
- une demande envoyée avec `extraNight` est refusée (400, `EXTRA_NIGHT_UNAVAILABLE`) ;
- l'e-mail de confirmation ne contient aucun bloc et la table n'est pas lue ;
- la page `/dashboard/bookings/[id]/nuit-supplementaire` répond 404 ;
- les routes `/api/bookings/[bookingId]/extra-night` et `/api/admin/extra-nights` répondent 404 ;
- le webhook ignore les sessions de type `extra_night` comme avant (aucune n'est créée).

Le tunnel lit le réglage au rendu de `src/app/(site)/booking/layout.tsx`. Un changement de valeur demande un nouveau déploiement.

## Mise en service

1. Appliquer la migration `prisma/migrations/20261221130000_add_booking_extra_night` (valeur `EXTRA_NIGHT` de `BookingDiscountSource` et table `BookingExtraNight`, ajout seul). Retour arrière : `down.sql` du même dossier.
2. Définir `NUIT_SUPPLEMENTAIRE_ACTIVE=true`, puis redéployer.

## Prix

- Remise : 20 % du prix d'une période de l'animal (chien 45 € → 36 €, chat 35 € → 28 €), calculée par `getExtraNightDiscount` (`src/lib/pricing.ts`).
- Non-cumul : la remise de la nuit est une candidate de `selectBestBookingDiscount`, comme la longue durée, un code ou Premium. Seule la plus avantageuse s'applique. Exemple chien, 13 → 14 périodes : 585 € avant, 567 € après avec la longue durée ; la différence est de −18 €, jamais 36 € demandés.
- Options et suppléments restent hors remise. Le supplément de dernière minute n'est compté qu'une fois, jamais dans l'écart d'une extension.
- Le serveur recalcule tout avant paiement (`getBookingExtraNightDiscount` pour le tunnel, `quoteExtraNight` pour l'e-mail).

## Depuis l'e-mail

- Le lien ouvre une proposition en lecture seule : aucun appel Stripe, aucune écriture. Le paiement n'est créé qu'au clic sur « Valider et payer » (POST).
- Contrôles : titulaire de la garde, garde confirmée et non commencée, un seul animal, aucune autre remise que la longue durée, place libre, montant recalculé.
- Double clic : une seule session Checkout par tentative (clé d'idempotence).
- Paiement à capture manuelle : la session est capturée sous verrou seulement si la place est toujours libre et la garde inchangée. Sinon l'autorisation est libérée et la garde initiale reste intacte (N3 place reprise, N4 paiement refusé). Une autorisation libérée peut rester visible un temps sur le relevé du client, selon sa banque.
- Retour bancaire incertain : état « vérification en cours » (N4b) et aucun second paiement tant qu'une tentative est ouverte.
- L'autorisation de solde d'une garde avec acompte n'est jamais utilisée pour ce supplément.

## Cas isolés pour l'équipe

Une extension qui ne peut pas être réglée automatiquement passe au statut `ISOLATED`, est journalisée et apparaît dans `GET /api/admin/extra-nights` (acquittement : `POST { id }`). Aucun débit ni remboursement automatique. Cas :

- garde déjà payée et écart négatif ou nul (la nouvelle garde ne coûte pas plus que l'ancienne) ;
- garde payée en acompte et solde ;
- paiement déjà capturé mais garde modifiée, nuit prise ou montant différent de l'attendu.

Un montant différent sur une autorisation non capturée n'est pas isolé : l'autorisation est libérée (N4).

## Textes

Français : planche 18. Anglais, espagnol et allemand : propositions à relire. Tous dans `src/lib/extra-night-texts.ts`.
