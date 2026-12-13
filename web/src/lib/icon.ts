// Icône personnalisée d'un abonnement (#52). Le serveur seul décide du format et de la taille.

/** Formats proposés dans le sélecteur de fichier. */
export const ICON_ACCEPT = 'image/png,image/jpeg,image/webp,image/avif';

const byExtension: Record<string, string> = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', avif: 'image/avif',
};

/** Type annoncé à l'envoi ; certains systèmes n'en donnent aucun (AVIF), l'extension sert alors. */
export function iconType(file: { type: string; name: string }) {
  return file.type || byExtension[file.name.split('.').pop()?.toLowerCase() ?? ''] || 'application/octet-stream';
}

interface Urls {
  createObjectURL(blob: Blob): string;
  revokeObjectURL(url: string): void;
}

/**
 * Charge une image et la publie sous une URL `blob:`. La fonction rendue libère l'URL ; appelée
 * avant la fin du chargement, aucune URL n'est créée. Un échec laisse la pastille par défaut.
 */
export function blobUrl(load: () => Promise<Blob>, publish: (url: string) => void, urls: Urls = URL) {
  let url = '';
  let released = false;
  void load().then((blob) => {
    if (released) return;
    url = urls.createObjectURL(blob);
    publish(url);
  }).catch(() => {});
  return () => {
    released = true;
    if (url) urls.revokeObjectURL(url);
    url = '';
  };
}
