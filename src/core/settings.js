export const DEFAULT_SETTINGS = {
  urgencyPrompt: `You are an executive priority triage assistant. Evaluate this incoming email to determine if the user needs an immediate mobile push notification.

INCOMING EMAIL:
- SENDER: {{sender}}
- SUBJECT: {{subject}}
- BODY: {{body}}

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
}`,
  aiProvider: "cloudflare",
  aiModels: "cloudflare/auto,@cf/meta/llama-3.3-70b-instruct-fp8-fast,@cf/google/gemma-4-26b-a4b-it,@cf/meta/llama-3.1-8b-instruct",
  aiGatewayId: "email-triage",
  notificationTargets: []
};

export const getSettings = async (env) => {
  if (!env.SETTINGS_KV) return { ...DEFAULT_SETTINGS };

  const stored = await env.SETTINGS_KV.get("settings", "json");
  if (!stored) return { ...DEFAULT_SETTINGS };

  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    aiModels: stored.aiModels || DEFAULT_SETTINGS.aiModels,
    aiGatewayId: stored.aiGatewayId || DEFAULT_SETTINGS.aiGatewayId,
    notificationTargets: stored.notificationTargets || []
  };
};

export const saveSettings = async (env, settings) => {
  if (!env.SETTINGS_KV) throw new Error("SETTINGS_KV binding not configured");

  const toSave = {
    urgencyPrompt: settings.urgencyPrompt,
    aiProvider: settings.aiProvider,
    aiModels: settings.aiModels,
    aiGatewayId: settings.aiGatewayId,
    notificationTargets: settings.notificationTargets
  };

  await env.SETTINGS_KV.put("settings", JSON.stringify(toSave));
  return toSave;
};

export const getNotificationTargets = async (env) => {
  const settings = await getSettings(env);
  return settings.notificationTargets;
};

export const dispatchNotifications = async (env, payload) => {
  const targets = await getNotificationTargets(env);
  if (!targets || targets.length === 0) {
    console.log("No notification targets configured");
    return;
  }

  const { sendNtfy, sendPushover, sendTelegram, sendBark, sendGotify, sendPushbullet, sendDiscord, sendSlack, sendWebhook } = await import("../notifiers/index.js");

  const results = await Promise.allSettled(
    targets.map(async (target) => {
      const { type, ...config } = target;
      switch (type) {
        case "ntfy":
          return sendNtfy(config, payload);
        case "pushover":
          return sendPushover(config, payload);
        case "telegram":
          return sendTelegram(config, payload);
        case "bark":
          return sendBark(config, payload);
        case "gotify":
          return sendGotify(config, payload);
        case "pushbullet":
          return sendPushbullet(config, payload);
        case "discord":
          return sendDiscord(config, payload);
        case "slack":
          return sendSlack(config, payload);
        case "webhook":
          return sendWebhook(config, payload);
        default:
          throw new Error(`Unknown notification type: ${type}`);
      }
    })
  );

  results.forEach((result, i) => {
    if (result.status === "rejected") {
      console.error(`Notification target ${i} failed:`, result.reason);
    }
  });
};