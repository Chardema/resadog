"use client";

import { useEffect, useState, type Dispatch, type SetStateAction } from "react";
import type { useSession } from "next-auth/react";
import { getPetProfileCompletion, isPetBirthDateVerified } from "@/lib/pets";
import type { BookingFormData, Pet } from "./types";

// Animaux du compte (/api/pets). La liste `pets` reste déclarée dans la page,
// qui en a besoin avant cet appel : appelé plus haut, l'effet partirait avant
// ceux de l'offre 1re réservation et de l'abonnement.
export function usePets({
  session,
  status,
  setPets,
  setFormData,
}: {
  session: ReturnType<typeof useSession>["data"];
  status: ReturnType<typeof useSession>["status"];
  setPets: Dispatch<SetStateAction<Pet[]>>;
  setFormData: Dispatch<SetStateAction<BookingFormData>>;
}) {
  const [petsLoaded, setPetsLoaded] = useState(false);

  useEffect(() => {
    const fetchPets = async () => {
      const res = await fetch("/api/pets").catch(() => null);
      const data = res?.ok ? await res.json().catch(() => null) : null;
      // Animaux connus : le coupon automatique peut être essayé (15.3).
      setPetsLoaded(true);
      if (data) {
        const loadedPets: Pet[] = data.pets || [];
        setPets(loadedPets);
        const verified = loadedPets.filter(
          (pet) => getPetProfileCompletion(pet).isComplete && isPetBirthDateVerified(pet)
        );
        if (verified.length > 0) {
          setFormData((prev) =>
            prev.petIds.length > 0 ? prev : { ...prev, petIds: [verified[0].id] }
          );
        }
      }
    };
    if (status === "authenticated" && session?.user) fetchPets();
    // Mêmes dépendances que dans la page : setPets et setFormData sont stables.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [session, status]);
  return petsLoaded;
}
