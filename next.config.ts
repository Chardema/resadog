import type { NextConfig } from "next";

const isDevelopment = process.env.NODE_ENV !== "production";

// Les domaines Google (gtag / Google Ads) ne sont sollicités qu'après
// consentement « Tout accepter » : gtag.js n'est pas chargé avant.
const contentSecurityPolicy = [
  "default-src 'self'",
  "base-uri 'self'",
  "object-src 'none'",
  "frame-ancestors 'none'",
  "form-action 'self' https://checkout.stripe.com",
  `script-src 'self' 'unsafe-inline'${isDevelopment ? " 'unsafe-eval'" : ""} https://js.stripe.com https://www.googletagmanager.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com https://www.google.com`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "font-src 'self' data:",
  "connect-src 'self' https://api.stripe.com https://checkout.stripe.com https://uploadthing.com https://*.uploadthing.com https://utfs.io https://*.utfs.io https://www.googletagmanager.com https://www.google-analytics.com https://*.google-analytics.com https://*.analytics.google.com https://www.googleadservices.com https://googleads.g.doubleclick.net https://pagead2.googlesyndication.com https://www.google.com https://google.com https://*.doubleclick.net https://www.google.fr",
  "frame-src https://js.stripe.com https://hooks.stripe.com https://checkout.stripe.com https://www.google.com/maps https://td.doubleclick.net https://www.googletagmanager.com https://*.doubleclick.net",
  "worker-src 'self' blob:",
  "manifest-src 'self'",
].join("; ");

const nextConfig: NextConfig = {
  experimental: {
    // Plusieurs layouts racine (src/app/(site), (en), (admin)) : la 404 des
    // URL inconnues est src/app/global-not-found.tsx.
    globalNotFound: true,
  },
  outputFileTracingIncludes: {
    "/api/admin/quotes/cat-visits/*": ["./public/logo-mark.png", "./public/fonts/devis/**"],
  },
  images: {
    remotePatterns: [
      { protocol: "https", hostname: "utfs.io" },
      { protocol: "https", hostname: "*.utfs.io" },
      { protocol: "https", hostname: "*.ufs.sh" },
      { protocol: "https", hostname: "uploadthing.com" },
      { protocol: "https", hostname: "*.uploadthing.com" },
      { protocol: "https", hostname: "*.googleusercontent.com" },
    ],
  },
  async redirects() {
    return [
      { source: "/services", destination: "/#services", permanent: true },
      { source: "/contact", destination: "/#nous-trouver", permanent: true },
      // Doublon fusionné dans la page pilier chat (cannibalisation) : 308.
      { source: "/visite-chat-domicile-77", destination: "/garde-chat-77", permanent: true },
      // Racines de langue sans page : on envoie vers la page de la langue.
      // Temporaire (307) pour pouvoir créer un accueil /en, /es... plus tard.
      { source: "/en", destination: "/en/dog-boarding-disneyland-paris", permanent: false },
      { source: "/es", destination: "/es/guarderia-perros-disneyland-paris", permanent: false },
      { source: "/de", destination: "/de/hundebetreuung-disneyland-paris", permanent: false },
      { source: "/nl", destination: "/nl/hondenopvang-disneyland-parijs", permanent: false },
    ];
  },
  async headers() {
    return [
      {
        source: "/auth/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, max-age=0, must-revalidate",
          },
          // Non bloqué dans robots.txt : Google doit pouvoir lire ce noindex
          // pour retirer de l'index les /auth/signup?rwg_token=...
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow",
          },
        ],
      },
      {
        source: "/booking/:path*",
        headers: [
          {
            key: "X-Robots-Tag",
            value: "noindex, nofollow",
          },
        ],
      },
      // Page privée de suivi : jamais en cache, jamais indexée (C33). Non
      // bloquée dans robots.txt, comme /auth, pour que le noindex soit lu.
      {
        source: "/suivi",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/api/suivi/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      // Liens de l'alerte de disponibilité : mêmes règles que le suivi.
      {
        source: "/alerte/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/api/alertes-disponibilite/:path*",
        headers: [
          { key: "Cache-Control", value: "private, no-store, max-age=0" },
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
      {
        source: "/api/auth/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, max-age=0, must-revalidate",
          },
        ],
      },
      {
        source: "/subscriptions",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, max-age=0, must-revalidate",
          },
        ],
      },
      {
        source: "/:path*",
        headers: [
          {
            key: "X-Content-Type-Options",
            value: "nosniff",
          },
          {
            key: "X-Frame-Options",
            value: "DENY",
          },
          {
            key: "X-XSS-Protection",
            value: "1; mode=block",
          },
          {
            key: "Strict-Transport-Security",
            value: "max-age=31536000; includeSubDomains; preload",
          },
          {
            key: "Referrer-Policy",
            value: "strict-origin-when-cross-origin",
          },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value: contentSecurityPolicy,
          },
        ],
      },
    ];
  },
};

export default nextConfig;
