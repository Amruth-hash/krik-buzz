import { deleteScheduled, getFixture, listFixtures, scheduleFixture, toDTO } from '../services/fixtures.js';
import { getStandings } from '../services/standings.js';
import { TEAM_POOL } from '../utils/teams.js';

export const teams = (_req, res) =>
  res.json({ teams: TEAM_POOL.map((t) => ({ key: t.key, name: t.name, short: t.short, city: t.city, venue: t.venue })) });

export const standings = async (_req, res) => res.json(await getStandings());

export const fixtures = async (req, res) => res.json(await listFixtures(req.query));

export const fixtureById = async (req, res) => res.json({ fixture: await getFixture(req.params.id) });

export async function createFixture(req, res) {
  const { teamA, teamB, position } = req.body || {};
  res.status(201).json({ fixture: await scheduleFixture({ teamA, teamB, position }) });
}

export async function removeFixture(req, res) {
  await deleteScheduled(req.params.id);
  res.json({ ok: true });
}

export { toDTO };
