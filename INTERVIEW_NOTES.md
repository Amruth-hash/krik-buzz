# Interview / walkthrough notes

The problem statement says the walkthrough asks three things. Short, honest answers you can say in your own words.

## 1. How does a reconnecting fan get the missed balls?

* The browser remembers `lastSeq`, the highest ball number it has received (`client/src/socket/MatchProvider.jsx`).
* On every reconnect it opens `/ws?matchId=demo&since=<lastSeq>`.
* The server (`server/src/sockets/index.js`) reads every ball with `seq > since` and sends them in order, marked `replay: true`.
  It serves them from an in-memory ring buffer of the last 2,000 balls, and falls back to MongoDB for older gaps.
* Live balls that arrive **while** that catch-up is running are buffered per socket, then flushed in the same synchronous block
  that marks the socket ready. So there is no gap and no reordering between backlog and live.
* Each socket keeps `sentSeq` and only sends `seq > sentSeq`, so duplicates are impossible. The client also drops `seq <= lastSeq`.
* Safety nets: a gap in live `seq` makes the client fetch `/balls?since=lastSeq`; a 20 s silence watchdog reconnects half-open
  mobile connections; the browser `online` event reconnects immediately.
* Proof: `server/test/sockets.test.js` (offline recovery, a ball landing mid catch-up, 50 clients).

## 2. How do you stop the AI from inventing stats?

* **The AI never produces numbers.** For "Ask the match" the AI only chooses an *intent* ("top_scorer", "wickets" ...). Our code
  computes the facts from MongoDB (`services/matchQueries.js`). If the data is missing the answer is "not available".
* If the AI rephrases the facts, we **accept its sentence only if every number in it also appears in the facts**
  (`numbersGrounded`), otherwise we return our templated sentence.
* **Commentary** prompts contain only the ball's own fields; output with a number that is not in those fields is discarded; a
  deterministic fallback line is stored with every ball anyway.
* **Innings summary (G2)** works the same way: facts from the stored scorecard, 3 highlights, grounded check, fallback.
* Prompts treat user text as untrusted data (prompt-injection guard). Unsupported questions ("who will win?") are refused.

## 3. What breaks first at 100,000 fans?

See `ARCHITECTURE.md` section "What breaks first at 100,000 fans". Short version: one process holding all sockets (bandwidth and
per-connection memory, plus the 10-15 KB payload per ball) breaks first. Fix: slim the payload, N WebSocket instances behind a
load balancer, the simulator as a single leader publishing each ball to Redis pub/sub (G1), shared Redis rate limiting, cache
1 to 2 s for leaderboard/scorecard reads, jitter on reconnect backoff.

## How is this more than Cricbuzz-style score pages? (league questions)

* **History is permanent and self-contained.** Each finished match stores its result, winner, innings totals, scorecard and
  summaries on one `Fixture` document, so results, match pages and the points table never need to replay balls.
* **How is the schedule kept?** A queue of 10 scheduled fixtures is topped up after every match; the live match takes the next one
  atomically. Start times are estimates from the average match length and are re-flowed whenever the queue changes.
* **What about 23 Dec?** Matches before the first server start are generated once with a seeded RNG and clearly labelled
  "simulated". I would not present them as real cricket, and the README says so.
* **What if the server crashes at the end of a match?** On boot the state is replayed from the balls; a finished-but-not-archived match is archived then.
* **Limit:** one writer. Two instances would both try to take the next fixture; the unique `(matchId, number)` index makes the loser fail
  instead of corrupting data, and the real fix is the same leader election as for the simulator.

## Other likely questions

* **Why a seq number instead of timestamps?** Timestamps can collide or arrive out of order; a gapless integer makes "give me
  everything after N" exact, and the unique index `(matchId, seq)` guarantees no duplicates.
* **Why only legal balls for overs?** Wides and no-balls are re-bowled, so they add runs but not to the ball count
  (`services/scoreboard.js`, unit tested).
* **How are predictions locked?** The server rejects (409) if any delivery of that over already exists, and re-checks after the
  insert to close the race. A unique index `(user, match, cycle, innings, over)` stops double predictions.
* **What would you do next?** Redis hub (G1), PWA offline scorecard, push notifications on wickets, integration tests against a
  real MongoDB in CI.

## Suggested git commits (do this before submitting)

```bash
git init && git add .gitignore README.md ARCHITECTURE.md render.yaml .env.example
git commit -m "docs: project overview, architecture and env template"
git add server/package*.json server/src/config server/src/utils server/src/models server/src/app.js server/src/index.js server/src/middleware server/src/routes
git commit -m "feat(api): express app, mongoose models, auth with JWT and roles"
git add server/src/simulator server/src/services/scoreboard.js server/src/services/matchState.js server/src/services/scorecard.js
git commit -m "feat(sim): ball simulator, scoreboard and scorecard maths"
git add server/src/sockets server/src/controllers server/src/services
git commit -m "feat(realtime): native WebSocket hub with since-replay, predictions, chat, AI services"
git add server/test server/scripts
git commit -m "test: unit, pipeline, websocket and API tests plus smoke script"
git add client
git commit -m "feat(ui): live match centre, scorecard, predictions, chat, ask the match"
```

Then push to GitHub and add the repository link to the README.
