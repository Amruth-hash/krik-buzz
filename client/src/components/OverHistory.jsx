import { useMatch } from '../socket/MatchProvider';
import BallChip from './BallChip';
import EmptyState from './EmptyState';

export default function OverHistory() {
  const { scoreboard: s } = useMatch();
  if (!s) return null;
  const prev = s.previousOver;
  const history = [...s.overHistory].reverse();

  return (
    <section className="card" aria-label="Previous overs">
      <h2>Previous overs</h2>
      {!prev ? (
        <EmptyState icon="⏱️" title="No completed over yet">The first over is still in progress.</EmptyState>
      ) : (
        <>
          <p className="prev-over">
            Over {prev.number}: <strong>{prev.runs} run{prev.runs === 1 ? '' : 's'}</strong>
            {prev.wickets > 0 && <>, <strong>{prev.wickets} wicket{prev.wickets === 1 ? '' : 's'}</strong></>}
          </p>
          <ul className="over-list">
            {history.map((o) => (
              <li key={o.number}>
                <span className="over-no">Ov {o.number}</span>
                <span className="chips">{o.balls.map((l, i) => <BallChip key={i} label={l} />)}</span>
                <span className="over-runs">{o.runs}</span>
              </li>
            ))}
          </ul>
        </>
      )}
    </section>
  );
}
