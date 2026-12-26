import { useState } from 'react';
import { useParams } from 'react-router-dom';
import { MatchProvider, useMatch } from '../socket/MatchProvider';
import AskMatch from '../components/AskMatch';
import ChatBox from '../components/ChatBox';
import CommentaryFeed from '../components/CommentaryFeed';
import ErrorBanner from '../components/ErrorBanner';
import Leaderboard from '../components/Leaderboard';
import Loader from '../components/Loader';
import OverHistory from '../components/OverHistory';
import PredictionPanel from '../components/PredictionPanel';
import RunsPerOver from '../components/RunsPerOver';
import Scorecard from '../components/Scorecard';
import ScoreStrip from '../components/ScoreStrip';
import Scoreboard from '../components/Scoreboard';

const TABS = [
  ['live', 'Live'],
  ['predict', 'Predict'],
  ['chat', 'Chat'],
  ['ask', 'Ask AI'],
];

const VIEWS = [
  ['commentary', 'Commentary'],
  ['scorecard', 'Scorecard'],
  ['overs', 'Overs'],
];

function Centre() {
  const { loading, error, reload, scoreboard } = useMatch();
  const [tab, setTab] = useState('live');
  const [view, setView] = useState('commentary');

  if (loading) return <div className="container"><Loader label="Loading match…" /></div>;
  if (error) return <div className="container"><ErrorBanner message={error} onRetry={reload} /></div>;

  return (
    <div className="container wide">
      <div role="tablist" aria-label="Match sections" className="tabs">
        {TABS.map(([id, label]) => (
          <button key={id} role="tab" type="button" id={`tab-${id}`} aria-selected={tab === id} aria-controls={`panel-${id}`} className={tab === id ? 'active' : ''} onClick={() => setTab(id)}>
            {label}
          </button>
        ))}
      </div>
      {tab !== 'live' && <ScoreStrip />}
      <div className="centre" data-active={tab}>
        <div className="col">
          <div className="panel" data-tab="live" role="tabpanel" id="panel-live" aria-labelledby="tab-live">
            <Scoreboard />
            <div className="segmented" role="tablist" aria-label="Match view">
              {VIEWS.map(([id, label]) => (
                <button key={id} role="tab" type="button" aria-selected={view === id} className={view === id ? 'on' : ''} onClick={() => setView(id)}>
                  {label}
                </button>
              ))}
            </div>
            {view === 'commentary' && <CommentaryFeed />}
            {view === 'scorecard' && <Scorecard />}
            {view === 'overs' && (
              <>
                <section className="card">
                  <h2>Runs per over</h2>
                  {scoreboard?.scorecard?.length ? <RunsPerOver data={scoreboard.scorecard.at(-1).overRuns} maxOvers={scoreboard.maxOvers} /> : null}
                </section>
                <OverHistory />
              </>
            )}
          </div>
        </div>
        <div className="col">
          <div className="panel" data-tab="predict" role="tabpanel" id="panel-predict" aria-labelledby="tab-predict">
            <PredictionPanel />
            <Leaderboard />
          </div>
          <div className="panel" data-tab="chat" role="tabpanel" id="panel-chat" aria-labelledby="tab-chat">
            <ChatBox />
          </div>
          <div className="panel" data-tab="ask" role="tabpanel" id="panel-ask" aria-labelledby="tab-ask">
            <AskMatch />
          </div>
        </div>
      </div>
    </div>
  );
}

export default function MatchCentre() {
  const { id } = useParams();
  return (
    <MatchProvider matchId={id} key={id}>
      <Centre />
    </MatchProvider>
  );
}
