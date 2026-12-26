import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { getScorecard, getSummaries } from '../api/services';
import { useMatch } from '../socket/MatchProvider';
import ErrorBanner from './ErrorBanner';
import Loader from './Loader';
import ScorecardView from './ScorecardView';

/** Live scorecard of the match in play, with a toggle for the match before it. */
export default function Scorecard() {
  const { matchId, scoreboard: s, subscribe } = useMatch();
  const [mode, setMode] = useState('current'); // current | previous
  const [prev, setPrev] = useState(null);
  const [prevError, setPrevError] = useState(null);
  const [summaries, setSummaries] = useState([]);

  useEffect(() => {
    getSummaries(matchId).then((d) => setSummaries(d.summaries)).catch(() => {});
    return subscribe('summary', ({ summary }) =>
      setSummaries((list) => [summary, ...list.filter((x) => !(x.cycle === summary.cycle && x.innings === summary.innings))])
    );
  }, [matchId, subscribe]);

  useEffect(() => {
    if (mode !== 'previous' || !s || s.cycle <= 1) return;
    setPrev(null);
    setPrevError(null);
    getScorecard(matchId, { cycle: s.cycle - 1 }).then(setPrev).catch((e) => setPrevError(errorMessage(e)));
  }, [mode, matchId, s?.cycle]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!s) return null;
  const cards = mode === 'current' ? s.scorecard : prev?.scorecard;
  const cycle = mode === 'current' ? s.cycle : prev?.cycle;
  const teamNames = mode === 'current' ? { [s.battingTeam.key]: s.battingTeam.name, [s.bowlingTeam.key]: s.bowlingTeam.name } : prev?.scorecard?.length === 2 ? { [prev.scorecard[0].team.key]: prev.scorecard[0].team.name, [prev.scorecard[1].team.key]: prev.scorecard[1].team.name } : null;

  return (
    <section className="card" aria-label="Full scorecard">
      <div className="sc-toolbar">
        <h2>Scorecard</h2>
        {s.cycle > 1 && (
          <div className="segmented small" role="group" aria-label="Which match">
            <button type="button" className={mode === 'current' ? 'on' : ''} onClick={() => setMode('current')}>This match</button>
            <button type="button" className={mode === 'previous' ? 'on' : ''} onClick={() => setMode('previous')}>Previous match</button>
          </div>
        )}
      </div>
      <ErrorBanner message={prevError} />
      {mode === 'previous' && !prev && !prevError && <Loader label="Loading previous match…" />}
      {mode === 'previous' && prev?.result && (
        <p className="result">🏆 {prev.result} {prev.fixtureId && <Link to={`/fixtures/${prev.fixtureId}`}>Open match page →</Link>}</p>
      )}
      {cards && (
        <ScorecardView
          key={`${mode}-${cycle}`}
          cards={cards}
          maxOvers={s.maxOvers}
          teamNames={teamNames}
          summaryFor={(innings) => summaries.find((x) => x.cycle === cycle && x.innings === innings)}
        />
      )}
      <p className="muted small"><Link to="/matches?tab=results">Browse every match since 23 Dec →</Link></p>
    </section>
  );
}
