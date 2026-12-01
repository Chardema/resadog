import type { Metadata } from "next";
import { DisneyLandingPage } from "@/components/disney/DisneyLandingPage";
import { getInternationalDisneyMetadata } from "@/lib/disney-pages";

// Page publique statique, régénérée au plus toutes les heures (ISR).
export const revalidate = 3600;

export function generateMetadata(): Metadata {
  return getInternationalDisneyMetadata("es");
}

export default function SpanishDisneyDogBoardingPage() {
  return <DisneyLandingPage locale="es" />;
}
