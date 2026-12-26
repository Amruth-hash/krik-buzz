import { Fixture } from '../models/Fixture.js';
import { env } from '../config/env.js';
import { TEAM_POOL } from '../utils/teams.js';
import { LEAGUE_MATCH_ID } from './fixtures.js';

/**
 * Points table: win 2, tie 1, loss 0. Net run rate = (runs scored / overs faced) - (runs conceded / overs bowled);
 * a team that is bowled out is counted as having faced its full quota of overs (the usual rule).
 */
export function computeStandings(fixtures, maxOvers = env.demoOvers) {
  const quota = maxOvers * 6;
  const rows = new Map(
    TEAM_POOL.map((t) => [t.short, { team: t.short, name: t.name, city: t.city, played: 0, won: 0, lost: 0, tied: 0, points: 0, runsFor: 0, ballsFor: 0, runsAgainst: 0, ballsAgainst: 0, form: [] }])
  );
  const ordered = [...fixtures].filter((f) => f.status === 'completed' && f.innings?.length >= 2).sort((a, b) => new Date(a.completedAt) - new Date(b.completedAt));

  for (const f of ordered) {
    const [i1, i2] = f.innings;
    for (const [mine, theirs] of [[i1, i2], [i2, i1]]) {
      const row = rows.get(mine.teamShort);
      if (!row) continue;
      row.played += 1;
      row.runsFor += mine.runs;
      row.ballsFor += mine.allOut ? quota : mine.legalBalls;
      row.runsAgainst += theirs.runs;
      row.ballsAgainst += theirs.allOut ? quota : theirs.legalBalls;
      if (f.winner === 'TIE') { row.tied += 1; row.points += 1; row.form.push('T'); }
      else if (f.winner === mine.teamShort) { row.won += 1; row.points += 2; row.form.push('W'); }
      else { row.lost += 1; row.form.push('L'); }
    }
  }

  const table = [...rows.values()].map((r) => {
    const nrr = (r.ballsFor ? (r.runsFor * 6) / r.ballsFor : 0) - (r.ballsAgainst ? (r.runsAgainst * 6) / r.ballsAgainst : 0);
    return { team: r.team, name: r.name, city: r.city, played: r.played, won: r.won, lost: r.lost, tied: r.tied, points: r.points, nrr: Number(nrr.toFixed(3)), form: r.form.slice(-5) };
  });
  table.sort((a, b) => b.points - a.points || b.nrr - a.nrr || a.name.localeCompare(b.name));
  return table.map((r, i) => ({ position: i + 1, ...r }));
}

export async function getStandings() {
  const since = new Date(Date.UTC(...env.leagueStart.split('-').map((n, i) => (i === 1 ? Number(n) - 1 : Number(n)))) - env.leagueTzOffsetMin * 60_000);
  const fixtures = await Fixture.find({ matchId: LEAGUE_MATCH_ID, status: 'completed' }).lean();
  return { since, maxOvers: env.demoOvers, table: computeStandings(fixtures, env.demoOvers) };
}
