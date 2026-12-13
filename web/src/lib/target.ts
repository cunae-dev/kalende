// Cible du code partagé : faux dans le build web (vite.config.js), vrai dans l'app React Native,
// qui le pose avant de charger ce code (mobile/src/boot.ts). Hors Vite (tests), c'est le web.
declare const __KALENDE_MOBILE__: boolean | undefined;

export const mobileApp: boolean = typeof __KALENDE_MOBILE__ === 'boolean' && __KALENDE_MOBILE__;
