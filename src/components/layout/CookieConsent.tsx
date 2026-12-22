"use client";

import { useState, useEffect } from "react";
import { motion, AnimatePresence } from "framer-motion";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { Cookie } from "lucide-react";
import {
  GOOGLE_CONSENT_EVENT,
  GOOGLE_CONSENT_STORAGE_KEY,
  OPEN_COOKIE_SETTINGS_EVENT,
  type GoogleConsentChoice,
} from "@/lib/google-consent";
import {
  discardPendingBookingConversions,
  flushPendingBookingConversions,
  loadGoogleTag,
  revokeGoogleTag,
} from "@/lib/google-analytics";

type CookieConsentProps = {
  promptOnFirstVisit: boolean;
};

export function CookieConsent({ promptOnFirstVisit }: CookieConsentProps) {
  const [isVisible, setIsVisible] = useState(false);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setIsVisible(
        promptOnFirstVisit && !localStorage.getItem(GOOGLE_CONSENT_STORAGE_KEY)
      );
    }, 0);
    const openSettings = () => setIsVisible(true);
    window.addEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener(OPEN_COOKIE_SETTINGS_EVENT, openSettings);
    };
  }, [promptOnFirstVisit]);

  useEffect(() => {
    // Conversion de réservation restée en attente (consentement accordé sur
    // une autre page ou lors d'une visite précédente) : envoi après vérif serveur.
    void flushPendingBookingConversions();
  }, []);

  const saveChoice = (choice: GoogleConsentChoice) => {
    localStorage.setItem(GOOGLE_CONSENT_STORAGE_KEY, choice);
    // gtag.js n'est chargé qu'après « Tout accepter » ; un refus (y compris
    // un retrait après acceptation) repasse le consentement à « denied » et
    // oublie les conversions en attente (les marqueurs « déjà envoyé » restent).
    if (choice === "accepted") {
      loadGoogleTag();
      void flushPendingBookingConversions();
    } else {
      revokeGoogleTag();
      discardPendingBookingConversions();
    }
    window.dispatchEvent(new CustomEvent(GOOGLE_CONSENT_EVENT, { detail: choice }));
    setIsVisible(false);
  };

  return (
    <AnimatePresence>
      {isVisible && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          // Sur mobile, en haut et compact : il couvre l'en-tête et la photo, pas
          // les prix ni le bouton des dates du premier écran.
          className="fixed left-0 right-0 top-0 z-[60] md:bottom-4 md:left-auto md:right-4 md:top-auto md:max-w-md"
        >
          <div className="flex flex-col gap-2 border border-gray-200 bg-white p-3 pt-[max(0.75rem,env(safe-area-inset-top))] shadow-2xl md:gap-3 md:rounded-lg md:p-5">
            <div className="flex items-start gap-3">
              <Cookie className="mt-0.5 h-5 w-5 shrink-0 text-orange-700" aria-hidden="true" />
              <div>
                <h3 className="text-sm font-bold text-gray-900 md:text-base">Vos préférences de cookies</h3>
                <p className="mt-1 text-xs leading-4 text-gray-600 md:text-sm md:leading-5">
                  Les cookies essentiels assurent la connexion et les paiements. Avec votre accord,
                  Google Analytics nous aide à mesurer les visites et l’efficacité de nos annonces.
                </p>
              </div>
            </div>
            <div className="grid grid-cols-2 gap-x-3 gap-y-2 md:gap-y-3">
              <Button onClick={() => saveChoice("accepted")} className="h-11 bg-gray-950 text-white hover:bg-gray-800">
                Tout accepter
              </Button>
              <Button onClick={() => saveChoice("rejected")} variant="outline" className="h-11 border-gray-300">
                Refuser
              </Button>
              <Link href="/legal/cookies" className="col-span-2 text-center text-sm font-medium text-orange-700 underline-offset-4 hover:underline">
                En savoir plus et gérer mes préférences
              </Link>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
