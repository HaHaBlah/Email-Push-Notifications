import { TRIAGE_SCHEMA, getConfiguredModels } from "./config.js";

const isValidTriage = (obj) => obj !== null && obj !== undefined && typeof obj.is_urgent === "boolean" && typeof obj.account_type === "string" && typeof obj.reason === "string" && typeof obj.summary === "string";

const validAccountTypes = new Set(["PERSONAL", "WORK", "AUTOMATED", "OTHER"]);

const validateAndNormalizeTriage = (obj) => {
  if (!isValidTriage(obj)) throw new Error(`Output violated schema: ${JSON.stringify(obj)}`);
  if (!validAccountTypes.has(obj.account_type)) throw new Error(`Invalid account_type: ${obj.account_type}`);
  return obj;
};

export async function runTriage(sender, subject, body, env, { dryRun = false, invokeModel, dispatchNotifications } = {}) {
  const prompt = `You are an executive priority triage assistant. Evaluate this incoming email to determine if the user needs an immediate mobile push notification.

INCOMING EMAIL:
- SENDER: ${sender}
- SUBJECT: ${subject}
- BODY: ${body}

CRITICAL CLASSIFICATION RULES:
1. STRICT NEGATIVES (Always "is_urgent": false):
  - Promotional emails, automated newsletters, discounts, receipts, and order shipping notifications.
  - Standard calendar invitations, acceptances, and automatic reminders (UNLESS it explicitly mentions a last-minute same-day cancellation or reschedule).
  - Routine automated system notifications, summaries, or digests (e.g., Jira updates, social media pings, LinkedIn).
  - Social media pings include replies from sites like Reddit.

2. POSITIVE URGENCY TRIGGERS (Mark "is_urgent": true):
  - REPLIES: Any incoming email that is a direct response to a thread initiated by the user (look for "Re:", quoted previous threads, or direct conversational context).
  - HIGH-IMPACT / NON-ROUTINE: Out-of-the-ordinary events requiring attention (e.g., job/school offer or acceptance letters, formal contracts, regulatory notices, high-priority approvals, or direct personal/business requests requiring timely action).
  - BLOCKERS: Any person explicitly waiting on the user's action or response.

OUTPUT SPECIFICATION:
Return ONLY a valid, parseable JSON object (no markdown backticks) with these exact keys:
{
  "is_urgent": true,
  "account_type": "PERSONAL",
  "reason": "1-sentence specific reason why this was flagged as urgent or non-urgent.",
  "summary": "1-2 sentence concise summary detailing what the sender wants or what happened."
}`;

  const models = getConfiguredModels(env);
  let triage = null;
  let usedModel = null;
  const errors = [];

  for (const model of models) {
    try {
      const parsed = await invokeModel(env, model, prompt);
      const data = isValidTriage(parsed) ? parsed : null;
      if (!data) {
        const payload = parsed.response || (parsed.choices?.[0]?.message?.content && JSON.parse(parsed.choices[0].message.content));
        if (payload && isValidTriage(payload)) {
          triage = { is_urgent: payload.is_urgent, account_type: payload.account_type, reason: payload.reason, summary: payload.summary };
        } else {
          throw new Error(`Output violated schema: ${JSON.stringify(payload || parsed)}`);
        }
        if (!validAccountTypes.has(triage.account_type)) {
          throw new Error(`Invalid account_type: ${triage.account_type}`);
        }
      } else {
        if (!validAccountTypes.has(data.account_type)) {
          throw new Error(`Invalid account_type: ${data.account_type}`);
        }
        triage = data;
      }
      usedModel = model;
      break;
    } catch (err) {
      errors.push(`${model}: ${err.message}`);
    }
  }

  if (!triage) throw new Error(`All models failed. Details: ${errors.join(" | ")}`);

  if (triage.is_urgent && !dryRun && dispatchNotifications) {
    await dispatchNotifications(env, {
      title: subject.slice(0, 50),
      message: `${triage.summary}\n\nReason: ${triage.reason}`,
      sound: "siren",
      priority: 1
    });
  }

  return { ...triage, _meta: { model: usedModel } };
}