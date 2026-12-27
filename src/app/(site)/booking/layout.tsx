import type { ReactNode } from "react";
import { AvailabilityAlertFlagProvider } from "@/components/alerte/AvailabilityAlertFlag";
import { isAvailabilityAlertEnabled } from "@/lib/availability-alert";
import { ExtraNightFlagProvider } from "@/components/extra-night/ExtraNightFlag";
import { isExtraNightEnabled } from "@/lib/extra-night";
import { IsolatedNightFlagProvider } from "@/components/nuit-isolee/IsolatedNightFlag";
import { isIsolatedNightEnabled } from "@/lib/nuit-isolee";
import { ReferralFlagProvider } from "@/components/parrainage/ReferralFlag";
import { isReferralEnabled } from "@/lib/parrainage";
import { ResidentFlagProvider } from "@/components/residents/ResidentFlag";
import { isResidentOfferEnabled } from "@/lib/residents";
import { ReturnCodeFlagProvider } from "@/components/code-retour/ReturnCodeFlag";
import { isReturnCodeEnabled } from "@/lib/code-retour";
import { LatePickupFlagProvider } from "@/components/retard-reprise/LatePickupFlag";
import { isLatePickupEnabled } from "@/lib/retard-reprise";
import { buildMetadata } from "@/lib/seo";

export const metadata = buildMetadata({
  title: "Réserver une garde",
  description: "Réservez une prestation de garde personnalisée pour votre chien ou votre chat.",
  path: "/booking",
  noIndex: true,
});

export default function BookingLayout({ children }: { children: ReactNode }) {
  // Réglages absents : la page reste exactement celle d'avant.
  let content = children;
  if (isExtraNightEnabled()) content = <ExtraNightFlagProvider>{content}</ExtraNightFlagProvider>;
  if (isIsolatedNightEnabled()) content = <IsolatedNightFlagProvider>{content}</IsolatedNightFlagProvider>;
  if (isReferralEnabled()) content = <ReferralFlagProvider>{content}</ReferralFlagProvider>;
  if (isResidentOfferEnabled()) content = <ResidentFlagProvider>{content}</ResidentFlagProvider>;
  if (isReturnCodeEnabled()) content = <ReturnCodeFlagProvider>{content}</ReturnCodeFlagProvider>;
  if (isLatePickupEnabled()) content = <LatePickupFlagProvider>{content}</LatePickupFlagProvider>;
  if (!isAvailabilityAlertEnabled()) return content;
  return <AvailabilityAlertFlagProvider>{content}</AvailabilityAlertFlagProvider>;
}
