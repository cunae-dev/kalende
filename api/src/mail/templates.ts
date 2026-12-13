import { readFile } from 'node:fs/promises';
import { DEFAULT_LOCALE, type Locale } from '../locale.ts';

export type MailUsage = 'verify-email' | 'confirm-email' | 'account-exists' | 'reset-password' | 'invite' | 'join';
export type MailVariables = Record<string, string>;

// Modèles dans api/mails/ (format convenu avec #33) : <usage>/subject.txt, body.txt, body.html,
// et layout.html qui contient {{content}} et {{subject}}.
export const MAILS_DIR = new URL('../../mails/', import.meta.url);

const PLACEHOLDER = /\{\{\s*([A-Za-z]+)\s*\}\}/g;

const escapeHtml = (value: string) =>
  value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c] as string);

/** Remplace {{nom}} ; une variable absente est une erreur (modèle et code désaccordés). */
function fill(template: string, variables: MailVariables, escape: (value: string) => string, file: string): string {
  return template.replace(PLACEHOLDER, (_, name: string) => {
    const value = variables[name];
    if (value === undefined) throw new Error(`Modèle de mail ${file} : variable {{${name}}} non fournie.`);
    return escape(value);
  });
}

/**
 * Modèle dans la langue demandée (`<dir>/<langue>/…`, le français étant à la racine) ; un fichier
 * absent dans cette langue est pris en français.
 */
export async function renderMail(usage: MailUsage, variables: MailVariables, dir: URL = MAILS_DIR, locale: Locale = DEFAULT_LOCALE) {
  const read = async (file: string) => {
    if (locale !== DEFAULT_LOCALE) {
      try {
        return await readFile(new URL(`${locale}/${file}`, dir), 'utf8');
      } catch (error) {
        if ((error as { code?: string }).code !== 'ENOENT') throw error;
      }
    }
    return readFile(new URL(file, dir), 'utf8');
  };
  const [subjectRaw, text, body, layout] = await Promise.all([
    read(`${usage}/subject.txt`),
    read(`${usage}/body.txt`),
    read(`${usage}/body.html`),
    read('layout.html'),
  ]);
  // Sujet sur une ligne : aucun saut de ligne venu d'un nom ne peut ajouter d'en-tête.
  const subject = fill(subjectRaw.trim(), variables, (v) => v.replace(/[\r\n]+/g, ' '), `${usage}/subject.txt`);
  const content = fill(body, variables, escapeHtml, `${usage}/body.html`);
  // Le contenu est déjà échappé ; le sujet l'est pour le <title>.
  const html = fill(layout, { subject: escapeHtml(subject), content }, (v) => v, 'layout.html');
  return { subject, text: fill(text, variables, (v) => v, `${usage}/body.txt`), html };
}
