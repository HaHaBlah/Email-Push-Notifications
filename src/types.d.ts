import type { Env } from "./worker";

export interface RunTriageOptions {
  dryRun?: boolean;
  invokeModel: (env: Env, model: string, prompt: string) => Promise<any>;
  dispatchNotifications?: (env: Env, payload: {
    title: string;
    message: string;
    sound: string;
    priority: number;
  }) => Promise<any>;
}

export interface TriageResult {
  is_urgent: boolean;
  account_type: "PERSONAL" | "WORK" | "AUTOMATED" | "OTHER";
  reason: string;
  summary: string;
  _meta: {
    model: string;
  };
}

export interface ConfigModule {
  getOrInitToken: (env: Env, key: string) => Promise<string>;
  getConfiguredModels: (env: Env) => string[];
}

export interface ParseEmailModule {
  parseEmail: (rawEmail: string) => Promise<{
    from?: string;
    subject?: string;
    body?: string;
  }>;
}

export interface CloudflareProviderModule {
  invokeModel: (env: Env, model: string, prompt: string) => Promise<any>;
}

export interface PushoverNotifierModule {
  sendPushover: (env: Env, payload: {
    title: string;
    message: string;
    sound: string;
    priority: number;
  }) => Promise<any>;
}
