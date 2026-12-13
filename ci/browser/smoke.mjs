// Smoke navigateur de la CI Kalende : connexion au foyer de démo, mois affiché,
// ajout puis suppression d'un abonnement, export CSV, axe-core sur l'accueil et les paramètres.
// Aucun compte privilégié : le foyer de démo est public et ses données sont fictives.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';

const base = process.env.BASE_URL ?? 'http://app:3000';
// Second serveur, mêmes données, sans le mode démo : les fenêtres d'administration y existent.
const adminBase = process.env.ADMIN_BASE_URL ?? '';
const adminInviteFile = process.env.ADMIN_INVITE_FILE ?? '';
const axeSource = readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
const name = `Smoke CI ${Date.now()}`;
const errors = [];
const fail = (message) => { throw new Error(message); };
const log = (message) => console.log(`smoke: ${message}`);

async function waitForApp(url = base) {
  for (let i = 0; i < 90; i += 1) {
    try {
      const response = await fetch(`${url}/api/health`);
      if (response.ok) return;
    } catch {
      // Le service applicatif démarre encore.
    }
    await new Promise((resolve) => setTimeout(resolve, 1000));
  }
  fail(`l'application ne répond pas sur ${url}/api/health`);
}

async function axe(page, label) {
  await page.addScriptTag({ content: axeSource });
  const result = await page.evaluate(async () =>
    await globalThis.axe.run(document, {
      runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'] },
    }),
  );
  const serious = result.violations.filter((v) => v.impact === 'serious' || v.impact === 'critical');
  if (serious.length > 0) {
    for (const violation of serious) {
      console.error(`axe ${label}: ${violation.id} (${violation.impact}) sur ${violation.nodes.length} élément(s)`);
      for (const node of violation.nodes.slice(0, 5)) console.error(`  ${node.target.join(' ')}`);
    }
    fail(`axe ${label}: ${serious.length} violation(s) grave(s)`);
  }
  log(`axe ${label}: OK (${result.violations.length} violation(s), aucune grave)`);
}

async function deleteByName(page, token) {
  const list = await page.evaluate(async (t) =>
    (await fetch('/api/v1/commitments', { headers: { authorization: `Bearer ${t}` } })).json(), token);
  const item = list.find((entry) => entry.name === name);
  if (!item) return false;
  const status = await page.evaluate(async ({ t, id }) =>
    (await fetch(`/api/v1/commitments/${id}`, {
      method: 'DELETE',
      headers: { authorization: `Bearer ${t}` },
    })).status, { t: token, id: item.id });
  if (status !== 204) fail(`suppression : statut ${status}`);
  return true;
}

async function axeSettingsTabs(page, label) {
  const nav = page.getByRole('navigation', { name: 'Rubriques des paramètres' });
  for (const name of ['Apparence', 'Compte', 'Notifications', 'Administration']) {
    await nav.getByRole('link', { name: new RegExp(`^${name}`) }).click();
    await page.waitForFunction((wanted) => {
      const current = [...document.querySelectorAll('nav[aria-label="Rubriques des paramètres"] a')]
        .find((link) => link.getAttribute('aria-current') === 'page');
      return current !== undefined && current.textContent.trim().startsWith(wanted);
    }, name);
    await axe(page, `${label} ${name}`);
  }
}

/** Mêmes données, second serveur sans mode démo : onglets et fenêtres d'administration. */
async function adminAxePass() {
  if (!adminBase) {
    log('axe administration: ADMIN_BASE_URL absent, ignoré');
    return;
  }
  if (!adminInviteFile) {
    log('axe administration: ADMIN_INVITE_FILE absent, ignoré');
    return;
  }
  await waitForApp(adminBase);
  const context = await browser.newContext({ locale: 'fr-FR', bypassCSP: true });
  const page = await context.newPage();
  try {
    // Lien d'invitation du foyer d'administration : au premier passage, choisir le mot de
    // passe (lien à usage unique) ; au second, le lien est consommé et on se connecte.
    await page.goto(readFileSync(adminInviteFile, 'utf8').trim(), { waitUntil: 'networkidle' });
    const newPassword = page.locator('input[name="newPassword"]');
    if (await newPassword.count()) {
      await newPassword.fill('ci-admin-kalende-2026');
      await page.getByRole('button', { name: /^Enregistrer le mot de passe/ }).click();
      // Au premier passage le mot de passe est enregistré et la page revient à la connexion ;
      // au second, le jeton à usage unique est refusé : on va aussi à la connexion.
      await page.waitForTimeout(2000);
    }
    // Qu'il ait réussi (retour à la connexion) ou que le jeton soit déjà consommé, on revient
    // à la page de connexion pour la suite.
    await page.goto(`${adminBase}/`, { waitUntil: 'networkidle' });
    await page.locator('input[name="identifier"]').fill('admin@example.invalid');
    await page.locator('input[name="password"]').fill('ci-admin-kalende-2026');
    await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
    await page.getByRole('link', { name: 'Accueil' }).waitFor({ timeout: 20000 });
    await page.getByRole('link', { name: 'Paramètres' }).click();
    await axeSettingsTabs(page, 'administration');

    await page.getByRole('button', { name: /^Vider les données/ }).click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    await axe(page, 'administration fenêtre Vider les données');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });

    await page.getByRole('button', { name: /^Supprimer mon compte/ }).click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    await axe(page, 'administration fenêtre Supprimer mon compte');
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden' });
    log('axe administration: 4 onglets et 2 fenêtres OK');
  } finally {
    await context.close();
  }
}

// Adresse au fragment mal encodé (#137, #138) : la page s'affiche, sans erreur de page ni en console.
async function malformedHashPass(context) {
  const page = await context.newPage();
  const problems = [];
  page.on('pageerror', (error) => problems.push(`erreur de page : ${error.message}`));
  page.on('console', (message) => { if (message.type() === 'error') problems.push(`console : ${message.text()}`); });
  await page.goto(`${base}/#%`, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Se connecter', exact: true }).waitFor({ timeout: 20000 });
  await page.close();
  if (problems.length > 0) fail(`/#% : ${problems.join(' ; ')}`);
  log('/#% affiché, console propre');
}

const browser = await chromium.launch({ args: ['--no-sandbox'] });
let added = false;
try {
  await waitForApp();
  const context = await browser.newContext({ locale: 'fr-FR', bypassCSP: true, acceptDownloads: true });
  await malformedHashPass(context);
  const page = await context.newPage();
  await page.goto(`${base}/`, { waitUntil: 'networkidle' });
  const identifier = page.locator('input[name="identifier"]');
  const password = page.locator('input[name="password"]');
  if ((await identifier.inputValue()) !== 'demo') await identifier.fill('demo');
  if ((await password.inputValue()) !== 'demo-kalende') await password.fill('demo-kalende');
  await page.getByRole('button', { name: 'Se connecter', exact: true }).click();
  await page.getByRole('link', { name: 'Accueil' }).waitFor({ timeout: 20000 });
  await page.getByRole('progressbar').waitFor({ timeout: 20000 });
  log('connexion au foyer de démo');

  const home = await page.locator('main').innerText();
  if (!/\b(janvier|février|mars|avril|mai|juin|juillet|août|septembre|octobre|novembre|décembre)\s+\d{4}\b/i.test(home)) {
    fail('le mois courant ne s’affiche pas');
  }
  if (!/Dépenses/.test(home) || !/Abonnements/.test(home)) fail('la carte du mois ou les abonnements manquent');
  log('mois affiché');

  await axe(page, 'accueil');

  await page.getByRole('button', { name: 'Ajouter un abonnement' }).click();
  await page.getByRole('textbox', { name: 'Nom', exact: true }).fill(name);
  await page.getByRole('textbox', { name: /^Prix/ }).fill('1.00');
  await page.getByRole('button', { name: /Enregistrer l.abonnement/ }).click();
  await page.getByText(name, { exact: true }).waitFor({ timeout: 10000 });
  added = true;
  log('abonnement ajouté');

  const token = await page.evaluate(() => JSON.parse(sessionStorage.getItem('kalende.session')).token);
  if (!(await deleteByName(page, token))) fail('abonnement ajouté introuvable pour la suppression');
  added = false;
  await page.reload({ waitUntil: 'networkidle' });
  if ((await page.getByText(name, { exact: true }).count()) > 0) fail('l’abonnement supprimé est encore affiché');
  log('abonnement supprimé');

  await page.getByRole('link', { name: 'Paramètres' }).click();
  // Les quatre onglets des Paramètres, pas seulement celui qui est ouvert.
  await axeSettingsTabs(page, 'paramètres');
  // La boucle finit sur Administration, où se trouve l'export CSV.
  await page.getByRole('button', { name: 'Télécharger le CSV' }).waitFor({ timeout: 10000 });

  const [download] = await Promise.all([
    page.waitForEvent('download'),
    page.getByRole('button', { name: 'Télécharger le CSV' }).click(),
  ]);
  const filename = download.suggestedFilename();
  if (!/^kalende-\d{4}-\d{2}-\d{2}\.csv$/.test(filename)) fail(`nom de CSV inattendu : ${filename}`);
  const path = `/tmp/${filename}`;
  await download.saveAs(path);
  const csv = readFileSync(path, 'utf8');
  if (!csv.includes('Type') || !csv.includes('Nom')) fail('le CSV ne contient pas l’en-tête attendu');
  log(`export CSV: ${filename} (${csv.split('\n').length - 1} ligne(s))`);

  await adminAxePass();
} catch (error) {
  errors.push(error.message);
  console.error(`smoke: ÉCHEC ${error.message}`);
  if (added) {
    try {
      const page = browser.contexts()[0]?.pages()[0];
      if (page) {
        const token = await page.evaluate(() => JSON.parse(sessionStorage.getItem('kalende.session')).token);
        await deleteByName(page, token);
      }
    } catch {
      // Le nettoyage ne doit pas masquer l'échec d'origine.
    }
  }
} finally {
  await browser.close();
}
if (errors.length > 0) process.exit(1);
log('terminé');
