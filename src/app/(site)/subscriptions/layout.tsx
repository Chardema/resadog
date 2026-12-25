import type { ReactNode } from "react";
import { LatePickupFlagProvider } from "@/components/retard-reprise/LatePickupFlag";
import { isLatePickupEnabled } from "@/lib/retard-reprise";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Abonnement Premium",
  description:
    "Premium La Patte Dorée : 10 % de remise sur les réservations, Pattes doublées et priorité sur les créneaux pour 9,99 € par mois.",
  path: "/subscriptions",
});

export default function SubscriptionsLayout({ children }: { children: ReactNode }) {
  // La version des CGV acceptée ici doit être celle que le serveur attend.
  if (isLatePickupEnabled()) return <LatePickupFlagProvider>{children}</LatePickupFlagProvider>;
  return children;
}
