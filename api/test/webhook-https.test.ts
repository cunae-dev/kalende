import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:https';
import { getCACertificates, setDefaultCACertificates } from 'node:tls';
import { it } from 'node:test';
import { postHttps } from '../src/webhook/transport.ts';

it('le transport HTTPS utilise l’adresse retenue, vérifie le nom TLS et borne le corps reçu', { timeout: 5000 }, async () => {
  const cert = await readFile(new URL('./fixtures/webhook-test-cert.pem', import.meta.url), 'utf8');
  // RFC 8032, vecteur Ed25519 public. Cette clé n'est associée à aucun service.
  const key = Buffer.from('302e020100300506032b6570042204209d61b19deffd5a60ba844af492ec2cc44449c5697b326919703bac031cae7f60', 'hex');
  const pem = ['-----BEGIN PRIVATE KEY-----', key.toString('base64'), '-----END PRIVATE KEY-----'].join('\n');
  const observed: string[] = [];
  const server = createServer({ cert, key: pem }, (request, response) => {
    observed.push(request.url ?? '');
    request.resume();
    response.writeHead(202);
    response.write(Buffer.alloc(16 * 1024));
    // Laisse la réponse ouverte pour vérifier que le transport s'arrête au plafond.
  });
  await new Promise<void>((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const certificates = getCACertificates('default');
  try {
    setDefaultCACertificates([...certificates, cert]);
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const send = (hostname: string) => postHttps({
      url: new URL(`https://${hostname}:${address.port}/rappels`),
      address: { address: '127.0.0.1', family: 4 },
      body: '{}',
      headers: { 'Content-Type': 'application/json' },
      signal: AbortSignal.timeout(2000),
    });
    assert.equal(await send('receiver.example.test'), 202);
    await assert.rejects(send('other.example.test'), { code: 'ERR_TLS_CERT_ALTNAME_INVALID' });
    assert.deepEqual(observed, ['/rappels']);
  } finally {
    setDefaultCACertificates(certificates);
    server.closeAllConnections();
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
