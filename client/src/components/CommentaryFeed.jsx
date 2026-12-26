import { useMemo } from 'react';
import { useMatch } from '../socket/MatchProvider';
import BallChip from './BallChip';
import EmptyState from './EmptyState';

export default function CommentaryFeed() {
  const { balls } = useMatch();

  // Group deliveries by over, newest group first.
  const groups = useMemo(() => {
    const map = new Map();
    for (const b of balls) {
      const key = `${b.cycle}-${b.innings}-${b.over}`;
      if (!map.has(key)) map.set(key, { key, innings: b.innings, over: b.over, balls: [] });
      map.get(key).balls.push(b);
    }
    return [...map.values()].reverse().slice(0, 12);
  }, [balls]);

  return (
    <section className="card" aria-label="Ball by ball commentary">
      <h2>Ball-by-ball commentary</h2>
      {groups.length === 0 ? (
        <EmptyState title="Waiting for the first ball">Commentary appears here as soon as a delivery is bowled.</EmptyState>
      ) : (
        groups.map((g) => {
          const runs = g.balls.reduce((s, b) => s + b.totalRuns, 0);
          const complete = g.balls.filter((b) => b.legal).length >= 6;
          return (
            <div key={g.key} className="over-group">
              <h3>
                <span>Over {g.over} <span className="muted">· Innings {g.innings}</span></span>
                <span className="over-total">{complete ? `${runs} runs` : `${runs} so far`}</span>
              </h3>
              <ol className="commentary" aria-live="off">
                {[...g.balls].reverse().map((b) => (
                  <li key={b.seq} className={b.isWicket ? 'is-wicket' : ''}>
                    <span className="ob">{b.overBall}</span>
                    <BallChip label={b.label} />
                    <span className="ctext">
                      {b.commentary}
                      {b.commentarySource === 'ai' && <span className="ai-tag" title="Written by AI from this ball's data"> AI</span>}
                    </span>
                  </li>
                ))}
              </ol>
            </div>
          );
        })
      )}
    </section>
  );
}
