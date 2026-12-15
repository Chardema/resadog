"use client";

import { useEffect, useState } from "react";
import { CallMegane, InvalidTrackingLink, TrackingRequestView } from "@/components/suivi/TrackingRequestView";
import type { TrackingView } from "@/lib/booking-tracking-view";

// Page privée de suivi (C29 à C34). Le jeton est dans le fragment (#), que le
// navigateur n'envoie jamais au serveur ni dans le Referer : la page le lit puis
// l'envoie dans le corps d'un POST. Jamais dans le chemin ni dans la requête.

type PageState =
  | { kind: "loading" }
  | { kind: "valid"; view: TrackingView }
  | { kind: "invalid" }
  | { kind: "error" };

export default function TrackingPage() {
  const [state, setState] = useState<PageState>({ kind: "loading" });

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      // E9 écrit « …/suivi#jeton. Il reste valable… » : certaines messageries
      // gardent le point final dans le lien. Le jeton (base64url) n'a jamais de
      // ponctuation, on la retire.
      const token = window.location.hash.slice(1).replace(/[^A-Za-z0-9_-]+$/, "");
      // Sans jeton, même page que pour un lien expiré ou inconnu (C32).
      if (!token) return setState({ kind: "invalid" });
      setState({ kind: "loading" });
      try {
        const response = await fetch("/api/suivi", {
          method: "POST",
          cache: "no-store",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        if (!response.ok) throw new Error(String(response.status));
        const data = await response.json();
        if (cancelled) return;
        setState(data.valid ? { kind: "valid", view: data.view } : { kind: "invalid" });
      } catch {
        if (!cancelled) setState({ kind: "error" });
      }
    };
    void load();
    window.addEventListener("hashchange", load);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", load);
    };
  }, []);

  return (
    <main className="min-h-[70vh] bg-[#FDFBF7] px-4 pb-10 pt-28 md:pt-32">
      <div className="mx-auto max-w-xl">
        {state.kind === "loading" && <p className="text-center text-gray-600" role="status">Chargement...</p>}
        {state.kind === "error" && (
          <div className="space-y-4">
            <p className="text-center font-semibold text-red-700" role="alert">Une erreur est survenue</p>
            <CallMegane />
          </div>
        )}
        {state.kind === "invalid" && <InvalidTrackingLink />}
        {state.kind === "valid" && <TrackingRequestView view={state.view} />}
      </div>
    </main>
  );
}
