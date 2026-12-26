import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { getStandings } from '../api/services';
import ErrorBanner from '../components/ErrorBanner';
import Loader from '../components/Loader';
import TeamBadge from '../components/TeamBadge';

export default function Standings() {
  const [data, setData] = useState(null);
  const [error, setError] = useState(null);
  const load = () => {
    setError(null);
    getStandings().then(setData).catch((e) => setError(errorMessage(e)));
  };
  useEffect(load, []);

  return (
    <div className="container wide">
      <h1>Points table</h1>
      <ErrorBanner message={error} onRetry={load} />
      {!data && !error && <Loader label="Loading standings…" />}
      {data && (
        <section className="card">
          <div className="table-wrap">
            <table className="sc-table standings">
              <caption className="sr-only">League standings</caption>
              <thead>
                <tr>
                  <th scope="col">#</th>
                  <th scope="col" className="left">Team</th>
                  <th scope="col" title="Played">P</th>
                  <th scope="col" title="Won">W</th>
                  <th scope="col" title="Lost">L</th>
                  <th scope="col" title="Tied">T</th>
                  <th scope="col" title="Points">Pts</th>
                  <th scope="col" title="Net run rate">NRR</th>
                  <th scope="col" className="left">Form</th>
                </tr>
              </thead>
              <tbody>
                {data.table.map((r) => (
                  <tr key={r.team} className={r.position <= 4 ? 'top4' : ''}>
                    <td>{r.position}</td>
                    <th scope="row" className="left"><Link to={`/matches?tab=results`} className="team-cell"><TeamBadge short={r.team} size="sm" /> {r.name}</Link></th>
                    <td>{r.played}</td>
                    <td>{r.won}</td>
                    <td>{r.lost}</td>
                    <td>{r.tied}</td>
                    <td><strong>{r.points}</strong></td>
                    <td className={r.nrr >= 0 ? 'pos' : 'neg'}>{r.nrr > 0 ? '+' : ''}{r.nrr.toFixed(3)}</td>
                    <td className="left"><span className="formchips">{r.form.length ? r.form.map((x, i) => <span key={i} className={`form-${x}`} title={x === 'W' ? 'Won' : x === 'L' ? 'Lost' : 'Tied'}>{x}</span>) : <span className="muted">–</span>}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="muted small">
            Since {new Date(data.since).toLocaleDateString([], { day: 'numeric', month: 'long', year: 'numeric' })}. Win = 2 points, tie = 1. Net run rate counts a bowled-out innings as the full {data.maxOvers} overs. The top 4 are highlighted. Results before this server first started are simulated archive data.
          </p>
        </section>
      )}
    </div>
  );
}
