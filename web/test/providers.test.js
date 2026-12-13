import assert from 'node:assert/strict';
import { test } from 'node:test';
import { providers } from '../src/lib/providers/catalog.ts';
import { categoryAfterSuggestion, detectProvider, initialOf, oneTypo, providerWords, suggestedCategoryId } from '../src/lib/providers/detect.ts';
import { logos } from '../src/lib/providers/logos.ts';
import { isRefused, readRefusals, saveRefusal } from '../src/lib/providers/refusals.ts';

const found = (/** @type {string} */ name) => {
  const match = detectProvider(name);
  return match && [match.provider.name, match.category];
};

test('la base : chaque logo cité existe, aucun tracé en trop, pas de variante en double', () => {
  assert.ok(providers.length >= 200);
  const used = providers.flatMap((provider) => provider.logo ?? []);
  assert.ok(used.length >= 130);
  assert.deepEqual([...new Set(used)].toSorted(), Object.keys(logos).toSorted());
  // Le tracé « max » de Simple Icons est celui d'un autre logiciel (Cycling '74) : HBO Max a le sien.
  assert.equal(detectProvider('HBO Max')?.provider.logo, 'hbomax');
  assert.equal(logos.max, undefined);
  const seen = new Map();
  for (const provider of providers) {
    for (const alias of provider.aliases) {
      const key = providerWords(typeof alias === 'string' ? alias : alias[0]).join('');
      assert.ok(key, `variante vide pour ${provider.name}`);
      assert.equal(seen.get(key) ?? provider.name, provider.name, `« ${key} » est à deux fournisseurs`);
      seen.set(key, provider.name);
    }
  }
  assert.equal(new Set(providers.map((provider) => provider.name)).size, providers.length);
});

test('une marque mère ou un ancien nom reconnaît le service', () => {
  assert.deepEqual(found('Anthropic'), ['Claude', 'Logiciels']);
  assert.deepEqual(found('Claude Pro'), ['Claude', 'Logiciels']);
  assert.deepEqual(found('Claude Max'), ['Claude', 'Logiciels']);
  assert.deepEqual(found('OpenAI'), ['ChatGPT', 'Logiciels']);
  assert.deepEqual(found('Twitter Blue'), ['X Premium', 'Divertissement']);
  assert.deepEqual(found('Tutanota'), ['Tuta', 'Logiciels']);
  assert.deepEqual(found('OCS'), ['Canal+', 'Streaming']);
  assert.deepEqual(found('Photoshop'), ['Adobe Creative Cloud', 'Logiciels']);
  // La marque mère seule reste une solution de repli : le service précis l'emporte.
  assert.deepEqual(found('Google Gemini'), ['Google Gemini', 'Logiciels']);
  assert.deepEqual(found('Google'), ['Google One', 'Logiciels']);
  assert.deepEqual(found('APPLE.COM/BILL'), ['Apple One', 'Logiciels']);
  assert.deepEqual(found('Apple Music'), ['Apple Music', 'Divertissement']);
  assert.deepEqual(found('Uber Eats'), ['Uber Eats', 'Alimentation']);
});

test('mots collés, séparés ou ponctués autrement', () => {
  assert.deepEqual(found('Chat GPT'), ['ChatGPT', 'Logiciels']);
  assert.deepEqual(found('disneyplus'), ['Disney+', 'Streaming']);
  assert.deepEqual(found('Disney Plus'), ['Disney+', 'Streaming']);
  assert.deepEqual(found('canal plus'), ['Canal+', 'Streaming']);
  assert.deepEqual(found('YoutubePremium'), ['YouTube Premium', 'Streaming']);
  assert.deepEqual(found('claude.ai'), ['Claude', 'Logiciels']);
  assert.deepEqual(found('PAYPAL *NETFLIX.COM'), ['Netflix', 'Streaming']);
  assert.deepEqual(found('PRLV SEPA EDF'), ['EDF', 'Électricité']);
  assert.deepEqual(found('Go Daddy'), ['GoDaddy', 'Logiciels']);
  assert.deepEqual(found("L'Équipe"), ["L'Équipe", 'Presse']);
  assert.equal(found('s fr'), null);
});

test('une faute de frappe sur un nom assez long', () => {
  assert.deepEqual(found('Netflx'), ['Netflix', 'Streaming']);
  assert.deepEqual(found('Spotfy'), ['Spotify', 'Divertissement']);
  assert.deepEqual(found('Duolingp'), ['Duolingo', 'Logiciels']);
  assert.deepEqual(found('Perplexiy'), ['Perplexity', 'Logiciels']);
  assert.deepEqual(found('Bitwardne'), ['Bitwarden', 'Logiciels']);
  // Trop court pour une faute : « Tidl », « Fre » et « Orang » ne sont pas reconnus.
  assert.equal(found('Tidl'), null);
  assert.equal(found('Fre'), null);
  assert.equal(found('Orang'), null);
  // Un vrai mot français proche d'une marque n'est pas une faute.
  assert.equal(found('Copilote'), null);
  assert.equal(found('Télégramme'), null);
  // Une variante exacte passe avant une faute (« netlify » n'est pas « netflix »).
  assert.deepEqual(found('Netlify'), ['Netlify', 'Logiciels']);
});

test('une faute : ajout, retrait, remplacement ou inversion, jamais deux', () => {
  assert.ok(oneTypo('netflx', 'netflix'));
  assert.ok(oneTypo('netflixx', 'netflix'));
  assert.ok(oneTypo('netflox', 'netflix'));
  assert.ok(oneTypo('nteflix', 'netflix'));
  assert.ok(!oneTypo('netflix', 'netflix'));
  assert.ok(!oneTypo('ntflx', 'netflix'));
  assert.ok(!oneTypo('alliance', 'allianz'));
});

test('noms courants sans rapport : aucun fournisseur', () => {
  for (const name of ['Loyer', 'Assurance habitation', 'Mutuelle', 'Croquettes pour le chat', 'Électricité', 'Crèche', 'Cantine', 'Box internet', 'Abonnement salle']) {
    assert.equal(found(name), null, name);
  }
});

test('détection sans casse ni accents, sur des mots entiers', () => {
  assert.deepEqual(found('SFR'), ['SFR', 'Internet']);
  assert.deepEqual(found('Ma Sfr  Box'), ['SFR', 'Internet']);
  assert.deepEqual(found('TotalÉnergies'), ['TotalEnergies', 'Électricité']);
  assert.deepEqual(found('Abonnement Canal+'), ['Canal+', 'Streaming']);
  assert.equal(found('sfra'), null);
  assert.equal(found('Freelance'), null);
  assert.equal(found(''), null);
});

test('la variante la plus longue l’emporte, et « free mobile » propose Mobile', () => {
  assert.deepEqual(found('Free'), ['Free', 'Internet']);
  assert.deepEqual(found('free mobile'), ['Free', 'Mobile']);
  assert.deepEqual(found('YouTube Music'), ['YouTube Music', 'Divertissement']);
});

test('la catégorie proposée est celle du foyer, si elle existe', () => {
  const categories = [{ id: '1', name: 'internet' }, { id: '2', name: 'Mobile' }];
  assert.equal(suggestedCategoryId(detectProvider('sfr'), categories), '1');
  assert.equal(suggestedCategoryId(detectProvider('netflix'), categories), '');
  assert.equal(suggestedCategoryId(null, categories), '');
  // Foyer créé en anglais : ses catégories par défaut ont un nom anglais.
  const english = [{ id: 'e1', name: 'Software' }, { id: 'e2', name: 'Electricity' }, { id: 'e3', name: 'Streaming' }];
  assert.equal(suggestedCategoryId(detectProvider('Claude'), english), 'e1');
  assert.equal(suggestedCategoryId(detectProvider('EDF'), english), 'e2');
  assert.equal(suggestedCategoryId(detectProvider('Netflix'), english), 'e3');
});

test('la suggestion ne remplace jamais un choix déjà fait', () => {
  assert.equal(categoryAfterSuggestion('', false, '1'), '1');
  assert.equal(categoryAfterSuggestion('1', false, ''), '');
  assert.equal(categoryAfterSuggestion('2', true, '1'), '2');
  assert.equal(categoryAfterSuggestion('', true, '1'), '');
});

test('refus retenu par abonnement et par nom', () => {
  const data = new Map();
  const store = {
    getItem: (/** @type {string} */ k) => data.get(k) ?? null,
    setItem: (/** @type {string} */ k, /** @type {string} */ v) => { data.set(k, v); },
  };
  const refusals = saveRefusal('a', 'Assurance Max', true, store);
  assert.ok(isRefused(refusals, 'a', 'assurance max'));
  assert.ok(!isRefused(refusals, 'a', 'Max'));
  assert.ok(!isRefused(refusals, 'b', 'Assurance Max'));
  assert.deepEqual(saveRefusal('a', 'Assurance Max', false, store), {});
  data.set('kalende.fournisseurs-refuses', 'illisible');
  assert.deepEqual(readRefusals(store), {});
});

test('initiale de la pastille', () => {
  assert.equal(initialOf(' électricité'), 'É');
  assert.equal(initialOf(''), '?');
});

test('logos chargés une fois à la demande ; un échec laisse réessayer', async () => {
  const { loadedLogos, loadLogos } = await import('../src/lib/providers/logo-loader.ts');
  assert.equal(loadedLogos(), null);
  assert.deepEqual(await loadLogos(() => Promise.reject(new Error('morceau introuvable'))), {});
  assert.equal(loadedLogos(), null);
  let calls = 0;
  const load = async () => { calls += 1; return { logos }; };
  assert.equal(await loadLogos(load), logos);
  assert.equal(await loadLogos(load), logos);
  assert.equal(calls, 1);
  assert.equal(loadedLogos(), logos);
});

test('chaque variante reconnaît son propre fournisseur, jamais un voisin', () => {
  for (const provider of providers) {
    for (const alias of provider.aliases) {
      const text = typeof alias === 'string' ? alias : alias[0];
      assert.equal(detectProvider(text)?.provider.name, provider.name, text);
    }
  }
});
