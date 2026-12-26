import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { getFixtures, getMatches } from '../api/services';
import ErrorBanner from '../components/ErrorBanner';
import FixtureCard from '../components/FixtureCard';
import Loader from '../components/Loader';

const FEATURES = [
  ['⚡', 'Live ball-by-ball', 'Every delivery pushed over a WebSocket, with a full scorecard showing who got out and in which over.'],
  ['📜', 'Permanent history', 'Every finished match is archived with its scorecard, from 23 Dec onwards.'],
  ['🗓️', 'Schedule and standings', 'Upcoming fixtures with start times, plus a points table with net run rate.'],
  ['🎯', 'Predict, chat, ask', 'Over predictions, moderated fan chat and AI answers grounded in match data.'],
];

export default function Home() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = () => {
    setError(null);
    Promise.all([getMatches(), getFixtures({ status: 'live' }), getFixtures({ status: 'upcoming', limit: 3 }), getFixtures({ status: 'completed', limit: 3 })])
      .then(([m, live, up, done]) => setData({ score: m.matches?.[0]?.scoreboard, live: live.fixtures, up: up.fixtures, done: done.fixtures, archived: done.total }))
      .catch((e) => setError(errorMessage(e)));
  };
  useEffect(load, []);

  const sb = data?.score;
  const liveScore = sb ? `${sb.battingTeam.short} ${sb.runs}/${sb.wickets} (${sb.overs} ov)${sb.target ? ` · target ${sb.target}` : ''}` : null;

  return (
    <div className="container wide">
      <section className="hero">
        <h1>Cricket, live. Every ball. Every match.</h1>
        <p>Krikbuzz Live is a match centre that never forgets: live scores, a permanent scorecard archive, upcoming fixtures and a points table.</p>
        <div className="hero-actions">
          <Link to="/match/demo" className="btn btn-accent btn-large">Open the live match</Link>
          <Link to="/matches?tab=results" className="btn btn-large btn-light">Match history</Link>
        </div>
      </section>

      <ErrorBanner message={error} onRetry={load} />
      {!data && !error && <Loader label="Loading matches…" />}

      {data && (
        <div className="home-grid">
          <div>
            <h2>Live now</h2>
            {data.live.length ? data.live.map((f) => <FixtureCard key={f.id} f={f} liveScore={liveScore} />) : <p className="muted">No match in play.</p>}
            <h2 className="with-link">Latest results <Link to="/matches?tab=results" className="small">All {data.archived} →</Link></h2>
            {data.done.map((f) => <FixtureCard key={f.id} f={f} />)}
          </div>
          <div>
            <h2 className="with-link">Up next <Link to="/matches?tab=upcoming" className="small">Full schedule →</Link></h2>
            {data.up.map((f) => <FixtureCard key={f.id} f={f} />)}
            <p><Link to="/standings" className="btn">View points table</Link></p>
          </div>
        </div>
      )}

      <div className="features">
        {FEATURES.map(([icon, title, text]) => (
          <div key={title} className="card feature">
            <div className="feature-icon" aria-hidden="true">{icon}</div>
            <h3>{title}</h3>
            <p className="muted">{text}</p>
          </div>
        ))}
      </div>
    </div>
  );
}
