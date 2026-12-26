import { useCallback, useEffect, useState } from 'react';
import { errorMessage } from '../api/client';
import { createFixture, deleteFixture, getFixtures, getTeams, simulate } from '../api/services';
import { formatDateTime } from '../utils/format';

const ACTIONS = [
  ['ball', 'Generate 1 ball now', {}],
  ['burst', 'Burst 10 balls', { count: 10 }],
  ['pause', 'Pause simulator', {}],
  ['resume', 'Resume simulator', {}],
  ['reset', 'Abandon and start next match', {}],
];

function Schedule() {
  const [teams, setTeams] = useState([]);
  const [upcoming, setUpcoming] = useState([]);
  const [form, setForm] = useState({ teamA: '', teamB: '', position: 'end' });
  const [msg, setMsg] = useState(null);
  const [error, setError] = useState(null);

  const load = useCallback(() => getFixtures({ status: 'upcoming', limit: 30 }).then((d) => setUpcoming(d.fixtures)).catch((e) => setError(errorMessage(e))), []);
  useEffect(() => {
    getTeams().then((d) => {
      setTeams(d.teams);
      setForm((f) => ({ ...f, teamA: d.teams[0]?.short || '', teamB: d.teams[1]?.short || '' }));
    });
    load();
  }, [load]);

  async function add(e) {
    e.preventDefault();
    setError(null);
    setMsg(null);
    try {
      const { fixture } = await createFixture(form);
      setMsg(`Scheduled ${fixture.teams.A.short} vs ${fixture.teams.B.short} ${form.position === 'next' ? 'as the next match' : 'at the end of the queue'}.`);
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  async function remove(f) {
    setError(null);
    setMsg(null);
    try {
      await deleteFixture(f.id);
      setMsg(`Removed ${f.teams.A.short} vs ${f.teams.B.short}.`);
      load();
    } catch (err) {
      setError(errorMessage(err));
    }
  }

  return (
    <div className="card">
      <h2>Schedule a match</h2>
      <form className="schedule-form" onSubmit={add}>
        {['teamA', 'teamB'].map((k, i) => (
          <label key={k}>
            <span>{i === 0 ? 'Home team' : 'Away team'}</span>
            <select value={form[k]} onChange={(e) => setForm({ ...form, [k]: e.target.value })}>
              {teams.map((t) => <option key={t.short} value={t.short}>{t.name}</option>)}
            </select>
          </label>
        ))}
        <label>
          <span>Position</span>
          <select value={form.position} onChange={(e) => setForm({ ...form, position: e.target.value })}>
            <option value="end">End of queue</option>
            <option value="next">Play next</option>
          </select>
        </label>
        <button type="submit" className="btn btn-accent">Add fixture</button>
      </form>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {msg && <div className="alert alert-ok" role="status">{msg}</div>}

      <h3>Upcoming queue ({upcoming.length})</h3>
      <ol className="queue">
        {upcoming.map((f) => (
          <li key={f.id}>
            <span><strong>{f.teams.A.short} vs {f.teams.B.short}</strong> <span className="muted small">{formatDateTime(f.scheduledAt)}{f.source === 'admin' ? ' · added by admin' : ''}</span></span>
            <button type="button" className="btn btn-small" onClick={() => remove(f)} aria-label={`Remove ${f.teams.A.name} vs ${f.teams.B.name}`}>Remove</button>
          </li>
        ))}
      </ol>
      <p className="muted small">The queue keeps at least 10 upcoming matches. Finished matches are archived automatically and cannot be deleted.</p>
    </div>
  );
}

export default function Admin() {
  const [busy, setBusy] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState(null);

  async function run(action, extra) {
    setBusy(action);
    setError(null);
    try {
      setResult(await simulate('demo', { action, ...extra }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="container admin-page">
      <div className="card">
        <h1>Admin</h1>
        <h2>Simulator controls</h2>
        <p className="muted">These calls hit <code>POST /api/matches/demo/simulate</code>, which the server restricts to admins.</p>
        <div className="admin-actions">
          {ACTIONS.map(([action, label, extra]) => (
            <button key={action} type="button" className="btn" disabled={busy !== null} onClick={() => run(action, extra)}>
              {busy === action ? 'Working…' : label}
            </button>
          ))}
        </div>
        {error && <div className="alert alert-error" role="alert">{error}</div>}
        {result && (
          <div className="alert alert-ok" role="status">
            <strong>{result.action}</strong> done. Status: {result.status}. Latest seq: {result.latestSeq}. Score: {result.scoreboard.runs}/{result.scoreboard.wickets} ({result.scoreboard.overs} ov).
          </div>
        )}
      </div>
      <Schedule />
    </div>
  );
}
