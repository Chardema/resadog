import { AlertTriangle, CheckCircle2, ClipboardCheck, CreditCard, XCircle } from "lucide-react";
import { applyFrenchTypography } from "@/lib/i18n-core";
import { ACCEPTANCE_GATE_TEXTS, getAcceptanceGateReasonsId, type PuppySurchargeMismatch } from "@/lib/booking-acceptance-gate";

export type AdminAcceptanceGate = {
  emailConfirmed: boolean;
  birthDateProofRequired: boolean;
  incompletePetNames: string[];
  unverifiedPetNames: string[];
  // Raisons en clair (T17 à T19), dans l'ordre du serveur.
  failures: string[];
  puppySurchargeMismatches: PuppySurchargeMismatch[];
};

function GateLine({ ok, label }: { ok: boolean; label: string }) {
  return (
    <li className="flex items-center gap-2">
      {ok
        ? <CheckCircle2 aria-hidden="true" className="h-4 w-4 shrink-0 text-emerald-600" />
        : <XCircle aria-hidden="true" className="h-4 w-4 shrink-0 text-red-600" />}
      <span className={ok ? "" : "font-semibold"}>{label}</span>
    </li>
  );
}

/**
 * Bloc « Avant d'accepter » d'une demande en ligne (spec 07, C21 et C27).
 * Simple confort : le serveur applique la même règle à l'acceptation.
 * L'alerte supplément chiot (T21) n'empêche pas d'accepter et ne change
 * jamais le prix.
 */
export function AcceptanceGateNotice({ gate, bookingId }: { gate: AdminAcceptanceGate; bookingId: string }) {
  const blocked = gate.failures.length > 0;

  return (
    <>
    <div
      role="note"
      className={`rounded-lg border p-3 text-sm ${blocked ? "border-red-200 bg-red-50 text-red-950" : "border-gray-200 bg-gray-50 text-gray-800"}`}
    >
      <p className="flex items-center gap-2 font-bold">
        <ClipboardCheck aria-hidden="true" className="h-4 w-4 shrink-0" />
        {ACCEPTANCE_GATE_TEXTS.title}
      </p>
      <ul className="mt-2 space-y-1">
        <GateLine ok={gate.emailConfirmed} label={ACCEPTANCE_GATE_TEXTS.emailConfirmed} />
        <GateLine ok={gate.incompletePetNames.length === 0} label={ACCEPTANCE_GATE_TEXTS.profileComplete} />
        {gate.birthDateProofRequired && (
          <GateLine ok={gate.unverifiedPetNames.length === 0} label={ACCEPTANCE_GATE_TEXTS.birthDateVerified} />
        )}
      </ul>
      <p className="mt-2 flex items-center gap-2 text-xs text-gray-600">
        <CreditCard aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
        {ACCEPTANCE_GATE_TEXTS.cardAuthorization}
      </p>
      {blocked && (
        <ul id={getAcceptanceGateReasonsId(bookingId)} className="mt-2 space-y-0.5 font-semibold text-red-900">
          {gate.failures.map((failure) => <li key={failure}>{failure}</li>)}
        </ul>
      )}
      {gate.puppySurchargeMismatches.length > 0 && (
        <div className="mt-2 space-y-1 rounded-md border border-amber-200 bg-amber-50 p-2 text-amber-950">
          {gate.puppySurchargeMismatches.map((mismatch) => (
            <p key={mismatch.petName} className="flex gap-2">
              <AlertTriangle aria-hidden="true" className="mt-0.5 h-4 w-4 shrink-0 text-amber-700" />
              <span>
                <span className="font-bold">{mismatch.petName}</span>{"\u00a0: "}
                {applyFrenchTypography(mismatch.surchargeDue ? ACCEPTANCE_GATE_TEXTS.puppySurchargeDue : ACCEPTANCE_GATE_TEXTS.puppySurchargeNotDue)}
              </span>
            </p>
          ))}
        </div>
      )}
    </div>
    {blocked && (
      <p className="text-sm font-semibold text-red-800">{ACCEPTANCE_GATE_TEXTS.blockedHint}</p>
    )}
    </>
  );
}
