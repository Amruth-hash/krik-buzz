import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { getFixture } from '../api/services';
import EmptyState from '../components/EmptyState';
import ErrorBanner from '../components/ErrorBanner';
import Loader from '../components/Loader';
import ScorecardView from '../components/ScorecardView';
import TeamBadge from '../components/TeamBadge';
import { formatDateTime, untilLabel } from '../utils/format';

function Squad({ team, players }) {
  return (
    <div className="card">
      <h3><TeamBadge short={team.short} size="sm" /> {team.name}</h3>
      <ol className="squad">{players.map((p) => <li key={p}>{p}</li>)}</ol>
    </div>
  );
}

export default function FixtureDetail() {
  const { id } = useParams();
  const [f, setF] = useState(null);
  const [error, setError] = useState(null);
  const [missing, setMissing] = useState(false);

  useEffect(() => {
    setF(null);
    setError(null);
    getFixture(id)
      .then((d) => setF(d.fixture))
      .catch((e) => (e?.response?.status === 404 ? setMissing(true) : setError(errorMessage(e))));
  }, [id]);

  if (missing) return <div className="container"><EmptyState icon="🧭" title="Match not found"><Link to="/matches">Back to matches</Link></EmptyState></div>;
  if (error) return <div className="container"><ErrorBanner message={error} /></div>;
  if (!f) return <div className="container"><Loader label="Loading match…" /></div>;

  const done = f.status === 'completed';
  const inn = (key) => f.innings.find((i) => i.teamShort === f.teams[key].short);

  return (
    <div className="container wide">
      <p><Link to={done ? '/matches?tab=results' : '/matches?tab=upcoming'}>← All matches</Link></p>
      <section className="card fx-hero">
        <div className="fx-hero-meta">
          {f.number ? <span className="chip-soft">Match {f.number}</span> : <span className="chip-soft">{untilLabel(f.scheduledAt)}</span>}
          <span className="muted-light small">{formatDateTime(done ? f.startedAt : f.scheduledAt)}</span>
          {f.source === 'backfill' && <span className="chip-soft sim" title="Generated with the same engine as live matches, not a real match">simulated archive</span>}
        </div>
        <div className="fx-hero-teams">
          {['A', 'B'].map((k) => (
            <div key={k} className={`fx-hero-team ${done && f.winner === f.teams[k].short ? 'win' : ''}`}>
              <TeamBadge short={f.teams[k].short} size="lg" />
              <strong>{f.teams[k].name}</strong>
              {done && inn(k) && <span className="big-score">{inn(k).runs}/{inn(k).wickets} <small>({inn(k).overs})</small></span>}
            </div>
          ))}
        </div>
        {done && <p className="result hero-result">🏆 {f.result}</p>}
        {f.status === 'live' && <p><Link to="/match/demo" className="btn btn-accent">Open live match centre</Link></p>}
        <p className="muted-light small">📍 {f.venue}{done && f.toss ? ` · ${f.toss}` : ''}</p>
      </section>

      {done && f.scorecard ? (
        <section className="card" aria-label="Scorecard">
          <h2>Scorecard</h2>
          <ScorecardView cards={f.scorecard} maxOvers={20} teamNames={{ A: f.teams.A.name, B: f.teams.B.name }} summaryFor={(n) => f.summaries?.[n]} />
        </section>
      ) : (
        f.squads && (
          <>
            <h2>Squads</h2>
            <div className="squads"><Squad team={f.teams.A} players={f.squads.A} /><Squad team={f.teams.B} players={f.squads.B} /></div>
          </>
        )
      )}
    </div>
  );
}
