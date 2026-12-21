import type { ReactNode } from "react";
import { AvailabilityAlertFlagProvider } from "@/components/alerte/AvailabilityAlertFlag";
import { isAvailabilityAlertEnabled } from "@/lib/availability-alert";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Réserver une garde",
  description: "Réservez une prestation de garde personnalisée pour votre chien ou votre chat.",
  path: "/booking",
  noIndex: true,
});

export default function BookingLayout({ children }: { children: ReactNode }) {
  // Réglage absent : la page reste exactement celle d'avant.
  if (!isAvailabilityAlertEnabled()) return children;
  return <AvailabilityAlertFlagProvider>{children}</AvailabilityAlertFlagProvider>;
}
