# Parrainage

Un client partage son code. Son proche économise 10 € sur sa première garde, et le client reçoit 10 € de crédit une fois cette garde réalisée et payée.

## Règle

- Avantage du filleul : 10 € (`REFERRAL_AMOUNT`) sur sa première garde dont le prix hors options et suppléments, avant remise, est strictement supérieur à 40 € (`REFERRAL_MIN_AMOUNT`). 40,00 € est refusé, même avec un supplément en plus. 40,01 € est accepté. Le supplément de dernière minute (`LAST_MINUTE_FEE`) n'entre pas dans le seuil.
- Crédit du parrain : 10 € (même constante) sous forme de code `PARRAIN-…` réservé à son compte, usage unique. Il est créé seulement quand la garde du filleul est terminée (`COMPLETED`) et entièrement payée (paiement et échéances réglés). Il n'y a aucun crédit si la garde est annulée.
- Le crédit est unique par garde : une ligne `REFERRAL_CREDIT` du registre de fidélité (`LoyaltyTransaction`, clé unique `bookingId` + `type`). Les événements répétés ou reçus dans le désordre (fin de garde, webhook de paiement, solde, garde directe) ne créent jamais de second crédit.
- Échéance : chaque avantage vaut 90 jours à partir de sa propre émission (rattachement du code pour le filleul, création du crédit pour le parrain). L'avantage est valable jusqu'à la dernière milliseconde avant l'échéance et refusé à l'instant exact.
- Refus : le propre code du client (y compris depuis un second compte au même e-mail ou téléphone), un second code pour le même filleul (clé unique `refereeId`), un code inconnu, et un client dont la première garde est déjà consommée.
- Une seule remise, la plus avantageuse (`selectBestBookingDiscount`, candidat `REFERRAL`). À égalité, le parrainage passe avant Premium et les codes. Un code non retenu, y compris le crédit du parrain, n'est pas consommé. Options et suppléments restent hors remise. Grilles tarifaires distinctes.
- Le parrain voit seulement le statut de chaque parrainage et, pour un crédit, son code, son montant, son émission et son échéance. Il ne voit ni le nom, ni les dates de la garde de son proche.

## Réglage

`PARRAINAGE_ACTIF` (variable serveur). Seule la valeur `true` active la fonctionnalité. Si elle est absente ou a une autre valeur, la fonctionnalité est désactivée.

Réglage désactivé :

- la page `/dashboard/parrainage` et l'API `/api/parrainage` répondent 404 ;
- le tableau de bord et le tunnel sont strictement ceux d'avant (aucune carte, aucun récapitulatif, aucun fournisseur ajouté, aucune requête de plus) ;
- le serveur n'accorde jamais la remise, ne recontrôle rien au paiement et ne crée aucun crédit. Les tables du parrainage ne sont pas lues.

Le réglage est lu au rendu des mises en page `src/app/(site)/booking/layout.tsx` et `src/app/(site)/dashboard/layout.tsx`. Un changement de valeur demande un nouveau déploiement.

## Mise en service

1. Appliquer la migration `prisma/migrations/20261221150000_add_referral`. Elle ajoute les valeurs `REFERRAL` et `REFERRAL_CREDIT` et les tables `ReferralCode` et `Referral`. Pour revenir en arrière, utiliser le `down.sql` du même dossier.
2. Définir `PARRAINAGE_ACTIF=true`, puis redéployer.

## Contrôles côté serveur

- L'avantage du filleul est décidé par le serveur seul (`src/lib/parrainage-server.ts`). Le prix est recalculé à la création de la demande (`/api/bookings`), qui rattache la garde au parrainage.
- Au paiement (`/api/stripe/checkout`), la demande remisée par le parrainage est recontrôlée : avantage encore valable et première garde toujours libre. Sinon, la réponse est 409 `REFERRAL_LOST`, aucune session n'est ouverte, et le tunnel affiche le texte P3a ou P3c avec « Continuer sans code ».
- À l'acceptation, la première garde est recontrôlée sous verrou, même si le réglage a été coupé depuis. Si une autre réservation du client l'a déjà consommée, l'acceptation est bloquée et la demande est signalée dans l'administration.
- La saisie d'un code est limitée à 20 essais par heure et par compte.

## Textes

Le français vient de la planche 20 (P1 à P5 et libellés). L'anglais, l'espagnol et l'allemand viennent des documents v2/22. Les phrases ajoutées sont listées dans le fichier de relecture. Tous les textes sont dans `src/lib/parrainage-texts.ts`. Le projet d'article 6 des CGV n'est pas publié : la page CGV est inchangée.
