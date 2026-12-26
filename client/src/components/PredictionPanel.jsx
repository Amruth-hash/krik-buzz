import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { getMyPredictions, postPrediction } from '../api/services';
import { useAuth } from '../context/AuthContext';
import { useMatch } from '../socket/MatchProvider';
import EmptyState from './EmptyState';

const BUCKETS = ['0-5', '6-10', '11+'];

export default function PredictionPanel() {
  const { user } = useAuth();
  const { matchId, scoreboard, subscribe } = useMatch();
  const [mine, setMine] = useState([]);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState(null); // { type: 'ok' | 'error', text }
  const target = scoreboard?.predictionOver || null;

  const load = useCallback(() => {
    if (!user) {
      setMine([]);
      return;
    }
    getMyPredictions(matchId).then((d) => setMine(d.predictions)).catch(() => {});
  }, [user, matchId]);

  useEffect(load, [load]);
  useEffect(() => subscribe('leaderboard', load), [subscribe, load]); // an over was scored: refresh my results
  useEffect(() => setStatus(null), [target?.over, target?.innings]);

  const existing = target && mine.find((p) => p.innings === target.innings && p.over === target.over);

  async function submit(bucket) {
    if (!target) return;
    setBusy(true);
    setStatus(null);
    try {
      await postPrediction(matchId, { innings: target.innings, over: target.over, bucket });
      setStatus({ type: 'ok', text: `Prediction saved: over ${target.over} → ${bucket} runs.` });
      load();
    } catch (err) {
      setStatus({ type: 'error', text: errorMessage(err) });
      load();
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label="Predictions">
      <h2>Predict the over</h2>
      {!target ? (
        <EmptyState icon="🏁" title="No over to predict">The innings is ending. Predictions reopen with the next over.</EmptyState>
      ) : (
        <>
          <p>
            How many runs will be scored in <strong>over {target.over}</strong> (innings {target.innings})?
          </p>
          <div className="bucket-row" role="group" aria-label={`Prediction for over ${target.over}`}>
            {BUCKETS.map((b) => (
              <button
                key={b}
                type="button"
                className={`btn bucket ${existing?.bucket === b ? 'selected' : ''}`}
                aria-pressed={existing?.bucket === b}
                disabled={!user || busy || Boolean(existing)}
                onClick={() => submit(b)}
              >
                {b}
              </button>
            ))}
          </div>
          {!user && (
            <p className="muted">
              <Link to="/login" state={{ from: '/match/demo' }}>Log in</Link> or <Link to="/signup">sign up</Link> to make predictions.
            </p>
          )}
          {existing && <p className="muted">You predicted <strong>{existing.bucket}</strong> for this over. Predictions lock when the over starts.</p>}
          <p className="muted small">Scoring: exact bucket 10 pts · adjacent bucket 3 pts · otherwise 0.</p>
        </>
      )}
      {status && (
        <div className={`alert ${status.type === 'ok' ? 'alert-ok' : 'alert-error'}`} role={status.type === 'ok' ? 'status' : 'alert'}>
          {status.text}
        </div>
      )}

      {user && mine.length > 0 && (
        <div className="table-wrap">
          <table className="table">
            <caption>Your recent predictions</caption>
            <thead>
              <tr>
                <th scope="col">Over</th>
                <th scope="col">Pick</th>
                <th scope="col">Actual</th>
                <th scope="col">Pts</th>
              </tr>
            </thead>
            <tbody>
              {mine.slice(0, 8).map((p) => (
                <tr key={p.id}>
                  <td>{p.innings}.{p.over}</td>
                  <td>{p.bucket}</td>
                  <td>{p.scored ? `${p.actualRuns} runs` : 'pending'}</td>
                  <td>{p.scored ? p.points : '–'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
