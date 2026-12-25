import type { Env, StateStore } from "./types.js";

export declare function createFileStore(filePath: string): StateStore;

export declare function createNodeHandler(env?: Env): (req: any, res: any) => Promise<void>;

export declare function startNodeServer(options?: {
  port?: number;
  env?: Env;
  dataFile?: string;
}): Promise<any>;
