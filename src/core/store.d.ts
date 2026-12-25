import type { Env, SqlDatabaseLike, StateStore } from "../types.js";

export declare function createKvStore(kv: KVNamespace): StateStore;
export declare function createMemoryStore(initial?: Record<string, any>): StateStore;
export declare function createUpstashStore(options?: {
  url?: string;
  token?: string;
  prefix?: string;
  fetch?: typeof fetch;
}): StateStore;
export declare function createSqlStore(db: SqlDatabaseLike, options?: {
  tableName?: string;
  dialect?: "sqlite" | "postgres";
  now?: () => number;
}): StateStore;
export declare function resolveStore(env?: Env | null): StateStore | null;
