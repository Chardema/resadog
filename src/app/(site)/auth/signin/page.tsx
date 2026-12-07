"use client";

import { Suspense, useEffect, useState } from "react";
import { returnKeyFromCallbackUrl } from "@/lib/auth/return-key";
import { RETOUR_TEXTS } from "@/components/booking/RetourNotice";
import { signIn } from "next-auth/react";
import { useRouter, useSearchParams } from "next/navigation";
import Link from "next/link";
import { ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { SocialAuthButtons } from "@/components/auth/SocialAuthButtons";
import { NETWORK_ERROR, SIGNIN_GENERIC_ERROR, parseApiResponse } from "@/lib/auth/api-error";
import { safeSitePath } from "@/lib/safe-path";
import { PET_SIGN_IN_MOTIF } from "@/lib/pet-form-session";

function SignInContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const callbackUrl = safeSitePath(searchParams.get("callbackUrl"));
  // Lien d'un e-mail de modification d'horaires (maquette H1-F) : adresse
  // préremplie, puis arrivée sur la fiche de la garde (callbackUrl).
  const forHoursChange = searchParams.get("motif") === "modification";
  // Arrivée depuis une fiche animal sans session (fiche-animal-sans-connexion.md, T1).
  const forPetProfile = searchParams.get("motif") === PET_SIGN_IN_MOTIF;
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState("");
  const [needsTwoFactor, setNeedsTwoFactor] = useState(false);
  const [useRecoveryCode, setUseRecoveryCode] = useState(false);
  const [formData, setFormData] = useState({
    email: "",
    password: "",
    secondFactor: "",
  });
  // Adresse non confirmée (mot de passe correct) : bouton de renvoi sous le
  // message, pour l'adresse saisie seulement ; désactivé après un envoi
  // réussi, jusqu'au rechargement.
  const [unverifiedEmail, setUnverifiedEmail] = useState<string | null>(null);
  const [resendLoading, setResendLoading] = useState(false);
  const [resendSent, setResendSent] = useState(false);
  const [resendMessage, setResendMessage] = useState("");
  const [resendError, setResendError] = useState("");
  const showResend = !needsTwoFactor && unverifiedEmail !== null && unverifiedEmail === formData.email;
  // Arrivée par le lien d'activation (tout résultat) : titre « Se connecter »,
  // sous-titre T2 pour un retour vers la réservation.
  const afterVerificationLink = searchParams.has("verification");
  const resumingBooking = afterVerificationLink && returnKeyFromCallbackUrl(callbackUrl) === "reservation";
  // Lien d'activation et motif=animal ensemble : le lien prime (dernière action
  // du client, compte déjà créé), donc jamais T1 de la fiche animal après le lien.

  const successMessage =
    searchParams.get("verification") === "success"
      ? "Adresse confirmée. Votre compte est maintenant actif."
      : searchParams.get("reset") === "true"
        ? "Mot de passe modifié. Toutes vos anciennes sessions ont été révoquées."
        : "";
  const verificationError =
    searchParams.get("verification") === "invalid"
      ? "Ce lien de vérification est invalide ou a expiré."
      : searchParams.get("verification") === "rate-limited"
        ? "Trop de tentatives de vérification. Réessayez plus tard."
        : searchParams.get("verification") === "error"
          ? "La vérification est momentanément indisponible."
          : "";

  // Adresse du lien de l'e-mail, dans le fragment « #email=… » (jamais envoyé
  // au serveur) : lue ici, puis effacée de la barre d'adresse.
  useEffect(() => {
    const prefill = new URLSearchParams(window.location.hash.slice(1)).get("email");
    if (prefill === null) return;
    window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    if (prefill.length <= 254) setFormData((current) => (current.email ? current : { ...current, email: prefill }));
  }, []);

  const completeSignIn = async () => {
    const result = await signIn("credentials", {
      email: formData.email,
      password: formData.password,
      secondFactor: formData.secondFactor,
      redirect: false,
    });
    if (result?.error) throw new Error("Identifiants ou code de sécurité incorrects.");
    router.push(callbackUrl);
    router.refresh();
  };

  const handleSubmit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError("");
    setIsLoading(true);

    try {
      if (!needsTwoFactor) {
        const response = await fetch("/api/auth/preflight", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ email: formData.email, password: formData.password }),
        }).catch(() => {
          throw new Error(NETWORK_ERROR);
        });
        const result = await parseApiResponse<{ requiresTwoFactor?: boolean }>(response, SIGNIN_GENERIC_ERROR);
        setUnverifiedEmail(!result.ok && result.data?.emailUnverified === true ? formData.email : null);
        if (!result.ok) throw new Error(result.error);
        if (result.data.requiresTwoFactor) {
          setNeedsTwoFactor(true);
          return;
        }
      }
      await completeSignIn();
    } catch (requestError) {
      // TypeError/SyntaxError = message technique du navigateur, jamais affiché tel quel.
      setError(
        requestError instanceof Error && !(requestError instanceof TypeError) && !(requestError instanceof SyntaxError)
          ? requestError.message
          : SIGNIN_GENERIC_ERROR
      );
    } finally {
      setIsLoading(false);
    }
  };

  // Même appel que « Vérifiez votre boîte mail », avec la clé de retour
  // déduite du callbackUrl : réponse générique, jamais de révélation.
  const resendVerification = async () => {
    if (!unverifiedEmail) return;
    setResendLoading(true);
    setResendMessage("");
    setResendError("");
    try {
      const response = await fetch("/api/auth/resend-verification", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: unverifiedEmail, retour: returnKeyFromCallbackUrl(callbackUrl) ?? undefined }),
      }).catch(() => {
        throw new Error(NETWORK_ERROR);
      });
      const result = await parseApiResponse<{ message?: string }>(response, "Envoi impossible.");
      if (!result.ok) throw new Error(result.error);
      setResendMessage(result.data.message || "");
      setResendSent(true);
    } catch (requestError) {
      setResendError(
        requestError instanceof Error && !(requestError instanceof TypeError) && !(requestError instanceof SyntaxError)
          ? requestError.message
          : "Envoi impossible."
      );
    } finally {
      setResendLoading(false);
    }
  };

  return (
    <main className="min-h-screen bg-[#FDFbf7] px-5 py-12 sm:grid sm:place-items-center">
      <section className="mx-auto w-full max-w-[440px] rounded-[2rem] border border-orange-100 bg-white p-7 shadow-2xl shadow-orange-950/10 sm:p-10">
        <div className="mb-7 text-center">
          <Link href="/" className="mx-auto mb-5 grid h-14 w-14 place-items-center rounded-2xl bg-orange-800 text-2xl text-white">
            🐾
          </Link>
          <h1 className="text-3xl font-extrabold text-gray-950">
            {needsTwoFactor
              ? "Vérification de sécurité"
              : forHoursChange
                ? "Connectez-vous pour voir la modification"
                : afterVerificationLink || forPetProfile
                  ? "Se connecter"
                  : "Bon retour !"}
          </h1>
          <p className="mt-2 text-sm leading-6 text-gray-500">
            {needsTwoFactor
              ? "Saisissez le code de votre application d'authentification."
              : forHoursChange
                ? "Pour votre sécurité, l’écart se paie depuis votre espace client."
                : resumingBooking
                  ? RETOUR_TEXTS.T2
                  : forPetProfile && !afterVerificationLink
                    ? "Connectez-vous ou créez un compte pour remplir la fiche de votre compagnon."
                  : "Connectez-vous pour gérer vos gardes."}
          </p>
        </div>

        {(successMessage || verificationError || error) && (
          <p role={successMessage && !error ? "status" : "alert"} aria-live={successMessage && !error ? "polite" : "assertive"} className={`mb-5 rounded-xl border p-3 text-sm font-semibold ${
            successMessage && !error
              ? "border-emerald-200 bg-emerald-50 text-emerald-800"
              : "border-red-200 bg-red-50 text-red-700"
          }`}>
            {error || successMessage || verificationError}
            {!error && !successMessage && searchParams.get("verification") === "invalid" && (
              <span className="mt-1 block font-normal">{RETOUR_TEXTS.T7}</span>
            )}
          </p>
        )}

        {showResend && (
          <div className="-mt-2 mb-5">
            <button
              type="button"
              disabled={resendLoading || resendSent}
              onClick={resendVerification}
              className="h-12 w-full rounded-xl border border-gray-300 bg-white font-bold text-gray-950 hover:bg-gray-50 disabled:opacity-50"
            >
              {resendLoading ? "Envoi..." : "Renvoyer l'email"}
            </button>
            {resendMessage && (
              <div role="status" aria-live="polite" className="mt-3 rounded-xl bg-emerald-50 p-3 text-sm font-semibold text-emerald-800">
                <p>{resendMessage}</p>
                <p className="mt-1 font-normal">{RETOUR_TEXTS.T9}</p>
              </div>
            )}
            {resendError && <p role="alert" className="mt-3 rounded-xl bg-red-50 p-3 text-sm font-semibold text-red-700">{resendError}</p>}
          </div>
        )}

        <form onSubmit={handleSubmit} className="space-y-5">
          {!needsTwoFactor ? (
            <>
              <div className="space-y-2">
                <Label htmlFor="email">{forHoursChange ? "E-mail" : "Email"}</Label>
                <Input
                  id="email"
                  type="email"
                  autoComplete="email"
                  required
                  value={formData.email}
                  onChange={(event) => setFormData({ ...formData, email: event.target.value })}
                  className="h-12 rounded-xl"
                  placeholder="vous@exemple.com"
                />
              </div>
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">
                  <Label htmlFor="password">Mot de passe</Label>
                  <Link href="/auth/forgot-password" className="ml-auto text-xs font-semibold text-orange-700 hover:underline">
                    Mot de passe oublié ?
                  </Link>
                </div>
                <Input
                  id="password"
                  type="password"
                  autoComplete="current-password"
                  required
                  value={formData.password}
                  onChange={(event) => setFormData({ ...formData, password: event.target.value })}
                  className="h-12 rounded-xl"
                />
              </div>
            </>
          ) : (
            <div className="space-y-2">
              <Label htmlFor="second-factor">
                {useRecoveryCode ? "Code de récupération" : "Code à 6 chiffres"}
              </Label>
              <Input
                id="second-factor"
                inputMode={useRecoveryCode ? "text" : "numeric"}
                autoComplete="one-time-code"
                required
                autoFocus
                value={formData.secondFactor}
                onChange={(event) =>
                  setFormData({ ...formData, secondFactor: event.target.value })
                }
                className={`h-14 rounded-xl text-center font-mono ${useRecoveryCode ? "px-2 text-lg tracking-widest" : "text-lg tracking-[0.2em]"}`}
                placeholder={useRecoveryCode ? "XXXX-XXXX-XXXX" : "000000"}
              />
              <button
                type="button"
                onClick={() => {
                  setUseRecoveryCode(!useRecoveryCode);
                  setFormData({ ...formData, secondFactor: "" });
                }}
                className="text-sm font-semibold text-orange-700 hover:underline"
              >
                {useRecoveryCode ? "Utiliser l'application" : "Utiliser un code de récupération"}
              </button>
            </div>
          )}

          <Button type="submit" disabled={isLoading} className="h-13 w-full rounded-xl bg-gray-950 text-base font-bold hover:bg-orange-800">
            <ShieldCheck className="h-5 w-5" />
            {isLoading ? "Vérification..." : needsTwoFactor ? "Valider le code" : "Se connecter"}
          </Button>
        </form>

        {forHoursChange && !needsTwoFactor && (
          <p className="mt-3 text-center text-sm text-gray-600">Vous arrivez ensuite sur la fiche de la garde.</p>
        )}

        {!needsTwoFactor && <SocialAuthButtons callbackUrl={callbackUrl} />}

        <p className="mt-7 border-t border-gray-100 pt-6 text-center text-sm text-gray-500">
          Pas encore de compte ?{" "}
          <Link href={callbackUrl !== "/dashboard" ? `/auth/signup?callbackUrl=${encodeURIComponent(callbackUrl)}` : "/auth/signup"} className="font-bold text-gray-950 hover:text-orange-700">
            Créer un compte
          </Link>
        </p>
      </section>
    </main>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="min-h-screen bg-[#FDFbf7]" />}>
      <SignInContent />
    </Suspense>
  );
}
