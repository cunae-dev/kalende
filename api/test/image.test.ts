// L'image n'a que ce que le Dockerfile copie : les dossiers lus à l'exécution doivent y être.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { describe, it } from 'node:test';

describe('image Docker', () => {
  it('copie les migrations et les modèles de mail', async () => {
    const dockerfile = await readFile(new URL('../../Dockerfile', import.meta.url), 'utf8');
    for (const folder of ['api/migrations', 'api/mails']) {
      assert.match(dockerfile, new RegExp(`^COPY ${folder} ${folder}$`, 'm'), folder);
    }
  });
});
