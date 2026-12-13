// Licence (#3) : chaque composant tiers livré figure dans THIRD_PARTY_NOTICES.md, à sa version.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

const root = new URL('../../', import.meta.url);
const notices = readFileSync(new URL('THIRD_PARTY_NOTICES.md', root), 'utf8');
const lock = JSON.parse(readFileSync(new URL('package-lock.json', root), 'utf8')) as {
  packages: Record<string, { version?: string; dev?: boolean; devOptional?: boolean; link?: boolean }>;
};

describe('notices des composants tiers (#3)', () => {
  it('LICENSE est le texte AGPL-3.0, et les paquets du dépôt déclarent AGPL-3.0-only', () => {
    assert.match(readFileSync(new URL('LICENSE', root), 'utf8'), /GNU AFFERO GENERAL PUBLIC LICENSE\s+Version 3, 19 November 2007/);
    for (const file of ['package.json', 'api/package.json', 'web/package.json']) {
      assert.equal(JSON.parse(readFileSync(new URL(file, root), 'utf8')).license, 'AGPL-3.0-only', file);
    }
  });

  it('chaque paquet de production est listé à sa version (sinon : node api/scripts/third-party-notices.ts)', () => {
    const missing = Object.entries(lock.packages)
      .filter(([path, entry]) => path.startsWith('node_modules/') && !entry.dev && !entry.devOptional && !entry.link)
      .map(([path, entry]) => `### ${path.slice('node_modules/'.length).replace(/\/node_modules\//g, ' › ')} ${entry.version}`)
      .filter((heading) => !notices.includes(`${heading}\n`));
    assert.deepEqual(missing, []);
  });

  it('bibliothèques du web, police et logos mentionnés', () => {
    for (const name of ['svelte', '@sveltejs/kit', 'devalue', 'esm-env', 'clsx']) {
      assert.ok(notices.includes(`### ${name} ${lock.packages[`node_modules/${name}`]?.version}\n`), name);
    }
    assert.match(notices, /SIL OPEN FONT LICENSE/i);
    assert.match(notices, /Simple Icons, CC0 1\.0/);
    assert.match(notices, /dashboard-icons, Apache-2\.0/);
  });
});
