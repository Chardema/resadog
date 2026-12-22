"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { CheckCircle2, Copy, Gift } from "lucide-react";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { labelColon } from "@/lib/booking-locale-format";
import { REFERRAL_AMOUNT, type ReferralRefusal, type ReferrerStatus } from "@/lib/parrainage";
import { formatReferralDate, formatReferralDeadline, getReferralText, referralPrice, type ReferralTextKey } from "@/lib/parrainage-texts";

// Page « Parrainer un proche » (planche 20). Le parrain ne voit que le statut
// de chaque parrainage et, pour un crédit, son code et son échéance : ni nom
// ni dates de la garde de son proche.

export type ReferralViewRow = {
  id: string;
  status: ReferrerStatus;
  credit: { code: string; amount: number; issuedAt: string; expiresAt: string } | null;
};

type Props = {
  code: string;
  sharedCode: string;
  offer: { active: boolean; expiresAt: string; reason: "EXPIRED" | "NOT_FIRST" | null } | null;
  rows: ReferralViewRow[];
};

const REFUSAL_TEXT: Record<ReferralRefusal, ReferralTextKey> = {
  INVALID: "invalid",
  OWN_CODE: "p3b",
  ALREADY_REFERRED: "alreadyReferred",
  NOT_FIRST: "p3c",
};

const STATUS_TEXT: Record<ReferrerStatus, ReferralTextKey> = {
  PENDING: "p5a",
  AVAILABLE: "p5b",
  USED: "p5Used",
  CANCELLED: "p5c",
  EXPIRED: "p5d",
};

const STATUS_BADGE: Partial<Record<ReferrerStatus, { key: ReferralTextKey; className: string }>> = {
  PENDING: { key: "pending", className: "bg-amber-100 text-amber-800" },
  AVAILABLE: { key: "active", className: "bg-emerald-100 text-emerald-800" },
  CANCELLED: { key: "cancelled", className: "bg-gray-100 text-gray-700" },
};

export function ReferralView({ code, sharedCode, offer, rows }: Props) {
  const { locale } = useLanguage();
  const router = useRouter();
  const t = (key: ReferralTextKey, values?: Record<string, string>) => getReferralText(locale, key, values);
  const [copied, setCopied] = useState(false);
  const [input, setInput] = useState(sharedCode);
  const [refusal, setRefusal] = useState<ReferralRefusal | null>(null);
  const [pending, setPending] = useState(false);

  const available = rows
    .filter((row) => row.status === "AVAILABLE" && row.credit)
    .reduce((sum, row) => sum + (row.credit?.amount ?? 0), 0);

  async function copyLink() {
    const link = `${window.location.origin}/dashboard/parrainage?${new URLSearchParams({ code })}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  async function attach(event: React.FormEvent) {
    event.preventDefault();
    if (!input.trim() || pending) return;
    setPending(true);
    setRefusal(null);
    try {
      const response = await fetch("/api/parrainage", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code: input }),
      });
      const result = await response.json().catch(() => null) as { ok?: boolean; reason?: ReferralRefusal } | null;
      if (result?.ok) router.refresh();
      else setRefusal(result?.reason && result.reason in REFUSAL_TEXT ? result.reason : "INVALID");
    } finally {
      setPending(false);
    }
  }

  return (
    <main data-no-translate className="mx-auto w-full max-w-2xl space-y-5 px-4 py-8 text-gray-800 sm:py-12">
      <header className="flex items-start gap-3">
        <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-md bg-orange-50 text-orange-700">
          <Gift className="h-6 w-6" aria-hidden />
        </span>
        <div>
          <h1 className="text-2xl font-extrabold text-gray-950">{t("title")}</h1>
          <p className="mt-1 text-sm text-gray-600">{t("subtitle")}</p>
        </div>
      </header>

      <section className="space-y-3 rounded-2xl border border-orange-100 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-gray-500">{t("code")}</p>
            <p className="font-mono text-xl font-bold tracking-wider text-gray-950">{code}</p>
          </div>
          <button
            type="button"
            onClick={copyLink}
            className="inline-flex min-h-11 items-center gap-2 rounded-lg bg-orange-800 px-4 py-2 text-sm font-bold text-white hover:bg-orange-900"
          >
            {copied ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <Copy className="h-4 w-4" aria-hidden />}
            {copied ? t("copied") : t("copyLink")}
          </button>
        </div>
        <p className="text-sm">{t("p1")}</p>
        <p className="text-sm text-gray-600">{t("p2")}</p>
      </section>

      <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="text-lg font-extrabold text-gray-950">{t("listTitle")}</h2>
          {available > 0 && (
            <p className="text-sm font-semibold text-emerald-700">
              {t("creditAvailable", { montant: referralPrice(available, locale) })}
            </p>
          )}
        </div>
        {rows.length === 0 ? null : (
          <ul className="divide-y divide-gray-100">
            {rows.map((row) => {
              const badge = STATUS_BADGE[row.status];
              return (
                <li key={row.id} className="space-y-1 py-3 text-sm">
                  <div className="flex flex-wrap items-center gap-2">
                    {badge && <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${badge.className}`}>{t(badge.key)}</span>}
                    <span className="font-semibold text-gray-900">{t(STATUS_TEXT[row.status])}</span>
                  </div>
                  {row.status === "CANCELLED" && <p className="text-gray-600">{t("cancelledNote")}</p>}
                  {/* Expiré : montant et échéance du crédit ; sans crédit, aucune date du proche n'est exposée. */}
                  {row.status === "EXPIRED" && (
                    <p className="text-gray-600">
                      {row.credit
                        ? t("expiredCreditNote", { montant: referralPrice(row.credit.amount, locale), expiration: formatReferralDeadline(row.credit.expiresAt, locale) })
                        : t("expiredNoCreditNote", { montant: referralPrice(REFERRAL_AMOUNT, locale) })}
                    </p>
                  )}
                  {row.credit && row.status === "AVAILABLE" && (
                    <>
                      <p>{t("p4", { montant: referralPrice(row.credit.amount, locale), expiration: formatReferralDeadline(row.credit.expiresAt, locale) })}</p>
                      <p className="text-gray-600">
                        {t("code")}{labelColon(locale)} <span className="font-mono font-semibold text-gray-900">{row.credit.code}</span>
                      </p>
                      <p className="text-xs text-gray-500">
                        {t("issued", { emission: formatReferralDate(row.credit.issuedAt, locale), expiration: formatReferralDeadline(row.credit.expiresAt, locale) })}
                      </p>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section className="space-y-3 rounded-2xl border border-gray-200 bg-white p-4 shadow-sm sm:p-5">
        <h2 className="text-lg font-extrabold text-gray-950">{t("codeLabel")}</h2>
        {offer ? (
          offer.active ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-3">
              <p className="flex items-center gap-2 font-semibold text-emerald-800">
                <CheckCircle2 className="h-4 w-4" aria-hidden /> {t("applied")}
              </p>
              <p className="mt-1 text-sm">{t("validUntil", { date: formatReferralDeadline(offer.expiresAt, locale) })}</p>
              <p className="mt-1 text-xs text-gray-600">{t("thresholdRule")}</p>
            </div>
          ) : (
            <p role="status" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
              {t(offer.reason === "EXPIRED" ? "p3a" : "p3c")}
            </p>
          )
        ) : (
          <form onSubmit={attach} className="space-y-2">
            <label htmlFor="referral-code" className="sr-only">{t("codeLabel")}</label>
            <div className="flex flex-wrap gap-2">
              <input
                id="referral-code"
                value={input}
                onChange={(event) => setInput(event.target.value)}
                className="min-h-11 min-w-0 flex-1 rounded-lg border border-gray-300 px-3 font-mono uppercase"
                placeholder="PATTE-XXXXXX"
              />
              <button
                type="submit"
                disabled={pending || !input.trim()}
                className="min-h-11 rounded-lg border border-orange-800 px-4 text-sm font-bold text-orange-800 disabled:opacity-50"
              >
                {t("apply")}
              </button>
            </div>
            {refusal && (
              <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
                <p className="font-semibold">{t("refused")}</p>
                <p>{t(REFUSAL_TEXT[refusal])}</p>
              </div>
            )}
            <p className="text-xs text-gray-600">{t("thresholdRule")}</p>
          </form>
        )}
      </section>
    </main>
  );
}
