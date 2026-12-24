import { buildMetadata } from "@/lib/seo";
import Link from "next/link";
import {
  LAST_MINUTE_DESCRIPTION,
  CAT_VISIT_PRICING_DESCRIPTION,
  OTHER_ANIMAL_PRICING_DESCRIPTION,
  EXTENDED_DAY_CARE_NOTICE,
  EXTRA_DURATION,
  getServiceDisplayPrice,
  HOUSE_SITTING_DURATION_TIERS,
  LONG_BOARDING_DISCOUNT_RATE,
  LONG_BOARDING_MIN_PERIODS,
  YOUNG_ANIMAL_SURCHARGE,
} from "@/lib/pricing";
import { getLegalDocumentVersionLabel, LEGAL_INFORMATION, PREMIUM_COMMITMENT_VERSION_LABEL } from "@/lib/legal";
import { isPaymentPlanEnabled } from "@/lib/payment-plan";
import { PREMIUM_SUBSCRIPTION } from "@/lib/subscription-pricing";
import { isOfferLive } from "@/lib/offers";
import { CGV_HOURS_GAP_CLAUSE } from "@/lib/legal-hours-gap";
import { HoursGapClauseTranslation } from "@/components/legal/HoursGapClauseTranslation";
import { PhotoPackTariffTranslation, PhotoPackConditionsTranslation, PhotoPackLoyaltyTranslation } from "@/components/legal/PhotoPackTranslation";
import { isPhotoPackEnabled } from "@/lib/photo-pack";
import { PHOTO_PACK_LEGAL } from "@/lib/photo-pack-legal";

export const metadata = buildMetadata({
  title: "Conditions générales de vente (CGV)",
  description: "Conditions générales de vente de La Patte Dorée.",
  path: "/legal/cgv",
  noIndex: true,
});

export default function CGVPage() {
  const boarding = getServiceDisplayPrice("BOARDING");
  const dayCare = getServiceDisplayPrice("DAY_CARE");
  const dropIn = getServiceDisplayPrice("DROP_IN");
  const walking = getServiceDisplayPrice("DOG_WALKING");
  const mediatorName = process.env.CONSUMER_MEDIATOR_NAME;
  const mediatorAddress = process.env.CONSUMER_MEDIATOR_ADDRESS;
  const mediatorUrl = process.env.CONSUMER_MEDIATOR_URL;
  // Clauses du paiement en deux fois (spec 07) : publiées seulement avec le plan.
  const depositPlan = isPaymentPlanEnabled();
  // Clauses des offres ciblées : publiées seulement avec l'offre active.
  const weekdayOffer = isOfferLive("WEEKDAY");
  const firstBookingOffer = isOfferLive("FIRST_BOOKING");
  const dayPackOffer = isOfferLive("DAY_PACK");
  // Pack photos : conditions publiées seulement avec l’option.
  const photoPack = isPhotoPackEnabled();
  const packLegal = PHOTO_PACK_LEGAL.fr;

  return (
    <div data-no-translate className="min-h-screen bg-[#FDFbf7] py-20">
      <div className="container mx-auto max-w-4xl px-6">
        <h1 className="mb-3 text-4xl font-extrabold text-gray-900">Conditions générales de vente (CGV)</h1>
        <p className="mb-8 text-sm text-gray-500">Version en vigueur au {getLegalDocumentVersionLabel()}</p>

        <div className="space-y-8 rounded-[2rem] bg-white p-8 text-gray-700 shadow-sm md:p-12">
          <section>
            <h2 className="mb-4 text-2xl font-bold text-gray-900">1. Prestataire et champ d’application</h2>
            <p>
              Les présentes CGV encadrent les prestations proposées sous l’appellation <strong>{LEGAL_INFORMATION.brandName}</strong> par <strong>{LEGAL_INFORMATION.commercialName}</strong>, entreprise individuelle immatriculée au RNE sous le SIREN {LEGAL_INFORMATION.siren} (SIRET {LEGAL_INFORMATION.siret}), à l’adresse {LEGAL_INFORMATION.address}.
            </p>
            <p className="mt-2 text-sm text-gray-500">Identité légale de l’exploitante : {LEGAL_INFORMATION.ownerName}.</p>
            <p className="mt-3">
              L’activité déclarée comprend la garde d’animaux, les visites et promenades ainsi que les soins courants nécessaires aux animaux confiés. Elle n’inclut ni acte vétérinaire ni prestation de toilettage.
            </p>
            <p className="mt-3">
              Contact : <a className="font-semibold text-orange-700 underline" href={`mailto:${LEGAL_INFORMATION.contactEmail}`}>{LEGAL_INFORMATION.contactEmail}</a>
              {" · "}
              <a className="font-semibold text-orange-700 underline" href={`tel:${LEGAL_INFORMATION.phoneE164}`}>{LEGAL_INFORMATION.phone}</a>.
            </p>
          </section>

          <section>
            <h2 className="mb-4 text-2xl font-bold text-gray-900">2. Réservation, exécution et paiement</h2>
            <p>
              Toute demande effectuée sur {LEGAL_INFORMATION.brandName} est soumise à validation, notamment selon les disponibilités, le lieu de la prestation, le profil de l’animal et sa compatibilité avec les conditions d’accueil. Une autorisation bancaire est prise au moment de la réservation via Stripe. Le débit est effectué uniquement après confirmation de la disponibilité, en principe sous 48 heures.
            </p>
            <p className="mt-3">
              Avant le paiement, le client reçoit un récapitulatif des dates, horaires, animaux, prestations, remises et du montant total. Il doit vérifier ces informations et accepter la version en vigueur des présentes CGV.
            </p>
            {depositPlan && (
              <div id="acompte-solde" className="mt-5">
                <h3 className="mb-3 text-xl font-bold text-gray-900">Paiement en deux fois : acompte et solde</h3>
                <p>
                  Pour une réservation d’hébergement, de garde au domicile, de garderie ou de visites dont le montant total atteint au moins 100 € et dont le début intervient au moins 14 jours après la demande, le paiement s’effectue en deux fois. Les autres réservations sont réglées en une fois, comme indiqué ci-dessus. Le mode de paiement applicable, le montant de l’acompte, le montant du solde et la date de son prélèvement sont affichés avant l’envoi de la demande.
                </p>
                <ul className="mt-3 list-disc space-y-2 pl-5">
                  <li><strong>Acompte :</strong> 30 % du montant total, arrondi à l’euro supérieur. Il fait l’objet d’une autorisation bancaire lors de la demande et n’est débité qu’après acceptation de la réservation. Si la demande est refusée ou n’est pas acceptée à temps, l’autorisation est libérée sans frais. La somme versée constitue un acompte et non des arrhes : son sort en cas d’annulation est fixé à l’article 3.</li>
                  <li><strong>Solde :</strong> montant total diminué de l’acompte et, le cas échéant, des intérêts légaux mentionnés à l’article 3. Il est prélevé automatiquement 7 jours avant le début de la prestation, sur la carte enregistrée lors de la demande. Un rappel est adressé par e-mail environ 14 jours avant le début.</li>
                  <li><strong>Autorisation de prélèvement du solde :</strong> en cochant la case dédiée avant le paiement, le client autorise {LEGAL_INFORMATION.commercialName} à prélever le solde, au montant et à la date affichés, sur la carte enregistrée, sans autre action de sa part. Cette autorisation porte sur ce seul prélèvement. Sa date et son heure, le montant, la date prévue et la version des CGV acceptée sont conservés comme preuve. Le client y met fin en annulant la réservation selon l’article 3 ; aucun autre débit n’est effectué sur cette carte sans son accord.</li>
                  <li><strong>Échec du prélèvement :</strong> si la banque refuse le paiement ou demande une authentification, le client est prévenu par e-mail et peut régler le solde en ligne depuis son espace client. De nouvelles tentatives et des rappels peuvent avoir lieu. À défaut de paiement 2 jours avant le début, à 12 h (heure de Paris), la réservation est annulée et l’acompte reste acquis, sous réserve des droits légaux du client.</li>
                  <li><strong>Facture :</strong> une facture unique est émise après le paiement du solde ; elle mentionne l’acompte déduit.</li>
                </ul>
              </div>
            )}
          </section>

          <section>
            <h2 className="mb-4 text-2xl font-bold text-gray-900">3. Annulation et droit de rétractation</h2>
            <div className="rounded-r-lg border-l-4 border-orange-500 bg-orange-50 p-4">
              <p className="font-bold text-orange-800">Annulation gratuite au moins 48 h avant le début</p>
              <p className="mt-1 text-sm text-orange-700">La demande peut être annulée depuis l’espace client. Cette règle de remboursement est identique pour tous les clients.</p>
            </div>
            <ul className="mt-4 list-disc space-y-2 pl-5">
              <li><strong>Au moins 48 h avant :</strong> remboursement intégral ou libération de l’autorisation bancaire.</li>
              <li><strong>Moins de 48 h avant :</strong> 50 % du montant total est retenu.</li>
              <li><strong>Avantage Premium de report :</strong> le client Premium peut demander en priorité un report sans frais au moins 24 h avant le début. Le report dépend des disponibilités et ne constitue pas une annulation remboursable. Si aucun nouveau créneau n’est accepté, les règles d’annulation ci-dessus restent applicables.</li>
              {dayPackOffer && (
                <li><strong>Forfait garderie 5 jours :</strong> le forfait forme une seule réservation. Il ne peut être annulé qu’en totalité, selon les règles d’annulation du présent article applicables à cette réservation, calculées sur son montant total. Un jour isolé ne peut être ni annulé, ni reporté, ni remboursé séparément.</li>
              )}
              <li><strong>Non-présentation :</strong> une indemnité correspondant au préjudice justifié (créneau immobilisé, temps mobilisé et impossibilité de réattribuer la place), déduction faite des coûts économisés et des sommes obtenues par une réattribution, peut être retenue dans la limite du prix réservé. Aucun remboursement n’est effectué si cette indemnité justifiée couvre la totalité du montant encaissé. Sinon, la différence est remboursée. Aucun prélèvement supplémentaire n’est automatique.</li>
            </ul>
            {depositPlan && (
              <div id="annulation-acompte" className="mt-6">
                <h3 className="mb-3 text-xl font-bold text-gray-900">Réservations payées en deux fois (acompte et solde)</h3>
                <p>Les règles ci-dessus concernent les réservations réglées en une fois. Pour une réservation payée en deux fois, l’annulation par le client suit le barème suivant :</p>
                <ul className="mt-3 list-disc space-y-2 pl-5">
                  <li><strong>Au moins 7 jours avant le début :</strong> annulation gratuite. L’autorisation de l’acompte est libérée ou l’acompte est remboursé intégralement ; le solde n’est pas prélevé.</li>
                  <li><strong>Entre 7 jours et 48 h avant le début :</strong> l’acompte est conservé. Le solde, s’il a déjà été prélevé, est remboursé.</li>
                  <li><strong>Moins de 48 h avant le début :</strong> 50 % du montant total est retenu, acompte compris. Le surplus déjà encaissé est remboursé.</li>
                  <li><strong>Annulation par {LEGAL_INFORMATION.commercialName} :</strong> l’acompte et le solde éventuellement prélevé sont remboursés intégralement. La somme versée étant un acompte et non des arrhes, elle n’est pas restituée au double.</li>
                  <li><strong>Solde impayé à la date limite :</strong> la réservation est annulée dans les conditions de l’article 2 et l’acompte reste acquis.</li>
                  <li><strong>Non-présentation :</strong> la règle de non-présentation ci-dessus s’applique, dans la limite des sommes encaissées (acompte et, le cas échéant, solde). Aucun prélèvement supplémentaire n’est automatique.</li>
                </ul>
                <p className="mt-3">
                  <strong>Intérêts sur l’acompte :</strong> conformément à l’article L214-2 du Code de la consommation, lorsque la prestation est exécutée plus de trois mois après le versement de l’acompte, celui-ci porte intérêt au taux légal à compter de l’expiration de ce délai de trois mois et jusqu’à l’exécution de la prestation. Ces intérêts sont déduits du solde.
                </p>
                <p className="mt-3">
                  <strong>Rétractation :</strong> ce barème s’applique sans préjudice du droit de rétractation décrit ci-dessous. Si le client se rétracte dans le délai légal de quatorze jours, l’acompte et toute somme versée lui sont remboursés intégralement, au plus tard quatorze jours après la rétractation, sous réserve du montant proportionnel au service déjà exécuté à sa demande.
                </p>
              </div>
            )}
            <p className="mt-4">
              Cette politique commerciale s’applique sans préjudice du droit légal de rétractation lorsqu’il est applicable. Pour un contrat conclu à distance, le consommateur dispose en principe de quatorze jours à compter de sa conclusion. S’il demande que la prestation commence avant la fin de ce délai, un montant proportionnel au service déjà exécuté peut rester dû. Le droit de rétractation ne disparaît après exécution complète qu’avec l’accord préalable exprès du consommateur et sa reconnaissance expresse de cette perte.
            </p>
          </section>

          <section id="horaires-retards">
            <h2 className="mb-4 text-2xl font-bold text-gray-900">3 bis. Horaires, retards et absence au dépôt</h2>
            <p>Les horaires confirmés sont exprimés dans le fuseau Europe/Paris. Toute modification nécessite l’accord de l’équipe. Le client prévient dès qu’un retard est prévisible au {LEGAL_INFORMATION.phone} ou à {LEGAL_INFORMATION.contactEmail}.</p>
            {/* À faire relire par un juriste avant fusion : écart à payer quand les nouveaux horaires d’une garderie font monter le prix (src/lib/legal-hours-gap.ts). */}
            <div id="garderie-ecart" className="mt-3">
              <p><strong>{CGV_HOURS_GAP_CLAUSE.fr.label}</strong> {CGV_HOURS_GAP_CLAUSE.fr.text}</p>
              <HoursGapClauseTranslation />
            </div>
            <p className="mt-3"><strong>Au dépôt chez MM Services :</strong> une attente de 30 minutes est prévue à compter de l’heure convenue. En l’absence de présentation et de nouvelles, l’équipe adresse une relance écrite demandant au client de se présenter ou de la contacter dans un délai raisonnable, indiqué dans le message et adapté aux circonstances. Cette relance précise qu’à défaut la réservation pourra être annulée pour non-présentation. L’expiration des 30 minutes ne suffit pas à elle seule : le délai de la relance doit aussi être écoulé. L’annulation est décidée manuellement, après vérification des échanges et notification écrite de la décision et de ses motifs.</p>
            <p className="mt-3">Si un nouvel horaire est accepté, la prestation se termine à l’heure initialement prévue sauf prolongation expressément convenue. Le retard du client ne décale pas automatiquement le départ et ne réduit pas le prix du créneau réservé, sous réserve de ses droits légaux. Pour un séjour ou plusieurs journées, les prestations restantes et les possibilités de report ou de réattribution sont examinées séparément ; 30 minutes de retard ne rendent pas automatiquement exigible la totalité d’un séjour non exécuté.</p>
            <p className="mt-3"><strong>À la récupération :</strong> une tolérance de 15 minutes est accordée sans supplément. Au-delà, le propriétaire contacte l’équipe pour convenir d’une heure de récupération. Toute prolongation payante fait l’objet d’un montant détaillé, proportionné à la garde supplémentaire, communiqué puis accepté expressément avant facturation. Aucun forfait punitif, nouvelle journée entière ou débit de carte ne s’applique automatiquement. L’équipe continue à assurer la sécurité et le bien-être de l’animal et contacte, si nécessaire, la personne de confiance désignée par le propriétaire.</p>
            {depositPlan && <p className="mt-3">Un supplément accepté est réglé au moyen d’un lien de paiement sécurisé envoyé au client. La carte enregistrée pour le solde d’une réservation payée en deux fois n’est jamais débitée d’un supplément.</p>}
            <p className="mt-3"><strong>Visites et prestations chez le client :</strong> les modalités d’accès et les horaires sont convenus à l’avance. Un problème d’accès donne lieu à une tentative de contact et à un examen de la situation ; il n’est pas assimilé automatiquement à une absence au dépôt.</p>
            <p className="mt-3"><strong>Droits et réciprocité :</strong> ces règles ne limitent ni le droit de rétractation lorsqu’il s’applique, ni les conséquences d’un cas de force majeure, ni le droit de contester une retenue. Si MM Services annule de son fait une prestation non exécutée, les sommes correspondantes sont remboursées intégralement, sans préjudice du droit du client de demander réparation d’un préjudice justifié. Les retards imputables à MM Services ne sont pas facturés au client.</p>
            <p className="mt-3"><strong>Application dans le temps :</strong> ces règles détaillées s’appliquent aux réservations conclues après acceptation de cette version des CGV. Les réservations antérieures restent régies par les conditions acceptées à leur conclusion ; un nouveau délai ne leur est pas imposé rétroactivement.</p>
          </section>

          <section>
            <h2 className="mb-4 text-2xl font-bold text-gray-900">4. Responsabilités</h2>
            <p className="mb-2"><strong>Du propriétaire :</strong></p>
            <ul className="mb-4 list-disc pl-5">
              <li>L’animal doit être identifié lorsque la réglementation l’exige et à jour des obligations sanitaires applicables.</li>
              <li>Le propriétaire doit signaler tout problème de santé, traitement, risque ou comportement avant la prestation.</li>
              <li>Le propriétaire reste responsable des dommages causés par son animal lorsqu’ils résultent notamment d’une information omise ou inexacte.</li>
            </ul>
            <p className="mb-2"><strong>De {LEGAL_INFORMATION.commercialName} :</strong></p>
            <ul className="list-disc pl-5">
              <li>Assurer le bien-être, la sécurité et l’hygiène de l’animal confié dans le cadre de la prestation acceptée.</li>
              <li>Contacter le propriétaire et, si nécessaire, le vétérinaire référent en cas d’urgence.</li>
            </ul>
          </section>

          <section>
            <h2 className="mb-4 text-2xl font-bold text-gray-900">5. Tarifs</h2>
            <p className="mb-4">
              Les prix présentés aux consommateurs sont les montants finaux à payer en euros. Le détail complet, tenu à jour à partir des mêmes valeurs que le calculateur, est disponible sur la page <Link href="/tarifs" className="font-bold text-orange-700 underline underline-offset-4">Tarifs</Link>.
            </p>
            <ul className="list-disc space-y-2 pl-5">
              <li><strong>Hébergement par période de 24 h commencée :</strong> chien {boarding.dogPrice} €, chat {boarding.catPrice} €.</li>
              <li><strong>Garderie jusqu’à 10 h par jour :</strong> chien {dayCare.dogPrice} €, chat {dayCare.catPrice} €. {EXTENDED_DAY_CARE_NOTICE}</li>
              <li><strong>Garde au domicile du client, par jour :</strong> chien {HOUSE_SITTING_DURATION_TIERS[0].prices.DOG} € jusqu’à 6 h, {HOUSE_SITTING_DURATION_TIERS[1].prices.DOG} € au-delà de 6 h et jusqu’à 10 h, puis {HOUSE_SITTING_DURATION_TIERS[2].prices.DOG} € au-delà ; chat {HOUSE_SITTING_DURATION_TIERS[0].prices.CAT} €, {HOUSE_SITTING_DURATION_TIERS[1].prices.CAT} € puis {HOUSE_SITTING_DURATION_TIERS[2].prices.CAT} € selon les mêmes tranches.</li>
              <li><strong>Visite à domicile :</strong> chien {dropIn.dogPrice} € et chat {dropIn.catPrice} € pour 30 minutes, puis {EXTRA_DURATION.DROP_IN.extraRate} € par tranche supplémentaire de {EXTRA_DURATION.DROP_IN.increment} minutes commencée.</li>
              <li><strong>Promenade de chien :</strong> {walking.dogPrice} € les 30 premières minutes, puis {EXTRA_DURATION.DOG_WALKING.extraRate} € par tranche supplémentaire de 30 minutes commencée. Promenade de chat sur demande.</li>
              <li><strong>Chiot de moins d’un an :</strong> supplément de {YOUNG_ANIMAL_SURCHARGE} € par jour de garderie ou période de 24 h commencée en hébergement. Ce supplément ne s’applique pas aux chats ni aux autres services.</li>
              <li><strong>Animal supplémentaire :</strong> {CAT_VISIT_PRICING_DESCRIPTION} {OTHER_ANIMAL_PRICING_DESCRIPTION}</li>
              <li><strong>Long hébergement :</strong> remise automatique de {LONG_BOARDING_DISCOUNT_RATE * 100} % à partir de {LONG_BOARDING_MIN_PERIODS} périodes de 24 h commencées.</li>
              {weekdayOffer && (
                <li><strong>Offre semaine en hébergement :</strong> remise automatique de 15 % sur chaque période de 24 h commencée dont la date de début (heure de Paris) est un lundi, un mardi, un mercredi ou un jeudi, hors vacances scolaires de la zone C (académie de Créteil) et hors jours fériés. Une telle période coûte alors 38,25 € pour un chien, 29,75 € pour un chat et 42,50 € pour un chiot. Les périodes qui commencent un vendredi, un samedi ou un dimanche restent au plein tarif. L’offre s’applique aux demandes envoyées à partir de sa date de lancement. Le calendrier des vacances et des jours fériés retenu est celui publié par l’administration. Aucune remise n’est appliquée aux dates dont le calendrier n’est pas encore publié.</li>
              )}
              {firstBookingOffer && (
                <li><strong>Offre 1re réservation en ligne :</strong> <span>remise de 10 %, sans plafond, sur le prix avant remises de la première réservation d’hébergement faite en ligne. Elle est réservée à un compte connecté dont l’adresse e-mail est vérifiée. Ce compte ne doit avoir aucune réservation antérieure acceptée, en cours, terminée, annulée par le client après acceptation ou dont le paiement est déjà autorisé. Toutes les prestations et toutes les origines de réservation comptent, y compris les réservations enregistrées directement par La Patte Dorée. Le contrôle porte aussi sur les autres comptes qui utilisent la même adresse e-mail ou le même numéro de téléphone.</span>{" "}<span>L’éligibilité est vérifiée à l’envoi de la demande, puis au paiement. Si une autre réservation a utilisé l’offre entre-temps, le nouveau prix est présenté avant tout paiement. Une demande payée au prix remisé alors que l’offre était déjà utilisée peut être refusée : son prix n’est jamais modifié sans votre accord. Si un avantage plus favorable est retenu, l’offre n’est pas reportée. Elle ne s’applique pas aux réservations enregistrées directement par La Patte Dorée. Elle vaut pour les demandes envoyées à partir de sa date de lancement.</span></li>
              )}
              {dayPackOffer && (
                <li><strong>Forfait garderie 5 jours consécutifs (chien) :</strong> dans une même réservation de garderie, aux mêmes horaires et pour 10 h maximum par jour, chaque bloc complet de 5 dates consécutives (week-end compris) est facturé 150 € par chien au lieu de 175 €. Le supplément chiot reste dû : 175 € au lieu de 200 €. Les jours restants sont facturés au tarif habituel. Le forfait ne s’applique ni aux chats ni aux journées de plus de 10 h facturées au tarif 24 h. Dans une réservation qui comprend aussi un chat, seul le chien en bénéficie. Il ne s’agit pas d’un carnet : aucun solde de journées n’est constitué. L’offre s’applique aux demandes envoyées à partir de sa date de lancement.</li>
              )}
              {photoPack && packLegal.tariff.map(({ label, text }) => (
                <li key={label}><strong>{label}</strong> {text}</li>
              ))}
            </ul>
            {photoPack && <PhotoPackTariffTranslation />}
            <p className="mt-4">
              {LAST_MINUTE_DESCRIPTION} Le supplément de dernière minute est ajouté après les remises. Les jours fériés ne déclenchent aucune majoration automatique. Les frais exceptionnels nécessaires à la prestation, notamment parking, péages ou transports, sont facturés uniquement après accord préalable. Le total détaillé est affiché avant l’envoi de la réservation.
            </p>
            <p className="mt-4"><strong>{LEGAL_INFORMATION.vatMention}.</strong></p>
          </section>

          {photoPack && (
            <section id="pack-photos" className="scroll-mt-28">
              <h2 className="mb-4 text-2xl font-bold text-gray-900">{packLegal.title}</h2>
              <div className="space-y-3">
                {packLegal.conditions.map(({ label, text }) => (
                  <p key={label}><strong>{label}</strong> {text}</p>
                ))}
              </div>
              <PhotoPackConditionsTranslation />
            </section>
          )}

          <section>
            <h2 className="mb-4 text-2xl font-bold text-gray-900">6. Fidélité et abonnement Premium</h2>
            <ul className="list-disc space-y-2 pl-5">
              <li>Le programme de fidélité gratuit permet de gagner 1 Patte par euro dépensé.</li>
              <li>Les seuils de récompense sont affichés dans l’espace client et peuvent évoluer.</li>
              <li>L’abonnement Premium donne notamment 10 % de remise, plafonnée à {PREMIUM_SUBSCRIPTION.maximumDiscountPerBooking.toFixed(2).replace(".00", "")} € par réservation, ainsi que des Pattes doublées.</li>
              {weekdayOffer || firstBookingOffer || dayPackOffer ? (
                <li>Les remises et offres ne se cumulent pas. La remise long hébergement{weekdayOffer && ", l’offre semaine"}{firstBookingOffer && ", l’offre 1re réservation"}{dayPackOffer && ", le forfait garderie 5 jours"}, le code promotionnel (y compris une récompense fidélité) et la remise Premium sont comparés sur le prix avant remises de toute la réservation. Seul l’avantage le plus favorable est appliqué, à l’ensemble de la réservation. Un code non retenu n’est pas consommé. Le supplément de dernière minute s’ajoute après la remise et n’est jamais remisé.</li>
              ) : (
                <li>La remise Premium ne se cumule pas avec un code promotionnel ni avec une remise automatique de la grille tarifaire. Le calcul retient automatiquement l’avantage le plus favorable ; un code non retenu n’est pas consommé.</li>
              )}
              <li>Son prix est de {PREMIUM_SUBSCRIPTION.monthlyPrice.toFixed(2).replace(".", ",")} € par mois.</li>
              <li><strong>Engagement initial : trois mois, soit un montant minimum total de {PREMIUM_SUBSCRIPTION.minimumCommitmentTotal.toFixed(2).replace(".", ",")} €.</strong> Premium reste facturé mensuellement à raison de {PREMIUM_SUBSCRIPTION.monthlyPrice.toFixed(2).replace(".", ",")} € au début de chaque période.</li>
              <li>La résiliation peut être demandée à tout moment depuis le profil. Pendant l’engagement initial, elle est programmée pour sa date de fin et les échéances mensuelles prévues restent dues. Après ces trois mois, l’abonnement est renouvelé mensuellement sans engagement et la résiliation prend effet à la fin de la période déjà payée.</li>
              <li>Les abonnements souscrits avant la version du {PREMIUM_COMMITMENT_VERSION_LABEL} conservent la durée d’engagement acceptée lors de leur souscription.</li>
              <li>Toute période commencée est due, sauf droit légal contraire ou remboursement exceptionnel accordé par {LEGAL_INFORMATION.commercialName}.</li>
              <li>Les Pattes fidélité restent visibles après la résiliation Premium.</li>
              {photoPack && packLegal.loyalty.map(({ label, text }) => (
                <li key={label}><strong>{label}</strong> {text}</li>
              ))}
            </ul>
            {photoPack && <PhotoPackLoyaltyTranslation />}
          </section>

          <section>
            <h2 className="mb-4 text-2xl font-bold text-gray-900">7. Réclamation et médiation</h2>
            <p>
              Toute réclamation doit d’abord être adressée à {LEGAL_INFORMATION.commercialName} par les coordonnées indiquées dans les <Link href="/legal/mentions-legales" className="font-semibold text-orange-700 underline">mentions légales</Link>.
            </p>
            {(mediatorName || mediatorAddress || mediatorUrl) ? (
              <div className="mt-4 rounded-lg bg-gray-50 p-4">
                <p className="mb-2">Après une réclamation écrite préalable restée sans solution, le consommateur peut saisir gratuitement le médiateur de la consommation suivant :</p>
                {mediatorName && <p><strong>Médiateur :</strong> {mediatorName}</p>}
                {mediatorAddress && <p><strong>Adresse :</strong> {mediatorAddress}</p>}
                {mediatorUrl && <p><a className="font-semibold text-orange-700 underline" href={mediatorUrl} target="_blank" rel="noreferrer">Site du médiateur</a></p>}
              </div>
            ) : (
              <p className="mt-4 rounded-lg bg-amber-50 p-4 text-amber-950">
                Les coordonnées du médiateur de la consommation seront publiées ici après la conclusion de la convention requise.
              </p>
            )}
          </section>

          <section>
            <h2 className="mb-4 text-2xl font-bold text-gray-900">8. Données personnelles et services tiers</h2>
            <p>
              Les conditions de traitement des données personnelles sont décrites dans la <Link href="/legal/confidentialite" className="font-semibold text-orange-700 underline">politique de confidentialité</Link>. Les paiements sont traités par Stripe. Les notes, avis et profils identifiés comme provenant de Google Maps sont fournis par Google Maps Platform et restent soumis aux conditions et à la politique de confidentialité de Google.
            </p>
            {depositPlan && <p className="mt-3">Pour une réservation payée en deux fois, la carte utilisée pour l’acompte est enregistrée par Stripe afin de prélever le solde à la date convenue. {LEGAL_INFORMATION.commercialName} n’a pas accès au numéro complet de la carte.</p>}
          </section>

          <section>
            <h2 className="mb-4 text-2xl font-bold text-gray-900">9. Droit applicable</h2>
            <p>Les présentes CGV sont soumises au droit français. En cas de litige non résolu à l’amiable ou par médiation, les règles légales de compétence juridictionnelle s’appliquent.</p>
          </section>
        </div>
      </div>
    </div>
  );
}
