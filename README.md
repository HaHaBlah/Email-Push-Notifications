# outlook-email-pushover

AI email triage on Cloudflare Workers. Inbound email is parsed, evaluated against user rules by an LLM or decision model, and urgent mail triggers mobile push notifications.

## How it works

1. Email Routing forwards mail to the Worker's `email` handler.
2. The Worker extracts sender, subject and body, then asks Workers AI whether the mail is urgent (with model fallback if one model fails).
3. Urgent mail triggers a push notification to configured targets (Pushover, ntfy, Telegram, Bark, Gotify, Pushbullet, Discord, Slack, or custom webhook).
4. Non-urgent mail does nothing.
5. If triage fails entirely, a failure alert is pushed instead.

## Quick Deploy

[![Deploy to Cloudflare Workers](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/yourusername/outlook-email-pushover)

## Setup

### Option A: Zero-domain (workers.dev subdomain) — no custom domain required

1. **Fork/clone this repo** and run `npm install`
2. **Deploy** to your `*.workers.dev` subdomain:
   ```bash
   npm run deploy
   ```
3. **Set secrets** (required):
   ```bash
   npx wrangler secret put PUSHOVER_APP_TOKEN
   npx wrangler secret put PUSHOVER_USER_KEY
   # Optional: ADMIN_TOKEN for settings UI access
   npx wrangler secret put ADMIN_TOKEN
   ```
4. **Configure Email Routing** in Cloudflare dashboard:
   - Go to **Email** → **Email Routing** → **Custom addresses**
   - Create a custom address (e.g., `triage@your-subdomain.workers.dev`)
   - Set destination to **Worker** → select this worker
   - Or use **Catch-all** → Worker for all mail on the subdomain

### Option B: Custom domain

1. Add your domain to Cloudflare and enable **Email Routing**
2. Create a custom address (e.g., `triage@yourdomain.com`)
3. Route to this Worker
4. Deploy as above

### Optional configuration (via `wrangler.jsonc` vars or secrets):

- `AI_MODELS`: Comma-separated Workers AI models to try in order (default: `cloudflare/auto,@cf/meta/llama-3.3-70b-instruct-fp8-fast,@cf/google/gemma-4-26b-a4b-it,@cf/meta/llama-3.1-8b-instruct`)
- `AI_GATEWAY_ID`: AI Gateway ID for logging and caching (default: `email-triage`)

## Settings UI

After deploying and setting `ADMIN_TOKEN`:

1. Visit `https://your-worker.your-subdomain.workers.dev/settings?token=YOUR_ADMIN_TOKEN`
2. Configure:
   - **Urgency prompt** — customize how the LLM classifies email
   - **AI provider & models** — choose Workers AI models
   - **Notification targets** — add Pushover, ntfy, Telegram, Bark, Gotify, Pushbullet, Discord, Slack, or webhook
3. Settings persist to Cloudflare KV automatically

## Pipeline verification (built-in test endpoints)

All test endpoints require `?token=ADMIN_TOKEN`:

| Endpoint | Method | Purpose |
|----------|--------|---------|
| `/test/inbound` | GET/POST | Simulate an inbound email through the full triage pipeline |
| `/test/ai` | POST | Dry-run AI classification only (no notifications) |
| `/test/notify/:targetId` | GET | Send a test notification to a specific target (e.g., `pushover`) |

Example:
```bash
curl "https://your-worker.workers.dev/test/inbound?token=YOUR_ADMIN_TOKEN"
curl -X POST "https://your-worker.workers.dev/test/ai?token=YOUR_ADMIN_TOKEN" -H "Content-Type: application/json" -d '{"sender":"boss@company.com","subject":"Urgent: Meeting in 5 min","body":"Please join immediately."}'
curl "https://your-worker.workers.dev/test/notify/pushover?token=YOUR_ADMIN_TOKEN"
```

## Local development

1. Copy `.dev.vars.example` to `.dev.vars` and fill in your Pushover values.
2. `npm run dev`, then send a made-up test email through the configured route.
3. `npm run tail` shows live logs.

## Commands

- `npm test` — unit tests, all must pass.
- `npm run dev` — local Worker at http://localhost:8787.
- `npm run deploy` — deploy to Cloudflare.
- `npm run tail` — live production logs.
- `npm run lint` — ESLint check.
- `npm run typecheck` — TypeScript type check.
- `npm run check` — run lint, typecheck, and tests.

## Notes

- Test only with made-up email addresses.
- `PLAN.md` holds the roadmap and design decisions.
- Web UI is intentionally minimal: single-page settings, no top nav bar, no bloat.