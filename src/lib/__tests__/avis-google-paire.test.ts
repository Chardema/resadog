import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import type { Locale } from "@/lib/i18n-core";
import type { SerializedReview } from "@/lib/public-reviews";
import type { ReviewsSectionProps } from "@/components/home/ReviewsSection";
import { GOOGLE_RATING_FALLBACK, GOOGLE_REVIEW_COUNT, resolveGoogleRatingPair } from "@/lib/rating-format";

// Accueil, bloc de la note : la note et le nombre d'avis viennent toujours
// ensemble. Google répond : sa paire en direct. Google absent : la paire fixe
// du relevé du 15/12 (5,0 / 30). La moyenne Rover ou AlloVoisins n'apparaît
// jamais à côté de « sur Google », ni dans l'étiquette du lecteur d'écran.
let locale: Locale = "fr";

vi.mock("@/components/providers/LanguageProvider", () => ({
  useLanguage: () => ({ t: (text: string) => text, locale }),
}));

const roverReview = (id: string, rating: number): SerializedReview => ({
  id,
  source: "ROVER",
  author: `Client ${id}`,
  rating,
  date: "novembre 2026",
  content: "Très bonne garde.",
});

async function renderBox(props: { reviews: SerializedReview[]; googlePlace: { rating: number; reviewCount: number } | null }) {
  const { ReviewsSection } = await import("@/components/home/ReviewsSection");
  const html = renderToStaticMarkup(createElement(ReviewsSection as ComponentType<ReviewsSectionProps>, {
    initialReviews: props.reviews,
    initialGooglePlace: props.googlePlace
      ? { ...props.googlePlace, googleMapsUri: "https://maps.google.com/?cid=1", hasLiveReviews: false }
      : null,
    initialLocale: locale,
  })).replace(/[  ]/g, " ").replace(/<!-- -->/g, "");
  const box = html.slice(html.indexOf('class="rounded-2xl border border-gray-200 bg-white p-5'), html.indexOf('id="review-list"'));
  const label = /role="img" aria-label="([^"]+)"/.exec(box)?.[1] ?? "";
  const shown = box.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
  return { label, shown };
}

describe("paire note et nombre d'avis Google", () => {
  it("la paire fixe vaut 5,0 et 30 (relevé du 15/12)", () => {
    expect(GOOGLE_RATING_FALLBACK).toBe(5);
    expect(GOOGLE_REVIEW_COUNT).toBe(30);
    expect(resolveGoogleRatingPair(null)).toEqual({ rating: 5, reviewCount: 30, live: false });
    expect(resolveGoogleRatingPair({ rating: 0, reviewCount: 12 })).toEqual({ rating: 5, reviewCount: 30, live: false });
    expect(resolveGoogleRatingPair({ rating: 4.9, reviewCount: 0 })).toEqual({ rating: 5, reviewCount: 30, live: false });
  });

  it("1. Google répond : sa note et son nombre d'avis en direct, à l'écran et pour le lecteur d'écran", async () => {
    locale = "fr";
    const { label, shown } = await renderBox({ reviews: [roverReview("a", 3)], googlePlace: { rating: 4.8, reviewCount: 34 } });
    expect(shown).toContain("4,8 / 5");
    expect(shown).toContain("sur Google · 34 avis");
    expect(label).toBe("4,8 sur 5 sur Google, 34 avis");
    expect(shown).not.toContain("30 avis");

    locale = "de";
    const de = await renderBox({ reviews: [], googlePlace: { rating: 4.8, reviewCount: 34 } });
    expect(de.shown).toContain("auf Google · 34 Bewertungen");
    expect(de.label).toBe("4,8 von 5 auf Google, 34 Bewertungen");
  });

  it("2. Google absent : la paire fixe 5,0 / 30", async () => {
    locale = "fr";
    const { label, shown } = await renderBox({ reviews: [], googlePlace: null });
    expect(shown).toContain("5,0 / 5");
    expect(shown).toContain("sur Google · 30 avis");
    expect(label).toBe("5,0 sur 5 sur Google, 30 avis");

    locale = "en";
    const en = await renderBox({ reviews: [], googlePlace: null });
    expect(en.shown).toContain("5.0 / 5");
    expect(en.shown).toContain("on Google · 30 reviews");
    expect(en.label).toBe("5.0 out of 5 on Google, 30 reviews");
  });

  it("3. avis Rover affichés sans Google : jamais leur moyenne à côté de « sur Google »", async () => {
    locale = "fr";
    // Moyenne Rover : (4 + 3 + 5) / 3 = 4,0.
    const { label, shown } = await renderBox({ reviews: [roverReview("a", 4), roverReview("b", 3), roverReview("c", 5)], googlePlace: null });
    expect(shown).toContain("5,0 / 5");
    expect(shown).toContain("sur Google · 30 avis");
    expect(label).toBe("5,0 sur 5 sur Google, 30 avis");
    expect(shown).not.toContain("4,0");
    expect(label).not.toContain("4,0");
  });
});
