import type { NextRequest } from "next/server";

type StripeCheckoutLocale = "fr" | "en" | "es" | "de";

const supportedStripeLocales = new Set<string>(["fr", "en", "es", "de"] satisfies StripeCheckoutLocale[]);

export function getStripeCheckoutLocale(request: NextRequest): StripeCheckoutLocale | "auto" {
  const locale = request.cookies.get("site-locale")?.value;
  return locale && supportedStripeLocales.has(locale)
    ? (locale as StripeCheckoutLocale)
    : "auto";
}

export function getStripeReturnBaseUrl(request: NextRequest) {
  const forwardedHost = request.headers.get("x-forwarded-host");
  const forwardedProtocol = request.headers.get("x-forwarded-proto") || "https";
  const requestOrigin = forwardedHost
    ? `${forwardedProtocol}://${forwardedHost}`
    : request.nextUrl.origin;

  const configuredOrigins = [
    process.env.NEXT_PUBLIC_SITE_URL,
    process.env.NEXTAUTH_URL,
  ]
    .filter((origin): origin is string => Boolean(origin))
    .map((origin) => origin.replace(/\/$/, ""));

  return configuredOrigins.includes(requestOrigin)
    ? requestOrigin
    : configuredOrigins[0] || requestOrigin;
}
