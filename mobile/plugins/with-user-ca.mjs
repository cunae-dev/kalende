// Plugin Expo local (#96) : sur Android, accepte les autorités de certification installées par
// l'utilisateur pour son serveur auto-hébergé, sans trafic en clair ni relâchement sur kalende.fr.
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { AndroidConfig, withAndroidManifest, withDangerousMod } from 'expo/config-plugins';

export const NETWORK_SECURITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
  <!-- Auto-hébergement (#96) : accepte les autorités installées par l'utilisateur sur Android,
       sans jamais autoriser le trafic en clair ni affaiblir kalende.fr. -->
  <base-config cleartextTrafficPermitted="false">
    <trust-anchors>
      <certificates src="system" />
      <certificates src="user" />
    </trust-anchors>
  </base-config>
  <domain-config cleartextTrafficPermitted="false">
    <domain includeSubdomains="true">kalende.fr</domain>
    <trust-anchors>
      <certificates src="system" />
    </trust-anchors>
  </domain-config>
</network-security-config>
`;

export function applyManifestNetworkSecurityConfig(manifest) {
  const application = AndroidConfig.Manifest.getMainApplicationOrThrow(manifest);
  application.$ = {
    ...application.$,
    'android:networkSecurityConfig': '@xml/network_security_config',
  };
  return manifest;
}

export default function withUserCa(config) {
  const withManifest = withAndroidManifest(config, (mod) => {
    mod.modResults = applyManifestNetworkSecurityConfig(mod.modResults);
    return mod;
  });

  return withDangerousMod(withManifest, [
    'android',
    (mod) => {
      const target = join(
        mod.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml',
        'network_security_config.xml',
      );
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, NETWORK_SECURITY_CONFIG_XML, 'utf8');
      return mod;
    },
  ]);
}
