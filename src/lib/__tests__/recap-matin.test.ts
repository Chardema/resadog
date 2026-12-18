import { beforeEach, describe, expect, it, vi } from "vitest";

// Récapitulatif du matin (spec 09, R2) : faux accès à la base, faux écran du
// jour, faux envoi. Aucun e-mail réel, aucune base.
const { mockFindLog, mockLoadToday, mockSend } = vi.hoisted(() => ({
  mockFindLog: vi.fn(),
  mockLoadToday: vi.fn(),
  mockSend: vi.fn(),
}));

vi.mock("@/lib/db/prisma", () => ({ prisma: { emailLog: { findFirst: mockFindLog, create: vi.fn() } } }));
vi.mock("@/lib/admin-today-server", () => ({ loadAdminToday: mockLoadToday }));
vi.mock("@/lib/email", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/email")>()),
  sendMorningRecapEmail: mockSend,
}));

import {
  buildMorningRecapContent,
  getMorningRecapKey,
  getMorningRecapSubject,
  type MorningRecapRequest,
} from "@/lib/admin-morning-recap";
import { sendMorningRecap } from "@/lib/admin-morning-recap-server";
import { buildMorningRecapEmail } from "@/lib/email";

const request = (n: number, overrides: Partial<MorningRecapRequest> = {}): MorningRecapRequest => ({
  id: `r${n}`,
  petNames: `Rex${n}`,
  clientName: "Marie Durand",
  dates: "du 20 décembre au 22 décembre",
  urgency: null,
  ...overrides,
});
const moment = (n: number) => ({ text: `Arrivée : Lola${n}, 09:00` });

describe("contenu du récapitulatif (E1, E2)", () => {
  it("objet E1 : une, plusieurs, aucune demande", () => {
    expect(getMorningRecapSubject(1)).toBe("1 demande à répondre");
    expect(getMorningRecapSubject(3)).toBe("3 demandes à répondre");
    expect(getMorningRecapSubject(0)).toBe("Les arrivées et départs du jour");
  });

  it("corps E2 : demandes puis arrivées et départs, bouton, sans bloc vide", () => {
    const content = buildMorningRecapContent({
      requests: [request(1)],
      moments: [{ text: "Arrivée : Lola, 09:00" }, { text: "Départ : Nala, journée entière" }],
    })!;
    expect(content.subject).toBe("1 demande à répondre");
    expect(content.greeting).toBe("Bonjour,");
    expect(content.blocks).toEqual([
      { title: "À répondre :", lines: ["Rex1, du 20 décembre au 22 décembre, Marie Durand"], more: null },
      { title: "Aujourd’hui :", lines: ["Arrivée : Lola, 09:00", "Départ : Nala, journée entière"], more: null },
    ]);
    expect(content.button).toBe("Ouvrir mon écran");
  });

  it("un seul bloc écrit quand l'autre est vide, et l'objet « arrivées et départs »", () => {
    const onlyMoments = buildMorningRecapContent({ requests: [], moments: [moment(1)] })!;
    expect(onlyMoments.subject).toBe("Les arrivées et départs du jour");
    expect(onlyMoments.blocks.map((block) => block.title)).toEqual(["Aujourd’hui :"]);

    const onlyRequests = buildMorningRecapContent({ requests: [request(1), request(2)], moments: [] })!;
    expect(onlyRequests.subject).toBe("2 demandes à répondre");
    expect(onlyRequests.blocks.map((block) => block.title)).toEqual(["À répondre :"]);
  });

  it("ligne urgente : T4 ajouté", () => {
    const content = buildMorningRecapContent({
      requests: [request(1, { urgency: "Il reste moins de 48 h pour répondre." })],
      moments: [],
    })!;
    expect(content.blocks[0].lines[0]).toBe(
      "Rex1, du 20 décembre au 22 décembre, Marie Durand. Il reste moins de 48 h pour répondre.",
    );
  });

  it("cas vide : rien à signaler, pas de contenu", () => {
    expect(buildMorningRecapContent({ requests: [], moments: [] })).toBeNull();
  });

  it("5 lignes au plus par bloc, puis « Et {n} de plus. »", () => {
    const content = buildMorningRecapContent({
      requests: Array.from({ length: 8 }, (_, i) => request(i + 1)),
      moments: Array.from({ length: 5 }, (_, i) => moment(i + 1)),
    })!;
    expect(content.subject).toBe("8 demandes à répondre");
    expect(content.blocks[0].lines).toHaveLength(5);
    expect(content.blocks[0].more).toBe("Et 3 de plus.");
    expect(content.blocks[1].lines).toHaveLength(5);
    expect(content.blocks[1].more).toBeNull();
  });

  it("une demande n'est listée qu'une fois (C13)", () => {
    const content = buildMorningRecapContent({ requests: [request(1), request(1)], moments: [] })!;
    expect(content.subject).toBe("1 demande à répondre");
    expect(content.blocks[0].lines).toHaveLength(1);
  });

  it("e-mail : bouton vers l'écran, texte échappé, version texte", () => {
    const content = buildMorningRecapContent({
      requests: [request(1, { petNames: "<b>Rex</b>" })],
      moments: [moment(1)],
    })!;
    const email = buildMorningRecapEmail(content);
    expect(email.subject).toBe(content.subject);
    expect(email.html).toContain("&lt;b&gt;Rex&lt;/b&gt;");
    expect(email.html).not.toContain("<b>Rex</b>");
    expect(email.html).toMatch(/href="[^"]*\/admin\/dashboard"/);
    expect(email.html).toContain("Ouvrir mon écran");
    expect(email.text).toContain("Bonjour,");
    expect(email.text).toContain("À répondre :");
    expect(email.text).toMatch(/Ouvrir mon écran : \S+\/admin\/dashboard/);
  });
});

const today = (overrides: Record<string, unknown> = {}) => ({
  requests: [{ ...request(1), canAnswer: true }],
  moments: [moment(1)],
  ...overrides,
});

describe("envoi du récapitulatif", () => {
  beforeEach(() => {
    mockFindLog.mockReset().mockResolvedValue(null);
    mockLoadToday.mockReset().mockResolvedValue(today());
    mockSend.mockReset().mockResolvedValue({ id: "email_1" });
    vi.spyOn(console, "error").mockImplementation(() => {});
  });

  it("clé d'idempotence par date de Paris : 23 h UTC passe au jour suivant", async () => {
    expect(getMorningRecapKey("2026-12-18")).toBe("recap-matin-2026-12-18");
    const result = await sendMorningRecap({ now: new Date("2026-12-17T23:30:00Z") });
    expect(result).toEqual({ status: "sent", key: "recap-matin-2026-12-18" });
    expect(mockSend).toHaveBeenCalledWith(expect.objectContaining({ subject: "1 demande à répondre" }), "recap-matin-2026-12-18");
  });

  it("envoie une seule fois et filtre les demandes qui ne se répondent pas", async () => {
    mockLoadToday.mockResolvedValue(
      today({ requests: [{ ...request(1), canAnswer: true }, { ...request(2), canAnswer: false }], moments: [] }),
    );
    await sendMorningRecap({ now: new Date("2026-12-18T04:00:00Z") });
    expect(mockSend).toHaveBeenCalledTimes(1);
    expect(mockSend.mock.calls[0][0].subject).toBe("1 demande à répondre");
  });

  it("rejeu le même jour : aucun second e-mail", async () => {
    mockFindLog.mockResolvedValue({ id: "log_1" });
    const result = await sendMorningRecap({ now: new Date("2026-12-18T04:00:00Z") });
    expect(result.status).toBe("already-sent");
    expect(mockFindLog).toHaveBeenCalledWith(
      expect.objectContaining({ where: { idempotencyKey: "recap-matin-2026-12-18", status: "SENT" } }),
    );
    expect(mockLoadToday).not.toHaveBeenCalled();
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("rien à signaler : aucun e-mail", async () => {
    mockLoadToday.mockResolvedValue(today({ requests: [], moments: [] }));
    const result = await sendMorningRecap({ now: new Date("2026-12-18T04:00:00Z") });
    expect(result.status).toBe("nothing");
    expect(mockSend).not.toHaveBeenCalled();
  });

  it("envoi coupé hors production : pas compté comme envoyé", async () => {
    mockSend.mockResolvedValue(null);
    expect((await sendMorningRecap()).status).toBe("not-sent");
  });

  it("échec d'envoi : journalisé, ne lève pas", async () => {
    mockSend.mockRejectedValue(new Error("Resend indisponible"));
    const result = await sendMorningRecap({ now: new Date("2026-12-18T04:00:00Z") });
    expect(result.status).toBe("failed");
    expect(console.error).toHaveBeenCalledWith("Récapitulatif du matin non envoyé:", expect.any(Error));
  });

  it("échec de lecture de l'écran : journalisé, ne lève pas", async () => {
    mockLoadToday.mockRejectedValue(new Error("base indisponible"));
    expect((await sendMorningRecap()).status).toBe("failed");
    expect(mockSend).not.toHaveBeenCalled();
  });
});
