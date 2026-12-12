import type { Env, ConfigModule } from "../types";

export declare const TRIAGE_SCHEMA: {
  type: "object";
  properties: {
    is_urgent: { type: "boolean"; description: string };
    account_type: { type: "string"; enum: string[]; description: string };
    reason: { type: "string"; description: string };
    summary: { type: "string"; description: string };
  };
  required: string[];
  additionalProperties: boolean;
};

export declare const getOrInitToken: ConfigModule["getOrInitToken"];
export declare const getConfiguredModels: ConfigModule["getConfiguredModels"];
