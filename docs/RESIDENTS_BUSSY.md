# Offre résidents de Bussy-Saint-Georges

Un habitant de Bussy-Saint-Georges économise 10 % sur sa première visite à domicile ou sa première garderie. L'offre vaut une seule fois.

## Règle

- Remise : 10 % (`RESIDENT_OFFER_RATE`) du prix hors options et suppléments, avant remise, arrondie au centime une seule fois. Exemples : 35,00 € → 31,50 € ; 15,00 € → 13,50 €.
- Prestations : visite à domicile (`DROP_IN`) et garderie (`DAY_CARE`). Hébergement et garde à domicile sont exclus (`RESIDENT_OFFER_SERVICES`).
- Usage unique, les deux prestations confondues. La clé est l'e-mail normalisé : table `ResidentOfferUse`, clé unique `emailKey` (et `bookingId`). Une simulation sans compte puis un compte créé avec le même e-mail donnent la même clé. Les comptes liés (même e-mail en minuscules ou même téléphone) sont aussi contrôlés, comme pour l'offre 1re réservation.
- Rien n'est consommé à la simulation, ni quand la déclaration de commune échoue : l'offre reste disponible et le client peut corriger son adresse ou l'utiliser plus tard. La ligne est écrite à l'autorisation du paiement (webhook) ou, à défaut, à l'acceptation de la demande.
- Deux demandes simultanées : la première autorisation reçue obtient l'offre. L'autre demande est signalée dans l'administration (« Offre résidents déjà utilisée : à refuser ») et son acceptation est bloquée. Une demande refusée, expirée ou annulée avant acceptation libère l'offre.
- Une seule remise, la plus avantageuse (`selectBestBookingDiscount`, candidat `RESIDENT`). Options et suppléments restent hors remise. Le supplément de dernière minute (`LAST_MINUTE_FEE`) et le crédit de parrainage restent des constantes inchangées.

## Commune déclarée (méthode R2, à l'essai)

Méthode retenue à l'essai : la résidence repose sur la commune déclarée par le client, lue dans l'adresse de résidence qu'il saisit (`checkResidentCommune`, `src/lib/residents.ts`). Aucune vérification d'adresse supplémentaire n'est faite.

- Acceptée : « Bussy-Saint-Georges » ou « Bussy Saint Georges », sans tenir compte des majuscules ni des espaces en trop.
- Le code postal 77600 seul ne suffit jamais : il couvre plusieurs communes.
- Commune absente, incohérente (autre code postal que 77600) ou ambiguë (« Bussy-St-Georges », « Bussy » seul) : texte R2 avec « Modifier l’adresse » et « Continuer sans la remise locale ».
- Autre commune identifiée : texte R3, tarif habituel.
- Aucun justificatif n'est demandé. Cette lecture ne prouve pas le domicile : elle repose sur la déclaration du client. L'adresse déclarée est recopiée dans la note de la demande pour l'administration, avec la mention « commune déclarée par le client, essai ».

## Réglage

`RESIDENTS_BUSSY_ACTIF` (variable serveur). Seule la valeur `true` active l'offre. Si elle est absente ou a une autre valeur, l'offre est désactivée.

Réglage désactivé :

- l'API `/api/residents` répond 404 ;
- le tunnel est strictement celui d'avant (aucune carte, aucun fournisseur ajouté, aucune requête de plus) ;
- le serveur ignore l'adresse de résidence, n'accorde jamais la remise et ne recontrôle rien au paiement. La table `ResidentOfferUse` n'est pas lue.

Une demande déjà remisée reste contrôlée à l'acceptation, même si le réglage a été coupé depuis.

Le réglage est lu au rendu de la mise en page `src/app/(site)/booking/layout.tsx`. Un changement de valeur demande un nouveau déploiement.

## Mise en service

1. Appliquer la migration `prisma/migrations/20261221160000_add_resident_offer`. Elle ajoute la valeur `RESIDENT` et la table `ResidentOfferUse`. Pour revenir en arrière, utiliser le `down.sql` du même dossier.
2. Définir `RESIDENTS_BUSSY_ACTIF=true`, puis redéployer.

## Contrôles côté serveur

- Le prix est recalculé à la création de la demande (`/api/bookings`) avec la même lecture de la commune déclarée et le contrôle d'usage unique (`src/lib/residents-server.ts`).
- Au paiement (`/api/stripe/checkout`), l'offre est recontrôlée sous verrou. Si une autre réservation l'a consommée, la réponse est 409 `RESIDENT_LOST`, aucune session n'est ouverte, et le tunnel affiche le texte R4 avec « Continuer au tarif habituel ».

## Textes

Le français vient de la planche 21 (R1 à R4 et libellés). L'anglais, l'espagnol et l'allemand viennent des documents v2/22 et v2/24. Tous les textes sont dans `src/lib/residents-texts.ts`. Les projets d'articles 5 et 6 des CGV ne sont pas publiés : la page CGV est inchangée.
