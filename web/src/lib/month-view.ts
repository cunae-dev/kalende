function firstDay(month: string) {
  return new Date(`${month}-01T00:00:00Z`);
}

export function shiftMonth(month: string, delta: number) {
  const date = firstDay(month);
  date.setUTCMonth(date.getUTCMonth() + delta);
  return date.toISOString().slice(0, 7);
}

export function monthView(month: string) {
  const start = firstDay(month);
  const last = firstDay(shiftMonth(month, 1));
  last.setUTCDate(0);
  const days = Array.from({ length: last.getUTCDate() }, (_, index) =>
    `${month}-${String(index + 1).padStart(2, '0')}`);
  const leading = (start.getUTCDay() + 6) % 7;
  const cells: (string | null)[] = [...Array<null>(leading).fill(null), ...days];
  const trailing = (7 - cells.length % 7) % 7;
  cells.push(...Array<null>(trailing).fill(null));
  const weeks = Array.from({ length: cells.length / 7 }, (_, index) =>
    cells.slice(index * 7, index * 7 + 7));
  return { days, weeks, from: `${month}-01`, to: last.toISOString().slice(0, 10) };
}

/**
 * Jour à ouvrir dans le détail (revue UX du 09/12) : la prochaine échéance à partir d'aujourd'hui,
 * sinon aujourd'hui. Les dates sont au format AAAA-MM-JJ, donc comparables comme du texte.
 */
export function nextDueDay(days: readonly string[], today: string) {
  return days.filter((day) => day >= today).sort()[0] ?? today;
}
