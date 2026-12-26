import { bowlerForOver, generateDelivery } from './ballGenerator.js';

/** Builds the next delivery of a match from the simulator state. Pure apart from `rng` and the timestamp. */
export function makeBall({ sim, meta, rng, seq, matchId }) {
  const bat = meta.teams[sim.battingTeam];
  const bowlTeam = meta.teams[sim.battingTeam === 'A' ? 'B' : 'A'];
  const over = Math.floor(sim.legal / 6) + 1;
  const striker = bat.players[sim.strikerIdx];
  const nonStriker = bat.players[sim.nonStrikerIdx];
  const bowler = bowlerForOver(bowlTeam.players, over);

  const d = generateDelivery({ rng, striker, bowler, fieldingPlayers: bowlTeam.players });
  const legalAfter = sim.legal + (d.legal ? 1 : 0);
  return {
    matchId,
    seq,
    cycle: sim.cycle,
    innings: sim.innings,
    over,
    ball: legalAfter - (over - 1) * 6,
    legal: d.legal,
    battingTeam: sim.battingTeam,
    batter: striker,
    nonStriker,
    bowler,
    runs: d.runs,
    extras: d.extras,
    extraType: d.extraType,
    totalRuns: d.runs + d.extras,
    isWicket: d.isWicket,
    wicket: d.wicket,
    deliveryType: d.deliveryType,
    timestamp: new Date(),
  };
}
