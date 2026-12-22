"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { CheckCircle2 } from "lucide-react";
import { useRouter } from "next/navigation";
import { useLanguage } from "@/components/providers/LanguageProvider";
import { AvailabilityAlertOffer } from "@/components/alerte/AvailabilityAlertOffer";
import type { AlertLinkView } from "@/lib/availability-alert";
import { draftForAlertSearch } from "@/lib/availability-alert-draft";
import { alertText, type AvailabilityAlertTextKey } from "@/lib/availability-alert-texts";
import { getBrowserStorage, readBookingDraft, saveBookingDraft } from "@/lib/booking-draft";

// Pages des liens de l'alerte. Le jeton est dans le fragment (#), jamais
// envoyé au serveur dans l'adresse : la page le lit puis le poste.

const readHashToken = () => window.location.hash.slice(1).replace(/[^A-Za-z0-9_-]+$/, "");

async function postToken<T>(url: string, token: string): Promise<T> {
  const response = await fetch(url, {
    method: "POST",
    cache: "no-store",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token }),
  });
  if (!response.ok) throw new Error(String(response.status));
  return response.json() as Promise<T>;
}

function useAlertText() {
  const { locale } = useLanguage();
  return (key: AvailabilityAlertTextKey) => alertText(locale, key);
}

const linkClass =
  "inline-flex min-h-11 items-center justify-center rounded-xl px-5 py-2 text-center text-sm font-bold focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-orange-500 focus-visible:ring-offset-2";
const primaryLink = `${linkClass} bg-orange-800 text-white hover:bg-orange-900`;
const secondaryLink = `${linkClass} border border-gray-300 bg-white text-gray-800 hover:bg-gray-50`;

function AlertShell({ children }: { children: ReactNode }) {
  return (
    <main className="min-h-[70vh] bg-[#FDFBF7] px-4 pb-10 pt-28 md:pt-32">
      <div data-no-translate className="mx-auto max-w-xl space-y-4 break-words">{children}</div>
    </main>
  );
}

function Card({ title, body, children }: { title: string; body: string; children?: ReactNode }) {
  return (
    <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
      <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">{title}</h1>
      <p className="text-gray-700">{body}</p>
      {children}
    </section>
  );
}

function Loading() {
  const text = useAlertText();
  return <p className="text-center text-gray-600" role="status">{text("loading")}</p>;
}

function ErrorNotice() {
  const text = useAlertText();
  return <p className="text-center font-semibold text-red-700" role="alert">{text("error")}</p>;
}

const calendarHref = (serviceType?: string) => (serviceType ? `/booking?service=${serviceType}` : "/booking");

export function AlertConfirmPage() {
  const text = useAlertText();
  const [state, setState] = useState<"loading" | "confirmed" | "expired" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    const token = readHashToken();
    const request = token
      ? postToken<{ confirmed: boolean }>("/api/alertes-disponibilite/confirmer", token)
      : Promise.resolve({ confirmed: false });
    request
      .then((data) => !cancelled && setState(data.confirmed ? "confirmed" : "expired"))
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AlertShell>
      {state === "loading" && <Loading />}
      {state === "error" && <ErrorNotice />}
      {state === "confirmed" && (
        <Card title={text("confirmedTitle")} body={text("confirmedBody")}>
          <Link href="/" className={secondaryLink}>{text("backToSite")}</Link>
        </Card>
      )}
      {state === "expired" && (
        <Card title={text("expiredTitle")} body={text("expiredBody")}>
          <Link href={calendarHref()} className={primaryLink}>{text("viewCalendar")}</Link>
        </Card>
      )}
    </AlertShell>
  );
}

export function AlertUnsubscribePage() {
  const text = useAlertText();
  const [state, setState] = useState<"loading" | "done" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    const token = readHashToken();
    // Lien sans jeton ou inconnu : même réponse, rien n'est dit sur l'adresse.
    const request = token
      ? postToken<{ deleted: boolean }>("/api/alertes-disponibilite/desinscription", token)
      : Promise.resolve({ deleted: false });
    request
      .then(() => !cancelled && setState("done"))
      .catch(() => !cancelled && setState("error"));
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <AlertShell>
      {state === "loading" && <Loading />}
      {state === "error" && <ErrorNotice />}
      {state === "done" && (
        <section className="space-y-4 rounded-2xl border border-gray-200 bg-white p-5 shadow-sm sm:p-6">
          <p className="inline-flex items-center gap-2 rounded-full bg-green-50 px-3 py-1 text-sm font-semibold text-green-800">
            <CheckCircle2 className="size-4 shrink-0" aria-hidden="true" />
            {text("unsubscribedPill")}
          </p>
          <h1 className="text-xl font-bold text-gray-900 sm:text-2xl">{text("unsubscribedTitle")}</h1>
          <p className="text-gray-700">{text("unsubscribedBody")}</p>
          <p className="text-sm text-gray-600">{text("noLogin")}</p>
          <Link href="/" className={secondaryLink}>{text("backToSite")}</Link>
        </section>
      )}
    </AlertShell>
  );
}

export function AlertLinkPage() {
  const text = useAlertText();
  const router = useRouter();
  const [state, setState] = useState<{ kind: "loading" } | { kind: "error" } | { kind: "view"; view: AlertLinkView }>({ kind: "loading" });
  const [newAlert, setNewAlert] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const token = readHashToken();
    const request = token
      ? postToken<AlertLinkView>("/api/alertes-disponibilite/lien", token)
      : Promise.resolve<AlertLinkView>({ state: "EXPIRED", search: null, canCreateAlert: false });
    request
      .then((view) => {
        if (cancelled) return;
        if (view.state === "AVAILABLE" && view.search) {
          // Dates libres : la recherche reprend dans le tunnel, sans adresse.
          const session = getBrowserStorage("session");
          const local = getBrowserStorage("local");
          const { draft } = readBookingDraft(session, local, Date.now());
          saveBookingDraft(session, local, draftForAlertSearch(draft, view.search), Date.now());
          router.replace("/booking");
          return;
        }
        setState({ kind: "view", view });
      })
      .catch(() => !cancelled && setState({ kind: "error" }));
    return () => {
      cancelled = true;
    };
  }, [router]);

  // Dates libres : redirection vers le tunnel en cours.
  if (state.kind !== "view" || state.view.state === "AVAILABLE") {
    return <AlertShell>{state.kind === "loading" ? <Loading /> : <ErrorNotice />}</AlertShell>;
  }
  const { view } = state;
  const taken = view.state === "TAKEN";
  return (
    <AlertShell>
      <Card title={text(taken ? "takenTitle" : "expiredTitle")} body={text(taken ? "takenBody" : "expiredBody")}>
        <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap">
          <Link href={calendarHref(view.search?.serviceType)} className={primaryLink}>{text("viewCalendar")}</Link>
          {view.canCreateAlert && view.search && !newAlert && (
            <button type="button" className={secondaryLink} onClick={() => setNewAlert(true)}>{text("newAlert")}</button>
          )}
        </div>
      </Card>
      {newAlert && view.search && (
        <AvailabilityAlertOffer
          serviceType={view.search.serviceType}
          species={view.search.species}
          startDate={view.search.startDate}
          endDate={view.search.endDate}
          initiallyOpen
        />
      )}
    </AlertShell>
  );
}
