import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import {
  isSessionLost,
  readSessionUserId,
  sessionUserIdOf,
  signInPathFor,
  submitPetForm,
  type SessionReading,
} from "@/lib/pet-form-session";

const readSource = (relPath: string) => fs.readFileSync(path.join(process.cwd(), relPath), "utf8");
const PET_PAGES = ["src/app/(site)/pets/new/page.tsx", "src/app/(site)/pets/[id]/edit/page.tsx"];

function submitWith(reading: SessionReading, missing: string[] = []) {
  const calls: string[] = [];
  const send = vi.fn(async () => {
    calls.push("send");
    return "envoyé";
  });
  const outcome = submitPetForm({
    ownerId: "compte-depart",
    readSessionUserId: async () => {
      calls.push("session");
      return reading;
    },
    missingFields: () => {
      calls.push("profil");
      return missing;
    },
    send,
  });
  return { outcome, calls, send };
}

describe("clic sur « Créer le profil » / « Enregistrer » : session d'abord, puis « Profil incomplet »", () => {
  it("sans session et profil incomplet : T2 seul, le contrôle du profil n'est même pas fait, rien n'est envoyé", async () => {
    const { outcome, calls, send } = submitWith(null, ["justificatif de date de naissance"]);
    expect(await outcome).toEqual({ kind: "session" });
    expect(calls).toEqual(["session"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("avec la session du départ et un profil incomplet : « Profil incomplet », rien n'est envoyé", async () => {
    const { outcome, calls, send } = submitWith("compte-depart", ["Race"]);
    expect(await outcome).toEqual({ kind: "incomplete", missingFields: ["Race"] });
    expect(calls).toEqual(["session", "profil"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("avec la session du départ et un profil complet : un seul envoi, après les deux contrôles", async () => {
    const { outcome, calls, send } = submitWith("compte-depart");
    expect(await outcome).toEqual({ kind: "sent", result: "envoyé" });
    expect(calls).toEqual(["session", "profil", "send"]);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("session illisible (réseau) : rien n'est envoyé", async () => {
    const { outcome, send } = submitWith(undefined);
    expect(await outcome).toEqual({ kind: "unknown" });
    expect(send).not.toHaveBeenCalled();
  });
});

describe("autre compte connecté dans le nouvel onglet", () => {
  it("refuse l'envoi sous un autre compte, même avec un profil complet : T2, saisie gardée", async () => {
    const { outcome, calls, send } = submitWith("autre-compte");
    expect(await outcome).toEqual({ kind: "session" });
    expect(calls).toEqual(["session"]);
    expect(send).not.toHaveBeenCalled();
  });

  it("traite un autre compte comme une session perdue, et seulement le compte du départ comme valide", () => {
    expect(isSessionLost("compte-depart", "compte-depart")).toBe(false);
    expect(isSessionLost("compte-depart", "autre-compte")).toBe(true);
    expect(isSessionLost("compte-depart", null)).toBe(true);
  });

  it("les deux fiches passent le compte du départ à submitPetForm, sans contrôle du profil avant", () => {
    for (const file of PET_PAGES) {
      const source = readSource(file);
      const handler = source.slice(source.indexOf("const handleSubmit"), source.indexOf("submitPetForm({"));
      expect(source, file).toContain("ownerId: owner.id,");
      expect(handler, file).not.toContain("getPetProfileCompletion(");
      expect(handler, file).not.toContain("fetch(");
    }
  });
});

describe("lecture de la session", () => {
  const respond = (body: unknown, status = 200) =>
    (async () => new Response(JSON.stringify(body), { status })) as unknown as typeof fetch;

  it("renvoie l'identifiant, null sans session ou avec la double authentification en attente, undefined si illisible", async () => {
    expect(await readSessionUserId(respond({ user: { id: "u1", twoFactorVerified: true } }))).toBe("u1");
    expect(await readSessionUserId(respond(null))).toBeNull();
    expect(await readSessionUserId(respond({}))).toBeNull();
    expect(await readSessionUserId(respond({ user: { id: "u1", twoFactorVerified: false } }))).toBeNull();
    expect(await readSessionUserId(respond({ error: "x" }, 500))).toBeUndefined();
    expect(await readSessionUserId((async () => { throw new TypeError("réseau"); }) as unknown as typeof fetch)).toBeUndefined();
    expect(sessionUserIdOf({ user: { id: "u2" } })).toBe("u2");
  });
});

describe("redirections vers la connexion", () => {
  it("garde le chemin complet (returnTo compris) et ajoute motif=animal pour les fiches seulement", () => {
    const fiche = new URL(signInPathFor("/pets/new?returnTo=/booking", { motif: "animal" }), "http://localhost");
    expect(fiche.pathname).toBe("/auth/signin");
    expect(fiche.searchParams.get("callbackUrl")).toBe("/pets/new?returnTo=/booking");
    expect(fiche.searchParams.get("motif")).toBe("animal");
    const liste = new URL(signInPathFor("/pets/abc/health"), "http://localhost");
    expect(liste.searchParams.get("callbackUrl")).toBe("/pets/abc/health");
    expect(liste.searchParams.has("motif")).toBe(false);
  });

  it("utilise router.replace (sans entrée d'historique) sur /pets et /pets/[id]/health", () => {
    for (const file of ["src/app/(site)/pets/page.tsx", "src/app/(site)/pets/[id]/health/page.tsx"]) {
      const source = readSource(file);
      expect(source, file).toContain("router.replace(signInPathFor(window.location.pathname + window.location.search))");
      expect(source, file).not.toContain('router.push("/auth/signin")');
    }
    expect(readSource("src/components/pets/usePetFormSession.ts")).toContain("router.replace(signInPathFor(");
  });

  it("n'affiche plus l'alert() directement pour un envoi de fichier raté (T2 si la session manque)", () => {
    const form = readSource("src/components/pets/PetProfileForm.tsx");
    expect(form).not.toMatch(/onUploadError=\{\(\) => alert\(/);
    for (const file of PET_PAGES) expect(readSource(file), file).toContain("onUploadError={handleUploadError}");
  });
});
