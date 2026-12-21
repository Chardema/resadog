# Nuit isolée

Hébergement d'un seul animal : une nuit libre entre deux nuits occupées est remisée de 15 % si elle est réservée seule.

## Règle

- Nuit libre dont la veille et le lendemain sont occupés par une garde. Un blocage manuel de l'équipe n'est pas une nuit occupée (choix prudent, à confirmer).
- Réservable seule de J-7 à J inclus, en jours du calendrier de Paris (J-8 exclu), avec un début encore à venir.
- Exclus : deux nuits libres consécutives, les séjours de plusieurs nuits, plusieurs animaux, les autres prestations.
- Chien 45 € → 38,25 €, chat 35 € → 29,75 €, hors suppléments.
- Supplément de dernière minute (`LAST_MINUTE_FEE`, 10 €) : facturé une seule fois, ajouté après la remise, sans remise sur lui. À exactement 24 h avant le début : aucun supplément (chien 38,25 €, chat 29,75 €). À 23 h 59 avant : chien 48,25 €, chat 39,75 €.
- Une seule remise : la plus avantageuse face à la longue durée, au 10 % hébergement, à la fidélité, à Premium et aux codes (`selectBestBookingDiscount`, candidat `ISOLATED_NIGHT`). Un code non retenu n'est pas consommé.
- Options et suppléments restent hors remise. Grilles tarifaires distinctes.

## Réglage

`NUIT_ISOLEE_ACTIVE` (variable serveur). Seule la valeur `true` active la fonctionnalité ; absente ou autre valeur, elle est désactivée.

Réglage désactivé :

- le tunnel est strictement celui d'avant (aucun repère, aucun récapitulatif, aucun fournisseur ajouté, aucune requête de plus) ;
- le serveur n'accorde jamais la remise et ne lit pas les nuits voisines ;
- le champ `expectIsolatedNight` d'une demande est sans effet.

Le tunnel lit le réglage au rendu de `src/app/(site)/booking/layout.tsx`. Un changement de valeur demande un nouveau déploiement.

## Mise en service

1. Appliquer la migration `prisma/migrations/20261221140000_add_isolated_night_discount_source` (valeur `ISOLATED_NIGHT` de `BookingDiscountSource`, ajout seul). Retour arrière : `down.sql` du même dossier.
2. Définir `NUIT_ISOLEE_ACTIVE=true`, puis redéployer.

## Contrôles côté serveur

- Éligibilité décidée par le serveur seul, d'après le calendrier réel (`src/lib/nuit-isolee-server.ts`, règle de disponibilité unique du site). Le navigateur envoie seulement `expectIsolatedNight`.
- Une nuit voisine se libère avant l'envoi : 409 `ISOLATED_NIGHT_CHANGED` avec le nouveau total, texte I3, et accord redemandé (« Voir le nouveau total »). Aucune réservation n'est créée.
- Au paiement, les trois nuits sont relues : nuit choisie prise, paiement interrompu (409 `ISOLATED_NIGHT_TAKEN`, texte N3) ; voisine libérée, 409 `ISOLATED_NIGHT_LOST` (texte I3) et prix sans la remise à revalider. Comme pour l'offre 1re réservation, la demande en attente d'avant reste en attente.
- Le calendrier public est en cache : le repère du tunnel peut retarder, d'où le recontrôle serveur.
- L'ouverture d'un lien n'appelle pas Stripe dans le flux de la nuit supplémentaire (ticket 2) ; la nuit isolée n'ajoute aucun lien ni aucun débit.

## Textes

Français : planche 19 (I1 à I3 et libellés). Anglais, espagnol et allemand : documents v2/22. Les phrases ajoutées sont listées dans le fichier de relecture. Tous dans `src/lib/nuit-isolee-texts.ts`.
