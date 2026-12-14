// Textes propres à l'app mobile, absents du web. Tout le reste vient du dictionnaire commun (t).
import { locale, type Locale } from './shared.ts';

import fr from './i18n/fr.json' with { type: 'json' };
import en from './i18n/en.json' with { type: 'json' };
import de from './i18n/de.json' with { type: 'json' };
import es from './i18n/es.json' with { type: 'json' };
import it from './i18n/it.json' with { type: 'json' };
import nl from './i18n/nl.json' with { type: 'json' };
import pt from './i18n/pt.json' with { type: 'json' };
import pl from './i18n/pl.json' with { type: 'json' };
import sv from './i18n/sv.json' with { type: 'json' };
import cs from './i18n/cs.json' with { type: 'json' };
import da from './i18n/da.json' with { type: 'json' };

export type MobileKey = keyof typeof fr;

const messages = { fr, en, de, es, it, nl, pt, pl, sv, cs, da } satisfies Record<string, typeof fr>;

export function mFor(lang: Locale, key: MobileKey, values: Record<string, string | number> = {}) {
  const text = messages[lang][key] || en[key] || fr[key];
  return text.replace(/\{(\w+)\}/g, (whole, name: string) => name in values ? String(values[name]) : whole);
}

export function m(key: MobileKey, values: Record<string, string | number> = {}) {
  return mFor(locale(), key, values);
}
