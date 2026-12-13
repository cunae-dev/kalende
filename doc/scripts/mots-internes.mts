// Mots qui ne doivent jamais être publiés (#89, #132) : nos domaines internes, nos serveurs, les prénoms
// et noms de l'équipe. Seules leurs empreintes SHA-256 sont écrites ici, pour que la règle ne publie pas
// elle-même ce qu'elle interdit. Un mot = une suite de lettres entre deux séparateurs (une suite qui
// contient aussi des chiffres, comme une empreinte en base64, n'en est pas un), comparée en minuscules
// et sans accents.
// Lu par doc/scripts/check-build.ts (doc construite) et par api/test/doc.test.ts et publication.test.ts.
import { createHash } from 'node:crypto';

/** Domaines internes (services, registres). */
export const INTERNAL_DOMAINS: ReadonlySet<string> = new Set([
  '325c2e0e1973c6da3797d7d9e729cf1d60821e00bb6122ede69b351ba4a85bde',
  '088ac34ef63cf1174281e6540967bc648e39aed3080483b67ca7f1f7c94087cf',
]);

/** Noms de nos serveurs. */
export const INTERNAL_SERVERS: ReadonlySet<string> = new Set([
  '5667ef73dac709effcfdc518a98ea9238365ec62b0eb5f478392e28818a2efd5',
  '8b24c193ed08331c15c655f36bc032f7e0e101128ef0f7bd96500069d1898ca8',
  'a374cb3ceb6b586962df9c9becd302b5e1f9c11bab4f7e09461df649182966fc',
]);

/** Prénoms et noms de l'équipe. */
export const PEOPLE: ReadonlySet<string> = new Set([
  '89eafe87f75cd4ec8dfc858cb158f19dcd979186b5f74951133cd757e30ec7bb',
  'cbcea22e43364628b1c6b21bb84f5dd9712bca6f95e88030f4126a4fefde6ee5',
  'fe70503616b8cb1ea7ca2b33015d3e27b00f97287ba4397ecd888b4a9aa1ef52',
  '08a5c53def86f9773fb9d2cec8e2cde5cbaabf3761245cb8b4e7ceab769123eb',
  '297581d6cd198a6e6df740f13288cb13a1e76cebe3f0ebc3fe259977addfd646',
  '81fdff283ec2829b4002384ad18370f64e7a48618c45058e3d112d965e27f72e',
  'eb459aedab226f507f25f3a191c40f3ff4ffb951f126a53fd881c966dfc003a5',
  '7abd6bd5f66283ee22f574a167d5f427dc03cb2b669ab6092447fd93cddbdd66',
]);

export const digest = (word: string) => createHash('sha256').update(word).digest('hex');

/** Mots du texte (une fois chacun) dont l'empreinte figure dans l'une des listes. */
export function forbiddenWords(text: string, ...lists: ReadonlySet<string>[]): string[] {
  const runs = text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const words = new Set(runs.filter((run) => !/\p{N}/u.test(run)));
  return [...words].filter((word) => {
    const hash = digest(word);
    return lists.some((list) => list.has(hash));
  });
}
