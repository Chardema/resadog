import { handleAlertProcessing } from "@/lib/availability-alert-api";

// Traitement des alertes de disponibilité. Volontairement absent de
// vercel.json : aucun déclenchement automatique tant qu'il n'est pas décidé.
export const dynamic = "force-dynamic";

export const GET = handleAlertProcessing;
