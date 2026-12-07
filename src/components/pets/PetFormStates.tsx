"use client";

import type { Ref } from "react";
import Link from "next/link";
import { Loader2 } from "lucide-react";

// Textes T2 à T4 (fiche-animal-sans-connexion.md), traduits en EN, ES et DE
// dans les dictionnaires i18n.*.ts.
export const SESSION_LOST_TEXT =
  "Vous n'êtes plus connecté. Votre saisie reste sur cette page, gardez-la ouverte. Connectez-vous dans un nouvel onglet, puis revenez valider ici.";
export const SESSION_LOST_SIGN_IN_LABEL = "Me connecter (nouvel onglet)";
export const PET_PROFILE_UNAVAILABLE_TEXT = "Impossible d'ouvrir cette fiche.";

const DARK_LINK_CLASS =
  "flex min-h-12 w-full items-center justify-center rounded-md bg-gray-950 px-3 py-2 text-center text-sm font-bold text-white hover:bg-orange-800";

/** Cas A : vérification de session (et chargement de la fiche), avant le premier affichage du formulaire. */
export function PetFormLoading() {
  return (
    <div role="status" aria-label="Chargement..." className="flex min-h-screen items-center justify-center bg-[#FDFbf7] text-orange-600">
      <Loader2 className="h-10 w-10 animate-spin" aria-hidden="true" />
    </div>
  );
}

/** Cas C : session perdue pendant la saisie. Dans le flux, juste au-dessus de la barre d'actions. */
export function SessionLostNotice({ noticeRef }: { noticeRef?: Ref<HTMLDivElement> }) {
  return (
    <div
      ref={noticeRef}
      role="alert"
      data-session-lost
      className="scroll-mt-24 rounded-lg border border-orange-200 bg-orange-50 p-4 text-sm font-semibold text-orange-900"
    >
      <p>{SESSION_LOST_TEXT}</p>
      {/* Connexion seule (ni callbackUrl ni motif) : pas de second formulaire vide dans le nouvel onglet. */}
      <Link href="/auth/signin" target="_blank" rel="noopener" className={`mt-3 ${DARK_LINK_CLASS}`}>
        {SESSION_LOST_SIGN_IN_LABEL}
      </Link>
    </div>
  );
}

/** Cas D : fiche impossible à ouvrir (403, 404, 500, réseau). Ni formulaire, ni barre d'actions. */
export function PetProfileUnavailable() {
  return (
    <div className="min-h-screen bg-[#FDFbf7] pb-24">
      <main className="container mx-auto max-w-5xl px-4 pt-28 sm:px-6 md:pt-32">
        <div className="mx-auto max-w-md rounded-lg border border-gray-200 bg-white p-6 text-center">
          <h1 className="text-2xl font-extrabold text-gray-950">{PET_PROFILE_UNAVAILABLE_TEXT}</h1>
          <Link href="/pets" className={`mt-5 ${DARK_LINK_CLASS}`}>
            Retour aux animaux
          </Link>
        </div>
      </main>
    </div>
  );
}
