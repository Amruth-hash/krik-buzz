/**
 * Pure ball generation. All randomness comes from the injected `rng` (0 <= x < 1),
 * so tests can make it deterministic.
 */

const OUTCOMES = [
  ['dot', 33.5],
  ['1', 28],
  ['2', 8],
  ['3', 1],
  ['4', 11],
  ['6', 6],
  ['wicket', 4.5],
  ['wide', 4],
  ['noball', 1.5],
  ['bye', 1],
  ['legbye', 1.5],
];

const WICKET_KINDS = [
  ['bowled', 25],
  ['caught', 45],
  ['lbw', 15],
  ['run out', 10],
  ['stumped', 5],
];

function weighted(rng, table) {
  const total = table.reduce((s, [, w]) => s + w, 0);
  let r = rng() * total;
  for (const [value, w] of table) {
    r -= w;
    if (r < 0) return value;
  }
  return table[table.length - 1][0];
}

const pick = (rng, arr) => arr[Math.floor(rng() * arr.length)];

/** Bowlers are the last five names of the bowling XI, one per over in rotation. */
export function bowlerForOver(players, over) {
  const bowlers = players.slice(6, 11);
  return bowlers[(over - 1) % bowlers.length];
}

/**
 * Decide the outcome of one delivery.
 * @returns {{runs, extras, extraType, legal, isWicket, wicket, deliveryType}}
 */
export function generateDelivery({ rng = Math.random, striker, bowler, fieldingPlayers }) {
  const kind = weighted(rng, OUTCOMES);
  const base = { runs: 0, extras: 0, extraType: null, legal: true, isWicket: false, wicket: null, deliveryType: 'dot' };

  switch (kind) {
    case 'dot':
      return base;
    case '1':
      return { ...base, runs: 1, deliveryType: 'single' };
    case '2':
      return { ...base, runs: 2, deliveryType: 'two' };
    case '3':
      return { ...base, runs: 3, deliveryType: 'three' };
    case '4':
      return { ...base, runs: 4, deliveryType: 'four' };
    case '6':
      return { ...base, runs: 6, deliveryType: 'six' };
    case 'wide':
      return { ...base, extras: 1, extraType: 'wide', legal: false, deliveryType: 'wide' };
    case 'noball': {
      const runs = weighted(rng, [[0, 50], [1, 25], [4, 15], [6, 10]]);
      return { ...base, runs, extras: 1, extraType: 'noball', legal: false, deliveryType: 'noball' };
    }
    case 'bye':
      return { ...base, extras: weighted(rng, [[1, 70], [2, 20], [4, 10]]), extraType: 'bye', deliveryType: 'bye' };
    case 'legbye':
      return { ...base, extras: weighted(rng, [[1, 70], [2, 20], [4, 10]]), extraType: 'legbye', deliveryType: 'legbye' };
    case 'wicket': {
      const wkind = weighted(rng, WICKET_KINDS);
      const others = fieldingPlayers.filter((p) => p !== bowler);
      const needsFielder = wkind === 'caught' || wkind === 'run out' || wkind === 'stumped';
      return {
        ...base,
        isWicket: true,
        deliveryType: 'wicket',
        wicket: { kind: wkind, playerOut: striker, fielder: needsFielder ? pick(rng, others) : undefined },
      };
    }
    default:
      return base;
  }
}
