/** Ignore les résultats et les erreurs d’un chargement remplacé ou démonté. */
export function createLatestRequest() {
  let generation = 0;
  return {
    start() {
      const current = ++generation;
      return () => current === generation;
    },
    invalidate() {
      generation++;
    },
  };
}
