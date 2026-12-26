import { useMatch } from '../socket/MatchProvider';
import { strikeRate } from '../utils/format';
import BallChip from './BallChip';
import ConnectionBadge from './ConnectionBadge';

function BatterRow({ b, onStrike }) {
  return (
    <tr>
      <th scope="row">
        {b.name}
        {onStrike && <span className="strike" title="On strike">*</span>}
      </th>
      <td>{b.runs}</td>
      <td>{b.balls}</td>
      <td>{b.fours}</td>
      <td>{b.sixes}</td>
      <td>{strikeRate(b.runs, b.balls)}</td>
    </tr>
  );
}

export default function Scoreboard() {
  const { scoreboard: s, banner } = useMatch();
  if (!s) return null;
  const chasing = s.target !== null;

  return (
    <section className="card scoreboard" aria-label="Live scoreboard">
      <div className="score-top">
        <span className={`status status-${s.status}`}>{s.status === 'paused' ? 'PAUSED' : 'LIVE'}</span>
        <span className="muted-light">Innings {s.innings} · {s.maxOvers} overs</span>
        <ConnectionBadge />
      </div>

      {banner && <div className="banner" role="status">{banner}</div>}
      <p className="match-line">
        {s.number ? `Match ${s.number} · ` : ''}{s.title}{s.venue ? ` · ${s.venue}` : ''}
        {s.toss && <span className="muted-light small block">{s.toss}</span>}
      </p>

      <div className="score-main" aria-live="polite" aria-atomic="true">
        <div className="team-badge" aria-hidden="true">{s.battingTeam.short}</div>
        <div>
          <div className="team">{s.battingTeam.name} <span className="muted-light">batting</span></div>
          <div className="score">
            {s.runs}/{s.wickets} <small>({s.overs} ov)</small>
          </div>
        </div>
      </div>
      {s.lastWicket && (
        <div className="last-wicket" role="status">
          <span className="w-badge" aria-hidden="true">W</span>
          <div>
            <strong>{s.lastWicket.player}</strong> {s.lastWicket.dismissal}
            <div className="muted-light small">
              Wicket {s.lastWicket.wicket} · {s.lastWicket.runs}/{s.lastWicket.wicket} · over {s.lastWicket.over}
            </div>
          </div>
        </div>
      )}

      <div className="score-meta">
        <span>CRR <strong>{s.runRate.toFixed(2)}</strong></span>
        <span>Extras <strong>{s.extras}</strong></span>
        {chasing && (
          <span>
            Target <strong>{s.target}</strong>
          </span>
        )}
      </div>
      {chasing && (
        <p className="chase">
          {s.runsNeeded > 0
            ? `${s.battingTeam.short} need ${s.runsNeeded} from ${s.ballsRemaining} balls${s.requiredRate !== null ? ` · RRR ${s.requiredRate.toFixed(2)}` : ''}`
            : 'Target reached'}
        </p>
      )}
      {s.firstInnings && (
        <p className="muted-light">
          {s.firstInnings.team.name}: {s.firstInnings.runs}/{s.firstInnings.wickets} ({s.firstInnings.overs} ov)
        </p>
      )}
      {s.lastResult && !chasing && s.legalBalls === 0 && <p className="muted-light">Last match: {s.lastResult}</p>}

      <table className="batters">
        <caption className="sr-only">Batters at the crease</caption>
        <thead>
          <tr>
            <th scope="col">Batter</th>
            <th scope="col">R</th>
            <th scope="col">B</th>
            <th scope="col">4s</th>
            <th scope="col">6s</th>
            <th scope="col">SR</th>
          </tr>
        </thead>
        <tbody>
          <BatterRow b={s.striker} onStrike />
          <BatterRow b={s.nonStriker} />
        </tbody>
      </table>

      <p className="bowler">
        <span className="muted-light">Bowling:</span> <strong>{s.bowler.name}</strong> {s.bowler.overs}-{s.bowler.runs}-{s.bowler.wickets}
        <span className="muted-light"> (O-R-W)</span>
      </p>

      <div className="this-over">
        <span className="muted-light">Over {s.currentOver.number}</span>
        <div className="chips">
          {s.currentOver.balls.length === 0 ? <span className="muted-light">Next over about to start</span> : s.currentOver.balls.map((l, i) => <BallChip key={i} label={l} />)}
        </div>
      </div>
    </section>
  );
}
