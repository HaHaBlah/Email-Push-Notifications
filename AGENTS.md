# Project: outlook-email-pushover

AI email triage on Cloudflare Workers. Inbound email is parsed, evaluated against user rules by an LLM or decision model, and urgent mail triggers mobile push notifications.

## Current state
- Entry point: `src/worker.js` (`fetch` + `email` handlers). Config: `wrangler.jsonc`.
- Read `PLAN.md` for architecture, requirements, and active phase tasks.

## Commands
- `npm install`
- `npm test` (run after every change; all tests must pass before moving on)
- `npm run dev` (serves http://localhost:8787)

## Autonomous execution workflow
- Work through an entire Phase from `PLAN.md` in a single session without stopping between tasks unless blocked by a missing requirement or denied permission.
- For each task in the active phase: write/update tests, implement the code, run `npm test`, and fix any failures immediately.
- Once all tasks in the phase pass `npm test`, update `PLAN.md` checkboxes and `README.md` if setup/behavior changed, create a local git commit (`git add -A && git commit -m "<phase summary>"`), and present a concise summary of changes and test results.

## Hard rules
- STRICTLY NO CODE COMMENTS: Do not write `//`, `/* */`, or JSDoc comments in any `.js` or `.ts` file. Keep code self-explanatory via clear function and variable names.
- Never read or print `.dev.vars`, `.env`, or any real secret.
- Never deploy, delete cloud resources, modify cloud secrets, or `git push`.
- Keep the web UI minimal: single-page settings, no top nav bar, no bloat.
- Test with synthetic emails and mocked `fetch`/AI bindings only.

## Antigravity helper
For architecture plans, code review, or a bug you have failed to fix twice, run:
`agy --mode plan -p "<task, relevant file paths, error output>"`
Treat the answer as advice. Never add `--dangerously-skip-permissions`.