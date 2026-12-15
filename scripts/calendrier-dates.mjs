// Choix des dates dans le calendrier public de /booking (AvailabilityCalendar),
// comme un client : clic sur un jour libre d'arrivée, puis sur le jour de départ.
// Sélecteurs sans texte (donc identiques en FR, EN, ES et DE) : l'état
// data-calendar-state, les boutons de jour par data-date, et les deux boutons
// du calendrier sans data-date, mois précédent puis mois suivant.

const READY = '[data-calendar-state="ready"]';

/** Attend le calendrier chargé ; échoue s'il est « unavailable » (repli sur les champs de date). */
export async function waitForCalendar(page, timeout = 20_000) {
  const state = page.locator("[data-calendar-state]:not([data-calendar-state=loading])").first();
  await state.waitFor({ timeout });
  if ((await state.getAttribute("data-calendar-state")) !== "ready") {
    throw new Error("Calendrier public indisponible (data-calendar-state=unavailable) : la route /api/availability/public a échoué.");
  }
  return page.locator(READY).first();
}

async function clickDay(page, calendar, date) {
  const cell = calendar.locator(`button[data-date="${date}"]`);
  const navigation = calendar.locator("button:not([data-date])");
  for (let attempt = 0; attempt < 16; attempt += 1) {
    if (await cell.waitFor({ state: "attached", timeout: 1_500 }).then(() => true, () => false)) break;
    const shown = (await calendar.locator("button[data-date]").first().getAttribute("data-date")).slice(0, 7);
    await navigation.nth(date.slice(0, 7) < shown ? 0 : 1).click();
  }
  if ((await cell.count()) === 0) throw new Error(`Jour ${date} introuvable dans le calendrier (hors de la fenêtre affichable).`);
  if ((await cell.isDisabled()) || (await cell.getAttribute("aria-disabled")) === "true") {
    throw new Error(`Jour ${date} non libre dans le calendrier : impossible de le choisir comme un client.`);
  }
  await cell.scrollIntoViewIfNeeded();
  await cell.click();
}

/** Arrivée puis départ (pour une journée seule : deux clics sur le même jour). */
export async function pickDates(page, start, end) {
  const calendar = await waitForCalendar(page);
  await clickDay(page, calendar, start);
  await clickDay(page, calendar, end);
}

/** Arrivée affichée comme choisie (première date sélectionnée du calendrier), ou "". */
export async function shownArrival(page) {
  const calendar = await waitForCalendar(page);
  const first = calendar.locator('td[aria-selected="true"] button[data-date]').first();
  return (await first.count()) === 0 ? "" : await first.getAttribute("data-date");
}
