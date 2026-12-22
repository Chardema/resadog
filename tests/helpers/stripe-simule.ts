import Stripe from "stripe";

// Stripe simulé en mémoire : juste ce qu'il faut pour suivre un paiement de
// bout en bout (page, autorisation, capture, remboursement, facture), avec les
// clés d'idempotence. Aucune requête réseau.

type Intent = {
  id: string;
  object: "payment_intent";
  status: "requires_capture" | "succeeded" | "canceled" | "requires_payment_method";
  amount: number;
  amount_received: number;
  currency: string;
  customer: string | null;
  metadata: Record<string, string>;
  payment_method: string | null;
  latest_charge: { payment_method_details: { card: { capture_before: number } } } | null;
};
type Session = {
  id: string;
  object: "checkout.session";
  status: "open" | "complete" | "expired";
  url: string | null;
  payment_intent: string | null;
  metadata: Record<string, string>;
  params: Record<string, unknown> & { payment_intent_data?: { capture_method?: string; metadata?: Record<string, string> } };
};
type Refund = { id: string; object: "refund"; payment_intent: string; amount: number; status: string; metadata: Record<string, string> };
type Invoice = { id: string; customer: string; status: string; hosted_invoice_url: string | null; metadata: Record<string, string>; lines: { data: unknown[] } };

export function createFakeStripe() {
  const intents = new Map<string, Intent>();
  const sessions = new Map<string, Session>();
  const refunds: Refund[] = [];
  const invoices: Invoice[] = [];
  const done = new Map<string, unknown>();
  const calls: { method: string; id?: string; key?: string; params?: unknown }[] = [];
  let counter = 0;
  // Panne à venir, par appel : { "paymentIntents.capture": erreur ou fonction }.
  const failures = new Map<string, () => void>();
  let refundStatus = "succeeded";

  const id = (prefix: string) => `${prefix}_test_${(counter += 1)}`;
  const invalid = (message: string) => new Stripe.errors.StripeInvalidRequestError({ type: "invalid_request_error", message });
  const get = <T>(map: Map<string, T>, key: string): T => {
    const value = map.get(key);
    if (!value) throw invalid(`Objet inconnu : ${key}`);
    return value;
  };
  const run = async <T>(method: string, target: string | undefined, params: unknown, key: string | undefined, action: () => T): Promise<T> => {
    calls.push({ method, id: target, key, params });
    failures.get(method)?.();
    if (key && done.has(key)) return structuredClone(done.get(key)) as T;
    const result = action();
    if (key) done.set(key, structuredClone(result));
    return structuredClone(result);
  };
  type Options = { idempotencyKey?: string };

  const addIntent = (input: Partial<Intent> & { amount: number }) => {
    const status = input.status ?? "requires_capture";
    const intent: Intent = {
      id: id("pi"), object: "payment_intent", currency: "eur", customer: "cus_test", metadata: {}, payment_method: "pm_test",
      latest_charge: { payment_method_details: { card: { capture_before: Math.floor(Date.now() / 1000) + 6 * 86400 } } },
      ...input, status, amount_received: status === "succeeded" ? input.amount : 0,
    };
    intents.set(intent.id, intent);
    return intent;
  };

  const api = {
    webhooks: new Stripe("sk_test_dummy").webhooks,
    checkout: {
      sessions: {
        create: (params: Session["params"] & { metadata: Record<string, string> }, options?: Options) =>
          run("checkout.sessions.create", undefined, params, options?.idempotencyKey, () => {
            const session: Session = { id: id("cs"), object: "checkout.session", status: "open", url: "https://checkout.example.test/pack", payment_intent: null, metadata: params.metadata, params };
            sessions.set(session.id, session);
            return session;
          }),
        retrieve: (target: string) => run("checkout.sessions.retrieve", target, null, undefined, () => get(sessions, target)),
        expire: (target: string) => run("checkout.sessions.expire", target, null, undefined, () => {
          const session = get(sessions, target);
          if (session.status !== "open") throw invalid("Page déjà fermée");
          session.status = "expired";
          return session;
        }),
      },
    },
    paymentIntents: {
      retrieve: (target: string) => run("paymentIntents.retrieve", target, null, undefined, () => get(intents, target)),
      capture: (target: string, params: { amount_to_capture?: number }, options?: Options) =>
        run("paymentIntents.capture", target, params, options?.idempotencyKey, () => {
          const intent = get(intents, target);
          if (intent.status !== "requires_capture") throw invalid(`Capture impossible : ${intent.status}`);
          intent.status = "succeeded";
          intent.amount_received = params?.amount_to_capture ?? intent.amount;
          return intent;
        }),
      cancel: (target: string, _params: unknown, options?: Options) =>
        run("paymentIntents.cancel", target, null, options?.idempotencyKey, () => {
          const intent = get(intents, target);
          if (intent.status === "succeeded") throw invalid("Annulation impossible");
          intent.status = "canceled";
          return intent;
        }),
    },
    paymentMethods: { retrieve: async () => ({ id: "pm_test", card: { last4: "4242", brand: "visa" } }) },
    refunds: {
      list: ({ payment_intent }: { payment_intent: string }) =>
        run("refunds.list", payment_intent, null, undefined, () => ({ data: refunds.filter((refund) => refund.payment_intent === payment_intent).reverse() })),
      create: (params: { payment_intent: string; amount?: number; metadata?: Record<string, string> }, options?: Options) =>
        run("refunds.create", params.payment_intent, params, options?.idempotencyKey, () => {
          const refund: Refund = {
            id: id("re"), object: "refund", payment_intent: params.payment_intent,
            amount: params.amount ?? get(intents, params.payment_intent).amount_received, status: refundStatus, metadata: params.metadata ?? {},
          };
          refunds.push(refund);
          return refund;
        }),
    },
    invoices: {
      search: ({ query }: { query: string }) => run("invoices.search", undefined, null, undefined, () => ({ data: invoices.filter((invoice) => query.includes(`'${invoice.metadata.paymentIntentId}'`)) })),
      create: (params: { customer: string; metadata: Record<string, string> }, options?: Options) =>
        run("invoices.create", undefined, params, options?.idempotencyKey, () => {
          const invoice: Invoice = { id: id("in"), customer: params.customer, status: "draft", hosted_invoice_url: null, metadata: params.metadata, lines: { data: [] } };
          invoices.push(invoice);
          return invoice;
        }),
      retrieve: (target: string) => run("invoices.retrieve", target, null, undefined, () => invoices.find((invoice) => invoice.id === target)!),
      finalizeInvoice: (target: string, _params: unknown, options?: Options) => run("invoices.finalizeInvoice", target, null, options?.idempotencyKey, () => {
        const invoice = invoices.find((item) => item.id === target)!;
        invoice.status = "open";
        invoice.hosted_invoice_url = `https://invoice.example.test/${target}`;
        return invoice;
      }),
      attachPayment: (target: string, _params: unknown, options?: Options) => run("invoices.attachPayment", target, null, options?.idempotencyKey, () => {
        const invoice = invoices.find((item) => item.id === target)!;
        invoice.status = "paid";
        return invoice;
      }),
    },
    invoiceItems: {
      create: (params: { invoice: string; amount: number }, options?: Options) => run("invoiceItems.create", params.invoice, params, options?.idempotencyKey, () => {
        invoices.find((item) => item.id === params.invoice)!.lines.data.push(params);
        return { id: id("ii") };
      }),
    },
  };

  return {
    api,
    calls,
    failures,
    intents,
    sessions,
    refunds,
    addIntent,
    setRefundStatus: (status: string) => { refundStatus = status; },
    /** Le client saisit sa carte : la page se termine et le paiement existe. */
    pay(sessionId: string) {
      const session = get(sessions, sessionId);
      const intent = addIntent({
        amount: (session.params as { line_items: { price_data: { unit_amount: number } }[] }).line_items[0].price_data.unit_amount,
        status: session.params.payment_intent_data?.capture_method === "manual" ? "requires_capture" : "succeeded",
        metadata: session.params.payment_intent_data?.metadata ?? {},
      });
      session.status = "complete";
      session.payment_intent = intent.id;
      return { session: structuredClone(session), intent: structuredClone(intent) };
    },
    count: (method: string, target?: string) => calls.filter((call) => call.method === method && (!target || call.id === target)).length,
    reset() {
      calls.length = 0;
      failures.clear();
      refundStatus = "succeeded";
    },
  };
}
