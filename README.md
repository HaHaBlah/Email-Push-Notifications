# outlook-email-pushover

AI email triage on Cloudflare. Cloudflare Email Routing delivers mail to a Worker,
Workers AI classifies it, and only urgent mail is pushed to Pushover.

## How it works

1. Email Routing forwards mail to the Worker's `email` handler.
2. The Worker extracts sender, subject and body, then asks Workers AI whether the
   mail is urgent (with model fallback if one model fails).
3. Urgent mail triggers a Pushover notification. Non-urgent mail does nothing.
4. If triage fails entirely, a failure alert is pushed instead.

HTTP requests to the Worker return the plain text
`Email triage worker is active.` There is no public `/test` route: any visitor
could have triggered model calls and push notifications, so it was removed.
Per-step tests for the pipeline arrive with the Phase 2 settings page (see
`PLAN.md`).

## Setup

1. `npm install`
2. Deploy: `npm run deploy`
3. Set secrets:
   - `npx wrangler secret put PUSHOVER_APP_TOKEN`
   - `npx wrangler secret put PUSHOVER_USER_KEY`
4. In the Cloudflare dashboard, enable Email Routing on your domain and route
   mail to this Worker.

Optional variables (set in `wrangler.jsonc` or `wrangler secret put`):

- `AI_MODELS`: comma-separated Workers AI models to try in order.
- `AI_GATEWAY_ID`: AI Gateway id for logging and caching.

## Local development

1. Copy `.dev.vars.example` to `.dev.vars` and fill in your Pushover values.
2. `npm run dev`, then send a made-up test email through the configured route.
3. `npm run tail` shows live logs.

## Commands

- `npm test` — unit tests, all must pass.
- `npm run dev` — local Worker at http://localhost:8787.
- `npm run deploy` — deploy to Cloudflare.
- `npm run tail` — live production logs.

## Notes

- Test only with made-up email addresses.
- `PLAN.md` holds the roadmap and design decisions.
