# Retard à la reprise

En garderie (`DAY_CARE`) et en hébergement (`BOARDING`), un supplément est possible quand un animal est repris en retard. L'équipe voit le calcul, puis offre ou valide. Rien n'est débité à la saisie.

## Règle

- 15 minutes gratuites après l'heure de reprise confirmée, puis 5 € par heure commencée.
- Plafond par reprise : 45 € pour un chien, 35 € pour un chat, 45 € au total pour un chien et un chat repris ensemble. Un seul supplément par reprise.
- En garderie comme en hébergement (un seul lieu), les réservations d'un même client reprises ensemble forment une reprise commune : même jour de référence, report compris, ou périodes de retard qui se recouvrent. Le jour prévu à la réservation ne suffit pas, car un report a pu le déplacer. Elles partagent le supplément et le plafond : le montant dû sur l'une est le supplément commun, plafonné, moins ce qui est débité ou en cours sur l'autre.
- Reprise prévue à 18:00 : jusqu'à 18:15 → 0 € ; de 18:16 à 19:15 → 5 € ; 19:16 → 10 €.
- Le temps compté est le temps réellement écoulé (minuit, changement d'heure). Une heure manquante ou qui existe deux fois suspend le calcul.
- Un report convenu, ou la fin d'une période déjà réglée, remplace l'horaire de référence, avec une trace obligatoire. Un simple avertissement ne change rien.

Le calcul est dans `src/lib/retard-reprise.ts`, les décisions dans `src/lib/retard-reprise-server.ts`.

## Accord

- Une case distincte des CGV et du solde, jamais cochée d'avance, affiche le seul plafond de la réservation. Elle est contrôlée à l'écran, à la création de la demande et au paiement.
- `LatePickupConsent` conserve le texte exact, la langue, la clause, la version, la date et la carte du paiement de la réservation.
- Une réservation sans accord, ou dont la version est absente ou antérieure, n'ouvre droit à aucun supplément, et son rappel ne change pas. Les réservations directes n'ont ni accord ni carte.

## Débit

- `LatePickupFee` a une clé unique sur la réservation et le jour de reprise : une seule décision, même en double clic. Stripe reçoit aussi une clé d'idempotence. Sur une réservation de plusieurs jours, un retard déjà traité avec un autre jour ne peut pas être décidé une seconde fois.
- Pour une reprise commune, un verrou PostgreSQL par client couvre le calcul du reste dû et l'écriture de la décision, avant l'appel à Stripe. Deux validations simultanées ne dépassent jamais le plafond.
- Un paiement refusé sur l'autre réservation est d'abord fermé chez Stripe. S'il ne peut pas l'être, aucun nouveau débit n'est lancé.
- États : `PROCESSING` (paiement à vérifier), `CHARGED`, `REFUSED`, `WAIVED` (offert).
- Un refus, une authentification demandée ou une carte absente est signalé, sans nouvelle tentative. Le paiement refusé est fermé chez Stripe.
- Un paiement annulé chez Stripe (`payment_intent.canceled`) passe la décision en `REFUSED`, même réglage désactivé.
- Une issue inconnue reste « Paiement à vérifier ». Le bouton lit Stripe (toutes les pages de paiements), sans jamais relancer le débit.
- Un supplément offert bloque tout débit pour cette reprise, y compris sur l'autre réservation d'une reprise commune.
- L'e-mail part une seule fois, après la confirmation du débit ou l'offre. Un échec d'envoi peut être renvoyé et ne touche pas au paiement.

Ce débit est séparé de l'ancien mécanisme des suppléments, qui reste coupé.

## Suppression d'une réservation

Une réservation portant une décision (débit, refus ou offre) ne peut plus être supprimée, même réglage désactivé. L'API de l'équipe répond 409 avec un message clair, sans rien effacer. Le nettoyage quotidien et la session de paiement expirée la conservent. La base refuse aussi (`ON DELETE RESTRICT` sur `LatePickupFee`), et l'accord reste. Sans décision, l'accord est supprimé avec la demande abandonnée.

## Réglage

`RETARD_REPRISE_ACTIF` (variable serveur). Seule la valeur `true` active le retard à la reprise.

Réglage désactivé : pas de case, pas d'encadré sur les tarifs, CGV et version des CGV inchangées, rappel inchangé, aucune action dans l'administration, API de l'équipe en 404, aucun accord ni débit. `LatePickupFee` est seulement lue pour interdire une suppression (sans effet si la table n'existe pas encore). Seule l'issue d'un débit déjà lancé est encore enregistrée par le webhook.

Le réglage est lu au rendu des pages : un changement de valeur demande un nouveau déploiement.

## Mise en service

1. Faire relire les textes et les traductions, dont la clause des CGV.
2. Mettre à jour la date de version (`LATE_PICKUP_LEGAL_DOCUMENT_VERSION` et son libellé) au jour de l'activation, ainsi que l'archive `docs/legal/cgv-3-bis-2026-12-24-source.txt`.
3. Appliquer la migration `prisma/migrations/20261224090000_add_late_pickup` (deux tables nouvelles, rien de modifié). Pour revenir en arrière, utiliser le `down.sql` du même dossier.
4. Vérifier que le webhook Stripe reçoit `payment_intent.succeeded`, `payment_intent.payment_failed` et `payment_intent.canceled`.
5. Définir `RETARD_REPRISE_ACTIF=true`, puis redéployer.

Si le réglage est activé avant la migration, le paiement d'une garderie ou d'un hébergement échoue avant toute session Stripe. Les rappels partent sans le barème.

## Textes

Textes de l'interface, du rappel et de l'e-mail : `src/lib/retard-reprise-texts.ts`. Clauses des CGV : `src/lib/legal-late-pickup.ts`.
