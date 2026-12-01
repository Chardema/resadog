import type { ReactNode } from "react";
import { buildMetadata } from "@/lib/seo";

// Page publique statique, régénérée au plus toutes les heures (ISR).
export const revalidate = 3600;

export const metadata = buildMetadata({
  title: "Programme fidélité et Premium",
  description:
    "Découvrez le programme de fidélité La Patte Dorée et les avantages Premium pour vos gardes de chiens et chats en Seine-et-Marne.",
  path: "/concept",
});

export default function ConceptLayout({ children }: { children: ReactNode }) {
  return children;
}
