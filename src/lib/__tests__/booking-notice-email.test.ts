import { beforeEach, describe, expect, it, vi } from "vitest";

const { sent, ResendMock } = vi.hoisted(() => {
  const sent: { html: string; text: string; subject: string }[] = [];
  return {
    sent,
    ResendMock: vi.fn(function ResendMock() {
      return { emails: { send: async (payload: { html: string; text: string; subject: string }) => { sent.push(payload); return { data: { id: "re_1" } }; } } };
    }),
  };
});
vi.mock("resend", () => ({ Resend: ResendMock }));
vi.mock("@/lib/db/prisma", () => ({ prisma: { emailLog: { create: vi.fn() } } }));

import { noShowMessage, reminderEvents, reminderMessage, type AttendanceBooking } from "@/lib/booking-attendance";
import { buildBookingNoticeEmail, sendBookingTeamCancellationEmail } from "@/lib/email";

const booking: AttendanceBooking = {
  id: "ckabc12345678zz",
  startDate: new Date("2026-12-19T00:00:00Z"),
  endDate: new Date("2026-12-21T00:00:00Z"),
  startTime: "09:30",
  endTime: "18:00",
  serviceType: "BOARDING",
  totalPrice: 120,
  pets: [{ name: "Filou" }, { name: "Nala" }],
  client: { name: "Camille Exemple", email: "camille@example.com", phone: "06 12 34 56 78" },
};

const reminder = () => reminderMessage(booking, reminderEvents(booking, new Date("2026-12-18T10:00:00Z"))[0]);

describe("e-mail des avis de réservation (rappel, non-présentation)", () => {
  beforeEach(() => { sent.length = 0; });

  it("n'utilise plus white-space et donne un paragraphe par bloc du texte", () => {
    const html = buildBookingNoticeEmail(reminder());
    expect(html).not.toMatch(/white-space/);
    expect(html).toContain("Bonjour Camille Exemple,");
    expect(html.match(/<section lang="/g)).toHaveLength(2);
    expect(html).toContain('<section lang="en">');
    expect(html).toContain("Reminder: your booking tomorrow");
    // aucun bloc de texte brut multi-lignes laissé sans <br> ni structure
    expect(html).not.toMatch(/Réservation : #[\s\S]{0,40}\nPrestation/);
  });

  it("met les détails en lignes libellé / valeur, FR avec espace avant les deux-points, EN sans", () => {
    const html = buildBookingNoticeEmail(reminder());
    expect(html).toContain("<strong>Réservation :</strong> #345678ZZ");
    expect(html).toContain("<strong>Prestation :</strong>");
    expect(html).toContain("<strong>Animaux :</strong> Filou, Nala");
    expect(html).toContain("<strong>Booking:</strong>");
    expect(html).toContain("<strong>Pets:</strong> Filou, Nala");
    expect(html).toContain("Tous les horaires sont ceux de Paris.");
  });

  it("rend les liens, l'e-mail et les téléphones cliquables, et l'itinéraire lisible", () => {
    const html = buildBookingNoticeEmail(reminder());
    expect(html).toContain('href="https://www.lapatte-doree.fr/dashboard"');
    expect(html).toContain("Retrouvez votre réservation");
    expect(html).toMatch(/href="https:\/\/www\.google\.com\/maps\/search\/\?api=1&amp;query=[^"]+"[^>]*>Ouvrir l’itinéraire</);
    expect(html).toMatch(/href="mailto:[^"]+"/);
    expect(html).toMatch(/href="tel:\+?\d+"/);
  });

  it("échappe les données client (nom, animaux, téléphone)", () => {
    const hostile = { ...booking, client: { ...booking.client, name: `<img src=x onerror=alert(1)> & "Co"`, phone: "<b>1</b>" }, pets: [{ name: "<script>x</script>" }] };
    const message = reminderMessage(hostile, reminderEvents(hostile, new Date("2026-12-18T10:00:00Z"))[0]);
    const html = buildBookingNoticeEmail(message);
    expect(html).not.toContain("<img");
    expect(html).not.toContain("<script");
    expect(html).not.toContain("<b>1</b>");
    expect(html).toContain("&lt;img src=x onerror=alert(1)&gt; &amp; &quot;Co&quot;");
    expect(html).toContain("&lt;script&gt;x&lt;/script&gt;");
  });

  it("garde le texte brut inchangé avec ses retours à la ligne et envoie les deux versions", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("VERCEL_ENV", "production");
    const { sendBookingNoticeEmail } = await import("@/lib/email");
    const message = reminder();
    await sendBookingNoticeEmail({ id: "n1", to: "camille@example.com", ...message });
    expect(sent[0].text).toBe(message.text);
    expect(sent[0].text).toContain("Réservation : #345678ZZ\nPrestation :");
    expect(sent[0].html).toContain("<br>");
    vi.unstubAllEnvs();
  });

  it("met en page l'annulation pour non-présentation, avec un titre anglais", () => {
    const message = noShowMessage(booking, 120, new Date("2026-12-19T10:15:00Z"));
    const html = buildBookingNoticeEmail(message);
    expect(html).toContain("Cancellation for non-attendance");
    expect(html).toContain("<strong>Montant réservé :</strong>");
    expect(html).toContain("<strong>Booking amount:</strong>");
    expect(html).not.toMatch(/white-space/);
  });

  it("gère un avis sans partie anglaise et un texte libre", () => {
    const html = buildBookingNoticeEmail({ subject: "Rappel de réservation", text: "Bonjour,\nÀ demain.\n\nMerci <b>." });
    expect(html).toContain("Bonjour,<br>À demain.");
    expect(html).toContain("Merci &lt;b&gt;.");
    expect(html).not.toContain("<section");
  });

  it("n'introduit aucun tiret long ni demi-long", () => {
    const html = buildBookingNoticeEmail(reminder()) + buildBookingNoticeEmail(noShowMessage(booking, 120, new Date("2026-12-19T10:15:00Z")));
    expect(html).not.toMatch(/[–—]/);
  });

  it("garde les retours à la ligne du motif d'annulation sans white-space, en échappant le texte", async () => {
    vi.stubEnv("RESEND_API_KEY", "re_test");
    vi.stubEnv("VERCEL_ENV", "production");
    await sendBookingTeamCancellationEmail("camille@example.com", "Camille", "Ligne un <b>\nLigne deux", {
      petName: "Filou", startDate: "19 décembre 2026", endDate: "21 décembre 2026", totalPrice: 120, bookingId: "ckabc12345678zz",
    });
    expect(sent[0].html).toContain("Ligne un &lt;b&gt;<br>Ligne deux");
    expect(sent[0].html).not.toMatch(/white-space/);
    vi.unstubAllEnvs();
  });
});
