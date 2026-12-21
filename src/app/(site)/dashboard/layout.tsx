import type { ReactNode } from "react";
import { ReferralFlagProvider } from "@/components/parrainage/ReferralFlag";
import { isReferralEnabled } from "@/lib/parrainage";

export default function DashboardLayout({ children }: { children: ReactNode }) {
  // Réglage absent : le tableau de bord reste exactement celui d'avant.
  if (!isReferralEnabled()) return children;
  return <ReferralFlagProvider>{children}</ReferralFlagProvider>;
}
