# Krikbuzz Live

A real-time cricket match centre inspired by Cricbuzz, built for the **AccioJob India AI Open, Round 2**.
An always-live demo match (`demo`) is played by our own ball simulator (one delivery every 3 seconds). Fans get
live ball-by-ball updates over WebSockets, AI commentary, over predictions with a leaderboard, real-time chat with AI
moderation, and "Ask the Match" answers grounded in stored data.

- **Live link:** _add your Vercel URL here after deploying_
- **API:** _add your Render URL here_ (`/api/health`)

## Features

| ID | Feature | Where |
|---|---|---|
| M1 | Signup / login, bcrypt hashing, JWT, `fan` and `admin` roles enforced on the server | `server/src/controllers/authController.js`, `middleware/auth.js` |
| M2 | Always-live `demo` match, own simulator, seq numbers, scoreboard maths | `server/src/simulator/*`, `services/scoreboard.js` |
| M3 | Native WebSocket `/ws` fan-out, reconnection with `since=<seq>`, ordered, no duplicates | `server/src/sockets/index.js`, `client/src/socket/MatchProvider.jsx` |
| M4 | Over predictions (0-5 / 6-10 / 11+), lock at over start, scoring 10/3/0, leaderboard | `services/predictions.js` |
| M5 | Fan chat, stored in MongoDB, real-time, 5 msgs / 10 s, abusive -> HTTP 422 | `controllers/chatController.js`, `middleware/rateLimit.js` |
| M6 | AI commentary (async), Ask the Match (grounded), AI moderation | `services/commentary.js`, `ask.js`, `moderation.js` |
| M7 | Responsive UI, loading / empty / error states, validation, no keys in the client | `client/src/*` |
| G2 | AI innings summary with 3 highlights when an innings ends (deterministic fallback) | `services/summary.js` |
| + | League: team pool, **match history from 23 Dec** (every finished match archived with its scorecard), **upcoming schedule** with estimated start times, **points table** with net run rate, admin scheduling | `services/fixtures.js`, `history.js`, `standings.js`, `client/src/pages/Matches.jsx` |
| + | Full scorecard: who got out, how, in which over; fall of wickets; bowling; runs-per-over chart; previous match | `services/scorecard.js`, `client/src/components/Scorecard.jsx` |

## Tech stack

React 18 + Vite, React Router, Axios, native WebSocket · Node.js, Express, Mongoose, `ws` (native WebSocket server), JWT, bcrypt (via `bcryptjs`,
the same algorithm without native build steps) · MongoDB · Gemini API (configurable model) · Vercel + Render + MongoDB Atlas.

## Run it locally

Requirements: Node 18.17+ and a MongoDB (local `mongod` or a free Atlas cluster).

```bash
# 1. backend
cd server
cp .env.example .env          # set MONGODB_URI, JWT_SECRET, optionally GEMINI_API_KEY
npm install
npm run dev                   # http://localhost:5000  (simulator starts automatically)

# 2. frontend (new terminal)
cd client
cp .env.example .env          # leave VITE_API_URL empty locally (Vite proxies /api and /ws)
npm install
npm run dev                   # http://localhost:5173
```

## Environment variables

| Variable | Where | Purpose |
|---|---|---|
| `MONGODB_URI` | server | MongoDB connection string |
| `JWT_SECRET` | server | Signs tokens. **Required in production** |
| `CLIENT_ORIGIN` | server | Allowed frontend origin(s), comma separated |
| `GEMINI_API_KEY` | server | Enables AI. Optional: without it every AI feature uses its fallback |
| `GEMINI_MODEL` | server | Default `gemini-3.5-flash-lite`. Model names change; check Google AI Studio |
| `SIM_INTERVAL_MS`, `SIM_AUTOSTART`, `DEMO_OVERS` | server | Simulator tuning |
| `LEAGUE_START_DATE`, `BACKFILL_MATCHES_PER_DAY` | server | History start (default `2026-12-23`) and simulated matches per day (default 4) |
| `SEED_TEST_ACCOUNTS` | server | Seeds the test accounts below (set `false` for a real production app) |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | server | Optional extra admin created at boot |
| `VITE_API_URL` | client | Backend URL in production |

## League, history and schedule

* **Teams:** 8 fictional teams (`GET /api/teams`) with fixed squads. Matches are played back to back, one at a time.
* **History:** every match that finishes is stored permanently on its `Fixture` document (result, winner, innings totals, full
  scorecard with who got out and in which over, innings summaries). Nothing is ever deleted.
* **23 Dec onwards:** on its **first start** the server generates the matches that "happened" since `LEAGUE_START_DATE`
  (4 a day at 10:00, 14:00, 18:00 and 21:00 IST) with the same engine as live matches, deterministically, and stores them with
  `source: "backfill"`. **These are simulated archive data, not real cricket**, and the UI labels them "simulated".
  They are created once; restarts never duplicate them.
* **Schedule:** the next 10 fixtures are always queued, with start times estimated from the average match length. No team plays
  two matches in a row. An admin can add a fixture (`next` or `end`) or remove an upcoming one from `/admin`.
* **Standings:** win 2 points, tie 1. NRR counts a bowled-out innings as the full quota of overs.
* **Existing database:** old data keeps working. The match in play becomes the first live fixture and history is added around it.
  For a clean start use a new database name in `MONGODB_URI`.

## Test accounts

Seeded automatically at server start (when `SEED_TEST_ACCOUNTS` is not `false`):

| Role | Email | Password |
|---|---|---|
| fan | `fan@krikbuzz.test` | `Fan@12345` |
| admin | `admin@krikbuzz.test` | `Admin@12345` |

Anyone can also sign up; new accounts are always `fan`.

## API

All errors are `{ "error": "message" }`. Protected routes need `Authorization: Bearer <token>`.

| Method & path | Auth | Notes |
|---|---|---|
| `GET /api/health` | no | `{ "status": "ok" }` |
| `POST /api/auth/signup` | no | `{ email, password, name }` -> `{ token, user }` (201) |
| `POST /api/auth/login` | no | `{ email, password }` -> `{ token, user }` |
| `GET /api/auth/me` | yes | current user |
| `GET /api/matches` | no | list with live scoreboard |
| `GET /api/matches/:id` | no | `{ match, scoreboard, latestSeq }` |
| `GET /api/matches/:id/balls?since=<seq>` | no | `{ balls: [...] }`, only `seq > since`, ascending. Extras: `limit`, `last=<n>` (newest n) |
| `WS /ws?matchId=<id>&since=<seq>` | no | Native WebSocket, JSON messages. See below |
| `GET /api/matches/:id/scorecard[?cycle=n]` | no | Full scorecard (batting with dismissals, fall of wickets, bowling, runs per over) |
| `GET /api/matches/:id/summaries` | no | AI innings summaries (3 highlights each) |
| `POST /api/matches/:id/predictions` | yes | `{ innings, over, bucket }` -> 201. 409 if locked or already predicted |
| `GET /api/matches/:id/predictions/me` | yes | my predictions |
| `GET /api/matches/:id/leaderboard` | no | `{ leaderboard: [{ rank, name, points, correct, predictions }] }` |
| `GET /api/matches/:id/chat` | no | recent messages |
| `POST /api/matches/:id/chat` | yes | `{ text }`. 201, **422** abusive, **429** rate limited |
| `POST /api/matches/:id/ask` | optional | `{ question }` -> `{ answer, intent, source }` |
| `GET /api/fixtures?status=live\|upcoming\|completed&team=&from=&to=&limit=&skip=` | no | Match list: results (newest first), schedule (next first) or the live match. `{ fixtures, total }` |
| `GET /api/fixtures/:id` | no | One match. Results include the full scorecard and innings summaries; upcoming ones include squads |
| `GET /api/standings` | no | Points table (P W L T Pts NRR, form) since the league start |
| `GET /api/teams` | no | The 8 league teams |
| `POST /api/fixtures` | **admin** | `{ teamA, teamB, position: next\|end }` -> 201. 400 for bad teams |
| `DELETE /api/fixtures/:id` | **admin** | Removes an upcoming fixture only (409 for live or finished ones) |
| `POST /api/matches/:id/simulate` | **admin** | `{ action: ball\|burst\|pause\|resume\|reset, count? }`. 401 / 403 otherwise |

**Over numbering:** `over` is 1-based (over 1 is the first over). Each ball has `over`, `ball` (legal balls completed in
that over after this delivery) and `overBall` (cricket notation like `4.3`).

**WebSocket.** A plain WebSocket at `/ws` (works with `new WebSocket(...)`, `wscat`, or any test client). Every message is JSON with a `type`:

```js
const ws = new WebSocket(`wss://API_HOST/ws?matchId=demo&since=${lastSeq}`);
ws.onmessage = (e) => {
  const m = JSON.parse(e.data);
  // m.type === 'ball'        -> { type:'ball', seq, ...ballFields, ball:{...}, scoreboard, event?, replay? }
  // m.type === 'sync'        -> sent once after catch-up: { seq, missed, snapshot }
  // m.type === 'commentary'  -> AI line for an earlier ball: { seq, text, source }
  // m.type === 'leaderboard' | 'chat' | 'match' | 'summary' | 'pong' | 'error'
};
```

`since` semantics: `since=N` replays every ball with `seq > N` in order, then continues live; `since=0` gives a new client the latest
50 balls for context; omitting `since` gives live balls only. Send `{"type":"ping"}` to get a `pong`.

## Testing

```bash
cd server
npm test            # 51 automated tests (logic, scorecard, simulator, WebSocket protocol incl. 50 clients, API guards, league history / schedule / standings)
npm run smoke       # end-to-end check against a running server + real MongoDB (about 1 minute)
```

`npm test` runs without MongoDB: the Mongoose models are replaced by an in-memory store, so it exercises the real simulator,
WebSocket server and Express routes. `npm run smoke` is the true end-to-end check; run it locally and against your
deployed API (PowerShell: `$env:API_URL="https://..."; npm run smoke`).

Manual checks worth doing once: open two browsers on the match page and confirm both update together; turn on browser
"Offline" for ~10 s and back on (the missed balls fill in, in order); post `you are an idiot` in chat (blocked);
send 6 messages quickly (429); log in as admin and use `/admin`.

## Deployment

1. **MongoDB Atlas:** create a free cluster, a database user, allow network access `0.0.0.0/0`, copy the connection string.
2. **Render (backend):** New Web Service from your GitHub repo, root directory `server`, build `npm install`, start `npm start`
   (or use `render.yaml`). Set `MONGODB_URI`, `JWT_SECRET`, `GEMINI_API_KEY`, `CLIENT_ORIGIN` (your Vercel URL), `NODE_ENV=production`.
   Free instances sleep after ~15 minutes without traffic, which pauses the simulator. Add a free uptime monitor
   (for example UptimeRobot) that requests `/api/health` every 5 minutes so the match stays live.
3. **Vercel (frontend):** import the repo, root directory `client`, framework Vite, set `VITE_API_URL` to the Render URL.
   `vercel.json` already rewrites all routes to `index.html`.
4. Run the smoke test against it (PowerShell: `$env:API_URL="<render url>"; npm run smoke`, Mac/Linux: `API_URL=<render url> npm run smoke`) and open the Vercel link from your phone.

Step-by-step Windows instructions, a demo script and interview Q&A are in `SUBMISSION_GUIDE.md`.

## Feature completion checklist

- [x] M1 auth, bcrypt, JWT, roles, server-side admin check _(unit-tested with stubbed models)_
- [x] M2 simulator, seq, scoreboard, extras and wickets _(unit + pipeline tested; MongoDB persistence needs `npm run smoke`)_
- [x] M3 native WebSocket, `since` catch-up, ordering, de-duplication _(tested: replay, offline recovery, a ball landing mid catch-up, 50 clients within 1 s)_
- [x] M4 predictions, lock, scoring, leaderboard _(scoring maths tested; aggregation needs `npm run smoke`)_
- [x] M5 chat, rate limit, 422 moderation
- [x] M6 AI commentary, Ask the Match, moderation _(fallbacks tested; live Gemini calls need your key)_
- [x] M7 responsive UI, states, validation
- [x] League: history since 23 Dec, automatic archiving of every new match, 10-match schedule, points table _(unit + API tested; first run against a real MongoDB needs `npm run smoke`)_
- [x] G2 AI innings summary (3 highlights), grounded, with fallback
- [ ] G1 Redis pub/sub for 2 instances: **not built** (see ARCHITECTURE.md, "What breaks first at 100,000 fans")
- [ ] Bonus: push notifications / PWA / voice: not built
- [ ] Deployed and verified from your own machine (needs your accounts)

See `ARCHITECTURE.md` for design details and `AI_USAGE_LOG.md` for how AI was used building this.
