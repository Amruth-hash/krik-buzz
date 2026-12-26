import { chipClass } from '../utils/format';

export default function BallChip({ label, title }) {
  return (
    <span className={`chip chip-${chipClass(label)}`} title={title} aria-label={`ball: ${label === '•' ? 'dot' : label}`}>
      {label}
    </span>
  );
}
