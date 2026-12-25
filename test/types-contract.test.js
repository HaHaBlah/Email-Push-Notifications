import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { getErrorMessage, getErrorStatusCode, isAlertedError } from "../src/core/errors.js";

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const srcDir = path.join(repoRoot, "src");

function listDeclarationFiles(dir) {
  const results = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      results.push(...listDeclarationFiles(fullPath));
    } else if (entry.name.endsWith(".d.ts")) {
      const rel = path.relative(srcDir, fullPath).replace(/\\/g, "/");
      if (rel !== "types.d.ts" && rel !== "node-modules.d.ts") {
        results.push(fullPath);
      }
    }
  }
  return results.sort();
}

function parseDtsValueExports(source) {
  const names = new Set();
  for (const match of source.matchAll(/^\s*export\s+declare\s+(?:const|let|var|function|class)\s+([A-Za-z0-9_$]+)/gm)) {
    if (match[1]) names.add(match[1]);
  }
  for (const match of source.matchAll(/^\s*export\s+\{([^}]+)\}/gm)) {
    const block = match[1] ?? "";
    for (const part of block.split(",")) {
      const trimmed = part.trim();
      if (!trimmed || /^type\s+/.test(trimmed)) continue;
      const pieces = trimmed.split(/\s+as\s+/);
      const exported = (pieces[1] ?? pieces[0] ?? "").trim();
      if (exported) names.add(exported);
    }
  }
  if (/^\s*export\s+default\b/m.test(source)) {
    names.add("default");
  }
  return Array.from(names).sort();
}

test("every sidecar .d.ts file matches its sibling .js runtime exports", async () => {
  const dtsFiles = listDeclarationFiles(srcDir);
  assert.ok(dtsFiles.length >= 10);

  for (const dtsPath of dtsFiles) {
    const jsPath = dtsPath.replace(/\.d\.ts$/, ".js");
    const rel = path.relative(repoRoot, dtsPath).replace(/\\/g, "/");
    assert.ok(existsSync(jsPath), `Missing sibling .js file for ${rel}`);
    const dtsExports = parseDtsValueExports(readFileSync(dtsPath, "utf8"));
    const mod = await import(pathToFileURL(jsPath).href);
    const jsExports = Object.keys(mod).sort();
    assert.deepEqual(dtsExports, jsExports, `Export mismatch between ${rel} and ${path.relative(repoRoot, jsPath).replace(/\\/g, "/")}`);
  }
});

test("src/types.d.ts avoids circular Env import and package.json export targets exist", () => {
  const typesSource = readFileSync(path.join(srcDir, "types.d.ts"), "utf8");
  assert.ok(!typesSource.includes('import type { Env } from "./worker"'));

  const pkg = JSON.parse(readFileSync(path.join(repoRoot, "package.json"), "utf8"));
  for (const [subpath, target] of Object.entries(pkg.exports || {})) {
    if (typeof target === "string") {
      assert.ok(existsSync(path.join(repoRoot, target)), `Missing export target for ${subpath}: ${target}`);
    } else if (target && typeof target === "object") {
      if ("types" in target && typeof target.types === "string") {
        assert.ok(existsSync(path.join(repoRoot, target.types)), `Missing types target for ${subpath}: ${target.types}`);
      }
      if ("default" in target && typeof target.default === "string") {
        assert.ok(existsSync(path.join(repoRoot, target.default)), `Missing default target for ${subpath}: ${target.default}`);
      }
    }
  }
});

test("tsconfig.json supports clean-checkout Deno check without generated worker types", () => {
  const tsconfig = JSON.parse(readFileSync(path.join(repoRoot, "tsconfig.json"), "utf8"));
  const types = tsconfig.compilerOptions?.types ?? [];
  const include = tsconfig.include ?? [];
  const lib = tsconfig.compilerOptions?.lib ?? [];
  assert.deepEqual(types, [], "types must stay empty so Deno and Node @types/* never load");
  assert.ok(!include.includes("worker-configuration.d.ts"), "generated worker-configuration.d.ts must load via the *.d.ts include glob");
  assert.ok(include.includes("*.d.ts"), "root *.d.ts glob should load worker-configuration.d.ts when generated");
  assert.ok(lib.includes("WebWorker"), "WebWorker lib should provide structuredClone without generated worker types");
});

test("error helpers normalize Error instances, plain objects, primitives, and nullish values", () => {
  assert.equal(getErrorMessage(new Error("boom")), "boom");
  assert.equal(getErrorMessage(new Error("")), "Error");
  assert.equal(getErrorMessage({ message: "obj error" }), "obj error");
  assert.equal(getErrorMessage({ message: 404 }), "404");
  assert.equal(getErrorMessage({ message: "" }), "[object Object]");
  assert.equal(getErrorMessage("raw failure"), "raw failure");
  assert.equal(getErrorMessage(null), "null");
  assert.equal(getErrorMessage(undefined), "undefined");
  assert.equal(getErrorMessage(Object.create(null)), "[object Object]");
  assert.equal(getErrorMessage({ message: Object.create(null) }), "[object Object]");

  assert.equal(getErrorStatusCode({ statusCode: 413 }), 413);
  assert.equal(getErrorStatusCode({ statusCode: "422" }), 422);
  assert.equal(getErrorStatusCode({ statusCode: 99 }, 500), 500);
  assert.equal(getErrorStatusCode({ statusCode: 600 }, 500), 500);
  assert.equal(getErrorStatusCode({ statusCode: 400.5 }), 400);
  assert.equal(getErrorStatusCode(null, 502), 502);
  assert.equal(getErrorStatusCode("err"), 400);

  assert.equal(isAlertedError({ alerted: true }), true);
  assert.equal(isAlertedError({ alerted: false }), false);
  assert.equal(isAlertedError({}), false);
  assert.equal(isAlertedError(null), false);
  assert.equal(isAlertedError("err"), false);
});
