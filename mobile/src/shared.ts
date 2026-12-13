// Code commun avec le web (web/src/lib) : un seul contrat d'API, les mêmes textes FR/EN et les
// mêmes calculs. Toute correction faite côté web profite à l'app, et inversement.
export * from '../../web/src/lib/api.ts';
export * from '../../web/src/lib/format.ts';
export { adminEmailNote, identifierKind } from '../../web/src/lib/identifier.ts';
export { extractCode } from '../../web/src/lib/verification.ts';
export {
  categoryAfterSuggestion, detectProvider, initialOf, suggestedCategoryId,
} from '../../web/src/lib/providers/detect.ts';
export { logos } from '../../web/src/lib/providers/logos.ts';
export * from '../../web/src/lib/i18n/index.ts';
export * from '../../web/src/lib/month-view.ts';
export * from '../../web/src/lib/revision-actions.ts';
export * from '../../web/src/lib/field-errors.ts';
export * from '../../web/src/lib/chart.ts';
export * from '../../web/src/lib/choice.ts';
export * from '../../web/src/lib/view-mode.ts';
export * from '../../web/src/lib/month-nav.ts';
export * from '../../web/src/lib/remainder.ts';
export * from '../../web/src/lib/danger.ts';
export * from '../../web/src/lib/tokens.ts';
export { settingsTabs, type SettingsTab } from '../../web/src/lib/navigation.ts';
export {
  mayOnboard, needsOnboarding, readSkipped, saveSkipped, remainingSuggestions, alreadyAdded, suggestionKeys,
  onboardingSteps, stepNumber, type OnboardingStep,
} from '../../web/src/lib/onboarding.ts';
export {
  defaultServer, normalizeServer, readServer, saveServer, checkServer,
} from '../../web/src/lib/server-address.ts';
export {
  themes, colors, readTheme, saveTheme, readColor, saveColor, type Theme, type Color,
} from '../../web/src/lib/theme.ts';
export {
  scopeFilters, effectiveScope, inScope, monthFigures, type ScopeFilter, type Scope,
} from '../../web/src/lib/scope.ts';
export {
  tourSteps, readTourDone, saveTourDone, type TourStep,
} from '../../web/src/lib/tour.ts';
export {
  buildWebhookInput, formatWebhookTime, generateWebhookSecret, validateWebhookUrl, webhookDirty,
  type WebhookDraft, type WebhookUrlError,
} from '../../web/src/lib/webhook.ts';
