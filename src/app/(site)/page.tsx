import { HomePageClient } from "@/components/home/HomePageClient";
import { JsonLd } from "@/components/seo/JsonLd";
import { getInitialPublicReviews } from "@/lib/public-reviews";
import { isOfferLive } from "@/lib/offers";
import { absoluteUrl, getWebSiteJsonLd } from "@/lib/seo";

// Page publique statique, régénérée au plus toutes les heures (ISR).
export const revalidate = 3600;

// Canonical avec la barre finale, comme dans sitemap.xml et Search Console.
// Rendu ici plutôt que via metadata.alternates : Next retire toujours la barre
// finale d'une URL racine (https://…fr/ → https://…fr). React le place dans <head>.
const HOME_CANONICAL_URL = absoluteUrl("/");

export default async function Home() {
  const { reviews: initialReviews, googlePlace: initialGooglePlace } =
    await getInitialPublicReviews("fr");

  return (
    <>
      <link rel="canonical" href={HOME_CANONICAL_URL} />
      <JsonLd data={getWebSiteJsonLd()} />
      <HomePageClient
        initialReviews={initialReviews}
        initialGooglePlace={initialGooglePlace}
        weekdayOffer={isOfferLive("WEEKDAY")}
        firstBookingOffer={isOfferLive("FIRST_BOOKING")}
        dayPackOffer={isOfferLive("DAY_PACK")}
      />
    </>
  );
}
