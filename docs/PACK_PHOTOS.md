# Pack photos

Option à prix fixe pour les hébergements et les garderies : 8 à 10 photos livrées sous 72 h après la fin de la garde. Un pack au plus par réservation. Les nouvelles envoyées pendant la garde restent incluses.

## Réglage

`PACK_PHOTOS_ACTIVE` (variable serveur). Seule la valeur `true` ouvre les propositions et les achats. Absente ou autre valeur :

- aucune proposition sur la confirmation, dans l'historique, dans l'e-mail de confirmation ni dans le rappel de la veille ;
- un achat demandé directement à la route est refusé (409, `DISABLED`) ;
- les packs déjà pris restent suivis : webhook, acceptation, remboursement, livraison et tâche quotidienne fonctionnent toujours.

## Mise en service

1. Faire relire la case d'accord et les textes (`src/lib/photo-pack-texts.ts`) ainsi que les conditions de vente et la confidentialité (`src/lib/photo-pack-legal.ts`). Ces dernières s'affichent d'elles-mêmes avec la variable ; la date de version des pages légales ne change pas toute seule.
2. Appliquer les migrations `20261222100000_add_photo_pack` (trois tables) et `20261224100000_add_photo_pack_terms` (trois colonnes), en ajout seul, avant de déployer le code. Retour arrière : `down.sql` de chaque dossier, du plus récent au plus ancien ; il supprime aussi l'historique des packs.
3. Définir `PACK_PHOTOS_ACTIVE=true`, puis redéployer.

Aucun événement Stripe nouveau n'est à activer si `checkout.session.completed`, `checkout.session.expired`, `payment_intent.succeeded`, `payment_intent.canceled`, `payment_intent.payment_failed`, `charge.expired`, `refund.updated` et `refund.failed` sont déjà envoyés au webhook.

## Nom et prix

- `PHOTO_PACK_PRICE_CENTS` et `PHOTO_PACK_NAMES` dans `src/lib/photo-pack.ts`. Le prix est copié sur le pack à sa création : un changement ne touche pas les packs déjà pris.
- Le prix envoyé par l'écran est ignoré. Aucune remise, aucun point de fidélité, aucun effet sur l'acompte.
- `PHOTO_PACK_CONSENT_VERSION` est enregistrée avec la date de l'accord : la changer dès que le texte de la case change.
- L'achat enregistre aussi `cgvVersion` (date de version des pages légales) et `termsVersion` (`PHOTO_PACK_TERMS_VERSION`, à changer dès que l'article 5 bis change). Un lien vers cet article est affiché sous la case.

## Paiement

Le pack a sa propre page Checkout et son propre PaymentIntent. Ses métadonnées sont `type=photo_pack`, `photoPackId` et `attempt`, sans identifiant de réservation : aucune branche du webhook propre à la garde ne peut le traiter.

| Garde | Pack |
| --- | --- |
| En attente | Autorisé, débité dans la requête d'acceptation, après la garde |
| Acceptée | Payé tout de suite |
| Refusée, expirée ou annulée avant acceptation | Autorisation libérée |
| Annulée après acceptation, ou non-présentation | Remboursé à 100 %, même si une retenue s'applique à la garde |

Un seul règlement (`settlePhotoPackForBooking`, `src/lib/photo-pack-server.ts`) relit le PaymentIntent dans Stripe et l'état de la garde sous verrou, puis applique ce tableau. Le webhook, l'acceptation, chaque chemin d'annulation et la tâche quotidienne l'appellent : un événement en double, en retard ou perdu mène au même état.

- Débit du pack refusé à l'acceptation : la garde reste acceptée, le pack est retiré, le client et l'équipe sont prévenus.
- Panne passagère de Stripe : le pack reste autorisé et la tâche quotidienne (`/api/cron/cleanup-bookings`) reprend.
- Remboursement refusé : le pack reste payé, signalé à l'équipe, repris le lendemain.
- Une réservation dont le pack est payé ne peut pas être supprimée.

## Livraison

L'équipe envoie les photos sur SwissTransfer et colle l'adresse dans l'administration, avec deux contrôles : au moins 8 photos nettes, aucune position GPS. Le lien vaut toujours 15 jours : le transfert doit être créé le jour même, pour 15 jours. Le site ne stocke et n'envoie aucun fichier.

L'adresse n'est rendue que par `/api/bookings/[bookingId]/photo-pack/telecharger`, au client propriétaire connecté, sans cache. Elle ne figure dans aucun e-mail, journal ou événement de mesure. Un rappel part une fois, trois jours avant l'expiration ; une tâche manquée est rattrapée jusqu'à la veille.

- Avant l'expiration, l'équipe peut corriger le lien : la date ne change pas.
- Après l'expiration, un seul nouveau lien, sans paiement, pour 15 jours. L'équipe note la date de la demande du client, qui doit être dans le mois suivant l'expiration. Le serveur refuse tout autre cas. Chaque remplacement est daté et signé.
- Un pack remboursé après la livraison reste téléchargeable jusqu'à sa date, rappel compris. Aucun nouveau lien ensuite.

Délai de 72 h : la tâche quotidienne écrit à l'équipe dans les 24 h qui précèdent la fin du délai si rien n'est livré, puis chaque jour tant que le remboursement dû n'est pas fait, même si une livraison a lieu en retard. Un e-mail non parti est compté dans `errors` et reprend le lendemain. Le panneau garde l'alerte. Le remboursement reste une action de l'équipe : le site ne rembourse pas tout seul.

## Mesure

`PhotoPackEvent` compte `SHOWN`, `ADD`, `DECLINED`, `PAID` et `DOWNLOAD` par emplacement. La conversion Google Ads de la réservation n'est pas modifiée.

## Tests

`src/lib/__tests__/photo-pack.test.ts` (règles, textes, écran) et `src/lib/__tests__/photo-pack-server.test.ts` (paiement, webhook, annulations, livraison ; base locale migrée et `AUTH_DB_TESTS=1`, Stripe et e-mails simulés).
