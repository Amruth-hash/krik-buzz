/** CSS modifier for an over-strip chip, from the server's ball label ("4", "6", "W", "1wd", "•"). */
export function chipClass(label) {
  if (label === 'W') return 'wicket';
  if (label === '4') return 'four';
  if (label === '6') return 'six';
  if (label === '•') return 'dot';
  if (/(wd|nb|b|lb)$/.test(label)) return 'extra';
  return 'run';
}

export const strikeRate = (runs, balls) => (balls > 0 ? ((runs * 100) / balls).toFixed(1) : '-');

export const timeOf = (iso) => {
  try {
    return new Date(iso).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  } catch {
    return '';
  }
};

const DAY = 86_400_000;
const startOfDay = (d) => new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();

/** "Today", "Tomorrow", "Yesterday" or "Fri, 25 Dec" for a date. */
export function dayLabel(iso, now = Date.now()) {
  if (!iso) return '';
  const d = new Date(iso);
  const diff = Math.round((startOfDay(d) - startOfDay(new Date(now))) / DAY);
  if (diff === 0) return 'Today';
  if (diff === 1) return 'Tomorrow';
  if (diff === -1) return 'Yesterday';
  return d.toLocaleDateString([], { weekday: 'short', day: 'numeric', month: 'short' });
}

export const clock = (iso) => (iso ? new Date(iso).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : '');
export const formatDateTime = (iso) => (iso ? `${dayLabel(iso)}, ${clock(iso)}` : '');

/** "in 12 min", "in 2 h 5 min", "starting now". */
export function untilLabel(iso, now = Date.now()) {
  const ms = new Date(iso).getTime() - now;
  if (!iso || Number.isNaN(ms)) return '';
  if (ms < 60_000) return 'starting now';
  const min = Math.round(ms / 60_000);
  if (min < 60) return `in ${min} min`;
  const h = Math.floor(min / 60);
  return min % 60 ? `in ${h} h ${min % 60} min` : `in ${h} h`;
}
