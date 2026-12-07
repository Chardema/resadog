"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { PET_SIGN_IN_MOTIF, readSessionUserId, sessionUserIdOf, signInPathFor } from "@/lib/pet-form-session";

type PetFormOwner = { id: string; role?: string | null };

/**
 * Session d'une fiche animal.
 * - Avant le premier affichage du formulaire : chargement (cas A), ou
 *   connexion avec retour et T1 sans session (cas B, sans entrée d'historique).
 * - Ensuite, `owner` est figé : aucune revérification de session ne repasse
 *   par le chargement ni ne démonte le formulaire. Une session perdue affiche
 *   seulement T2 (cas C), et rien n'est envoyé tout seul au retour.
 */
export function usePetFormSession({ formReady }: { formReady: boolean }) {
  const router = useRouter();
  const { data: session, status } = useSession();
  const sessionUserId = sessionUserIdOf(session);
  const [owner, setOwner] = useState<PetFormOwner | null>(null);
  const [sessionLost, setSessionLost] = useState(false);
  const [scrollRequest, setScrollRequest] = useState(0);
  const noticeRef = useRef<HTMLDivElement>(null);

  // Premier affichage du formulaire : compte figé (mise à jour pendant le rendu,
  // sans passage par un écran intermédiaire).
  if (!owner && formReady && status === "authenticated" && sessionUserId) {
    setOwner({ id: sessionUserId, role: session?.user?.role });
  }

  // Changements de session signalés par next-auth (déconnexion dans un autre
  // onglet) : T2 sans redirection. « loading » est ignoré.
  const sessionKey = owner && status !== "loading" ? `${status}:${sessionUserId ?? ""}` : null;
  const [lastSessionKey, setLastSessionKey] = useState<string | null>(null);
  if (sessionKey !== lastSessionKey) {
    setLastSessionKey(sessionKey);
    if (owner && sessionKey) setSessionLost(!sessionUserId);
  }

  const redirectToSignIn = useCallback(() => {
    router.replace(signInPathFor(window.location.pathname + window.location.search, { motif: PET_SIGN_IN_MOTIF }));
  }, [router]);

  // Cas B : sans session avant le formulaire.
  useEffect(() => {
    if (!owner && status === "unauthenticated") redirectToSignIn();
  }, [owner, status, redirectToSignIn]);

  // Retour sur l'onglet : relecture de la session (next-auth ne la relit pas
  // quand elle est vide). T2 apparaît ou disparaît, sans défilement.
  useEffect(() => {
    if (!owner) return;
    let active = true;
    const recheck = async () => {
      if (document.visibilityState !== "visible") return;
      const userId = await readSessionUserId();
      if (active && userId !== undefined) setSessionLost(!userId);
    };
    window.addEventListener("focus", recheck);
    document.addEventListener("visibilitychange", recheck);
    return () => {
      active = false;
      window.removeEventListener("focus", recheck);
      document.removeEventListener("visibilitychange", recheck);
    };
  }, [owner]);

  // Après un clic ou un envoi de fichier raté : l'encadré T2 est amené à
  // l'écran (sans animation si le mouvement est réduit).
  useEffect(() => {
    if (scrollRequest === 0) return;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    noticeRef.current?.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
  }, [scrollRequest]);

  const showSessionLost = useCallback(() => {
    setSessionLost(true);
    setScrollRequest((count) => count + 1);
  }, []);

  /** Clic ou envoi de fichier : lecture fraîche de la session. */
  const readSession = useCallback(async () => {
    const userId = await readSessionUserId();
    if (userId) setSessionLost(false);
    return userId;
  }, []);

  /**
   * Envoi de photo ou de justificatif raté : T2 si la session manque, sinon
   * l'alerte habituelle.
   */
  const handleUploadError = useCallback(
    async (message: string) => {
      const userId = await readSessionUserId();
      if (userId === null) showSessionLost();
      else alert(message);
    },
    [showSessionLost],
  );

  return { owner, status, sessionLost, noticeRef, redirectToSignIn, readSession, showSessionLost, handleUploadError };
}
