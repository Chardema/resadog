"use client";

import { useId, useState } from "react";
import { Camera, LoaderCircle } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getTodayDateKey } from "@/lib/booking-dates";
import { formatLetterDate } from "@/lib/booking-locale-format";
import { getLinkExpiryKey, getResendDeadlineKey, parseTransferLink, type PhotoPackTeamView } from "@/lib/photo-pack";
import { formatPackDate, photoPackPrice } from "@/lib/photo-pack-texts";

// Packs photos à préparer et à livrer. Le lien du transfert n'est jamais
// relu ni affiché ici : l'équipe le colle, le client l'ouvre depuis son espace.

export type PhotoPackTeamItem = {
  bookingId: string;
  clientName: string;
  petNames: string;
  pack: PhotoPackTeamView;
};

type PackGroup = "LATE" | "TODO" | "RUNNING" | "DELIVERED";

const GROUP_BADGES: Record<PackGroup, { label: string; className: string }> = {
  LATE: { label: "En retard", className: "bg-red-50 text-red-800 ring-red-200" },
  TODO: { label: "À préparer", className: "bg-amber-50 text-amber-900 ring-amber-200" },
  RUNNING: { label: "En cours", className: "bg-gray-100 text-gray-700 ring-gray-200" },
  DELIVERED: { label: "Livré", className: "bg-emerald-50 text-emerald-800 ring-emerald-200" },
};

const LINK_ERROR = "Seuls les liens en https://swisstransfer.com ou https://www.swisstransfer.com sont acceptés. Vérifiez qu'il a bien été copié en entier.";

const day = (value: string | Date) => formatLetterDate(new Date(value), "fr-FR", { timeZone: "Europe/Paris", weekday: "short", day: "numeric", month: "short" });
const time = (value: string) => new Date(value).toLocaleTimeString("fr-FR", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit" }).replace(":", " h ");
// « 21 déc. » finit déjà par un point.
const sentence = (text: string) => text.endsWith(".") ? text : `${text}.`;
const shortDay = (key: string) => key.split("-").reverse().slice(0, 2).join("/");
const price = (cents: number) => photoPackPrice(cents, "fr");

/** null : rien à préparer ni à suivre (demande en attente, pack libéré ou remboursé). */
export function getPackGroup(pack: PhotoPackTeamView, now: Date): PackGroup | null {
  if (pack.status === "DELIVERED") return "DELIVERED";
  if (pack.status !== "PAID") return null;
  if (new Date(pack.deliverBefore) <= now) return "LATE";
  return new Date(pack.stayEndsAt) <= now ? "TODO" : "RUNNING";
}

export function getPackLine(pack: PhotoPackTeamView, group: PackGroup) {
  if (group === "DELIVERED") {
    const until = pack.linkExpiresOn ? formatPackDate(pack.linkExpiresOn, "fr") : "";
    return `${sentence(`Livré le ${pack.deliveredAt ? day(pack.deliveredAt) : ""}`)} ${pack.linkExpired ? `Lien expiré depuis le ${until}.` : `Lien valable jusqu'au ${until}.`}`;
  }
  if (group === "RUNNING") return `Garde en cours ou à venir, jusqu'au ${day(pack.stayEndsAt)}`;
  if (group === "LATE") return `Livraison due le ${day(pack.deliverBefore)}, ${time(pack.deliverBefore)}. Pack à rembourser.`;
  return `${sentence(`Fin de garde ${day(pack.stayEndsAt)}`)} À livrer avant ${day(pack.deliverBefore)}, ${time(pack.deliverBefore)}. Lien à coller.`;
}

export function PhotoPackTeamPanel({ items, onUpdated }: { items: PhotoPackTeamItem[]; onUpdated: (message: string) => void | Promise<void> }) {
  const now = new Date();
  const alerts = items.filter(({ pack }) => pack.attention || pack.refundFailed || pack.refundDue);
  const grouped = items.flatMap((item) => {
    const group = getPackGroup(item.pack, now);
    return group ? [{ ...item, group }] : [];
  }).sort((a, b) => a.pack.deliverBefore.localeCompare(b.pack.deliverBefore));
  if (alerts.length === 0 && grouped.length === 0) return null;

  const sections = [
    { title: "En retard", items: grouped.filter((item) => item.group === "LATE") },
    { title: "À préparer", items: grouped.filter((item) => item.group === "TODO" || item.group === "RUNNING") },
    { title: "Livrés", items: grouped.filter((item) => item.group === "DELIVERED").reverse() },
  ];

  return (
    <section aria-labelledby="packs-photos" className="mb-5 rounded-lg border border-gray-200 bg-white p-5 [&_button]:h-auto [&_button]:min-h-11 [&_button]:whitespace-normal">
      <h3 id="packs-photos" className="flex items-center gap-2 text-lg font-bold text-gray-950">
        <Camera aria-hidden="true" className="h-5 w-5 text-orange-700" />Packs photos
      </h3>
      <p className="text-sm text-gray-600">à préparer et à livrer</p>
      {alerts.map((item) => <PackAlert key={item.bookingId} item={item} onUpdated={onUpdated} />)}
      {sections.map(({ title, items: list }) => list.length > 0 && (
        <details key={title} open={title !== "Livrés" || list.some(({ pack }) => pack.refundDue)} className="mt-4">
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-bold text-gray-950">{title} ({list.length})</summary>
          <ul className="grid grid-cols-1 gap-3">
            {list.map((item) => <PackRow key={item.bookingId} item={item} group={item.group} onUpdated={onUpdated} />)}
          </ul>
        </details>
      ))}
    </section>
  );
}

function usePackAction(bookingId: string, onUpdated: (message: string) => void | Promise<void>) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const send = async (body: Record<string, unknown>, message: string) => {
    setBusy(true);
    setError("");
    try {
      const response = await fetch(`/api/admin/bookings/${bookingId}/photo-pack`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const data = await response.json().catch(() => null);
      if (!response.ok) throw new Error(data?.error || "Action non faite. Réessayez dans un instant.");
      await onUpdated(message);
      return true;
    } catch (requestError) {
      setError(requestError instanceof Error ? requestError.message : "Action non faite. Réessayez dans un instant.");
      return false;
    } finally {
      setBusy(false);
    }
  };
  return { busy, error, send };
}

function PackAlert({ item, onUpdated }: { item: PhotoPackTeamItem; onUpdated: (message: string) => void | Promise<void> }) {
  const { busy, error, send } = usePackAction(item.bookingId, onUpdated);
  return (
    <div role="note" className="mt-4 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-950">
      <p className="font-bold">{item.clientName} · {item.petNames}</p>
      {item.pack.refundDue && (
        <p className="mt-1">
          {`Remboursement dû : ${price(item.pack.amountCents)}. Le délai de 72 h est passé sans 8 photos nettes livrées. Remboursez ce pack ci-dessous, sans attendre la demande du client.`}
        </p>
      )}
      {(item.pack.refundFailed || item.pack.attention) && (
        <p className="mt-1">
          {item.pack.refundFailed
            ? `Le remboursement du pack (${price(item.pack.amountCents)}) n'a pas abouti. Il est à reprendre dans Stripe.`
            : `Un point est à vérifier sur ce pack (${price(item.pack.amountCents)}) dans Stripe.`}
        </p>
      )}
      {item.pack.attention && (
        <Button type="button" variant="outline" disabled={busy} onClick={() => send({ action: "acknowledge" }, "Signalement classé.")} className="mt-2 h-11">J&apos;ai vérifié</Button>
      )}
      {error && <p role="alert" className="mt-2 font-semibold">{error}</p>}
    </div>
  );
}

type Step = "FORM" | "DELIVER" | "REPLACE_FORM" | "REPLACE" | "RESEND" | "REFUND" | null;

function PackRow({ item, group, onUpdated }: { item: PhotoPackTeamItem; group: PackGroup; onUpdated: (message: string) => void | Promise<void> }) {
  const { pack, bookingId, clientName, petNames } = item;
  const id = useId();
  const { busy, error, send } = usePackAction(bookingId, onUpdated);
  const [step, setStep] = useState<Step>(null);
  const [link, setLink] = useState("");
  const [requestedOn, setRequestedOn] = useState(() => getTodayDateKey());
  const [hasPassword, setHasPassword] = useState(false);
  const [sharp, setSharp] = useState(false);
  const [noGps, setNoGps] = useState(false);

  const now = new Date();
  const badge = GROUP_BADGES[group];
  const amount = price(pack.amountCents);
  const replacing = step === "REPLACE_FORM";
  const linkValid = parseTransferLink(link) !== null;
  // Nouveau lien prévu par les conditions : une seule fois, demandé dans le mois.
  const resending = pack.linkExpired && pack.linkExpiresOn !== null;
  const resendUsed = resending && pack.resentAfterExpiry > 0;
  const todayKey = getTodayDateKey(now);
  const resendDeadline = resending ? getResendDeadlineKey(pack.linkExpiresOn!) : todayKey;
  const lastRequestDay = resendDeadline < todayKey ? resendDeadline : todayKey;
  const requestValid = !resending || (requestedOn >= pack.linkExpiresOn! && requestedOn <= lastRequestDay);
  const dateText = formatPackDate(group === "DELIVERED" && !resending && pack.linkExpiresOn ? pack.linkExpiresOn : getLinkExpiryKey(now), "fr");
  const refundReason = pack.refundDue || group !== "DELIVERED" ? "MINIMUM_NOT_MET" : "OTHER";
  const ready = linkValid && (replacing ? requestValid : sharp && noGps);

  const finish = async (body: Record<string, unknown>, message: string) => {
    if (await send(body, message)) {
      setStep(null);
      setLink("");
    }
  };
  const save = (action: "deliver" | "replace", message: string) =>
    finish({ action, link: link.trim(), requestedOn, hasPassword, sharpPhotosConfirmed: sharp, noGpsConfirmed: noGps }, message);

  const checkbox = (name: string, checked: boolean, onChange: (value: boolean) => void, label: string) => (
    <label htmlFor={`${id}-${name}`} className="flex min-h-11 cursor-pointer items-start gap-3 rounded-lg border border-gray-200 p-3 text-sm text-gray-900">
      <input id={`${id}-${name}`} type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} className="mt-0.5 h-5 w-5 shrink-0 accent-emerald-600" />
      <span>{label}</span>
    </label>
  );
  const confirm = (title: string, paragraphs: string[], yes: string, no: string, back: Step, onYes: () => void, danger = false) => (
    <div role="group" aria-label={title} className="mt-3 space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-950">
      <p className="font-bold">{title}</p>
      {paragraphs.map((text) => <p key={text}>{text}</p>)}
      <div className="flex flex-col gap-2 sm:flex-row">
        <Button type="button" disabled={busy} onClick={onYes} className={`h-11 text-white ${danger ? "bg-red-600 hover:bg-red-700" : "bg-emerald-700 hover:bg-emerald-800"}`}>
          {busy && <LoaderCircle aria-hidden="true" className="h-4 w-4 animate-spin" />}{yes}
        </Button>
        <Button type="button" variant="outline" disabled={busy} onClick={() => setStep(back)} className="h-11">{no}</Button>
      </div>
    </div>
  );

  return (
    <li className="rounded-lg border border-gray-200 p-4">
      <div className="flex flex-wrap items-center gap-2">
        <span className={`rounded-full px-3 py-1 text-xs font-bold ring-1 ${badge.className}`}>{badge.label}</span>
        <p className="font-bold text-gray-950">{clientName} · {petNames}</p>
      </div>
      <p className="mt-1 text-sm text-gray-700">{getPackLine(pack, group)}</p>

      {group === "DELIVERED" && (
        <div className="mt-2 text-sm text-gray-700">
          <p>{pack.deliveryNotifiedAt ? `E-mail « photos prêtes » : envoyé le ${day(pack.deliveryNotifiedAt)}` : "E-mail « photos prêtes » : pas encore envoyé"}</p>
          {pack.linkHasPassword && <p>Transfert protégé par un mot de passe.</p>}
          {pack.lastResentOn && <p className="font-semibold">Nouveau lien déjà donné le {shortDay(pack.lastResentOn)}</p>}
          {resendUsed && <p>Les conditions ne prévoient qu&apos;un seul nouveau lien après expiration.</p>}
          {resending && !resendUsed && <p>Nouveau lien possible une seule fois, si le client l&apos;a demandé au plus tard le {formatPackDate(resendDeadline, "fr")}.</p>}
        </div>
      )}

      {step === null && (
        <div className="mt-3 flex flex-col gap-2 sm:flex-row sm:flex-wrap">
          {group === "DELIVERED" ? (
            <>
              {!resendUsed && <Button type="button" variant="outline" onClick={() => { setLink(""); setHasPassword(pack.linkHasPassword); setStep("REPLACE_FORM"); }} className="h-11">{resending ? "Donner un nouveau lien" : "Corriger le lien"}</Button>}
              {!pack.linkExpired && <Button type="button" variant="outline" onClick={() => setStep("RESEND")} className="h-11">Renvoyer l&apos;e-mail</Button>}
              <Button type="button" variant="outline" onClick={() => setStep("REFUND")} className="h-11">Rembourser le pack</Button>
            </>
          ) : (
            <>
              <Button type="button" onClick={() => setStep("FORM")} className="h-11 bg-gray-900 text-white hover:bg-orange-800">Coller le lien</Button>
              <Button type="button" variant="outline" onClick={() => setStep("REFUND")} className="h-11">Rembourser le pack (minimum non atteint)</Button>
            </>
          )}
        </div>
      )}

      {(step === "FORM" || replacing) && (
        <form className="mt-3 space-y-3" onSubmit={(event) => { event.preventDefault(); if (ready) setStep(replacing ? "REPLACE" : "DELIVER"); }}>
          <p className="rounded-lg bg-gray-50 p-3 text-sm text-gray-700">Créez le transfert aujourd&apos;hui sur swisstransfer.com. Durée : 15 jours, pas moins. Laissez le nombre de téléchargements par défaut, jamais 1. {replacing && !resending ? "La date affichée au client ne change pas" : "Le client verra cette date de fin"} : {dateText}.</p>
          <div>
            <label htmlFor={`${id}-lien`} className="text-sm font-bold text-gray-900">{replacing ? "Nouveau lien SwissTransfer" : "Lien SwissTransfer"}</label>
            <input
              id={`${id}-lien`}
              type="url"
              inputMode="url"
              autoComplete="off"
              value={link}
              onChange={(event) => setLink(event.target.value)}
              aria-invalid={Boolean(link) && !linkValid}
              aria-describedby={`${id}-lien-aide`}
              className="mt-1 h-11 w-full rounded-lg border border-gray-300 px-3 text-base text-gray-950"
            />
            <p id={`${id}-lien-aide`} role="status" className={`mt-1 text-sm ${link && !linkValid ? "font-semibold text-red-800" : "text-gray-600"}`}>
              {link ? (linkValid ? "Lien reconnu." : LINK_ERROR) : ""}
            </p>
          </div>
          {resending && <div>
            <label htmlFor={`${id}-date`} className="block text-sm font-bold text-gray-900">Date de la demande du client</label>
            <input
              id={`${id}-date`}
              type="date"
              value={requestedOn}
              min={pack.linkExpiresOn!}
              max={lastRequestDay}
              onChange={(event) => setRequestedOn(event.target.value)}
              aria-invalid={!requestValid}
              aria-describedby={`${id}-date-aide`}
              className="mt-1 h-11 w-full rounded-lg border border-gray-300 px-3 text-base text-gray-950 sm:w-60"
            />
            <p id={`${id}-date-aide`} className={`mt-1 text-sm ${requestValid ? "text-gray-600" : "font-semibold text-red-800"}`}>
              Entre le {formatPackDate(pack.linkExpiresOn!, "fr")} et le {formatPackDate(lastRequestDay, "fr")}. Gardez son message.
            </p>
          </div>}
          {checkbox("mot-de-passe", hasPassword, setHasPassword, "Le transfert est protégé par un mot de passe (facultatif).")}
          <p className="text-sm text-gray-600">Pas de mot de passe par défaut. Le site ne l&apos;enregistre pas : donnez-le au client vous-même.</p>
          {!replacing && checkbox("nettes", sharp, setSharp, "J'ai vérifié : 8 photos nettes au minimum.")}
          {!replacing && checkbox("gps", noGps, setNoGps, "J'ai vérifié qu'aucune photo n'a de position GPS.")}
          <div className="flex flex-col gap-2 sm:flex-row">
            <Button type="submit" disabled={!ready} className="h-11 bg-emerald-700 text-white hover:bg-emerald-800 disabled:bg-gray-300 disabled:text-gray-700">{replacing ? (resending ? "Donner ce nouveau lien" : "Corriger le lien") : "Livrer au client"}</Button>
            <Button type="button" variant="outline" onClick={() => setStep(null)} className="h-11">Fermer</Button>
          </div>
        </form>
      )}

      {step === "DELIVER" && confirm(`Livrer les photos à ${clientName} ?`, [
        `${clientName} reçoit un e-mail avec le bouton « Ouvrir ma réservation ». Le lien n'est visible que dans son espace client, après connexion.`,
        `Le lien expire le ${dateText}, dans 15 jours. Il ne peut pas être réactivé.`,
        ...(pack.refundDue ? ["Le délai de 72 h est passé : le pack reste à rembourser, même livré maintenant."] : []),
        "Après la livraison, un remboursement reste possible, mais le site ne peut pas retirer le lien.",
      ], "Oui, livrer", "Pas maintenant", "FORM", () => save("deliver", `Photos livrées à ${clientName}.`))}

      {step === "REPLACE" && confirm(resending ? "Donner un nouveau lien ?" : "Corriger le lien ?", [
        resending
          ? `${clientName} verra le nouveau lien dès maintenant, jusqu'au ${dateText}. C'est le seul nouveau lien prévu par les conditions.`
          : `${clientName} verra le nouveau lien dès maintenant, toujours jusqu'au ${dateText}. L'ancien lien ne sera plus affiché.`,
        "Le site n'envoie pas d'e-mail seul : utilisez « Renvoyer l'e-mail » si vous voulez prévenir le client.",
      ], resending ? "Oui, donner le lien" : "Oui, corriger", "Annuler", "REPLACE_FORM", () => save("replace", resending ? "Nouveau lien enregistré." : "Lien corrigé."))}

      {step === "RESEND" && confirm(`Renvoyer l'e-mail à ${clientName} ?`, [
        `${clientName} reçoit de nouveau « Les photos de ${petNames} sont prêtes », avec le bouton « Ouvrir ma réservation ». Il n'y a pas de lien dedans.`,
      ], "Oui, renvoyer", "Pas maintenant", null, () => finish({ action: "resend" }, `E-mail renvoyé à ${clientName}.`))}

      {step === "REFUND" && confirm(`Rembourser ${amount} à ${clientName} ?`, [
        ...(pack.refundDue ? ["8 photos nettes n'ont pas été livrées dans les 72 h : le pack est remboursé en totalité."] : []),
        ...(group === "DELIVERED"
          ? ["Les photos sont déjà livrées : le site ne retire pas le lien, il reste valable jusqu'à sa date."]
          : pack.refundDue ? [] : ["Moins de 8 photos nettes : le pack est remboursé en totalité."]),
        `${amount} sont remboursés sur la carte utilisée. ${clientName} reçoit un e-mail. Cette action ne peut pas être annulée.`,
      ], `Oui, rembourser ${amount}`, "Pas maintenant", null, () => finish({ action: "refund", reason: refundReason }, `Pack remboursé : ${amount}.`), true)}

      {error && <p role="alert" className="mt-3 rounded-lg bg-red-50 p-3 text-sm font-semibold text-red-800">{error}</p>}
    </li>
  );
}
