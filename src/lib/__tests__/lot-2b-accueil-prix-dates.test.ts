import { describe, expect, it } from "vitest";
import fs from "node:fs";
import path from "node:path";
import { calculateBookingPrice, getServiceDisplayPrice } from "@/lib/pricing";
import { getPricingOffers, getPricingServiceJsonLd } from "@/lib/pricing-structured-data";
import { resolveBookingDateParam } from "@/lib/booking-date-param";

const root = path.resolve(__dirname, "../../..");
const read = (file: string) => fs.readFileSync(path.join(root, file), "utf8");

const dog = { id: "dog-1", species: "DOG" as const, age: 4 };
const cat = { id: "cat-1", species: "CAT" as const, age: 2 };

describe("C9 : un seul prix partout (grille, données structurées, calcul de réservation)", () => {
  it("les offres des données structurées reprennent la grille de lib/pricing.ts", () => {
    const boarding = getServiceDisplayPrice("BOARDING");
    const dayCare = getServiceDisplayPrice("DAY_CARE");
    const offers = Object.fromEntries(getPricingOffers().map((offer) => [offer.name, offer.price]));
    expect(offers["Hébergement familial chien"]).toBe(boarding.dogPrice);
    expect(offers["Hébergement familial chat"]).toBe(boarding.catPrice);
    expect(offers["Garderie de jour chien"]).toBe(dayCare.dogPrice);
    expect(offers["Garderie de jour chat"]).toBe(dayCare.catPrice);

    const catalog = getPricingServiceJsonLd().hasOfferCatalog.itemListElement as Array<{ name: string; price?: string }>;
    const jsonLdDog = catalog.find((item) => item.name === "Hébergement familial chien");
    expect(jsonLdDog?.price).toBe(boarding.dogPrice.toFixed(2));
  });

  it("le calcul de réservation d'une nuit ou d'une journée donne le prix affiché", () => {
    const boarding = getServiceDisplayPrice("BOARDING");
    const dayCare = getServiceDisplayPrice("DAY_CARE");
    const night = (pet: typeof dog | typeof cat) =>
      calculateBookingPrice({ serviceType: "BOARDING", pets: [pet], startDate: "2026-09-11", endDate: "2026-09-12", startTime: "18:00", endTime: "18:00" }).total;
    const day = (pet: typeof dog | typeof cat) =>
      calculateBookingPrice({ serviceType: "DAY_CARE", pets: [pet], startDate: "2026-09-11", endDate: "2026-09-11", startTime: "08:00", endTime: "18:00" }).total;
    expect(night(dog)).toBe(boarding.dogPrice);
    expect(night(cat)).toBe(boarding.catPrice);
    expect(day(dog)).toBe(dayCare.dogPrice);
    expect(day(cat)).toBe(dayCare.catPrice);
  });

  it("l'accueil et /tarifs ne saisissent aucun montant à la main", () => {
    const home = read("src/components/home/HomePageClient.tsx");
    expect(home).toContain("getServiceDisplayPrice(\"BOARDING\")");
    expect(home).toContain("heroPrices");
    expect(home).not.toMatch(/amount:\s*\d/);
    expect(read("src/app/(site)/tarifs/page.tsx")).toContain("getServiceDisplayPrice(\"BOARDING\")");
  });
});

describe("C12 : l'accueil reste statique", () => {
  it("pas de cookies, de headers ni de rendu dynamique dans la page d'accueil", () => {
    const page = read("src/app/(site)/page.tsx");
    expect(page).toContain("export const revalidate = 3600");
    expect(page).not.toMatch(/\bcookies\(|\bheaders\(|force-dynamic|noStore|unstable_noStore/);
    const tarifs = read("src/app/(site)/tarifs/page.tsx");
    expect(tarifs).toContain("export const revalidate = 3600");
    expect(tarifs).not.toMatch(/\bcookies\(|\bheaders\(|force-dynamic/);
  });

  it("les dates libres se lisent côté navigateur, pas à la génération de la page", () => {
    const component = read("src/components/booking/NextFreeDates.tsx");
    expect(component.startsWith('"use client"')).toBe(true);
    expect(component).toContain('usePublicAvailability("BOARDING")');
  });
});

describe("T5 : « Faire une demande » remplace « Calculer ma réservation »", () => {
  it("sous les deux premiers groupes de la grille, puis sous le dernier", () => {
    const tarifs = read("src/app/(site)/tarifs/page.tsx");
    expect(tarifs).not.toContain("Calculer ma réservation");
    expect(tarifs.match(/Faire une demande/g)).toHaveLength(1);
    const uses = [...tarifs.matchAll(/\{requestButton\}/g)].map((match) => match.index ?? 0);
    expect(uses).toHaveLength(2);
    const main = tarifs.slice(tarifs.indexOf("<main"));
    expect(main.indexOf("{gridTop}")).toBeLessThan(main.indexOf("{requestButton}"));
    expect(main.indexOf("{requestButton}")).toBeLessThan(main.indexOf("<NextFreeDates"));
    expect(main.indexOf("<NextFreeDates")).toBeLessThan(main.indexOf("{gridBottom}"));
    expect(main.indexOf("{gridBottom}")).toBeLessThan(main.lastIndexOf("{requestButton}"));
  });

  it("la grille garde son h1 unique et ses titres de section", () => {
    const tarifs = read("src/app/(site)/tarifs/page.tsx");
    expect(tarifs.match(/<h1/g)).toHaveLength(1);
    expect(tarifs).toContain("Questions fréquentes sur les tarifs");
    expect(tarifs).toContain("getFaqPageJsonLd(PRICING_FAQS)");
  });
});

describe("NextFreeDates : états et hiérarchie", () => {
  const component = read("src/components/booking/NextFreeDates.tsx");

  it("trois états : chargement, indisponible, dates prêtes", () => {
    expect(component).toContain('availability.status === "unavailable"');
    expect(component).toContain('availability.status === "loading"');
    expect(component).toContain("ReadyDates");
    expect(component).toContain("Le calendrier n’est pas disponible pour le moment. Vous pouvez choisir vos dates à l’étape suivante.");
    expect(component).toContain("Chargement des dates libres");
  });

  it("un seul titre h2 par bloc, relié à la section", () => {
    expect(component.match(/<h2/g)).toHaveLength(1);
    expect(component).toContain("aria-labelledby={titleId}");
  });

  it("le bouton « Voir les dates libres » mène à la réservation d'hébergement", () => {
    expect(component).toContain('"/booking?service=BOARDING"');
    expect(component).toContain("Voir les dates libres");
  });

  it("5 dates sur téléphone, 7 dès « md »", () => {
    expect(component).toContain("PHONE_DATE_COUNT = 5");
    expect(component).toContain("DATE_COUNT = 7");
  });
});

describe("resolveBookingDateParam", () => {
  const today = "2026-12-19";

  it("hébergement : la date est l'arrivée, une nuit plus tard le départ", () => {
    expect(resolveBookingDateParam("2026-12-24", "BOARDING", today)).toEqual({ startDate: "2026-12-24", endDate: "2026-12-25" });
  });

  it("garderie et garde à domicile : un seul jour", () => {
    expect(resolveBookingDateParam("2026-12-24", "DAY_CARE", today)).toEqual({ startDate: "2026-12-24", endDate: "2026-12-24" });
    expect(resolveBookingDateParam("2026-12-24", "HOUSE_SITTING", today)).toEqual({ startDate: "2026-12-24", endDate: "2026-12-24" });
  });

  it("aujourd'hui est accepté, hier non", () => {
    expect(resolveBookingDateParam(today, "BOARDING", today)).not.toBeNull();
    expect(resolveBookingDateParam("2026-12-18", "BOARDING", today)).toBeNull();
  });

  it("ignore une date invalide, absente ou hors calendrier public", () => {
    for (const raw of [null, undefined, "", "demain", "2026-13-40", "2026-12-2", "2030-01-01"]) {
      expect(resolveBookingDateParam(raw, "BOARDING", today)).toBeNull();
    }
  });

  it("ignore la date pour les visites et promenades", () => {
    expect(resolveBookingDateParam("2026-12-24", "DROP_IN", today)).toBeNull();
    expect(resolveBookingDateParam("2026-12-24", "DOG_WALKING", today)).toBeNull();
    expect(resolveBookingDateParam("2026-12-24", null, today)).toBeNull();
  });
});
