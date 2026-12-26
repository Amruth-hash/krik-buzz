import { useMemo, useState } from 'react';
import RunsPerOver from './RunsPerOver';

function Summary({ summary }) {
  if (!summary) return null;
  return (
    <div className="summary-card">
      <div className="summary-head">
        <strong>Innings summary</strong>
        <span className={`ai-tag ${summary.source === 'ai' ? '' : 'auto'}`}>{summary.source === 'ai' ? 'AI' : 'AUTO'}</span>
      </div>
      <p className="summary-headline">{summary.headline}</p>
      <ol>
        {summary.highlights.map((h) => (
          <li key={h}>{h}</li>
        ))}
      </ol>
    </div>
  );
}

/**
 * Presentational scorecard: innings tabs, batting card with how/when each batter was out, extras, did-not-bat,
 * fall of wickets, bowling and runs per over. Used for the live match and for archived matches.
 *   cards: innings cards from the API, summaryFor(innings) -> summary | undefined, teamNames: {A, B} (optional)
 */
export default function ScorecardView({ cards, summaryFor, maxOvers = 20, teamNames }) {
  const [inn, setInn] = useState(null);
  const active = useMemo(() => cards?.find((c) => c.innings === inn) || cards?.[cards.length - 1], [cards, inn]);
  if (!cards?.length) return <p className="muted">No scorecard yet.</p>;
  return (
    <>
      <div className="innings-tabs" role="tablist" aria-label="Innings">
        {cards.map((c) => (
          <button key={c.innings} role="tab" type="button" aria-selected={active?.innings === c.innings} className={active?.innings === c.innings ? 'on' : ''} onClick={() => setInn(c.innings)}>
            {c.team.short} <strong>{c.runs}/{c.wickets}</strong> <span>({c.overs})</span>
          </button>
        ))}
      </div>

      {active && (
        <>
          <Summary summary={summaryFor?.(active.innings)} />

          <h3 className="sc-title">{active.team.name} batting {active.live && <span className="status status-live">LIVE</span>}</h3>
          <div className="table-wrap">
            <table className="sc-table">
              <thead>
                <tr>
                  <th scope="col">Batter</th>
                  <th scope="col" className="how">How out</th>
                  <th scope="col">R</th>
                  <th scope="col">B</th>
                  <th scope="col">4s</th>
                  <th scope="col">6s</th>
                  <th scope="col">SR</th>
                </tr>
              </thead>
              <tbody>
                {active.batting.map((b) => (
                  <tr key={b.name} className={b.out ? 'is-out' : b.status === 'batting' ? 'is-batting' : ''}>
                    <th scope="row">{b.name}</th>
                    <td className="how">
                      {b.out ? (
                        <>
                          {b.dismissal} <span className="pill pill-out" title={`Wicket ${b.wicketNo}`}>W{b.wicketNo} · over {b.outOver}</span>
                        </>
                      ) : (
                        <span className={`pill ${b.status === 'batting' ? 'pill-live' : 'pill-no'}`}>{b.dismissal}</span>
                      )}
                    </td>
                    <td><strong>{b.runs}</strong></td>
                    <td>{b.balls}</td>
                    <td>{b.fours}</td>
                    <td>{b.sixes}</td>
                    <td>{b.balls ? b.strikeRate.toFixed(1) : '–'}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr>
                  <th scope="row">Extras</th>
                  <td className="how" colSpan={6}>
                    <strong>{active.extras.total}</strong> <span className="muted">(wd {active.extras.wides}, nb {active.extras.noballs}, b {active.extras.byes}, lb {active.extras.legbyes})</span>
                  </td>
                </tr>
                <tr className="total">
                  <th scope="row">Total</th>
                  <td className="how" colSpan={6}>
                    <strong>{active.runs}/{active.wickets}</strong> ({active.overs} overs) · RR {active.runRate.toFixed(2)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
          {active.didNotBat.length > 0 && (
            <p className="dnb"><strong>Did not bat:</strong> {active.didNotBat.join(', ')}</p>
          )}

          <h3 className="sc-title">Fall of wickets</h3>
          {active.fallOfWickets.length === 0 ? (
            <p className="muted">No wickets have fallen yet.</p>
          ) : (
            <ol className="fow">
              {active.fallOfWickets.map((w) => (
                <li key={w.wicket}>
                  <span className="fow-score">{w.wicket}-{w.runs}</span>
                  <span>
                    <strong>{w.player}</strong> <span className="muted">{w.dismissal}</span>
                  </span>
                  <span className="pill pill-out">over {w.over}</span>
                </li>
              ))}
            </ol>
          )}

          <h3 className="sc-title">Bowling{teamNames ? ` · ${teamNames[active.team.key === 'A' ? 'B' : 'A']}` : ''}</h3>
          <div className="table-wrap">
            <table className="sc-table">
              <thead>
                <tr>
                  <th scope="col">Bowler</th>
                  <th scope="col">O</th>
                  <th scope="col">R</th>
                  <th scope="col">W</th>
                  <th scope="col">Econ</th>
                  <th scope="col">Wd</th>
                  <th scope="col">Nb</th>
                </tr>
              </thead>
              <tbody>
                {active.bowling.length === 0 && (
                  <tr><td colSpan={7} className="muted">No deliveries yet.</td></tr>
                )}
                {active.bowling.map((b) => (
                  <tr key={b.name}>
                    <th scope="row">{b.name}</th>
                    <td>{b.overs}</td>
                    <td>{b.runs}</td>
                    <td><strong>{b.wickets}</strong></td>
                    <td>{b.economy.toFixed(2)}</td>
                    <td>{b.wides}</td>
                    <td>{b.noballs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <h3 className="sc-title">Runs per over</h3>
          <RunsPerOver data={active.overRuns} maxOvers={maxOvers} />
        </>
      )}
    </>
  );
}
