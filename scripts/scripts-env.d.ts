declare const process: {
  env: Record<string, string | undefined>;
  argv: string[];
  execPath: string;
  platform: string;
  exitCode?: number;
  exit(code?: number): never;
  on(event: string, listener: (...args: any[]) => void): any;
  stdout: { write(chunk: string): boolean };
  stderr: { write(chunk: string): boolean };
};

interface ImportMeta {
  url: string;
}

declare module "node:child_process" {
  export function spawn(command: string, args: string[], options?: any): any;
}

declare module "node:crypto" {
  export function randomBytes(size: number): { toString(encoding: string): string };
}

declare module "node:fs" {
  export function existsSync(path: string): boolean;
  export function mkdirSync(path: string, options?: { recursive?: boolean }): void;
  export function readFileSync(path: string, encoding: string): string;
  export function realpathSync(path: string): string;
  export function rmSync(path: string, options?: { force?: boolean }): void;
}

declare module "node:os" {
  export function tmpdir(): string;
}

declare module "node:path" {
  export function join(...paths: string[]): string;
  export function basename(p: string): string;
  export function resolve(...paths: string[]): string;
  export function dirname(p: string): string;
  const pathDefault: {
    join(...paths: string[]): string;
    basename(p: string): string;
    resolve(...paths: string[]): string;
    dirname(p: string): string;
  };
  export default pathDefault;
}

declare module "node:sqlite" {
  export class DatabaseSync {
    constructor(path: string);
    prepare(sql: string): {
      run(...params: any[]): any;
      get(...params: any[]): any;
      all(...params: any[]): any[];
    };
    exec(sql: string): void;
    close(): void;
  }
}

declare module "node:url" {
  export function fileURLToPath(url: string | URL): string;
}
