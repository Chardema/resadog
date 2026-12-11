import { describe, expect, it } from "vitest";
import { createStripeClient, resolveStripeTestEndpoint } from "@/lib/stripe/config";

// Garde du point d'accès Stripe de test : aucune requête réseau, le client est
// seulement construit.
// getApiField existe à l'exécution mais n'est pas typé.
const apiField = (client: unknown, name: string) => (client as { getApiField(name: string): unknown }).getApiField(name);
const testKey = { STRIPE_SECRET_KEY: "sk_test_dummy" };
const mock = { ...testKey, STRIPE_API_HOST: "127.0.0.1", STRIPE_API_PORT: "12111", STRIPE_API_PROTOCOL: "http" };

describe("point d'accès Stripe de test", () => {
  it("est ignoré quand aucune variable n'est posée", () => {
    expect(resolveStripeTestEndpoint(testKey)).toBeNull();
    const client = createStripeClient(testKey);
    expect(apiField(client, "host")).toBe("api.stripe.com");
  });

  it("redirige le client vers stripe-mock en local", () => {
    expect(resolveStripeTestEndpoint(mock)).toEqual({ host: "127.0.0.1", port: 12111, protocol: "http" });
    const client = createStripeClient(mock);
    expect(apiField(client, "host")).toBe("127.0.0.1");
    expect(apiField(client, "port")).toBe(12111);
    expect(apiField(client, "protocol")).toBe("http");
  });

  it("prend http par défaut", () => {
    expect(resolveStripeTestEndpoint({ ...mock, STRIPE_API_PROTOCOL: undefined })?.protocol).toBe("http");
  });

  it("est refusé en production (VERCEL_ENV)", () => {
    expect(() => resolveStripeTestEndpoint({ ...mock, VERCEL_ENV: "production" })).toThrow(/production/);
    expect(() => createStripeClient({ ...mock, VERCEL_ENV: "production" })).toThrow();
  });

  it("reste possible avec NODE_ENV=production hors Vercel (next start local)", () => {
    expect(resolveStripeTestEndpoint({ ...mock, NODE_ENV: "production" })).not.toBeNull();
    expect(resolveStripeTestEndpoint({ ...mock, VERCEL_ENV: "preview" })).not.toBeNull();
  });

  it("est refusé avec une clé live", () => {
    expect(() => resolveStripeTestEndpoint({ ...mock, STRIPE_SECRET_KEY: "sk_live_dummy" })).toThrow(/live/);
    expect(() => resolveStripeTestEndpoint({ ...mock, STRIPE_SECRET_KEY: "sk_live_dummy", VERCEL_ENV: "preview" })).toThrow(/live/);
  });

  it("est refusé hors boucle locale ou avec une valeur invalide", () => {
    expect(() => resolveStripeTestEndpoint({ ...mock, STRIPE_API_HOST: "api.stripe.com" })).toThrow(/boucle locale/);
    expect(() => resolveStripeTestEndpoint({ ...mock, STRIPE_API_HOST: undefined })).toThrow(/boucle locale/);
    expect(() => resolveStripeTestEndpoint({ ...mock, STRIPE_API_PORT: "abc" })).toThrow(/port/);
    expect(() => resolveStripeTestEndpoint({ ...mock, STRIPE_API_PORT: undefined })).toThrow(/port/);
    expect(() => resolveStripeTestEndpoint({ ...mock, STRIPE_API_PROTOCOL: "ftp" })).toThrow(/protocol|http/);
  });
});
