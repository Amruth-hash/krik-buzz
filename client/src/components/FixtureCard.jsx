import { Link } from 'react-router-dom';
import { dayLabel, clock, untilLabel } from '../utils/format';
import { useNow } from '../utils/useNow';
import TeamBadge from './TeamBadge';

function Side({ team, innings, win }) {
  return (
    <div className={`fx-side ${win ? 'win' : ''}`}>
      <TeamBadge short={team.short} />
      <div className="fx-name">
        <strong>{team.name}</strong>
        <span className="muted small">{team.city}</span>
      </div>
      {innings && (
        <div className="fx-score">
          <strong>{innings.runs}/{innings.wickets}</strong>
          <span className="muted small"> ({innings.overs})</span>
        </div>
      )}
    </div>
  );
}

/** One match in a list: live, upcoming (with countdown) or a completed result. */
export default function FixtureCard({ f, liveScore }) {
  const now = useNow();
  const to = f.status === 'live' ? '/match/demo' : `/fixtures/${f.id}`;
  const innFor = (key) => f.innings?.find((i) => i.teamShort === f.teams[key].short);
  const done = f.status === 'completed';

  return (
    <Link to={to} className={`card fx fx-${f.status}`} aria-label={`${f.teams.A.name} versus ${f.teams.B.name}`}>
      <div className="fx-head">
        {f.status === 'live' && <span className="status status-live">LIVE</span>}
        {f.status === 'upcoming' && <span className="chip-soft">{untilLabel(f.scheduledAt, now)}</span>}
        {done && <span className="chip-soft done">RESULT</span>}
        <span className="muted small">
          {f.number ? `Match ${f.number} · ` : ''}
          {f.status === 'upcoming' ? `${dayLabel(f.scheduledAt, now)}, ${clock(f.scheduledAt)}` : `${dayLabel(f.startedAt, now)}, ${clock(f.startedAt)}`}
        </span>
        {f.source === 'backfill' && <span className="chip-soft sim" title="Generated archive data, not a real match">simulated</span>}
      </div>
      <Side team={f.teams.A} innings={done ? innFor('A') : null} win={done && f.winner === f.teams.A.short} />
      <Side team={f.teams.B} innings={done ? innFor('B') : null} win={done && f.winner === f.teams.B.short} />
      {f.status === 'live' && liveScore && <p className="fx-note">{liveScore}</p>}
      {done && <p className="fx-result">🏆 {f.result}</p>}
      <p className="muted small fx-venue">📍 {f.venue}</p>
    </Link>
  );
}
