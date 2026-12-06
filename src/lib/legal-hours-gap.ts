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
// Ajustements relus par Fonctionnalités : l’heure de Paris après 20 h, et,
// dans les versions traduites, la veille de la date de la garderie.
// À FAIRE RELIRE PAR UN JURISTE : la phrase finale des versions traduites,
// qui dit que le français fait foi (« En cas de divergence, la version
// française fait foi. », non affichée dans le bloc français). Pas de
// remboursement sous 48 h ici (voulu : partie « prix qui baisse » à part).
export const CGV_HOURS_GAP_CLAUSE: Record<Locale, { label: string; text: string }> = {
  fr: {
    label: "Modification d’horaires d’une garderie :",
    text: "Si les nouveaux horaires font monter le prix, l’écart se paie uniquement sur le site, depuis votre espace client, au plus tard la veille de la garde à 20 h (heure de Paris). Tant que l’écart n’est pas payé, vos horaires d’origine restent valables ; passé ce délai, la modification est annulée.",
  },
  en: {
    label: "Change of day care times:",
    text: "If the new times increase the price, the difference can only be paid on the website, from your account, no later than 8 pm (Paris time) on the day before your day care date. Until the difference is paid, your original times stay valid; after that deadline, the change is cancelled. In case of any discrepancy, the French version prevails.",
  },
  es: {
    label: "Cambio de horario de una guardería:",
    text: "Si el nuevo horario aumenta el precio, la diferencia se paga únicamente en el sitio web, desde su área de cliente, a más tardar a las 20:00 (hora de París) del día antes de la fecha de la guardería. Mientras no se pague la diferencia, se mantiene su horario original; pasado ese plazo, el cambio se cancela. En caso de discrepancia, prevalece la versión francesa.",
  },
  de: {
    label: "Änderung der Zeiten bei Tagesbetreuung:",
    text: "Wenn die neuen Zeiten den Preis erhöhen, wird die Differenz ausschließlich auf der Website in Ihrem Kundenbereich bezahlt, spätestens am Tag vor dem Datum Ihrer Tagesbetreuung um 20 Uhr (Pariser Zeit). Solange die Differenz nicht bezahlt ist, gelten Ihre ursprünglichen Zeiten; nach Ablauf der Frist entfällt die Änderung. Bei Abweichungen ist die französische Fassung maßgeblich.",
  },
};
