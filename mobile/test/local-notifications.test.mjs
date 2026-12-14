import assert from 'node:assert/strict';
import { test } from 'node:test';
import { intlLocale, locales } from '../src/shared.ts';
import { mFor } from '../src/texts.ts';
import {
  anyLocalNotificationEnabled, clampMonthlyDay, defaultLocalNotificationPrefs,
  localNotificationPrefsKey, notificationWindow, planDueNotifications, planLocalNotifications,
  planMonthlyNotifications, readLocalNotificationPrefs, saveLocalNotificationPrefs, shiftIsoDate,
} from '../src/local-notifications.ts';

function withMemoryStorage(run) {
  const store = new Map();
  const previous = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
  });
  try {
    run(store);
  } finally {
    if (previous) Object.defineProperty(globalThis, 'localStorage', previous);
    else delete globalThis.localStorage;
  }
}

test('localNotificationPrefsKey produit une clé compatible SecureStore et persiste les réglages', () => {
  assert.equal(localNotificationPrefsKey('user-123'), 'kalende.local-notif.user-123');
  assert.equal(localNotificationPrefsKey('a/b:c'), 'kalende.local-notif.a_b_c');
  assert.equal(localNotificationPrefsKey(''), 'kalende.local-notif.default');

  withMemoryStorage((store) => {
    assert.deepEqual(readLocalNotificationPrefs('u1'), defaultLocalNotificationPrefs);
    saveLocalNotificationPrefs('u1', { enabled: true, daysBefore: 7, monthlyEnabled: true, monthlyDay: 15 });
    assert.deepEqual(readLocalNotificationPrefs('u1'), {
      enabled: true, daysBefore: 7, monthlyEnabled: true, monthlyDay: 15,
    });

    store.set(localNotificationPrefsKey('u2'), 'not-json');
    assert.deepEqual(readLocalNotificationPrefs('u2'), defaultLocalNotificationPrefs);

    // Ancien format sans rappel mensuel + valeur hors bornes
    store.set(localNotificationPrefsKey('u3'), JSON.stringify({ enabled: true, daysBefore: 99 }));
    assert.deepEqual(readLocalNotificationPrefs('u3'), {
      enabled: true, daysBefore: 3, monthlyEnabled: false, monthlyDay: 1,
    });

    store.set(localNotificationPrefsKey('u4'), 'null');
    assert.deepEqual(readLocalNotificationPrefs('u4'), defaultLocalNotificationPrefs);
  });
});

test('planMonthlyNotifications gère début de mois, jour libre 1..31 et mois courts', () => {
  assert.equal(clampMonthlyDay(0), 1);
  assert.equal(clampMonthlyDay(45), 31);
  assert.equal(clampMonthlyDay('bad'), 1);
  assert.equal(anyLocalNotificationEnabled({ enabled: false, daysBefore: 3, monthlyEnabled: true, monthlyDay: 1 }), true);
  assert.equal(anyLocalNotificationEnabled(defaultLocalNotificationPrefs), false);

  assert.deepEqual(
    planMonthlyNotifications({ monthlyEnabled: false, monthlyDay: 1 }, { now: new Date(2026, 11, 2, 10, 0), lang: 'fr' }),
    [],
  );

  // Le 2 déc. 2026 à 10:00, rappel le 1er du mois -> démarre au 1er janv. 2027
  const firstOfMonth = planMonthlyNotifications(
    { monthlyEnabled: true, monthlyDay: 1 },
    { now: new Date(2026, 11, 2, 10, 0), lang: 'fr', count: 3 },
  );
  assert.deepEqual(firstOfMonth.map((n) => n.dueDate), ['2027-01-01', '2027-02-01', '2027-03-01']);
  assert.equal(firstOfMonth[0].triggerAt.getHours(), 9);
  assert.match(firstOfMonth[0].title, /Bilan mensuel/);

  // Jour 31 en 2027 (février a 28 jours, avril a 30 jours)
  const endOfMonth = planMonthlyNotifications(
    { monthlyEnabled: true, monthlyDay: 31 },
    { now: new Date(2027, 0, 15, 10, 0), lang: 'en', count: 4 },
  );
  assert.deepEqual(endOfMonth.map((n) => n.dueDate), ['2027-01-31', '2027-02-28', '2027-03-31', '2027-04-30']);
  assert.match(endOfMonth[0].title, /Monthly summary/);

  // Combinaison échéances + mensuel triée chronologiquement
  const combined = planLocalNotifications(
    [{
      entryId: '1', direction: 'expense', name: 'Internet', date: '2027-01-20',
      amountCents: 3999, currency: 'EUR', householdAmountCents: 3999,
    }],
    { enabled: true, daysBefore: 3, monthlyEnabled: true, monthlyDay: 1 },
    { now: new Date(2026, 11, 20, 10, 0), lang: 'fr', monthlyCount: 2 },
  );
  assert.deepEqual(combined.map((n) => n.key), ['monthly:2027-01-01', 'due:2027-01-17', 'monthly:2027-02-01']);
});

test('shiftIsoDate et notificationWindow gèrent les changements de mois et les dates invalides', () => {
  assert.equal(shiftIsoDate('2026-12-02', 60), '2027-01-31');
  assert.equal(shiftIsoDate('2026-03-02', -3), '2026-02-27');
  assert.equal(shiftIsoDate('2026-02-30', 1), null);
  assert.equal(shiftIsoDate('invalid', 1), null);
  assert.deepEqual(notificationWindow('2026-12-02', 30), { from: '2026-12-02', to: '2027-01-01' });
  assert.deepEqual(notificationWindow('bad-date', 30), { from: 'bad-date', to: 'bad-date' });
});

test('planDueNotifications groupe par date, ignore revenus et passé, et formate FR/EN', () => {
  const now = new Date(2026, 11, 2, 10, 0, 0, 0); // 2 déc. 2026 à 10:00
  const occurrences = [
    {
      entryId: '1', direction: 'expense', name: 'Loyer', date: '2026-12-05',
      amountCents: 85000, currency: 'EUR', householdAmountCents: 85000,
    },
    {
      entryId: '2', direction: 'income', name: 'Salaire', date: '2026-12-10',
      amountCents: 250000, currency: 'EUR', householdAmountCents: 250000,
    },
    {
      entryId: '3', direction: 'expense', name: 'Internet', date: '2026-12-10',
      amountCents: 3999, currency: 'EUR', householdAmountCents: 3999,
    },
    {
      entryId: '4', direction: 'expense', name: 'Assurance', date: '2026-12-10',
      amountCents: 4500, currency: 'EUR', householdAmountCents: 4500,
    },
    {
      entryId: '5', direction: 'expense', name: 'Téléphone', date: '2026-12-10',
      amountCents: 1999, currency: 'EUR', householdAmountCents: 1999,
    },
    {
      entryId: '6', direction: 'expense', name: 'Musique', date: '2026-12-15',
      amountCents: 1099, currency: 'EUR', householdAmountCents: 1099,
    },
  ];

  // Désactivé -> aucune notification
  assert.deepEqual(
    planDueNotifications(occurrences, { enabled: false, daysBefore: 3 }, { now, lang: 'fr' }),
    [],
  );

  // Activé 3 jours avant : 2026-12-05 -> 2026-12-02 09:00 (déjà passé à 10:00) donc ignoré
  const fr = planDueNotifications(occurrences, { enabled: true, daysBefore: 3 }, { now, lang: 'fr' });
  assert.equal(fr.length, 2);
  assert.equal(fr[0].key, 'due:2026-12-07');
  assert.equal(fr[0].dueDate, '2026-12-10');
  assert.equal(fr[0].triggerAt.getHours(), 9);
  assert.equal(fr[0].title, '3 échéances dans 3 jours');
  assert.match(fr[0].body, /Internet, Assurance et 1 autre/);

  assert.equal(fr[1].key, 'due:2026-12-12');
  assert.equal(fr[1].title, 'Échéance dans 3 jours');
  assert.match(fr[1].body, /Musique/);

  // Anglais, 1 jour avant, plafonné à 1
  const en = planDueNotifications(occurrences, { enabled: true, daysBefore: 1 }, { now, lang: 'en', maxCount: 1 });
  assert.equal(en.length, 1);
  assert.equal(en[0].key, 'due:2026-12-04');
  assert.equal(en[0].title, 'Expense due tomorrow');
  assert.match(en[0].body, /Loyer/);

  // Anglais multi-échéances 1 jour avant
  const enAll = planDueNotifications(occurrences, { enabled: true, daysBefore: 1 }, { now, lang: 'en' });
  assert.equal(enAll[1].title, '3 expenses due tomorrow');
  assert.match(enAll[1].body, /Internet, Assurance and 1 more/);
});

test('les rappels utilisent les dates, montants et textes de chaque langue disponible', () => {
  const now = new Date(2026, 0, 1);
  const item = { direction: 'expense', name: 'Test', date: '2026-01-20', amountCents: 12345, currency: 'EUR' };
  for (const lang of locales) {
    const tag = intlLocale(lang);
    const date = new Intl.DateTimeFormat(tag, { day: 'numeric', month: 'short' }).format(new Date(2026, 0, 20));
    const amount = new Intl.NumberFormat(tag, { style: 'currency', currency: 'EUR' }).format(123.45);
    for (const daysBefore of [1, 3, 7]) {
      const prefs = { enabled: true, daysBefore };
      const [single] = planDueNotifications([item], prefs, { now, lang });
      assert.equal(single.body, mFor(lang, 'localNotif.dueBodySingle', { name: item.name, amount, date }));
      for (const count of [2, 3, 5, 12, 22]) {
        const [group] = planDueNotifications(Array(count).fill(item), prefs, { now, lang });
        const key = daysBefore === 1 ? 'localNotif.dueTomorrowMany' : 'localNotif.dueInDaysMany';
        assert.equal(group.title, mFor(lang, key, { days: daysBefore, count }));
        assert.doesNotMatch(group.title + group.body, /[{}]/);
      }
    }
  }
});
