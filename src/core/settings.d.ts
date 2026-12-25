import type {
  CascadeConfig,
  DispatchResult,
  Env,
  NotificationPayload,
  NotificationTarget,
  QuietHoursConfig,
  TenantContext,
  TriageRules,
  TriageSettings
} from "../types.js";

export declare const DEFAULT_RULES: TriageRules;
export declare const DEFAULT_SETTINGS: TriageSettings;
export declare function getSettings(env: Env, tenant?: Partial<TenantContext> | string): Promise<TriageSettings>;
export declare function saveSettings(
  env: Env,
  incoming: Partial<Omit<TriageSettings, "rules" | "cascade">> & {
    rules?: Partial<Omit<TriageRules, "quietHours">> & { quietHours?: Partial<QuietHoursConfig> };
    cascade?: Partial<CascadeConfig>;
  },
  tenant?: Partial<TenantContext> | string
): Promise<TriageSettings>;
export declare function resetSettings(env: Env, options?: { keepTargets?: boolean; tenant?: Partial<TenantContext> | string }): Promise<TriageSettings>;
export declare function getNotificationTargets(env: Env, tenant?: Partial<TenantContext> | string): Promise<NotificationTarget[]>;
export declare function dispatchNotifications(
  env: Env,
  payload: NotificationPayload,
  options?: { tenant?: Partial<TenantContext> | string; targets?: NotificationTarget[] }
): Promise<DispatchResult>;
