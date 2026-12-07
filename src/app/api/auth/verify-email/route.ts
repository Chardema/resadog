import { NextRequest, NextResponse } from "next/server";
import { consumeEmailVerification } from "@/lib/auth/email-verification";
import { distributedRateLimit } from "@/lib/rate-limit";
import { getClientIp } from "@/lib/auth/password";
import { RETURN_PATHS, readReturnKey } from "@/lib/auth/return-key";

export async function GET(request: NextRequest) {
  const email = request.nextUrl.searchParams.get("email");
  const token = request.nextUrl.searchParams.get("token");
  const destination = new URL("/auth/signin", request.url);
  // Clé de retour revérifiée à l'ouverture (liste fermée) ; le chemin vient
  // du serveur, jamais du lien. Ancien lien sans clé : connexion habituelle.
  const returnKey = readReturnKey(request.nextUrl.searchParams);
  const redirectWith = (verification: string) => {
    destination.searchParams.set("verification", verification);
    if (returnKey) destination.searchParams.set("callbackUrl", RETURN_PATHS[returnKey]);
    return NextResponse.redirect(destination);
  };

  if (!email || !token || token.length < 32) {
    return redirectWith("invalid");
  }

  const { success } = await distributedRateLimit(
    `verify-email:${getClientIp(request)}:${email.toLowerCase()}`,
    { maxRequests: 10, windowSeconds: 3600 }
  );
  if (!success) {
    return redirectWith("rate-limited");
  }

  try {
    const verified = await consumeEmailVerification(email, token);
    return redirectWith(verified ? "success" : "invalid");
  } catch (error) {
    console.error("Erreur vérification email:", error);
    return redirectWith("error");
  }
}
