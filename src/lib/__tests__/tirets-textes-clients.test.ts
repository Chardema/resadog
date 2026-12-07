import fs from "node:fs";
import path from "node:path";
import ts from "typescript";
import { describe, expect, it, vi } from "vitest";

// Aucun tiret long (U+2014) ni demi-cadratin (U+2013) dans les textes lus par
// les clients, en FR, EN, ES, DE et NL : dictionnaires, pages Disney, SEO,
// aria-label, e-mails, factures, devis, articles Stripe. Seules exceptions :
// les plages (heures, dates, prix) et le calendrier iCal réservé à l'admin.
// « ─ » (U+2500, séparateur des e-mails texte), « → », « × » et le trait
// d'union « - » ne sont pas concernés.

// Resend n'est jamais appelé ni la base interrogée : on construit les textes.
const { ResendMock } = vi.hoisted(() => ({
  ResendMock: vi.fn(function ResendMock() {
    throw new Error("Resend ne doit pas être instancié.");
  }),
}));
vi.mock("resend", () => ({ Resend: ResendMock }));
vi.mock("@/lib/db/prisma", () => ({ prisma: {} }));

import { alt as openGraphAlt } from "@/app/opengraph-image";
import { noShowMessage, reminderMessage, type AttendanceBooking } from "@/lib/booking-attendance";
import { buildCatVisitQuoteText, calculateCatVisitQuote } from "@/lib/cat-visit-quote";
import { DISNEY_COMPARISON } from "@/lib/disney-pages/comparison";
import { INTERNATIONAL_DISNEY_PAGES } from "@/lib/disney-pages";
import { buildBookingInvoiceEmail, buildGoogleReviewEmail } from "@/lib/email";
import { deDictionary } from "@/lib/i18n.de";
import { enDictionary } from "@/lib/i18n.en";
import { esDictionary } from "@/lib/i18n.es";
import { getInvoiceLegalFooter } from "@/lib/legal";
import {
  DAY_PACK_OFFER_FAQ,
  FIRST_BOOKING_OFFER_FAQ,
  getLocalBusinessJsonLd,
  localSeoPages,
  WEEKDAY_OFFER_FAQ,
} from "@/lib/seo";
import { DEFAULT_OG_IMAGE_ALT, LOCAL_BUSINESS_DESCRIPTIONS, ROOT_METADATA_COPY } from "@/lib/seo-i18n";
import { getSiteChromeSources, translateSiteChrome } from "@/lib/site-chrome-i18n";

const DASH = /[\u2013\u2014]/;

// Plages acceptées (E1 à E4), retirées du texte avant la recherche.
const RANGES = [
  // E1 chiffre, demi-cadratin, chiffre : heures, « 18. bis 21. Dez. », « 15 à 16 € », « 2026 à 2. Jan. », dates
  /\d\.?\s?\u2013\u2060?\s?\d/g,
  // E2 « 15 € à 16 € » écrit avec un demi-cadratin (Disney EN)
  /\d\s?€\s\u2013\s\d/g,
  // E3 « €15 à €16 » écrit avec un demi-cadratin (Disney NL)
  /€\d+\s\u2013\s€\d/g,
  // E4 « 28. Dez. à 2. Jan. », « 30. Nov. à 2. Dez. » (allemand, sans année)
  /\d\.\s\p{L}{3,4}\.?\s\u2013\s\d/gu,
];

function withoutRanges(text: string) {
  return RANGES.reduce((current, range) => current.replace(range, ""), text);
}

function hasDash(text: string) {
  return DASH.test(withoutRanges(text));
}

// E10 : nom du calendrier iCal, lu par l'admin et la pet-sitter seulement
// (la route renvoie 403 aux clients). Il figure dans les listes « non
// traduites » des trois dictionnaires ; à retirer si on renomme le calendrier.
const ICAL_CALENDAR_NAME = "X-WR-CALNAME:La Patte Dorée \u2014 Planning";

// Temporaire, textes portés par d'autres PR ouvertes (à retirer après leur fusion) :
// - #62 (carnet de santé) remplace les textes de src/app/(site)/pets/[id]/health/page.tsx
//   et retire leurs entrées générées ;
// - #59 (insécables) modifie les deux anciennes entrées allemandes de la page
//   Disney FR, devenues mortes ici (les nouvelles clés ont leur traduction).
const HEALTH_PAGE = "src/app/(site)/pets/[id]/health/page.tsx";
const PENDING_DICTIONARY_KEYS = new Set([
  "\u2014 dans moins de 30 jours",
  "Non renseigné \u2014 ajoutez les coordonnées dans la fiche de l'animal",
  "Garderie de jour \u2014 35 € (jusqu'à 10 h)",
  "Hébergement familial 24 h \u2014 45 € / 24 h",
]);

function collectStrings(value: unknown, into: string[] = []): string[] {
  if (typeof value === "string") into.push(value);
  else if (Array.isArray(value)) value.forEach((item) => collectStrings(item, into));
  else if (value && typeof value === "object") Object.values(value).forEach((item) => collectStrings(item, into));
  return into;
}

function offenders(texts: string[]) {
  return [...new Set(texts.filter(hasDash))];
}

describe("tirets longs : textes clients exportés ou produits", () => {
  it("dictionnaires EN, ES et DE (clés FR et valeurs, catalogues générés compris)", () => {
    const found: string[] = [];
    for (const [name, dictionary] of Object.entries({ en: enDictionary, es: esDictionary, de: deDictionary })) {
      for (const [key, value] of Object.entries(dictionary)) {
        if (key === ICAL_CALENDAR_NAME && value === ICAL_CALENDAR_NAME) continue;
        if (PENDING_DICTIONARY_KEYS.has(key)) continue;
        if (hasDash(key) || hasDash(value)) found.push(`${name}: ${key} → ${value}`);
      }
    }
    expect(found).toEqual([]);
  });

  it("en-tête et pied de page dans les cinq langues", () => {
    const sources = getSiteChromeSources();
    const texts = [...sources, ...sources.flatMap((source) => (["en", "es", "de", "nl"] as const).map((locale) => translateSiteChrome(source, locale)))];
    expect(offenders(texts)).toEqual([]);
  });

  it("métadonnées, alt de partage et JSON-LD", () => {
    const texts = [
      ...collectStrings(DEFAULT_OG_IMAGE_ALT),
      ...collectStrings(ROOT_METADATA_COPY),
      ...collectStrings(LOCAL_BUSINESS_DESCRIPTIONS),
      openGraphAlt,
      ...(["fr", "en", "es", "de", "nl"] as const).map((locale) => JSON.stringify(getLocalBusinessJsonLd(locale))),
    ];
    expect(offenders(texts)).toEqual([]);
  });

  it("pages Disney (EN, ES, DE, NL et page FR) et FAQ des offres", () => {
    const texts = collectStrings([INTERNATIONAL_DISNEY_PAGES, DISNEY_COMPARISON, localSeoPages, WEEKDAY_OFFER_FAQ, DAY_PACK_OFFER_FAQ, FIRST_BOOKING_OFFER_FAQ]);
    expect(texts.length).toBeGreaterThan(200);
    expect(offenders(texts)).toEqual([]);
  });

  it("e-mails de rappel, de non-présentation, d'avis Google et de facture", () => {
    const booking = (phone: string | null): AttendanceBooking => ({
      id: "booking_abcdefgh12345678",
      serviceType: "BOARDING",
      startDate: new Date("2026-12-12T00:00:00Z"),
      endDate: new Date("2026-12-15T00:00:00Z"),
      startTime: "10:00",
      endTime: "18:00",
      totalPrice: 135,
      specialRequests: null,
      pets: [{ name: "Biscuit" }],
      client: { name: "Camille", email: "camille@example.test", phone },
    } as AttendanceBooking);
    const texts: string[] = [];
    for (const phone of ["06 00 00 00 00", null]) {
      for (const kind of ["REMINDER", "PICKUP"] as const) {
        const message = reminderMessage(booking(phone), { key: "k", kind, date: "2026-12-12", schedule: "10:00" });
        texts.push(message.subject, message.text);
      }
      const noShow = noShowMessage(booking(phone), 135, new Date("2026-12-12T10:45:00Z"));
      texts.push(noShow.subject, noShow.text);
    }
    const review = buildGoogleReviewEmail("Camille", "Biscuit");
    texts.push(...collectStrings(review));
    const invoice = buildBookingInvoiceEmail(
      "Camille",
      { petName: "Biscuit", startDate: "12/12/2026", endDate: "15/12/2026", totalPrice: 135, serviceLabel: "Hébergement familial", bookingId: "booking_abcdefgh12345678" },
      { number: "LPD-2026-0001", amountPaid: 135, hostedUrl: "https://invoice.example.test/i/1" },
    );
    texts.push(...collectStrings(invoice));
    expect(texts.join("\n")).toContain("MM Services · La Patte Dorée");
    expect(offenders(texts)).toEqual([]);
  });

  it("pied de facture et devis de visites de chats (complet et brouillon)", () => {
    const quote = calculateCatVisitQuote({ dates: ["2026-12-12", "2026-12-13"], catCount: 2, visitsPerDay: 1, durationMinutes: 30, travelFeePerVisit: 0 });
    expect(quote).not.toBeNull();
    const details = { clientName: "Camille", address: "1 rue Fictive, 77600 Bussy-Saint-Georges", notes: "", issuedOn: "2026-12-07", reference: "DEV-20261207-TEST", validUntil: "2026-12-14", petNames: "Minou, Pacha" };
    const texts = [
      getInvoiceLegalFooter(),
      buildCatVisitQuoteText(quote!, details),
      buildCatVisitQuoteText(quote!, { ...details, clientName: "", address: "" }),
    ];
    expect(offenders(texts)).toEqual([]);
  });
});

// Parcours des sources pour ce qui n'est pas exporté (articles Stripe, JSX) :
// chaînes, gabarits et textes JSX seulement, les commentaires sont ignorés.
const ROOT = process.cwd();
const SCANNED = ["src/app", "src/components", "src/lib"];
const EXCLUDED = [
  /\/__tests__\//,
  /\.test\.tsx?$/,
  /^src\/lib\/i18n\.\w+\.generated\.ts$/, // couverts par les dictionnaires ci-dessus
  /^src\/app\/\(admin\)\//,
  /^src\/app\/api\/admin\//,
  /^src\/components\/admin\//,
  /^src\/app\/api\/calendar\/ical\/route\.ts$/, // flux iCal réservé à l'admin
];

// Plages construites dans le code (E5 à E9) et nom du calendrier (E10) : la
// ligne n'est acceptée que dans ces fichiers, et seulement si elle contient
// exactement ce morceau de code (un motif « accolade, demi-cadratin, ${ »
// attraperait aussi le nom commercial et la marque séparés par un tiret).
const LINE_EXCEPTIONS: Record<string, string[]> = {
  // E5 formatGermanDateRange et formatTimeRange
  "src/lib/booking-locale-format.ts": [
    "return withYear ? `${full(start)} \u2013 ${full(end)}` : `${start.day}.\\u00a0${start.month} \u2013 ${end.day}.\\u00a0${end.month}`;",
    "return `${start.day}.\\u00a0${start.month} \u2013 ${full(end)}`;",
    "return `${start.day}.\u2013\\u2060${full(end)}`;",
    "return locale === \"de\" ? `${startTime}\u2013\\u2060${endTime}\\u00a0Uhr` : `${startTime}\u2013${endTime}`;",
  ],
  // E6 horaires et dates d'une proposition d'horaires
  "src/components/booking/HoursProposalView.tsx": [
    "? `${slot.startTime}\u2013${clock(slot.endTime)}`",
    "`${day(startDate)} \u2013 ${day(endDate)}`",
  ],
  // E7 deux dates hors français (« 12 December à 15 December »)
  "src/components/dashboard/ClientDashboardView.tsx": ['locale === "fr" ? " au " : " \u2013 "'],
  // E8 période de secours de l'e-mail de facture, plage de l'e-mail allemand de l'écart
  "src/lib/email.ts": [
    "`${bookingDetails.startDate} \u2013 ${bookingDetails.endDate}`",
    "`${slot.startTime}\u2013${slot.endTime}${NBSP}Uhr`",
  ],
  // E9 récapitulatif de la garderie (les helpers « 08:00 à 13:00 » relèvent de E1)
  "src/app/(site)/booking/page.tsx": ["{config.startTime}\u2013{config.endTime}"],
  // E10 listes « non traduites » des dictionnaires
  "src/lib/i18n.en.ts": [JSON.stringify(ICAL_CALENDAR_NAME)],
  "src/lib/i18n.es.ts": [JSON.stringify(ICAL_CALENDAR_NAME)],
  "src/lib/i18n.de.ts": [
    JSON.stringify(ICAL_CALENDAR_NAME),
    // Temporaire (#59), voir PENDING_DICTIONARY_KEYS.
    '"Garderie de jour \u2014 35 € (jusqu\'à 10 h)":',
    '"Hébergement familial 24 h \u2014 45 € / 24 h":',
  ],
};

// Temporaire : le carnet de santé est corrigé par #62 ; à retirer après sa fusion.
const PENDING_FILES = new Set([HEALTH_PAGE]);

function walk(directory: string): string[] {
  return fs.readdirSync(path.join(ROOT, directory), { withFileTypes: true }).flatMap((entry) => {
    const relative = `${directory}/${entry.name}`;
    if (entry.isDirectory()) return walk(relative);
    return /\.tsx?$/.test(entry.name) ? [relative] : [];
  });
}

function literalLinesWithDash(file: string) {
  const source = fs.readFileSync(path.join(ROOT, file), "utf8");
  const sourceFile = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true, file.endsWith("x") ? ts.ScriptKind.TSX : ts.ScriptKind.TS);
  const lines = new Set<number>();
  function visit(node: ts.Node) {
    const isText =
      ts.isStringLiteralLike(node) ||
      ts.isTemplateHead(node) ||
      ts.isTemplateMiddle(node) ||
      ts.isTemplateTail(node) ||
      ts.isJsxText(node);
    if (isText && hasDash((node as ts.LiteralLikeNode).text)) {
      lines.add(sourceFile.getLineAndCharacterOfPosition(node.getStart(sourceFile)).line);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  const sourceLines = source.split("\n");
  return [...lines].map((line) => ({ line: line + 1, text: sourceLines[line].trim() }));
}

describe("tirets longs : sources des textes clients", () => {
  const files = SCANNED.flatMap(walk).filter((file) => !EXCLUDED.some((pattern) => pattern.test(file)));

  it("parcourt les fichiers attendus", () => {
    expect(files).toContain("src/lib/legal.ts");
    expect(files).toContain("src/app/api/stripe/checkout/route.ts");
    expect(files).not.toContain("src/app/api/calendar/ical/route.ts");
    expect(files.some((file) => file.startsWith("src/components/admin/"))).toBe(false);
  });

  it("aucune chaîne avec un tiret long ou un demi-cadratin hors des exceptions", () => {
    const found = files
      .filter((file) => !PENDING_FILES.has(file))
      .flatMap((file) =>
        literalLinesWithDash(file)
          .filter(({ text }) => !(LINE_EXCEPTIONS[file] ?? []).some((snippet) => text.includes(snippet)))
          .map(({ line, text }) => `${file}:${line} ${text.slice(0, 160)}`),
      );
    expect(found).toEqual([]);
  });

  it("chaque exception désigne encore une ligne du code", () => {
    const missing = Object.entries(LINE_EXCEPTIONS).flatMap(([file, snippets]) => {
      const source = fs.readFileSync(path.join(ROOT, file), "utf8");
      return snippets.filter((snippet) => !source.includes(snippet)).map((snippet) => `${file}: ${snippet}`);
    });
    expect(missing).toEqual([]);
  });
});
