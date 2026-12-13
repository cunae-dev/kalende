// Aides de l'écran d'accès (#35).

/** Garde les chiffres d'une saisie ou d'un collage (« 482 913 », « Code : 482913 »), 6 au plus. */
export function extractCode(text: string) {
  return text.replace(/\D/g, '').slice(0, 6);
}

/**
 * Lit le jeton d'un lien de mail (?token=…) puis le retire de l'adresse affichée et de
 * l'historique, pour qu'il ne reste pas visible après usage.
 */
export function takeToken(location: Pick<Location, 'href'>, history?: Pick<History, 'replaceState'>) {
  const url = new URL(location.href);
  const token = url.searchParams.get('token')?.trim() ?? '';
  if (url.searchParams.has('token')) {
    url.searchParams.delete('token');
    history?.replaceState(null, '', `${url.pathname}${url.search}${url.hash}`);
  }
  return token;
}

const noticeKey = 'kalende.notice';

/** Message à afficher une fois sur l'écran de connexion, après un changement de page. */
export function setNotice(message: string) {
  try {
    sessionStorage.setItem(noticeKey, message);
  } catch {
    // Sans stockage, le message est perdu ; l'écran de connexion reste utilisable.
  }
}

export function takeNotice() {
  try {
    const message = sessionStorage.getItem(noticeKey) ?? '';
    sessionStorage.removeItem(noticeKey);
    return message;
  } catch {
    return '';
  }
}
