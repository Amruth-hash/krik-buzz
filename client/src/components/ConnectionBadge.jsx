import { useMatch } from '../socket/MatchProvider';

const TEXT = { live: 'Live', connecting: 'Connecting…', reconnecting: 'Reconnecting…', offline: 'Offline' };

export default function ConnectionBadge() {
  const { connection } = useMatch();
  return (
    <span className={`conn conn-${connection}`} role="status" aria-live="polite">
      <span className="dot" aria-hidden="true" /> {TEXT[connection]}
    </span>
  );
}
