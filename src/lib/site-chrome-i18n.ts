import type { RouteLocale } from "@/lib/route-locale";

// Libellés de l'en-tête (AppNav) et du pied de page (Footer), traduits dès le
// rendu serveur. Volontairement petit et importé statiquement : ces textes
// doivent être corrects dans le HTML brut des pages /en/..., sans attendre le
// traducteur client (src/lib/i18n.ts). Clé = texte français affiché.
type ChromeTranslation = { en: string; es: string; de?: string; nl?: string };

const SITE_CHROME_CATALOGUE: Record<string, ChromeTranslation> = {
  // En-tête
  "La Patte Dorée — Accueil": { en: "La Patte Dorée — Home", es: "La Patte Dorée — Inicio" },
  "Navigation principale": { en: "Main navigation", es: "Navegación principal" },
  "Menu principal": { en: "Main menu", es: "Menú principal" },
  "Ouvrir le menu": { en: "Open menu", es: "Abrir el menú" },
  "Fermer le menu": { en: "Close menu", es: "Cerrar el menú" },
  "Raccourcis de votre espace": { en: "Your account shortcuts", es: "Accesos de tu cuenta" },
  Services: { en: "Services", es: "Servicios" },
  Tarifs: { en: "Prices", es: "Precios" },
  Avis: { en: "Reviews", es: "Opiniones" },
  "À propos": { en: "About", es: "Sobre nosotros" },
  Contact: { en: "Contact", es: "Contacto" },
  Concept: { en: "Loyalty", es: "Fidelidad" },
  Accueil: { en: "Home", es: "Inicio" },
  Réserver: { en: "Book", es: "Reservar" },
  Animaux: { en: "Pets", es: "Mascotas" },
  Profil: { en: "Profile", es: "Perfil" },
  Historique: { en: "History", es: "Historial" },
  Premium: { en: "Premium", es: "Premium" },
  "Espace admin": { en: "Admin area", es: "Administración" },
  Admin: { en: "Admin", es: "Admin" },
  "Voir le site": { en: "View website", es: "Ver el sitio" },
  "Mon espace": { en: "My account", es: "Mi cuenta" },
  Connexion: { en: "Sign in", es: "Iniciar sesión" },
  "S'inscrire": { en: "Sign up", es: "Registrarse" },
  Langue: { en: "Language", es: "Idioma" },

  // Pied de page
  "Garde familiale de chiens et chats à Bussy-Saint-Georges, visites et promenades près de Disneyland Paris. Des photos et des nouvelles pendant la garde.": {
    en: "Family dog and cat care in Bussy-Saint-Georges, home visits and walks near Disneyland Paris. Photos and updates throughout the stay.",
    es: "Cuidado familiar de perros y gatos en Bussy-Saint-Georges, visitas y paseos cerca de Disneyland Paris. Fotos y noticias durante toda la estancia.",
  },
  "entreprise individuelle": { en: "sole trader", es: "empresa individual" },
  "Attestation de connaissances ACACED Chien & Chat n°": {
    en: "ACACED certificate of knowledge (Dog & Cat) No.",
    es: "Certificado de conocimientos ACACED Perro y Gato n.º",
  },
  Navigation: { en: "Navigation", es: "Navegación" },
  "Simuler & Réserver": { en: "Get a quote & book", es: "Calcular y reservar" },
  "Tarifs & Conditions": { en: "Prices & terms", es: "Precios y condiciones" },
  "À propos de Mégane": { en: "About Mégane", es: "Sobre Mégane" },
  "Programme Fidélité": { en: "Loyalty programme", es: "Programa de fidelidad" },
  "Premium ✨": { en: "Premium ✨", es: "Premium ✨" },
  "Mon Espace": { en: "My account", es: "Mi cuenta" },
  "Mes Animaux": { en: "My pets", es: "Mis mascotas" },
  "Connexion client": { en: "Client sign-in", es: "Acceso clientes" },
  "Près de chez vous": { en: "Local pages (in French)", es: "Páginas locales (en francés)" },
  "Garde chien Disneyland Paris": { en: "Dog sitting near Disneyland Paris", es: "Cuidado de perros cerca de Disneyland Paris" },
  "Pension familiale chien 77": { en: "Family dog boarding (77)", es: "Alojamiento familiar para perros (77)" },
  "Garde chien Seine-et-Marne (77)": { en: "Dog day care & walks (77)", es: "Guardería y paseos de perros (77)" },
  "Garde chat Seine-et-Marne (77)": { en: "Cat sitting (77)", es: "Cuidado de gatos (77)" },
  "Visite chat à domicile 77": { en: "Cat home visits (77)", es: "Visitas a gatos a domicilio (77)" },
  "Pet-sitting Seine-et-Marne": { en: "Pet sitting in Seine-et-Marne", es: "Cuidado de mascotas en Seine-et-Marne" },
  "Légal & Aide": { en: "Legal & help", es: "Legal y ayuda" },
  "Mentions légales": { en: "Legal notice", es: "Aviso legal" },
  "CGV & Annulation": { en: "Terms & cancellation", es: "Condiciones y cancelación" },
  "Politique de Confidentialité": { en: "Privacy policy", es: "Política de privacidad" },
  Cookies: { en: "Cookies", es: "Cookies" },
  "Gérer mes cookies": { en: "Manage cookies", es: "Gestionar cookies" },
  "Signaler un problème": { en: "Report a problem", es: "Informar de un problema" },
  "Tous droits réservés.": { en: "All rights reserved.", es: "Todos los derechos reservados." },
  "est une activité de": { en: "is a business of", es: "es una actividad de" },
};

/** Texte français inchangé en `fr` ou s'il n'a pas d'entrée ; DE/NL retombent sur l'anglais. */
export function translateSiteChrome(text: string, locale: RouteLocale): string {
  if (locale === "fr") return text;
  const entry = SITE_CHROME_CATALOGUE[text];
  if (!entry) return text;
  return entry[locale] ?? entry.en;
}

export function getSiteChromeSources(): string[] {
  return Object.keys(SITE_CHROME_CATALOGUE);
}
