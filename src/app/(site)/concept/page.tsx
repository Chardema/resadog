"use client";

import Image from "next/image";
import Link from "next/link";
import { motion } from "framer-motion";
import { Camera } from "lucide-react";
import { Button } from "@/components/ui/button";
import { PREMIUM_SUBSCRIPTION } from "@/lib/subscription-pricing";
import { LOYALTY_REWARDS } from "@/lib/loyalty";
import { formatBookingAmount, formatEuroAmount, formatPawCount } from "@/lib/booking-locale-format";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { withWordBreaks } from "@/lib/word-breaks";

const CONCEPT_PHOTOS = [
  {
    src: "/images/hero-famille.webp",
    width: 1200,
    height: 900,
    badge: "Cadre familial · Zéro box",
    caption: "Cavalier King Charles endormi paisiblement dans un fauteuil au salon",
    alt: "Cavalier King Charles endormi paisiblement dans un fauteuil chez La Patte Dorée à Bussy-Saint-Georges",
  },
  {
    src: "/images/galerie/salon-chien-chat.webp",
    width: 800,
    height: 600,
    badge: "Cohabitation sereine",
    caption: "Chien et chat cohabitant paisiblement au salon familial",
    alt: "Chien et chat cohabitant paisiblement au salon chez La Patte Dorée",
  },
  {
    src: "/images/galerie/interieur-chien-noir.webp",
    width: 800,
    height: 600,
    badge: "Repos sans cage",
    caption: "Repos au calme à l’intérieur, comme chez vous",
    alt: "Chien se reposant au calme à l’intérieur de notre appartement, sans box",
  },
] as const;

// Lignes de la carte Premium : côte à côte au-dessus de 480 px, libellé au-dessus de la valeur en dessous.
const PREMIUM_ROW = "flex justify-between gap-4 max-[479px]:flex-col max-[479px]:gap-0.5";
const PREMIUM_LABEL = "max-[479px]:text-sm";
const PREMIUM_VALUE = "font-bold text-right max-[479px]:text-left";

export default function ConceptPage() {
  // Prix mensuel Premium : « 9.99 € » en anglais, « 9,99 € » ailleurs.
  const { locale, t } = useLanguage();

  return (
    <div className="min-h-screen bg-[#FDFbf7] selection:bg-orange-200">

      <div className="fixed inset-0 z-0 pointer-events-none overflow-hidden">
        <div className="absolute top-[-10%] right-[-10%] w-[800px] h-[800px] bg-orange-300/20 rounded-full blur-[120px]" />
        <div className="absolute bottom-[-10%] left-[-10%] w-[600px] h-[600px] bg-yellow-200/20 rounded-full blur-[100px]" />
      </div>

      <main className="relative z-10 pt-32 pb-24 container mx-auto px-6">
        <div className="text-center max-w-4xl mx-auto mb-20">
          <motion.div
            initial={{ opacity: 0, scale: 0.5 }}
            animate={{ opacity: 1, scale: 1 }}
            className="inline-block bg-orange-100 text-orange-700 px-4 py-1.5 rounded-full font-bold text-sm mb-6"
          >
            Nouveau : Premium et fidélité
          </motion.div>
          <motion.h1
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.1 }}
            className="text-5xl max-[479px]:text-3xl md:text-7xl font-extrabold text-gray-900 mb-6 leading-tight hyphens-manual min-[375px]:[&:lang(fr)]:hyphens-none [overflow-wrap:anywhere]"
          >
            {/* Sous 480 px, titre de 30 px (« Belohnungen » dépassait de 55 px à 48 px).
                Traduit ici pour couper « récompenses » / « Belohnungen » / « Recompensas » quand le
                mot ne tient pas sur la ligne (withWordBreaks). En français, à partir de 375 px, il
                tient : hyphens: none garde le titre d'origine (sinon « Des récom- / penses »). */}
            <span data-no-translate>{withWordBreaks(t("Des récompenses claires,"))}</span>{" "}<br />
            <span className="text-transparent bg-clip-text bg-gradient-to-r from-orange-500 to-amber-600">
              faciles à suivre.
            </span>
          </motion.h1>
          <motion.p
            initial={{ opacity: 0, y: 20 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ delay: 0.2 }}
            className="text-xl text-gray-600 mb-10 max-w-2xl mx-auto"
          >
            Tous les clients gagnent des Pattes à chaque réservation. Premium ajoute une remise automatique, les Pattes doublées et des avantages de confort.
          </motion.p>
        </div>

        <section className="mb-20">
          <div className="mb-6 text-center max-w-2xl mx-auto">
            <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-800">
              <Camera className="h-3.5 w-3.5 text-orange-700" aria-hidden="true" />
              <span>L’esprit La Patte Dorée · Accueil familial</span>
            </p>
            <h2 className="text-2xl font-bold text-gray-950 sm:text-3xl">
              Une vraie vie de famille, récompensée à chaque séjour
            </h2>
            <p className="mt-2 text-sm leading-6 text-gray-600 sm:text-base">
              Nos pensionnaires vivent avec nous dans notre appartement à Bussy-Saint-Georges, sans box ni cage, et chaque réservation alimente votre cagnotte de Pattes.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {CONCEPT_PHOTOS.map((photo) => (
              <figure
                key={photo.src}
                className="group flex flex-col overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-sm"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-orange-50/50">
                  <Image
                    src={photo.src}
                    alt={photo.alt}
                    width={photo.width}
                    height={photo.height}
                    sizes="(max-width: 640px) 100vw, 33vw"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                  <span className="absolute top-2.5 left-2.5 rounded-full border border-orange-100 bg-white/95 px-2.5 py-1 text-[11px] font-bold text-orange-900 shadow-sm backdrop-blur-sm">
                    {photo.badge}
                  </span>
                </div>
                <figcaption className="p-3.5 text-xs sm:text-sm font-medium leading-snug text-gray-700">
                  {photo.caption}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        <div className="grid md:grid-cols-3 gap-8 mb-24">
          {[
            {
              icon: "🐾",
              title: "1. Réservez",
              desc: "Chaque euro dépensé rapporte 1 Patte dans le programme gratuit."
            },
            {
              icon: "🏅",
              title: "2. Montez de niveau",
              desc: "Bronze, Argent, Or puis Diamant : votre statut progresse automatiquement."
            },
            {
              icon: "🎁",
              title: "3. Débloquez des récompenses",
              desc: "300 Pattes donnent 5 €, 700 Pattes donnent 15 € et 1500 Pattes donnent 24 € de réduction."
            }
          ].map((step, idx) => (
            <motion.div
              key={step.title}
              initial={{ opacity: 0, y: 30 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ delay: 0.3 + idx * 0.1 }}
              whileHover={{ y: -10 }}
              className="bg-white rounded-[2.5rem] p-8 border border-gray-100 shadow-xl shadow-orange-100/50 relative overflow-hidden group"
            >
              <div className="absolute top-0 right-0 w-32 h-32 bg-gradient-to-br from-orange-100 to-transparent rounded-full blur-2xl opacity-0 group-hover:opacity-100 transition-opacity" />
              <div className="text-6xl mb-6 bg-orange-50 w-20 h-20 rounded-2xl flex items-center justify-center shadow-inner">
                {step.icon}
              </div>
              <h3 className="text-2xl font-bold text-gray-900 mb-3">{step.title}</h3>
              <p className="text-gray-600 leading-relaxed">{step.desc}</p>
            </motion.div>
          ))}
        </div>

        <motion.div
          initial={{ opacity: 0 }}
          whileInView={{ opacity: 1 }}
          viewport={{ once: true }}
          className="bg-gray-900 text-white rounded-[3rem] p-8 max-[479px]:p-5 md:p-16 mb-24 relative overflow-hidden"
        >
          {/* Sous 480 px : marge du panneau 20 px, marge de la carte gratuite 16 px et libellé
              au-dessus de la valeur (200 px de texte à 320 px au lieu de 144). grid-cols-1 : la
              colonne garde la largeur du panneau même si la carte Premium (sa propre mise en page)
              demande plus. */}
          <div className="absolute top-[-50%] left-[-20%] w-[800px] h-[800px] bg-orange-600/20 rounded-full blur-[150px]" />

          <div className="relative z-10">
            <div className="text-center mb-12">
              {/* balance : avec la marge de 20 px, « ? » restait seul sur sa ligne (français, 375 px). */}
              <h2 className="text-3xl md:text-4xl font-bold mb-4 max-[479px]:text-balance">Gratuit ou Premium ?</h2>
              <p className="text-gray-300">Le programme fidélité reste inclus pour tous les clients.</p>
            </div>

            <div className="grid max-[479px]:grid-cols-1 md:grid-cols-2 gap-8 max-w-4xl mx-auto">
              <div className="bg-white/5 border border-white/10 rounded-3xl p-8 max-[479px]:p-4 backdrop-blur-sm">
                <h3 className="text-xl font-bold text-gray-300 mb-6">Fidélité gratuite</h3>
                <div className="space-y-4 mb-8 text-gray-300">
                  <div className="flex justify-between gap-4 max-[479px]:flex-col max-[479px]:gap-0.5"><span>Pattes gagnées</span><span className="font-bold">1 euro = 1 Patte</span></div>
                  <div className="flex justify-between gap-4 max-[479px]:flex-col max-[479px]:gap-0.5"><span>Niveaux</span><span>Bronze à Diamant</span></div>
                  <div className="space-y-2">
                    <p className="font-bold text-white">Récompenses</p>
                    {LOYALTY_REWARDS.map((reward) => (
                      <div key={reward.threshold} className="flex justify-between gap-4 text-sm max-[479px]:flex-col max-[479px]:gap-0.5">
                        <span>{formatPawCount(reward.threshold, locale)} Pattes</span>
                        <span>{reward.label}</span>
                      </div>
                    ))}
                  </div>
                  <div className="flex justify-between gap-4 max-[479px]:flex-col max-[479px]:gap-0.5"><span>Prix</span><span data-no-translate>{formatEuroAmount(0, locale)}</span></div>
                </div>
              </div>

              {/* Fond orange-700 → amber-700 (bouton principal et titre de l'accueil) : 5,2:1 et
                  5,0:1 avec le blanc (ancien dégradé orange-500 → amber-600 : 2,9:1 et 3,2:1, libellés
                  orange-100 à 2,5:1 mesurés). Textes en blanc plein (orange-100 : 4,4:1 sur amber-700),
                  badge en orange-700 sur blanc (orange-600 : 3,6:1).
                  Sous 480 px : marge de 16 px comme la carte gratuite, badge sur sa propre ligne
                  au-dessus du titre (il recouvrait « Premium La Patte Dorée »), libellé de 14 px
                  au-dessus de la valeur de 16 px en gras, sur toute la largeur, 12 px entre deux
                  lignes (« Vorrangig, bis spätestens 24 Std. vorher » passait sur 5 lignes). Sous 360 px,
                  marge latérale de 12 px : « Vorrangig, bis spätestens » (199 px) tient sur la première
                  ligne et la valeur sur 2 lignes au lieu de 3 (198 px de texte avec 16 px). */}
              <div className="bg-gradient-to-b from-orange-700 to-amber-700 rounded-3xl p-8 max-[479px]:p-4 max-[359px]:px-3 shadow-2xl transform md:scale-105 border border-orange-600 relative">
                <div className="absolute top-4 right-4 max-[479px]:static max-[479px]:w-fit max-[479px]:mb-2 bg-white text-orange-700 text-xs font-bold px-3 py-1 rounded-full uppercase tracking-wider">
                  Premium
                </div>
                <h3 className="text-xl font-bold text-white mb-6">{PREMIUM_SUBSCRIPTION.name}</h3>
                <div className="space-y-4 max-[479px]:space-y-3 mb-8 text-white">
                  <div className={PREMIUM_ROW}><span className={PREMIUM_LABEL}>Remise</span><span className={PREMIUM_VALUE}>-10% jusqu’à 20 €</span></div>
                  <div className={PREMIUM_ROW}><span className={PREMIUM_LABEL}>Pattes gagnées</span><span className={PREMIUM_VALUE}>1 euro = 2 Pattes</span></div>
                  <div className={PREMIUM_ROW}><span className={PREMIUM_LABEL}>Priorité vacances</span><span className={PREMIUM_VALUE}>Incluse</span></div>
                  <div className={PREMIUM_ROW}><span className={PREMIUM_LABEL}>Report</span><span className={PREMIUM_VALUE}>Prioritaire au moins 24h avant</span></div>
                </div>
                <div className="pt-6 border-t border-white/20">
                  <div className="flex flex-wrap justify-between items-center gap-x-4 gap-y-1">
                    <span className="text-white">Prix mensuel</span>
                    <span className="text-3xl font-extrabold">{formatBookingAmount(PREMIUM_SUBSCRIPTION.monthlyPrice, locale === "en" ? "en" : "fr")}</span>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </motion.div>

        <div className="max-w-3xl mx-auto mb-24">
          <h2 className="text-3xl font-bold text-gray-900 mb-8 text-center">Questions fréquentes</h2>
          <div className="space-y-4">
            {[
              { q: "Est-ce que le programme fidélité est payant ?", a: "Non. Tous les clients gagnent des Pattes automatiquement à chaque réservation." },
              { q: "Que donne Premium ?", a: "Premium donne -10% jusqu’à 20 € par réservation, sans cumul avec une autre remise, les Pattes doublées, la priorité vacances, une demande de report prioritaire au moins 24h avant sous réserve de disponibilité, et le badge Premium." },
              { q: "Que deviennent mes Pattes si j’arrête Premium ?", a: "Elles restent dans votre espace client. Seuls les avantages Premium s’arrêtent." },
            ].map((faq) => (
              <div key={faq.q} className="bg-white rounded-2xl p-6 border border-gray-100 shadow-sm">
                <h4 className="font-bold text-gray-900 mb-2">{faq.q}</h4>
                <p className="text-gray-600 text-sm">{faq.a}</p>
              </div>
            ))}
          </div>
        </div>

        <div className="text-center">
          <h2 className="text-3xl font-bold text-gray-900 mb-6">Prêt à passer Premium ?</h2>
          <Link href="/subscriptions">
            <Button className="h-16 px-10 rounded-full bg-gray-900 text-white font-bold text-xl hover:bg-orange-800 hover:scale-105 transition-all shadow-xl">
              Voir Premium
            </Button>
          </Link>
          <Link href="/tarifs" className="mt-4 block text-sm font-bold text-orange-700 underline underline-offset-4">
            Consulter tous les tarifs
          </Link>
          <p className="mt-4 text-sm text-gray-500">Le programme fidélité gratuit reste actif quoi qu&apos;il arrive.</p>
        </div>
      </main>
    </div>
  );
}
