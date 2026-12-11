# Project: outlook-email-pushover

AI email triage on Cloudflare. Email Routing delivers mail to a Worker, Workers AI
classifies it, and only urgent mail is pushed to Pushover.

## Current state
- One stateless Worker (`src/worker.js`) with `fetch` and `email` handlers.
- Config in `wrangler.jsonc`. No KV, D1, R2, Queues or Durable Objects.
- Goal: a project anyone can deploy with minimal clicks.
- `PLAN.md` holds the requirements, design and phases. Read it before starting.

## Commands
- `npm install`
- `npm test` (run after every change; all must pass)
- `npm run dev` (serves http://localhost:8787)
- `npm run tail` (live logs)

## How to work
- One small task at a time. State the plan before editing.
- Do not add features, dependencies or Cloudflare resources unless PLAN.md asks.
- Check current Cloudflare docs before relying on a limit, binding or API.
- Every pipeline step must stay testable by the user (see "Step tests" in `PLAN.md`).
- Keep `README.md` accurate when behaviour or setup changes.
- Say what you tested and what you could not test.

## Hard rules
- No code comments, ever: none in source, tests, config or workflow files, including JSDoc and TODOs.
  Remove any you find in lines you edit. Explain in names, tests or `README.md` instead.
- Never read or print `.dev.vars` or any secret.
- Never deploy, delete, change secrets or push. The owner does those.
- Test with made-up emails only, never real mail.

## Antigravity helper
For architecture plans, code review, or a bug you have failed to fix twice, run:
`agy --mode plan -p "<task, relevant file paths, error output>"`
Treat the answer as advice. Never add `--dangerously-skip-permissions`.
