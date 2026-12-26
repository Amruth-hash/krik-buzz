# AI usage log

Edit this file so it reflects what you personally did and reviewed before submitting.

## Tools

| Tool | Used for |
|---|---|
| Claude (Anthropic) | Generated the project scaffold, backend, frontend, tests and documentation from the challenge brief, phase by phase |
| Google Gemini API (runtime) | Product feature: per-ball commentary, "Ask the Match" intent routing and phrasing, chat moderation |

## Development log

| Step | What the AI produced | What was checked |
|---|---|---|
| Architecture | Folder structure, ball pipeline, reconnection protocol, data model | Compared against every requirement in the brief |
| Simulator and scoreboard | Pure state machine and scoreboard maths | 35 automated tests, including full-match invariants (contiguous seq, <= 20 overs, <= 10 wickets) |
| WebSocket catch-up | Native `ws` hub, `since` replay, per-socket buffering, ring buffer, de-duplication | Tests for replay order, offline recovery, a live ball during catch-up, 50 clients within 1 s |
| Scorecard + G2 summary | Dismissal text, fall of wickets, bowling, runs-per-over chart; innings summary with grounded highlights | Unit and API tests; screenshots of desktop and mobile layouts |
| API and roles | Auth, predictions, chat, ask, admin routes | Tests for 401/403/409/422/429 behaviour |
| Frontend | React pages, components, styles | Production build; checked in headless Chrome on desktop and phone sizes. **Please also check on a real phone** |
| Docs | README, ARCHITECTURE, this log | Cross-checked against the code |

* League extension (history, schedule, standings, new pages): written by the AI assistant, 12 new tests, checked in headless Chrome.
  The simulated history is generated with the project's own match engine, not by an AI model.

## Runtime AI: guardrails

* Commentary prompts contain only the ball's own fields, and output with unseen numbers is discarded.
* Ask the Match never lets the model compute statistics; answers are accepted only if their numbers appear in database results.
* Moderation and commentary have timeouts and fallbacks, and never block the ball feed.

## Not verified by the AI in its sandbox

* Behaviour against a real MongoDB server (no database was reachable there). Run `npm run smoke`.
* Live Gemini responses (no API key). Fallbacks were tested; AI paths need your key.
* Deployment to Vercel, Render and Atlas.
