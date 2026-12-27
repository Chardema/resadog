import type { ReactNode } from "react";
import { LatePickupFlagProvider } from "@/components/retard-reprise/LatePickupFlag";
import { isLatePickupEnabled } from "@/lib/retard-reprise";

export default function AdminBookingsLayout({ children }: { children: ReactNode }) {
  // Réglage absent : la page reste exactement celle d'avant.
  if (isLatePickupEnabled()) return <LatePickupFlagProvider>{children}</LatePickupFlagProvider>;
  return children;
}
