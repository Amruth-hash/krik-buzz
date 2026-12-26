import { useCallback, useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { getFixtures, getMatches, getTeams } from '../api/services';
import EmptyState from '../components/EmptyState';
import ErrorBanner from '../components/ErrorBanner';
import FixtureCard from '../components/FixtureCard';
import Loader from '../components/Loader';
import { dayLabel } from '../utils/format';

const TABS = [
  ['live', 'Live'],
  ['upcoming', 'Upcoming'],
  ['results', 'Results'],
];
const PAGE = 12;

function groupByDay(list, field) {
  const groups = [];
  for (const f of list) {
    const label = dayLabel(f[field]);
    const last = groups[groups.length - 1];
    if (last?.label === label) last.items.push(f);
    else groups.push({ label, items: [f] });
  }
  return groups;
}

export default function Matches() {
  const [params, setParams] = useSearchParams();
  const tab = TABS.some(([id]) => id === params.get('tab')) ? params.get('tab') : 'live';
  const [team, setTeam] = useState('');
  const [day, setDay] = useState('');
  const [teams, setTeams] = useState([]);
  const [state, setState] = useState({ items: [], total: 0, loading: true, error: null });
  const [liveScore, setLiveScore] = useState(null);

  useEffect(() => {
    getTeams().then((d) => setTeams(d.teams)).catch(() => {});
  }, []);

  const query = useMemo(() => {
    const q = { team: team || undefined, limit: PAGE };
    if (tab === 'live') return { status: 'live' };
    if (tab === 'upcoming') return { ...q, status: 'upcoming' };
    if (day) {
      const from = new Date(`${day}T00:00:00`);
      q.from = from.toISOString();
      q.to = new Date(from.getTime() + 86_400_000).toISOString();
    }
    return { ...q, status: 'completed' };
  }, [tab, team, day]);

  const load = useCallback(
    (append = false) => {
      setState((s) => ({ ...s, loading: true, error: null, items: append ? s.items : [] }));
      getFixtures({ ...query, skip: append ? undefined : 0 })
        .then((d) => setState((s) => ({ items: append ? [...s.items, ...d.fixtures] : d.fixtures, total: d.total, loading: false, error: null })))
        .catch((e) => setState((s) => ({ ...s, loading: false, error: errorMessage(e) })));
    },
    [query]
  );
  useEffect(() => load(false), [load]);

  useEffect(() => {
    if (tab !== 'live') return undefined;
    const tick = () => getMatches().then((d) => {
      const sb = d.matches?.[0]?.scoreboard;
      setLiveScore(sb ? `${sb.battingTeam.short} ${sb.runs}/${sb.wickets} (${sb.overs} ov)${sb.target ? ` · target ${sb.target}` : ''}` : null);
    }).catch(() => {});
    tick();
    const t = setInterval(tick, 5000);
    return () => clearInterval(t);
  }, [tab]);

  const loadMore = () => {
    getFixtures({ ...query, skip: state.items.length })
      .then((d) => setState((s) => ({ ...s, items: [...s.items, ...d.fixtures], total: d.total })))
      .catch((e) => setState((s) => ({ ...s, error: errorMessage(e) })));
  };

  const field = tab === 'results' ? 'completedAt' : 'scheduledAt';
  const groups = tab === 'live' ? [] : groupByDay(state.items, field);

  return (
    <div className="container wide">
      <h1>Matches</h1>
      <div className="segmented page-tabs" role="tablist" aria-label="Match list">
        {TABS.map(([id, label]) => (
          <button key={id} type="button" role="tab" aria-selected={tab === id} className={tab === id ? 'on' : ''} onClick={() => setParams({ tab: id })}>
            {label}
          </button>
        ))}
      </div>

      {tab !== 'live' && (
        <div className="filters">
          <label>
            <span className="sr-only">Team</span>
            <select value={team} onChange={(e) => setTeam(e.target.value)} aria-label="Filter by team">
              <option value="">All teams</option>
              {teams.map((t) => <option key={t.short} value={t.short}>{t.name}</option>)}
            </select>
          </label>
          {tab === 'results' && (
            <label>
              <span className="sr-only">Date</span>
              <input type="date" value={day} onChange={(e) => setDay(e.target.value)} aria-label="Filter by date" />
            </label>
          )}
          {(team || day) && <button type="button" className="btn btn-small" onClick={() => { setTeam(''); setDay(''); }}>Clear filters</button>}
          {tab === 'results' && <span className="muted small">{state.total} match{state.total === 1 ? '' : 'es'} archived</span>}
        </div>
      )}

      <ErrorBanner message={state.error} onRetry={() => load(false)} />
      {state.loading && state.items.length === 0 && <Loader label="Loading matches…" />}

      {tab === 'live' && !state.loading && !state.error && (
        state.items.length === 0 ? (
          <EmptyState title="No match in play right now">The next one starts shortly. Check the Upcoming tab.</EmptyState>
        ) : (
          <div className="fx-grid">{state.items.map((f) => <FixtureCard key={f.id} f={f} liveScore={liveScore} />)}</div>
        )
      )}

      {tab !== 'live' && !state.loading && !state.error && state.items.length === 0 && (
        <EmptyState icon={tab === 'results' ? '📜' : '🗓️'} title={tab === 'results' ? 'No results for this filter' : 'Nothing scheduled for this filter'}>
          Try another team or date.
        </EmptyState>
      )}

      {groups.map((g) => (
        <section key={g.label} aria-label={g.label}>
          <h2 className="day-head">{g.label}</h2>
          <div className="fx-grid">{g.items.map((f) => <FixtureCard key={f.id} f={f} />)}</div>
        </section>
      ))}

      {tab !== 'live' && state.items.length < state.total && (
        <div className="center"><button type="button" className="btn" disabled={state.loading} onClick={loadMore}>Load more ({state.total - state.items.length} left)</button></div>
      )}
    </div>
  );
}
