const hue = (short = '') => [...short].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 360, 7);

/** Round badge with the team code, coloured deterministically per team. */
export default function TeamBadge({ short, size = 'md' }) {
  return (
    <span className={`tbadge tbadge-${size}`} style={{ '--h': hue(short) }} aria-hidden="true">
      {short}
    </span>
  );
}
