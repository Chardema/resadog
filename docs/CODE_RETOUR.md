# Code de retour en hébergement

Un client qui n'a pas réservé depuis trois mois reçoit un code personnel. Ce code donne 10 % sur une nuit d'hébergement. Le site n'envoie aucun code : il vérifie seulement le code saisi et calcule la remise.

## Règle

- Une nuit seulement, en hébergement (`BOARDING`), un seul animal. Le calcul est fait en centimes (`computeReturnCodeNight`, `src/lib/code-retour.ts`). Les étapes s'enchaînent ainsi :
  1. la remise de 10 % déjà acquise (remise longue durée) ;
  2. le code : 10 % du restant de cette nuit, sans faire passer cette nuit sous 30 € ;
  3. le crédit de parrainage, en dernier, sans faire passer cette nuit sous 30 €. Le crédit restant garde son échéance initiale.
- Plancher : après le code et le crédit, la nuit ne descend jamais sous 30 € (`RETURN_CODE_FLOOR_CENTS`), pour un chien comme pour un chat. La part de remise ou de crédit bloquée par le plancher est perdue pour ce code : elle n'est jamais reportée sur une autre nuit ni sur une autre réservation. Le crédit non débité reste sur le crédit de parrainage, avec son échéance initiale. Si la remise longue durée a déjà fait passer la nuit sous 30 €, le code ne donne rien et le prix n'est pas relevé.
- Exemples :
  - Chien, 45,00 € → 40,50 € → 36,45 €. Avec 10 € de crédit, 6,45 € sont utilisés et 3,55 € restent, soit 30,00 € pour la nuit (40,00 € avec le supplément de dernière minute).
  - Chien sans remise initiale : 45,00 € → 40,50 €, puis 30,50 € avec 10 € de crédit.
  - Avec 2 € de crédit : 36,45 € → 34,45 €.
  - Chat, 35,00 € → 31,50 € → 30,00 € : le code donne 1,50 € au lieu de 3,15 €. Les 1,65 € restants sont perdus et aucun crédit n'est utilisé. La note de la demande l'indique et l'administration affiche « Code de retour : plancher de 30 € atteint ».
  - Chat sans remise initiale : 35,00 € → 31,50 €, puis 30,00 € avec 1,50 € de crédit.
- Une seule remise, la plus avantageuse (`selectBestBookingDiscount`, candidat `RETURN_CODE`). Le code est comparé aussi aux offres « Nuit isolée » et « Nuit en plus », avec lesquelles il ne se cumule pas. À égalité, ces deux offres l'emportent. Quand une autre offre est retenue, le code n'est pas consommé : le texte C4 indique qu'il reste disponible.
- Options et suppléments restent hors remise.
- Le crédit de parrainage n'est utilisé que si `PARRAINAGE_ACTIF` vaut `true`. Le crédit utilisé est celui qui expire le premier.

## Bénéficiaire

Il est identifié côté serveur (`checkReturnCode`, `src/lib/code-retour-server.ts`) :

- le code appartient au compte connecté (même compte ou même e-mail normalisé) ;
- il est valable 30 jours à compter de son envoi, à la minute près ;
- le client a déjà une réservation et n'en a fait aucune dans les trois mois avant l'envoi.

En cas de refus (code inconnu, compte tiers, code expiré ou déjà utilisé, première visite, garderie, réservation récente), le client voit seulement le texte C3. L'historique n'est jamais exposé, et l'API `/api/code-retour` ne renvoie pas le motif.

## Consommation

- Rien n'est consommé à la simulation ni à la création de la demande.
- Le code et le crédit sont consommés ensemble, une seule fois par client, à l'autorisation du paiement (webhook) ou, à défaut, à l'acceptation. Le verrou est la table `ReturnCodeUse`, avec des clés uniques sur `emailKey`, `returnCodeId` et `bookingId`.
- Deux onglets, ou un compte et un invité identifié avec le même e-mail : la première autorisation reçue obtient le code. Au paiement (`/api/stripe/checkout`), l'autre demande reçoit 409 `RETURN_CODE_LOST` et le texte C3. Si les deux paiements ont déjà été autorisés, l'administration voit « Code de retour déjà utilisé : à refuser » et l'acceptation est bloquée.
- Un retour de paiement répété ne débite rien de plus. Une demande refusée par l'équipe, expirée, ou dont le paiement n'a jamais été autorisé ne garde pas le code : à la tentative suivante du même client, le code est libéré et le crédit débité lui est rendu.

## Réglage

`CODE_RETOUR_ACTIF` (variable serveur). Seule la valeur `true` active le code. Si elle est absente ou a une autre valeur, le code est désactivé.

Réglage désactivé :

- l'API `/api/code-retour` répond 404 ;
- le tunnel est strictement celui d'avant (aucun champ, aucun fournisseur ajouté, aucune requête de plus) ;
- le serveur ignore le code saisi et ne recontrôle rien au paiement. Les tables `ReturnCode` et `ReturnCodeUse` ne sont pas lues.

Une demande déjà remisée reste contrôlée à l'acceptation, même si le réglage a été coupé depuis.

Le réglage est lu au rendu de la mise en page `src/app/(site)/booking/layout.tsx`. Un changement de valeur demande un nouveau déploiement.

## Mise en service

1. Confirmer le nom du code (`RETURN_CODE_NAME`, `src/lib/code-retour-texts.ts`).
2. Appliquer la migration `prisma/migrations/20261221170000_add_return_code`. Elle ajoute la valeur `RETURN_CODE`, les tables `ReturnCode` et `ReturnCodeUse`, et la colonne `Booking.returnCodePlan`. Pour revenir en arrière, utiliser le `down.sql` du même dossier.
3. Enregistrer les codes envoyés dans `ReturnCode` (code, client, e-mail, date d'envoi, échéance). L'envoi lui-même ne fait pas partie du site.
4. Définir `CODE_RETOUR_ACTIF=true`, puis redéployer.

## Textes

Le français reprend C1 à C4 du document v2/25 tels quels. L'anglais, l'espagnol et l'allemand de C1 à C4 viennent du document v2/26. Les libellés viennent des documents v2/22 et v2/24. Une seule phrase est nouvelle et provisoire : « Prix de la nuit ». Les échéances s'affichent à l'heure de Paris, localisées, sans arrondi à minuit. Tous les textes sont dans `src/lib/code-retour-texts.ts`. Le projet d'article 6 des CGV n'est pas publié : la page CGV est inchangée.
