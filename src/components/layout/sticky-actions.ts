// Décalage du bas des barres d'actions collantes (« sticky ») des formulaires
// de l'espace client, pour qu'elles restent entières et cliquables.
//
// Mobile : au-dessus de la navigation du bas d'AppNav (fixed bottom-0 z-40),
// haute de 1 + 4 + 56 + max(5,6 px, safe-area) = 66,6 px sans encoche.
// 4,75rem (76 px) + safe-area laisse 9,4 px d'écart sans encoche, 15 px avec.
//
// À partir de md : au-dessus du sélecteur de langue (bottom-6 left-6, 50 px de
// haut) et du bouton « Signaler un problème » (bottom-6 right-6, 44 px), qui
// montent jusqu'à 74 px du bas ; 5,25rem (84 px) laisse 10 px d'écart.
//
// Mesuré par npm run check:barre-actions-mobile.
export const STICKY_ACTIONS_BOTTOM = "bottom-[calc(4.75rem+env(safe-area-inset-bottom))] md:bottom-[5.25rem]";
