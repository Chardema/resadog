/**
 * Récapitulatif du matin de l'équipe (lot 3, R2 de la spec 09, textes E1 et E2).
 * Contenu pur, sans accès à la base ni à l'envoi. Français seul, comme l'espace équipe.
 */

// C11 : au plus 5 lignes par bloc ; au-delà, « Et {n} de plus. ».
export const MORNING_RECAP_MAX_LINES = 5;

export const MORNING_RECAP_TEXTS = {
  greeting: "Bonjour,",
  toAnswer: "À répondre :",
  today: "Aujourd’hui :",
  button: "Ouvrir mon écran",
  noRequestSubject: "Les arrivées et départs du jour",
} as const;

export type MorningRecapRequest = {
  id: string;
  petNames: string;
  clientName: string;
  // « du {début} au {fin} », ou « le {date} » pour une garde d'un seul jour.
  dates: string;
  // T4, quand la demande est urgente.
  urgency: string | null;
};

export type MorningRecapMoment = {
  // « Arrivée : {animal}, {heure} » ou « Départ : {animal}, {heure} ».
  text: string;
};

export type MorningRecapBlock = {
  title: string;
  lines: string[];
  more: string | null;
};

export type MorningRecapContent = {
  subject: string;
  greeting: string;
  blocks: MorningRecapBlock[];
  button: string;
};

/** Clé d'idempotence du jour : une seule par date de Paris (C12). */
export const getMorningRecapKey = (todayKey: string) => `recap-matin-${todayKey}`;

/** E1 : objet de l'e-mail selon le nombre de demandes à répondre. */
export function getMorningRecapSubject(requestCount: number) {
  if (requestCount === 0) return MORNING_RECAP_TEXTS.noRequestSubject;
  return requestCount === 1 ? "1 demande à répondre" : `${requestCount} demandes à répondre`;
}

function limitLines(title: string, lines: string[]): MorningRecapBlock {
  const rest = lines.length - MORNING_RECAP_MAX_LINES;
  return {
    title,
    lines: lines.slice(0, MORNING_RECAP_MAX_LINES),
    more: rest > 0 ? `Et ${rest} de plus.` : null,
  };
}

/**
 * E2 : corps de l'e-mail. Retourne null quand il n'y a rien à signaler (C11) :
 * aucune demande à répondre, aucune arrivée ni départ. Un bloc vide n'est pas écrit.
 * Une demande n'est listée qu'une fois, même si l'alerte unitaire est déjà partie (C13).
 */
export function buildMorningRecapContent(input: {
  requests: MorningRecapRequest[];
  moments: MorningRecapMoment[];
}): MorningRecapContent | null {
  const seen = new Set<string>();
  const requests = input.requests.filter((request) => !seen.has(request.id) && seen.add(request.id));

  const requestLines = requests.map((request) => {
    const line = `${request.petNames}, ${request.dates}, ${request.clientName}`;
    return request.urgency ? `${line}. ${request.urgency}` : line;
  });
  const momentLines = input.moments.map((moment) => moment.text);

  const blocks: MorningRecapBlock[] = [];
  if (requestLines.length > 0) blocks.push(limitLines(MORNING_RECAP_TEXTS.toAnswer, requestLines));
  if (momentLines.length > 0) blocks.push(limitLines(MORNING_RECAP_TEXTS.today, momentLines));
  if (blocks.length === 0) return null;

  return {
    subject: getMorningRecapSubject(requests.length),
    greeting: MORNING_RECAP_TEXTS.greeting,
    blocks,
    button: MORNING_RECAP_TEXTS.button,
  };
}
