# Plan

## What this should do
The user receives an email, it is analysed for importance, and if it is important according to the user's rules, a push notification is sent to their phone.

## Who will use it
Anyone. General public.

## Must have
- 1-click deploy. Minimise the work the end user does.
- Two setup paths: 1-click, or customised.
- Choose AI model and provider (default: Cloudflare).
- Edit the rules for what counts as important.
- Choose push methods. Several at once, including two of the same (e.g. two Pushover accounts).
- At every step of the pipeline, users can test whether that step is working.

## Nice to have
- Self-hostable, with no Cloudflare account needed.
- Updates to the main repo reach other users' copies.

## Not doing
- No bloated interface: no top nav bar or extra details.

## Limits to accept (proposed)
- No domain needed by default: users sign up for CloudMailin, get a generated address and forward mail to it.
  Free plan: 10,000 emails a month, 512 KB per message, so mail with large attachments will not get through.
- Users with a Cloudflare domain can use Email Routing instead (customised setup).
- CloudMailin's free plan could change in future; no third party can promise an address forever. Keep receivers swappable.
- No shared domain run by the author: it would put everyone's mail through the author's account.
- Some work or school accounts block forwarding to outside addresses.
- "All push options" means: a few built in, a generic webhook for the rest, and one file per new method.
- The user's normal inbox stays the main copy.

## Design (proposed)
- `core`: rules, classification and notification. No Cloudflare-specific code, so self-hosting can reuse it.
- `classifiers`: Clef, Workers AI chat, any OpenAI-compatible API.
- `notifiers`: Pushover, ntfy, Telegram, Discord, webhook. Settings hold a list, so duplicates work.
- `receivers`: CloudMailin webhook (default), Cloudflare Email Routing.
- `settings page`: one page, no password. The first visit creates a secret link to bookmark. Stored in Workers KV (approved new resource).
- Defaults work without opening advanced settings.
- The first visit claims the settings page, so setup must be done right after deploying. Deleting the stored key in the Cloudflare dashboard resets it.
- Default notifier for new users: ntfy (free). Pushover needs a one-time purchase after its trial.
- The webhook address contains its own random token, shown on the settings page.
- Cloudflare Access is an optional extra; it must not block the webhook.

## Step tests (each shows pass or fail and a plain reason)
1. Forwarding: show any Gmail confirmation code, and when mail last arrived.
2. Receiving: accept a sample message sent to the webhook.
3. Reading: show the decoded sender, subject and text of a sample.
4. Deciding: run a sample through the model and rules, without notifying.
5. Notifying: send a test push to each target separately.
6. End to end: user sends a real email and sees each step's result.

## Phases
### 1. Fix what exists
- [ ] Add tests and CI
- [ ] Read replies from `response` or `choices[0].message.content`
- [ ] Protect or remove the public `/test` route
- [ ] Decode base64, quoted-printable and non-English subjects (`postal-mime` approved)
- [ ] Optional forwarding to a verified address
### 2. Make it configurable
- [ ] Split into core, classifiers and notifiers
- [ ] Multiple notification targets
- [ ] Editable rules
- [ ] Settings page with secret link
- [ ] CloudMailin receiver (try forwarding from Gmail and Outlook first)
- [ ] Step tests
### 3. Make it shareable
- [ ] Public repo and Deploy button; try it from a second account
- [ ] Setup guide for forwarding and email routing
- [ ] Opt-in update workflow
- [ ] Privacy note: which providers see email text
### 4. Later
- [ ] Self-hosted version (Docker, reads an existing mailbox)

## Decision models (Clef, Clairic)
- Clef: good fit for urgent yes/no and category. Returns probabilities, writes no text.
- Clairic: extraction model, in preview. Not needed at first.
- Reliability on this task is unproven. Before making Clef the default, compare it with the current model on at least 50 made-up or anonymised emails, including tricky ones. Count missed urgent mail separately from false alarms.

## Done means (proposed)
- A new user without a domain gets a first notification within 10 minutes.
- Tests pass on every push.

## Open questions
- Is CloudMailin seeing forwarded mail acceptable? (It must go in the privacy note.)
