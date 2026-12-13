// Le moteur JavaScript d'Android (Hermes) n'a ni Intl.PluralRules ni Array.prototype.toSorted,
//    que le code commun utilise (pluriels, tri des listes de choix). Sans eux, le calendrier et les
//    formulaires d'ajout plantaient. On ne les ajoute que s'ils manquent.
export function toSortedFallback<T>(list: readonly T[], compare?: (a: T, b: T) => number): T[] {
  return Array.prototype.slice.call(list).sort(compare);
}

/** Règles cardinales des deux langues de Kalende : 0 et 1 au singulier en français, 1 seul en anglais. */
export function cardinalPlural(count: number, french: boolean): 'one' | 'other' {
  const n = Math.abs(count);
  if (french) return n < 2 ? 'one' : 'other';
  return n === 1 ? 'one' : 'other';
}

if (typeof Array.prototype.toSorted !== 'function') {
  Object.defineProperty(Array.prototype, 'toSorted', {
    configurable: true,
    writable: true,
    value: function toSorted<T>(this: T[], compare?: (a: T, b: T) => number) {
      return toSortedFallback(this, compare);
    },
  });
}

if (typeof Intl.PluralRules !== 'function') {
  class PluralRules {
    private readonly french: boolean;

    constructor(locales?: string | string[]) {
      const locale = (Array.isArray(locales) ? locales[0] : locales) ?? 'fr';
      this.french = locale.toLowerCase().startsWith('fr');
    }

    select(count: number): 'one' | 'other' {
      return cardinalPlural(count, this.french);
    }
  }
  Object.defineProperty(Intl, 'PluralRules', { configurable: true, writable: true, value: PluralRules });
}

export {};
