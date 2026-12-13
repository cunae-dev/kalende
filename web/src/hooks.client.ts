// Avant le démarrage du routeur SvelteKit (#138) : un fragment mal encodé (« /#% ») est retiré de
// l'adresse. Sinon le routeur le décode sans protection pour chercher l'ancre à faire défiler, et
// l'erreur URIError reste en console. L'app y menait déjà à l'accueil (navigation.ts, #137).
import { malformedHash } from './lib/navigation';

export function init() {
  if (malformedHash(location.hash)) history.replaceState(history.state, '', location.pathname + location.search);
}
