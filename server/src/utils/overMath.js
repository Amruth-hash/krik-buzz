export const BUCKETS = ['0-5', '6-10', '11+'];

export function bucketForRuns(runs) {
  if (runs <= 5) return '0-5';
  if (runs <= 10) return '6-10';
  return '11+';
}

/** 10 points exact bucket, 3 adjacent bucket, 0 otherwise. */
export function predictionPoints(predictedBucket, actualRuns) {
  const diff = Math.abs(BUCKETS.indexOf(predictedBucket) - BUCKETS.indexOf(bucketForRuns(actualRuns)));
  if (diff === 0) return 10;
  if (diff === 1) return 3;
  return 0;
}

export function oversString(legalBalls) {
  return `${Math.floor(legalBalls / 6)}.${legalBalls % 6}`;
}

export function runRate(runs, legalBalls) {
  return legalBalls > 0 ? Number(((runs * 6) / legalBalls).toFixed(2)) : 0;
}

/** Short label for a delivery, as shown in an over strip: 0 -> •, 4, 6, W, 1wd, 2nb, 1b, 1lb. */
export function ballLabel(b) {
  if (b.isWicket) return 'W';
  switch (b.extraType) {
    case 'wide':
      return `${b.totalRuns}wd`;
    case 'noball':
      return `${b.totalRuns}nb`;
    case 'bye':
      return `${b.extras}b`;
    case 'legbye':
      return `${b.extras}lb`;
    default:
      return b.runs === 0 ? '•' : String(b.runs);
  }
}

/** Cricket-style over.ball display, e.g. 4.3 (third ball of the fifth over). */
export function overBallLabel(b) {
  const ballNo = b.legal ? b.ball : b.ball + 1;
  return `${b.over - 1}.${ballNo}`;
}

/** Plain, client-safe representation of a ball document. */
export function serializeBall(b) {
  return {
    matchId: b.matchId,
    seq: b.seq,
    cycle: b.cycle,
    innings: b.innings,
    over: b.over,
    ball: b.ball,
    legal: b.legal,
    overBall: overBallLabel(b),
    label: ballLabel(b),
    battingTeam: b.battingTeam,
    batter: b.batter,
    nonStriker: b.nonStriker,
    bowler: b.bowler,
    runs: b.runs,
    extras: b.extras,
    extraType: b.extraType || null,
    totalRuns: b.totalRuns,
    isWicket: b.isWicket,
    wicket: b.wicket ? { kind: b.wicket.kind, playerOut: b.wicket.playerOut, fielder: b.wicket.fielder || null } : null,
    deliveryType: b.deliveryType,
    commentary: b.commentary,
    commentarySource: b.commentarySource,
    timestamp: b.timestamp,
    ts: new Date(b.timestamp).getTime(),
  };
}
