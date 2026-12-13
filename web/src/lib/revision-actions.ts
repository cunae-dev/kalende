// Contrat d'API (#9, #45) : tout membre corrige un prix, seul l'admin en supprime un.
// Le premier prix de l'historique ne se supprime pas.
export function revisionActions(admin: boolean, index: number) {
  return { correct: true, remove: admin && index > 0 };
}
