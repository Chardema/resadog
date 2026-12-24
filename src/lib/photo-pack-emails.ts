import type { Locale } from "@/lib/i18n-core";
import {
  formatPackDate,
  formatPackWeekday,
  photoPackPrice,
  photoPackStayLabel,
  photoPackText,
  type PhotoPackTextKey,
} from "@/lib/photo-pack-texts";

// Contenu des e-mails du pack photos, dans les quatre langues. Le lien de
// téléchargement n'est volontairement pas une donnée d'entrée : aucun e-mail
// ne peut le contenir.

export type PhotoPackEmailKind =
  | "PAID"
  | "DELIVERED"
  | "REMINDER"
  | "REFUNDED_MINIMUM"
  | "REFUNDED_OTHER"
  | "REFUNDED_CANCELLED"
  | "REMOVED";

export type PhotoPackEmailInput = {
  petName: string;
  amountCents: number;
  serviceType: string;
  startDate: string;
  endDate: string;
  /** Dernier jour du lien (AAAA-MM-JJ) : livraison et rappel. */
  linkExpiresOn?: string | null;
  daysLeft?: number | null;
  /** Lien encore ouvert : dit aussi dans les e-mails de remboursement. */
  downloadable?: boolean;
};

export type PhotoPackEmailSection = {
  title: string;
  subtitle: string;
  paragraphs: string[];
  rows: { label: string; value: string }[];
  buttonLabel: string;
};

type Layout = {
  subject: PhotoPackTextKey;
  title: PhotoPackTextKey;
  paragraphs: PhotoPackTextKey[];
  button: "openBooking" | "seeBooking";
};

const LAYOUTS: Record<PhotoPackEmailKind | "REMINDER_TOMORROW", Layout> = {
  PAID: { subject: "m2Subject", title: "m2Title", paragraphs: ["m2Body", "m2Next", "m2News", "m2Refund", "m2Invoice"], button: "openBooking" },
  DELIVERED: { subject: "deliveredTitle", title: "deliveredTitle", paragraphs: ["m3Body", "m3Next", "m3Link", "m3Use"], button: "openBooking" },
  REMINDER: { subject: "m4Title", title: "m4Title", paragraphs: ["m4Body", "m4Next"], button: "openBooking" },
  REMINDER_TOMORROW: { subject: "m4TitleTomorrow", title: "m4TitleTomorrow", paragraphs: ["m4BodyTomorrow", "m4Next"], button: "openBooking" },
  REFUNDED_MINIMUM: { subject: "m5Subject", title: "m5Title", paragraphs: ["m5Body", "m5Next"], button: "seeBooking" },
  REFUNDED_OTHER: { subject: "m5Subject", title: "m5Title", paragraphs: ["m5Next"], button: "seeBooking" },
  REFUNDED_CANCELLED: { subject: "m6Subject", title: "m5Title", paragraphs: ["m6Body", "m6Next"], button: "seeBooking" },
  REMOVED: { subject: "m7Subject", title: "removedTitle", paragraphs: ["m7Body", "m7Next"], button: "openBooking" },
};

export function buildPhotoPackEmailContent(kind: PhotoPackEmailKind, input: PhotoPackEmailInput) {
  const layout = LAYOUTS[kind === "REMINDER" && input.daysLeft === 1 ? "REMINDER_TOMORROW" : kind];
  const paragraphs = kind.startsWith("REFUNDED_") && input.downloadable && input.linkExpiresOn
    ? [...layout.paragraphs, "refundedDownload" as const]
    : layout.paragraphs;
  const text = (locale: Locale, key: PhotoPackTextKey) => photoPackText(locale, key, {
    animal: input.petName,
    prix: photoPackPrice(input.amountCents, locale),
    garde: photoPackStayLabel(locale, input),
    date: input.linkExpiresOn ? formatPackDate(input.linkExpiresOn, locale) : formatPackWeekday(input.startDate, locale),
    n: String(input.daysLeft ?? ""),
  });
  const section = (locale: Locale): PhotoPackEmailSection => ({
    title: text(locale, layout.title),
    subtitle: "",
    paragraphs: paragraphs.map((key) => text(locale, key)),
    rows: [],
    buttonLabel: text(locale, layout.button),
  });
  return {
    subject: `${text("fr", layout.subject)} / ${text("en", layout.subject)}`,
    sections: { fr: section("fr"), en: section("en"), es: section("es") },
    german: section("de"),
  };
}

export type PhotoPackEmailBlock = { heading: string; lines: string[]; button: string };
export type PhotoPackEmailOffer = { path: string } & Record<"fr" | "en" | "es", PhotoPackEmailBlock>;

/** Bloc de l'e-mail de confirmation (pack ni pris ni refusé). */
export function buildPhotoPackEmailBlock(locale: Locale, petName: string, amountCents: number): PhotoPackEmailBlock {
  const values = { animal: petName, prix: photoPackPrice(amountCents, locale) };
  return {
    heading: photoPackText(locale, "confirmHeading", values),
    lines: [
      photoPackText(locale, "offerPrice", values),
      photoPackText(locale, "news", values),
      photoPackText(locale, "content1", values),
      photoPackText(locale, "content2", values),
      photoPackText(locale, "content3", values),
      photoPackText(locale, "confirmNext", values),
    ],
    button: photoPackText(locale, "viewPack", values),
  };
}
