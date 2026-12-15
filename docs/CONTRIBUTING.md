# Contributing to `outlook-email-pushover`

Thank you for helping improve `outlook-email-pushover`! Please follow these GitHub workflow, code quality, testing, and documentation guidelines when contributing.

---

## 1. GitHub Workflow & Pull Requests

1. **Fork & branch from `main`:**
   - Fork the repository on GitHub and clone your fork locally.
   - Create a focused branch off `main` (for example, `feat/signal-notifier`, `fix/mime-charset-decode`, or `docs/update-api-ref`).
2. **Keep changes scoped:**
   - Keep each Pull Request focused on a single feature, bug fix, or documentation improvement.
   - Do not mix unrelated refactors or formatting churn into feature/fix PRs.
3. **Commit messages:**
   - Use clear, imperative commit summaries (e.g., `Add Mattermost webhook notifier`, `Fix quiet-hours overnight wraparound`).
4. **Pull Request requirements:**
   - Describe **what** changed, **why** it is needed, and **how** it was verified.
   - Ensure `npm run check` passes locally with zero errors before opening or updating a PR.
   - All PRs and pushes trigger the GitHub Actions CI workflow ([`.github/workflows/ci.yml`](../.github/workflows/ci.yml)), which runs `npm ci` and `npm run check` on Node.js 22. PRs must pass CI cleanly.
5. **Review etiquette:**
   - Keep discussions constructive and concise.
   - Respond to review feedback with focused follow-up commits or clear explanations.

---

## 2. Local Development Setup

```bash
npm install
npm run check
```

Useful scripts from [`package.json`](../package.json):
- `npm run check` — runs ESLint (`npm run lint`), TypeScript declaration checks (`npm run typecheck`), and unit tests (`npm test`). **Run this after every change.**
- `npm run dev` — starts the local Wrangler development server at `http://localhost:8787`.
- `npm test` — runs `node --test` across `test/*.test.js`.
- `npm run lint` — runs ESLint (`eslint .`).
- `npm run typecheck` — runs `wrangler types && tsc --noEmit`.

---

## 3. Coding Standards & Hard Rules

### Style & ESLint ([`eslint.config.js`](../eslint.config.js))
- **Module format:** Native ES Modules (`"type": "module"`).
- **Comments:**
  - **No comments** (`local/no-comments: error`) — all `//` and `/* ... */` comments are disallowed in JS source and test files to keep code concise and improve AI performance. Write self-explanatory identifiers and small functions instead.
- **Unused variables:** Prefix intentionally unused parameters or bindings with `_` (`argsIgnorePattern: "^_"`).
- **File size guideline:** Keep modules focused on a single responsibility (~150–250 lines). ESLint emits a `max-lines` warning above 250 non-blank lines. Do not awkwardly split cohesive templates or test suites solely to satisfy the line count, but split distinct domain concerns cleanly.

### Architecture & Domain Boundaries
- **Keep core platform-agnostic:** Files under `src/core/`, `src/providers/`, `src/notifiers/`, `src/routes/`, and `src/app.js` must avoid Cloudflare-only globals so both `src/worker.js` and `src/server.js` continue to work identically.
- **Domain layout:**
  - Core logic → `src/core/`
  - AI providers → `src/providers/`
  - Push channels → `src/notifiers/`
  - HTTP route handlers → `src/routes/`
  - Settings UI assets → `src/ui/`
- **Minimal UI while backend is in progress:** UI work is intentionally deferred while the backend is still incomplete and undergoing testing. Keep `/settings` as a minimal single-page interface (no top nav bar or UI bloat) solely to enable backend testing until dedicated UI work begins.

---

## 4. Testing Rules

- Add or update unit tests in the matching domain file under `test/` (`parse-email.test.js`, `rules.test.js`, `settings.test.js`, `triage.test.js`, `providers.test.js`, `notifiers.test.js`, `routes.test.js`, `worker.test.js`).
- **Mock all external I/O:** Tests must run offline using synthetic emails, `createMemoryStore()`, and mocked `fetch` or `env.AI` bindings only. Never make live network calls in tests.
- Do not relax or skip assertions to make failing checks pass.

---

## 5. Documentation Requirements

- Update [`docs/ARCHITECTURE.md`](./ARCHITECTURE.md) whenever you add, move, or modify modules, bindings, routes, providers, notifiers, storage behavior, or triage pipeline logic.
- Update [`docs/API.md`](./API.md) when HTTP endpoints, auth behavior, or request/response schemas change.
- Update [`README.md`](../README.md) and/or [`docs/DEPLOYMENT.md`](./DEPLOYMENT.md) if setup, environment variables, or deployment behavior changes.

---

## 6. Security & Secrets Hygiene

- **Never commit secrets or local config:** `.dev.vars` and `.env*` files are ignored/protected—never commit real `ADMIN_TOKEN`, `INGEST_TOKEN`, Pushover keys, Telegram bot tokens, or AI provider API keys.
- **Issues & bug reports:** Sanitize logs and sample payloads before posting. Use synthetic addresses and dummy tokens (`example.com`, `test-token`) when opening issues or PRs.
- **Vulnerability reports:** Do not post live exploits or leaked credentials in public issues; contact the repository maintainers privately through GitHub if you discover a security issue.
