// Fige la liste de dashboard-icons (#81) dans api/assets/icon-library.json : noms et alias seulement
// (ni auteurs ni adresses), à un commit précis. À relancer à la main pour une nouvelle version :
//   node api/scripts/icon-library.ts <commit>
import { writeFile } from 'node:fs/promises';

const commit = process.argv[2];
if (!/^[0-9a-f]{40}$/.test(commit ?? '')) throw new Error('Usage : node api/scripts/icon-library.ts <commit sha de 40 caractères>');
const url = `https://raw.githubusercontent.com/homarr-labs/dashboard-icons/${commit}/metadata.json`;
const response = await fetch(url, { redirect: 'error' });
if (!response.ok) throw new Error(`${url} : HTTP ${response.status}`);
const metadata = (await response.json()) as Record<string, { aliases?: unknown } | undefined>;
const icons = Object.entries(metadata)
  .filter(([name]) => /^[a-z0-9-]{1,80}$/.test(name))
  .map(([name, entry]) => [
    name,
    (Array.isArray(entry?.aliases) ? (entry.aliases as unknown[]) : []).filter((alias): alias is string => typeof alias === 'string' && alias.length <= 80),
  ])
  .sort(([a], [b]) => (a as string).localeCompare(b as string, 'en'));
const output = {
  source: 'https://github.com/homarr-labs/dashboard-icons',
  license: 'Apache-2.0',
  commit,
  icons,
};
await writeFile(new URL('../assets/icon-library.json', import.meta.url), `${JSON.stringify(output)}\n`);
console.log(`${icons.length} icônes, commit ${commit}`);
