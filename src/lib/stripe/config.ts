import Stripe from "stripe";

type StripeTestEndpoint = {
  host: string;
  port: number;
  protocol: "http" | "https";
};

type StripeEndpointEnvironment = Record<string, string | undefined>;

const LOOPBACK_HOSTS = ["127.0.0.1", "localhost", "::1"];

// Point d'accès Stripe de test (stripe-mock en local ou en CI). Variables
// STRIPE_API_HOST, STRIPE_API_PORT et STRIPE_API_PROTOCOL :
// - absentes : ignorées, le client garde l'adresse officielle de Stripe ;
// - refusées (erreur) si VERCEL_ENV=production (règle « production » du dépôt,
//   NODE_ENV vaut « production » aussi pour `next start` en local), si la clé
//   commence par sk_live, ou si l'hôte n'est pas la boucle locale.
export function resolveStripeTestEndpoint(
  environment: StripeEndpointEnvironment = process.env,
): StripeTestEndpoint | null {
  const { STRIPE_API_HOST: host, STRIPE_API_PORT: port, STRIPE_API_PROTOCOL: protocol } = environment;
  if (!host && !port && !protocol) return null;

  if (environment.VERCEL_ENV === "production") {
    throw new Error("STRIPE_API_HOST, STRIPE_API_PORT et STRIPE_API_PROTOCOL sont refusées en production.");
  }
  if (environment.STRIPE_SECRET_KEY?.startsWith("sk_live")) {
    throw new Error("STRIPE_API_HOST, STRIPE_API_PORT et STRIPE_API_PROTOCOL sont refusées avec une clé live.");
  }
  if (!host || !LOOPBACK_HOSTS.includes(host)) {
    throw new Error("STRIPE_API_HOST doit désigner la boucle locale (127.0.0.1, localhost ou ::1).");
  }
  const portNumber = Number(port);
  if (!Number.isInteger(portNumber) || portNumber < 1 || portNumber > 65535) {
    throw new Error("STRIPE_API_PORT doit être un numéro de port valide.");
  }
  if (protocol !== undefined && protocol !== "http" && protocol !== "https") {
    throw new Error("STRIPE_API_PROTOCOL doit valoir http ou https.");
  }
  return { host, port: portNumber, protocol: protocol ?? "http" };
}

export function createStripeClient(environment: StripeEndpointEnvironment = process.env) {
  return new Stripe(environment.STRIPE_SECRET_KEY!, {
    typescript: true,
    ...resolveStripeTestEndpoint(environment),
  });
}

export const stripe = createStripeClient();
