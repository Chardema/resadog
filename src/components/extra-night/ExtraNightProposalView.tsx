"use client";

import Link from "next/link";
import { Check, ChevronLeft, Clock3, ShieldCheck, X } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { formatAlertDateSpan } from "@/lib/availability-alert-texts";
import { formatClockTime } from "@/lib/booking-locale-format";
import type { ExtraNightSide } from "@/lib/pricing";
import {
  extraNightPrice,
  extraNightText,
  formatExtraNightDay,
  formatNightDates,
  type ExtraNightTextKey,
} from "@/lib/extra-night-texts";

// Page de la nuit supplémentaire (planche 18, écrans 4 à 6). Textes du
// dictionnaire extra-night-texts, hors traduction automatique de la page.

export type ExtraNightProposalState = "OFFER" | "PENDING" | "APPLIED" | "UNAVAILABLE" | "FAILED" | "ISOLATED" | "CLOSED";

export type ExtraNightProposalOption = {
  side: ExtraNightSide;
  startDate: string;
  endDate: string;
  nightStart: string;
  nightEnd: string;
  nightFullCents: number;
  nightCents: number;
  nightDiscountCents: number;
  priceBeforeDiscountsCents: number;
  discountAmountCents: number;
  newTotalCents: number;
  amountDueCents: number;
  otherDiscountBetter: boolean;
};

const SIDE_PARAM: Record<ExtraNightSide, string> = { BEFORE: "avant", AFTER: "apres" };
const MINUS = "−";

const Pill = ({ children, className }: { children: React.ReactNode; className: string }) => (
  <span className={`inline-flex max-w-full items-center gap-1.5 rounded-full px-3 py-1 text-sm font-semibold ${className}`}>{children}</span>
);

export function ExtraNightProposalView({
  state,
  petName,
  original,
  startTime,
  endTime,
  options,
  selectedSide,
  action,
  path,
}: {
  state: ExtraNightProposalState;
  petName: string;
  original: { startDate: string; endDate: string; totalCents: number };
  startTime: string | null;
  endTime: string | null;
  options: ExtraNightProposalOption[];
  selectedSide: ExtraNightSide | null;
  action: string;
  path: string;
}) {
  const { locale } = useLanguage();
  const t = (key: ExtraNightTextKey, values?: Record<string, string>) => extraNightText(locale, key, values);
  const price = (cents: number) => extraNightPrice(cents, locale);
  const span = (startDate: string, endDate: string) => formatAlertDateSpan(startDate, endDate, locale);
  const at = (dateKey: string, time: string | null) => time
    ? t("atParis", { date: formatExtraNightDay(dateKey, locale), heure: formatClockTime(time, locale) })
    : formatExtraNightDay(dateKey, locale);
  const option = options.find((candidate) => candidate.side === selectedSide) ?? null;

  const row = (label: React.ReactNode, value: React.ReactNode, strong = false) => (
    <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-0.5 py-1.5">
      <dt className={strong ? "font-bold text-gray-950" : "text-gray-600"}>{label}</dt>
      <dd className="ml-auto text-right font-bold text-gray-950">{value}</dd>
    </div>
  );
  const struck = (cents: number) => <s className="ml-2 font-medium text-gray-500">{price(cents)}</s>;
  const linked = `${petName} · ${span(original.startDate, original.endDate)} (${price(original.totalCents)})`;

  const viewBooking = (
    <Link href="/dashboard" className="flex min-h-14 w-full items-center justify-center rounded-xl border border-gray-300 bg-white px-4 text-center text-lg font-bold text-gray-950 hover:bg-gray-50">
      {t("viewBooking")}
    </Link>
  );

  let content: React.ReactNode;
  let footer: React.ReactNode = viewBooking;

  if (state === "OFFER" && option) {
    const nights = formatNightDates(option.nightStart, option.nightEnd, locale);
    const newTotalCents = original.totalCents + option.amountDueCents;
    const payable = option.amountDueCents > 0;
    content = (
      <section className="mt-5 rounded-2xl border-2 border-amber-400/70 bg-white p-4">
        <Pill className="bg-emerald-50 text-emerald-800"><Check className="h-4 w-4 shrink-0" />{t("placeChecked")}</Pill>
        <h2 className="mt-3 text-xl font-bold leading-snug text-gray-950">{t("proposalTitle", nights)}</h2>
        {options.length > 1 && (
          <div className="mt-3 grid grid-cols-2 gap-2">
            {options.map((candidate) => {
              const active = candidate.side === option.side;
              return (
                <Link
                  key={candidate.side}
                  href={`${path}?cote=${SIDE_PARAM[candidate.side]}`}
                  replace
                  scroll={false}
                  aria-current={active ? "true" : undefined}
                  className={`flex min-h-12 flex-col items-center justify-center rounded-xl border px-2 py-1.5 text-center text-sm leading-tight ${active ? "border-2 border-orange-800 bg-orange-50 font-bold text-orange-900" : "border-gray-300 bg-white text-gray-900"}`}
                >
                  <span>{t(candidate.side === "BEFORE" ? "before" : "after")}</span>
                  <span>{span(candidate.nightStart, candidate.nightEnd)}</span>
                </Link>
              );
            })}
          </div>
        )}
        <dl className="mt-3 rounded-xl border border-gray-200 px-4 py-2 text-base">
          {row(t("linkedBooking"), linked)}
          {row(
            t("newTimes"),
            option.side === "BEFORE"
              ? <>{t("arrival")} {at(option.startDate, startTime)}</>
              : <>{t("departure")} {at(option.endDate, endTime)}</>
          )}
          {option.otherDiscountBetter
            ? row(<>{t("addedNight")} {t("notCombined")}</>, <s className="text-gray-500">{MINUS}{price(option.nightDiscountCents)}</s>)
            : row(t("addedNight"), <>{price(option.nightCents)}{struck(option.nightFullCents)}</>)}
          {payable && row(t("complement"), price(option.amountDueCents), true)}
          {row(t("newTotal"), price(newTotalCents), true)}
        </dl>
        {option.otherDiscountBetter && (
          <div className="mt-3 rounded-xl bg-[#f6eee2] p-4 text-base">
            <p className="font-bold text-gray-950">{t("bestBenefit")}</p>
            <dl className="mt-1">
              {row(t("longStay"), `${MINUS}${price(option.discountAmountCents)}`)}
              {row(t("totalApplied"), price(option.priceBeforeDiscountsCents - option.discountAmountCents), true)}
            </dl>
            <p className="mt-2 text-sm leading-5 text-gray-700">{t("nonCumul")}</p>
            <p className="mt-2 leading-6 text-gray-900">{t("n5", { total: price(newTotalCents) })}</p>
          </div>
        )}
      </section>
    );
    footer = (
      <>
        <form method="POST" action={action}>
          <input type="hidden" name="side" value={option.side} />
          <button type="submit" className="min-h-14 w-full rounded-xl bg-orange-800 px-4 text-lg font-bold text-white hover:bg-orange-900">
            {payable ? t("payButton", { prix: price(option.amountDueCents) }) : t("requestButton")}
          </button>
        </form>
        <Link href="/dashboard" className="mt-2 flex min-h-14 w-full items-center justify-center rounded-xl border border-gray-300 bg-white px-4 text-center text-lg font-bold text-gray-950 hover:bg-gray-50">
          {t("keepOriginal")}
        </Link>
      </>
    );
  } else if (state === "PENDING") {
    content = (
      <p role="status" className="mt-5 flex gap-3 rounded-2xl bg-amber-50 p-4 text-base font-bold leading-6 text-amber-950">
        <Clock3 className="mt-1 h-5 w-5 shrink-0" />
        <span>{t("n4b")}</span>
      </p>
    );
  } else if (state === "APPLIED") {
    content = (
      <>
        <p role="status" className="mt-5 flex gap-3 rounded-2xl bg-emerald-50 p-4 text-base font-bold leading-6 text-emerald-900">
          <Check className="mt-1 h-5 w-5 shrink-0" />
          <span>{t("addedNight")}</span>
        </p>
        <dl className="mt-4 rounded-2xl border border-gray-200 bg-white px-4 py-2 text-base">
          {row(t("arrival"), at(original.startDate, startTime))}
          {row(t("departure"), at(original.endDate, endTime))}
          {row(t("newTotal"), price(original.totalCents), true)}
        </dl>
      </>
    );
  } else if (state === "ISOLATED") {
    content = (
      <p role="status" className="mt-5 flex gap-3 rounded-2xl bg-amber-50 p-4 text-base leading-6 text-amber-950">
        <ShieldCheck className="mt-1 h-5 w-5 shrink-0" />
        <span>{t("isolated")}</span>
      </p>
    );
  } else {
    const message = state === "UNAVAILABLE" ? t("n3") : state === "FAILED" ? t("n4") : null;
    content = (
      <section className="mt-5 rounded-2xl bg-white p-4 shadow-sm">
        <Pill className="bg-stone-200 text-stone-800"><X className="h-4 w-4 shrink-0" />{t("unavailableBadge")}</Pill>
        <h2 className="mt-3 text-xl font-bold leading-snug text-gray-950">{t("unchangedTitle")}</h2>
        {message && <p role="status" className="mt-2 text-base leading-6 text-gray-700">{message}</p>}
        <dl className="mt-3 rounded-xl border border-gray-200 px-4 py-2 text-base">
          {row(t("keptBooking"), span(original.startDate, original.endDate))}
        </dl>
      </section>
    );
  }

  return (
    <div data-no-translate className="min-h-screen bg-[#FDFbf7] px-5 pb-32 pt-28 md:pb-16 md:pt-36">
      <div className="mx-auto w-full max-w-lg">
        <Link href="/dashboard" className="inline-flex min-h-11 items-center gap-1 text-base font-semibold text-orange-800">
          <ChevronLeft className="h-4 w-4" />
          {t("viewBooking")}
        </Link>
        <h1 className="mt-2 text-2xl font-extrabold leading-tight text-gray-950">{t("title")}</h1>
        <p className="mt-1 text-base text-gray-600">{petName} · {span(original.startDate, original.endDate)}</p>
        {content}
        {/* Dans le flux : la barre de navigation mobile du site reste libre. */}
        <div className="mt-6">{footer}</div>
      </div>
    </div>
  );
}
