# Submission guide (Windows / PowerShell)

Follow the parts in order. Tick each box. Anything that says **STOP** means do not continue until it works.

## Part 1. Put the code on GitHub (15 min)

1. Create an empty repo on github.com (no README), for example `krikbuzz-live`. Keep it public or add the reviewer if private.
2. In PowerShell, from the project folder:

```powershell
cd "C:\Users\V Amruth Kumar\Desktop\krikbuzz-live"
git init
git status          # STOP if you see ".env" listed. It must NOT appear (only .env.example may).
```

3. Make several small commits (the evaluation looks at commit history):

```powershell
git add .gitignore README.md ARCHITECTURE.md AI_USAGE_LOG.md INTERVIEW_NOTES.md SUBMISSION_GUIDE.md render.yaml .env.example
git commit -m "docs: overview, architecture, AI usage log, env template"

git add server/package.json server/package-lock.json server/.env.example server/src/config server/src/utils server/src/models server/src/app.js server/src/index.js server/src/middleware server/src/routes
git commit -m "feat(api): express app, mongoose models, JWT auth with roles"

git add server/src/simulator server/src/services/scoreboard.js server/src/services/scorecard.js server/src/services/matchState.js
git commit -m "feat(sim): ball simulator, scoreboard and scorecard maths"

git add server/src/sockets server/src/controllers/matchController.js server/src/controllers/authController.js
git commit -m "feat(realtime): native WebSocket hub with since-based replay"

git add server/src/services/predictions.js server/src/controllers/predictionController.js server/src/controllers/chatController.js server/src/services/moderation.js
git commit -m "feat: over predictions, leaderboard, chat with moderation and rate limit"

git add server/src/services/ai.js server/src/services/commentary.js server/src/services/ask.js server/src/services/matchQueries.js server/src/controllers/askController.js server/src/services/summary.js
git commit -m "feat(ai): grounded commentary, ask-the-match and innings summary"

git add server/src
git commit -m "feat(league): fixtures, history backfill from 23 Dec, schedule and standings"

git add server/test server/scripts
git commit -m "test: unit, WebSocket, API and league tests plus smoke script"

git add client
git commit -m "feat(ui): React match centre, scorecard, matches, standings, admin"

git status          # should say "nothing to commit"
git branch -M main
git remote add origin https://github.com/<your-username>/krikbuzz-live.git
git push -u origin main
```

If a `git add` says a path does not exist, just skip that line; the later `git add server/src` / `git add client` catch everything.

## Part 2. MongoDB Atlas (10 min)

1. Create a free M0 cluster. Database Access: add a user with a password (letters and digits only avoids escaping problems).
2. Network Access: add `0.0.0.0/0`.
3. Connect > Drivers > copy the string. Put the database name before the `?`:
   `mongodb+srv://USER:PASSWORD@cluster0.xxxxx.mongodb.net/krikbuzz?retryWrites=true&w=majority`

## Part 3. Render backend (15 min)

New > Web Service > your GitHub repo.

| Field | Value |
|---|---|
| Root Directory | `server` |
| Build Command | `npm install` |
| Start Command | `npm start` |
| Health Check Path | `/api/health` |

Environment variables: `NODE_ENV=production`, `MONGODB_URI=<Atlas string>`, `JWT_SECRET=<any long random text>`,
`GEMINI_API_KEY=<your key, optional>`, `CLIENT_ORIGIN=<your Vercel URL, add after Part 4>`.

When it is live, open `https://<your-api>.onrender.com/api/health`. You must see `{"status":"ok"}`. **STOP if not**: open the Render
logs and read the first red error (usually a wrong `MONGODB_URI` or Atlas network access).
The first start creates the 23 Dec history, so give it about 30 seconds.

## Part 4. Vercel frontend (10 min)

Import the repo. Root Directory `client`, framework Vite. Environment variable `VITE_API_URL=https://<your-api>.onrender.com` (no trailing slash).
Deploy, then go back to Render and set `CLIENT_ORIGIN` to the Vercel URL (no trailing slash) and let it redeploy.

## Part 5. Keep it awake (5 min)

Render's free plan sleeps after about 15 minutes. Create a free UptimeRobot monitor: HTTP(s), URL `https://<your-api>.onrender.com/api/health`, every 5 minutes.
Do this **before** you submit, because the evaluators test the live link at a time you do not know.

## Part 6. Verify on the live link (10 min)

```powershell
cd server
$env:API_URL="https://<your-api>.onrender.com"
npm run smoke
```

Every line must say PASS. (`API_URL=... npm run smoke` is Mac/Linux syntax and does not work in PowerShell.)

Then by hand:
- [ ] Open the Vercel link on your phone and on your laptop. Both scores move together.
- [ ] Switch the phone to airplane mode for 10 seconds and back. The missed balls appear in order.
- [ ] Sign up as a new user; predict an over; wait for the over to end and see points.
- [ ] Chat: send `you are an idiot` (blocked); send 6 messages fast (rate limited).
- [ ] Log in as `admin@krikbuzz.test` / `Admin@12345`; the Admin page loads. A fan account must not reach it.
- [ ] Matches > Results shows matches since 23 Dec; open one and check the scorecard; Standings shows 8 teams.
- [ ] Ask the match: "who is the top scorer?" and "what is Virat Kohli's average?" (the second must be refused).

If you will submit for real use, set `SEED_TEST_ACCOUNTS=false` on Render **after** your testing, but keep it `true` if the evaluators were told to use the test accounts.

## Part 7. Two-minute demo script

1. "This is a real-time cricket match centre. A new ball arrives every 3 seconds over a native WebSocket." (open Live)
2. Point at the scoreboard, the last-wicket card, and the Scorecard tab: "who got out, how, and in which over".
3. "If my connection drops, the client reconnects with `since=<last seq>`, and the server replays exactly the balls I missed." (do the airplane-mode trick)
4. Predictions, chat moderation (422), Ask the match (refuses unknown stats).
5. Matches and Standings: "every finished match is archived; the points table is computed from the archive".
6. "Not built: Redis for two instances, PWA, push, voice. I know where they would go."

## Part 8. Know your code (read each file once, 5 min each)

| Question | File |
|---|---|
| How do balls get created? | `server/src/simulator/simulator.js` (`step`), `buildBall.js`, `ballGenerator.js` |
| How does a reconnecting fan get missed balls? | `server/src/sockets/index.js`, `client/src/socket/MatchProvider.jsx` |
| Where is the ball sequence made unique? | `server/src/models/Ball.js` (unique index on `matchId, seq`) |
| How is an over's prediction locked? | `server/src/services/predictions.js` |
| How is the AI stopped from inventing stats? | `server/src/services/ask.js`, `ai.js` (`numbersGrounded`), `commentary.js` |
| How is admin protected? | `server/src/middleware/auth.js` (`requireRole`), `routes/matchRoutes.js` |
| Where is chat rate limited? | `server/src/middleware/rateLimit.js` |
| How are results archived? | `server/src/simulator/simulator.js` (`rollover`), `services/fixtures.js` |
| How is the 23 Dec history made? | `server/src/services/history.js` |

## Part 9. Likely questions and short answers

* **How does a reconnecting fan get missed balls?** Every ball has an increasing integer `seq`. The client remembers the last one and reconnects to `/ws?matchId=&since=<seq>`; the server replays everything newer in order, then switches to live, buffering any live ball that arrives mid-replay so none is lost or duplicated. A REST endpoint `/balls?since=` fills any gap too.
* **How do you stop the AI inventing stats?** The AI never computes facts. For questions it only picks an intent; our code reads the numbers from MongoDB; the AI may rephrase, and its text is rejected unless every number is in the facts. Unsupported questions are refused. Commentary uses only the ball's own fields.
* **What breaks first at 100,000 fans?** One Node process holding all sockets (CPU, memory, bandwidth). Fix: several instances behind a load balancer, Redis pub/sub to fan out balls, one leader running the simulator, a CDN or edge for static assets, and a shared rate limiter.
* **Why a seq number and not a timestamp?** Gapless and exact for "everything after N"; the unique index prevents duplicates.
* **Why bcryptjs?** Same algorithm as bcrypt, no native build on Render.
* **Why is the history "simulated"?** There is no real cricket data source for these fictional teams; I generated it with the same engine and I label it as simulated.
* **What would you do with more time?** Redis (G1), PWA offline scorecard, wicket notifications, CI tests against a real MongoDB.
* **What did AI help with?** See `AI_USAGE_LOG.md`. Be honest: AI wrote most of the first draft; you reviewed, ran and can explain it. Say what you checked yourself.

## Last 30 minutes before submitting

- [ ] Render service is "Live", UptimeRobot shows "Up".
- [ ] GitHub repo has no `.env` and no API keys (search the repo for `AIza` and for your Atlas password).
- [ ] README top has the live links. Add them now: Frontend URL, API URL, test accounts.
- [ ] You opened the site in a private window once, signed up, and it worked.
