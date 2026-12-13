// Pastille d'un abonnement (#51, #52) : icône enregistrée sur le serveur si présente, sinon logo
// SVG du fournisseur reconnu (detectProvider), sinon initiale du nom.
import { useState } from 'react';
import { Image, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';
import { useApp } from './context';
import { detectProvider, initialOf, logos, readServer } from './shared';
import { useTheme } from './theme';
import { Txt } from './ui';

export function ProviderMark({ name, commitmentId, iconVersion, size = 38 }: {
  name: string;
  commitmentId?: string;
  iconVersion?: string | null;
  size?: number;
}) {
  const { colors } = useTheme();
  const { session } = useApp();
  const [failedUri, setFailedUri] = useState('');

  const uri = commitmentId && iconVersion
    ? `${readServer()}/api/v1/commitments/${encodeURIComponent(commitmentId)}/icon?v=${encodeURIComponent(iconVersion)}`
    : '';
  const match = detectProvider(name);
  const path = match?.provider.logo ? logos[match.provider.logo] : undefined;
  const iconSize = Math.round(size * 0.58);

  return (
    <View
      accessible={false}
      style={[
        styles.mark,
        {
          width: size,
          height: size,
          borderColor: colors.tintBorder,
          backgroundColor: colors.tint,
        },
      ]}
    >
      {uri && failedUri !== uri ? (
        <Image
          source={{ uri, headers: { Authorization: `Bearer ${session.token}` } }}
          style={{ width: size, height: size }}
          onError={() => setFailedUri(uri)}
          accessibilityIgnoresInvertColors
        />
      ) : path ? (
        <Svg width={iconSize} height={iconSize} viewBox="0 0 24 24">
          <Path d={path} fill={colors.accent} />
        </Svg>
      ) : (
        <Txt weight="bold" tone="accent">{initialOf(name)}</Txt>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  mark: {
    borderRadius: 8,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
});
