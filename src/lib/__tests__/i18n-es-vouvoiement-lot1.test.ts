import fs from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { translateFrenchText } from "@/lib/i18n";
import { esDictionary } from "@/lib/i18n.es";
import { generatedEsCatalogue } from "@/lib/i18n.es.generated";
import { translateSiteChrome } from "@/lib/site-chrome-i18n";

// Espagnol au vouvoiement (usted), lot 1 : compte, connexion, mot de passe,
// double authentification et erreurs. Texte français, ancien texte tutoyé,
// nouveau texte.
const LOT_1: Array<[string, string, string]> = [
  ["Compte créé. Consultez votre boîte mail pour l'activer.", "Cuenta creada. Revisa tu buzón para activarlo.", "Cuenta creada. Revise su buzón para activarla."],
  ["Impossible de créer le compte. Vérifiez vos informations.", "No se puede crear la cuenta. Comprueba tu información.", "No se puede crear la cuenta. Compruebe sus datos."],
  ["Inscription impossible pour le moment. Réessayez dans quelques instants ou écrivez-nous.", "No es posible registrarse en este momento. Inténtalo de nuevo en unos instantes o escríbenos.", "No es posible registrarse en este momento. Inténtelo de nuevo en unos instantes o escríbanos."],
  ["Connexion impossible pour le moment. Réessayez dans quelques instants ou écrivez-nous.", "No es posible iniciar sesión en este momento. Inténtalo de nuevo en unos instantes o escríbenos.", "No es posible iniciar sesión en este momento. Inténtelo de nuevo en unos instantes o escríbanos."],
  ["Connexion au serveur impossible. Vérifiez votre connexion Internet puis réessayez.", "No se puede conectar con el servidor. Comprueba tu conexión a Internet y vuelve a intentarlo.", "No se puede conectar con el servidor. Compruebe su conexión a Internet y vuelva a intentarlo."],
  ["Erreur de connexion. Réessayez dans quelques instants.", "Error de conexión. Inténtalo de nuevo en unos momentos.", "Error de conexión. Inténtelo de nuevo en unos momentos."],
  ["Trop de tentatives. Réessayez dans 15 minutes.", "Demasiados intentos. Inténtalo de nuevo en 15 minutos.", "Demasiados intentos. Inténtelo de nuevo en 15 minutos."],
  ["Trop de tentatives. Réessayez dans quelques minutes.", "Demasiados intentos. Inténtalo de nuevo en unos minutos.", "Demasiados intentos. Inténtelo de nuevo en unos minutos."],
  ["Trop de tentatives. Réessayez plus tard.", "Demasiados intentos. Vuelve a intentarlo más tarde.", "Demasiados intentos. Vuelva a intentarlo más tarde."],
  ["Trop de tentatives de vérification. Réessayez plus tard.", "Demasiados intentos de verificación. Vuelve a intentarlo más tarde.", "Demasiados intentos de verificación. Vuelva a intentarlo más tarde."],
  ["Trop de demandes. Réessayez dans une heure.", "Demasiadas solicitudes. Inténtalo de nuevo en una hora.", "Demasiadas solicitudes. Inténtelo de nuevo en una hora."],
  ["Trop de demandes. Réessayez plus tard.", "Demasiadas solicitudes. Vuelve a intentarlo más tarde.", "Demasiadas solicitudes. Vuelva a intentarlo más tarde."],
  ["Ajoutez une lettre minuscule", "Añade una letra minúscula", "Añada una letra minúscula"],
  ["Ajoutez une lettre majuscule", "Añade una letra mayúscula", "Añada una letra mayúscula"],
  ["Ajoutez un chiffre", "Añade un número", "Añada un número"],
  ["Choisissez un mot de passe moins courant", "Elige una contraseña menos común", "Elija una contraseña menos común"],
  ["Mot de passe modifié. Toutes vos anciennes sessions ont été révoquées.", "Contraseña cambiada. Todas tus sesiones anteriores han sido revocadas.", "Contraseña cambiada. Todas sus sesiones anteriores se han cerrado."],
  ["Confirmez votre identité", "Confirma tu identidad", "Confirme su identidad"],
  ["Scannez ce QR code avec 1Password, Google Authenticator, Authy ou votre gestionnaire de mots de passe.", "Escanea este código QR con 1Password, Google Authenticator, Authy o tu administrador de contraseñas.", "Escanee este código QR con 1Password, Google Authenticator, Authy o su gestor de contraseñas."],
  ["Utiliser l'application", "Usa la aplicación", "Usar la aplicación"],
  ["Vous devez être connecté", "Debes iniciar sesión", "Debe iniciar sesión"],
  ["Vous devez être connecté pour créer une réservation", "Debes iniciar sesión para crear una reserva.", "Debe iniciar sesión para crear una reserva."],
  ["Vous devez accepter les conditions contractuelles avant de continuer.", "Debes aceptar los términos del contrato antes de continuar.", "Debe aceptar las condiciones del contrato antes de continuar."],
  ["Choisissez mâle ou femelle.", "Elige hombre o mujer.", "Elija macho o hembra."],
];

// Clé du tableau qui n'est plus affichée : la page Cookies écrit désormais
// « Maintient la connexion sécurisée à l’espace client. ».
const NO_LONGER_DISPLAYED = "Gère votre connexion sécurisée (Session active).";

const sourceFiles = (dir: string): string[] =>
  fs.readdirSync(path.join(process.cwd(), dir), { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(dir, entry.name);
    if (entry.isDirectory()) return entry.name === "__tests__" ? [] : sourceFiles(file);
    return /\.tsx?$/.test(entry.name) && !/^i18n\./.test(entry.name) ? [file] : [];
  });
const source = sourceFiles("src").map((file) => fs.readFileSync(path.join(process.cwd(), file), "utf8")).join("\n");

describe("espagnol au vouvoiement, lot 1", () => {
  it.each(LOT_1)("« %s »", (french, before, after) => {
    expect(source).toContain(french);
    expect(translateFrenchText(french, "es")).toBe(after);
    expect(esDictionary[french]).not.toBe(before);
    // Le catalogue généré suit le texte écrit à la main.
    expect(generatedEsCatalogue[french]).toBe(after);
  });

  it("aucun ancien texte tutoyé ne reste la valeur de sa clé", () => {
    const remaining = LOT_1.filter(([french, before]) => esDictionary[french] === before || generatedEsCatalogue[french] === before);
    expect(remaining).toEqual([]);
  });

  it("« Gère votre connexion sécurisée (Session active). » n'est plus affiché", () => {
    expect(source).not.toContain(NO_LONGER_DISPLAYED);
  });
});

// Retouches de Design sur #73 : nom de la barre du compte au vouvoiement, et
// à 320 px le code de récupération entier et le lien « mot de passe oublié »
// séparé de « Contraseña ».
describe("espagnol au vouvoiement, lot 1 : retouches de Design", () => {
  const read = (file: string) => fs.readFileSync(path.join(process.cwd(), file), "utf8");

  it("« Raccourcis de votre espace » : « Accesos de su cuenta »", () => {
    expect(translateSiteChrome("Raccourcis de votre espace", "es")).toBe("Accesos de su cuenta");
  });

  it("code de récupération : px-2 text-lg tracking-widest en mode récupération seulement", () => {
    expect(read("src/app/(site)/auth/two-factor/page.tsx")).toContain('${recoveryMode ? "px-2 text-lg tracking-widest" : "px-4 text-xl tracking-[0.2em]"}');
    expect(read("src/app/(site)/auth/signin/page.tsx")).toContain('${useRecoveryCode ? "px-2 text-lg tracking-widest" : "text-lg tracking-[0.2em]"}');
  });

  it.each([
    ["es", "Valider le code", "Validar el código"],
    ["en", "Valider le code", "Verify code"],
    ["de", "Valider le code", "Code bestätigen"],
    ["es", "vous@exemple.com", "nombre@ejemplo.com"],
    ["en", "vous@exemple.com", "name@example.com"],
  ] as const)("connexion %s : « %s » → « %s »", (locale, source, expected) => {
    expect(translateFrenchText(source, locale)).toBe(expected);
  });

  it("ligne du mot de passe : passe à la ligne, lien à droite", () => {
    const signin = read("src/app/(site)/auth/signin/page.tsx");
    expect(signin).toContain('<div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1">\n                  <Label htmlFor="password">');
    expect(signin).toContain('<Link href="/auth/forgot-password" className="ml-auto text-xs font-semibold text-orange-700 hover:underline">');
  });
});
