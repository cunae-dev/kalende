<script module lang="ts">
  import { applyColor, applyTheme, colors, readColor, readTheme, saveColor, saveTheme, themes, type Color, type Theme } from './theme';

  // Apparence partagée par le menu Thème et les Paramètres, affichables en même temps.
  const appearance = $state<{ color: Color; theme: Theme }>({ color: readColor(), theme: readTheme() });

  function chooseColor(color: Color) {
    appearance.color = color;
    applyColor(color);
    saveColor(color);
  }

  function chooseTheme(theme: Theme) {
    appearance.theme = theme;
    applyTheme(theme);
    saveTheme(theme);
  }
</script>

<script lang="ts">
  // Couleur et affichage (#62) : de vrais boutons radio (flèches et Tab au clavier).
  // Préfixe des groupes : le menu et les Paramètres peuvent être affichés en même temps.
  import { t, type MessageKey } from './i18n';

  let { prefix }: { prefix: string } = $props();

  const colorLabels: Record<Color, MessageKey> = { bleu: 'theme.color.bleu', indigo: 'theme.color.indigo', ocean: 'theme.color.ocean' };
  const themeLabels: Record<Theme, MessageKey> = { system: 'theme.system', light: 'theme.light', dark: 'theme.dark' };
</script>

<fieldset class="theme-choice">
  <legend>{t('theme.color')}</legend>
  {#each colors as value (value)}
    <label class="check-field">
      <input type="radio" name={`${prefix}-color`} {value} checked={appearance.color === value}
        onchange={() => chooseColor(value)} />
      <span class={`swatch swatch-${value}`} aria-hidden="true"></span>
      {t(colorLabels[value])}
    </label>
  {/each}
</fieldset>
<fieldset class="theme-choice">
  <legend>{t('theme.display')}</legend>
  {#each themes as value (value)}
    <label class="check-field">
      <input type="radio" name={`${prefix}-theme`} {value} checked={appearance.theme === value}
        onchange={() => chooseTheme(value)} />
      {t(themeLabels[value])}
    </label>
  {/each}
</fieldset>
<small>{t('theme.help')}</small>
