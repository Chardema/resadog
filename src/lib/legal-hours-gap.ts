import type { Locale } from "@/lib/i18n-core";

// À FAIRE RELIRE PAR UN JURISTE AVANT FUSION.
// Clause CGV de l’écart à payer quand de nouveaux horaires de garderie font
// monter le prix (« garderie-ecart-prix-ux.md », section « Phrase pour les
// CGV », partie « prix qui monte » seulement ; le remboursement viendra avec
// une autre PR). Français de la source ; allemand de la relecture allemande
// (premières phrases, jusqu’à « entfällt die Änderung ») ; anglais et espagnol
// traduits sur le vocabulaire des e-mails de l’écart. Les CGV restent en
// français (data-no-translate) : la page affiche la clause française, puis sa
// version dans la langue du visiteur. Hors des dossiers lus par
// scripts/generate-translations.mjs, comme booking-legal-de.ts.
export const CGV_HOURS_GAP_CLAUSE: Record<Locale, { label: string; text: string }> = {
  fr: {
    label: "Modification d’horaires d’une garderie :",
    text: "Si les nouveaux horaires font monter le prix, l’écart se paie uniquement sur le site, depuis votre espace client, au plus tard la veille de la garde à 20 h. Tant que l’écart n’est pas payé, vos horaires d’origine restent valables ; passé ce délai, la modification est annulée.",
  },
  en: {
    label: "Change of day care times:",
    text: "If the new times increase the price, the difference can only be paid on the website, from your account, no later than 8 pm on the day before the day care. Until the difference is paid, your original times stay valid; after that deadline, the change is cancelled.",
  },
  es: {
    label: "Cambio de horario de una guardería:",
    text: "Si el nuevo horario aumenta el precio, la diferencia se paga únicamente en el sitio web, desde su área de cliente, a más tardar a las 20:00 del día anterior a la guardería. Mientras no se pague la diferencia, se mantiene su horario original; pasado ese plazo, el cambio se cancela.",
  },
  de: {
    label: "Änderung der Zeiten bei Tagesbetreuung:",
    text: "Wenn die neuen Zeiten den Preis erhöhen, wird die Differenz ausschließlich auf der Website in Ihrem Kundenbereich bezahlt, spätestens am Vortag der Betreuung um 20 Uhr. Solange die Differenz nicht bezahlt ist, gelten Ihre ursprünglichen Zeiten; nach Ablauf der Frist entfällt die Änderung.",
  },
};
