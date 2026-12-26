import { Ball } from '../models/Ball.js';
import { aiAvailable, generateText, numbersGrounded } from './ai.js';
import { hub } from '../utils/hub.js';
import { overBallLabel } from '../utils/overMath.js';

/**
 * AI commentary runs completely off the live path:
 *  - the ball is already stored, broadcast and carries a deterministic fallback line;
 *  - jobs go through a small bounded queue (max 2 in flight, oldest dropped when busy);
 *  - when a line arrives it is saved and pushed as a separate `commentary` event.
 * If anything fails, the fallback line simply stays.
 */

const MAX_CONCURRENT = 2;
const MAX_QUEUE = 6;
let active = 0;
const queue = [];

export function buildCommentaryFacts(ball, context = {}) {
  return {
    over: overBallLabel(ball),
    bowler: ball.bowler,
    batter: ball.batter,
    runsOffBat: ball.runs,
    extraRuns: ball.extras,
    extraType: ball.extraType,
    deliveryType: ball.deliveryType,
    wicket: ball.isWicket && ball.wicket ? { kind: ball.wicket.kind, playerOut: ball.wicket.playerOut, fielder: ball.wicket.fielder || null } : null,
    scoreAfterBall: context.scoreAfter || null,
  };
}

export async function aiCommentary(ball, context) {
  const facts = buildCommentaryFacts(ball, context);
  const prompt = [
    'You are a lively cricket commentator.',
    'Write ONE short commentary line (maximum 18 words) for the delivery described in the JSON.',
    'Use ONLY facts present in the JSON. Do not mention any player history, statistic, score, milestone or event that is not in the JSON.',
    'No emojis, no hashtags, no quotation marks, no line breaks.',
    `JSON: ${JSON.stringify(facts)}`,
  ].join('\n');

  let text = await generateText(prompt, { timeoutMs: 5000, maxTokens: 120 });
  text = text.split('\n')[0].replace(/^["'\s]+|["'\s]+$/g, '').slice(0, 160);
  if (!text) return null;
  if (!numbersGrounded(text, facts)) return null; // refuse invented numbers
  return text;
}

async function run({ ball, context }) {
  const text = await aiCommentary(ball, context);
  if (!text) return;
  await Ball.updateOne({ matchId: ball.matchId, seq: ball.seq }, { $set: { commentary: text, commentarySource: 'ai' } });
  hub.emit('commentary', { type: 'commentary', matchId: ball.matchId, seq: ball.seq, text, source: 'ai' });
}

function pump() {
  while (active < MAX_CONCURRENT && queue.length) {
    const job = queue.shift();
    active += 1;
    run(job)
      .catch(() => {}) // fallback commentary already in place
      .finally(() => {
        active -= 1;
        pump();
      });
  }
}

/** Fire-and-forget. Never throws, never awaited by the simulator. */
export function enqueueCommentary(ball, context) {
  if (!aiAvailable()) return;
  if (queue.length >= MAX_QUEUE) queue.shift();
  queue.push({ ball, context });
  pump();
}
