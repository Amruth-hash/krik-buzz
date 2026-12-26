import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { errorMessage } from '../api/client';
import { getChat, postChat } from '../api/services';
import { useAuth } from '../context/AuthContext';
import { useMatch } from '../socket/MatchProvider';
import { timeOf } from '../utils/format';
import EmptyState from './EmptyState';
import Loader from './Loader';

export default function ChatBox() {
  const { user } = useAuth();
  const { matchId, subscribe } = useMatch();
  const [messages, setMessages] = useState(null);
  const [text, setText] = useState('');
  const [sending, setSending] = useState(false);
  const [error, setError] = useState(null);
  const listRef = useRef(null);

  useEffect(() => {
    getChat(matchId).then((d) => setMessages(d.messages)).catch((e) => {
      setMessages([]);
      setError(errorMessage(e));
    });
  }, [matchId]);

  useEffect(
    () =>
      subscribe('chat', ({ message: m }) =>
        setMessages((prev) => {
          const list = prev || [];
          return list.some((x) => x.id === m.id) ? list : [...list, m].slice(-100);
        })
      ),
    [subscribe]
  );

  useEffect(() => {
    const el = listRef.current;
    if (el) el.scrollTop = el.scrollHeight;
  }, [messages?.length]);

  async function send(e) {
    e.preventDefault();
    const value = text.trim();
    if (!value || sending) return;
    setSending(true);
    setError(null);
    try {
      const { message } = await postChat(matchId, value);
      setText('');
      // the socket broadcast also delivers it; de-duplicated by id
      setMessages((prev) => ((prev || []).some((x) => x.id === message.id) ? prev : [...(prev || []), message]));
    } catch (err) {
      const status = err?.response?.status;
      if (status === 422) setError(`🚫 ${errorMessage(err)}`);
      else if (status === 429) setError('You are sending messages too fast (max 5 per 10 seconds). Wait a moment.');
      else setError(errorMessage(err));
    } finally {
      setSending(false);
    }
  }

  return (
    <section className="card chat" aria-label="Fan chat">
      <h2>Fan chat</h2>
      <div className="chat-list" ref={listRef} role="log" aria-live="polite" tabIndex={0}>
        {messages === null && <Loader label="Loading chat…" />}
        {messages && messages.length === 0 && <EmptyState icon="💬" title="No messages yet">Be the first to say something about the match.</EmptyState>}
        {messages?.map((m) => (
          <div key={m.id} className={`msg ${user?.id === m.userId ? 'mine' : ''}`}>
            <div className="msg-head">
              <strong>{m.userName}</strong> <span className="muted small">{timeOf(m.createdAt)}</span>
            </div>
            <div>{m.text}</div>
          </div>
        ))}
      </div>
      {error && <div className="alert alert-error" role="alert">{error}</div>}
      {user ? (
        <form onSubmit={send} className="chat-form">
          <label htmlFor="chat-input" className="sr-only">Message</label>
          <input
            id="chat-input"
            value={text}
            onChange={(e) => setText(e.target.value)}
            maxLength={300}
            placeholder="Say something about the match…"
            autoComplete="off"
          />
          <button type="submit" className="btn btn-accent" disabled={sending || !text.trim()}>
            {sending ? 'Sending…' : 'Send'}
          </button>
        </form>
      ) : (
        <p className="muted">
          <Link to="/login" state={{ from: '/match/demo' }}>Log in</Link> to join the chat.
        </p>
      )}
    </section>
  );
}
