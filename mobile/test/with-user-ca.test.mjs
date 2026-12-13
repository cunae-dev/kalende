import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import withUserCa, {
  applyManifestNetworkSecurityConfig,
  NETWORK_SECURITY_CONFIG_XML,
} from '../plugins/with-user-ca.mjs';

test('NETWORK_SECURITY_CONFIG_XML accepte les CA utilisateur sauf pour kalende.fr et bloque le HTTP en clair', () => {
  assert.match(NETWORK_SECURITY_CONFIG_XML, /<base-config cleartextTrafficPermitted="false">/);
  assert.match(NETWORK_SECURITY_CONFIG_XML, /<certificates src="system" \/>/);
  assert.match(NETWORK_SECURITY_CONFIG_XML, /<certificates src="user" \/>/);

  const domainBlock = NETWORK_SECURITY_CONFIG_XML.match(
    /<domain-config cleartextTrafficPermitted="false">[\s\S]*?<\/domain-config>/,
  )?.[0];
  assert.ok(domainBlock);
  assert.match(domainBlock, /<domain includeSubdomains="true">kalende\.fr<\/domain>/);
  assert.match(domainBlock, /<certificates src="system" \/>/);
  assert.doesNotMatch(domainBlock, /src="user"/);
});

test('applyManifestNetworkSecurityConfig ajoute android:networkSecurityConfig sans écraser les attributs existants', () => {
  const manifest = {
    manifest: {
      application: [{ $: { 'android:name': '.MainApplication', 'android:allowBackup': 'false' } }],
    },
  };
  applyManifestNetworkSecurityConfig(manifest);
  applyManifestNetworkSecurityConfig(manifest);

  assert.deepEqual(manifest.manifest.application[0].$, {
    'android:name': '.MainApplication',
    'android:allowBackup': 'false',
    'android:networkSecurityConfig': '@xml/network_security_config',
  });
});

test('withUserCa enregistre les mods Android et écrit network_security_config.xml', async () => {
  const configured = withUserCa({ name: 'Kalende', slug: 'kalende' });
  assert.equal(typeof configured.mods?.android?.manifest, 'function');
  assert.equal(typeof configured.mods?.android?.dangerous, 'function');

  const manifestMod = await configured.mods.android.manifest({
    modResults: { manifest: { application: [{ $: { 'android:name': '.MainApplication' } }] } },
  });
  assert.equal(
    manifestMod.modResults.manifest.application[0].$['android:networkSecurityConfig'],
    '@xml/network_security_config',
  );

  const root = mkdtempSync(join(tmpdir(), 'kalende-user-ca-'));
  try {
    await configured.mods.android.dangerous({
      modRequest: { platformProjectRoot: root },
      modResults: null,
    });
    const written = readFileSync(
      join(root, 'app', 'src', 'main', 'res', 'xml', 'network_security_config.xml'),
      'utf8',
    );
    assert.equal(written, NETWORK_SECURITY_CONFIG_XML);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
