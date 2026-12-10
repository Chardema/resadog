/**
 * Changement d'étape du tunnel : le haut de la nouvelle étape s'affiche juste
 * sous l'en-tête fixe (header[data-app-nav]) et son titre reçoit le focus,
 * pour que le lecteur d'écran l'annonce. Sans animation si l'utilisateur a
 * demandé moins de mouvements. Sert aussi au message T6a à la reprise
 * (/booking?reprise=1 sans l'adresse).
 */

// Espace entre le bas de l'en-tête et le titre de l'étape.
export const STEP_TITLE_GAP_PX = 16;

export function getFixedHeaderBottom(doc: Document = document) {
  const bar = doc.querySelector("header[data-app-nav]")?.firstElementChild;
  return bar ? Math.max(0, Math.round(bar.getBoundingClientRect().bottom)) : 0;
}

// Écart toléré avant de remettre le titre en place.
const SETTLE_TOLERANCE_PX = 8;
// Sans fin de défilement signalée (page déjà en place, navigateur sans
// « scrollend »), vérification après ce délai.
const SETTLE_FALLBACK_MS = 1500;
// Durée pendant laquelle le titre est gardé en place si le contenu au-dessus
// change de hauteur (traduction, session qui arrive à l'ouverture de la page).
const KEEP_IN_PLACE_MS = 3000;

export function revealStepTitle(title: HTMLElement) {
  const doc = title.ownerDocument;
  const win = doc.defaultView ?? window;
  const reduceMotion = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  // Équivalent de scroll-margin-top, calculé sur la hauteur réelle de l'en-tête.
  const margin = getFixedHeaderBottom(doc) + STEP_TITLE_GAP_PX;
  title.style.scrollMarginTop = `${margin}px`;
  title.focus({ preventScroll: true });
  title.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });

  // Remise en place, sans animation : à la fin du défilement animé, qui peut
  // être interrompu pendant l'apparition de l'étape (Chromium, rarement), puis
  // à chaque changement de hauteur de la page pendant KEEP_IN_PLACE_MS (le
  // navigateur ne compense pas toujours). Arrêtée dès que l'utilisateur fait
  // défiler lui-même ou que le titre perd le focus.
  const userEvents = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  let scrolling = !reduceMotion;
  const timers: number[] = [];
  const resizes = typeof win.ResizeObserver === "function" ? new win.ResizeObserver(() => realign()) : null;
  const stop = () => {
    timers.forEach((timer) => win.clearTimeout(timer));
    resizes?.disconnect();
    win.removeEventListener("scrollend", scrollEnded);
    userEvents.forEach((type) => win.removeEventListener(type, stop, true));
  };
  function realign() {
    if (scrolling) return;
    if (!title.isConnected || doc.activeElement !== title) return stop();
    if (Math.abs(title.getBoundingClientRect().top - margin) > SETTLE_TOLERANCE_PX) {
      title.scrollIntoView({ block: "start", behavior: "auto" });
    }
  }
  function scrollEnded() {
    win.removeEventListener("scrollend", scrollEnded);
    scrolling = false;
    realign();
  }
  if (scrolling) {
    win.addEventListener("scrollend", scrollEnded);
    timers.push(win.setTimeout(scrollEnded, SETTLE_FALLBACK_MS));
  }
  resizes?.observe(doc.body);
  timers.push(win.setTimeout(stop, KEEP_IN_PLACE_MS));
  userEvents.forEach((type) => win.addEventListener(type, stop, { capture: true, passive: true }));
}
