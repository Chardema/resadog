import Image from "next/image";
import {
  ArrowRight,
  Award,
  CalendarCheck,
  Camera,
  CheckCircle2,
  Clock,
  Home,
  MapPin,
  PawPrint,
  ShieldCheck,
} from "lucide-react";
import { DisneyComparisonTable } from "@/components/disney/DisneyComparisonTable";
import { DisneyLanguageVersions } from "@/components/disney/DisneyLanguageVersions";
import { JsonLd } from "@/components/seo/JsonLd";
import { LocaleBookingLink, LocaleSync } from "@/components/seo/LocaleSync";
import {
  DISNEY_GALLERY_PHOTO_SRCS,
  DISNEY_HERO_PHOTO_SRC,
  getDisneyFaqItems,
  getInternationalDisneyJsonLd,
  INTERNATIONAL_DISNEY_PAGES,
} from "@/lib/disney-pages";
import type { InternationalDisneyLocale } from "@/lib/disney-pages/types";
import { withWordBreaks } from "@/lib/word-breaks";
import { DISNEY_PAGE_PATHS } from "@/lib/seo";

// Page Disneyland Paris en anglais, espagnol, allemand ou néerlandais. Le texte
// vient de src/lib/disney-pages/<langue>.ts ; la mise en page est commune.
const PROOF_ICONS = [Home, MapPin, Camera, ShieldCheck] as const;
const FR_PATH = DISNEY_PAGE_PATHS.fr;

export function DisneyLandingPage({ locale }: { locale: InternationalDisneyLocale }) {
  const content = INTERNATIONAL_DISNEY_PAGES[locale];
  const { hero, sidebar, gallery, services, areas, faq, finalCta } = content;
  const bookingLocale = content.bookingLocale;

  return (
    <div className="min-h-screen bg-[#FDFbf7] text-gray-950">
      <LocaleSync locale={bookingLocale} />

      <main data-no-translate lang={locale} className="pt-24 md:pt-32">
        <section className="border-b border-orange-100 bg-white">
          <div className="container mx-auto grid gap-10 px-6 py-14 lg:grid-cols-[1.25fr_0.75fr] lg:items-center">
            {/* min-w-0 : un mot plus large que l'écran (« Hundebetreuung ») ne doit pas
                élargir la colonne de la grille, ni le texte et les boutons avec elle. */}
            <div className="min-w-0">
              <DisneyLanguageVersions current={locale} label={content.languageVersionsLabel} />
              <div className="mb-4 flex flex-wrap items-center gap-2.5">
                <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-xs font-bold text-emerald-900">
                  <Award className="h-3.5 w-3.5 text-emerald-700" aria-hidden="true" />
                  {hero.credentialBadge}
                </span>
                <span className="inline-flex items-center gap-1.5 rounded-full border border-orange-200 bg-orange-50 px-3 py-1 text-xs font-semibold text-orange-800">
                  <MapPin className="h-3.5 w-3.5 text-orange-700" aria-hidden="true" />
                  {hero.locationBadge}
                </span>
              </div>

              <p className="text-sm font-bold uppercase tracking-wide text-orange-700">
                {hero.eyebrow}
              </p>
              <h1 className="mt-3 max-w-4xl text-4xl font-extrabold leading-tight text-gray-950 sm:text-5xl hyphens-manual [overflow-wrap:anywhere]">
                {withWordBreaks(hero.title)}
              </h1>
              <p className="mt-5 max-w-3xl text-lg leading-8 text-gray-600">
                {hero.lead.map((part, index) =>
                  typeof part === "string" ? (
                    part
                  ) : (
                    <strong key={index} className="font-semibold text-gray-900">
                      {part.strong}
                    </strong>
                  )
                )}
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
                <LocaleBookingLink
                  href="/booking"
                  locale={bookingLocale}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-gray-950 px-6 text-sm font-bold text-white transition-colors hover:bg-orange-800"
                >
                  <CalendarCheck className="h-4 w-4" aria-hidden="true" />
                  {hero.primaryCta}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </LocaleBookingLink>
                <LocaleBookingLink
                  href="/tarifs"
                  locale={bookingLocale}
                  className="inline-flex min-h-12 items-center justify-center rounded-lg border border-gray-200 bg-white px-6 text-sm font-bold text-gray-800 transition-colors hover:border-orange-200 hover:text-orange-700"
                >
                  {hero.pricingCta}
                </LocaleBookingLink>
              </div>
              {hero.bookingNote && <p className="mt-3 max-w-2xl text-xs leading-5 text-gray-600">{hero.bookingNote}</p>}

              <div className="mt-4">
                <LocaleBookingLink
                  href={FR_PATH}
                  locale="fr"
                  className="inline-flex items-center gap-2 rounded-lg border border-orange-200 bg-orange-50/70 px-3.5 py-2 text-xs sm:text-sm font-bold text-orange-900 transition-colors hover:bg-orange-100"
                >
                  <span aria-hidden="true">🇫🇷</span>
                  <span lang="fr">{hero.frenchVersion}</span>
                  <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                </LocaleBookingLink>
              </div>

              <p className="mt-4 max-w-2xl text-xs leading-5 text-gray-500">
                {hero.disclaimer}
              </p>

              <figure className="mt-8 overflow-hidden rounded-2xl border border-orange-100 bg-[#FDFbf7] shadow-sm">
                <div className="relative aspect-[16/10] w-full overflow-hidden bg-orange-50/50">
                  <Image
                    src={DISNEY_HERO_PHOTO_SRC}
                    alt={hero.photo.alt}
                    width={1200}
                    height={900}
                    priority
                    sizes="(max-width: 1024px) 100vw, 55vw"
                    className="h-full w-full object-cover"
                  />
                  <span className="absolute top-3 left-3 inline-flex items-center gap-1.5 rounded-full border border-orange-100 bg-white/95 px-3 py-1 text-xs font-bold text-orange-900 shadow-sm backdrop-blur-sm">
                    <Camera className="h-3.5 w-3.5 text-orange-700" aria-hidden="true" />
                    <span>{hero.photo.badge}</span>
                  </span>
                </div>
                {/* Grille plutôt que flex + shrink-0 : le lieu passe à la ligne au lieu de
                    sortir du cadre quand la légende a un mot long (allemand, 320 px). */}
                <figcaption className="grid grid-cols-[1fr_auto] items-center gap-3 px-4 py-2.5 text-xs font-medium text-gray-700">
                  <span>{hero.photo.caption}</span>
                  <span className="text-right font-bold text-orange-800">{hero.photoLocation}</span>
                </figcaption>
              </figure>
            </div>

            <aside className="min-w-0 rounded-lg border border-gray-200 bg-[#FDFbf7] p-5">
              <div className="flex items-center gap-3 border-b border-orange-100 pb-4">
                <div className="flex h-11 w-11 items-center justify-center rounded-lg bg-orange-800 text-white">
                  <PawPrint className="h-5 w-5" aria-hidden="true" />
                </div>
                <div>
                  <p className="text-sm font-bold text-gray-950">{sidebar.title}</p>
                  <p className="text-xs text-gray-500">{sidebar.subtitle}</p>
                </div>
              </div>

              <div className="mt-5 space-y-3">
                {sidebar.prices.map((price) => (
                  <div key={price.label} className="rounded-lg bg-white px-4 py-3 text-sm">
                    {/* Grille plutôt que flex + shrink-0 : le montant garde toute sa largeur
                        tant qu'il y a la place, puis passe à la ligne au lieu de sortir du
                        cadre (« +5 € / Tag bzw. 24 Std. » à 320 px). */}
                    <div className="grid grid-cols-[1fr_auto] items-center gap-4">
                      <span className="text-gray-700 font-medium">{price.label}</span>
                      <span className="font-bold text-gray-950 text-right">{price.value}</span>
                    </div>
                    {price.note && <p className="mt-0.5 text-xs text-gray-500">{price.note}</p>}
                  </div>
                ))}
              </div>

              <p className="mt-4 text-xs leading-5 text-gray-600">
                <strong className="font-semibold text-gray-900">{sidebar.clockTitle}</strong> {sidebar.clockText}
              </p>
              <LocaleBookingLink
                href="/tarifs"
                locale={bookingLocale}
                className="mt-3 inline-flex text-sm font-bold text-orange-700 underline underline-offset-4"
              >
                {sidebar.ratesLink}
              </LocaleBookingLink>
            </aside>
          </div>
        </section>

        <section className="container mx-auto px-6 py-10">
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {content.proofPoints.map((text, index) => {
              const Icon = PROOF_ICONS[index];
              return (
                <div key={text} className="rounded-lg border border-orange-100 bg-white p-5">
                  <Icon className="h-6 w-6 text-orange-600" aria-hidden="true" />
                  <p className="mt-3 text-sm font-bold text-gray-950">{text}</p>
                </div>
              );
            })}
          </div>
        </section>

        <section className="container mx-auto px-6 pb-12">
          <div className="mb-6 max-w-2xl">
            <p className="mb-1.5 inline-flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-orange-800">
              <Camera className="h-3.5 w-3.5 text-orange-700" aria-hidden="true" />
              <span>{gallery.eyebrow}</span>
            </p>
            <h2 className="text-2xl font-bold text-gray-950 sm:text-3xl">
              {gallery.title}
            </h2>
            <p className="mt-2 text-sm leading-6 text-gray-600 sm:text-base">
              {gallery.text}
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            {gallery.photos.map((photo, index) => (
              <figure
                key={DISNEY_GALLERY_PHOTO_SRCS[index]}
                className="group flex flex-col overflow-hidden rounded-2xl border border-orange-100 bg-white shadow-sm"
              >
                <div className="relative aspect-[4/3] w-full overflow-hidden bg-orange-50/50">
                  <Image
                    src={DISNEY_GALLERY_PHOTO_SRCS[index]}
                    alt={photo.alt}
                    width={800}
                    height={600}
                    sizes="(max-width: 640px) 100vw, 33vw"
                    className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                  />
                  <span className="absolute top-2.5 left-2.5 rounded-full border border-orange-100 bg-white/95 px-2.5 py-1 text-[11px] font-bold text-orange-900 shadow-sm backdrop-blur-sm">
                    {photo.badge}
                  </span>
                </div>
                <figcaption className="p-3.5 text-xs sm:text-sm font-medium leading-snug text-gray-700">
                  {photo.caption}
                </figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section className="border-y border-gray-100 bg-white">
          <div className="container mx-auto grid gap-10 px-6 py-14 lg:grid-cols-[0.9fr_1.1fr]">
            <div>
              <p className="text-sm font-bold uppercase tracking-wide text-orange-700">{services.eyebrow}</p>
              <h2 className="mt-3 text-3xl font-bold text-gray-950">
                {services.title}
              </h2>
              <p className="mt-4 text-base leading-7 text-gray-600">
                {services.text}
              </p>
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              {services.items.map((service) => (
                <article key={service.title} className="rounded-lg border border-gray-200 bg-[#FDFbf7] p-5">
                  <CheckCircle2 className="h-5 w-5 text-emerald-600" aria-hidden="true" />
                  <h3 className="mt-3 text-lg font-bold text-gray-950">{service.title}</h3>
                  <p className="mt-2 text-sm leading-6 text-gray-600">{service.text}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <DisneyComparisonTable locale={locale} title={content.comparisonTitle} />

        <section className="container mx-auto px-6 py-14">
          <div className="grid gap-6 lg:grid-cols-2">
            {content.sections.map((section) => (
              <article key={section.title} className="rounded-lg border border-gray-200 bg-white p-6">
                <h2 className="text-2xl font-bold text-gray-950">{section.title}</h2>
                <p className="mt-3 text-sm leading-7 text-gray-600">{section.body}</p>
                <ul className="mt-5 space-y-3">
                  {section.bullets.map((bullet) => (
                    <li key={bullet} className="flex gap-3 text-sm leading-6 text-gray-700">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-orange-600" aria-hidden="true" />
                      <span>{bullet}</span>
                    </li>
                  ))}
                </ul>
              </article>
            ))}
          </div>
        </section>

        <section className="border-y border-orange-100 bg-orange-50/60">
          <div className="container mx-auto grid gap-8 px-6 py-12 lg:grid-cols-[0.8fr_1.2fr] lg:items-start">
            <div>
              <div className="flex items-center gap-2 text-orange-700">
                <MapPin className="h-5 w-5" aria-hidden="true" />
                <p className="text-sm font-bold uppercase tracking-wide">{areas.eyebrow}</p>
              </div>
              <h2 className="mt-3 text-3xl font-bold text-gray-950">{areas.title}</h2>
              <p className="mt-4 text-sm leading-7 text-gray-600">
                {areas.text}
              </p>
            </div>

            <div className="flex flex-wrap gap-2">
              {areas.list.map((area) => (
                <span
                  key={area}
                  className="rounded-lg border border-orange-200 bg-white px-4 py-2 text-sm font-semibold text-gray-800"
                >
                  {area}
                </span>
              ))}
            </div>
          </div>
        </section>

        <section className="container mx-auto px-6 py-14">
          <div className="mb-8 flex items-center gap-3">
            <Clock className="h-6 w-6 text-orange-600" aria-hidden="true" />
            <h2 className="text-3xl font-bold text-gray-950">{faq.title}</h2>
          </div>

          <dl className="grid gap-4 lg:grid-cols-2">
            {getDisneyFaqItems(locale).map((item) => (
              <div key={item.question} className="rounded-lg border border-gray-200 bg-white p-6">
                <dt>
                  <h3 className="text-base font-bold text-gray-950">{item.question}</h3>
                </dt>
                <dd className="mt-3 text-sm leading-6 text-gray-600">{item.answer}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="container mx-auto px-6 pb-20">
          <div className="rounded-lg bg-gray-950 p-6 text-white md:p-8">
            <div className="grid gap-8 lg:grid-cols-[1fr_1fr] lg:items-center">
              <div>
                <h2 className="text-2xl font-bold">{finalCta.title}</h2>
                <p className="mt-3 text-sm leading-6 text-gray-300">
                  {finalCta.text}
                </p>
              </div>
              <div className="flex flex-col gap-3 sm:flex-row lg:justify-end">
                <LocaleBookingLink
                  href="/booking"
                  locale={bookingLocale}
                  className="inline-flex min-h-12 items-center justify-center gap-2 rounded-lg bg-white px-6 text-sm font-bold text-gray-950 transition-colors hover:bg-orange-50"
                >
                  {finalCta.button}
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </LocaleBookingLink>
                <LocaleBookingLink
                  href={FR_PATH}
                  locale="fr"
                  className="inline-flex min-h-12 items-center justify-center rounded-lg border border-white/20 px-6 text-sm font-bold text-white transition-colors hover:bg-white/10"
                >
                  <span lang="fr">{finalCta.frenchButton}</span>
                </LocaleBookingLink>
              </div>
            </div>
          </div>
        </section>
      </main>

      <JsonLd data={getInternationalDisneyJsonLd(locale)} />
    </div>
  );
}
