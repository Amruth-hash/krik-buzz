import { InningsSummary } from '../models/InningsSummary.js';
import { Fixture } from '../models/Fixture.js';
import { aiAvailable, generateText, numbersGrounded, parseJson } from './ai.js';
import { hub } from '../utils/hub.js';

/**
 * G2: innings summary with exactly 3 highlights, generated when an innings ends.
 * Facts come from the stored innings card; the AI may only rephrase them. If the AI is unavailable or
 * its output contains a number that is not in the facts, deterministic highlights are stored instead.
 */

export function summaryFacts(card) {
  const batters = [...card.batting].sort((a, b) => b.runs - a.runs || a.balls - b.balls);
  const topBat = batters[0] || null;
  const bowlers = [...card.bowling].sort((a, b) => b.wickets - a.wickets || a.runs - b.runs);
  const topBowl = bowlers[0] || null;
  const economical = [...card.bowling].filter((b) => b.overs !== '0.0').sort((a, b) => a.economy - b.economy)[0] || null;
  const fours = card.batting.reduce((s, b) => s + b.fours, 0);
  const sixes = card.batting.reduce((s, b) => s + b.sixes, 0);
  const bestOver = [...card.overRuns].sort((a, b) => b.runs - a.runs)[0] || null;
  return {
    team: card.team.name,
    runs: card.runs,
    wickets: card.wickets,
    overs: card.overs,
    topBatter: topBat && { name: topBat.name, runs: topBat.runs, balls: topBat.balls, fours: topBat.fours, sixes: topBat.sixes },
    topBowler: topBowl && { name: topBowl.name, wickets: topBowl.wickets, runs: topBowl.runs, overs: topBowl.overs },
    mostEconomical: economical && { name: economical.name, runs: economical.runs, overs: economical.overs },
    fours,
    sixes,
    extras: card.extras.total,
    mostExpensiveOver: bestOver && { over: bestOver.over, runs: bestOver.runs },
  };
}

export function ruleHighlights(f) {
  const out = [];
  if (f.topBatter) out.push(`${f.topBatter.name} top-scored with ${f.topBatter.runs} off ${f.topBatter.balls} balls (${f.topBatter.fours} fours, ${f.topBatter.sixes} sixes).`);
  if (f.topBowler && f.topBowler.wickets > 0) {
    out.push(`${f.topBowler.name} was the pick of the bowlers with ${f.topBowler.wickets} wicket${f.topBowler.wickets === 1 ? '' : 's'} for ${f.topBowler.runs} runs in ${f.topBowler.overs} overs.`);
  } else if (f.mostEconomical) {
    out.push(`${f.mostEconomical.name} was the most economical bowler, giving ${f.mostEconomical.runs} runs in ${f.mostEconomical.overs} overs.`);
  }
  out.push(
    f.mostExpensiveOver
      ? `The innings had ${f.fours} fours, ${f.sixes} sixes and ${f.extras} extras; over ${f.mostExpensiveOver.over} was the most expensive with ${f.mostExpensiveOver.runs} runs.`
      : `The innings had ${f.fours} fours, ${f.sixes} sixes and ${f.extras} extras.`
  );
  while (out.length < 3) out.push(`${f.team} finished on ${f.runs}/${f.wickets} after ${f.overs} overs.`);
  return out.slice(0, 3);
}

async function aiHighlights(f) {
  const prompt = [
    'You write cricket innings summaries.',
    'Using ONLY the facts in the JSON, write exactly 3 short highlights (each under 25 words).',
    'Do not add any player, number or event that is not in the JSON.',
    'Reply with JSON only: {"highlights": ["...", "...", "..."]}',
    `Facts: ${JSON.stringify(f)}`,
  ].join('\n');
  const parsed = parseJson(await generateText(prompt, { json: true, timeoutMs: 8000, maxTokens: 300 }));
  const list = parsed.highlights;
  if (!Array.isArray(list) || list.length !== 3 || !list.every((h) => typeof h === 'string' && h.length > 5 && h.length < 200)) throw new Error('bad shape');
  if (!numbersGrounded(list.join(' '), f)) throw new Error('ungrounded numbers');
  return list;
}

/** Deterministic summary (no AI) for a finished innings card. Used for the simulated history. */
export function ruleSummary(card) {
  return { headline: `${card.team.name} ${card.runs}/${card.wickets} (${card.overs} ov)`, highlights: ruleHighlights(summaryFacts(card)), source: 'rules' };
}

/** Build, store and publish the summary for a finished innings. Never throws to the caller. */
export async function generateSummary({ matchId, cycle, innings, card }) {
  try {
    const facts = summaryFacts(card);
    let highlights = ruleHighlights(facts);
    let source = 'rules';
    if (aiAvailable()) {
      try {
        highlights = await aiHighlights(facts);
        source = 'ai';
      } catch {
        /* keep the deterministic highlights */
      }
    }
    const headline = `${card.team.name} ${card.runs}/${card.wickets} (${card.overs} ov)`;
    await InningsSummary.findOneAndUpdate({ matchId, cycle, innings }, { $set: { headline, highlights, source } }, { upsert: true, new: true });
    // keep a copy on the fixture so the match archive is self-contained
    await Fixture.updateOne({ matchId, cycle }, { $set: { [`summaries.${innings}`]: { headline, highlights, source } } });
    hub.emit('summary', { matchId, summary: { matchId, cycle, innings, headline, highlights, source } });
  } catch (err) {
    console.error('[summary] failed:', err.message);
  }
}
