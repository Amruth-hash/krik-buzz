/** Runs-per-over bar chart (SVG) with a red marker for each wicket that fell in the over. */
export default function RunsPerOver({ data, maxOvers = 20 }) {
  const W = 640;
  const H = 190;
  const pad = { l: 28, r: 8, t: 14, b: 24 };
  const bars = Math.max(maxOvers, data.length, 1);
  const peak = Math.max(12, ...data.map((d) => d.runs));
  const bw = (W - pad.l - pad.r) / bars;
  const y = (v) => pad.t + (H - pad.t - pad.b) * (1 - v / peak);
  const byOver = new Map(data.map((d) => [d.over, d]));
  const summary = data.length ? data.map((d) => `over ${d.over}: ${d.runs} runs${d.wickets ? `, ${d.wickets} wicket${d.wickets > 1 ? 's' : ''}` : ''}`).join('; ') : 'no completed overs yet';

  return (
    <figure className="chart">
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" role="img" aria-label={`Runs per over chart: ${summary}`}>
        {[0, Math.round(peak / 2), peak].map((t) => (
          <g key={t}>
            <line x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} className="grid" />
            <text x={pad.l - 6} y={y(t) + 4} textAnchor="end" className="axis">{t}</text>
          </g>
        ))}
        {Array.from({ length: bars }, (_, i) => {
          const over = i + 1;
          const d = byOver.get(over);
          const x = pad.l + i * bw + bw * 0.15;
          const w = bw * 0.7;
          return (
            <g key={over}>
              {d && (
                <>
                  <rect x={x} y={y(d.runs)} width={w} height={Math.max(1, H - pad.b - y(d.runs))} rx="3" className={d.runs >= 11 ? 'bar bar-hot' : 'bar'}>
                    <title>{`Over ${over}: ${d.runs} runs${d.wickets ? `, ${d.wickets} wicket(s)` : ''}`}</title>
                  </rect>
                  {d.runs > 0 && <text x={x + w / 2} y={y(d.runs) - 3} textAnchor="middle" className="bar-label">{d.runs}</text>}
                  {Array.from({ length: d.wickets }, (_, k) => (
                    <circle key={k} cx={x + w / 2} cy={H - pad.b - 8 - k * 12} r="5" className="wk" />
                  ))}
                </>
              )}
              {(over === 1 || over % 5 === 0) && <text x={x + w / 2} y={H - 8} textAnchor="middle" className="axis">{over}</text>}
            </g>
          );
        })}
      </svg>
      <figcaption className="muted small">Runs per over · <span className="wk-key" /> wicket · orange = 11+ runs</figcaption>
    </figure>
  );
}
