export * from "./crypto-utils.js";
export * from "./oauth.js";
export * from "./base.js";
export * from "./chat/telegram-mtproto.js";
export * from "./chat/slack.js";
export * from "./chat/discord.js";
export * from "./chat/whatsapp.js";
export * from "./chat/teams.js";
export * from "./chat/telegram-bot.js";
export * from "./chat/matrix.js";
export * from "./email/ms-graph.js";
export * from "./email/gmail.js";
export * from "./email/jmap.js";
export * from "./email/imap.js";
export * from "./events/ops-webhook.js";

export const CONNECTOR_CATALOG = [
  { id: "telegram_mtproto", kind: "chat", mode: "persistent", readOnly: true, label: "Telegram Personal Account (MTProto User API)" },
  { id: "ms_graph", kind: "email", mode: "oauth_webhook_delta", readOnly: true, label: "Microsoft Graph Mail" },
  { id: "gmail", kind: "email", mode: "oauth_pubsub_history", readOnly: true, label: "Gmail API" },
  { id: "jmap", kind: "email", mode: "push_changes", readOnly: true, label: "JMAP" },
  { id: "imap", kind: "email", mode: "persistent_idle", readOnly: true, label: "IMAP / IDLE" },
  { id: "slack", kind: "chat", mode: "webhook", readOnly: true, label: "Slack Events API" },
  { id: "discord", kind: "chat", mode: "gateway", readOnly: true, label: "Discord Bot API (Gateway)" },
  { id: "whatsapp_cloud", kind: "chat", mode: "webhook", readOnly: true, label: "WhatsApp Business Cloud API" },
  { id: "teams", kind: "chat", mode: "graph_webhook", readOnly: true, label: "Microsoft Teams" },
  { id: "telegram_bot", kind: "chat", mode: "webhook", readOnly: true, label: "Telegram Bot API" },
  { id: "matrix", kind: "chat", mode: "sync_or_appservice", readOnly: true, label: "Matrix (Client-Server / Appservice)" },
  { id: "ops_webhook", kind: "event", mode: "webhook", readOnly: true, label: "Ops & Generic Event Webhooks" }
];
