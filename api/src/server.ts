import { buildApp, version } from './app.ts';
import { createDb } from './db.ts';
import { purge } from './purge.ts';
import { groupedSecret, parseSetupCode } from './secrets.ts';
import { prepareDatabase } from './startup.ts';
import { errorLogFields, loggerOptions, parseLogLevel } from './log-level.ts';
import { aliasWarning, parseModeValue } from './mode.ts';
import { parseDemo, resetDemo } from './demo.ts';
import { parseTrustProxy } from './trust-proxy.ts';
import { parseCorsOrigins } from './cors.ts';
import { parseSignup } from './signup.ts';
import { parseIconMaxBytes } from './icons.ts';
import { parseRatesUrl, refreshRates } from './rates.ts';
import { parseIconLibraryUrl } from './icon-library.ts';
import { parseMailConfig } from './mail/config.ts';
import { SmtpMailer } from './mail/mailer.ts';
import { MailService } from './mail/service.ts';
import { deliverWebhooks, scanWebhooks } from './webhook/delivery.ts';
import { webhookKey } from './webhook/secret.ts';

// Arrêt immédiat, message clair, si TRUST_PROXY est invalide, si DATABASE_URL manque
// ou si la base est injoignable.
const trustProxy = parseTrustProxy(process.env.TRUST_PROXY);
const corsOrigins = parseCorsOrigins(process.env.CORS_ORIGINS);
const signupOpen = parseSignup(process.env.KALENDE_SIGNUP);
const givenSetupCode = parseSetupCode(process.env.KALENDE_SETUP_CODE);
const mailConfig = parseMailConfig(process.env, signupOpen);
const iconMaxBytes = parseIconMaxBytes(process.env.KALENDE_ICON_MAX_BYTES);
const ratesUrl = parseRatesUrl(process.env.KALENDE_RATES_URL);
const iconLibrary = parseIconLibraryUrl(process.env.KALENDE_ICON_LIBRARY);
const demo = parseDemo(process.env.KALENDE_DEMO);
const logLevel = parseLogLevel(process.env.LOG_LEVEL);
const db = createDb(process.env.DATABASE_URL);
// Mode noté en base au premier démarrage : la variable peut ensuite manquer, pas le contredire.
const mode = await prepareDatabase(db, process.env.KALENDE_MODE, signupOpen, demo);
// Ancien nom (selfhost, service) : accepté, signalé au journal une fois l'application prête.
const modeWarning = aliasWarning(parseModeValue(process.env.KALENDE_MODE));
// Démo (#65) : base vide au premier démarrage, remplie avec les données d'exemple.
if (demo && (await db.query('SELECT 1 FROM app_user LIMIT 1')).rows.length === 0) await resetDemo(db, mode);
// Premier lancement chez soi : un code prouve qu'on a la main sur le serveur. Gardé en mémoire.
const setupRequired = mode === 'standalone' && (await db.query('SELECT 1 FROM app_user LIMIT 1')).rows.length === 0;
const setupCode = setupRequired ? (givenSetupCode ?? groupedSecret()) : undefined;

// Démo : jamais de mail, même si SMTP est réglé.
const mailer = !demo && mailConfig?.smtp ? new SmtpMailer(mailConfig.smtp) : null;
const mail = !demo && mailConfig
  ? new MailService({ db, mailer, secret: mailConfig.secret, publicUrl: mailConfig.publicUrl })
  : null;

const webhookSecret = process.env.KALENDE_SECRET ?? '';
const webhookNetwork = { allowPrivate: mode === 'standalone' && process.env.KALENDE_WEBHOOK_ALLOW_PRIVATE === 'on' };
const app = await buildApp({
  db,
  webDir: process.env.WEB_DIR,
  mode,
  setupCode,
  signupOpen,
  mail,
  secret: mailConfig?.secret ?? '',
  webhookSecret,
  webhookNetwork,
  trustProxy,
  corsOrigins,
  iconMaxBytes,
  iconLibrary,
  demo,
  ratesEnabled: ratesUrl !== null,
  logger: loggerOptions(logLevel),
});
let webhookTimer: NodeJS.Timeout | undefined;
let webhookScan: Promise<void> | undefined;
let webhookDelivery: Promise<void> | undefined;
app.addHook('onClose', async () => {
  clearInterval(webhookTimer);
  await Promise.all([webhookScan, webhookDelivery]);
  mailer?.close();
  await db.end();
});

if (modeWarning) app.log.warn(modeWarning);

if (setupRequired && !givenSetupCode) {
  app.log.warn(`Installation vide. Code d'installation : ${setupCode}`);
}

// Nettoyage (jetons expirés, inscriptions jamais validées) au démarrage puis toutes les heures.
const clean = () => purge(db).catch((error: unknown) => app.log.error(errorLogFields(error), 'nettoyage échoué'));
await clean();
setInterval(clean, 60 * 60 * 1000).unref();

// Taux de change (#82) : au démarrage, sans le retarder, puis toutes les 12 heures. off : aucun appel.
if (ratesUrl) {
  const refresh = () => refreshRates(db, ratesUrl, app.log);
  void refresh();
  setInterval(refresh, 12 * 60 * 60 * 1000).unref();
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => void app.close());
}

await app.listen({
  host: process.env.HOST ?? '127.0.0.1',
  port: Number(process.env.PORT ?? 3000),
});

if (!demo) {
  const options = { network: webhookNetwork, key: webhookKey(webhookSecret), version };
  const tick = () => {
    const now = new Date();
    // L'évaluation est horaire par foyer. La cadence courte sert aux décalages de fuseau et aux reprises.
    webhookScan ??= scanWebhooks(db, now, version)
      .catch(() => app.log.error('évaluation des notifications webhook échouée'))
      .finally(() => { webhookScan = undefined; });
    webhookDelivery ??= deliverWebhooks(db, now, options)
      .catch(() => app.log.error('envoi des notifications webhook échoué'))
      .finally(() => { webhookDelivery = undefined; });
  };
  tick();
  webhookTimer = setInterval(tick, 15_000).unref();
}
