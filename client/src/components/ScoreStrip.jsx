import { useMatch } from '../socket/MatchProvider';

/** Compact sticky score shown on mobile while another tab is open. */
export default function ScoreStrip() {
  const { scoreboard: s, connection } = useMatch();
  if (!s) return null;
  return (
    <div className="score-strip" role="status">
      <strong>{s.battingTeam.short} {s.runs}/{s.wickets}</strong> ({s.overs}) · CRR {s.runRate.toFixed(2)}
      <span className={`conn conn-${connection}`}><span className="dot" aria-hidden="true" /> {connection === 'live' ? 'Live' : 'Reconnecting…'}</span>
    </div>
  );
}
