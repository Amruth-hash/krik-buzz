import { useState } from 'react';
import { errorMessage } from '../api/client';
import { askMatch } from '../api/services';
import { useMatch } from '../socket/MatchProvider';
import EmptyState from './EmptyState';

const SUGGESTIONS = [
  'Who is the top scorer?',
  'How many runs has the current batter scored?',
  'How many wickets have fallen?',
  'What is the current run rate?',
  'How many runs were scored in the previous over?',
];

export default function AskMatch() {
  const { matchId } = useMatch();
  const [question, setQuestion] = useState('');
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);

  async function ask(q) {
    const value = (q ?? question).trim();
    if (!value || busy) return;
    setBusy(true);
    setError(null);
    try {
      const res = await askMatch(matchId, value);
      setItems((prev) => [{ q: value, a: res.answer, source: res.source, id: Date.now() }, ...prev].slice(0, 10));
      setQuestion('');
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="card" aria-label="Ask the match">
      <h2>Ask the match</h2>
      <p className="muted small">Answers come from the stored ball-by-ball data, never from guesses.</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          ask();
        }}
        className="chat-form"
      >
        <label htmlFor="ask-input" className="sr-only">Your question</label>
        <input id="ask-input" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={200} placeholder="e.g. Who is the top scorer?" autoComplete="off" />
        <button type="submit" className="btn btn-accent" disabled={busy || !question.trim()}>
          {busy ? 'Thinking…' : 'Ask'}
        </button>
      </form>
      <div className="suggestions">
        {SUGGESTIONS.map((s) => (
          <button key={s} type="button" className="btn btn-chip" disabled={busy} onClick={() => ask(s)}>
            {s}
          </button>
        ))}
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {items.length === 0 ? (
        <EmptyState icon="🤖" title="Ask anything about this match">Try one of the suggestions above.</EmptyState>
      ) : (
        <ul className="qa" aria-live="polite">
          {items.map((it) => (
            <li key={it.id}>
              <p className="q">{it.q}</p>
              <p className="a">{it.a}</p>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
