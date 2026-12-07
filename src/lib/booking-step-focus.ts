/**
 * Changement d'étape du tunnel : le haut de la nouvelle étape s'affiche juste
 * sous l'en-tête fixe (header[data-app-nav]) et son titre reçoit le focus,
 * pour que le lecteur d'écran l'annonce. Sans animation si l'utilisateur a
 * demandé moins de mouvements.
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

export function revealStepTitle(title: HTMLElement) {
  const doc = title.ownerDocument;
  const win = doc.defaultView ?? window;
  const reduceMotion = win.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
  // Équivalent de scroll-margin-top, calculé sur la hauteur réelle de l'en-tête.
  const margin = getFixedHeaderBottom(doc) + STEP_TITLE_GAP_PX;
  title.style.scrollMarginTop = `${margin}px`;
  title.focus({ preventScroll: true });
  title.scrollIntoView({ block: "start", behavior: reduceMotion ? "auto" : "smooth" });
  if (reduceMotion) return;

  // Le défilement animé peut être interrompu pendant l'apparition de l'étape
  // (Chromium, rarement) : une seule remise en place, sans animation, à la
  // fin du défilement. Annulée dès que l'utilisateur fait défiler lui-même.
  const userEvents = ["wheel", "touchstart", "keydown", "pointerdown"] as const;
  let timer = 0;
  const stop = () => {
    win.clearTimeout(timer);
    win.removeEventListener("scrollend", settle);
    userEvents.forEach((type) => win.removeEventListener(type, stop, true));
  };
  function settle() {
    stop();
    if (!title.isConnected || doc.activeElement !== title) return;
    if (Math.abs(title.getBoundingClientRect().top - margin) > SETTLE_TOLERANCE_PX) {
      title.scrollIntoView({ block: "start", behavior: "auto" });
    }
  }
  win.addEventListener("scrollend", settle);
  userEvents.forEach((type) => win.addEventListener(type, stop, { capture: true, passive: true }));
  timer = win.setTimeout(settle, SETTLE_FALLBACK_MS);
}
