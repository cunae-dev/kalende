import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { after, before, describe, it } from 'node:test';
import { DEFAULTS } from '../src/defaults.ts';
import { LOCALES } from '../src/locale.ts';
import { MemoryMailer } from '../src/mail/mailer.ts';
import { MailService } from '../src/mail/service.ts';
import { MAILS_DIR } from '../src/mail/templates.ts';
import { freshDb, PASSWORD, PUBLIC_URL, SECRET, signupBody, testApp, type Auth } from './helpers.ts';

const expected = {
  de: { subject: /^Dein Kalende-Code|^Ihr Kalende-Code/, duration: /30 Minuten/, header: '"Typ";"Name"', rent: 'Miete', html: 'de' },
  es: { subject: /^Tu código de Kalende/, duration: /30 minutos/, header: '"Tipo";"Nombre"', rent: 'Alquiler', html: 'es' },
  nl: { subject: /^Je Kalende-code/, duration: /30 minuten/, header: '"Type";"Naam"', rent: 'Huur', html: 'nl' },
  pt: { subject: /^O seu código Kalende/, duration: /30 minutos/, header: '"Tipo";"Nome"', rent: 'Renda', html: 'pt-PT' },
  it: { subject: /^Il tuo codice Kalende/, duration: /30 minuti/, header: '"Tipo";"Nome"', rent: 'Affitto', html: 'it' },
  pl: { subject: /^Twój kod Kalende/, duration: /30 minut/, header: '"Typ";"Nazwa"', rent: 'Czynsz', html: 'pl' },
  sv: { subject: /^Din Kalende-kod/, duration: /30 minuter/, header: '"Typ";"Namn"', rent: 'Hyra', html: 'sv' },
  cs: { subject: /^Váš kód Kalende/, duration: /30 minut/, header: '"Typ";"Název"', rent: 'Nájem', html: 'cs' },
  da: { subject: /^Din Kalende-kode/, duration: /30 minutter/, header: '"Type";"Navn"', rent: 'Husleje', html: 'da' },
} as const;

const sorted = (names: readonly string[]) => [...names].sort((a, b) => a.localeCompare(b));

describe('langues du compte', () => {
  let app: Awaited<ReturnType<typeof testApp>>;
  let mailer: MemoryMailer;
  before(async () => {
    const db = await freshDb();
    mailer = new MemoryMailer();
    const mail = new MailService({ db, mailer, secret: SECRET, publicUrl: PUBLIC_URL, templatesDir: MAILS_DIR });
    app = await testApp({ db, mail });
  });
  after(() => app.close());

  it('les onze langues, et elles seules', () => {
    assert.deepEqual([...LOCALES].sort(), ['cs', 'da', 'de', 'en', 'es', 'fr', 'it', 'nl', 'pl', 'pt', 'sv']);
  });

  for (const [locale, want] of Object.entries(expected)) {
    it(`${locale} : inscription, mail, listes, compte et export CSV`, async () => {
      const email = `${locale}@exemple.test`;
      const signup = await app.inject({ remoteAddress: `10.1.0.${LOCALES.indexOf(locale as keyof typeof expected) + 1}`, method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email, locale } });
      assert.equal(signup.statusCode, 202);
      await app.mail?.idle();
      const mail = mailer.sent.at(-1);
      assert.match(mail?.subject ?? '', want.subject);
      assert.match(mail?.text ?? '', want.duration);
      assert.ok(mail?.html.includes(`<html lang="${want.html}">`));

      await app.db.query('UPDATE app_user SET email_verified_at = now(), signup_pending = false WHERE email = $1', [email]);
      const login = await app.inject({ method: 'POST', url: '/api/v1/auth/login', payload: { identifier: email, password: PASSWORD } });
      const headers: Auth = { authorization: `Bearer ${login.json().token}` };
      assert.equal((await app.inject({ url: '/api/v1/auth/me', headers })).json().locale, locale);

      const categories = (await app.inject({ url: '/api/v1/references/categories', headers })).json().map((r: { name: string }) => r.name);
      assert.deepEqual(sorted(categories), sorted(DEFAULTS[locale as keyof typeof expected].category));
      assert.ok(categories.includes(want.rent));

      const csv = await app.inject({ url: '/api/v1/export/entries.csv', headers });
      assert.ok(csv.body.slice(1).startsWith(want.header), csv.body);

      // Changement de langue sans mot de passe, depuis et vers le français.
      const patch = (value: unknown) => app.inject({ method: 'PATCH', url: '/api/v1/auth/me', headers, payload: { locale: value } });
      assert.equal((await patch('fr')).json().locale, 'fr');
      assert.equal((await patch(locale)).json().locale, locale);
    });
  }

  it('code inconnu, variante régionale ou majuscules : 422, à l’inscription comme au changement', async () => {
    // Une adresse IP par essai : la limite d'inscriptions n'est pas le sujet ici.
    for (const [index, locale] of ['pt-PT', 'pt-BR', 'de-DE', 'DE', 'pl-PL', 'sv-SE', 'cs-CZ', 'da-DK', 'xx', ''].entries()) {
      const remoteAddress = `10.0.0.${index + 1}`;
      const signup = await app.inject({ remoteAddress, method: 'POST', url: '/api/v1/auth/signup', payload: { ...signupBody, email: 'x@exemple.test', locale } });
      assert.equal(signup.statusCode, 422, `inscription ${locale}`);
      const login = await app.inject({ remoteAddress, method: 'POST', url: '/api/v1/auth/login', payload: { identifier: `${index < 5 ? 'de' : 'es'}@exemple.test`, password: PASSWORD } });
      const patch = await app.inject({ remoteAddress, method: 'PATCH', url: '/api/v1/auth/me', headers: { authorization: `Bearer ${login.json().token}` }, payload: { locale } });
      assert.equal(patch.statusCode, 422, `changement ${locale}`);
    }
  });

  it('la base refuse aussi un code inconnu', async () => {
    await assert.rejects(app.db.query("UPDATE app_user SET locale = 'xx'"), /app_user_locale_check/);
  });

  it('chaque langue a ses propres modèles complets, avec les mêmes variables et balises que le français', () => {
    const files = readdirSync(MAILS_DIR, { recursive: true, encoding: 'utf8' })
      .filter((name) => /\.(html|txt)$/.test(name) && !/^(en|de|es|nl|pt|it|pl|sv|cs|da)\//.test(name));
    assert.equal(files.length, 19);
    const variables = (text: string) => [...new Set(text.match(/\{\{\w+\}\}/g))].sort();
    const tags = (text: string) => (text.match(/<\/?[a-z0-9]+/gi) ?? []).join();
    for (const locale of LOCALES) {
      if (locale === 'fr') continue;
      for (const file of files) {
        const french = readFileSync(new URL(file, MAILS_DIR), 'utf8');
        const other: string = readFileSync(new URL(`${locale}/${file}`, MAILS_DIR), 'utf8');
        assert.deepEqual(variables(other), variables(french), `${locale}/${file}`);
        assert.doesNotMatch(other, /foyer|household(?!Name\}\})/i, `${locale}/${file}`);
        if (file.endsWith('subject.txt')) assert.ok(other.trim().split('\n').length === 1 && other.trim().length <= 80, `${locale}/${file}`);
        // Même structure HTML que le modèle anglais.
        if (file.endsWith('.html')) assert.equal(tags(other), tags(readFileSync(new URL(`en/${file}`, MAILS_DIR), 'utf8')), `${locale}/${file}`);
      }
    }
  });
});
