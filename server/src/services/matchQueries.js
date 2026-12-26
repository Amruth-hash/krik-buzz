import { Ball } from '../models/Ball.js';
import { Match } from '../models/Match.js';
import { computeInnings } from './scoreboard.js';

/**
 * Deterministic answers to "Ask the Match" questions, computed ONLY from stored balls and the
 * stored match document. The AI never produces these numbers; it only picks the intent and
 * (optionally) rephrases the facts returned here.
 */

export const INTENTS = ['top_scorer', 'batter_runs', 'wickets', 'run_rate', 'previous_over', 'score', 'top_bowler', 'unknown'];

export async function loadContext(matchId) {
  const match = await Match.findById(matchId).lean();
  if (!match) return null;
  const sim = match.sim;
  const balls = sim ? await Ball.find({ matchId, cycle: sim.cycle }).sort({ seq: 1 }).lean() : [];
  const rosterOf = (k) => match.teams[k].players;
  const roster = [...rosterOf('A'), ...rosterOf('B')];
  return { match, sim, balls, roster };
}

const unavailable = (reason) => ({
  facts: { available: false, reason },
  text: `That information is not available: ${reason}`,
});

const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;

export function answerIntent(ctx, intent, params = {}) {
  const { match, sim, balls } = ctx;
  const teamName = (k) => match.teams[k].name;
  if (!sim || balls.length === 0) {
    if (intent === 'unknown') return unsupported();
    return unavailable('no deliveries have been bowled in the current match yet.');
  }

  const byInnings = (i) => balls.filter((b) => b.innings === i);
  const current = byInnings(sim.innings);
  const curStats = computeInnings(current, { maxOvers: match.maxOvers, target: sim.target });
  const curTeam = teamName(sim.battingTeam);

  // batters / bowlers across the whole current match
  const allBatters = [];
  const allBowlers = [];
  for (const i of [1, 2]) {
    const inn = byInnings(i);
    if (!inn.length) continue;
    const st = computeInnings(inn, { maxOvers: match.maxOvers });
    const team = teamName(inn[0].battingTeam);
    const bowlingTeam = teamName(inn[0].battingTeam === 'A' ? 'B' : 'A');
    st.batters.forEach((b) => allBatters.push({ ...b, team }));
    st.bowlers.forEach((b) => allBowlers.push({ ...b, team: bowlingTeam }));
  }

  switch (intent) {
    case 'top_scorer': {
      const top = [...allBatters].sort((a, b) => b.runs - a.runs || a.balls - b.balls)[0];
      return {
        facts: { available: true, player: top.name, team: top.team, runs: top.runs, balls: top.balls },
        text: `${top.name} (${top.team}) is the top scorer in this match with ${top.runs} off ${top.balls} balls.`,
      };
    }
    case 'batter_runs': {
      const name = params.player || match.teams[sim.battingTeam].players[sim.strikerIdx];
      const label = params.player ? name : `${name} (current batter on strike)`;
      const b = allBatters.find((x) => x.name === name);
      if (!b) {
        return {
          facts: { available: true, player: name, runs: 0, balls: 0, faced: false },
          text: `${label} has not faced a delivery yet in this match.`,
        };
      }
      return {
        facts: { available: true, player: name, team: b.team, runs: b.runs, balls: b.balls, fours: b.fours, sixes: b.sixes, out: b.out },
        text: `${label} has scored ${b.runs} off ${b.balls} balls${b.out ? ' and is out' : ''}.`,
      };
    }
    case 'wickets':
      return {
        facts: { available: true, innings: sim.innings, team: curTeam, wickets: curStats.wickets, runs: curStats.runs, overs: curStats.overs },
        text: `${plural(curStats.wickets, 'wicket')} ${curStats.wickets === 1 ? 'has' : 'have'} fallen in innings ${sim.innings}: ${curTeam} are ${curStats.runs}/${curStats.wickets} after ${curStats.overs} overs.`,
      };
    case 'run_rate': {
      if (curStats.legalBalls === 0) return unavailable('no legal ball has been bowled in the current innings yet.');
      const facts = { available: true, innings: sim.innings, team: curTeam, runRate: curStats.runRate, runs: curStats.runs, overs: curStats.overs };
      let text = `The current run rate is ${curStats.runRate} for ${curTeam} (${curStats.runs} runs in ${curStats.overs} overs).`;
      if (curStats.requiredRate !== null) {
        facts.target = curStats.target;
        facts.requiredRate = curStats.requiredRate;
        text += ` The required rate is ${curStats.requiredRate} to chase ${curStats.target}.`;
      }
      return { facts, text };
    }
    case 'previous_over': {
      const p = curStats.previousOver;
      if (!p) return unavailable('no over has been completed in the current innings yet.');
      return {
        facts: { available: true, innings: sim.innings, over: p.number, runs: p.runs, wickets: p.wickets, balls: p.balls },
        text: `${plural(p.runs, 'run')} ${p.runs === 1 ? 'was' : 'were'} scored in the previous over (over ${p.number})${p.wickets ? `, with ${plural(p.wickets, 'wicket')}` : ''}.`,
      };
    }
    case 'score':
      return {
        facts: { available: true, innings: sim.innings, team: curTeam, runs: curStats.runs, wickets: curStats.wickets, overs: curStats.overs },
        text: `${curTeam} are ${curStats.runs}/${curStats.wickets} after ${curStats.overs} overs (innings ${sim.innings}).`,
      };
    case 'top_bowler': {
      const top = [...allBowlers].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs)[0];
      if (!top || top.wickets === 0) {
        return { facts: { available: true, wickets: 0 }, text: 'No bowler has taken a wicket yet in this match.' };
      }
      return {
        facts: { available: true, player: top.name, team: top.team, wickets: top.wickets, runsConceded: top.runs, overs: top.overs },
        text: `${top.name} (${top.team}) leads the bowlers with ${plural(top.wickets, 'wicket')} (${top.runs} runs in ${top.overs} overs).`,
      };
    }
    default:
      return unsupported();
  }
}

function unsupported() {
  return {
    facts: { available: false, reason: 'unsupported question' },
    text: 'I can only answer from the match data: top scorer, a batter\'s runs, wickets fallen, run rate, the previous over, the score or the top bowler. That information is not available for this question.',
  };
}
