import type { Env, NotificationPayload } from "./types.js";
export type { Env };

export { parseEmail } from "./core/parse-email.js";
export { getOrInitToken } from "./core/config.js";
export { runTriage } from "./core/triage.js";
export { invokeModel } from "./providers/cloudflare.js";
export { getSettings, saveSettings, dispatchNotifications, getNotificationTargets } from "./core/settings.js";

export declare const ConversationBufferDO: new (state: any, env: Env) => {
  fetch(request: Request): Promise<Response>;
  alarm(): Promise<void>;
};

export declare function sendPushoverAlert(env: Env, payload: Partial<NotificationPayload>): Promise<any>;

declare const worker: {
  fetch(request: Request, env: Env, ctx?: ExecutionContext): Promise<Response>;
  email(message: ForwardableEmailMessage, env: Env, ctx?: ExecutionContext): Promise<void>;
};

export default worker;
