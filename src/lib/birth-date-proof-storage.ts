import "server-only";

import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { BIRTH_DATE_PROOF_BUCKET } from "@/lib/pet-birth-date-proof-upload";

// Bucket privé des justificatifs de naissance (C50), serveur seulement : la
// clé de service passe outre les règles d'accès de Supabase et ne doit jamais
// atteindre le navigateur (jamais de variable NEXT_PUBLIC_, jamais importé par
// un fichier "use client"). Client créé à la première utilisation, sans
// session. Simulé dans les tests.
let client: SupabaseClient | null = null;

export class BirthDateProofStorageNotConfiguredError extends Error {
  constructor() {
    super("Stockage des justificatifs non configuré : SUPABASE_URL et SUPABASE_SERVICE_ROLE_KEY sont requis côté serveur.");
    this.name = "BirthDateProofStorageNotConfiguredError";
  }
}

export function getBirthDateProofBucket() {
  if (!client) {
    const url = process.env.SUPABASE_URL?.trim();
    const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY?.trim();
    // Jamais de repli : sans ces deux variables, aucun envoi ni aucune lecture.
    if (!url || !serviceRoleKey) throw new BirthDateProofStorageNotConfiguredError();
    client = createClient(url, serviceRoleKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
    });
  }
  return client.storage.from(BIRTH_DATE_PROOF_BUCKET);
}
