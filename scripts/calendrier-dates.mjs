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

async function showDay(calendar, date) {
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
  return cell;
}

async function clickDay(page, calendar, date) {
  const cell = await showDay(calendar, date);
  await cell.scrollIntoViewIfNeeded();
  await cell.click();
}

/** Arrivée puis départ (pour une journée seule : deux clics sur le même jour). */
export async function pickDates(page, start, end) {
  const calendar = await waitForCalendar(page);
  await clickDay(page, calendar, start);
  await clickDay(page, calendar, end);
}

/** Clic sur un seul jour (arrivée seule, départ attendu). */
export async function pickDay(page, date) {
  const calendar = await waitForCalendar(page);
  await clickDay(page, calendar, date);
}

/**
 * Arrivée puis départ en un seul geste : les deux clics partent dans la même
 * tâche de la page, sans attente entre eux. Pour les contrôles de revalidation
 * différée (code promo, 400 ms) : avec deux clics Playwright espacés, l'état
 * intermédiaire « 1 nuit » posé par le clic d'arrivée vivait plus de 400 ms et
 * déclenchait sa propre revalidation.
 */
export async function pickDatesQuick(page, start, end) {
  const calendar = await waitForCalendar(page);
  // Affiche le mois de l'arrivée (navigation et contrôles de clickDay, sans cliquer).
  await showDay(calendar, start);
  const error = await calendar.evaluate(async (root, [from, to]) => {
    const tick = () => new Promise((resolve) => setTimeout(resolve, 0));
    const day = (date) => root.querySelector(`button[data-date="${date}"]`);
    const usable = (button) => button && !button.disabled && button.getAttribute("aria-disabled") !== "true";
    if (!usable(day(from))) return `Jour ${from} non libre dans le calendrier.`;
    day(from).click();
    await tick();
    for (let attempt = 0; attempt < 3 && !day(to); attempt += 1) {
      root.querySelectorAll("button:not([data-date])")[1]?.click();
      await tick();
    }
    if (!usable(day(to))) return `Jour ${to} introuvable ou non libre dans le calendrier.`;
    day(to).click();
    return "";
  }, [start, end]);
  if (error) throw new Error(error);
}

/**
 * Série de changements rapides (arrivée fixe, départs successifs), entièrement
 * dans la page avec `gapMs` entre deux changements. Avec un appel Playwright par
 * changement, un départ dans le mois suivant laissait le calendrier sur ce mois :
 * le changement suivant attendait alors 1,5 s le jour d'arrivée (showDay), au-delà
 * du délai de revalidation du code promo (400 ms), et chaque changement
 * déclenchait sa propre revalidation.
 */
export async function pickDatesSeries(page, start, ends, gapMs = 60) {
  const calendar = await waitForCalendar(page);
  await showDay(calendar, start);
  const error = await calendar.evaluate(async (root, [from, targets, gap]) => {
    const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
    const day = (date) => root.querySelector(`button[data-date="${date}"]`);
    const usable = (button) => button && !button.disabled && button.getAttribute("aria-disabled") !== "true";
    const shownMonth = () => root.querySelector("button[data-date]")?.getAttribute("data-date").slice(0, 7) ?? "";
    const reach = async (date) => {
      for (let attempt = 0; attempt < 3 && !day(date); attempt += 1) {
        root.querySelectorAll("button:not([data-date])")[date.slice(0, 7) < shownMonth() ? 0 : 1]?.click();
        await wait(0);
      }
      return usable(day(date));
    };
    for (const [index, to] of targets.entries()) {
      if (index > 0) await wait(gap);
      if (!(await reach(from))) return `Jour ${from} introuvable ou non libre dans le calendrier.`;
      day(from).click();
      await wait(0);
      if (!(await reach(to))) return `Jour ${to} introuvable ou non libre dans le calendrier.`;
      day(to).click();
      await wait(0);
    }
    return "";
  }, [start, ends, gapMs]);
  if (error) throw new Error(error);
}

/** Arrivée affichée comme choisie (première date sélectionnée du calendrier), ou "". */
export async function shownArrival(page) {
  const calendar = await waitForCalendar(page);
  const first = calendar.locator('td[aria-selected="true"] button[data-date]').first();
  return (await first.count()) === 0 ? "" : await first.getAttribute("data-date");
}
