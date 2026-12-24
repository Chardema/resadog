import type { Metadata } from "next";
import { notFound, redirect } from "next/navigation";
import { PhotoPackPageView, type PhotoPackReturn } from "@/components/photo-pack/PhotoPackCard";
import { auth } from "@/lib/auth";
import { photoPackPath } from "@/lib/photo-pack";
import { getPhotoPackView } from "@/lib/photo-pack-server";

// Page du pack photos : bouton des e-mails (?depuis=email) et retours de la
// page de paiement (?etat=retour | annule). Au retour, l'état est relu dans
// Stripe : le webhook peut arriver après la personne.
export const dynamic = "force-dynamic";
export const metadata: Metadata = { robots: { index: false, follow: false } };

const RETURNS: Record<string, PhotoPackReturn> = { retour: "RETURNED", annule: "CANCELLED" };

export default async function PhotoPackPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ etat?: string; depuis?: string }>;
}) {
  const { id } = await params;
  const { etat, depuis } = await searchParams;
  const fromEmail = depuis === "email";
  const session = await auth();
  if (!session?.user?.id) {
    redirect(`/auth/signin?${new URLSearchParams({ callbackUrl: photoPackPath(id, fromEmail) })}`);
  }

  const returned = RETURNS[etat ?? ""] ?? null;
  const loaded = await getPhotoPackView(id, session.user.id, { sync: returned !== null });
  if (!loaded) notFound();
  // Page quittée sans payer : rien à vérifier, la garde n'est pas touchée.
  const view = returned === "CANCELLED" ? { ...loaded, checking: false } : loaded;
  return <PhotoPackPageView view={view} placement={fromEmail ? "EMAIL" : "HISTORY"} returned={returned} />;
}
