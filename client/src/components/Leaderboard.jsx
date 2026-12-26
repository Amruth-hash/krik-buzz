import { useEffect, useState } from 'react';
import { errorMessage } from '../api/client';
import { getLeaderboard } from '../api/services';
import { useAuth } from '../context/AuthContext';
import { useMatch } from '../socket/MatchProvider';
import EmptyState from './EmptyState';
import ErrorBanner from './ErrorBanner';
import Loader from './Loader';

export default function Leaderboard() {
  const { user } = useAuth();
  const { matchId, subscribe } = useMatch();
  const [rows, setRows] = useState(null);
  const [error, setError] = useState(null);

  const load = () =>
    getLeaderboard(matchId)
      .then((d) => {
        setRows(d.leaderboard);
        setError(null);
      })
      .catch((e) => setError(errorMessage(e)));

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [matchId]);

  useEffect(() => subscribe('leaderboard', (p) => setRows(p.leaderboard)), [subscribe]);

  return (
    <section className="card" aria-label="Leaderboard">
      <h2>Leaderboard</h2>
      <ErrorBanner message={error} onRetry={load} />
      {rows === null && !error && <Loader label="Loading leaderboard…" />}
      {rows && rows.length === 0 && <EmptyState icon="🏆" title="No scores yet">Make a prediction. Points are awarded when the over finishes.</EmptyState>}
      {rows && rows.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th scope="col">#</th>
                <th scope="col">Fan</th>
                <th scope="col">Pts</th>
                <th scope="col" title="Exact predictions">✔</th>
                <th scope="col">Played</th>
              </tr>
            </thead>
            <tbody>
              {rows.slice(0, 15).map((r) => (
                <tr key={r.userId} className={user?.id === r.userId ? 'me' : ''}>
                  <td>{r.rank}</td>
                  <th scope="row">{r.name}{user?.id === r.userId ? ' (you)' : ''}</th>
                  <td><strong>{r.points}</strong></td>
                  <td>{r.correct}</td>
                  <td>{r.predictions}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
