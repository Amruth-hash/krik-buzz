const KIND_TEXT = {
  bowled: 'bowled',
  caught: 'caught',
  lbw: 'out lbw',
  'run out': 'run out',
  stumped: 'stumped',
};

/** Deterministic commentary built only from the ball's own data. Used when AI is slow/unavailable. */
export function fallbackCommentary(b) {
  const who = `${b.bowler} to ${b.batter}`;
  if (b.isWicket && b.wicket) {
    const how = KIND_TEXT[b.wicket.kind] || b.wicket.kind;
    const by = b.wicket.fielder && (b.wicket.kind === 'caught' || b.wicket.kind === 'run out' || b.wicket.kind === 'stumped')
      ? ` (${b.wicket.fielder})`
      : '';
    return `${who}: WICKET! ${b.wicket.playerOut} is ${how}${by}.`;
  }
  const plural = (n) => `${n} run${n === 1 ? '' : 's'}`;
  switch (b.extraType) {
    case 'wide':
      return `${who}: wide, ${plural(b.totalRuns)} added.`;
    case 'noball':
      return b.runs > 0
        ? `${who}: no-ball, and ${plural(b.runs)} off the bat. ${plural(b.totalRuns)} in all.`
        : `${who}: no-ball, 1 run added.`;
    case 'bye':
      return `${who}: ${plural(b.extras)} by byes.`;
    case 'legbye':
      return `${who}: ${plural(b.extras)} by leg byes.`;
    default:
  }
  if (b.runs === 0) return `${who}: no run.`;
  if (b.runs === 4) return `${who}: FOUR runs!`;
  if (b.runs === 6) return `${who}: SIX runs!`;
  return `${who}: ${plural(b.runs)}.`;
}
