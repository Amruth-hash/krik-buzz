import test from 'node:test';
import assert from 'node:assert/strict';
import { BUCKETS, bucketForRuns, predictionPoints, ballLabel, oversString, runRate } from '../src/utils/overMath.js';
import { computeInnings } from '../src/services/scoreboard.js';
import { advance, freshSim } from '../src/simulator/simState.js';
import { localCheck } from '../src/services/moderation.js';
import { ruleIntent } from '../src/services/ask.js';
import { numbersGrounded } from '../src/services/ai.js';
import { fallbackCommentary } from '../src/utils/fallbackCommentary.js';
import { TEAMS } from './helpers.js';

const mk = (o) => ({
  matchId: 'demo', cycle: 1, innings: 1, battingTeam: 'A', batter: 'A1', bowler: 'X', runs: 0, extras: 0, extraType: null,
  legal: true, isWicket: false, wicket: null, ...o,
  totalRuns: (o.runs || 0) + (o.extras || 0),
});

test('prediction buckets and points: exact 10, adjacent 3, otherwise 0', () => {
  assert.deepEqual(BUCKETS, ['0-5', '6-10', '11+']);
  assert.equal(bucketForRuns(0), '0-5');
  assert.equal(bucketForRuns(5), '0-5');
  assert.equal(bucketForRuns(6), '6-10');
  assert.equal(bucketForRuns(10), '6-10');
  assert.equal(bucketForRuns(11), '11+');
  assert.equal(predictionPoints('0-5', 3), 10);
  assert.equal(predictionPoints('6-10', 3), 3);
  assert.equal(predictionPoints('11+', 3), 0);
  assert.equal(predictionPoints('6-10', 8), 10);
  assert.equal(predictionPoints('0-5', 8), 3);
  assert.equal(predictionPoints('11+', 8), 3);
  assert.equal(predictionPoints('11+', 20), 10);
  assert.equal(predictionPoints('0-5', 20), 0);
});

test('overs and run rate helpers', () => {
  assert.equal(oversString(0), '0.0');
  assert.equal(oversString(7), '1.1');
  assert.equal(oversString(120), '20.0');
  assert.equal(runRate(16, 7), 13.71);
  assert.equal(runRate(0, 0), 0);
});

test('scoreboard: only legal balls advance overs; extras and wickets handled', () => {
  const balls = [
    mk({ seq: 1, over: 1, ball: 1, runs: 4 }),
    mk({ seq: 2, over: 1, ball: 1, legal: false, extras: 1, extraType: 'wide' }),
    mk({ seq: 3, over: 1, ball: 2 }),
    mk({ seq: 4, over: 1, ball: 3, isWicket: true, wicket: { kind: 'bowled', playerOut: 'A1' } }),
    mk({ seq: 5, over: 1, ball: 4, batter: 'A2', runs: 1 }),
    mk({ seq: 6, over: 1, ball: 5, batter: 'A2', extras: 2, extraType: 'legbye' }),
    mk({ seq: 7, over: 1, ball: 6, batter: 'A2', runs: 6 }),
    mk({ seq: 8, over: 2, ball: 0, batter: 'A2', bowler: 'Y', legal: false, runs: 1, extras: 1, extraType: 'noball' }),
    mk({ seq: 9, over: 2, ball: 1, batter: 'A2', bowler: 'Y' }),
  ];
  const s = computeInnings(balls, { maxOvers: 20 });
  assert.equal(s.runs, 16);
  assert.equal(s.wickets, 1);
  assert.equal(s.legalBalls, 7);
  assert.equal(s.overs, '1.1');
  assert.equal(s.runRate, 13.71);
  assert.equal(s.extras, 4);
  assert.equal(s.currentOver.number, 2);
  assert.equal(s.currentOver.runs, 2);
  assert.deepEqual(s.previousOver.balls, ['4', '1wd', '•', 'W', '1', '2lb', '6']);
  assert.equal(s.previousOver.runs, 14);
  assert.equal(s.previousOver.wickets, 1);

  const a1 = s.batters.find((b) => b.name === 'A1');
  const a2 = s.batters.find((b) => b.name === 'A2');
  assert.deepEqual([a1.runs, a1.balls, a1.out, a1.fours], [4, 3, true, 1]); // wide is not a ball faced
  assert.deepEqual([a2.runs, a2.balls, a2.sixes], [8, 5, 1]);
  const x = s.bowlers.find((b) => b.name === 'X');
  assert.deepEqual([x.runs, x.wickets, x.legalBalls], [12, 1, 6]); // leg bye not charged to bowler
  const y = s.bowlers.find((b) => b.name === 'Y');
  assert.deepEqual([y.runs, y.overs], [2, '0.1']);
});

test('scoreboard: an over that just finished leaves an empty current over', () => {
  const six = Array.from({ length: 6 }, (_, i) => mk({ seq: i + 1, over: 1, ball: i + 1, runs: 1 }));
  const s = computeInnings(six, { maxOvers: 20 });
  assert.equal(s.overs, '1.0');
  assert.equal(s.currentOver.number, 2);
  assert.equal(s.currentOver.balls.length, 0);
  assert.equal(s.previousOver.runs, 6);
});

test('scoreboard: chase maths', () => {
  const s = computeInnings([mk({ seq: 1, over: 1, ball: 1, runs: 4, innings: 2 })], { maxOvers: 20, target: 100 });
  assert.equal(s.runsNeeded, 96);
  assert.equal(s.ballsRemaining, 119);
  assert.equal(s.requiredRate, Number(((96 * 6) / 119).toFixed(2)));
});

test('ball labels', () => {
  assert.equal(ballLabel(mk({ runs: 0 })), '•');
  assert.equal(ballLabel(mk({ runs: 4 })), '4');
  assert.equal(ballLabel(mk({ isWicket: true })), 'W');
  assert.equal(ballLabel(mk({ extras: 5, extraType: 'wide' })), '5wd');
});

const ctx = { maxOvers: 20, teams: TEAMS };

test('state machine: strike rotation, wickets, end of over', () => {
  let s = freshSim(1);
  s = advance(s, mk({ runs: 1 }), ctx).sim;
  assert.deepEqual([s.strikerIdx, s.nonStrikerIdx], [1, 0]); // odd runs swap
  s = advance(s, mk({ isWicket: true, wicket: { kind: 'caught', playerOut: 'A2' } }), ctx).sim;
  assert.deepEqual([s.strikerIdx, s.nextBatterIdx, s.wickets], [2, 3, 1]); // new batter in
  s = advance(s, mk({ legal: false, extras: 1, extraType: 'wide' }), ctx).sim;
  assert.equal(s.legal, 2); // wide did not add a legal ball
  assert.deepEqual([s.strikerIdx, s.nonStrikerIdx], [2, 0]);
  let t = { ...freshSim(1), legal: 5 };
  t = advance(t, mk({ runs: 0 }), ctx).sim; // 6th legal ball ends the over
  assert.deepEqual([t.strikerIdx, t.nonStrikerIdx], [1, 0]); // ends swap
});

test('state machine: all out ends the innings and sets the target', () => {
  let s = { ...freshSim(1), wickets: 9, runs: 120, legal: 80 };
  const r = advance(s, mk({ isWicket: true, wicket: { kind: 'lbw', playerOut: 'A5' } }), ctx);
  assert.equal(r.inningsEnded, true);
  assert.equal(r.matchEnded, false);
  assert.equal(r.sim.innings, 2);
  assert.equal(r.sim.battingTeam, 'B');
  assert.equal(r.sim.target, 121);
  assert.equal(r.sim.runs, 0);
  assert.deepEqual(r.sim.firstInnings, { team: 'A', runs: 120, wickets: 10, overs: '13.3' });
});

test('state machine: 20 overs ends the innings; match results', () => {
  const inn2 = (o) => ({ ...freshSim(1), innings: 2, battingTeam: 'B', ...o });

  let r = advance({ ...freshSim(1), legal: 119, runs: 150 }, mk({ runs: 2 }), ctx);
  assert.equal(r.inningsEnded, true);
  assert.equal(r.sim.target, 153);

  r = advance(inn2({ target: 3, runs: 0, legal: 10, wickets: 2 }), mk({ battingTeam: 'B', runs: 4, innings: 2 }), ctx);
  assert.equal(r.matchEnded, true);
  assert.match(r.text, /Beta XI won by 8 wickets/);
  assert.equal(r.sim.cycle, 2); // next match starts straight away
  assert.equal(r.sim.innings, 1);

  r = advance(inn2({ target: 10, runs: 5, legal: 119 }), mk({ battingTeam: 'B', innings: 2 }), ctx);
  assert.match(r.text, /Alpha XI won by 4 runs/);

  r = advance(inn2({ target: 6, runs: 4, legal: 119 }), mk({ battingTeam: 'B', innings: 2, runs: 1 }), ctx);
  assert.equal(r.text, 'Match tied.');
});

test('moderation local rules block abuse and allow banter', () => {
  for (const bad of ['you are an idiot', 'f**k this', 'sh1t team', 'fuuuuck off', 'I will kill you', 'go die', 'what a b!tch', 'ur trash']) {
    assert.ok(localCheck(bad), `should block: ${bad}`);
  }
  for (const ok of ['What a terrible shot!', 'Great six, loving this game', 'Class innings from the opener', 'that was a dumb run out, unlucky', 'Assassin of a yorker']) {
    assert.equal(localCheck(ok), null, `should allow: ${ok}`);
  }
});

test('ask: rule-based intent routing', () => {
  const roster = [...TEAMS.A.players, 'Rohan Desai'];
  const cases = [
    ['Who is the top scorer?', 'top_scorer'],
    ['How many runs has the current batter scored?', 'batter_runs'],
    ['How many wickets have fallen?', 'wickets'],
    ['What is the current run rate?', 'run_rate'],
    ['How many runs were scored in the previous over?', 'previous_over'],
    ['what is the score', 'score'],
    ['who is the best bowler', 'top_bowler'],
    ['what is the weather today', 'unknown'],
  ];
  for (const [q, intent] of cases) assert.equal(ruleIntent(q, roster).intent, intent, q);
  assert.equal(ruleIntent('How many runs has Rohan Desai scored?', roster).player, 'Rohan Desai');
});

test('ask: numbers the AI uses must exist in the facts', () => {
  const facts = { available: true, runs: 42, balls: 30, runRate: 7.35 };
  assert.equal(numbersGrounded('He has 42 off 30 balls.', facts), true);
  assert.equal(numbersGrounded('Run rate is 7.35.', facts), true);
  assert.equal(numbersGrounded('He has 43 off 30 balls.', facts), false);
  assert.equal(numbersGrounded('He is not out.', facts), true);
});

test('fallback commentary uses only ball data', () => {
  assert.match(fallbackCommentary(mk({ bowler: 'X', batter: 'A1', runs: 4 })), /X to A1: FOUR runs!/);
  assert.match(fallbackCommentary(mk({ bowler: 'X', batter: 'A1', isWicket: true, wicket: { kind: 'bowled', playerOut: 'A1' } })), /WICKET! A1 is bowled/);
  assert.match(fallbackCommentary(mk({ bowler: 'X', batter: 'A1', legal: false, extras: 1, extraType: 'wide' })), /wide, 1 run added/);
});

import { buildInningsCard, buildScorecard, dismissalText, matchResult } from '../src/services/scorecard.js';

test('scorecard: dismissals, fall of wickets, did-not-bat, extras, bowling', () => {
  const meta = { maxOvers: 20, teams: TEAMS };
  const balls = [
    mk({ seq: 1, over: 1, ball: 1, batter: 'A1', nonStriker: 'A2', bowler: 'B7', runs: 4 }),
    mk({ seq: 2, over: 1, ball: 1, batter: 'A1', nonStriker: 'A2', bowler: 'B7', legal: false, extras: 1, extraType: 'wide' }),
    mk({ seq: 3, over: 1, ball: 2, batter: 'A1', nonStriker: 'A2', bowler: 'B7', isWicket: true, wicket: { kind: 'caught', playerOut: 'A1', fielder: 'B3' } }),
    mk({ seq: 4, over: 1, ball: 3, batter: 'A3', nonStriker: 'A2', bowler: 'B7', extras: 2, extraType: 'legbye' }),
    mk({ seq: 5, over: 1, ball: 4, batter: 'A3', nonStriker: 'A2', bowler: 'B7', isWicket: true, wicket: { kind: 'bowled', playerOut: 'A3' } }),
    mk({ seq: 6, over: 1, ball: 5, batter: 'A4', nonStriker: 'A2', bowler: 'B7', isWicket: true, wicket: { kind: 'run out', playerOut: 'A2', fielder: 'B5' } }),
  ];
  const card = buildInningsCard(balls, { innings: 1, teamKey: 'A', meta, live: true, sim: { strikerIdx: 4, nonStrikerIdx: 3 } });
  assert.equal(card.runs, 7);
  assert.equal(card.wickets, 3);
  assert.equal(card.overs, '0.5');
  assert.deepEqual(card.extras, { total: 3, wides: 1, noballs: 0, byes: 0, legbyes: 2 });
  const a1 = card.batting.find((b) => b.name === 'A1');
  assert.deepEqual([a1.dismissal, a1.runs, a1.balls, a1.outOver, a1.wicketNo], ['c B3 b B7', 4, 2, '0.2', 1]);
  assert.equal(card.batting.find((b) => b.name === 'A3').dismissal, 'b B7');
  assert.equal(card.batting.find((b) => b.name === 'A2').dismissal, 'run out (B5)');
  assert.equal(card.batting.find((b) => b.name === 'A5').dismissal, 'batting'); // at the crease now
  assert.ok(!card.didNotBat.includes('A5') && card.didNotBat.includes('A11'));
  assert.deepEqual(card.fallOfWickets.map((w) => [w.wicket, w.runs, w.player, w.over]), [[1, 5, 'A1', '0.2'], [2, 7, 'A3', '0.4'], [3, 7, 'A2', '0.5']]);
  const bw = card.bowling[0];
  assert.deepEqual([bw.name, bw.overs, bw.runs, bw.wickets, bw.wides], ['B7', '0.5', 5, 2, 1]); // run out and leg byes not charged
  assert.deepEqual(card.overRuns, [{ over: 1, runs: 7, wickets: 3 }]);
  assert.equal(dismissalText({ kind: 'lbw' }, 'X'), 'lbw b X');
  assert.equal(dismissalText({ kind: 'stumped', fielder: 'K' }, 'X'), 'st K b X');
  const done = buildInningsCard(balls, { innings: 1, teamKey: 'A', meta, live: false });
  assert.equal(done.batting.find((b) => b.name === 'A4').status, 'not out');
});

test('scorecard: result text for a finished match', () => {
  const meta = { maxOvers: 20, teams: TEAMS };
  const card = (innings, key, runs, wickets, legalBalls) => ({ innings, team: TEAMS[key], runs, wickets, legalBalls });
  assert.equal(matchResult([card(1, 'A', 150, 7, 120)], meta), null);
  assert.equal(matchResult([card(1, 'A', 150, 7, 120), card(2, 'B', 151, 4, 100)], meta), 'Beta XI won by 6 wickets');
  assert.equal(matchResult([card(1, 'A', 150, 7, 120), card(2, 'B', 140, 10, 90)], meta), 'Alpha XI won by 10 runs');
  assert.equal(matchResult([card(1, 'A', 150, 7, 120), card(2, 'B', 150, 5, 120)], meta), 'Match tied');
  assert.equal(matchResult([card(1, 'A', 150, 7, 120), card(2, 'B', 90, 3, 60)], meta), null);
  assert.equal(buildScorecard(meta, { innings: 1, battingTeam: 'A', strikerIdx: 0, nonStrikerIdx: 1 }, []).length, 1);
});
