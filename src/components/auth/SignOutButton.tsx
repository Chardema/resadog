"use client";

import { signOut } from "next-auth/react";
import { Button } from "@/components/ui/button";
import { useState } from "react";
import { clearBookingDrafts } from "@/lib/booking-draft";

export function SignOutButton() {
  const [isLoading, setIsLoading] = useState(false);

  const handleSignOut = async () => {
    try {
      setIsLoading(true);
      // Déconnexion volontaire : la simulation de /booking est effacée.
      clearBookingDrafts();
      await signOut({
        callbackUrl: "/",
        redirect: true,
      });
    } catch (error) {
      console.error("Erreur lors de la déconnexion:", error);
      setIsLoading(false);
    }
  };

  return (
    <Button
      onClick={handleSignOut}
      disabled={isLoading}
      variant="outline"
      className="border-red-300 text-red-700 hover:bg-red-50 hover:text-red-800"
    >
      {isLoading ? "Déconnexion..." : "Se déconnecter"}
    </Button>
  );
}
