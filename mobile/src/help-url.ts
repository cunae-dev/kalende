// Adresse de la documentation selon la langue de l'app (HelpLink.svelte du web).
import type { Locale } from './shared.ts';

export function docUrl(lang: Locale): string {
  return lang === 'en' ? 'https://doc.kalende.fr/en/' : 'https://doc.kalende.fr/';
}

export function webhookDocUrl(lang: Locale): string {
  return lang === 'en' ? 'https://doc.kalende.fr/en/api#webhook' : 'https://doc.kalende.fr/api#webhook';
}
