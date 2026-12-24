import type Stripe from "stripe";
import { getBookingEmailDetails } from "@/lib/booking-email-details";
import { getInvoiceLegalFooter, getLegalDocumentVersion, LEGAL_INFORMATION } from "@/lib/legal";
import { PHOTO_PACK_NAMES, PHOTO_PACK_TYPE } from "@/lib/photo-pack";
import { stripe } from "@/lib/stripe/config";

/**
 * Facture du pack, à part de celle de la garde et sans sa métadonnée
 * bookingInvoiceVersion : elle réutilise le paiement déjà encaissé, sans second
 * débit. Rejouable : chaque étape a sa clé d'idempotence.
 */
export async function ensurePhotoPackInvoice(
  paymentIntent: Stripe.PaymentIntent,
  booking: Parameters<typeof getBookingEmailDetails>[0] & { id: string; startDate: Date; endDate: Date }
) {
  if (paymentIntent.status !== "succeeded") return null;
  const customerId = typeof paymentIntent.customer === "string" ? paymentIntent.customer : paymentIntent.customer?.id;
  if (!customerId) throw new Error(`Client Stripe absent de ${paymentIntent.id}`);

  const key = `pack-invoice:${paymentIntent.id}`;
  const reference = `#${booking.id.slice(-8).toUpperCase()}`;
  const found = await stripe.invoices.search({ query: `metadata['paymentIntentId']:'${paymentIntent.id}'`, limit: 1 });
  let invoice = found.data[0] || await stripe.invoices.create({
    customer: customerId,
    auto_advance: false,
    collection_method: "charge_automatically",
    pending_invoice_items_behavior: "exclude",
    description: `${PHOTO_PACK_NAMES.fr}, réservation ${reference}, prestation ${LEGAL_INFORMATION.brandName} proposée par ${LEGAL_INFORMATION.commercialName}`,
    footer: getInvoiceLegalFooter(),
    custom_fields: [
      { name: "SIREN", value: LEGAL_INFORMATION.siren },
      { name: "SIRET", value: LEGAL_INFORMATION.siret },
      { name: "Réservation", value: reference },
    ],
    metadata: { type: PHOTO_PACK_TYPE, paymentIntentId: paymentIntent.id, legalVersion: getLegalDocumentVersion() },
  }, { idempotencyKey: `${key}:create` });

  if (invoice.status === "draft") {
    const draft = await stripe.invoices.retrieve(invoice.id, { expand: ["lines"] });
    if (draft.lines.data.length === 0) {
      await stripe.invoiceItems.create({
        customer: customerId,
        invoice: draft.id,
        amount: paymentIntent.amount_received,
        currency: paymentIntent.currency,
        description: `${PHOTO_PACK_NAMES.fr} (${getBookingEmailDetails(booking).petName}) · Réservation ${reference} · 8 à 10 photos livrées sous 72 h après la garde`,
        period: {
          start: Math.floor(booking.startDate.getTime() / 1000),
          end: Math.floor(booking.endDate.getTime() / 1000),
        },
        metadata: { type: PHOTO_PACK_TYPE },
      }, { idempotencyKey: `${key}:item` });
    }
    invoice = await stripe.invoices.finalizeInvoice(invoice.id, { auto_advance: false }, { idempotencyKey: `${key}:finalize` });
  }
  if (invoice.status === "open") {
    invoice = await stripe.invoices.attachPayment(
      invoice.id,
      { payment_intent: paymentIntent.id, expand: ["payments"] },
      { idempotencyKey: `${key}:attach` }
    );
  }
  if (invoice.status !== "paid") throw new Error(`La facture ${invoice.id} n'est pas acquittée (statut : ${invoice.status})`);
  const url = invoice.hosted_invoice_url || (await stripe.invoices.retrieve(invoice.id)).hosted_invoice_url || null;
  return { id: invoice.id, url };
}
