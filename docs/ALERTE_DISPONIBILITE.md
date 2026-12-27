# Alerte de disponibilité

Quand une période demandée est complète dans le calendrier du tunnel (hébergement, garderie de jour, garde à domicile), le visiteur peut laisser son adresse pour être prévenu une seule fois si toute la période se libère. Rien n'est réservé ni bloqué : le lien reçu ramène dans le tunnel, qui recalcule disponibilité et prix côté serveur comme pour toute demande.

## Réglage

`ALERTE_DISPONIBILITE_ACTIVE` (variable serveur). Seule la valeur `true` active la fonctionnalité ; absente ou autre valeur, elle est désactivée.

Réglage désactivé :

- le tunnel est strictement celui d'avant (aucune offre sous le calendrier, aucun fournisseur ajouté) ;
- les pages `/alerte/confirmer`, `/alerte/desinscription`, `/alerte/disponibilites` répondent 404 ;
- les routes `/api/alertes-disponibilite/*` et `/api/cron/availability-alerts` répondent 404.

Le tunnel lit le réglage au rendu de `src/app/(site)/booking/layout.tsx`. Cette page pouvant être générée à la construction, un changement de valeur demande un nouveau déploiement.

## Mise en service

1. Appliquer la migration `prisma/migrations/20261221120000_add_availability_alerts` (table `AvailabilityAlert`, ajout seul). Retour arrière : `down.sql` du même dossier.
2. Définir `ALERTE_DISPONIBILITE_ACTIVE=true`, puis redéployer.
3. Brancher le traitement (voir ci-dessous). Aucune tâche planifiée n'est ajoutée dans `vercel.json`.

## Traitement

`processAvailabilityAlerts` (`src/lib/availability-alert.ts`) est une fonction appelable. Exposée par `GET /api/cron/availability-alerts` avec l'en-tête `Authorization: Bearer <CRON_SECRET>`. Chaque passage :

1. supprime les alertes dont le début est atteint ;
2. pour chaque alerte confirmée, vérifie que toute la période est libre (même règle que le tunnel) ;
3. réserve l'alerte par une mise à jour conditionnelle : deux passages simultanés ne produisent qu'un envoi ;
4. revérifie la disponibilité juste avant l'envoi ;
5. envoie l'e-mail (clé d'idempotence par alerte), puis efface l'adresse.

## Règles

- Case de consentement vide par défaut, adresse confirmée par e-mail avant toute alerte.
- Une seule alerte par adresse et par recherche identique (service, animaux, dates).
- Aucune alerte si la période n'est que partiellement libre.
- Désinscription sans connexion dès le premier e-mail ; elle supprime la ligne. Le lien de désinscription est le même à chaque renvoi de la confirmation (HMAC de la recherche avec `AUTH_SECRET`).
- La tâche quotidienne `/api/cron/cleanup-bookings` supprime aussi les alertes dont le début est atteint, même si le traitement n'est pas branché ou si le réglage est coupé.
- La politique de confidentialité décrit l'alerte seulement quand le réglage est actif.
- Coordonnées supprimées à la désinscription, à l'envoi de l'alerte ou au début de la période demandée. Le journal des e-mails garde l'adresse masquée.
- Lien de l'alerte sans adresse, utilisable jusqu'à 24 h après l'envoi ou jusqu'au début de la période, au premier des deux termes. Lien expiré et place reprise sont distingués ; une nouvelle alerte n'est proposée que si la période est toujours complète.
- Jetons aléatoires, stockés sous forme d'empreinte, transmis après le `#` du lien.

## Textes

Français : textes A1 à A10. Anglais, espagnol et allemand : propositions à relire. Tous dans `src/lib/availability-alert-texts.ts`.
