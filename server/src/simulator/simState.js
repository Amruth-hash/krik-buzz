/**
 * Pure simulator state machine. `advance(sim, ball, ctx)` folds one delivery into the state and
 * decides when an innings / match ends. Because it is pure, the exact same function is used
 * (a) live, one ball at a time, and (b) on boot to rebuild state from the balls stored in MongoDB.
 */

export function freshSim(cycle, first) {
  return {
    cycle,
    innings: 1,
    battingTeam: first || (cycle % 2 === 1 ? 'A' : 'B'), // the toss decides who bats first (fixture.battingFirst)
    strikerIdx: 0,
    nonStrikerIdx: 1,
    nextBatterIdx: 2,
    runs: 0,
    wickets: 0,
    legal: 0,
    target: null,
    firstInnings: null, // { team, runs, wickets, overs } once innings 1 is over
  };
}

const other = (t) => (t === 'A' ? 'B' : 'A');
const overs = (legal) => `${Math.floor(legal / 6)}.${legal % 6}`;

/**
 * @returns {{ sim, inningsEnded, matchEnded, text }}
 *   sim is the state AFTER the ball (already switched to innings 2 / next cycle when applicable).
 */
export function advance(sim, ball, { maxOvers, teams }) {
  const s = { ...sim };
  s.runs += ball.totalRuns;
  if (ball.isWicket) s.wickets += 1;
  if (ball.legal) s.legal += 1;

  // Strike rotation. Runs physically run: bat runs, or byes/leg byes. Wides give no running here.
  if (ball.isWicket) {
    if (s.wickets < 10) {
      s.strikerIdx = s.nextBatterIdx;
      s.nextBatterIdx += 1;
    }
  } else {
    const ran = ball.extraType === 'bye' || ball.extraType === 'legbye' ? ball.extras : ball.runs;
    if (ran % 2 === 1) [s.strikerIdx, s.nonStrikerIdx] = [s.nonStrikerIdx, s.strikerIdx];
  }
  if (ball.legal && s.legal % 6 === 0) [s.strikerIdx, s.nonStrikerIdx] = [s.nonStrikerIdx, s.strikerIdx];

  const chased = s.innings === 2 && s.runs >= s.target;
  const innEnded = s.wickets >= 10 || s.legal >= maxOvers * 6 || chased;
  if (!innEnded) return { sim: s, inningsEnded: false, matchEnded: false, text: null };

  const batTeam = teams[s.battingTeam];
  const bowlTeam = teams[other(s.battingTeam)];
  const summary = { team: s.battingTeam, runs: s.runs, wickets: s.wickets, overs: overs(s.legal) };

  if (s.innings === 1) {
    const next = {
      ...freshSim(s.cycle),
      innings: 2,
      battingTeam: other(s.battingTeam),
      target: s.runs + 1,
      firstInnings: summary,
    };
    return {
      sim: next,
      inningsEnded: true,
      matchEnded: false,
      text: `Innings break: ${batTeam.name} ${s.runs}/${s.wickets} (${overs(s.legal)} ov). ${bowlTeam.name} need ${s.runs + 1} to win.`,
    };
  }

  // Innings 2 over -> match over
  let text;
  if (chased) {
    text = `${batTeam.name} won by ${10 - s.wickets} wicket${10 - s.wickets === 1 ? '' : 's'}.`;
  } else if (s.runs === s.target - 1) {
    text = 'Match tied.';
  } else {
    const margin = s.target - 1 - s.runs;
    text = `${bowlTeam.name} won by ${margin} run${margin === 1 ? '' : 's'}.`;
  }
  return { sim: freshSim(s.cycle + 1), inningsEnded: true, matchEnded: true, text };
}

/** Rebuild state for `cycle` from its stored balls. Returns the state to continue from. */
export function replay(cycle, balls, ctx, battingFirst) {
  let sim = freshSim(cycle, battingFirst);
  let lastText = null;
  for (const b of [...balls].sort((a, c) => a.seq - c.seq)) {
    const r = advance(sim, b, ctx);
    sim = r.sim;
    if (r.matchEnded) lastText = r.text;
  }
  return { sim, lastResult: lastText };
}
