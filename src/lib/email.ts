import { Resend, type CreateEmailOptions } from 'resend';
import { createHash } from "crypto";
import { prisma } from "@/lib/db/prisma";
import { GOOGLE_REVIEW_URL } from "@/lib/google-reviews";
import { getServiceDisplayPrice } from "@/lib/pricing";
import { LEGAL_INFORMATION } from "@/lib/legal";
import type { BalanceMandateTerms } from "@/lib/payment-plan";
import type { BookingPricingSummary } from "@/lib/booking-pricing-summary";
import type { ExtraNightEmailBlock } from "@/lib/extra-night-texts";
import type { buildPhotoPackEmailContent, PhotoPackEmailBlock, PhotoPackEmailOffer } from "@/lib/photo-pack-emails";
import { getCouponDiscountLabel } from "@/lib/offers";
import { translateFrenchText } from "@/lib/i18n";
import type { Locale } from "@/lib/i18n-core";
import {
  alertServiceName,
  alertSpeciesName,
  alertText,
  formatAlertDateSpan,
  formatAlertDates,
  formatAlertExpiration,
} from "@/lib/availability-alert-texts";
import type { AlertSearch } from "@/lib/availability-alert";
import {
  AUTHORIZATION_EXPIRED_SUBJECT,
  AUTHORIZATION_REMINDER_SUBJECT,
  BALANCE_EMAIL_SUBJECTS,
  DEPOSIT_CONFIRMATION_SUBJECT,
  PAYMENT_PLAN_LOCALES,
  deAnimal,
  getAuthorizationExpiredSection,
  getAuthorizationReminderSection,
  getBalanceEmailSection,
  getDepositConfirmationSection,
  getDepositRequestPaymentRow,
  getDepositRequestSchedule,
  type AuthorizationReminderInput,
  type BalanceEmailInput,
  type BalanceEmailKind,
  type DepositConfirmationSchedule,
  type PlanEmailLocale,
  type PlanEmailSection,
} from "@/lib/payment-plan-text";
import type { MorningRecapContent } from "@/lib/admin-morning-recap";
import { isProductionDeployment } from "@/lib/runtime-env";
import { formatBookingAmount, formatClockTime, formatShortDateWithYear } from "@/lib/booking-locale-format";
import { getBirthDateProofPath } from "@/lib/pet-birth-date-proof";

let resend: Resend | null | undefined;
const ADMIN_EMAIL = process.env.ADMIN_EMAIL || 'christo59@pm.me';
const SUPPORT_EMAIL = process.env.SUPPORT_EMAIL || LEGAL_INFORMATION.contactEmail;
const DEV_EMAIL = process.env.DEV_EMAIL || 'christo59@pm.me';
const APP_URL = process.env.NEXTAUTH_URL || 'https://resadog.vercel.app';
// Lien absolu vers une page du site (espace client), pour les e-mails.
export const getAppUrl = (path: string) => `${APP_URL}${path}`;
const EMAIL_FROM = process.env.RESEND_FROM || 'La Patte Dorée <onboarding@resend.dev>';
const BUG_EMAIL_FROM = process.env.RESEND_BUG_FROM || EMAIL_FROM;
const BOOKING_ADDRESS = LEGAL_INFORMATION.address.replace(", France", "");
const BOOKING_ITEMS_FR = [
  "le panier de votre animal",
  "son jouet",
  "sa gamelle d'eau",
  "sa nourriture si nécessaire",
  "sa laisse pour les sorties",
];
const BOOKING_ITEMS_EN = [
  "your pet's bed or basket",
  "their toy",
  "their water bowl",
  "their food if needed",
  "their leash for walks",
];
const SERVICE_LOCATION =
  process.env.WELCOME_LOCATION ||
  process.env.BUSINESS_ADDRESS ||
  "secteur Val d'Europe, à proximité de Disneyland Paris";
const SERVICE_LOCATION_EN =
  process.env.WELCOME_LOCATION ||
  process.env.BUSINESS_ADDRESS ||
  "Val d'Europe area, near Disneyland Paris";

type EmailPayload = {
  from: string;
  to: string | string[];
  subject: string;
  html?: string;
  text?: string;
  replyTo?: string | string[];
  attachments?: CreateEmailOptions["attachments"];
};

function getResend() {
  if (!process.env.RESEND_API_KEY) {
    return null;
  }

  if (resend === undefined) {
    resend = new Resend(process.env.RESEND_API_KEY);
  }

  return resend;
}

// Protection XSS : échapper les caractères HTML dans les données utilisateur
function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#039;');
}

function formatCurrency(value: number): string {
  return value.toLocaleString("fr-FR", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
}

// Montant des e-mails anglais : « 121.50 € », point décimal et espace
// insécable avant « € », comme le site (jamais le symbole avant le montant).
function formatEnglishCurrency(value: number): string {
  return `${value.toLocaleString("en-GB", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}\u00a0€`;
}

function getErrorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  if (typeof error === "string") return error;
  return JSON.stringify(error);
}

export const NON_PRODUCTION_EMAIL_ERROR = "E-mail non envoyé (hors production).";

export function maskEmailAddress(address: string): string {
  const match = address.match(/<([^>]+)>/);
  const email = (match ? match[1] : address).trim();
  const at = email.lastIndexOf("@");
  if (at <= 0) return "***";
  return `${email[0]}***${email.slice(at)}`;
}

// Contrôles locaux (scripts/check-retour-reservation.mjs) : hors production
// seulement et si LOCAL_EMAIL_OUTBOX_DIR est défini, l'e-mail non envoyé est
// copié dans ce dossier pour y lire le lien. Jamais d'appel à Resend.
async function writeLocalOutbox(payload: EmailPayload) {
  const directory = process.env.LOCAL_EMAIL_OUTBOX_DIR;
  if (!directory || isProductionDeployment()) return;
  try {
    const [{ mkdir, writeFile }, path, { randomUUID }] = await Promise.all([
      import("node:fs/promises"),
      import("node:path"),
      import("node:crypto"),
    ]);
    await mkdir(directory, { recursive: true });
    await writeFile(
      path.join(directory, `${Date.now()}-${randomUUID()}.json`),
      JSON.stringify({ to: payload.to, subject: payload.subject, html: payload.html, text: payload.text })
    );
  } catch (error) {
    console.error("Copie locale de l'e-mail impossible:", error);
  }
}

// maskRecipientInLog : le journal ne garde que l'adresse masquée (alerte de
// disponibilité, dont les coordonnées sont supprimées après l'envoi).
async function sendTransactionalEmail(
  payload: EmailPayload,
  idempotencyKey?: string,
  { maskRecipientInLog = false }: { maskRecipientInLog?: boolean } = {}
) {
  const basePayload = {
    from: payload.from,
    to: payload.to,
    subject: payload.subject,
    replyTo: payload.replyTo,
    ...(payload.attachments ? { attachments: payload.attachments } : {}),
  };

  if (!payload.html && !payload.text) {
    throw new Error("Email HTML ou texte requis.");
  }

  // Aperçus Vercel, local, CI : Resend n'est jamais appelé, même avec une clé.
  // Pas d'erreur pour ne pas bloquer réservation ou webhook ; trace en FAILED.
  if (!isProductionDeployment()) {
    await writeLocalOutbox(payload);
    console.info("E-mail non envoyé (hors production)", {
      to: (Array.isArray(payload.to) ? payload.to : [payload.to]).map(maskEmailAddress),
      subject: payload.subject,
    });
    await recordEmailLog({
      payload,
      idempotencyKey,
      maskRecipient: maskRecipientInLog,
      status: "FAILED",
      error: NON_PRODUCTION_EMAIL_ERROR,
    });
    return null;
  }

  try {
    const resendClient = getResend();
    if (!resendClient) {
      throw new Error("RESEND_API_KEY manquante. Email non envoyé.");
    }

    const emailPayload: CreateEmailOptions = payload.html
      ? {
          ...basePayload,
          html: payload.html,
          ...(payload.text ? { text: payload.text } : {}),
        }
      : {
          ...basePayload,
          text: payload.text as string,
        };

    const result = await resendClient.emails.send(
      emailPayload,
      idempotencyKey
        ? { headers: { "Idempotency-Key": idempotencyKey } }
        : undefined
    );

    if (result.error) {
      throw new Error(getErrorMessage(result.error));
    }

    await recordEmailLog({
      payload,
      idempotencyKey,
      maskRecipient: maskRecipientInLog,
      resendId: result.data?.id,
      status: "SENT",
    });

    return result.data;
  } catch (error) {
    await recordEmailLog({
      payload,
      idempotencyKey,
      maskRecipient: maskRecipientInLog,
      status: "FAILED",
      error: getErrorMessage(error),
    });
    throw error;
  }
}

export async function sendCatVisitQuoteEmail(input: {
  to: string; subject: string; message: string; reference: string; pdf: Buffer;
}, idempotencyKey: string) {
  return sendTransactionalEmail({
    from: EMAIL_FROM,
    to: input.to,
    replyTo: SUPPORT_EMAIL,
    subject: input.subject,
    text: input.message,
    html: emailLayout({
      preview: input.subject,
      title: "Votre devis de visites à domicile",
      subtitle: `Référence ${input.reference} · PDF en pièce jointe`,
      children: input.message.split(/\n\s*\n/).map((paragraph) => `<p style="margin:0 0 16px;font-size:15px;line-height:1.7;">${multilineHtml(paragraph)}</p>`).join(""),
    }),
    attachments: [{ filename: `${input.reference.toLowerCase()}.pdf`, content: input.pdf, contentType: "application/pdf" }],
  }, idempotencyKey);
}

async function recordEmailLog({
  payload,
  idempotencyKey,
  resendId,
  status,
  error,
  maskRecipient = false,
}: {
  payload: EmailPayload;
  idempotencyKey?: string;
  resendId?: string;
  status: "SENT" | "FAILED";
  error?: string;
  maskRecipient?: boolean;
}) {
  const to = Array.isArray(payload.to) ? payload.to : [payload.to];
  try {
    await prisma.emailLog.create({
      data: {
        resendId,
        status,
        from: payload.from,
        to: maskRecipient ? to.map(maskEmailAddress) : to,
        subject: payload.subject,
        idempotencyKey,
        error,
      },
    });
  } catch (logError) {
    console.error("Erreur journalisation email:", logError);
  }
}

function emailLayout({
  preview,
  title,
  subtitle,
  children,
  accent = "#c66a2d",
  bilingualFooter = false,
  footerContact = true,
  lang = "fr",
}: {
  preview: string;
  title: string;
  subtitle: string;
  children: string;
  accent?: string;
  bilingualFooter?: boolean;
  // Faux quand le corps dit déjà « Une question ? » : une seule fois par e-mail.
  footerContact?: boolean;
  // Langue du corps, pour un e-mail écrit dans une seule langue.
  lang?: Locale;
}) {
  return `
    <!doctype html>
    <html lang="${lang}">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${escapeHtml(preview)}</title>
      </head>
      <body style="margin:0; padding:0; background:#f7f2ea; font-family:Arial, Helvetica, sans-serif; color:#1f2933;">
        <div style="max-width:640px; margin:0 auto; padding:28px 16px;">
          <div style="background:#ffffff; border:1px solid #eadfce; border-radius:14px; overflow:hidden;">
            <div style="padding:26px 28px; background:#fffaf2; border-bottom:1px solid #eadfce;">
              <p style="margin:0 0 8px; color:${accent}; font-size:13px; font-weight:700;">La Patte Dorée</p>
              <h1 style="margin:0; color:#171717; font-size:24px; line-height:1.3;">${escapeHtml(title)}</h1>
              ${subtitle ? `<p style="margin:10px 0 0; color:#5f6b76; font-size:16px; line-height:1.6;">${escapeHtml(subtitle)}</p>` : ""}
            </div>
            <div style="padding:26px 28px;">
              ${children}
            </div>
            <div style="padding:18px 28px; background:#171717; color:#f7f2ea;">
              ${footerContact ? `
                <p style="margin:0; font-size:14px; line-height:1.6;">
                  Une question ? Répondez directement à cet e-mail ou écrivez à ${escapeHtml(SUPPORT_EMAIL)}.
                </p>
              ` : ""}
              ${footerContact && bilingualFooter ? `
                <p lang="en" style="margin:6px 0 0; font-size:14px; line-height:1.6;">
                  Any questions? Reply to this email or write to ${escapeHtml(SUPPORT_EMAIL)}.
                </p>
              ` : ""}
              <p style="margin:${footerContact ? "10px" : "0"} 0 0; color:#b7bec7; font-size:12px; line-height:1.5;">
                La Patte Dorée · activité de ${escapeHtml(LEGAL_INFORMATION.commercialName)}, EI · SIREN ${escapeHtml(LEGAL_INFORMATION.siren)}
              </p>
            </div>
          </div>
        </div>
      </body>
    </html>
  `;
}

// « Libellé : valeur » : espace avant les deux-points en français seulement.
const rowColon = (locale: PlanEmailLocale) => (locale === "fr" ? " :" : ":");

function detailRows(rows: { label: string; value: string }[], locale: PlanEmailLocale = "fr") {
  return `
    <div style="margin:20px 0; padding:16px 18px; border:1px solid #eadfce; border-radius:10px; background:#fffdf9;">
      ${rows.map((row, index) => `
        <p style="margin:${index === 0 ? "0" : "10px"} 0 0; color:#202124; font-size:15px; line-height:1.5;">
          <strong>${escapeHtml(row.label)}${rowColon(locale)}</strong> ${escapeHtml(row.value)}
        </p>
      `).join("")}
    </div>
  `;
}

// Détail de la remise unique (prix avant remise, remise, dernière minute),
// affiché avant la ligne du montant. Rien pour les anciennes réservations.
function pricingSummaryRows(summary: BookingPricingSummary | null | undefined, locale: "fr" | "en") {
  if (!summary || (summary.discountAmount <= 0 && summary.lastMinuteFee <= 0)) return [];
  const amount = (value: number) => locale === "fr" ? `${formatCurrency(value)} €` : formatEnglishCurrency(value);
  return [
    {
      label: summary.discountAmount > 0
        ? (locale === "fr" ? "Prix avant remise" : "Price before discount")
        : (locale === "fr" ? "Prix de base" : "Base price"),
      value: amount(summary.priceBeforeDiscounts),
    },
    ...(summary.discountLabel && summary.discountAmount > 0
      ? [{
          label: summary.couponCode
            ? getCouponDiscountLabel(summary.couponCode, locale)
            : locale === "fr" ? summary.discountLabel : translateFrenchText(summary.discountLabel, "en"),
          value: `-${amount(summary.discountAmount)}`,
        }]
      : []),
    ...(summary.lastMinuteFee > 0
      ? [{ label: locale === "fr" ? "Dernière minute" : "Last-minute fee", value: `+${amount(summary.lastMinuteFee)}` }]
      : []),
  ];
}

function actionButton(label: string, href: string, background = "#171717") {
  return `
    <p style="margin:24px 0 0;">
      <a href="${escapeHtml(href)}" style="display:inline-block; background:${background}; color:#ffffff; text-decoration:none; border-radius:8px; padding:12px 16px; font-weight:700; font-size:14px;">
        ${escapeHtml(label)}
      </a>
    </p>
  `;
}

function plainTextEmail({
  title,
  greeting,
  body,
  rows = [],
  url,
  urlNote,
  locale = "fr",
}: {
  title: string;
  greeting: string;
  body: string[];
  rows?: { label: string; value: string }[];
  url?: string;
  // Ligne sous l'adresse du bouton (même place que dans la version HTML).
  urlNote?: string;
  locale?: "fr" | "en";
}) {
  const urlLabel = locale === "fr" ? "Accéder à mon espace" : "Open my account";
  const supportLine = locale === "fr"
    ? `Pour toute question, répondez à cet email ou écrivez à ${SUPPORT_EMAIL}.`
    : `If you have any questions, reply to this email or write to ${SUPPORT_EMAIL}.`;

  return [
    "La Patte Dorée",
    title,
    "",
    greeting,
    "",
    ...body,
    ...(rows.length > 0
      ? [
          "",
          ...rows.map((row) => `${row.label}${rowColon(locale)} ${row.value}`),
        ]
      : []),
    ...(url ? ["", `${urlLabel}: ${url}`] : []),
    ...(url && urlNote ? [urlNote] : []),
    "",
    supportLine,
    `La Patte Dorée · activité de ${LEGAL_INFORMATION.commercialName}, EI · SIREN ${LEGAL_INFORMATION.siren}`,
  ].join("\n");
}

type PlainTextEmailOptions = Parameters<typeof plainTextEmail>[0];

// Pas de version allemande des e-mails : une ligne en tête de la partie
// anglaise renvoie les clients germanophones vers le texte anglais.
const GERMAN_POINTER = "Hinweis: Die englische Version dieser Nachricht finden Sie weiter unten.";
const germanPointerHtml = `<p lang="de" style="margin:0 0 14px; color:#5f6b76; font-size:14px; line-height:1.6;">${GERMAN_POINTER}</p>`;

function bilingualPlainTextEmail({
  fr,
  en,
}: {
  fr: Omit<PlainTextEmailOptions, "locale">;
  en: Omit<PlainTextEmailOptions, "locale">;
}) {
  return [
    plainTextEmail({ ...fr, locale: "fr" }),
    "",
    "────────── ENGLISH ──────────",
    "",
    GERMAN_POINTER,
    "",
    plainTextEmail({ ...en, locale: "en" }),
  ].join("\n");
}

function bilingualEmailLayout({
  previewFr,
  previewEn,
  titleFr,
  titleEn,
  subtitleFr,
  subtitleEn,
  childrenFr,
  childrenEn,
  accent,
}: {
  previewFr: string;
  previewEn: string;
  titleFr: string;
  titleEn: string;
  subtitleFr: string;
  subtitleEn: string;
  childrenFr: string;
  childrenEn: string;
  accent?: string;
}) {
  return emailLayout({
    preview: `${previewFr} / ${previewEn}`,
    title: titleFr,
    subtitle: subtitleFr ? `${subtitleFr} · English version below` : "English version below",
    accent,
    bilingualFooter: true,
    children: `
      <section lang="fr">
        ${childrenFr}
      </section>
      <div style="margin:32px 0; border-top:2px solid #eadfce;"></div>
      <section lang="en">
        ${germanPointerHtml}
        <h2 style="margin:0${subtitleEn ? "" : " 0 16px"}; color:#171717; font-size:22px; line-height:1.3;">${escapeHtml(titleEn)}</h2>
        ${subtitleEn ? `<p style="margin:10px 0 22px; color:#5f6b76; font-size:16px; line-height:1.6;">${escapeHtml(subtitleEn)}</p>` : ""}
        ${childrenEn}
      </section>
    `,
  });
}

function getWelcomeRates() {
  const boarding = getServiceDisplayPrice("BOARDING");
  const dayCare = getServiceDisplayPrice("DAY_CARE");
  const dropIn = getServiceDisplayPrice("DROP_IN");
  const dogWalking = getServiceDisplayPrice("DOG_WALKING");
  const houseSitting = getServiceDisplayPrice("HOUSE_SITTING");

  return {
    fr: [
      { label: "Hébergement familial", value: `chien ${boarding.dogPrice} € · chat ${boarding.catPrice} € / période de 24 h commencée` },
      { label: "Garde à votre domicile", value: `à partir de ${houseSitting.dogPrice} € pour un chien` },
      { label: "Garderie de jour", value: `chien ${dayCare.dogPrice} € · chat ${dayCare.catPrice} € / jour` },
      { label: "Visite à domicile (30 min)", value: `chien ${dropIn.dogPrice} € · chat ${dropIn.catPrice} €` },
      { label: "Promenade (30 min)", value: `chien à partir de ${dogWalking.dogPrice} €` },
    ],
    en: [
      { label: "Family boarding", value: `dog ${boarding.dogPrice}\u00a0€ · cat ${boarding.catPrice}\u00a0€ / started 24-hour period` },
      { label: "Pet sitting in your home", value: `from ${houseSitting.dogPrice}\u00a0€ for one dog` },
      { label: "Day care", value: `dog ${dayCare.dogPrice}\u00a0€ · cat ${dayCare.catPrice}\u00a0€ / day` },
      { label: "Home visit (30 min)", value: `dog ${dropIn.dogPrice}\u00a0€ · cat ${dropIn.catPrice}\u00a0€` },
      { label: "Dog walk (30 min)", value: `from ${dogWalking.dogPrice}\u00a0€` },
    ],
  };
}

// Nuit supplémentaire : proposition sans paiement, le bouton ouvre la page.
function extraNightEmailHtml(block: ExtraNightEmailBlock, url: string) {
  return `
    <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#fff7ed;">
      <p style="margin:0; color:#9a3412; font-size:15px; font-weight:700; line-height:1.5;">${escapeHtml(block.heading)}</p>
      <p style="margin:8px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(block.offer)}</p>
      ${block.times ? `<p style="margin:4px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(block.times)}</p>` : ""}
      ${actionButton(block.button, url, "#9a3412")}
    </div>
  `;
}

const extraNightEmailText = (block: ExtraNightEmailBlock, url: string) =>
  ["", block.heading, block.offer, ...(block.times ? [block.times] : []), `${block.button} : ${url}`];

// Pack photos : proposition sans paiement, le bouton ouvre la page du pack.
function photoPackEmailHtml(block: PhotoPackEmailBlock, url: string) {
  return `
    <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#fff7ed;">
      <p style="margin:0; color:#9a3412; font-size:15px; font-weight:700; line-height:1.5;">${escapeHtml(block.heading)}</p>
      ${block.lines.map((line) => `<p style="margin:8px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(line)}</p>`).join("")}
      ${actionButton(block.button, url, "#9a3412")}
    </div>
  `;
}

const photoPackEmailText = (block: PhotoPackEmailBlock, url: string) =>
  ["", block.heading, ...block.lines, `${block.button} : ${url}`];

export const sendBookingConfirmationEmail = async (
  email: string,
  userName: string,
  bookingDetails: {
    petName: string;
    startDate: string;
    endDate: string;
    totalPrice: number;
    serviceLabel?: string;
    bookingId?: string;
    serviceAddress?: string;
    pricingSummary?: BookingPricingSummary | null;
    // Réglage NUIT_SUPPLEMENTAIRE_ACTIVE seulement (getExtraNightEmailOffer).
    extraNight?: { path: string; fr: ExtraNightEmailBlock; en: ExtraNightEmailBlock } | null;
    // Réglage PACK_PHOTOS_ACTIVE seulement (getPhotoPackEmailOffer).
    photoPack?: PhotoPackEmailOffer | null;
  },
  options?: { idempotencyKey?: string }
) => {
  try {
    const extraNight = bookingDetails.extraNight ?? null;
    const extraNightUrl = extraNight ? `${APP_URL}${extraNight.path}` : "";
    const photoPack = bookingDetails.photoPack ?? null;
    const photoPackUrl = photoPack ? `${APP_URL}${photoPack.path}` : "";
    const rows = [
      ...(bookingDetails.bookingId ? [{ label: "Réservation", value: `#${bookingDetails.bookingId.slice(-8).toUpperCase()}` }] : []),
      { label: "Animal", value: bookingDetails.petName },
      ...(bookingDetails.serviceLabel ? [{ label: "Prestation", value: bookingDetails.serviceLabel }] : []),
      { label: "Statut", value: "Réservation validée" },
      { label: "Début", value: bookingDetails.startDate },
      { label: "Fin", value: bookingDetails.endDate },
      { label: "Adresse", value: bookingDetails.serviceAddress || BOOKING_ADDRESS },
      { label: "Téléphone", value: LEGAL_INFORMATION.phone },
      ...pricingSummaryRows(bookingDetails.pricingSummary, "fr"),
      { label: "Paiement", value: `${formatCurrency(bookingDetails.totalPrice)} € validés` },
    ];
    const rowsEn = [
      ...(bookingDetails.bookingId ? [{ label: "Booking", value: `#${bookingDetails.bookingId.slice(-8).toUpperCase()}` }] : []),
      { label: "Pet", value: bookingDetails.petName },
      ...(bookingDetails.serviceLabel ? [{ label: "Service", value: bookingDetails.serviceLabel }] : []),
      { label: "Status", value: "Booking confirmed" },
      { label: "Start", value: bookingDetails.startDate },
      { label: "End", value: bookingDetails.endDate },
      { label: "Address", value: bookingDetails.serviceAddress || BOOKING_ADDRESS },
      { label: "Phone", value: LEGAL_INFORMATION.phone },
      ...pricingSummaryRows(bookingDetails.pricingSummary, "en"),
      { label: "Payment", value: `${formatEnglishCurrency(bookingDetails.totalPrice)} confirmed` },
    ];

    await sendTransactionalEmail({
      from: EMAIL_FROM,
      to: email,
      subject: 'Réservation validée / Booking confirmed - La Patte Dorée',
      text: bilingualPlainTextEmail({
        fr: {
          title: "Réservation validée",
          greeting: `Bonjour ${userName},`,
          body: [
            `La garde de ${bookingDetails.petName} est acceptée par l'équipe La Patte Dorée.`,
            "Le paiement associé à cette réservation est maintenant validé.",
            "",
            "À apporter :",
            ...BOOKING_ITEMS_FR.map((item) => `- ${item}`),
            "",
            `Nous vous recontactons si nécessaire avant l'arrivée de ${bookingDetails.petName}.`,
            ...(extraNight ? extraNightEmailText(extraNight.fr, extraNightUrl) : []),
            ...(photoPack ? photoPackEmailText(photoPack.fr, photoPackUrl) : []),
          ],
          rows,
          url: `${APP_URL}/dashboard`,
        },
        en: {
          title: "Booking confirmed",
          greeting: `Hello ${userName},`,
          body: [
            `The booking for ${bookingDetails.petName} has been accepted by the La Patte Dorée team.`,
            "The payment for this booking is now confirmed.",
            "",
            "Please bring:",
            ...BOOKING_ITEMS_EN.map((item) => `- ${item}`),
            "",
            `We will contact you if needed before ${bookingDetails.petName} arrives.`,
            ...(extraNight ? extraNightEmailText(extraNight.en, extraNightUrl) : []),
            ...(photoPack ? photoPackEmailText(photoPack.en, photoPackUrl) : []),
          ],
          rows: rowsEn,
          url: `${APP_URL}/dashboard`,
        },
      }),
      html: bilingualEmailLayout({
        previewFr: `La réservation de ${bookingDetails.petName} est validée.`,
        previewEn: `The booking for ${bookingDetails.petName} is confirmed.`,
        titleFr: "Réservation validée",
        titleEn: "Booking confirmed",
        subtitleFr: `Bonjour ${userName}, votre demande est confirmée. Le paiement est maintenant validé.`,
        subtitleEn: `Hello ${userName}, your request is confirmed and payment is now validated.`,
        accent: "#15803d",
        childrenFr: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
            Bonne nouvelle : la garde de <strong>${escapeHtml(bookingDetails.petName)}</strong> est officiellement acceptée par l'équipe.
          </p>
          ${detailRows(rows)}
          <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#f0fdf4;">
            <p style="margin:0; color:#166534; font-size:15px; font-weight:700; line-height:1.5;">
              À apporter
            </p>
            <ul style="margin:10px 0 0; padding-left:20px; color:#344054; font-size:15px; line-height:1.7;">
              ${BOOKING_ITEMS_FR.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
            </ul>
          </div>
          <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            Nous vous recontactons si nécessaire pour caler les derniers détails pratiques avant l'arrivée de ${escapeHtml(bookingDetails.petName)}.
          </p>
          ${actionButton("Voir ma réservation", `${APP_URL}/dashboard`, "#15803d")}
          ${extraNight ? extraNightEmailHtml(extraNight.fr, extraNightUrl) : ""}
          ${photoPack ? photoPackEmailHtml(photoPack.fr, photoPackUrl) : ""}
        `,
        childrenEn: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
            Good news: the booking for <strong>${escapeHtml(bookingDetails.petName)}</strong> has been officially accepted by our team.
          </p>
          ${detailRows(rowsEn, "en")}
          <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#f0fdf4;">
            <p style="margin:0; color:#166534; font-size:15px; font-weight:700; line-height:1.5;">
              Please bring
            </p>
            <ul style="margin:10px 0 0; padding-left:20px; color:#344054; font-size:15px; line-height:1.7;">
              ${BOOKING_ITEMS_EN.map((item) => `<li>${escapeHtml(item)}</li>`).join("")}
            </ul>
          </div>
          <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            We will contact you if needed to confirm the final practical details before ${escapeHtml(bookingDetails.petName)} arrives.
          </p>
          ${actionButton("View my booking", `${APP_URL}/dashboard`, "#15803d")}
          ${extraNight ? extraNightEmailHtml(extraNight.en, extraNightUrl) : ""}
          ${photoPack ? photoPackEmailHtml(photoPack.en, photoPackUrl) : ""}
        `,
      }),
      replyTo: SUPPORT_EMAIL,
    }, options?.idempotencyKey);
  } catch (error) {
    console.error("Erreur envoi email de confirmation:", error);
    throw error;
  }
};

type BookingInvoiceEmailDetails = {
  petName: string;
  startDate: string;
  endDate: string;
  // Période avec une seule mention du fuseau (formatServicePeriod). Absente
  // chez les appelants plus anciens : repli sur « début – fin ».
  period?: string;
  totalPrice: number;
  serviceLabel?: string;
  bookingId?: string;
};

type BookingInvoiceEmailInvoice = {
  number: string;
  amountPaid: number;
  hostedUrl: string;
  pdfUrl?: string;
};

// Contenu de l'e-mail de facture, sans envoi (testable sans Resend).
export function buildBookingInvoiceEmail(
  userName: string,
  bookingDetails: BookingInvoiceEmailDetails,
  invoice: BookingInvoiceEmailInvoice
) {
  const bookingReference = bookingDetails.bookingId
    ? `#${bookingDetails.bookingId.slice(-8).toUpperCase()}`
    : "";
  const period = bookingDetails.period || `${bookingDetails.startDate} – ${bookingDetails.endDate}`;
  const rows = [
    { label: "Facture", value: invoice.number },
    ...(bookingReference ? [{ label: "Réservation", value: bookingReference }] : []),
    ...(bookingDetails.serviceLabel ? [{ label: "Prestation", value: bookingDetails.serviceLabel }] : []),
    { label: "Animal", value: bookingDetails.petName },
    { label: "Période", value: period },
    { label: "Montant acquitté", value: `${formatCurrency(invoice.amountPaid)} €` },
  ];
  const rowsEn = [
    { label: "Invoice", value: invoice.number },
    ...(bookingReference ? [{ label: "Booking", value: bookingReference }] : []),
    ...(bookingDetails.serviceLabel ? [{ label: "Service", value: bookingDetails.serviceLabel }] : []),
    { label: "Pet", value: bookingDetails.petName },
    { label: "Period", value: period },
    { label: "Amount paid", value: formatEnglishCurrency(invoice.amountPaid) },
  ];

  return {
    subject: `Votre facture ${invoice.number} / Your invoice - La Patte Dorée`,
    text: bilingualPlainTextEmail({
      fr: {
        title: "Votre facture est disponible",
        greeting: `Bonjour ${userName},`,
        body: [
          "Le paiement de votre réservation a bien été encaissé.",
          "Votre facture et son justificatif de paiement sont disponibles depuis le lien sécurisé ci-dessous.",
        ],
        rows,
        url: invoice.hostedUrl,
      },
      en: {
        title: "Your invoice is available",
        greeting: `Hello ${userName},`,
        body: [
          "Payment for your booking has been successfully captured.",
          "Your invoice and payment receipt are available through the secure link below.",
        ],
        rows: rowsEn,
        url: invoice.hostedUrl,
      },
    }),
    html: bilingualEmailLayout({
      previewFr: `Votre facture ${invoice.number} est disponible.`,
      previewEn: `Your invoice ${invoice.number} is available.`,
      titleFr: "Facture et paiement",
      titleEn: "Invoice and payment",
      subtitleFr: "Le paiement de votre réservation a bien été encaissé.",
      subtitleEn: "Payment for your booking has been successfully captured.",
      accent: "#15803d",
      childrenFr: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Votre facture est générée automatiquement au nom de <strong>${escapeHtml(LEGAL_INFORMATION.commercialName)}</strong> après l'encaissement de la réservation.
        </p>
        ${detailRows(rows)}
        ${actionButton("Consulter et télécharger ma facture", invoice.hostedUrl, "#15803d")}
      `,
      childrenEn: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Your invoice is generated automatically for <strong>${escapeHtml(LEGAL_INFORMATION.commercialName)}</strong> after payment is captured.
        </p>
        ${detailRows(rowsEn, "en")}
        ${actionButton("View and download my invoice", invoice.hostedUrl, "#15803d")}
      `,
    }),
  };
}

export const sendBookingInvoiceEmail = async (
  email: string,
  userName: string,
  bookingDetails: BookingInvoiceEmailDetails,
  invoice: BookingInvoiceEmailInvoice,
  options?: { idempotencyKey?: string }
) => {
  await sendTransactionalEmail({
    from: EMAIL_FROM,
    to: email,
    ...buildBookingInvoiceEmail(userName, bookingDetails, invoice),
    replyTo: SUPPORT_EMAIL,
  }, options?.idempotencyKey);
};

export const sendBookingRequestEmail = async (
  email: string,
  userName: string,
  petName: string,
  bookingDetails?: {
    startDate?: string;
    endDate?: string;
    totalPrice?: number;
    serviceLabel?: string;
    bookingId?: string;
    // Plan acompte + solde (spec 07) : absent pour un paiement en une fois.
    depositPlan?: BalanceMandateTerms | null;
    pricingSummary?: BookingPricingSummary | null;
  },
  options?: { idempotencyKey?: string }
) => {
  try {
    const depositPlan = bookingDetails?.depositPlan ?? null;
    const rows = [
      ...(bookingDetails?.bookingId ? [{ label: "Réservation", value: `#${bookingDetails.bookingId.slice(-8).toUpperCase()}` }] : []),
      { label: "Animal", value: petName },
      ...(bookingDetails?.serviceLabel ? [{ label: "Prestation", value: bookingDetails.serviceLabel }] : []),
      { label: "Statut", value: "En attente de validation" },
      ...(bookingDetails?.startDate ? [{ label: "Début", value: bookingDetails.startDate }] : []),
      ...(bookingDetails?.endDate ? [{ label: "Fin", value: bookingDetails.endDate }] : []),
      ...pricingSummaryRows(bookingDetails?.pricingSummary, "fr"),
      ...(depositPlan
        ? [{ label: "Paiement", value: getDepositRequestPaymentRow(depositPlan, "fr") }]
        : typeof bookingDetails?.totalPrice === "number"
          ? [{ label: "Paiement", value: `${formatCurrency(bookingDetails.totalPrice)} € en attente de validation` }]
          : []),
    ];
    const rowsEn = [
      ...(bookingDetails?.bookingId ? [{ label: "Booking", value: `#${bookingDetails.bookingId.slice(-8).toUpperCase()}` }] : []),
      { label: "Pet", value: petName },
      ...(bookingDetails?.serviceLabel ? [{ label: "Service", value: bookingDetails.serviceLabel }] : []),
      { label: "Status", value: "Awaiting confirmation" },
      ...(bookingDetails?.startDate ? [{ label: "Start", value: bookingDetails.startDate }] : []),
      ...(bookingDetails?.endDate ? [{ label: "End", value: bookingDetails.endDate }] : []),
      ...pricingSummaryRows(bookingDetails?.pricingSummary, "en"),
      ...(depositPlan
        ? [{ label: "Payment", value: getDepositRequestPaymentRow(depositPlan, "en") }]
        : typeof bookingDetails?.totalPrice === "number"
          ? [{ label: "Payment", value: `${formatEnglishCurrency(bookingDetails.totalPrice)} awaiting confirmation` }]
          : []),
    ];
    const depositScheduleFr = depositPlan ? getDepositRequestSchedule(depositPlan, "fr") : null;
    const depositScheduleEn = depositPlan ? getDepositRequestSchedule(depositPlan, "en") : null;

    await sendTransactionalEmail({
      from: EMAIL_FROM,
      to: email,
      subject: 'Demande reçue / Booking request received - La Patte Dorée',
      text: bilingualPlainTextEmail({
        fr: {
          title: "Demande de réservation reçue",
          greeting: `Bonjour ${userName},`,
          body: [
            `Nous avons bien reçu votre demande pour ${petName}.`,
            "Elle est en attente de validation par l'équipe La Patte Dorée.",
            "Votre carte n'est pas débitée tant que la réservation n'est pas validée.",
            ...(depositScheduleFr ? [depositScheduleFr] : []),
            "Vous recevrez un second email dès que la réservation sera acceptée.",
          ],
          rows,
          url: `${APP_URL}/dashboard`,
        },
        en: {
          title: "Booking request received",
          greeting: `Hello ${userName},`,
          body: [
            `We have received your request for ${petName}.`,
            "It is awaiting confirmation by the La Patte Dorée team.",
            "Your card is not charged until the booking is confirmed.",
            ...(depositScheduleEn ? [depositScheduleEn] : []),
            "You will receive another email as soon as the booking is accepted.",
          ],
          rows: rowsEn,
          url: `${APP_URL}/dashboard`,
        },
      }),
      html: bilingualEmailLayout({
        previewFr: `Votre demande pour ${petName} est en attente de validation.`,
        previewEn: `Your request for ${petName} is awaiting confirmation.`,
        titleFr: "Demande reçue",
        titleEn: "Request received",
        subtitleFr: `Bonjour ${userName}, nous avons bien reçu votre demande de réservation.`,
        subtitleEn: `Hello ${userName}, we have received your booking request.`,
        childrenFr: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
            Votre demande pour <strong>${escapeHtml(petName)}</strong> est en attente de validation par l'équipe.
          </p>
          ${rows.length > 0 ? detailRows(rows) : ""}
          <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            Votre carte n'est pas débitée tant que la réservation n'est pas validée.
          </p>
          ${depositScheduleFr ? `<p style="margin:12px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(depositScheduleFr)}</p>` : ""}
          <p style="margin:22px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            Vous recevrez un second email dès que la réservation sera acceptée.
          </p>
          ${actionButton("Voir mes demandes", `${APP_URL}/dashboard`)}
        `,
        childrenEn: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
            Your request for <strong>${escapeHtml(petName)}</strong> is awaiting confirmation by our team.
          </p>
          ${rowsEn.length > 0 ? detailRows(rowsEn, "en") : ""}
          <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            Your card is not charged until the booking is confirmed.
          </p>
          ${depositScheduleEn ? `<p style="margin:12px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(depositScheduleEn)}</p>` : ""}
          <p style="margin:22px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            You will receive another email as soon as the booking is accepted.
          </p>
          ${actionButton("View my requests", `${APP_URL}/dashboard`)}
        `,
      }),
      replyTo: SUPPORT_EMAIL,
    }, options?.idempotencyKey);
  } catch (error) {
    console.error("Erreur envoi email de demande:", error);
    throw error;
  }
};

export const sendBookingTeamCancellationEmail = async (
  email: string,
  userName: string,
  reason: string,
  bookingDetails: {
    petName: string;
    startDate: string;
    endDate: string;
    // Dates du bloc anglais ; à défaut, celles du bloc français.
    startDateEn?: string;
    endDateEn?: string;
    totalPrice: number;
    serviceLabel?: string;
    bookingId?: string;
  },
  options?: {
    idempotencyKey?: string;
    paymentAction?: "NO_PAYMENT" | "AUTHORIZATION_RELEASED" | "REFUND_SUCCEEDED" | "REFUND_PENDING";
    amountRefunded?: number;
  }
) => {
  try {
    const paymentAction = options?.paymentAction || "NO_PAYMENT";
    const refundAmount = options?.amountRefunded || 0;
    const paymentMessage = paymentAction === "AUTHORIZATION_RELEASED"
      ? "L'autorisation bancaire a été libérée : aucun montant ne sera encaissé."
      : paymentAction === "REFUND_SUCCEEDED"
        ? `Le remboursement intégral de ${formatCurrency(refundAmount)} € a été confirmé par Stripe. Selon votre banque, son affichage peut prendre quelques jours.`
        : paymentAction === "REFUND_PENDING"
          ? `Le remboursement intégral de ${formatCurrency(refundAmount)} € a été lancé via Stripe. Selon votre banque, son traitement peut prendre quelques jours.`
          : "Aucun paiement n'a été encaissé pour cette réservation.";
    const paymentMessageEn = paymentAction === "AUTHORIZATION_RELEASED"
      ? "The card authorisation has been released: no payment will be collected."
      : paymentAction === "REFUND_SUCCEEDED"
        ? `Stripe has confirmed the full refund of ${formatEnglishCurrency(refundAmount)}. Depending on your bank, it may take a few days to appear.`
        : paymentAction === "REFUND_PENDING"
          ? `The full refund of ${formatEnglishCurrency(refundAmount)} has been initiated through Stripe. Depending on your bank, processing may take a few days.`
          : "No payment was collected for this booking.";
    const rows = [
      ...(bookingDetails.bookingId ? [{ label: "Réservation", value: `#${bookingDetails.bookingId.slice(-8).toUpperCase()}` }] : []),
      { label: "Animal", value: bookingDetails.petName },
      ...(bookingDetails.serviceLabel ? [{ label: "Prestation", value: bookingDetails.serviceLabel }] : []),
      { label: "Statut", value: "Annulée par La Patte Dorée" },
      ...(paymentAction === "REFUND_PENDING" || paymentAction === "REFUND_SUCCEEDED"
        ? [{ label: "Statut du remboursement", value: "En cours de traitement par Stripe" }]
        : []),
      { label: "Début", value: bookingDetails.startDate },
      { label: "Fin", value: bookingDetails.endDate },
      { label: "Montant", value: `${formatCurrency(bookingDetails.totalPrice)} €` },
    ];
    const rowsEn = [
      ...(bookingDetails.bookingId ? [{ label: "Booking", value: `#${bookingDetails.bookingId.slice(-8).toUpperCase()}` }] : []),
      { label: "Pet", value: bookingDetails.petName },
      ...(bookingDetails.serviceLabel ? [{ label: "Service", value: bookingDetails.serviceLabel }] : []),
      { label: "Status", value: "Cancelled by La Patte Dorée" },
      ...(paymentAction === "REFUND_PENDING" || paymentAction === "REFUND_SUCCEEDED"
        ? [{ label: "Refund status", value: paymentAction === "REFUND_SUCCEEDED" ? "Completed by Stripe" : "Being processed by Stripe" }]
        : []),
      { label: "Start", value: bookingDetails.startDateEn ?? bookingDetails.startDate },
      { label: "End", value: bookingDetails.endDateEn ?? bookingDetails.endDate },
      { label: "Amount", value: formatEnglishCurrency(bookingDetails.totalPrice) },
    ];

    await sendTransactionalEmail({
      from: EMAIL_FROM,
      to: email,
      subject: "Réservation annulée / Booking cancelled - La Patte Dorée",
      text: bilingualPlainTextEmail({
        fr: {
          title: "Réservation annulée par La Patte Dorée",
          greeting: `Bonjour ${userName},`,
          body: [
            `Nous devons malheureusement annuler la prestation prévue pour ${bookingDetails.petName}.`,
            `Motif : ${reason}`,
            paymentMessage,
            `Vous pouvez répondre directement à cet email ou nous écrire à ${SUPPORT_EMAIL} si vous souhaitez échanger avec nous ou préparer une autre réservation.`,
          ],
          rows,
          url: `${APP_URL}/dashboard`,
        },
        en: {
          title: "Booking cancelled by La Patte Dorée",
          greeting: `Hello ${userName},`,
          body: [
            `Unfortunately, we have to cancel the service planned for ${bookingDetails.petName}.`,
            `Reason: ${reason}`,
            paymentMessageEn,
            `You can reply to this email or write to ${SUPPORT_EMAIL} if you would like to discuss this with us or arrange another booking.`,
          ],
          rows: rowsEn,
          url: `${APP_URL}/dashboard`,
        },
      }),
      html: bilingualEmailLayout({
        previewFr: `La réservation de ${bookingDetails.petName} a été annulée par notre équipe.`,
        previewEn: `The booking for ${bookingDetails.petName} has been cancelled by our team.`,
        titleFr: "Réservation annulée",
        titleEn: "Booking cancelled",
        subtitleFr: "MM Services · La Patte Dorée",
        subtitleEn: "",
        accent: "#b91c1c",
        childrenFr: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
            Nous devons malheureusement annuler la prestation prévue pour <strong>${escapeHtml(bookingDetails.petName)}</strong>.
          </p>
          ${detailRows(rows)}
          <div style="margin:20px 0 0; padding:16px 18px; border:1px solid #fecaca; border-radius:10px; background:#fef2f2;">
            <p style="margin:0 0 8px; color:#991b1b; font-size:15px; line-height:1.5;"><strong>Motif de l'annulation :</strong></p>
            <p style="margin:0; color:#451a1a; font-size:15px; line-height:1.7;">${noWrapPhonesHtml(multilineHtml(reason))}</p>
          </div>
          <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            ${escapeHtml(paymentMessage)}
          </p>
          <p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            Vous pouvez répondre directement à cet email ou nous écrire à <strong>${escapeHtml(SUPPORT_EMAIL)}</strong> si vous souhaitez échanger avec nous ou préparer une autre réservation.
          </p>
          ${actionButton("Voir mes réservations", `${APP_URL}/dashboard`, "#b91c1c")}
        `,
        childrenEn: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
            Unfortunately, we have to cancel the service planned for <strong>${escapeHtml(bookingDetails.petName)}</strong>.
          </p>
          ${detailRows(rowsEn, "en")}
          <div style="margin:20px 0 0; padding:16px 18px; border:1px solid #fecaca; border-radius:10px; background:#fef2f2;">
            <p style="margin:0 0 8px; color:#991b1b; font-size:15px; line-height:1.5;"><strong>Reason for cancellation:</strong></p>
            <p style="margin:0; color:#451a1a; font-size:15px; line-height:1.7;">${noWrapPhonesHtml(multilineHtml(reason))}</p>
          </div>
          <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(paymentMessageEn)}</p>
          <p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            You can reply to this email or write to <strong>${escapeHtml(SUPPORT_EMAIL)}</strong> if you would like to discuss this with us or arrange another booking.
          </p>
          ${actionButton("View my bookings", `${APP_URL}/dashboard`, "#b91c1c")}
        `,
      }),
      replyTo: SUPPORT_EMAIL,
    }, options?.idempotencyKey);
  } catch (error) {
    console.error("Erreur envoi email d'annulation par l'équipe:", error);
    throw error;
  }
};

export const sendBookingRefundCompletedEmail = async (
  email: string,
  userName: string,
  bookingDetails: {
    petName: string;
    startDate: string;
    endDate: string;
    totalPrice: number;
    serviceLabel?: string;
    bookingId?: string;
  },
  refundDetails: {
    amount: number;
    refundId: string;
  },
  options?: { idempotencyKey?: string }
) => {
  const rows = [
    ...(bookingDetails.bookingId ? [{ label: "Réservation", value: `#${bookingDetails.bookingId.slice(-8).toUpperCase()}` }] : []),
    { label: "Animal", value: bookingDetails.petName },
    ...(bookingDetails.serviceLabel ? [{ label: "Prestation", value: bookingDetails.serviceLabel }] : []),
    { label: "Statut du remboursement", value: "Finalisé par Stripe" },
    { label: "Montant remboursé", value: `${formatCurrency(refundDetails.amount)} €` },
    { label: "Référence Stripe", value: refundDetails.refundId },
  ];
  const rowsEn = [
    ...(bookingDetails.bookingId ? [{ label: "Booking", value: `#${bookingDetails.bookingId.slice(-8).toUpperCase()}` }] : []),
    { label: "Pet", value: bookingDetails.petName },
    ...(bookingDetails.serviceLabel ? [{ label: "Service", value: bookingDetails.serviceLabel }] : []),
    { label: "Refund status", value: "Completed by Stripe" },
    { label: "Amount refunded", value: formatEnglishCurrency(refundDetails.amount) },
    { label: "Stripe reference", value: refundDetails.refundId },
  ];

  await sendTransactionalEmail({
    from: EMAIL_FROM,
    to: email,
    subject: "Remboursement finalisé / Refund completed - La Patte Dorée",
    text: bilingualPlainTextEmail({
      fr: {
        title: "Remboursement finalisé",
        greeting: `Bonjour ${userName},`,
        body: [
          `Stripe a confirmé le remboursement de ${formatCurrency(refundDetails.amount)} € pour la réservation de ${bookingDetails.petName}.`,
          "Le remboursement a été renvoyé sur le moyen de paiement utilisé lors de la réservation. Son affichage sur votre relevé peut encore prendre quelques jours selon votre banque.",
        ],
        rows,
        url: `${APP_URL}/dashboard`,
      },
      en: {
        title: "Refund completed",
        greeting: `Hello ${userName},`,
        body: [
          `Stripe has confirmed the refund of ${formatEnglishCurrency(refundDetails.amount)} for the booking for ${bookingDetails.petName}.`,
          "The refund was returned to the payment method used for the booking. Depending on your bank, it may still take a few days to appear on your statement.",
        ],
        rows: rowsEn,
        url: `${APP_URL}/dashboard`,
      },
    }),
    html: bilingualEmailLayout({
      previewFr: `Votre remboursement de ${formatCurrency(refundDetails.amount)} € est finalisé.`,
      previewEn: `Your ${formatEnglishCurrency(refundDetails.amount)} refund is complete.`,
      titleFr: "Remboursement finalisé",
      titleEn: "Refund completed",
      subtitleFr: `Bonjour ${userName}, Stripe a confirmé le remboursement sur votre moyen de paiement d'origine.`,
      subtitleEn: `Hello ${userName}, Stripe has confirmed the refund to your original payment method.`,
      accent: "#15803d",
      childrenFr: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Stripe a confirmé le remboursement de <strong>${escapeHtml(formatCurrency(refundDetails.amount))} €</strong> pour la réservation de <strong>${escapeHtml(bookingDetails.petName)}</strong>.
        </p>
        ${detailRows(rows)}
        <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          Le remboursement a été renvoyé sur le moyen de paiement utilisé lors de la réservation. Son affichage sur votre relevé peut encore prendre quelques jours selon votre banque.
        </p>
        <p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          Une question ? Répondez à cet email ou écrivez-nous à <strong>${escapeHtml(SUPPORT_EMAIL)}</strong>.
        </p>
        ${actionButton("Voir mes réservations", `${APP_URL}/dashboard`, "#15803d")}
      `,
      childrenEn: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Stripe has confirmed the refund of <strong>${escapeHtml(formatEnglishCurrency(refundDetails.amount))}</strong> for the booking for <strong>${escapeHtml(bookingDetails.petName)}</strong>.
        </p>
        ${detailRows(rowsEn, "en")}
        <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          The refund was returned to the payment method used for the booking. Depending on your bank, it may still take a few days to appear on your statement.
        </p>
        ${actionButton("View my bookings", `${APP_URL}/dashboard`, "#15803d")}
      `,
    }),
    replyTo: SUPPORT_EMAIL,
  }, options?.idempotencyKey);
};

export const sendSubscriptionRefundCompletedEmail = async (
  email: string,
  userName: string,
  refundDetails: {
    amount: number;
    refundId: string;
  },
  options?: { idempotencyKey?: string }
) => {
  const rows = [
    { label: "Statut du remboursement", value: "Finalisé par Stripe" },
    { label: "Montant remboursé", value: `${formatCurrency(refundDetails.amount)} €` },
    { label: "Abonnement", value: "Premium La Patte Dorée résilié" },
    { label: "Référence Stripe", value: refundDetails.refundId },
  ];
  const rowsEn = [
    { label: "Refund status", value: "Completed by Stripe" },
    { label: "Amount refunded", value: formatEnglishCurrency(refundDetails.amount) },
    { label: "Subscription", value: "La Patte Dorée Premium cancelled" },
    { label: "Stripe reference", value: refundDetails.refundId },
  ];

  await sendTransactionalEmail({
    from: EMAIL_FROM,
    to: email,
    subject: "Abonnement Premium remboursé / Premium subscription refunded - La Patte Dorée",
    text: bilingualPlainTextEmail({
      fr: {
        title: "Votre abonnement Premium a été remboursé",
        greeting: `Bonjour ${userName},`,
        body: [
          `Stripe a confirmé le remboursement de ${formatCurrency(refundDetails.amount)} € pour votre abonnement Premium La Patte Dorée.`,
          "Le remboursement a été renvoyé sur le moyen de paiement utilisé lors de la souscription. Son affichage sur votre relevé peut encore prendre quelques jours selon votre banque.",
          "Votre abonnement Premium est résilié et aucun nouveau renouvellement ne sera prélevé.",
        ],
        rows,
        url: `${APP_URL}/profile#subscription`,
      },
      en: {
        title: "Your Premium subscription has been refunded",
        greeting: `Hello ${userName},`,
        body: [
          `Stripe has confirmed the ${formatEnglishCurrency(refundDetails.amount)} refund for your La Patte Dorée Premium subscription.`,
          "The refund was returned to the payment method used for the subscription. Depending on your bank, it may still take a few days to appear on your statement.",
          "Your Premium subscription has been cancelled and no further renewal will be charged.",
        ],
        rows: rowsEn,
        url: `${APP_URL}/profile#subscription`,
      },
    }),
    html: bilingualEmailLayout({
      previewFr: `Votre abonnement Premium a été remboursé de ${formatCurrency(refundDetails.amount)} €.`,
      previewEn: `Your Premium subscription has been refunded by ${formatEnglishCurrency(refundDetails.amount)}.`,
      titleFr: "Abonnement Premium remboursé",
      titleEn: "Premium subscription refunded",
      subtitleFr: `Bonjour ${userName}, Stripe a confirmé le remboursement sur votre moyen de paiement d'origine.`,
      subtitleEn: `Hello ${userName}, Stripe has confirmed the refund to your original payment method.`,
      accent: "#15803d",
      childrenFr: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Stripe a confirmé le remboursement de <strong>${escapeHtml(formatCurrency(refundDetails.amount))} €</strong> pour votre abonnement <strong>Premium La Patte Dorée</strong>.
        </p>
        ${detailRows(rows)}
        <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          Le remboursement a été renvoyé sur le moyen de paiement utilisé lors de la souscription. Son affichage sur votre relevé peut encore prendre quelques jours selon votre banque.
        </p>
        <p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          Votre abonnement Premium est résilié et aucun nouveau renouvellement ne sera prélevé.
        </p>
        <p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          Une question ? Répondez à cet email ou écrivez-nous à <strong>${escapeHtml(SUPPORT_EMAIL)}</strong>.
        </p>
        ${actionButton("Voir mon profil", `${APP_URL}/profile#subscription`, "#15803d")}
      `,
      childrenEn: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Stripe has confirmed the <strong>${escapeHtml(formatEnglishCurrency(refundDetails.amount))}</strong> refund for your <strong>La Patte Dorée Premium</strong> subscription.
        </p>
        ${detailRows(rowsEn, "en")}
        <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          The refund was returned to the payment method used for the subscription. Depending on your bank, it may still take a few days to appear on your statement.
        </p>
        <p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          Your Premium subscription has been cancelled and no further renewal will be charged.
        </p>
        ${actionButton("View my profile", `${APP_URL}/profile#subscription`, "#15803d")}
      `,
    }),
    replyTo: SUPPORT_EMAIL,
  }, options?.idempotencyKey);
};

export const sendNewBookingAdminEmail = async (
  bookingDetails: {
    bookingId: string;
    petName: string;
    userName: string;
    userEmail: string;
    startDate: string;
    endDate: string;
    totalPrice: number;
    serviceLabel?: string;
    pricingSummary?: BookingPricingSummary | null;
  },
  options?: { idempotencyKey?: string }
) => {
  try {
    const rows = [
      { label: "Réservation", value: `#${bookingDetails.bookingId.slice(-8).toUpperCase()}` },
      { label: "Client", value: bookingDetails.userName },
      { label: "Email", value: bookingDetails.userEmail },
      { label: "Animal", value: bookingDetails.petName },
      ...(bookingDetails.serviceLabel ? [{ label: "Prestation", value: bookingDetails.serviceLabel }] : []),
      { label: "Statut", value: "En attente de validation" },
      { label: "Début", value: bookingDetails.startDate },
      { label: "Fin", value: bookingDetails.endDate },
      ...pricingSummaryRows(bookingDetails.pricingSummary, "fr"),
      { label: "Montant", value: `${formatCurrency(bookingDetails.totalPrice)} €` },
    ];

    await sendTransactionalEmail({
      from: EMAIL_FROM,
      to: ADMIN_EMAIL,
      subject: `Nouvelle réservation de ${bookingDetails.userName} - ${bookingDetails.petName}`,
      text: plainTextEmail({
        title: "Nouvelle demande de réservation",
        greeting: "Bonjour,",
        body: [
          `${bookingDetails.userName} vient de finaliser une demande pour ${bookingDetails.petName}.`,
          "La réservation est en attente de votre acceptation ou de votre refus.",
        ],
        rows,
        url: `${APP_URL}/admin/bookings`,
      }),
      html: emailLayout({
        preview: `${bookingDetails.userName} attend la validation d'une nouvelle réservation.`,
        title: "Nouvelle réservation à traiter",
        subtitle: `${bookingDetails.userName} vient de finaliser une demande pour ${bookingDetails.petName}.`,
        children: `
          ${detailRows(rows)}
          ${actionButton("Traiter la réservation", `${APP_URL}/admin/bookings`)}
        `,
      }),
      replyTo: bookingDetails.userEmail,
    }, options?.idempotencyKey);
  } catch (error) {
    console.error("Erreur notification de nouvelle réservation:", error);
    throw error;
  }
};

export const sendSubscriptionPaymentFailedAdminEmail = async (
  userName: string,
  subscriptionId: string,
  price: number
) => {
  try {
    const rows = [
      { label: "Client", value: userName },
      { label: "Abonnement Stripe", value: subscriptionId },
      { label: "Statut", value: "Paiement échoué" },
      { label: "Montant", value: `${formatCurrency(price)} €` },
    ];

    await sendTransactionalEmail({
      from: EMAIL_FROM,
      to: ADMIN_EMAIL,
      subject: `Échec de paiement d'abonnement - ${userName}`,
      text: plainTextEmail({
        title: "Échec de paiement d'abonnement",
        greeting: "Bonjour,",
        body: [`Le renouvellement de l'abonnement de ${userName} a échoué.`],
        rows,
        url: `${APP_URL}/admin/clients`,
      }),
      html: emailLayout({
        preview: `Le paiement de l'abonnement de ${userName} a échoué.`,
        title: "Paiement d'abonnement échoué",
        subtitle: `Le renouvellement de l'abonnement de ${userName} nécessite votre attention.`,
        accent: "#b91c1c",
        children: `
          ${detailRows(rows)}
          ${actionButton("Voir les clients", `${APP_URL}/admin/clients`, "#b91c1c")}
        `,
      }),
      replyTo: SUPPORT_EMAIL,
    });
  } catch (error) {
    console.error("Erreur notification admin d'échec d'abonnement:", error);
    throw error;
  }
};

export const sendBookingRefundFailedAdminEmail = async (
  details: {
    bookingId: string;
    clientName: string;
    clientEmail: string;
    refundId: string;
    amount: number;
    failureReason: string;
  },
  options?: { idempotencyKey?: string }
) => {
  const rows = [
    { label: "Réservation", value: `#${details.bookingId.slice(-8).toUpperCase()}` },
    { label: "Client", value: details.clientName },
    { label: "Email", value: details.clientEmail },
    { label: "Remboursement Stripe", value: details.refundId },
    { label: "Montant", value: `${formatCurrency(details.amount)} €` },
    { label: "Erreur", value: details.failureReason },
  ];

  await sendTransactionalEmail({
    from: EMAIL_FROM,
    to: ADMIN_EMAIL,
    subject: `Remboursement échoué - ${details.clientName}`,
    text: plainTextEmail({
      title: "Remboursement Stripe échoué",
      greeting: "Bonjour,",
      body: [
        "Stripe n'a pas pu finaliser le remboursement d'une réservation annulée.",
        "Le client doit être recrédité manuellement ou le remboursement doit être relancé depuis Stripe.",
      ],
      rows,
      url: `${APP_URL}/admin/bookings?filter=cancelled`,
    }),
    html: emailLayout({
      preview: `Le remboursement de ${details.clientName} a échoué.`,
      title: "Remboursement à reprendre",
      subtitle: "Stripe n'a pas pu finaliser le remboursement d'une réservation annulée.",
      accent: "#b91c1c",
      children: `
        ${detailRows(rows)}
        <p style="margin:20px 0 0; color:#7f1d1d; font-size:15px; line-height:1.7;">
          Vérifiez le remboursement dans Stripe puis relancez-le ou recréditez le client manuellement.
        </p>
        ${actionButton("Voir les réservations annulées", `${APP_URL}/admin/bookings?filter=cancelled`, "#b91c1c")}
      `,
    }),
    replyTo: details.clientEmail,
  }, options?.idempotencyKey);
};

export const sendBugReport = async (
  userEmail: string | undefined,
  description: string,
  path: string
) => {
  try {
    await sendTransactionalEmail({
      from: BUG_EMAIL_FROM,
      to: DEV_EMAIL,
      subject: 'Rapport de bug - La Patte Dorée',
      text: [
        "Rapport de bug La Patte Dorée",
        "",
        `Utilisateur : ${userEmail || "Anonyme"}`,
        `Page concernée : ${path}`,
        "",
        description,
      ].join("\n"),
      html: `
        <div style="font-family: sans-serif; color: #333;">
          <h1>Nouveau signalement de bug</h1>
          <p><strong>Utilisateur :</strong> ${escapeHtml(userEmail || "Anonyme")}</p>
          <p><strong>Page concernée :</strong> ${escapeHtml(path)}</p>

          <div style="background: #fff0f0; padding: 15px; border-radius: 8px; border: 1px solid #ffcccc; margin: 20px 0;">
            <h3>Description :</h3>
            <p>${multilineHtml(description)}</p>
          </div>
          
          <p><em>Envoyé automatiquement depuis l'application.</em></p>
        </div>
      `,
    });
  } catch (error) {
    console.error("Erreur envoi rapport bug:", error);
    throw error;
  }
};

export const sendPaymentFailedEmail = async (
  email: string,
  userName: string
) => {
  try {
    await sendTransactionalEmail({
      from: EMAIL_FROM,
      to: email,
      subject: 'Paiement échoué / Payment failed - La Patte Dorée',
      text: bilingualPlainTextEmail({
        fr: {
          title: "Échec de paiement",
          greeting: `Bonjour ${userName},`,
          body: [
            "Le renouvellement de votre abonnement Premium La Patte Dorée a échoué.",
            "Veuillez vérifier votre moyen de paiement pour continuer à bénéficier de vos avantages Premium.",
            "Stripe retentera automatiquement le paiement dans les prochains jours.",
          ],
          url: `${APP_URL}/profile`,
        },
        en: {
          title: "Payment failed",
          greeting: `Hello ${userName},`,
          body: [
            "The renewal payment for your La Patte Dorée Premium subscription failed.",
            "Please check your payment method to keep your Premium benefits.",
            "Stripe will automatically retry the payment over the next few days.",
          ],
          url: `${APP_URL}/profile`,
        },
      }),
      html: bilingualEmailLayout({
        previewFr: "Le paiement de votre abonnement Premium a échoué.",
        previewEn: "Your Premium subscription payment failed.",
        titleFr: "Échec de paiement",
        titleEn: "Payment failed",
        subtitleFr: `Bonjour ${userName}, votre abonnement Premium nécessite votre attention.`,
        subtitleEn: `Hello ${userName}, your Premium subscription needs your attention.`,
        accent: "#b45309",
        childrenFr: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">Le renouvellement de votre abonnement <strong>Premium La Patte Dorée</strong> a échoué.</p>
          <div style="background:#fffbeb; padding:16px 18px; border-radius:10px; border:1px solid #fcd34d; margin:20px 0;">
            <p style="margin:0; color:#92400e; font-size:15px; line-height:1.7;">Stripe retentera automatiquement le paiement dans les prochains jours. Si le problème persiste, vos avantages Premium seront suspendus.</p>
          </div>
          ${actionButton("Mettre à jour mon paiement", `${APP_URL}/profile`, "#b45309")}
        `,
        childrenEn: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">The renewal payment for your <strong>La Patte Dorée Premium</strong> subscription failed.</p>
          <div style="background:#fffbeb; padding:16px 18px; border-radius:10px; border:1px solid #fcd34d; margin:20px 0;">
            <p style="margin:0; color:#92400e; font-size:15px; line-height:1.7;">Stripe will automatically retry the payment over the next few days. If the issue continues, your Premium benefits will be paused.</p>
          </div>
          ${actionButton("Update my payment", `${APP_URL}/profile`, "#b45309")}
        `,
      }),
      replyTo: SUPPORT_EMAIL,
    });
  } catch (error) {
    console.error("Erreur envoi email paiement échoué:", error);
    throw error;
  }
};

export const sendWelcomeEmail = async (
  email: string,
  userName: string,
  options?: { idempotencyKey?: string }
) => {
  try {
    const { fr: ratesFr, en: ratesEn } = getWelcomeRates();

    await sendTransactionalEmail({
      from: EMAIL_FROM,
      to: email,
      subject: "Bienvenue chez La Patte Dorée / Welcome to La Patte Dorée",
      text: bilingualPlainTextEmail({
        fr: {
          title: "Bienvenue chez La Patte Dorée",
          greeting: `Bonjour ${userName},`,
          body: [
            "Merci de nous avoir rejoints. La Patte Dorée propose des gardes pour chiens et chats près de Disneyland Paris : garderie de jour, hébergement familial sans box, visites à domicile, garde chez vous et promenades.",
            `Zone / adresse de prise en charge : ${SERVICE_LOCATION}. Pour la garderie et l'hébergement, les détails d'arrivée sont confirmés avec la réservation.`,
            "Comment réserver : 1) ajoutez votre animal et complétez son profil ; 2) choisissez le service et les dates ; 3) vérifiez le tarif puis enregistrez votre carte ; 4) attendez notre réponse. Réponse en principe sous 48 h, une fois votre dossier complet. Votre carte n'est débitée qu'après acceptation.",
            "À préparer : identification par puce ou tatouage, vaccins à jour, informations de santé et de comportement, habitudes de repas et contact d'urgence.",
            "À savoir pour la garderie et l'hébergement : deux chats vivent avec nous. Si la cohabitation avec votre animal n'est pas sereine, ils restent dans un espace séparé.",
            "Fidélité : chaque euro dépensé rapporte 1 Patte.",
            "Tarifs de base (le total exact est toujours affiché avant la demande) :",
          ],
          rows: ratesFr,
          url: `${APP_URL}/dashboard`,
        },
        en: {
          title: "Welcome to La Patte Dorée",
          greeting: `Hello ${userName},`,
          body: [
            "Thank you for joining us. La Patte Dorée offers dog and cat care: day care, cage-free family boarding, home visits, pet sitting in your home and dog walking.",
            `Service area / drop-off location: ${SERVICE_LOCATION_EN}. For day care and boarding, arrival details are confirmed with your booking.`,
            "How to book: 1) add your pet and complete their profile; 2) choose the service and dates; 3) review the price and register your card; 4) wait for our reply. You will normally get a reply within 48 h, once your file is complete. Your card is charged only after acceptance.",
            "Please prepare: microchip or tattoo identification, up-to-date vaccinations, health and behaviour information, feeding routine and an emergency contact.",
            "For day care and boarding: two cats live with us. If they are not comfortable sharing the space with your pet, they are kept in a separate area.",
            "Loyalty: every euro spent earns 1 Paw point.",
            "Base rates (the exact total is always shown before you submit your request):",
          ],
          rows: ratesEn,
          url: `${APP_URL}/dashboard`,
        },
      }),
      html: bilingualEmailLayout({
        previewFr: "Votre espace La Patte Dorée est prêt.",
        previewEn: "Your La Patte Dorée account is ready.",
        titleFr: "Bienvenue chez La Patte Dorée",
        titleEn: "Welcome to La Patte Dorée",
        subtitleFr: `Bonjour ${userName}, merci de nous avoir rejoints.`,
        subtitleEn: `Hello ${userName}, thank you for joining us.`,
        childrenFr: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
            La Patte Dorée accueille chiens et chats pour de la garderie de jour, de l'hébergement familial sans box, des visites, de la garde à votre domicile et des promenades.
          </p>
          <div style="margin:20px 0; padding:16px 18px; border-radius:10px; background:#fff7ed; border:1px solid #fed7aa;">
            <p style="margin:0; color:#9a3412; font-size:15px; line-height:1.6;"><strong>Où sommes-nous ?</strong></p>
            <p style="margin:6px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(SERVICE_LOCATION)}. Pour la garderie et l'hébergement, les détails d'arrivée sont confirmés avec la réservation.</p>
          </div>
          <h3 style="margin:24px 0 10px; color:#171717; font-size:18px;">Comment ça marche ?</h3>
          <ol style="margin:0; padding-left:22px; color:#344054; font-size:15px; line-height:1.8;">
            <li>Ajoutez votre animal et complétez son profil.</li>
            <li>Choisissez le service, les dates et vérifiez le tarif.</li>
            <li>Enregistrez votre carte : elle n'est pas débitée à ce stade.</li>
            <li>Attendez notre réponse. Réponse en principe sous 48 h, une fois votre dossier complet. Le paiement est validé uniquement si la garde est acceptée.</li>
          </ol>
          ${detailRows(ratesFr)}
          <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            <strong>Avant la garde :</strong> renseignez l'identification, les vaccins à jour, la santé, le comportement, les repas et un contact d'urgence.
          </p>
          <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#f0f9ff; border:1px solid #bae6fd;">
            <p style="margin:0; color:#0c4a6e; font-size:15px; line-height:1.7;">
              <strong>Deux chats vivent avec nous.</strong> Pour la garderie et l'hébergement, si la cohabitation avec votre animal n'est pas sereine, ils restent dans un espace séparé.
            </p>
          </div>
          <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#ecfdf3; border:1px solid #a7f3d0;">
            <p style="margin:0; color:#166534; font-size:15px; line-height:1.7;">
              <strong>Votre fidélité est récompensée :</strong> 1 € dépensé = 1 Patte.
            </p>
          </div>
          ${actionButton("Ajouter mon animal", `${APP_URL}/pets/new`, "#b4470c")}
          ${actionButton("Faire une réservation", `${APP_URL}/booking`)}
        `,
        childrenEn: `
          <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
            La Patte Dorée cares for dogs and cats through day care, cage-free family boarding, home visits, pet sitting in your home and dog walking.
          </p>
          <div style="margin:20px 0; padding:16px 18px; border-radius:10px; background:#fff7ed; border:1px solid #fed7aa;">
            <p style="margin:0; color:#9a3412; font-size:15px; line-height:1.6;"><strong>Where are we?</strong></p>
            <p style="margin:6px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(SERVICE_LOCATION_EN)}. For day care and boarding, arrival details are confirmed with your booking.</p>
          </div>
          <h3 style="margin:24px 0 10px; color:#171717; font-size:18px;">How does it work?</h3>
          <ol style="margin:0; padding-left:22px; color:#344054; font-size:15px; line-height:1.8;">
            <li>Add your pet and complete their profile.</li>
            <li>Choose a service and dates, then review the price.</li>
            <li>Register your card: it is not charged at this stage.</li>
            <li>Wait for our reply. You will normally get a reply within 48 h, once your file is complete. Payment is confirmed only if the booking is accepted.</li>
          </ol>
          ${detailRows(ratesEn, "en")}
          <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
            <strong>Before the booking:</strong> add identification, up-to-date vaccinations, health and behaviour details, feeding instructions and an emergency contact.
          </p>
          <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#f0f9ff; border:1px solid #bae6fd;">
            <p style="margin:0; color:#0c4a6e; font-size:15px; line-height:1.7;">
              <strong>Two cats live with us.</strong> For day care and boarding, if they are not comfortable sharing the space with your pet, they are kept in a separate area.
            </p>
          </div>
          <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#ecfdf3; border:1px solid #a7f3d0;">
            <p style="margin:0; color:#166534; font-size:15px; line-height:1.7;">
              <strong>Your loyalty is rewarded:</strong> 1\u00a0€ spent = 1 Paw point.
            </p>
          </div>
          ${actionButton("Add my pet", `${APP_URL}/pets/new`, "#b4470c")}
          ${actionButton("Make a booking", `${APP_URL}/booking`)}
        `,
      }),
      replyTo: SUPPORT_EMAIL,
    }, options?.idempotencyKey);
  } catch (error) {
    console.error("Erreur envoi email de bienvenue:", error);
    throw error;
  }
};

export const sendPetBirthDateProofSubmittedAdminEmail = async ({
  petId,
  petName,
  species,
  birthDate,
  proofReference,
  userName,
  userEmail,
}: {
  petId: string;
  petName: string;
  species: "DOG" | "CAT";
  birthDate: Date;
  /** Clé du fichier (ou ancienne adresse) : sert seulement à l'idempotence. */
  proofReference: string;
  userName: string;
  userEmail: string;
}) => {
  // Le lien passe par la route de lecture (équipe connectée), jamais par
  // l'adresse du fichier.
  const proofUrl = getAppUrl(getBirthDateProofPath(petId));
  const proofFingerprint = createHash("sha256")
    .update(`${birthDate.toISOString()}|${proofReference}`)
    .digest("hex")
    .slice(0, 16);
  const birthDateLabel = new Intl.DateTimeFormat("fr-FR", {
    dateStyle: "long",
    timeZone: "UTC",
  }).format(birthDate);
  const rows = [
    { label: "Client", value: userName },
    { label: "Email", value: userEmail },
    { label: "Animal", value: petName },
    { label: "Espèce", value: species === "DOG" ? "Chien" : "Chat" },
    { label: "Date de naissance déclarée", value: birthDateLabel },
    { label: "Statut", value: "Justificatif en attente de validation" },
  ];

  try {
    await sendTransactionalEmail({
      from: EMAIL_FROM,
      to: ADMIN_EMAIL,
      subject: `Justificatif d'âge à valider - ${petName} (${userName})`,
      text: plainTextEmail({
        title: "Nouveau justificatif d'âge à traiter",
        greeting: "Bonjour,",
        body: [
          `${userName} vient d'envoyer un justificatif pour faire valider la date de naissance de ${petName}.`,
          `Ouvrir le justificatif : ${proofUrl}`,
          "Validez le profil depuis l'espace d'administration afin que le client puisse réserver.",
        ],
        rows,
        url: `${APP_URL}/admin/clients`,
      }),
      html: emailLayout({
        preview: `${userName} attend la validation de l'âge de ${petName}.`,
        title: "Justificatif d'âge à traiter",
        subtitle: `${userName} vient d'envoyer un document pour ${petName}.`,
        accent: "#b45309",
        children: `
          ${detailRows(rows)}
          ${actionButton("Ouvrir le justificatif", proofUrl, "#b45309")}
          ${actionButton("Valider dans l'administration", `${APP_URL}/admin/clients`)}
        `,
      }),
      replyTo: userEmail,
    }, `pet-age-proof-submitted-${petId}-${proofFingerprint}`);
  } catch (error) {
    console.error("Erreur notification admin de justificatif d'âge:", error);
    throw error;
  }
};

// Lignes E1 et E2 sous le bouton (inscription-retour-reservation.md, section 5).
const RESUME_LINK_NOTE = {
  activation: {
    fr: "Pour retrouver votre simulation, ouvrez ce lien sur l'appareil et dans le navigateur où vous l'avez faite.",
    en: "To find your quote again, open this link on the device and in the browser where you made it.",
  },
  profileApproved: {
    fr: "Vous avez fait une simulation ces 7 derniers jours ? Ouvrez ce lien sur le même appareil et dans le même navigateur pour la retrouver.",
    en: "Made a quote in the last 7 days? Open this link on the same device, in the same browser, to find it again.",
  },
} as const;

function linkNote(text: string) {
  return `<p style="margin:12px 0 0; color:#667085; font-size:14px; line-height:1.7;">${escapeHtml(text)}</p>`;
}

export const sendPetBirthDateVerifiedEmail = async (
  email: string,
  userName: string,
  petName: string,
  options?: { idempotencyKey?: string }
) => {
  await sendTransactionalEmail({
    from: EMAIL_FROM,
    to: email,
    subject: "Profil validé : vous pouvez réserver / Profile approved: you can book",
    text: bilingualPlainTextEmail({
      fr: {
        title: "Vous pouvez maintenant réserver",
        greeting: `Bonjour ${userName},`,
        body: [
          `La date de naissance de ${petName} a été vérifiée par l'équipe La Patte Dorée. Son profil est désormais validé pour la réservation.`,
          "Vous pouvez dès à présent choisir une prestation et vos dates depuis votre espace.",
        ],
        rows: [{ label: "Animal validé", value: petName }],
        url: `${APP_URL}/booking`,
        urlNote: RESUME_LINK_NOTE.profileApproved.fr,
      },
      en: {
        title: "You can now make a booking",
        greeting: `Hello ${userName},`,
        body: [
          `${petName}'s date of birth has been verified by the La Patte Dorée team. Their profile is now approved for booking.`,
          "You can now choose a service and your preferred dates from your account.",
        ],
        rows: [{ label: "Approved pet", value: petName }],
        url: `${APP_URL}/booking`,
        urlNote: RESUME_LINK_NOTE.profileApproved.en,
      },
    }),
    html: bilingualEmailLayout({
      previewFr: `Le profil de ${petName} est validé : la réservation est ouverte.`,
      previewEn: `${petName}'s profile is approved: booking is now available.`,
      titleFr: "Vous pouvez maintenant réserver",
      titleEn: "You can now make a booking",
      subtitleFr: "",
      subtitleEn: "",
      accent: "#15803d",
      childrenFr: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Bonjour ${escapeHtml(userName)},
        </p>
        <p style="margin:16px 0 0; color:#344054; font-size:16px; line-height:1.7;">
          Le profil de ${escapeHtml(petName)} est validé.
        </p>
        <p style="margin:16px 0 0; color:#344054; font-size:16px; line-height:1.7;">
          La date de naissance de <strong>${escapeHtml(petName)}</strong> a été vérifiée par l'équipe La Patte Dorée.
        </p>
        <div style="margin:20px 0; padding:16px 18px; border-radius:10px; background:#ecfdf3; border:1px solid #a7f3d0;">
          <p style="margin:0; color:#166534; font-size:15px; line-height:1.7;">
            <strong>La réservation est désormais ouverte pour ${escapeHtml(petName)}.</strong> Vous pouvez choisir une prestation et vos dates dès maintenant.
          </p>
        </div>
        ${actionButton("Faire une réservation", `${APP_URL}/booking`, "#15803d")}
        ${linkNote(RESUME_LINK_NOTE.profileApproved.fr)}
      `,
      childrenEn: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Hello ${escapeHtml(userName)},
        </p>
        <p style="margin:16px 0 0; color:#344054; font-size:16px; line-height:1.7;">
          ${escapeHtml(petName)}'s profile has been approved.
        </p>
        <p style="margin:16px 0 0; color:#344054; font-size:16px; line-height:1.7;">
          <strong>${escapeHtml(petName)}</strong>'s date of birth has been verified by the La Patte Dorée team.
        </p>
        <div style="margin:20px 0; padding:16px 18px; border-radius:10px; background:#ecfdf3; border:1px solid #a7f3d0;">
          <p style="margin:0; color:#166534; font-size:15px; line-height:1.7;">
            <strong>Booking is now available for ${escapeHtml(petName)}.</strong> You can choose a service and your preferred dates now.
          </p>
        </div>
        ${actionButton("Make a booking", `${APP_URL}/booking`, "#15803d")}
        ${linkNote(RESUME_LINK_NOTE.profileApproved.en)}
      `,
    }),
    replyTo: SUPPORT_EMAIL,
  }, options?.idempotencyKey);
};

// E8, cas « demande en attente » : la date de naissance est vérifiée et une
// demande est en attente. Le bouton (T31) ouvre la page privée de suivi au lieu
// de /booking. dossierComplete faux (un autre animal reste à compléter) : seule la
// première phrase, sans dire que Mégane peut répondre. Sans demande en attente :
// sendPetBirthDateVerifiedEmail.
export const sendPetBirthDateVerifiedPendingRequestEmail = async (
  email: string,
  userName: string,
  petName: string,
  trackingUrl: string,
  options?: { idempotencyKey?: string; dossierComplete?: boolean }
) => {
  const dossierComplete = options?.dossierComplete ?? true;
  const titleFr = "Date de naissance vérifiée";
  const titleEn = "Date of birth verified";
  const greetingFr = `Bonjour ${userName},`;
  const greetingEn = `Hello ${userName},`;
  const sentenceFr = `La date de naissance ${deAnimal(petName)} est vérifiée.${dossierComplete ? " Votre dossier est complet : Mégane peut maintenant répondre à votre demande." : ""}`;
  const sentenceEn = `${petName}’s date of birth has been verified.${dossierComplete ? " Your file is complete: Mégane can now reply to your request." : ""}`;
  const paragraph = (text: string, first = false) =>
    `<p style="margin:${first ? "0" : "16px 0 0"}; color:#344054; font-size:16px; line-height:1.7;">${escapeHtml(text)}</p>`;
  await sendTransactionalEmail({
    from: EMAIL_FROM,
    to: email,
    subject: `${titleFr} / ${titleEn}`,
    text: bilingualPlainTextEmail({
      fr: { title: titleFr, greeting: greetingFr, body: [sentenceFr, `Suivre ma demande : ${trackingUrl}`] },
      en: { title: titleEn, greeting: greetingEn, body: [sentenceEn, `Follow my request: ${trackingUrl}`] },
    }),
    html: bilingualEmailLayout({
      previewFr: sentenceFr,
      previewEn: sentenceEn,
      titleFr,
      titleEn,
      subtitleFr: "",
      subtitleEn: "",
      accent: "#15803d",
      childrenFr: `${paragraph(greetingFr, true)}${paragraph(sentenceFr)}${actionButton("Suivre ma demande", trackingUrl, "#15803d")}`,
      childrenEn: `${paragraph(greetingEn, true)}${paragraph(sentenceEn)}${actionButton("Follow my request", trackingUrl, "#15803d")}`,
    }),
    replyTo: SUPPORT_EMAIL,
  }, options?.idempotencyKey);
};

// E9 : renvoi du lien privé de suivi (lot 2a). Textes FR et EN de la spec ;
// pas d'ES ni de DE, comme les autres e-mails (bilingues FR / EN).
export const sendTrackingLinkEmail = async (email: string, link: string, expiresAt: Date) => {
  const date = (locale: string) =>
    expiresAt.toLocaleDateString(locale, { day: "numeric", month: "long", year: "numeric", timeZone: "Europe/Paris" });
  const fr = (url: string) => `Voici le lien pour suivre votre demande : ${url}. Il reste valable jusqu’au ${date("fr-FR")}.`;
  const en = (url: string) => `Here is the link to follow your request: ${url}. It stays valid until ${date("en-GB")}.`;
  // Lien cliquable au milieu de la phrase.
  const marker = "\u0000";
  const paragraph = (sentence: (url: string) => string) => {
    const [before, after] = escapeHtml(sentence(marker)).split(marker);
    const anchor = `<a href="${escapeHtml(link)}" style="color:#9a3412; word-break:break-all;">${escapeHtml(link)}</a>`;
    return `<p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">${before}${anchor}${after}</p>`;
  };
  await sendTransactionalEmail({
    from: EMAIL_FROM,
    to: email,
    subject: "Votre lien de suivi / Your link to follow your request",
    text: [fr(link), "", "────────── ENGLISH ──────────", "", en(link)].join("\n"),
    html: bilingualEmailLayout({
      previewFr: "Votre lien de suivi",
      previewEn: "Your link to follow your request",
      titleFr: "Votre lien de suivi",
      titleEn: "Your link to follow your request",
      subtitleFr: "La Patte Dorée",
      subtitleEn: "La Patte Dorée",
      childrenFr: paragraph(fr),
      childrenEn: paragraph(en),
    }),
    replyTo: SUPPORT_EMAIL,
  });
};

export const sendEmailVerificationEmail = async (
  email: string,
  userName: string,
  verificationUrl: string,
  options?: { idempotencyKey?: string; returnKey?: string | null }
) => {
  const { fr: ratesFr, en: ratesEn } = getWelcomeRates();
  const resumeNote = options?.returnKey === "reservation" ? RESUME_LINK_NOTE.activation : null;

  await sendTransactionalEmail({
    from: EMAIL_FROM,
    to: email,
    subject: "Bienvenue : activez votre compte / Welcome: activate your account",
    text: bilingualPlainTextEmail({
      fr: {
        title: "Bienvenue chez La Patte Dorée",
        greeting: `Bonjour ${userName},`,
          body: [
            "Merci d'avoir créé votre compte. Pour commencer, confirmez votre adresse email.",
            `Lien d'activation : ${verificationUrl}`,
            ...(resumeNote ? [resumeNote.fr] : []),
            `La Patte Dorée propose de l'hébergement familial, de la garde à votre domicile, de la garderie de jour, des visites et des promenades dans le ${SERVICE_LOCATION}.`,
            "Comment ça marche : complétez le profil de votre animal, choisissez un service et vos dates, vérifiez le prix puis envoyez votre demande. Réponse en principe sous 48 h, une fois votre dossier complet. Votre carte n'est débitée qu'après acceptation.",
            "Votre animal doit être identifié, à jour de ses vaccins et son profil doit préciser ses besoins de santé, de comportement et d'alimentation.",
            "À savoir pour la garderie et l'hébergement : deux chats vivent avec nous. Si la cohabitation avec votre animal n'est pas sereine, ils restent dans un espace séparé.",
            "Fidélité : chaque euro dépensé rapporte 1 Patte.",
            "Tarifs de base (le total exact est toujours affiché avant la demande) :",
            "Ce lien est personnel, utilisable une seule fois et expire dans 24 heures. Si vous n'êtes pas à l'origine de cette inscription, ignorez cet email.",
          ],
          rows: ratesFr,
        },
        en: {
        title: "Welcome to La Patte Dorée",
        greeting: `Hello ${userName},`,
          body: [
            "Thank you for creating your account. To get started, please confirm your email address.",
            `Activation link: ${verificationUrl}`,
            ...(resumeNote ? [resumeNote.en] : []),
            `La Patte Dorée offers family boarding, pet sitting in your home, day care, home visits and dog walking in the ${SERVICE_LOCATION_EN}.`,
            "How it works: complete your pet's profile, choose a service and dates, review the price and submit your request. You will normally get a reply within 48 h, once your file is complete. Your card is charged only after acceptance.",
            "Your pet must be identified, have up-to-date vaccinations, and their profile must include health, behaviour and feeding information.",
            "For day care and boarding: two cats live with us. If they are not comfortable sharing the space with your pet, they are kept in a separate area.",
            "Loyalty: every euro spent earns 1 Paw point.",
            "Base rates (the exact total is always shown before you submit your request):",
            "This personal, single-use link expires in 24 hours. If you did not create this account, you can ignore this email.",
          ],
          rows: ratesEn,
        },
    }),
    html: bilingualEmailLayout({
      previewFr: "Bienvenue : confirmez votre adresse pour activer votre compte.",
      previewEn: "Welcome: confirm your email to activate your account.",
      titleFr: "Bienvenue : une dernière étape",
      titleEn: "Welcome: one last step",
      subtitleFr: `Bonjour ${userName}, merci d'avoir créé votre compte.`,
      subtitleEn: `Hello ${userName}, thank you for creating your account.`,
      childrenFr: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Confirmez votre adresse pour accéder à votre espace et préparer votre première garde.
        </p>
        ${actionButton("Confirmer mon adresse email", verificationUrl, "#b4470c")}
        ${resumeNote ? linkNote(resumeNote.fr) : ""}
        <div style="margin:24px 0 0; padding:16px 18px; border-radius:10px; background:#fff7ed; border:1px solid #fed7aa;">
          <p style="margin:0; color:#9a3412; font-size:15px; line-height:1.6;"><strong>Zone d'intervention et lieu de prise en charge</strong></p>
          <p style="margin:6px 0 0; color:#344054; font-size:15px; line-height:1.7;">Zone / adresse de prise en charge : ${escapeHtml(SERVICE_LOCATION)}. Les détails d'arrivée sont confirmés avec la réservation.</p>
        </div>
        <h3 style="margin:24px 0 10px; color:#171717; font-size:18px;">Réserver en 4 étapes</h3>
        <ol style="margin:0; padding-left:22px; color:#344054; font-size:15px; line-height:1.8;">
          <li>Ajoutez votre animal et complétez son profil.</li>
          <li>Choisissez la prestation et les dates.</li>
          <li>Vérifiez le tarif et enregistrez votre carte sans débit immédiat.</li>
          <li>Réponse en principe sous 48 h, une fois votre dossier complet. Le paiement est validé seulement si la garde est acceptée.</li>
        </ol>
        <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          Prévoyez son identification, ses vaccins à jour, ses informations de santé et de comportement, ses habitudes de repas et un contact d'urgence.
        </p>
        <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#f0f9ff; border:1px solid #bae6fd;">
          <p style="margin:0; color:#0c4a6e; font-size:15px; line-height:1.7;">
            <strong>Deux chats vivent avec nous.</strong> Pour la garderie et l'hébergement, si la cohabitation avec votre animal n'est pas sereine, ils restent dans un espace séparé.
          </p>
        </div>
        <h3 style="margin:24px 0 10px; color:#171717; font-size:18px;">Services et tarifs de base</h3>
        ${detailRows(ratesFr)}
        <p style="margin:0; color:#667085; font-size:13px; line-height:1.7;">Le total exact, avec les éventuels suppléments, est toujours affiché avant l'envoi de votre demande.</p>
        <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#ecfdf3; border:1px solid #a7f3d0;">
          <p style="margin:0; color:#166534; font-size:15px; line-height:1.7;">
            <strong>Fidélité :</strong> 1 € dépensé = 1 Patte.
          </p>
        </div>
        <p style="margin:20px 0 0; color:#667085; font-size:14px; line-height:1.7;">
          Ce lien est personnel, utilisable une seule fois et expire dans 24 heures. Si vous n'êtes pas à l'origine de cette inscription, vous pouvez ignorer cet email.
        </p>
      `,
      childrenEn: `
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">
          Confirm your address to open your account and prepare your first booking.
        </p>
        ${actionButton("Confirm my email address", verificationUrl, "#b4470c")}
        ${resumeNote ? linkNote(resumeNote.en) : ""}
        <div style="margin:24px 0 0; padding:16px 18px; border-radius:10px; background:#fff7ed; border:1px solid #fed7aa;">
          <p style="margin:0; color:#9a3412; font-size:15px; line-height:1.6;"><strong>Service area and drop-off location</strong></p>
          <p style="margin:6px 0 0; color:#344054; font-size:15px; line-height:1.7;">Service area / drop-off location: ${escapeHtml(SERVICE_LOCATION_EN)}. Arrival details are confirmed with your booking.</p>
        </div>
        <h3 style="margin:24px 0 10px; color:#171717; font-size:18px;">Book in 4 steps</h3>
        <ol style="margin:0; padding-left:22px; color:#344054; font-size:15px; line-height:1.8;">
          <li>Add your pet and complete their profile.</li>
          <li>Choose the service and dates.</li>
          <li>Review the price and register your card with no immediate charge.</li>
          <li>You will normally get a reply within 48 h, once your file is complete. Payment is confirmed only if the booking is accepted.</li>
        </ol>
        <p style="margin:20px 0 0; color:#344054; font-size:15px; line-height:1.7;">
          Please provide identification, up-to-date vaccinations, health and behaviour details, feeding instructions and an emergency contact.
        </p>
        <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#f0f9ff; border:1px solid #bae6fd;">
          <p style="margin:0; color:#0c4a6e; font-size:15px; line-height:1.7;">
            <strong>Two cats live with us.</strong> For day care and boarding, if they are not comfortable sharing the space with your pet, they are kept in a separate area.
          </p>
        </div>
        <h3 style="margin:24px 0 10px; color:#171717; font-size:18px;">Services and base rates</h3>
        ${detailRows(ratesEn, "en")}
        <p style="margin:0; color:#667085; font-size:13px; line-height:1.7;">The exact total, including any applicable extras, is always shown before you submit your request.</p>
        <div style="margin:20px 0 0; padding:16px 18px; border-radius:10px; background:#ecfdf3; border:1px solid #a7f3d0;">
          <p style="margin:0; color:#166534; font-size:15px; line-height:1.7;">
            <strong>Loyalty:</strong> 1\u00a0€ spent = 1 Paw point.
          </p>
        </div>
        <p style="margin:20px 0 0; color:#667085; font-size:14px; line-height:1.7;">
          This personal, single-use link expires in 24 hours. If you did not create this account, you can ignore this email.
        </p>
      `,
    }),
    replyTo: SUPPORT_EMAIL,
  }, options?.idempotencyKey);
};

export const sendPasswordResetEmail = async (
  email: string,
  userName: string,
  resetUrl: string
) => {
  try {
    await sendTransactionalEmail({
      from: EMAIL_FROM,
      to: email,
      subject: "Réinitialiser votre mot de passe / Reset your password",
      text: bilingualPlainTextEmail({
        fr: {
          title: "Réinitialisation de mot de passe",
          greeting: `Bonjour ${userName},`,
          body: [
            "Vous avez demandé un nouveau mot de passe.",
            `Lien de réinitialisation : ${resetUrl}`,
            "Ce lien expire dans une heure. Ignorez cet email si vous n'êtes pas à l'origine de la demande.",
          ],
        },
        en: {
          title: "Password reset",
          greeting: `Hello ${userName},`,
          body: [
            "You requested a new password.",
            `Reset link: ${resetUrl}`,
            "This link expires in one hour. If you did not request it, you can ignore this email.",
          ],
        },
      }),
      html: bilingualEmailLayout({
        previewFr: "Choisissez un nouveau mot de passe.",
        previewEn: "Choose a new password.",
        titleFr: "Réinitialiser votre mot de passe",
        titleEn: "Reset your password",
        subtitleFr: `Bonjour ${userName}, vous avez demandé un nouveau mot de passe.`,
        subtitleEn: `Hello ${userName}, you requested a new password.`,
        childrenFr: `
          ${actionButton("Choisir un nouveau mot de passe", resetUrl)}
          <p style="margin:20px 0 0; color:#667085; font-size:14px; line-height:1.7;">Ce lien expire dans une heure. Ignorez cet email si vous n'êtes pas à l'origine de la demande.</p>
        `,
        childrenEn: `
          ${actionButton("Choose a new password", resetUrl)}
          <p style="margin:20px 0 0; color:#667085; font-size:14px; line-height:1.7;">This link expires in one hour. If you did not request it, you can ignore this email.</p>
        `,
      }),
      replyTo: SUPPORT_EMAIL,
    });
  } catch (error) {
    console.error("Email de réinitialisation non envoyé:", error);
    throw error;
  }
};


// Texte brut vers HTML : les retours à la ligne passent en <br>, jamais par
// white-space (Gmail mobile et Outlook l'ignorent, d'où un texte en un bloc).
const multilineHtml = (text: string) => escapeHtml(text).replace(/\r?\n/g, "<br>");

// Numéros de téléphone d'un texte libre déjà échappé : jamais coupés en fin de ligne.
const noWrapPhonesHtml = (html: string) => html.replace(PHONE_NUMBER, (phone) => `<span style="white-space:nowrap;">${phone}</span>`);

const PHONE_NUMBER = /\+\d{2}(?: ?\d){9,10}|\b0\d(?: \d{2}){4}\b/g;
const NOTICE_TOKEN = /https?:\/\/[^\s<>"]+|[\w.+-]+@[\w-]+(?:\.[\w-]+)+|\+\d{2}(?: ?\d){9,10}|\b0\d(?: \d{2}){4}\b/g;

// Liens cliquables dans un texte brut ; le reste est échappé.
function linkifyHtml(text: string, urlLabel?: string) {
  let html = "";
  let last = 0;
  for (const match of text.matchAll(NOTICE_TOKEN)) {
    let token = match[0];
    const start = match.index ?? 0;
    const trailing = /^https?:/.test(token) ? token.match(/[.,;:!?)]+$/)?.[0] ?? "" : "";
    token = token.slice(0, token.length - trailing.length);
    const isUrl = /^https?:/.test(token);
    const isPhone = !isUrl && !token.includes("@");
    const href = isUrl ? token : isPhone ? `tel:${token.replace(/ /g, "")}` : `mailto:${token}`;
    html += multilineHtml(text.slice(last, start));
    html += `<a href="${escapeHtml(href)}" style="color:#9a3412; text-decoration:underline;${isUrl && !urlLabel ? " word-break:break-all;" : ""}${isPhone ? " white-space:nowrap;" : ""}">${escapeHtml(isUrl && urlLabel ? urlLabel : token)}</a>${escapeHtml(trailing)}`;
    last = start + match[0].length;
  }
  return html + multilineHtml(text.slice(last));
}

const NOTICE_ROW = /^([^:\n]{2,40}?) ?: (.+)$/;
const NOTICE_SEPARATOR = /^─{3,} ENGLISH ─{3,}$/m;
const NOTICE_TITLE_EN: Record<string, string> = {
  "Rappel : votre réservation de demain": "Reminder: your booking tomorrow",
  "Rappel : récupération de votre animal demain": "Reminder: pick up your pet tomorrow",
  "Annulation pour non-présentation": "Cancellation for non-attendance",
};

// Un bloc « Libellé : valeur » sur plusieurs lignes devient un encadré de détails ;
// une ligne « Texte : https://... » devient un bouton ; le reste, des paragraphes.
// Partie anglaise du rappel : bouton et lien d'itinéraire repris de la partie
// française (HTML seulement, le texte brut ne change pas).
type NoticeExtras = { dashboardUrl?: string; directionsUrl?: string };

function noticeSectionHtml(section: string, locale: "fr" | "en", accent: string, extras: NoticeExtras = {}) {
  const blocks = section.split(/\n\s*\n/).map((block) => block.trim()).filter(Boolean);
  return blocks.map((block, index) => {
    const lines = block.split(/\r?\n/);
    const rows = lines.map((line) => line.match(NOTICE_ROW));
    const rowCount = rows.filter(Boolean).length;
    if (lines.length >= 3 && rowCount >= 3 && rowCount * 2 >= lines.length) {
      const directions = locale === "fr" ? "Ouvrir l’itinéraire" : "Open directions";
      return `
        <div style="margin:20px 0; padding:16px 18px; border:1px solid #eadfce; border-radius:10px; background:#fffdf9;">
          ${lines.map((line, i) => {
            const row = rows[i];
            const style = `margin:${i === 0 ? "0" : "10px"} 0 0; color:#202124; font-size:15px; line-height:1.5;`;
            const directionsRow = extras.directionsUrl && row?.[1] === "Service address"
              ? `<p style="margin:10px 0 0; color:#202124; font-size:15px; line-height:1.5;"><strong>Directions:</strong> ${linkifyHtml(extras.directionsUrl, directions)}</p>`
              : "";
            return (row
              ? `<p style="${style}"><strong>${escapeHtml(row[1])}${rowColon(locale)}</strong> ${linkifyHtml(row[2], directions)}</p>`
              : `<p style="margin:10px 0 0; color:#5f6b76; font-size:14px; line-height:1.5;">${linkifyHtml(line)}</p>`) + directionsRow;
          }).join("")}
        </div>
      `;
    }
    const button = lines.length === 1 ? block.match(/^([^:]{3,60}?) ?: (https?:\/\/\S+)$/) : null;
    if (button) return actionButton(button[1], button[2], accent);
    return `<p style="margin:${index === 0 ? "0" : "16px"} 0 0; color:#344054; font-size:15px; line-height:1.7;">${linkifyHtml(block)}</p>`;
  }).join("") + (extras.dashboardUrl ? actionButton("View my booking", extras.dashboardUrl, accent) : "");
}

// Seul le rappel porte un lien vers la réservation ; l'annulation pour
// non-présentation n'a ni bouton ni lien d'itinéraire en anglais.
function reminderExtras(fr: string): NoticeExtras {
  const dashboardUrl = fr.match(/^[^:\n]{3,60}? ?: (https?:\/\/\S+\/dashboard)$/m)?.[1];
  if (!dashboardUrl) return {};
  return { dashboardUrl, directionsUrl: fr.match(/^Itinéraire ?: (https?:\/\/\S+)$/m)?.[1] };
}

export function buildBookingNoticeEmail(notice: { subject: string; text: string }) {
  const [fr, ...rest] = notice.text.split(NOTICE_SEPARATOR);
  const en = rest.join("");
  const accent = "#171717";
  if (!en.trim()) {
    return emailLayout({ preview: notice.subject, title: notice.subject, subtitle: "MM Services · La Patte Dorée", children: noticeSectionHtml(fr, "fr", accent) });
  }
  return bilingualEmailLayout({
    previewFr: notice.subject,
    previewEn: NOTICE_TITLE_EN[notice.subject] || "English version",
    titleFr: notice.subject,
    titleEn: NOTICE_TITLE_EN[notice.subject] || "English version",
    subtitleFr: "MM Services · La Patte Dorée",
    subtitleEn: "",
    childrenFr: noticeSectionHtml(fr, "fr", accent),
    childrenEn: noticeSectionHtml(en, "en", accent, reminderExtras(fr)),
  });
}

export async function sendBookingNoticeEmail(notice: { id: string; to: string; subject: string; text: string }) {
  return sendTransactionalEmail({
    from: EMAIL_FROM, to: notice.to, replyTo: SUPPORT_EMAIL,
    subject: notice.subject, text: notice.text,
    html: buildBookingNoticeEmail(notice),
  }, notice.id);
}


export function buildGoogleReviewEmail(userName: string, petName: string) {
  const titleFr = "Merci pour votre confiance 🐾";
  const titleEn = "Thank you for trusting me 🐾";
  const fr = [
    `J’espère que vous avez apprécié votre expérience avec La Patte Dorée et que la garde de ${petName || "votre compagnon"} s’est bien passée.`,
    "Merci de m’avoir confié votre compagnon ! Si vous avez quelques minutes, votre retour sur Google me ferait très plaisir. Il m’aide à améliorer mes services et permet à d’autres propriétaires de découvrir La Patte Dorée.",
  ];
  const en = [
    `I hope you enjoyed your experience with La Patte Dorée and that ${petName || "your pet"} had a lovely time in my care.`,
    "Thank you for trusting me with your pet! If you have a few minutes, I would really appreciate hearing about your experience on Google. Your feedback helps me improve my services and helps other pet owners discover La Patte Dorée.",
  ];
  const signFr = "Au plaisir de vous retrouver, vous et votre compagnon !";
  const signEn = "I look forward to seeing you and your pet again!";
  const paragraphs = (lines: string[]) => lines.map(line => `<p style="margin:16px 0;color:#344054;font-size:16px;line-height:1.7;">${escapeHtml(line)}</p>`).join("");
  return {
    subject: "Merci pour votre confiance / Thank you for trusting me 🐾",
    text: bilingualPlainTextEmail({
      fr: { title: titleFr, greeting: `Bonjour ${userName},`, body: [...fr, `Partager mon expérience sur Google : ${GOOGLE_REVIEW_URL}`, signFr, "Mégane · La Patte Dorée 🐾"] },
      en: { title: titleEn, greeting: `Hello ${userName},`, body: [...en, `Share my experience on Google: ${GOOGLE_REVIEW_URL}`, signEn, "Mégane · La Patte Dorée 🐾"] },
    }),
    html: bilingualEmailLayout({
      previewFr: "Votre retour compte beaucoup pour moi.", previewEn: "Your feedback means a lot to me.",
      titleFr, titleEn, subtitleFr: `Bonjour ${userName},`, subtitleEn: `Hello ${userName},`, accent: "#b7791f",
      childrenFr: paragraphs(fr) + actionButton("Partager mon expérience sur Google", GOOGLE_REVIEW_URL, "#92400e") + paragraphs([signFr, "Mégane · La Patte Dorée 🐾"]),
      childrenEn: paragraphs(en) + actionButton("Share my experience on Google", GOOGLE_REVIEW_URL, "#92400e") + paragraphs([signEn, "Mégane · La Patte Dorée 🐾"]),
    }),
  };
}

export async function sendGoogleReviewEmail(email: string, userName: string, petName: string, idempotencyKey: string) {
  return sendTransactionalEmail({ from: EMAIL_FROM, to: email, replyTo: SUPPORT_EMAIL, ...buildGoogleReviewEmail(userName, petName) }, idempotencyKey);
}

// ---------------------------------------------------------------------------
// Plan acompte + solde (spec 07) : e-mails trilingues FR / EN / ES
// ---------------------------------------------------------------------------

const PLAN_GREETING: Record<PlanEmailLocale, (name: string) => string> = {
  fr: (name) => `Bonjour ${name},`,
  en: (name) => `Hello ${name},`,
  es: (name) => `Hola ${name}:`,
};
const PLAN_SUPPORT_LINE: Record<PlanEmailLocale, string> = {
  fr: `Pour toute question, répondez à cet email ou écrivez à ${SUPPORT_EMAIL}.`,
  en: `If you have any questions, reply to this email or write to ${SUPPORT_EMAIL}.`,
  es: `Si tiene alguna pregunta, responda a este correo o escriba a ${SUPPORT_EMAIL}.`,
};
const PLAN_SECTION_HEADER: Record<PlanEmailLocale, string> = { fr: "", en: "ENGLISH", es: "ESPAÑOL" };

const firstSentence = (text: string) => text.split(/(?<=[.!?])\s+/)[0];

export function buildPaymentPlanEmail({
  subject,
  userName,
  sections,
  url,
  accent = "#15803d",
  german,
  photoPack = null,
}: {
  subject: string;
  userName: string;
  sections: Record<PlanEmailLocale, PlanEmailSection>;
  url: string;
  accent?: string;
  // Texte allemand complet, au début de la partie anglaise.
  german?: Pick<PlanEmailSection, "title" | "paragraphs" | "buttonLabel">;
  photoPack?: PhotoPackEmailOffer | null;
}) {
  const photoPackUrl = photoPack ? `${APP_URL}${photoPack.path}` : "";
  const germanLines = german ? [german.title, `Guten Tag ${userName},`, ...german.paragraphs] : [];

  const text = PAYMENT_PLAN_LOCALES.map((locale) => {
    const section = sections[locale];
    return [
      ...(PLAN_SECTION_HEADER[locale] ? [`────────── ${PLAN_SECTION_HEADER[locale]} ──────────`, ""] : ["La Patte Dorée"]),
      ...(locale === "en" && !german ? [GERMAN_POINTER, ""] : []),
      ...(locale === "en" && german ? [...germanLines.flatMap((line) => [line, ""]), `${german.buttonLabel}: ${url}`, "", "──────────", ""] : []),
      section.title,
      "",
      PLAN_GREETING[locale](userName),
      ...(section.subtitle ? ["", section.subtitle] : []),
      ...section.paragraphs.flatMap((line) => ["", line]),
      ...(section.rows.length > 0 ? ["", ...section.rows.map((row) => `${row.label}${rowColon(locale)} ${row.value}`)] : []),
      "",
      `${section.buttonLabel}${rowColon(locale)} ${url}`,
      ...(photoPack ? photoPackEmailText(photoPack[locale], photoPackUrl) : []),
      "",
      PLAN_SUPPORT_LINE[locale],
    ].join("\n");
  }).join("\n\n");

  const germanHtml = german ? `
    <div lang="de" style="margin:0 0 32px; padding:0 0 32px; border-bottom:2px solid #eadfce;">
      <h2 style="margin:0 0 16px; color:#171717; font-size:22px; line-height:1.3;">${escapeHtml(german.title)}</h2>
      ${germanLines.slice(1).map((line) => `<p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(line)}</p>`).join("")}
      ${actionButton(german.buttonLabel, url, accent)}
    </div>
  ` : "";

  const sectionHtml = (locale: PlanEmailLocale) => {
    const section = sections[locale];
    const heading = locale === "fr" ? "" : `
      <h2 style="margin:0${section.subtitle ? "" : " 0 16px"}; color:#171717; font-size:22px; line-height:1.3;">${escapeHtml(section.title)}</h2>
      ${section.subtitle ? `<p style="margin:10px 0 22px; color:#5f6b76; font-size:16px; line-height:1.6;">${escapeHtml(section.subtitle)}</p>` : ""}
    `;
    return `
      <section lang="${locale}">
        ${locale === "en" && !german ? germanPointerHtml : ""}
        ${locale === "en" && german ? germanHtml : ""}
        ${heading}
        <p style="margin:0; color:#344054; font-size:16px; line-height:1.7;">${escapeHtml(PLAN_GREETING[locale](userName))}</p>
        ${section.rows.length > 0 ? detailRows(section.rows, locale) : ""}
        ${section.paragraphs.map((line) => `<p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(line)}</p>`).join("")}
        ${actionButton(section.buttonLabel, url, accent)}${photoPack ? photoPackEmailHtml(photoPack[locale], photoPackUrl) : ""}
      </section>
    `;
  };

  const html = emailLayout({
    // Aperçu : la première phrase du texte, pas l'objet de l'e-mail.
    preview: firstSentence(sections.fr.subtitle || sections.fr.paragraphs[0] || sections.fr.title),
    title: sections.fr.title,
    subtitle: sections.fr.subtitle ? `${sections.fr.subtitle} · English and Spanish below` : "English and Spanish below",
    accent,
    bilingualFooter: true,
    children: PAYMENT_PLAN_LOCALES.map(sectionHtml).join(`<div style="margin:32px 0; border-top:2px solid #eadfce;"></div>`),
  });

  return {
    subject,
    text: `${text}\n\nLa Patte Dorée · activité de ${LEGAL_INFORMATION.commercialName}, EI · SIREN ${LEGAL_INFORMATION.siren}`,
    html,
  };
}

// Pack photos : un seul bouton, vers la réservation. Le lien de téléchargement
// n'est jamais reçu ici (voir photo-pack-emails.ts).
export const buildPhotoPackEmail = (
  content: ReturnType<typeof buildPhotoPackEmailContent>,
  userName: string,
  url: string
) => buildPaymentPlanEmail({ ...content, userName, url, accent: "#9a3412" });

export const sendPhotoPackEmail = async (
  email: string,
  userName: string,
  content: ReturnType<typeof buildPhotoPackEmailContent>,
  path: string,
  options?: { idempotencyKey?: string }
) => sendTransactionalEmail({
  from: EMAIL_FROM,
  to: email,
  replyTo: SUPPORT_EMAIL,
  ...buildPhotoPackEmail(content, userName, `${APP_URL}${path}`),
}, options?.idempotencyKey);

// Pack photos : alerte à l'équipe, sans adresse du client ni lien.
export const sendPhotoPackTeamAlertEmail = async (
  details: { bookingId: string; petName: string; title: string; lines: string[] },
  options?: { idempotencyKey?: string }
) => {
  const url = `${APP_URL}/admin/bookings`;
  const rows = [
    { label: "Réservation", value: `#${details.bookingId.slice(-8).toUpperCase()}` },
    { label: "Animal", value: details.petName },
  ];
  return sendTransactionalEmail({
    from: EMAIL_FROM,
    to: ADMIN_EMAIL,
    replyTo: SUPPORT_EMAIL,
    subject: `${details.title} - ${details.petName}`,
    text: plainTextEmail({ title: details.title, greeting: "Bonjour,", body: details.lines, rows, url }),
    html: emailLayout({
      preview: details.lines[0] ?? details.title,
      title: details.title,
      subtitle: "",
      accent: "#9a3412",
      children: `
        ${details.lines.map((line) => `<p style="margin:0 0 14px; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(line)}</p>`).join("")}
        ${detailRows(rows)}
        ${actionButton("Ouvrir les réservations", url, "#9a3412")}
      `,
    }),
  }, options?.idempotencyKey);
};

// Fond des boutons de E6 et E7 : blanc dessus >= 4,5:1 (le #c66a2d du site donne environ 3,8:1).
const PLAN_NOTICE_ACCENT = "#b4470c";

const planSections = <T,>(build: (input: T, locale: PlanEmailLocale) => PlanEmailSection, input: T) =>
  Object.fromEntries(PAYMENT_PLAN_LOCALES.map((locale) => [locale, build(input, locale)])) as Record<PlanEmailLocale, PlanEmailSection>;

// Confirmation d'une réservation en plan acompte + solde, avec le calendrier.
export const sendBookingDepositConfirmationEmail = async (
  email: string,
  userName: string,
  schedule: DepositConfirmationSchedule,
  options?: { idempotencyKey?: string; photoPack?: PhotoPackEmailOffer | null }
) => sendTransactionalEmail({
  from: EMAIL_FROM,
  to: email,
  replyTo: SUPPORT_EMAIL,
  ...buildPaymentPlanEmail({
    subject: DEPOSIT_CONFIRMATION_SUBJECT,
    userName,
    sections: planSections(getDepositConfirmationSection, schedule),
    url: `${APP_URL}/dashboard`,
    photoPack: options?.photoPack,
  }),
}, options?.idempotencyKey);

// Demande dont l'autorisation bancaire a expiré avant acceptation (rien n'est débité).
// dossierComplete : le dossier était complet, Mégane n'avait pas encore répondu.
export const sendBookingAuthorizationExpiredEmail = async (
  email: string,
  userName: string,
  petName: string,
  options?: { idempotencyKey?: string; dossierComplete?: boolean }
) => sendTransactionalEmail({
  from: EMAIL_FROM,
  to: email,
  replyTo: SUPPORT_EMAIL,
  ...buildPaymentPlanEmail({
    subject: AUTHORIZATION_EXPIRED_SUBJECT,
    userName,
    sections: planSections(getAuthorizationExpiredSection, { petName, dossierComplete: options?.dossierComplete ?? false }),
    url: `${APP_URL}/booking`,
    accent: PLAN_NOTICE_ACCENT,
  }),
}, options?.idempotencyKey);

// E6 : relance du client dont le dossier n'est pas complet quand la réservation
// de la carte se termine bientôt. Le bouton ouvre la fiche de l'animal à
// compléter (même route que « Compléter le dossier » de la page de suivi).
export const sendBookingAuthorizationReminderEmail = async (
  email: string,
  userName: string,
  input: AuthorizationReminderInput,
  options?: { idempotencyKey?: string }
) => sendTransactionalEmail({
  from: EMAIL_FROM,
  to: email,
  replyTo: SUPPORT_EMAIL,
  ...buildPaymentPlanEmail({
    subject: AUTHORIZATION_REMINDER_SUBJECT,
    userName,
    sections: planSections(getAuthorizationReminderSection, input),
    url: input.missing[0] ? `${APP_URL}/pets/${encodeURIComponent(input.missing[0].petId)}/edit` : `${APP_URL}/pets`,
    accent: PLAN_NOTICE_ACCENT,
  }),
}, options?.idempotencyKey);

// « Rex et Mina », « Rex, Mina et Luna » / « Rex and Mina », « Rex, Mina and Luna ».
const joinNames = (names: string[], locale: "fr" | "en") => {
  const and = locale === "fr" ? "et" : "and";
  return names.length > 1 ? `${names.slice(0, -1).join(", ")} ${and} ${names[names.length - 1]}` : names[0] ?? "";
};

// E4 : le dossier d'une demande en attente vient d'être complété (équipe, FR / EN).
export const sendDossierCompleteAdminEmail = async (
  details: {
    bookingId: string;
    clientName: string;
    clientEmail: string;
    petNames: string[];
    startDate: Date;
    endDate: Date;
  },
  options?: { idempotencyKey?: string }
) => {
  const petFr = joinNames(details.petNames, "fr");
  const petEn = joinNames(details.petNames, "en");
  const day = (date: Date, locale: "fr" | "en") => formatShortDateWithYear(date.toISOString().slice(0, 10), locale);
  const sentence = {
    fr: `Le dossier ${deAnimal(petFr)} est complet. Vous pouvez répondre à la demande du ${day(details.startDate, "fr")} au ${day(details.endDate, "fr")}.`,
    en: `${petEn}’s file is complete. You can reply to the request for ${day(details.startDate, "en")} to ${day(details.endDate, "en")}.`,
  };
  const card = {
    fr: "Carte réservée environ 7 jours à partir de la demande.",
    en: "Card authorisation lasts about 7 days from the request.",
  };
  const titleFr = `Dossier complet : ${details.clientName}, ${petFr}`;
  const titleEn = `File complete: ${details.clientName}, ${petEn}`;
  const url = `${APP_URL}/admin/bookings`;
  const paragraph = (text: string, first = false) =>
    `<p style="margin:${first ? "0" : "16px 0 0"}; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(text)}</p>`;
  await sendTransactionalEmail({
    from: EMAIL_FROM,
    to: ADMIN_EMAIL,
    replyTo: details.clientEmail,
    subject: `${titleFr} / ${titleEn}`,
    text: bilingualPlainTextEmail({
      fr: { title: titleFr, greeting: "Bonjour,", body: [sentence.fr, card.fr, `Traiter la demande : ${url}`] },
      en: { title: titleEn, greeting: "Hello,", body: [sentence.en, card.en, `Review the request: ${url}`] },
    }),
    html: bilingualEmailLayout({
      previewFr: sentence.fr,
      previewEn: sentence.en,
      titleFr,
      titleEn,
      subtitleFr: "",
      subtitleEn: "",
      accent: "#15803d",
      childrenFr: `${paragraph(sentence.fr, true)}${paragraph(card.fr)}${actionButton("Traiter la demande", url, "#15803d")}`,
      childrenEn: `${paragraph(sentence.en, true)}${paragraph(card.en)}${actionButton("Review the request", url, "#15803d")}`,
    }),
  }, options?.idempotencyKey);
};

export type AuthorizationAlertDetails = {
  bookingId: string;
  petName: string;
  userName: string;
  userEmail: string;
  startDate: string;
  endDate: string;
  authorizedAmount: number;
  serviceLabel?: string;
  expiresAt?: string;
  clientNotified?: boolean;
};

// Alerte équipe : autorisation expirée (demande passée en « Demande expirée »)
// ou sur le point d'expirer (dernier moment pour accepter ou refuser).
export const sendBookingAuthorizationAlertAdminEmail = async (
  kind: "EXPIRED" | "EXPIRING",
  details: AuthorizationAlertDetails,
  options?: { idempotencyKey?: string }
) => {
  const reference = `#${details.bookingId.slice(-8).toUpperCase()}`;
  const rows = [
    { label: "Réservation", value: reference },
    { label: "Client", value: `${details.userName} (${details.userEmail})` },
    { label: "Animal", value: details.petName },
    ...(details.serviceLabel ? [{ label: "Prestation", value: details.serviceLabel }] : []),
    { label: "Début", value: details.startDate },
    { label: "Fin", value: details.endDate },
    { label: "Montant autorisé", value: `${formatCurrency(details.authorizedAmount)} €` },
    ...(details.expiresAt ? [{ label: "Expiration de l'autorisation", value: details.expiresAt }] : []),
  ];
  const title = kind === "EXPIRED" ? "Autorisation bancaire expirée" : "Autorisation bancaire bientôt expirée";
  const body = kind === "EXPIRED"
    ? [
        `L'autorisation de la demande ${reference} a expiré avant acceptation : la demande est passée en « Demande expirée » et ne peut plus être acceptée.`,
        details.clientNotified
          ? "Le client a été prévenu par email et invité à refaire une demande."
          : "Le client n'a pas été prévenu automatiquement (demande ancienne ou date passée).",
      ]
    : [
        `L'autorisation de la demande ${reference} expire bientôt. Acceptez ou refusez la demande avant son expiration, sinon elle passera en « Demande expirée ».`,
      ];

  return sendTransactionalEmail({
    from: EMAIL_FROM,
    to: ADMIN_EMAIL,
    replyTo: details.userEmail,
    subject: `${title} - ${details.userName} - ${details.petName}`,
    text: plainTextEmail({ title, greeting: "Bonjour,", body, rows, url: `${APP_URL}/admin/bookings` }),
    html: emailLayout({
      preview: body[0],
      title,
      subtitle: body[0],
      accent: kind === "EXPIRED" ? "#b42318" : "#c66a2d",
      children: `
        ${detailRows(rows)}
        ${body.slice(1).map((line) => `<p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(line)}</p>`).join("")}
        ${actionButton("Ouvrir les réservations", `${APP_URL}/admin/bookings`)}
      `,
    }),
  }, options?.idempotencyKey);
};

// Solde du plan acompte (lot 5) : rappel J-14, échec avec lien de reprise,
// relances J-5 / J-3, solde réglé, annulation pour défaut de paiement.
// Le lien de reprise mène à une page authentifiée qui crée une session
// Checkout fraîche à la demande (jamais de lien Checkout dans l'e-mail).
export const getBalancePaymentUrl = (bookingId: string) => `${APP_URL}/dashboard/bookings/${bookingId}/pay`;

export const sendBookingBalanceEmail = async (
  kind: BalanceEmailKind,
  email: string,
  userName: string,
  input: BalanceEmailInput & { bookingId: string },
  options?: { idempotencyKey?: string }
) => sendTransactionalEmail({
  from: EMAIL_FROM,
  to: email,
  replyTo: SUPPORT_EMAIL,
  ...buildPaymentPlanEmail({
    subject: BALANCE_EMAIL_SUBJECTS[kind],
    userName,
    sections: planSections((value: BalanceEmailInput, locale) => getBalanceEmailSection(kind, value, locale), input),
    url: kind === "FAILED" || kind === "REMINDER" ? getBalancePaymentUrl(input.bookingId) : `${APP_URL}/dashboard`,
    accent: kind === "PAID" || kind === "NOTICE" ? "#15803d" : kind === "DEFAULT_CANCELLED" ? "#b42318" : "#c66a2d",
  }),
}, options?.idempotencyKey);

export type BalanceAlertKind = "REMINDER" | "DEFAULT_CANCELLED" | "ANOMALY";

export type BalanceAlertDetails = {
  bookingId: string;
  petName: string;
  userName: string;
  userEmail: string;
  startDate: string;
  amount: number;
  attempts: number;
  lastErrorCode?: string | null;
  deadline: string;
  // Étape de relance (J-5, J-3) ou description de l'anomalie.
  note?: string;
};

// Alerte équipe sur le solde : impayé à J-5 / J-3, annulation automatique à J-2,
// ou anomalie à traiter à la main (aucun remboursement automatique).
export const sendBookingBalanceAlertAdminEmail = async (
  kind: BalanceAlertKind,
  details: BalanceAlertDetails,
  options?: { idempotencyKey?: string }
) => {
  const reference = `#${details.bookingId.slice(-8).toUpperCase()}`;
  const rows = [
    { label: "Réservation", value: reference },
    { label: "Client", value: `${details.userName} (${details.userEmail})` },
    { label: "Animal", value: details.petName },
    { label: "Début", value: details.startDate },
    { label: "Solde", value: `${formatCurrency(details.amount)} €` },
    { label: "Tentatives", value: String(details.attempts) },
    ...(details.lastErrorCode ? [{ label: "Dernière erreur Stripe", value: details.lastErrorCode }] : []),
    { label: "Limite de paiement", value: details.deadline },
  ];
  const titles: Record<BalanceAlertKind, string> = {
    REMINDER: "Solde impayé",
    DEFAULT_CANCELLED: "Réservation annulée : solde impayé",
    ANOMALY: "Anomalie sur le solde",
  };
  const bodies: Record<BalanceAlertKind, string[]> = {
    REMINDER: [
      `Le solde de la réservation ${reference} n'est toujours pas réglé${details.note ? ` (${details.note})` : ""}. Le client a reçu une relance avec le lien de paiement.`,
      "Sans paiement à la limite, la réservation sera annulée automatiquement et l'acompte conservé. Contactez le client si besoin.",
    ],
    DEFAULT_CANCELLED: [
      `Le solde de la réservation ${reference} n'a pas été réglé à la limite : la réservation est annulée automatiquement, l'acompte est conservé et le créneau est libéré.`,
      "Le client a été prévenu par e-mail.",
    ],
    ANOMALY: [
      `Anomalie sur le solde de la réservation ${reference} : ${details.note || "à vérifier"}.`,
      "Aucun remboursement automatique n'a été fait : vérifiez dans Stripe et remboursez à la main si nécessaire.",
    ],
  };
  const title = titles[kind];
  const body = bodies[kind];

  return sendTransactionalEmail({
    from: EMAIL_FROM,
    to: ADMIN_EMAIL,
    replyTo: details.userEmail,
    subject: `${title} - ${details.userName} - ${details.petName}`,
    text: plainTextEmail({ title, greeting: "Bonjour,", body, rows, url: `${APP_URL}/admin/bookings` }),
    html: emailLayout({
      preview: body[0],
      title,
      subtitle: body[0],
      accent: kind === "REMINDER" ? "#c66a2d" : "#b42318",
      children: `
        ${detailRows(rows)}
        ${body.slice(1).map((line) => `<p style="margin:16px 0 0; color:#344054; font-size:15px; line-height:1.7;">${escapeHtml(line)}</p>`).join("")}
        ${actionButton("Ouvrir les réservations", `${APP_URL}/admin/bookings`)}
      `,
    }),
  }, options?.idempotencyKey);
};

// --- Garderie : horaires modifiés par l'équipe, prix inchangé (maquette G4) ---
// E-mail d'information sans bouton de paiement : rien n'est à payer ni à
// accepter. Pas de langue enregistrée pour le client : français, anglais (avec
// la ligne allemande habituelle) et espagnol, dans cet ordre.

export type DayCareHoursChangedEmailInput = {
  clientName: string;
  petName: string;
  // AAAA-MM-JJ, première et dernière journée.
  startDate: string;
  endDate: string;
  before: { startTime: string; endTime: string; total: number };
  after: { startTime: string; endTime: string; total: number };
  note?: string | null;
};

type HoursEmailLocale = "fr" | "en" | "es";

const HOURS_EMAIL_DATE_LOCALES: Record<HoursEmailLocale, string> = { fr: "fr-FR", en: "en-GB", es: "es-ES" };
const SITTER_FIRST_NAME = LEGAL_INFORMATION.ownerName.split(" ")[0];
const PUBLIC_CITY = "Bussy-Saint-Georges (77)";
// « +33 7 64 46 12 70 » : groupé comme le numéro français, pour l'étranger.
const PHONE_INTERNATIONAL = LEGAL_INFORMATION.phoneE164.replace(/^\+33(\d)(\d{2})(\d{2})(\d{2})(\d{2})$/, "+33 $1 $2 $3 $4 $5");

type HoursEmailDates = { startDate: string; endDate: string };
type HoursEmailSlot = { startTime: string; endTime: string; total: number };

// Formats partagés par les e-mails d'horaires (jours, heures, prix, créneau).
function hoursEmailFormat(locale: HoursEmailLocale, input: HoursEmailDates) {
  const day = (dateKey: string) => new Date(`${dateKey}T12:00:00Z`).toLocaleDateString(HOURS_EMAIL_DATE_LOCALES[locale], {
    weekday: "long", day: "numeric", month: "long", timeZone: "UTC",
  });
  const days = input.startDate === input.endDate
    ? day(input.startDate)
    : locale === "fr" ? `du ${day(input.startDate)} au ${day(input.endDate)}`
      : locale === "en" ? `from ${day(input.startDate)} to ${day(input.endDate)}`
        : `del ${day(input.startDate)} al ${day(input.endDate)}`;
  const clock = (time: string) => formatClockTime(time, locale);
  const price = (value: number) => formatBookingAmount(value, locale);
  const slot = (value: HoursEmailSlot) => locale === "fr"
    ? `${clock(value.startTime)} à ${clock(value.endTime)} · ${price(value.total)}`
    : locale === "en"
      ? `${clock(value.startTime)} to ${clock(value.endTime)} · ${price(value.total)}`
      : `de ${clock(value.startTime)} a ${clock(value.endTime)} · ${price(value.total)}`;
  const on = input.startDate === input.endDate
    ? locale === "fr" ? "le " : locale === "en" ? " on " : " el "
    : locale === "fr" ? "" : " ";
  const phone = locale === "fr" ? LEGAL_INFORMATION.phone : PHONE_INTERNATIONAL;
  return { day, days, clock, price, slot, on, phone };
}

// Phrase de contact, le numéro en lien d'appel.
const hoursEmailContactHtml = (text: { contact: string; phone: string }) => escapeHtml(text.contact).replace(
  escapeHtml(text.phone),
  `<a href="tel:${LEGAL_INFORMATION.phoneE164}" style="color:#9a3412; font-weight:700; white-space:nowrap;">${escapeHtml(text.phone)}</a>`
);

function hoursEmailText(locale: HoursEmailLocale, input: DayCareHoursChangedEmailInput) {
  const { days, slot, phone } = hoursEmailFormat(locale, input);
  const sitter = SITTER_FIRST_NAME;
  if (locale === "fr") {
    return {
      subject: `Horaires modifiés : garde de ${input.petName}, ${days}`,
      greeting: `Bonjour ${input.clientName},`,
      lead: `${sitter} a modifié les horaires de la garde de ${input.petName}, ${input.startDate === input.endDate ? "le " : ""}${days}.`,
      beforeLabel: "Avant", nowLabel: "Maintenant", before: slot(input.before), now: slot(input.after),
      gapLabel: "Écart", gap: "0\u00a0€, prix inchangé", colon: " : ", quote: (text: string) => `« ${text} »`,
      noteLabel: `Mot de ${sitter}`,
      rule: "Vous n’avez rien à payer. Si ces horaires ne vous conviennent pas, répondez à ce message.",
      phone, contact: `Une question ? Répondez à ce message ou appelez ${sitter} au ${phone}.`,
      mention: `La Patte Dorée, ${PUBLIC_CITY}. Service indépendant, non affilié à Disneyland Paris.`,
    };
  }
  if (locale === "en") {
    return {
      subject: `New times for ${input.petName}'s day care`,
      greeting: `Hello ${input.clientName},`,
      lead: `${sitter} has changed the times of ${input.petName}'s day care${input.startDate === input.endDate ? " on " : " "}${days}.`,
      beforeLabel: "Before", nowLabel: "Now", before: slot(input.before), now: slot(input.after),
      gapLabel: "Difference", gap: "0\u00a0€, price unchanged", colon: ": ", quote: (text: string) => `“${text}”`,
      noteLabel: `Note from ${sitter}`,
      rule: "There is nothing to pay. If these times do not suit you, reply to this message.",
      phone, contact: `Questions? Reply to this message or call ${sitter} on ${phone}.`,
      mention: `La Patte Dorée, ${PUBLIC_CITY}. Independent service, not affiliated with Disneyland Paris.`,
    };
  }
  return {
    subject: `Nuevo horario para la guardería de ${input.petName}`,
    greeting: `Hola ${input.clientName}:`,
    lead: `${sitter} ha cambiado el horario de la guardería de ${input.petName}${input.startDate === input.endDate ? " el " : " "}${days}.`,
    beforeLabel: "Antes", nowLabel: "Ahora", before: slot(input.before), now: slot(input.after),
    gapLabel: "Diferencia", gap: "0\u00a0€, precio sin cambios", colon: ": ", quote: (text: string) => `«${text}»`,
    noteLabel: `Mensaje de ${sitter}`,
    rule: "No tiene nada que pagar. Si este horario no le conviene, responda a este mensaje.",
    phone, contact: `¿Alguna pregunta? Responda a este mensaje o llame a ${sitter} al ${phone}.`,
    mention: `La Patte Dorée, ${PUBLIC_CITY}. Servicio independiente, no afiliado a Disneyland Paris.`,
  };
}

function hoursEmailSectionHtml(text: ReturnType<typeof hoursEmailText>, note?: string | null) {
  const row = (label: string, value: string, strong = false) => `
        <tr>
          <td style="padding:8px 14px; color:#5f6b76; font-size:15px;">${escapeHtml(label)}</td>
          <td style="padding:8px 14px; text-align:right; color:#171717; font-size:15px; font-weight:${strong ? "700" : "600"};">${escapeHtml(value)}</td>
        </tr>`;
  return `
    <p style="margin:0 0 12px; font-size:16px; line-height:1.6;">${escapeHtml(text.greeting)}</p>
    <p style="margin:0 0 16px; font-size:16px; line-height:1.6;">${escapeHtml(text.lead)}</p>
    <table role="presentation" style="width:100%; border-collapse:separate; margin:0 0 16px; border:1px solid #eadfce; border-radius:10px; background:#fffdf9;">
      ${row(text.beforeLabel, text.before)}
      ${row(text.nowLabel, text.now, true)}
      ${row(text.gapLabel, text.gap, true)}
    </table>
    ${note ? `<p style="margin:0 0 16px; color:#5f6b76; font-size:15px; line-height:1.6;">${escapeHtml(`${text.noteLabel}${text.colon}${text.quote(note)}`)}</p>` : ""}
    <p style="margin:0 0 12px; font-size:15px; line-height:1.6;">${escapeHtml(text.rule)}</p>
    <p style="margin:0 0 12px; color:#5f6b76; font-size:15px; line-height:1.6;">${hoursEmailContactHtml(text)}</p>
    <p style="margin:16px 0 0; padding-top:12px; border-top:1px solid #eadfce; color:#5f6b76; font-size:13px; line-height:1.5;">${escapeHtml(text.mention)}</p>
  `;
}

export function buildDayCareHoursChangedEmail(input: DayCareHoursChangedEmailInput) {
  const fr = hoursEmailText("fr", input);
  const en = hoursEmailText("en", input);
  const es = hoursEmailText("es", input);
  const note = input.note?.trim() || null;
  const separator = `<div style="margin:32px 0; border-top:2px solid #eadfce;"></div>`;
  const html = emailLayout({
    preview: fr.subject,
    title: "Horaires modifiés",
    // La phrase d'ouverture est déjà sous « Bonjour » : pas de doublon ici.
    subtitle: "English and Spanish below",
    bilingualFooter: true,
    children: `
      <section lang="fr">${hoursEmailSectionHtml(fr, note)}</section>
      ${separator}
      <section lang="en">${germanPointerHtml}${hoursEmailSectionHtml(en, note)}</section>
      ${separator}
      <section lang="es">${hoursEmailSectionHtml(es, note)}</section>
    `,
  });
  const textSection = (text: typeof fr) => [
    text.greeting, "", text.lead, "",
    `${text.beforeLabel}${text.colon}${text.before}`, `${text.nowLabel}${text.colon}${text.now}`, `${text.gapLabel}${text.colon}${text.gap}`,
    ...(note ? ["", `${text.noteLabel}${text.colon}${text.quote(note)}`] : []),
    "", text.rule, text.contact, text.mention,
  ].join("\n");
  const text = [
    textSection(fr), "", "────────── ENGLISH ──────────", "", GERMAN_POINTER, "", textSection(en),
    "", "────────── ESPAÑOL ──────────", "", textSection(es),
  ].join("\n");
  return { subject: `${fr.subject} / ${en.subject}`, html, text };
}

export async function sendDayCareHoursChangedEmail(to: string, input: DayCareHoursChangedEmailInput, idempotencyKey: string) {
  const email = buildDayCareHoursChangedEmail(input);
  return sendTransactionalEmail({
    from: EMAIL_FROM,
    to,
    replyTo: SUPPORT_EMAIL,
    subject: email.subject,
    html: email.html,
    text: email.text,
  }, idempotencyKey);
}

// --- Garderie : écart de prix à payer dans l'espace client ---
// Maquette H3 (M1 à M4, « garderie-ecart-prix-ux.md »). Un bouton ouvre la
// fiche de l'espace client (connexion requise), jamais un lien de paiement.
// Langue du client si connue (fr, en, es) ; sinon français, anglais et
// espagnol dans le même message, précédés pour un client allemand d'un bloc
// allemand complet (même structure), avec l'objet et le titre en allemand.
// Le mot de Mégane reste en français.

export const DAY_CARE_HOURS_GAP_EMAIL_KINDS = ["PROPOSED", "REMINDER", "PAID", "REFUSED", "EXPIRED"] as const;
export type DayCareHoursGapEmailKind = (typeof DAY_CARE_HOURS_GAP_EMAIL_KINDS)[number];

export type DayCareHoursGapEmailInput = HoursEmailDates & {
  clientName: string;
  petName: string;
  before: HoursEmailSlot;
  after: HoursEmailSlot;
  // Écart en euros (> 0).
  gap: number;
  // Limite de paiement (veille de la garde, 20 h, heure de Paris).
  deadlineAt: Date;
  // Fiche de la modification dans l'espace client (connexion requise).
  accountUrl: string;
  note?: string | null;
};

const NBSP = "\u00a0";

const parisDeadlineParts = (date: Date) => {
  const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", {
    timeZone: "Europe/Paris", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  }).formatToParts(date).map((part) => [part.type, part.value]));
  return { dateKey: `${parts.year}-${parts.month}-${parts.day}`, time: `${parts.hour}:${parts.minute}` };
};

const weekdayOf = (dateKey: string, locale: string) =>
  new Date(`${dateKey}T12:00:00Z`).toLocaleDateString(locale, { weekday: "long", timeZone: "UTC" });

type GapEmailRow = { label: string; value: string; total?: boolean; accent?: boolean };

type GapEmailText = {
  subject: string;
  title: string;
  greeting: string;
  // « : » en français, « : » sans espace avant en anglais et en espagnol.
  colon: string;
  lead: string[];
  rows: GapEmailRow[];
  note: string | null;
  button: string | null;
  afterButton: string | null;
  // Règle encadrée (horaires d'origine valables jusqu'à la limite).
  rule: string | null;
  plain: string[];
  phone: string;
  contact: string;
  mention: string;
};

function hoursGapEmailText(locale: HoursEmailLocale, kind: DayCareHoursGapEmailKind, input: DayCareHoursGapEmailInput): GapEmailText {
  const format = hoursEmailFormat(locale, input);
  const { clock, price } = format;
  const { on, phone } = format;
  // Horaire d’un bloc (espaces insécables) : « 9 h 30 à 19 h 30 » ne se coupe
  // jamais ; le prix peut passer à la ligne après « · ». Même chose pour une
  // date (« vendredi 11 décembre ») et pour « Écart à payer : 10 € » (revue
  // Design de 1d5ab8e, détails).
  const keep = (value: string) => value.replace(/ /g, NBSP);
  // « sábado 12 de diciembre », sans la virgule d'Intl.
  const day = (dateKey: string) => keep(locale === "es" ? format.day(dateKey).replace(",", "") : format.day(dateKey));
  const days = input.startDate === input.endDate ? day(input.startDate)
    : locale === "fr" ? `du ${day(input.startDate)} au ${day(input.endDate)}`
      : locale === "en" ? `from ${day(input.startDate)} to ${day(input.endDate)}`
        : `del ${day(input.startDate)} al ${day(input.endDate)}`;
  const limit = parisDeadlineParts(input.deadlineAt);
  const gap = price(input.gap);
  const sitter = SITTER_FIRST_NAME;
  const pet = input.petName;
  const note = input.note?.trim() || null;
  const range = (value: HoursEmailSlot) => keep(locale === "fr"
    ? `${clock(value.startTime)} à ${clock(value.endTime)}`
    : locale === "en" ? `${clock(value.startTime)} to ${clock(value.endTime)}` : `de ${clock(value.startTime)} a ${clock(value.endTime)}`);
  const slot = (value: HoursEmailSlot) => `${range(value)}${NBSP}· ${keep(price(value.total))}`;

  if (locale === "fr") {
    const deadline = `${day(limit.dateKey)}, ${clock(limit.time)}`;
    const base = {
      greeting: `Bonjour ${input.clientName},`, colon: " : ",
      note: note ? `Mot de ${sitter} : « ${note} »` : null,
      phone, contact: `Une question ? Répondez à ce message ou appelez ${sitter} au ${phone}.`,
      mention: `La Patte Dorée, ${PUBLIC_CITY}. Service indépendant, non affilié à Disneyland Paris.`,
      rows: [] as GapEmailRow[], button: null, afterButton: null, rule: null, plain: [] as string[],
    };
    const cancelled = {
      ...base, title: "Modification annulée", note: null,
      rows: [{ label: "Vos horaires", value: range(input.before) }, { label: "Prix de la garde", value: price(input.before.total) }],
      plain: [`Vous restez plus longtemps que prévu ? Appelez ${sitter} avant.`],
    };
    // Titre du refus comme son objet : « refusée » ; « annulée » pour le délai
    // passé (revue Design de 1d5ab8e, §2).
    if (kind === "REFUSED") {
      return { ...cancelled, title: "Modification refusée", subject: `Modification refusée : garde de ${pet}`,
        lead: [`Vous avez refusé la modification des horaires de la garde de ${pet}. Rien n’est débité.`] };
    }
    if (kind === "EXPIRED") {
      return { ...cancelled, subject: `Délai de paiement dépassé : garde de ${pet}`,
        lead: ["Le délai pour payer est passé. La modification est annulée. Rien n’est débité."] };
    }
    if (kind === "PAID") {
      return { ...base, subject: `Horaires modifiés et payés : garde de ${pet}, ${days}`, title: "Horaires modifiés et payés", note: null,
        lead: [`Merci, l’écart de ${gap} est payé. Les nouveaux horaires de la garde de ${pet} sont en vigueur.`],
        rows: [{ label: "Garde", value: days }, { label: "Horaires", value: range(input.after) }, { label: "Prix de la garde", value: price(input.after.total) }, { label: "Écart payé", value: gap, total: true }],
        plain: ["Ce message sert de reçu pour l’écart."] };
    }
    if (kind === "REMINDER") {
      return { ...base, subject: `Rappel : ${gap} à payer avant ${weekdayOf(limit.dateKey, "fr-FR")} ${clock(limit.time)}, garde de ${pet}`, title: `Rappel : ${keep("écart à payer")}`, note: null,
        lead: [
          `La modification des horaires de la garde de ${pet} attend votre réponse. ${keep(`Écart à payer : ${gap}`)}.`,
          `Vous avez jusqu’au ${deadline}. Passé ce délai, la modification est annulée et vos horaires d’origine restent valables : ${slot(input.before)}.`,
        ],
        button: "Ouvrir ma réservation" };
    }
    return { ...base, subject: `Horaires modifiés : ${gap} à payer pour la garde de ${pet}`, title: keep("Écart à payer"),
      lead: [`${sitter} propose de modifier les horaires de la garde de ${pet}, ${on}${days}.`],
      rows: [{ label: "Avant", value: slot(input.before) }, { label: "Maintenant", value: slot(input.after) }, { label: keep("Écart à payer"), value: gap, total: true, accent: true }],
      button: "Ouvrir ma réservation",
      afterButton: `Vous pourrez y payer l’écart de ${gap} ou refuser la modification. Il faudra vous connecter.`,
      rule: `Tant que l’écart n’est pas payé, vos horaires d’origine restent valables. Vous avez jusqu’au ${deadline}.`,
      plain: ["Le paiement se fait uniquement sur le site, dans votre espace client."] };
  }

  if (locale === "en") {
    const deadline = `${day(limit.dateKey)}, ${clock(limit.time)}`;
    const base = {
      greeting: `Hello ${input.clientName},`, colon: ": ",
      note: note ? `Note from ${sitter} (in French): “${note}”` : null,
      phone, contact: `Questions? Reply to this message or call ${sitter} on ${phone}.`,
      mention: `La Patte Dorée, ${PUBLIC_CITY}. Independent service, not affiliated with Disneyland Paris.`,
      rows: [] as GapEmailRow[], button: null, afterButton: null, rule: null, plain: [] as string[],
    };
    const cancelled = {
      ...base, title: "Change cancelled", note: null,
      rows: [{ label: "Your times", value: range(input.before) }, { label: "Price of the day care", value: price(input.before.total) }],
      plain: [`Staying longer than planned? Please call ${sitter} beforehand.`],
    };
    if (kind === "REFUSED") {
      return { ...cancelled, title: "Change declined", subject: `Change declined: ${pet}’s day care`,
        lead: [`You declined the change to ${pet}’s day care times. Nothing is charged.`] };
    }
    if (kind === "EXPIRED") {
      return { ...cancelled, subject: `Payment deadline passed: ${pet}’s day care`,
        lead: ["The deadline to pay has passed. The change is cancelled. Nothing is charged."] };
    }
    if (kind === "PAID") {
      return { ...base, subject: `New times confirmed and paid: ${pet}’s day care, ${days}`, title: "New times confirmed and paid", note: null,
        lead: [`Thank you, the ${gap} difference is paid. The new times for ${pet}’s day care now apply.`],
        rows: [{ label: "Day care", value: days }, { label: "Times", value: range(input.after) }, { label: "Price of the day care", value: price(input.after.total) }, { label: "Difference paid", value: gap, total: true }],
        plain: ["This message is your receipt for the difference."] };
    }
    if (kind === "REMINDER") {
      return { ...base, subject: `Reminder: ${gap} to pay before ${weekdayOf(limit.dateKey, "en-GB")} ${clock(limit.time)}, ${pet}’s day care`, title: `Reminder: ${keep("difference to pay")}`, note: null,
        lead: [
          `The change to ${pet}’s day care times is waiting for your answer. ${keep(`Difference to pay: ${gap}`)}.`,
          `You have until ${deadline}. After that, the change is cancelled and your original times stay valid: ${slot(input.before)}.`,
        ],
        button: "Open my booking" };
    }
    return { ...base, subject: `New times: ${gap} to pay for ${pet}’s day care`, title: keep("Difference to pay"),
      lead: [`${sitter} suggests new times for ${pet}’s day care${on}${days}.`],
      rows: [{ label: "Before", value: slot(input.before) }, { label: "Now", value: slot(input.after) }, { label: keep("Difference to pay"), value: gap, total: true, accent: true }],
      button: "Open my booking",
      afterButton: `You can pay the ${gap} difference there, or decline the change. You will need to log in.`,
      rule: `Until the difference is paid, your original times stay valid. You have until ${deadline}.`,
      plain: ["Payment is only made on the website, in your account."] };
  }

  const deadline = `${day(limit.dateKey)} a las ${clock(limit.time)}`;
  const base = {
    greeting: `Hola ${input.clientName}:`, colon: ": ",
    note: note ? `Mensaje de ${sitter} (en francés): «${note}»` : null,
    phone, contact: `¿Alguna pregunta? Responda a este mensaje o llame a ${sitter} al ${phone}.`,
    mention: `La Patte Dorée, ${PUBLIC_CITY}. Servicio independiente, no afiliado a Disneyland Paris.`,
    rows: [] as GapEmailRow[], button: null, afterButton: null, rule: null, plain: [] as string[],
  };
  const cancelled = {
    ...base, title: "Cambio cancelado", note: null,
    rows: [{ label: "Su horario", value: range(input.before) }, { label: "Precio de la guardería", value: price(input.before.total) }],
    plain: [`¿Se queda más tiempo del previsto? Llame antes a ${sitter}.`],
  };
  if (kind === "REFUSED") {
    return { ...cancelled, title: "Cambio rechazado", subject: `Cambio rechazado: guardería de ${pet}`,
      lead: [`Ha rechazado el cambio de horario de la guardería de ${pet}. No se cobra nada.`] };
  }
  if (kind === "EXPIRED") {
    return { ...cancelled, subject: `Plazo de pago vencido: guardería de ${pet}`,
      lead: ["Ha pasado el plazo para pagar. El cambio se cancela. No se cobra nada."] };
  }
  if (kind === "PAID") {
    return { ...base, subject: `Horario modificado y pagado: guardería de ${pet}, ${days}`, title: "Horario modificado y pagado", note: null,
      lead: [`Gracias, la diferencia de ${gap} está pagada. El nuevo horario de la guardería de ${pet} ya está en vigor.`],
      rows: [{ label: "Guardería", value: days }, { label: "Horario", value: range(input.after) }, { label: "Precio de la guardería", value: price(input.after.total) }, { label: "Diferencia pagada", value: gap, total: true }],
      plain: ["Este mensaje sirve de recibo de la diferencia."] };
  }
  if (kind === "REMINDER") {
    return { ...base, subject: `Recordatorio: ${gap} por pagar antes del ${weekdayOf(limit.dateKey, "es-ES")} a las ${clock(limit.time)}, guardería de ${pet}`, title: `Recordatorio: ${keep("diferencia por pagar")}`, note: null,
      lead: [
        `El cambio de horario de la guardería de ${pet} espera su respuesta. ${keep(`Diferencia por pagar: ${gap}`)}.`,
        `Tiene hasta el ${deadline}. Pasado ese plazo, el cambio se cancela y se mantiene su horario original: ${slot(input.before)}.`,
      ],
      button: "Abrir mi reserva" };
  }
  return { ...base, subject: `Nuevo horario: ${gap} por pagar, guardería de ${pet}`, title: keep("Diferencia por pagar"),
    lead: [`${sitter} propone cambiar el horario de la guardería de ${pet}${on}${days}.`],
    rows: [{ label: "Antes", value: slot(input.before) }, { label: "Ahora", value: slot(input.after) }, { label: keep("Diferencia por pagar"), value: gap, total: true, accent: true }],
    button: "Abrir mi reserva",
    afterButton: `Allí podrá pagar la diferencia de ${gap} o rechazar el cambio. Tendrá que iniciar sesión.`,
    rule: `Mientras no se pague la diferencia, se mantiene su horario original. Tiene hasta el ${deadline}.`,
    plain: ["El pago se hace solo en el sitio web, en su área de cliente."] };
}

// Textes allemands écrits à la main (relectures allemandes du 6/12), un par
// e-mail : annonce et relance, refus et délai passé sont distincts. Dates
// « Freitag, 11. Dezember, 20 Uhr » avec espaces insécables après le jour et
// avant « Uhr ». Client allemand : bloc complet construit comme le français
// (annonce avec tableau, mot de Mégane et encadré ; relance courte), voir
// hoursGapGermanText. Langue inconnue : seule la phrase ci-dessous, au début
// de la partie anglaise.
// « original » : horaires et prix d’origine d’un bloc, « 09:30–19:30 Uhr · 35 € ».
type HoursGapGermanValues = { sitter: string; pet: string; days: string; gap: string; deadline: string; before: string; after: string; original: string };

// « Zu zahlende Differenz: 10 € » d’un bloc (revue Design de 1d5ab8e, détails).
const GERMAN_GAP_LABEL = `Zu${NBSP}zahlende${NBSP}Differenz`;

export const HOURS_GAP_GERMAN_TEXTS: Record<DayCareHoursGapEmailKind, (values: HoursGapGermanValues) => string> = {
  PROPOSED: ({ sitter, pet, days, gap, deadline, before, after }) =>
    `${sitter} schlägt für ${pet} ${days} neue Betreuungszeiten${NBSP}vor: ${after} statt ${before}. Die Differenz von ${gap} können Sie nur auf unserer Website in Ihrem Kundenbereich bezahlen; dort können Sie die Änderung auch ablehnen. Bitte bezahlen Sie bis ${deadline}. Bis zur Zahlung gelten Ihre ursprünglichen Zeiten; nach Ablauf der Frist entfällt die Änderung.`,
  REMINDER: ({ pet, gap, deadline, original }) =>
    `Erinnerung: Die vorgeschlagene Änderung der Betreuungszeiten für ${pet} wartet auf Ihre Antwort. ${GERMAN_GAP_LABEL}:${NBSP}${gap}. Bitte bezahlen Sie bis ${deadline}. Danach entfällt die Änderung, und Ihre ursprünglichen Zeiten bleiben gültig: ${original}.`,
  PAID: ({ pet, gap, after }) =>
    `Vielen Dank, die Differenz von ${gap} ist bezahlt. Die neuen Betreuungszeiten für ${pet} gelten: ${after}. Diese Nachricht dient als Zahlungsbestätigung.`,
  REFUSED: ({ sitter }) =>
    `Sie haben die Änderung der Betreuungszeiten abgelehnt. Es wurde nichts abgebucht. Ihre ursprünglichen Zeiten bleiben gültig. Bleiben Sie länger als geplant? Bitte rufen Sie ${sitter} vorher an.`,
  EXPIRED: ({ sitter }) =>
    `Die Frist zur Zahlung ist abgelaufen. Die Änderung entfällt. Es wurde nichts abgebucht. Ihre ursprünglichen Zeiten bleiben gültig. Bleiben Sie länger als geplant? Bitte rufen Sie ${sitter} vorher an.`,
};

// Objets et titres allemands (relecture des captures du 6/12, §1). Refus et
// délai passé ont chacun leur objet (revue Design des e-mails, §5) et leur
// titre (revue Design de d481dee, §1) : le client voit lequel des deux cas
// s’applique.
type HoursGapGermanSubjectValues = { pet: string; gap: string; dates: string; weekday: string; time: string };

export const HOURS_GAP_GERMAN_SUBJECTS: Record<DayCareHoursGapEmailKind, (values: HoursGapGermanSubjectValues) => string> = {
  PROPOSED: ({ pet, gap }) => `Neue Zeiten: ${gap} zu zahlen für die Tagesbetreuung von ${pet}`,
  REMINDER: ({ pet, gap, weekday, time }) => `Erinnerung: ${gap} zu zahlen bis ${weekday}, ${time}, Betreuung von ${pet}`,
  PAID: ({ pet, dates }) => `Neue Zeiten bezahlt: Betreuung von ${pet}, ${dates}`,
  REFUSED: ({ pet }) => `Änderung abgelehnt: Betreuung von ${pet}`,
  EXPIRED: ({ pet }) => `Zahlungsfrist abgelaufen: Betreuung von ${pet}`,
};

export const HOURS_GAP_GERMAN_TITLES: Record<DayCareHoursGapEmailKind, string> = {
  PROPOSED: "Differenz zu zahlen",
  REMINDER: "Erinnerung: Differenz zu zahlen",
  PAID: "Differenz bezahlt",
  REFUSED: "Änderung abgelehnt",
  EXPIRED: "Änderung entfällt",
};

// Sous le titre allemand : le reste du message suit en trois langues. Pas de
// note « Hinweis » en plus dans le bloc allemand, elle ferait doublon
// (relecture CGV et e-mails du 6/12, « Ce qui reste », §1).
const HOURS_GAP_GERMAN_SUBTITLE = "Weiter unten auf Französisch, Englisch und Spanisch";

// « Samstag, 12. Dezember », insécable après « 12. » : le jour reste avec le mois.
const germanDay = (dateKey: string) => new Date(`${dateKey}T12:00:00Z`)
  .toLocaleDateString("de-DE", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" })
  .replace(/(\d+\.) /g, `$1${NBSP}`);

function hoursGapGermanText(kind: DayCareHoursGapEmailKind, input: DayCareHoursGapEmailInput): GapEmailText & { line: string } {
  const limit = parisDeadlineParts(input.deadlineAt);
  const [hours, minutes] = limit.time.split(":").map(Number);
  // « 20 Uhr » comme dans la phrase relue ; « 20:30 Uhr » sinon.
  const time = minutes === 0 ? `${hours}${NBSP}Uhr` : `${String(hours).padStart(2, "0")}:${String(minutes).padStart(2, "0")}${NBSP}Uhr`;
  const single = input.startDate === input.endDate;
  const dates = single ? germanDay(input.startDate) : `${germanDay(input.startDate)} bis ${germanDay(input.endDate)}`;
  // Virgule de fermeture après la date dans la phrase : « für Biscuit am Samstag,
  // 12. Dezember, neue Betreuungszeiten vor » ; insécable avant « vor », qui ne
  // reste pas seul en début de ligne (revue Design de d481dee, §2).
  const days = single
    ? `am ${germanDay(input.startDate)},`
    : `von ${germanDay(input.startDate)}, bis ${germanDay(input.endDate)},`;
  // « 35 € », « 1.121,50 € » (point des milliers), comme sur le site.
  const price = (value: number) => formatBookingAmount(value, "de");
  const gap = price(input.gap);
  // « 09:30–23:30 Uhr », comme sur la fiche ; « 09:30–19:30 Uhr · 35 € » d’un bloc.
  const range = (slot: HoursEmailSlot) => `${slot.startTime}–${slot.endTime}${NBSP}Uhr`;
  const slot = (value: HoursEmailSlot) => `${range(value)}${NBSP}· ${price(value.total)}`;
  const deadline = `${germanDay(limit.dateKey)}, ${time}`;
  const sitter = SITTER_FIRST_NAME;
  const pet = input.petName;
  const note = input.note?.trim() || null;
  const phone = PHONE_INTERNATIONAL;
  const base = {
    subject: HOURS_GAP_GERMAN_SUBJECTS[kind]({ pet, gap, dates, weekday: weekdayOf(limit.dateKey, "de-DE"), time }),
    title: HOURS_GAP_GERMAN_TITLES[kind],
    greeting: `Hallo ${input.clientName},`, colon: ": ",
    line: HOURS_GAP_GERMAN_TEXTS[kind]({ sitter, pet, days, gap, deadline, before: range(input.before), after: range(input.after), original: slot(input.before) }),
    rows: [] as GapEmailRow[], note: null as string | null, button: null as string | null, afterButton: null, rule: null, plain: [] as string[],
    phone, contact: `Fragen? Antworten Sie auf diese Nachricht oder rufen Sie ${sitter} an: ${phone}.`,
    mention: `La Patte Dorée, ${PUBLIC_CITY}. Unabhängiger Dienst, nicht mit Disneyland Paris verbunden.`,
  };
  const button = "Meine Buchung öffnen";
  const cancelled = {
    rows: [{ label: "Ihre Zeiten", value: range(input.before) }, { label: "Preis der Betreuung", value: price(input.before.total) }],
    plain: [`Bleiben Sie länger als geplant? Bitte rufen Sie ${sitter} vorher an.`],
  };
  if (kind === "REFUSED") {
    return { ...base, ...cancelled, lead: ["Sie haben die Änderung der Betreuungszeiten abgelehnt. Es wurde nichts abgebucht. Ihre ursprünglichen Zeiten bleiben gültig."] };
  }
  if (kind === "EXPIRED") {
    return { ...base, ...cancelled, lead: ["Die Frist zur Zahlung ist abgelaufen. Die Änderung entfällt. Es wurde nichts abgebucht. Ihre ursprünglichen Zeiten bleiben gültig."] };
  }
  if (kind === "PAID") {
    return { ...base,
      lead: [`Vielen Dank, die Differenz von ${gap} ist bezahlt. Die neuen Betreuungszeiten für ${pet} gelten: ${range(input.after)}.`],
      rows: [{ label: "Betreuung", value: dates }, { label: "Zeiten", value: range(input.after) }, { label: "Preis der Betreuung", value: price(input.after.total) }, { label: "Bezahlte Differenz", value: gap, total: true }],
      plain: ["Diese Nachricht dient als Zahlungsbestätigung."] };
  }
  // Relance courte, comme en français, anglais et espagnol : texte, bouton,
  // sans tableau ni mot de Mégane (maquette H3, M2) ; elle finit par les
  // horaires et le prix d’origine (revue Design de 1d5ab8e, §1).
  if (kind === "REMINDER") {
    return { ...base, button,
      lead: [
        `Erinnerung: Die vorgeschlagene Änderung der Betreuungszeiten für ${pet} wartet auf Ihre Antwort. ${GERMAN_GAP_LABEL}:${NBSP}${gap}.`,
        `Bitte bezahlen Sie bis ${deadline}. Danach entfällt die Änderung, und Ihre ursprünglichen Zeiten bleiben gültig: ${slot(input.before)}.`,
      ] };
  }
  // Annonce : tableau Vorher / Jetzt / Zu zahlende Differenz (libellés de la
  // fiche H1), mot de Mégane, bouton.
  return { ...base, button,
    rows: [{ label: "Vorher", value: slot(input.before) }, { label: "Jetzt", value: slot(input.after) }, { label: GERMAN_GAP_LABEL, value: gap, total: true, accent: true }],
    note: note ? `Nachricht von ${sitter} (auf Französisch): „${note}“` : null,
    lead: [`${sitter} schlägt für ${pet} ${days} neue Betreuungszeiten${NBSP}vor.`],
    afterButton: `Die Differenz von ${gap} können Sie nur auf unserer Website in Ihrem Kundenbereich bezahlen; dort können Sie die Änderung auch ablehnen.`,
    rule: `Bitte bezahlen Sie bis ${deadline}. Bis zur Zahlung gelten Ihre ursprünglichen Zeiten; nach Ablauf der Frist entfällt die Änderung.` };
}

const GAP_EMAIL_BUTTON = "#9a3412";

function hoursGapEmailSectionHtml(text: GapEmailText, input: DayCareHoursGapEmailInput) {
  const paragraph = (value: string, style = "font-size:16px;") =>
    `<p style="margin:0 0 14px; ${style} line-height:1.6;">${escapeHtml(value)}</p>`;
  // Une table par ligne : un libellé long (« Diferencia por pagar ») ne serre
  // pas les horaires des autres lignes. La valeur passe à la ligne au besoin
  // (le prix sous l’horaire), l’horaire reste d’un bloc : rien n’est coupé à
  // 375 px de large.
  const row = ({ label, value, total, accent }: GapEmailRow, index: number) => {
    const padding = `padding:${total ? "12px" : "8px"} 0 ${total ? "4px" : "0"};`;
    const align = `vertical-align:${accent ? "middle" : "top"};`;
    return `
      <table role="presentation" width="100%" style="width:100%; border-collapse:collapse;${total && index > 0 ? " margin-top:8px; border-top:1px solid #eadfce;" : ""}">
        <tr>
          <td style="${padding} padding-right:12px; color:${total ? "#171717" : "#5f6b76"}; font-size:15px; line-height:1.4;${total ? " font-weight:700;" : ""} ${align}">${escapeHtml(label)}</td>
          <td style="${padding} text-align:right; color:${accent ? GAP_EMAIL_BUTTON : "#171717"}; font-size:${accent ? "20px" : "15px"}; line-height:1.4; font-weight:700; ${align}">${escapeHtml(value)}</td>
        </tr>
      </table>`;
  };
  return `
    ${paragraph(text.greeting)}
    ${text.lead.map((line) => paragraph(line)).join("")}
    ${text.rows.length > 0 ? `
    <div style="margin:0 0 16px; padding:2px 14px 10px; border:1px solid #eadfce; border-radius:10px; background:#fffdf9;">
      ${text.rows.map(row).join("")}
    </div>` : ""}
    ${text.note ? paragraph(text.note, "color:#5f6b76; font-size:15px;") : ""}
    ${text.button ? `${actionButton(text.button, input.accountUrl, GAP_EMAIL_BUTTON)}<div style="height:14px;"></div>` : ""}
    ${text.afterButton ? paragraph(text.afterButton, "font-size:15px;") : ""}
    ${text.rule ? `<p style="margin:0 0 14px; padding:12px 14px; border-radius:10px; background:#fbf1e2; color:#3b2a1a; font-size:15px; line-height:1.6;">${escapeHtml(text.rule)}</p>` : ""}
    ${text.plain.map((line) => paragraph(line, "font-size:15px;")).join("")}
    <p style="margin:0 0 14px; color:#5f6b76; font-size:15px; line-height:1.6;">${hoursEmailContactHtml(text)}</p>
    <p style="margin:16px 0 0; padding-top:12px; border-top:1px solid #eadfce; color:#5f6b76; font-size:13px; line-height:1.5;">${escapeHtml(text.mention)}</p>
  `;
}

const hoursGapEmailTextSection = (text: GapEmailText, input: DayCareHoursGapEmailInput) => [
  text.greeting, "", ...text.lead.flatMap((line) => [line, ""]),
  ...text.rows.map(({ label, value }) => `${label}${text.colon}${value}`),
  ...(text.note ? ["", text.note] : []),
  ...(text.button ? ["", `${text.button}${text.colon}${input.accountUrl}`] : []),
  ...(text.afterButton ? ["", text.afterButton] : []),
  ...(text.rule ? ["", text.rule] : []),
  ...text.plain.flatMap((line) => ["", line]),
  "", text.contact, text.mention,
].join("\n");

export function buildDayCareHoursGapEmail(
  kind: DayCareHoursGapEmailKind,
  input: DayCareHoursGapEmailInput,
  locale?: string | null,
) {
  const known = locale === "fr" || locale === "en" || locale === "es" ? locale : null;
  if (known) {
    const text = hoursGapEmailText(known, kind, input);
    const html = emailLayout({
      preview: text.lead[0],
      title: text.title,
      subtitle: "",
      bilingualFooter: known !== "fr",
      footerContact: false,
      children: `<section lang="${known}">${hoursGapEmailSectionHtml(text, input)}</section>`,
    });
    return { subject: text.subject, html, text: hoursGapEmailTextSection(text, input) };
  }
  const fr = hoursGapEmailText("fr", kind, input);
  const en = hoursGapEmailText("en", kind, input);
  const es = hoursGapEmailText("es", kind, input);
  // Client allemand : objet, titre et bloc allemand complet en tête, rendu
  // comme les trois autres langues ; le sous-titre annonce le français,
  // l’anglais et l’espagnol. Sinon, la mention vers l’anglais et la phrase
  // allemande au début de la partie anglaise ; le sous-titre annonce
  // l’anglais et l’espagnol.
  const de = hoursGapGermanText(kind, input);
  const germanFirst = locale === "de";
  const germanParagraph = (value: string) => `<p lang="de" style="margin:0 0 14px; font-size:15px; line-height:1.6;">${escapeHtml(value)}</p>`;
  const germanHtml = `${germanPointerHtml}${germanParagraph(de.greeting)}${germanParagraph(de.line)}`;
  const separator = `<div style="margin:32px 0; border-top:2px solid #eadfce;"></div>`;
  const html = emailLayout({
    preview: germanFirst ? de.lead[0] : fr.lead[0],
    title: germanFirst ? de.title : fr.title,
    subtitle: germanFirst ? HOURS_GAP_GERMAN_SUBTITLE : "English and Spanish below",
    bilingualFooter: true,
    footerContact: false,
    children: `
      ${germanFirst ? `<section lang="de">${hoursGapEmailSectionHtml(de, input)}</section>${separator}` : ""}
      <section lang="fr">${hoursGapEmailSectionHtml(fr, input)}</section>
      ${separator}
      <section lang="en">${germanFirst ? "" : germanHtml}${hoursGapEmailSectionHtml(en, input)}</section>
      ${separator}
      <section lang="es">${hoursGapEmailSectionHtml(es, input)}</section>
    `,
  });
  const text = [
    ...(germanFirst ? [hoursGapEmailTextSection(de, input), "", "──────────", ""] : []),
    hoursGapEmailTextSection(fr, input), "", "────────── ENGLISH ──────────", "", ...(germanFirst ? [] : [GERMAN_POINTER, de.greeting, de.line, ""]), hoursGapEmailTextSection(en, input),
    "", "────────── ESPAÑOL ──────────", "", hoursGapEmailTextSection(es, input),
  ].join("\n");
  return { subject: germanFirst ? de.subject : `${fr.subject} / ${en.subject}`, html, text };
}

export async function sendDayCareHoursGapEmail(
  kind: DayCareHoursGapEmailKind,
  to: string,
  input: DayCareHoursGapEmailInput,
  locale: string | null | undefined,
  idempotencyKey: string,
) {
  const email = buildDayCareHoursGapEmail(kind, input, locale);
  return sendTransactionalEmail({
    from: EMAIL_FROM,
    to,
    replyTo: SUPPORT_EMAIL,
    subject: email.subject,
    html: email.html,
    text: email.text,
  }, idempotencyKey);
}

// E-mails à l’équipe (maquette H6, T1 à T4) : courts, en français, sans
// téléphone ni adresse du client ; le détail est dans la réservation, après
// connexion. Même adresse que les autres alertes (ADMIN_EMAIL). Paiement hors
// délai et remboursement échoué gardent la même forme.
export type DayCareHoursGapTeamKind = "PAID" | "REFUSED" | "EXPIRED" | "CALL" | "LATE_PAYMENT" | "REFUND_FAILED";

export type DayCareHoursGapTeamDetails = HoursEmailDates & {
  bookingId: string;
  clientName: string;
  petName: string;
  before: HoursEmailSlot;
  after: HoursEmailSlot;
  // Écart en euros (> 0).
  gap: number;
  deadlineAt: Date;
  // Écart payé : le reçu est-il parti au client ?
  receiptSent?: boolean;
  // Paiement hors délai, remboursement échoué : cause technique.
  note?: string | null;
};

type TeamEmailText = {
  subject: string;
  lead: string[];
  rows: { label: string; value: string }[];
  after: string | null;
  alert?: boolean;
};

function hoursGapTeamEmailText(kind: DayCareHoursGapTeamKind, details: DayCareHoursGapTeamDetails): TeamEmailText {
  const { days, clock, price } = hoursEmailFormat("fr", details);
  const keep = (value: string) => value.replace(/ /g, NBSP);
  const range = (slot: HoursEmailSlot) => keep(`${clock(slot.startTime)} à ${clock(slot.endTime)}`);
  const limit = parisDeadlineParts(details.deadlineAt);
  const limitDay = new Date(`${limit.dateKey}T12:00:00Z`).toLocaleDateString("fr-FR", { weekday: "long", day: "numeric", month: "long", timeZone: "UTC" });
  const client = details.clientName;
  const pet = details.petName;
  const gap = keep(price(details.gap));
  const garde = { label: "Garde", value: days };
  if (kind === "PAID") {
    return {
      subject: `Écart payé : ${client}, garde de ${pet}, ${days}`,
      lead: [`${client} a payé l’écart de ${gap}.`, `Les nouveaux horaires sont en vigueur.${details.receiptSent ? " Un reçu est parti au client." : " Le reçu n’est pas parti au client : renvoyez-le depuis la réservation."}`],
      rows: [garde, { label: "Horaires", value: range(details.after) }, { label: "Prix de la garde", value: keep(price(details.after.total)) }, { label: "Écart payé", value: gap }],
      after: null,
    };
  }
  if (kind === "REFUSED") {
    return {
      subject: `Modification refusée : ${client}, garde de ${pet}, ${days}`,
      lead: [`${client} a refusé la modification des horaires.`, "Rien n’est débité. Les horaires d’origine restent valables."],
      rows: [garde, { label: "Horaires", value: range(details.before) }, { label: "Prix de la garde", value: keep(price(details.before.total)) }],
      after: `Si ${client} reste plus longtemps que prévu, il faut l’appeler.`,
    };
  }
  if (kind === "EXPIRED") {
    return {
      subject: `Délai passé : l’écart de ${client} n’est pas payé, garde de ${pet}`,
      lead: [`Le délai pour payer est passé, ${limitDay} à ${clock(limit.time)}.`, "La modification est annulée. Rien n’est débité. Les horaires d’origine restent valables."],
      rows: [garde, { label: "Horaires", value: range(details.before) }, { label: "Écart non payé", value: gap }],
      after: null,
    };
  }
  if (kind === "CALL") {
    return {
      subject: `À traiter : moins de 24 h avant la garde de ${pet}, écart non payé`,
      lead: [`${client} n’a pas payé l’écart de ${gap}, et la garde a lieu dans moins de 24 h.`, `Il n’y a pas de relance automatique si près de la garde : appelez ${client}.`],
      rows: [garde, { label: "Limite", value: `${limitDay}, ${clock(limit.time)}` }, { label: "Écart", value: gap }],
      after: null,
    };
  }
  const detail = details.note ? [{ label: "Détail", value: details.note }] : [];
  if (kind === "LATE_PAYMENT") {
    return {
      subject: `À traiter : paiement hors délai remboursé, garde de ${pet}`,
      lead: [`Un paiement de l’écart de ${client} est arrivé alors que la modification n’était plus en attente.`, `Les horaires n’ont pas changé ; le paiement est remboursé en entier sur sa carte. Prévenez ${client}.`],
      rows: [garde, { label: "Horaires", value: range(details.before) }, { label: "Remboursé", value: gap }, ...detail],
      after: null,
      alert: true,
    };
  }
  return {
    subject: `À traiter : remboursement de l’écart à faire à la main, garde de ${pet}`,
    lead: [`Le remboursement automatique d’un paiement de l’écart de ${client} a échoué.`, `Remboursez-le à la main dans Stripe et prévenez ${client}.`],
    rows: [garde, { label: "À rembourser", value: gap }, ...detail],
    after: null,
    alert: true,
  };
}

const TEAM_EMAIL_FOOTNOTE = "Message interne, envoyé à l’équipe seulement. Le détail est dans la réservation, après connexion.";

export function buildDayCareHoursGapTeamEmail(kind: DayCareHoursGapTeamKind, details: DayCareHoursGapTeamDetails) {
  const text = hoursGapTeamEmailText(kind, details);
  const url = `${APP_URL}/admin/bookings?bookingId=${encodeURIComponent(details.bookingId)}`;
  const button = "Ouvrir la réservation";
  const paragraph = (value: string) => `<p style="margin:0 0 12px; color:#171717; font-size:16px; line-height:1.6;">${escapeHtml(value)}</p>`;
  const rows = text.rows.map(({ label, value }) => `
          <tr>
            <td style="padding:5px 12px 5px 0; color:#5f6b76; font-size:15px; line-height:1.4; vertical-align:top;">${escapeHtml(label)}</td>
            <td style="padding:5px 0; text-align:right; color:#171717; font-size:15px; line-height:1.4; font-weight:700; vertical-align:top;">${escapeHtml(value)}</td>
          </tr>`).join("");
  const html = `
    <!doctype html>
    <html lang="fr">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${escapeHtml(text.subject)}</title>
      </head>
      <body style="margin:0; padding:0; background:#f7f2ea; font-family:Arial, Helvetica, sans-serif; color:#1f2933;">
        <div style="max-width:560px; margin:0 auto; padding:24px 12px;">
          <div style="background:#ffffff; border:1px solid #eadfce; border-radius:14px; padding:20px 22px;">
            <table role="presentation" width="100%" style="width:100%; border-collapse:collapse; margin:0 0 16px;">
              <tr>
                <td style="color:#171717; font-size:17px; font-weight:700;">La Patte Dorée</td>
                <td style="text-align:right;"><span style="display:inline-block; padding:3px 10px; border-radius:999px; background:${text.alert ? "#fde7d9" : "#f4ede2"}; color:#3b2a1a; font-size:13px; font-weight:700;">Équipe</span></td>
              </tr>
            </table>
            ${text.lead.map(paragraph).join("")}
            <table role="presentation" width="100%" style="width:100%; border-collapse:separate; margin:4px 0 14px; padding:8px 14px; border:1px solid #eadfce; border-radius:10px; background:#fffdf9;">${rows}
            </table>
            ${text.after ? `<p style="margin:0 0 12px; color:#171717; font-size:15px; line-height:1.5;">${escapeHtml(text.after)}</p>` : ""}
            <p style="margin:0 0 16px;">
              <a href="${escapeHtml(url)}" style="display:block; background:${GAP_EMAIL_BUTTON}; color:#ffffff; text-decoration:none; border-radius:10px; padding:13px 16px; font-weight:700; font-size:16px; text-align:center;">${button}</a>
            </p>
            <p style="margin:0; padding-top:12px; border-top:1px solid #eadfce; color:#5f6b76; font-size:13px; line-height:1.5;">${TEAM_EMAIL_FOOTNOTE}</p>
          </div>
        </div>
      </body>
    </html>
  `;
  const plain = [
    ...text.lead.flatMap((line) => [line, ""]),
    ...text.rows.map(({ label, value }) => `${label} : ${value}`),
    ...(text.after ? ["", text.after] : []),
    "", `${button} : ${url}`, "", TEAM_EMAIL_FOOTNOTE,
  ].join("\n");
  return { subject: text.subject, html, text: plain };
}

export const sendDayCareHoursGapTeamEmail = async (
  kind: DayCareHoursGapTeamKind,
  details: DayCareHoursGapTeamDetails,
  idempotencyKey: string,
) => {
  const email = buildDayCareHoursGapTeamEmail(kind, details);
  return sendTransactionalEmail({
    from: EMAIL_FROM,
    to: ADMIN_EMAIL,
    subject: email.subject,
    html: email.html,
    text: email.text,
  }, idempotencyKey);
};

// Récapitulatif du matin de l'équipe (lot 3, E1 et E2 de la spec 09) : même
// adresse que les autres alertes (ADMIN_EMAIL), bouton vers l'écran du jour.
export function buildMorningRecapEmail(content: MorningRecapContent) {
  const url = getAppUrl("/admin/dashboard");
  const blockHtml = content.blocks.map((block) => `
            <p style="margin:0 0 6px; color:#171717; font-size:16px; line-height:1.5; font-weight:700;">${escapeHtml(block.title)}</p>
            <ul style="margin:0 0 16px; padding:0 0 0 20px; color:#171717; font-size:16px; line-height:1.5;">
              ${block.lines.map((line) => `<li style="margin:0 0 6px;">${escapeHtml(line)}</li>`).join("")}
            </ul>
            ${block.more ? `<p style="margin:-8px 0 16px; color:#5f6b76; font-size:15px; line-height:1.5;">${escapeHtml(block.more)}</p>` : ""}`).join("");
  const html = `
    <!doctype html>
    <html lang="fr">
      <head>
        <meta charset="utf-8">
        <meta name="viewport" content="width=device-width, initial-scale=1">
        <title>${escapeHtml(content.subject)}</title>
      </head>
      <body style="margin:0; padding:0; background:#f7f2ea; font-family:Arial, Helvetica, sans-serif; color:#1f2933;">
        <div style="max-width:560px; margin:0 auto; padding:24px 12px;">
          <div style="background:#ffffff; border:1px solid #eadfce; border-radius:14px; padding:20px 22px;">
            <p style="margin:0 0 16px; color:#171717; font-size:17px; font-weight:700;">La Patte Dorée</p>
            <p style="margin:0 0 14px; color:#171717; font-size:16px; line-height:1.6;">${escapeHtml(content.greeting)}</p>
            ${blockHtml}
            <p style="margin:0;">
              <a href="${escapeHtml(url)}" style="display:block; background:${GAP_EMAIL_BUTTON}; color:#ffffff; text-decoration:none; border-radius:10px; padding:13px 16px; font-weight:700; font-size:16px; text-align:center;">${escapeHtml(content.button)}</a>
            </p>
          </div>
        </div>
      </body>
    </html>
  `;
  const plain = [
    content.greeting,
    "",
    ...content.blocks.flatMap((block) => [block.title, ...block.lines, ...(block.more ? [block.more] : []), ""]),
    `${content.button} : ${url}`,
  ].join("\n");
  return { subject: content.subject, html, text: plain };
}

export const sendMorningRecapEmail = async (content: MorningRecapContent, idempotencyKey: string) => {
  const email = buildMorningRecapEmail(content);
  return sendTransactionalEmail({
    from: EMAIL_FROM,
    to: ADMIN_EMAIL,
    subject: email.subject,
    html: email.html,
    text: email.text,
  }, idempotencyKey);
};

// --- Alerte de disponibilité (planche 17, A3 à A7) ---
// Un seul e-mail, dans la langue choisie à l'inscription. Le lien de recherche
// ne contient qu'un jeton, jamais l'adresse.

type AvailabilityAlertEmailInput = { locale: Locale; search: AlertSearch; unsubscribeUrl: string };

const alertParagraph = (text: string) =>
  `<p style="margin:0 0 14px; color:#344054; font-size:16px; line-height:1.7;">${escapeHtml(text)}</p>`;
const alertNote = (text: string) =>
  `<p style="margin:18px 0 0; color:#5f6b76; font-size:13px; line-height:1.6;">${escapeHtml(text)}</p>`;
const alertUnsubscribe = (label: string, href: string) =>
  `<p style="margin:18px 0 0; font-size:14px; line-height:1.6;"><a href="${escapeHtml(href)}" style="color:#5f6b76; text-decoration:underline;">${escapeHtml(label)}</a></p>`;
const alertRowsLocale = (locale: Locale): PlanEmailLocale => (locale === "fr" ? "fr" : "en");

function alertSubjectDates({ search, locale }: AvailabilityAlertEmailInput) {
  const { debut, fin } = formatAlertDates(search.startDate, search.endDate, locale);
  return { debut, fin };
}

export function buildAvailabilityAlertConfirmationEmail(input: AvailabilityAlertEmailInput & { confirmUrl: string }) {
  const { locale, search } = input;
  const text = (key: Parameters<typeof alertText>[1], values?: Record<string, string>) => alertText(locale, key, values);
  const subject = text("confirmSubject", alertSubjectDates(input));
  const rows = [
    { label: text("search"), value: `${alertServiceName(search.serviceType, locale)} · ${alertSpeciesName(search.species, locale)}` },
    { label: text("dates"), value: formatAlertDateSpan(search.startDate, search.endDate, locale, "long") },
  ];
  const html = emailLayout({
    preview: subject,
    title: subject,
    subtitle: "",
    footerContact: false,
    lang: locale,
    children: [
      alertParagraph(text("confirmBody")),
      detailRows(rows, alertRowsLocale(locale)),
      actionButton(text("confirmButton"), input.confirmUrl),
      alertUnsubscribe(text("unsubscribeLink"), input.unsubscribeUrl),
      alertNote(text("confirmNote")),
    ].join(""),
  });
  const colon = rowColon(alertRowsLocale(locale));
  const plain = [
    "La Patte Dorée",
    subject,
    "",
    text("confirmBody"),
    "",
    ...rows.map((row) => `${row.label}${colon} ${row.value}`),
    "",
    `${text("confirmButton")}${colon} ${input.confirmUrl}`,
    `${text("unsubscribeLink")}${colon} ${input.unsubscribeUrl}`,
    "",
    text("confirmNote"),
  ].join("\n");
  return { subject, html, text: plain };
}

export function buildAvailabilityAlertEmail(input: AvailabilityAlertEmailInput & { searchUrl: string; linkExpiresAt: Date }) {
  const { locale, search } = input;
  const text = (key: Parameters<typeof alertText>[1], values?: Record<string, string>) => alertText(locale, key, values);
  const subject = text("alertSubject", alertSubjectDates(input));
  const body = text("alertBody", { expiration: formatAlertExpiration(input.linkExpiresAt, locale) });
  const rows = [
    { label: text("service"), value: alertServiceName(search.serviceType, locale) },
    { label: text("petLabel"), value: alertSpeciesName(search.species, locale) },
    { label: text("dates"), value: formatAlertDateSpan(search.startDate, search.endDate, locale, "long") },
  ];
  const html = emailLayout({
    preview: subject,
    title: subject,
    subtitle: "",
    footerContact: false,
    lang: locale,
    children: [
      alertParagraph(body),
      detailRows(rows, alertRowsLocale(locale)),
      actionButton(text("alertButton"), input.searchUrl, "#9a3412"),
      alertUnsubscribe(text("unsubscribeLink"), input.unsubscribeUrl),
      alertNote(text("alertNote")),
    ].join(""),
  });
  const colon = rowColon(alertRowsLocale(locale));
  const plain = [
    "La Patte Dorée",
    subject,
    "",
    body,
    "",
    ...rows.map((row) => `${row.label}${colon} ${row.value}`),
    "",
    `${text("alertButton")}${colon} ${input.searchUrl}`,
    `${text("unsubscribeLink")}${colon} ${input.unsubscribeUrl}`,
    "",
    text("alertNote"),
  ].join("\n");
  return { subject, html, text: plain };
}

export async function sendAvailabilityAlertConfirmationEmail(
  input: AvailabilityAlertEmailInput & { to: string; confirmUrl: string }
) {
  await sendTransactionalEmail(
    { from: EMAIL_FROM, to: input.to, replyTo: SUPPORT_EMAIL, ...buildAvailabilityAlertConfirmationEmail(input) },
    undefined,
    { maskRecipientInLog: true }
  );
}

export async function sendAvailabilityAlertEmail(
  input: AvailabilityAlertEmailInput & { to: string; searchUrl: string; linkExpiresAt: Date; idempotencyKey: string }
) {
  await sendTransactionalEmail(
    { from: EMAIL_FROM, to: input.to, replyTo: SUPPORT_EMAIL, ...buildAvailabilityAlertEmail(input) },
    input.idempotencyKey,
    { maskRecipientInLog: true }
  );
}
