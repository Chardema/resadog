import type { RouteLocale } from "@/lib/route-locale";

// Libellés de l'en-tête (AppNav) et du pied de page (Footer), traduits dès le
// rendu serveur (FR, EN, ES, DE, NL). Volontairement petit et importé statiquement : ces textes
// doivent être corrects dans le HTML brut des pages /en/..., sans attendre le
// traducteur client (src/lib/i18n.ts). Clé = texte français affiché.
type ChromeTranslation = { en: string; es: string; de?: string; nl?: string };

const SITE_CHROME_CATALOGUE: Record<string, ChromeTranslation> = {
  // En-tête
  "La Patte Dorée, accueil": { en: "La Patte Dorée, home", es: "La Patte Dorée, inicio", de: "La Patte Dorée, Startseite", nl: "La Patte Dorée, home" },
  "Navigation principale": { en: "Main navigation", es: "Navegación principal", de: "Hauptnavigation", nl: "Hoofdnavigatie" },
  "Menu principal": { en: "Main menu", es: "Menú principal", de: "Hauptmenü", nl: "Hoofdmenu" },
  "Ouvrir le menu": { en: "Open menu", es: "Abrir el menú", de: "Menü öffnen", nl: "Menu openen" },
  "Fermer le menu": { en: "Close menu", es: "Cerrar el menú", de: "Menü schließen", nl: "Menu sluiten" },
  "Raccourcis de votre espace": { en: "Your account shortcuts", es: "Accesos de su cuenta", de: "Schnellzugriff auf Ihr Konto", nl: "Snelkoppelingen naar uw account" },
  Services: { en: "Services", es: "Servicios", de: "Leistungen", nl: "Diensten" },
  Tarifs: { en: "Prices", es: "Precios", de: "Preise", nl: "Prijzen" },
  Avis: { en: "Reviews", es: "Opiniones", de: "Bewertungen", nl: "Beoordelingen" },
  "À propos": { en: "About", es: "Sobre nosotros", de: "Über uns", nl: "Over ons" },
  Contact: { en: "Contact", es: "Contacto", de: "Kontakt", nl: "Contact" },
  Concept: { en: "Loyalty", es: "Fidelidad", de: "Treueprogramm", nl: "Klantenprogramma" },
  Accueil: { en: "Home", es: "Inicio", de: "Start", nl: "Home" },
  Réserver: { en: "Book", es: "Reservar", de: "Buchen", nl: "Reserveren" },
  Animaux: { en: "Pets", es: "Mascotas", de: "Tiere", nl: "Dieren" },
  Profil: { en: "Profile", es: "Perfil", de: "Profil", nl: "Profiel" },
  Historique: { en: "History", es: "Historial", de: "Verlauf", nl: "Geschiedenis" },
  Premium: { en: "Premium", es: "Premium", de: "Premium", nl: "Premium" },
  "Espace admin": { en: "Admin area", es: "Administración", de: "Adminbereich", nl: "Beheer" },
  Admin: { en: "Admin", es: "Admin", de: "Admin", nl: "Beheer" },
  "Voir le site": { en: "View website", es: "Ver el sitio", de: "Zur Website", nl: "Naar de website" },
  "Mon espace": { en: "My account", es: "Mi cuenta", de: "Mein Konto", nl: "Mijn account" },
  Connexion: { en: "Sign in", es: "Iniciar sesión", de: "Anmelden", nl: "Inloggen" },
  "S'inscrire": { en: "Sign up", es: "Registrarse", de: "Registrieren", nl: "Registreren" },
  Langue: { en: "Language", es: "Idioma", de: "Sprache", nl: "Taal" },

  // Pied de page
  "Garde familiale de chiens et chats à Bussy-Saint-Georges, visites et promenades près de Disneyland Paris. Des photos et des nouvelles pendant la garde.": {
    en: "Family dog and cat care in Bussy-Saint-Georges, home visits and walks near Disneyland Paris. Photos and updates throughout the stay.",
    es: "Cuidado familiar de perros y gatos en Bussy-Saint-Georges, visitas y paseos cerca de Disneyland Paris. Fotos y noticias durante toda la estancia.",
    de: "Familiäre Hunde- und Katzenbetreuung in Bussy-Saint-Georges, Hausbesuche und Gassirunden nahe Disneyland Paris. Fotos und Neuigkeiten während des ganzen Aufenthalts.",
    nl: "Huiselijke honden- en kattenopvang in Bussy-Saint-Georges, huisbezoeken en uitlaatrondes bij Disneyland Parijs. Foto's en berichtjes tijdens het hele verblijf.",
  },
  "entreprise individuelle": { en: "sole trader", es: "empresa individual", de: "Einzelunternehmen", nl: "eenmanszaak" },
  "Attestation de connaissances ACACED Chien & Chat n°": {
    en: "ACACED certificate of knowledge (Dog & Cat) No.",
    es: "Certificado de conocimientos ACACED Perro y Gato n.º",
    de: "Französischer Sachkundenachweis ACACED (Hund & Katze) Nr.",
    nl: "Frans kennisattest ACACED (hond & kat) nr.",
  },
  Navigation: { en: "Navigation", es: "Navegación", de: "Navigation", nl: "Navigatie" },
  "Simuler & Réserver": { en: "Get a quote & book", es: "Calcular y reservar", de: "Preis berechnen & buchen", nl: "Prijs berekenen & reserveren (EN)" },
  "Tarifs & Conditions": { en: "Prices & terms", es: "Precios y condiciones", de: "Preise & Bedingungen", nl: "Prijzen & voorwaarden (FR)" },
  "À propos de Mégane": { en: "About Mégane", es: "Sobre Mégane", de: "Über Mégane", nl: "Over Mégane" },
  "Programme Fidélité": { en: "Loyalty programme", es: "Programa de fidelidad", de: "Treueprogramm", nl: "Klantenprogramma (FR)" },
  "Premium ✨": { en: "Premium ✨", es: "Premium ✨", de: "Premium ✨", nl: "Premium ✨" },
  "Mon Espace": { en: "My account", es: "Mi cuenta", de: "Mein Konto", nl: "Mijn account" },
  "Mes Animaux": { en: "My pets", es: "Mis mascotas", de: "Meine Tiere", nl: "Mijn dieren" },
  "Connexion client": { en: "Client sign-in", es: "Acceso clientes", de: "Kundenanmeldung", nl: "Inloggen voor klanten" },
  "Près de chez vous": { en: "Local pages (in French)", es: "Páginas locales (en francés)", de: "Lokale Seiten (auf Französisch)", nl: "Lokale pagina's (in het Frans)" },
  "Garde chien Disneyland Paris": { en: "Dog sitting near Disneyland Paris", es: "Cuidado de perros cerca de Disneyland Paris", de: "Hundebetreuung nahe Disneyland Paris", nl: "Hondenopvang bij Disneyland Parijs" },
  "Pension familiale chien 77": { en: "Family dog boarding (77)", es: "Alojamiento familiar para perros (77)", de: "Hundebetreuung mit Übernachtung (77)", nl: "Huiselijk hondenpension (77)" },
  "Garde chien Seine-et-Marne (77)": { en: "Dog day care & walks (77)", es: "Guardería y paseos de perros (77)", de: "Hundetagesbetreuung & Gassi (77)", nl: "Dagopvang & uitlaten voor honden (77)" },
  "Garde chat Seine-et-Marne (77)": { en: "Cat sitting (77)", es: "Cuidado de gatos (77)", de: "Katzenbetreuung (77)", nl: "Kattenoppas (77)" },
  "Visite chat à domicile 77": { en: "Cat home visits (77)", es: "Visitas a gatos a domicilio (77)", de: "Katzenbesuche zu Hause (77)", nl: "Huisbezoeken voor katten (77)" },
  "Pet-sitting Seine-et-Marne": { en: "Pet sitting in Seine-et-Marne", es: "Cuidado de mascotas en Seine-et-Marne", de: "Tierbetreuung in Seine-et-Marne", nl: "Dierenoppas in Seine-et-Marne" },
  "Garde animaux Bussy-Saint-Georges": { en: "Pet sitting in Bussy-Saint-Georges", es: "Cuidado de mascotas en Bussy-Saint-Georges", de: "Tierbetreuung in Bussy-Saint-Georges", nl: "Dierenoppas in Bussy-Saint-Georges" },
  "Garde animaux Marne-la-Vallée": { en: "Pet sitting in Marne-la-Vallée", es: "Cuidado de mascotas en Marne-la-Vallée", de: "Tierbetreuung in Marne-la-Vallée", nl: "Dierenoppas in Marne-la-Vallée" },
  "Légal & Aide": { en: "Legal & help", es: "Legal y ayuda", de: "Rechtliches & Hilfe", nl: "Juridisch & hulp" },
  "Mentions légales": { en: "Legal notice", es: "Aviso legal", de: "Impressum", nl: "Juridische vermeldingen" },
  "CGV & Annulation": { en: "Terms & cancellation", es: "Condiciones y cancelación", de: "AGB & Stornierung", nl: "Voorwaarden & annulering" },
  "Politique de Confidentialité": { en: "Privacy policy", es: "Política de privacidad", de: "Datenschutz", nl: "Privacybeleid" },
  Cookies: { en: "Cookies", es: "Cookies", de: "Cookies", nl: "Cookies" },
  "Gérer mes cookies": { en: "Manage cookies", es: "Gestionar cookies", de: "Cookie-Einstellungen", nl: "Cookies beheren" },
  "Signaler un problème": { en: "Report a problem", es: "Informar de un problema", de: "Problem melden", nl: "Probleem melden" },
  "Tous droits réservés.": { en: "All rights reserved.", es: "Todos los derechos reservados.", de: "Alle Rechte vorbehalten.", nl: "Alle rechten voorbehouden." },
  "est une activité de": { en: "is a business of", es: "es una actividad de", de: "ist ein Angebot von", nl: "is een activiteit van" },
  // Forme juridique de la dernière ligne (clé en minuscule, comme en français) ; en allemand le nom garde sa majuscule.
  "entrepreneur individuel": { en: "sole trader", es: "empresa individual", de: "Einzelunternehmen", nl: "eenmanszaak" },
};

// Bouton principal de l'en-tête (à côté du menu) : sur mobile, la marque doit
// rester entière à côté de lui. Un mot court dans toutes les langues ; le menu,
// les pages et le pied de page gardent ceux du catalogue (« Mon espace »,
// « Mein Konto », « Reserveren »).
const HEADER_BUTTON_CATALOGUE: Record<string, Partial<Record<RouteLocale, string>>> = {
  "Mon espace": { fr: "Compte", en: "Account", es: "Cuenta", de: "Konto", nl: "Account" },
  Réserver: { nl: "Boeken" },
};

/** Libellé du bouton principal de l'en-tête ; sinon celui du catalogue commun. */
export function translateHeaderButton(text: string, locale: RouteLocale): string {
  return HEADER_BUTTON_CATALOGUE[text]?.[locale] ?? translateSiteChrome(text, locale);
}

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
