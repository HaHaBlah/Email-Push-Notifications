export interface StateStore {
  getJson: (key: string) => Promise<any>;
  putJson: (key: string, value: any, options?: { expirationTtl?: number }) => Promise<void>;
  getText: (key: string) => Promise<string | null>;
  putText: (key: string, value: string, options?: { expirationTtl?: number }) => Promise<void>;
  delete: (key: string) => Promise<void>;
  close?: () => void;
}

export interface SqlDatabaseLike {
  prepare?: (sql: string) => {
    bind?: (...params: any[]) => any;
    run?: (...params: any[]) => any;
    get?: (...params: any[]) => any;
    first?: (...params: any[]) => any;
    all?: (...params: any[]) => any;
  };
  exec?: (sql: string) => any;
  execute?: (sql: string, params?: any[]) => any;
  query?: (sql: string, params?: any[]) => any;
}

export interface QuietHoursConfig {
  enabled: boolean;
  start: string;
  end: string;
  timezoneOffsetMinutes: number;
  allowPriorityRules: boolean;
}

export interface TriageRules {
  alwaysUrgentSenders: string[];
  neverUrgentSenders: string[];
  alwaysUrgentConversations: string[];
  ignoreConversations: string[];
  urgentKeywords: string[];
  ignoreKeywords: string[];
  quietHours: QuietHoursConfig;
}

export interface CascadeConfig {
  enabled: boolean;
  lowThreshold: number;
  highThreshold: number;
  escalateCategories: string[];
  decisionProvider: string;
  decisionModel: string;
}

export interface NotificationTarget {
  id?: string;
  type: string;
  enabled?: boolean;
  accountTypes?: string[];
  categories?: string[];
  token?: string;
  appToken?: string;
  user?: string;
  userKey?: string;
  sound?: string;
  priority?: number | string;
  device?: string;
  url?: string;
  urlTitle?: string;
  retry?: number | string;
  expire?: number | string;
  [key: string]: any;
}

export interface NotificationPayload {
  title: string;
  message: string;
  sound?: string;
  priority?: number;
  accountType?: string;
  reason?: string;
  summary?: string;
  sender?: string;
  to?: string;
  subject?: string;
  body?: string;
  date?: string;
  summarized?: boolean;
  includeReason?: boolean;
  includeAccountType?: boolean;
  categoryId?: string | null;
  triagePriority?: number;
  groupKey?: string;
  conversationId?: string;
  sourceKind?: string;
}

export interface NotificationDispatchItem {
  id: string;
  type: string;
  status: "sent" | "failed";
  error?: string;
}

export interface DispatchResult {
  total: number;
  sent: number;
  failed: number;
  skipped: number;
  results: NotificationDispatchItem[];
}

export interface ParsedEmail {
  from: string;
  to: string;
  replyTo: string;
  subject: string;
  body: string;
  date: string;
  messageId: string;
}

export interface RuleMatchResult {
  rule: string;
  pattern: string;
}

export interface TriageSettings {
  urgencyPrompt: string;
  aiProvider: string;
  aiModels: string;
  aiGatewayId: string;
  aiBaseUrl: string;
  aiApiKey: string;
  aiTemperature: number;
  sensitivity: string;
  maxBodyLength: number;
  notifyOnError: boolean;
  summarize: boolean;
  includeReason: boolean;
  includeAccountType: boolean;
  defaultPriority: number;
  defaultSound: string;
  promptProfile: PromptProfile | null;
  preferPromptProfile?: boolean;
  cascade: CascadeConfig;
  rules: TriageRules;
  notificationTargets: NotificationTarget[];
  [key: string]: any;
}

export interface RuntimeEnv extends Partial<Cloudflare.Env> {
  SETTINGS_KV?: KVNamespace;
  AI?: Ai;
  SETTINGS_STORE?: StateStore;
  SETTINGS_DB?: SqlDatabaseLike;
  UPSTASH_REDIS_REST_URL?: string;
  UPSTASH_REDIS_REST_TOKEN?: string;
  UPSTASH_REDIS_PREFIX?: string;
  ADMIN_TOKEN?: string;
  INGEST_TOKEN?: string;
  PUSHOVER_APP_TOKEN?: string;
  PUSHOVER_USER_KEY?: string;
  AI_PROVIDER?: string;
  AI_MODELS?: string;
  AI_GATEWAY_ID?: string;
  MAX_INBOUND_BYTES?: string | number;
  AUTH_PROVIDER?: AuthProvider;
  SECRET_VAULT?: SecretVault;
  SECRET_VAULT_KEY?: string;
  DEDUPE_STORE?: DedupeStore;
  CONVERSATION_BUFFER?: ConversationBuffer | null;
  CONVERSATION_BUFFER_DO?: DurableObjectNamespace;
  BUFFER_CONFIG?: Record<string, unknown>;
}

export type Env = RuntimeEnv;

export interface TenantContext {
  orgId: string;
  userId: string;
  accountId: string;
}

export interface SenderIdentity {
  id: string;
  handle: string;
  displayName: string;
  address: string;
}

export interface MessageEnvelope {
  id?: string;
  messageId?: string;
  source?: {
    kind: "email" | "chat" | "event" | "notification";
    provider: string;
  };
  accountId?: string;
  conversation?: {
    id: string;
    type: "email" | "dm" | "group" | "channel" | "broadcast";
    name?: string;
  };
  threadId?: string;
  inReplyTo?: string;
  sender?: SenderIdentity | string;
  from?: string;
  to?: string;
  cc?: string;
  replyTo?: string;
  subject?: string;
  headers?: Record<string, unknown>;
  date?: string;
  labels?: string[];
  bodyText?: string;
  body?: string;
  bodyHtml?: string;
  quotedMessage?: { sender?: string; text: string; messageId?: string } | null;
  attachmentsMeta?: Array<{ name: string; mimeType: string; durationSec?: number; sizeBytes?: number }>;
  signals?: {
    isDirectMessage?: boolean;
    mentionsMe?: boolean;
    isReplyToMe?: boolean;
    isSystemEvent?: boolean;
    attachmentTypes?: string[];
  };
  batchMode?: "immediate" | "buffered";
  tenant?: Partial<TenantContext> | string;
}

export interface EnvelopeBatch {
  kind: "batch";
  key?: string;
  tenant?: TenantContext;
  accountId?: string;
  source?: { kind: "email" | "chat" | "event" | "notification"; provider: string };
  conversation?: { id: string; type: "email" | "dm" | "group" | "channel" | "broadcast"; name?: string };
  messages: MessageEnvelope[];
  contextMessages?: MessageEnvelope[];
  reason?: string;
  flushedAt?: string;
}

export interface PromptCategory {
  id: string;
  label: string;
  priority: number;
  notify: "always" | "if_urgent" | "never";
  enabled?: boolean;
  quietHoursOverride?: boolean;
  promptGuidance: string;
  targetFilter?: {
    targetIds?: string[];
    sound?: string;
    priority?: number;
    accountTypes?: string[];
  } | null;
}

export interface PromptProfile {
  id?: string;
  name?: string;
  categories: PromptCategory[];
}

export interface DedupeScope {
  tenant?: TenantContext | Partial<TenantContext> | string;
  accountId?: string;
  messageId: string;
}

export interface DedupeStore {
  has: (scope: DedupeScope | string) => Promise<boolean>;
  mark: (scope: DedupeScope | string, ttlMs?: number) => Promise<void>;
  checkAndMark: (scope: DedupeScope | string, ttlMs?: number) => Promise<boolean>;
  delete: (scope: DedupeScope | string) => Promise<void>;
}

export interface SyncCursorScope {
  tenant?: TenantContext | Partial<TenantContext> | string;
  provider?: string;
  accountId?: string;
}

export interface SyncCursorStore {
  getCursor: (scope: SyncCursorScope | string) => Promise<Record<string, any> | null>;
  setCursor: (scope: SyncCursorScope | string, cursor: Record<string, any>) => Promise<Record<string, any>>;
  deleteCursor: (scope: SyncCursorScope | string) => Promise<void>;
}

export interface ConversationBuffer {
  ingest: (envelope: MessageEnvelope, options?: Record<string, any>) => Promise<any>;
  flush: (key: string, options?: { reason?: string }) => Promise<any>;
  flushDue: (atMs?: number) => Promise<any[]>;
  flushAll: (reason?: string) => Promise<any[]>;
  shouldSuppressAlert: (key: string, priority?: number, atMs?: number) => {
    suppressed: boolean;
    escalated: boolean;
    lastAlertedAt: number | null;
    lastAlertPriority: number | null;
  };
  recordAlert: (key: string, priority?: number, atMs?: number) => void;
  getState: (key: string) => any;
  clear: (key: string) => void;
  dispose: () => void;
}

export interface LifecycleHooks {
  beforeRules?: (ctx: Record<string, any>, input: MessageEnvelope | EnvelopeBatch) => any;
  beforeModel?: (ctx: Record<string, any>, input: MessageEnvelope | EnvelopeBatch, prompt: string) => any;
  afterTriage?: (ctx: Record<string, any>, input: MessageEnvelope | EnvelopeBatch, result: TriageResult) => any;
  beforeNotify?: (ctx: Record<string, any>, input: MessageEnvelope | EnvelopeBatch, result: TriageResult, targets: NotificationTarget[] | undefined, payload?: NotificationPayload) => any;
  onError?: (ctx: Record<string, any>, input: MessageEnvelope | EnvelopeBatch, err: unknown) => any;
}

export interface RunTriageOptions {
  dryRun?: boolean;
  settings?: Partial<TriageSettings>;
  to?: string;
  date?: string;
  messageId?: string;
  now?: Date;
  tenant?: Partial<TenantContext> | string;
  hooks?: LifecycleHooks | LifecycleHooks[];
  dedupeStore?: DedupeStore;
  conversationBuffer?: ConversationBuffer;
  cooldownTracker?: Pick<ConversationBuffer, "shouldSuppressAlert" | "recordAlert">;
  decisionInvoker?: (env: Env, model: string, prompt: string, options?: Record<string, any>) => Promise<any>;
  invokeModel?: (env: Env, model: string, prompt: string) => Promise<any>;
  dispatchNotifications?: (env: Env, payload: NotificationPayload, options?: { tenant?: TenantContext; targets?: NotificationTarget[] }) => Promise<DispatchResult>;
}

export interface TriageResult {
  is_urgent: boolean;
  account_type: "PERSONAL" | "WORK" | "AUTOMATED" | "OTHER";
  reason: string;
  summary: string;
  priority: number;
  category_id: string | null;
  confidence: number | null;
  _meta: {
    model: string;
    provider: string;
    source: "ai" | "rule" | "hook" | "dedupe" | "decision";
    matchedRule: RuleMatchResult | null;
    suppressedByQuietHours: boolean;
    suppressedByCooldown: boolean;
    deduplicated: boolean;
    quietHoursOverride: boolean;
    categoryId: string | null;
    priority: number;
    dispatched: boolean;
    summarized: boolean;
    fallbackAttempts: number;
    durationMs: number;
    tenant: TenantContext;
    cascade?: {
      stage: "decision" | "llm";
      escalated: boolean;
      decisionScore: number | null;
      decisionLabel: string | null;
      escalationReason?: string | null;
    };
    dispatch?: DispatchResult;
  };
}

export interface SecretVaultScope {
  tenant?: TenantContext | Partial<TenantContext> | string;
  provider?: string;
  accountId?: string;
  name?: string;
}

export interface SecretVault {
  setSecret: (scope: SecretVaultScope | string, value: any) => Promise<void>;
  getSecret: (scope: SecretVaultScope | string) => Promise<any>;
  deleteSecret: (scope: SecretVaultScope | string) => Promise<void>;
  hasSecret: (scope: SecretVaultScope | string) => Promise<boolean>;
  rotateMasterKey?: (scopes: Array<SecretVaultScope | string> | SecretVaultScope | string, newMasterKey: string) => Promise<boolean>;
}

export interface MessageSource {
  id: string;
  kind: "email" | "chat" | "event" | "notification";
  readOnly?: boolean;
  start?: (handler: (envelope: MessageEnvelope, meta?: Record<string, any>) => any) => Promise<any>;
  stop?: () => Promise<void>;
}

export interface DecisionModelOutput {
  label: string;
  score: number;
  scoresByCategory?: Record<string, number>;
}

export interface OrgPolicy {
  orgDefaults?: Partial<TriageSettings>;
  orgLockedPolicies?: Partial<TriageSettings>;
}

export interface AuthResult {
  authenticated: boolean;
  status: number;
  error?: string;
  tenant?: Partial<TenantContext> | string;
  principal?: { id: string; roles: string[] };
  token?: string;
  tokenSource?: string | null;
  isCapabilityToken?: boolean;
}

export interface AuthProvider {
  id: string;
  authenticate: (request: Request, env: Env, options?: Record<string, any>) => Promise<AuthResult>;
}

export interface ConfigModule {
  getExistingToken: (env: Env, key: string) => Promise<string | null>;
  isSetupPending: (env: Env) => Promise<boolean>;
  setInitialToken: (env: Env, key: string, value?: string) => Promise<string>;
  getOrInitToken: (env: Env, key: string) => Promise<string | null>;
  rotateToken: (env: Env, key: string) => Promise<string>;
  getConfiguredModels: (env: Env, settings?: Partial<TriageSettings> | null) => string[];
  parseModelList: (value: unknown) => string[];
  getTriageSchema: (summarize?: boolean, options?: { categorized?: boolean }) => Record<string, any>;
}

export interface ParseEmailModule {
  parseEmail: (rawEmail: string | Record<string, any>, options?: { maxBodyLength?: number }) => Promise<ParsedEmail>;
}

export interface CloudflareProviderModule {
  invokeModel: (env: Env, model: string, prompt: string, options?: Record<string, any>) => Promise<any>;
}

export interface PushoverNotifierModule {
  sendPushover: (target: NotificationTarget, payload: Partial<NotificationPayload>) => Promise<any>;
}
