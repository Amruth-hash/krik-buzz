# Architecture

## System overview

```mermaid
flowchart LR
  subgraph Browser["React app (Vercel)"]
    UI[Pages + components]
    AX[Axios API client]
    SK[MatchProvider: native WebSocket<br/>lastSeq, de-dupe, gap fill]
  end
  subgraph API["Node API (Render)"]
    R[Routes -> Controllers -> Services]
    WS[WebSocket hub /ws]
    SIM[Ball simulator]
    HUB((event hub))
    AI[AI service<br/>commentary / moderation / ask]
  end
  DB[(MongoDB Atlas)]
  G[Gemini API]
  UI --> AX -->|REST + JWT| R
  SK <-->|WebSocket| WS
  R --> DB
  SIM --> DB
  SIM --> HUB --> WS
  R --> HUB
  R --> AI
  SIM -. async .-> AI
  AI --> G
```

* **Frontend** talks REST (Axios) for actions and a native WebSocket for the live feed.
* **Backend** layers: `routes -> controllers -> services -> models`. The simulator and the WebSocket hub never import each
  other; they communicate through an in-process event hub (`utils/hub.js`). Controllers publish chat messages the same way.
* **MongoDB** is the source of truth for balls, predictions, chat and users.

## Database

```mermaid
erDiagram
  USER ||--o{ PREDICTION : makes
  USER ||--o{ CHATMESSAGE : writes
  MATCH ||--o{ BALL : has
  MATCH ||--o{ PREDICTION : has
  MATCH ||--o{ CHATMESSAGE : has
  MATCH ||--o{ FIXTURE : schedules
  USER { ObjectId _id string name string email string passwordHash string role }
  MATCH { string _id "e.g. demo" string title int maxOvers int cycle object sim }
  BALL { string matchId int seq int cycle int innings int over int ball bool legal string batter string bowler int runs int extras int totalRuns bool isWicket string commentary }
  PREDICTION { ObjectId user string matchId int cycle int innings int over string bucket bool scored int points }
  CHATMESSAGE { string matchId ObjectId user string text }
  FIXTURE { string matchId int order int number int cycle string status object teamA object teamB string battingFirst string result string winner array innings object scorecard object summaries string source }
```

Key constraints:

* `Fixture`: unique `(matchId, cycle)` and `(matchId, number)` (partial indexes), so a cycle or a league match number is never reused.

* `Ball`: **unique `(matchId, seq)`**, so a sequence number can never be reused.
* `Prediction`: **unique `(user, matchId, cycle, innings, over)`**, so one prediction per fan per over.
* `User.email` is unique. `ChatMessage` is indexed by `(matchId, createdAt)`.
* The demo match loops forever (innings 1, innings 2, result, next match). Each run is a **cycle**; `seq` keeps increasing
  across cycles, and predictions/scoring are scoped to a cycle.

## League: fixtures, history, standings

A `Fixture` is one match in its whole life: `scheduled -> live -> completed` (or `abandoned` when an admin resets the live one).

* **Queue.** `ensureUpcoming()` keeps 10 scheduled fixtures (no team in two consecutive matches, a toss decided up front).
  `reflowSchedule()` re-estimates start times as `live start + k x match length` after every change.
* **Rollover.** When the last ball of a match is stored, `Simulator.rollover()` builds the scorecard from the stored balls,
  writes result, winner, innings and scorecard to the fixture, takes the next scheduled fixture live (`findOneAndUpdate`, lowest `order`),
  swaps the teams in the state machine and only then broadcasts that last ball. Queue top-up and reflow run afterwards, off the critical path.
* **Crash safety.** State is rebuilt from stored balls on boot. If the process died after the last ball but before the rollover,
  `init()` sees the replayed match has ended and finishes the rollover, so no match is lost from the archive.
* **History.** `backfillHistory()` runs once before the simulator starts. It plays each missing slot since `LEAGUE_START_DATE`
  instantly with a seeded RNG (`mulberry32(hash(date#n))`), so the same database always gets the same results. Backfilled balls are
  not stored, only the scorecard, which keeps the ball stream and `seq` for the live match clean.
* **Standings** are computed on read from completed fixtures (8 teams, at most a few hundred rows), so they cannot drift from the results.

## Ball pipeline

1. `simState.advance` and `ballGenerator` decide the delivery (pure functions, seedable RNG).
2. The ball is inserted in MongoDB (with a deterministic fallback commentary line already attached).
3. In-memory state and the scoreboard snapshot are updated and the ball is published to the hub. **Nothing slow runs
   before this point**, so clients receive it in milliseconds.
4. Off the critical path: AI commentary job queued, over scoring (when an over or innings ends), persist match state.

Scoreboard rules (`services/scoreboard.js`): runs = bat runs + extras; only **legal** deliveries (not wides or no-balls)
advance overs; byes and leg byes are legal but not charged to the bowler; wides are not balls faced; run outs are not credited
to the bowler.

On start-up the simulator rebuilds its state by replaying the stored balls of the latest cycle with the same `advance`
function, so a restart continues the match exactly where it was.

## WebSocket flow and reconnection

```mermaid
sequenceDiagram
  participant C as Client
  participant S as Server (/ws)
  participant D as MongoDB
  C->>S: connect ?matchId=demo&since=lastSeq
  S->>S: join room, buffer live balls (ready=false)
  S->>D: balls with seq > since (ascending)
  S-->>C: ball (replay) x N, in order
  S->>S: flush buffered live balls with seq > sentSeq, ready=true
  S-->>C: sync {seq, snapshot}
  loop every ~3s
    S-->>C: ball {seq, ball, scoreboard}
  end
  Note over C: network drops
  C->>S: reconnect_attempt: query.since = lastSeq
```

Guarantees:

* **Ordered:** the server keeps per-socket `sentSeq`; a ball is only emitted if `seq > sentSeq`.
* **No duplicates:** same rule on the server, plus the client ignores `seq <= lastSeq`.
* **No gap between backlog and live:** live balls arriving while the backlog query is running are buffered and flushed
  in the same synchronous block that marks the socket ready (covered by a test that delays the query on purpose).
* **Safety nets on the client:** a gap in live `seq` triggers a REST fetch of `/balls?since=lastSeq`; a server `seq`
  lower than the client's (database reset) makes the client drop its stale position.
* **Reconnect storms are cheap:** the catch-up is served from an in-memory ring buffer of the last 2,000 balls, so thousands of
  fans reconnecting after a network blip cause no MongoDB reads (the database is only used for older gaps).
* **Dead connections:** server pings every 15 s and terminates sockets that do not answer; the client pings every 8 s and a
  20 s watchdog reconnects if nothing arrives (half-open mobile connections). The browser `online` event and returning to the
  tab force an immediate reconnect; retries use exponential backoff (0.5 s to 4 s).

## Predictions

A fan may predict any over that has not started in the current innings (the UI offers the next one). The server rejects the
request with 409 when a delivery already exists for that over (and re-checks after the insert to close the race). When an
over finishes, `scoreOver` sums the over's runs from MongoDB, scores every unscored prediction (10 exact, 3 adjacent, 0) and
the leaderboard is pushed to the room. Scoring is idempotent (`scored:false` filter).

## AI integration

All AI calls go through `services/ai.js` (Gemini REST, key only on the server, timeouts, a circuit breaker that pauses AI
for 30 s after a 429).

| Feature | How it stays safe |
|---|---|
| **Commentary** | Prompt contains only the ball's own fields. Runs in a bounded queue (2 in flight, oldest dropped), never awaited by the simulator. Output is rejected if it contains numbers not in the input. A fallback line is stored with every ball, so failure is invisible. |
| **Ask the Match** | AI only picks an *intent*. Facts are computed by our code from MongoDB (`matchQueries.js`). AI may rephrase the facts, and its sentence is accepted only if every number is present in the facts; otherwise a templated sentence is returned. No data -> "not available". AI down -> keyword routing. |
| **Innings summary (G2)** | Facts (top batter, best bowler, boundaries, most expensive over) come from the stored scorecard; AI only rephrases them into exactly 3 highlights, rejected if any number is not in the facts, with deterministic highlights as fallback. Stored in `InningsSummary` and pushed as a `summary` message. |
| **Moderation** | Local rules first (profanity, insults, threats, leetspeak), then an AI check with a 3 s timeout. If the AI fails we fall back to the local verdict. Runs only inside the chat request. |

## Trade-offs and limitations

* **Single instance.** The simulator, chat rate limiter and socket registry live in process memory. That is right for one
  Render instance; scaling out would need a leader for the simulator and a shared limiter/adapter (for example Redis),
  which the brief asked us not to add.
* **Free hosting sleeps.** Render's free tier stops the process when idle, which stops the simulator. Use an uptime ping.
* **Moderation fails soft.** When the AI is unavailable chat stays open guarded by local rules and rate limiting. A
  stricter option is to reject all messages during an outage.
* **`bcryptjs`** is used instead of native `bcrypt`: same hashing algorithm, no compilation step on Render.
* **Derived data.** The scoreboard is recomputed from balls each time (at most ~240 documents) rather than cached, trading a
  little CPU for a single source of truth.

## What breaks first at 100,000 fans

Today: one Node process holds every socket, the simulator and the rate limiter. Honest ordering of what fails, and the fix:

1. **Per-connection cost on one process (CPU, memory, outbound bandwidth).** Each ball is serialised once and the same string is
   written to every socket, so CPU is mostly syscalls. At 100k sockets a ball is about 100k writes of a few KB (the payload includes
   the scoreboard and scorecard, roughly 10 to 15 KB). First fixes: slim the live message (send the scoreboard delta and let the
   scorecard be fetched or pushed less often), enable `permessage-deflate` selectively, and put the sockets on N instances.
2. **Single simulator / single instance.** The simulator must run in exactly one place (leader). Fan-out instances subscribe to a
   Redis pub/sub channel (`match:demo`) that the leader publishes each ball to. Each instance keeps its own ring buffer
   (fed from the same channel) so reconnects stay off the database. This is G1; the hub is already isolated behind
   `utils/hub.js`, so the change is replacing the in-process emitter with Redis publish/subscribe.
3. **Reconnect thundering herd.** A network blip or deploy makes everyone reconnect at once. Already mitigated by the in-memory
   catch-up and client backoff; add jitter to the backoff and connection rate limits at the load balancer.
4. **MongoDB.** Writes are tiny (one ball per 3 s). Reads that scale with fans (leaderboard, chat history, scorecard) should be
   cached for 1 to 2 s per match (all fans get the same answer) and the leaderboard moved to a Redis sorted set.
5. **Chat and AI.** Chat rate limiting becomes Redis-based (per user, shared across instances) and chat fan-out goes through the
   same pub/sub. AI calls are already off the live path; commentary has a bounded queue and a circuit breaker, so a provider
   outage or rate limit shows fallback text rather than delaying balls.
6. **Load balancer limits.** Sticky sessions are not required (any instance can serve any `since`), but idle timeouts must exceed
   the 15 s ping interval.
