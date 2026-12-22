import { notFound } from "next/navigation";
import { AlertUnsubscribePage } from "@/components/alerte/AvailabilityAlertPages";
import { isAvailabilityAlertEnabled } from "@/lib/availability-alert";

// Lien reçu par e-mail (alerte de disponibilité). Réglage absent : page inexistante.
export const dynamic = "force-dynamic";

export default function Page() {
  if (!isAvailabilityAlertEnabled()) notFound();
  return <AlertUnsubscribePage />;
}
