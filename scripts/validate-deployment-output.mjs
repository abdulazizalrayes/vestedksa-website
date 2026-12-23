import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const ROOT = process.cwd();
const OUTPUT_ROOT = path.join(ROOT, ".vercel", "output");
const STATIC_ROOT = path.join(OUTPUT_ROOT, "static");
const DUPLICATE_SUFFIX = /(?:^|\/)[^/]+ \d+\.[^/]+$/;

function walk(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const absolute = path.join(directory, entry.name);
    return entry.isDirectory() ? walk(absolute) : [absolute];
  });
}

function relativeToOutput(file) {
  return path.relative(OUTPUT_ROOT, file).split(path.sep).join("/");
}

assert.ok(fs.existsSync(OUTPUT_ROOT), "Vercel output is missing; run `vercel build --prod` first");
assert.ok(fs.existsSync(STATIC_ROOT), "Vercel static output is missing");

const middleware = JSON.parse(fs.readFileSync(path.join(OUTPUT_ROOT, "functions/middleware.func/.vc-config.json"), "utf8"));
assert.match(middleware.runtime, /^nodejs/, "Routing middleware must run on Node.js");

// The hosted Node.js launcher cannot require ESM from a compiled CommonJS handler.
const handler = path.join(OUTPUT_ROOT, "functions/middleware.func", middleware.handler);
execFileSync(process.execPath, ["--no-experimental-require-module", "-e", "require(process.argv[1])", handler]);

const outputFiles = walk(OUTPUT_ROOT).map(relativeToOutput);
for (const file of ["404.html", "favicon.ico", "assets/fonts/noto-sans-arabic.woff2", "assets/hero-800.webp", "assets/hero-1440.webp"]) {
  assert.ok(outputFiles.includes("static/" + file), file);
}
const duplicateFiles = outputFiles.filter((file) => DUPLICATE_SUFFIX.test(file));
assert.deepEqual(duplicateFiles, [], `deployment contains suffixed duplicate files:\n${duplicateFiles.join("\n")}`);

const forbiddenStaticFiles = outputFiles.filter((file) => (
  file.startsWith("static/.github/") ||
  file === "static/.nvmrc" ||
  file.startsWith("static/scripts/") ||
  file.startsWith("static/test/") ||
  file.startsWith("static/previews/") ||
  file.startsWith("static/node_modules/") ||
  file === "static/README.md" ||
  ["AGENTS.md", "CLAUDE.md", "ARCHITECTURE.json", "ARCHITECTURE.html"].includes(file.replace(/^static\//, "")) ||
  /(?:^|\/)\.env(?:\.|$)/.test(file) ||
  /\.(?:key|pem)$/.test(file)
));
assert.deepEqual(forbiddenStaticFiles, [], `deployment exposes internal or secret files:\n${forbiddenStaticFiles.join("\n")}`);

const canonicalDataFiles = fs.readdirSync(path.join(ROOT, "data"))
  .filter((file) => file.endsWith(".json") && !/ \d+\.json$/i.test(file))
  .map((file) => `static/data/${file}`);
for (const file of canonicalDataFiles) {
  assert.ok(outputFiles.includes(file), `deployment is missing ${file}`);
}

const manifest = JSON.parse(fs.readFileSync(path.join(ROOT, "markdown", "manifest.json"), "utf8"));
for (const entry of manifest.entries) {
  assert.ok(outputFiles.includes("static/" + entry.source.replace(/^\/+/, "")), entry.source);
  const sidecar = `static/${entry.sidecar.replace(/^\/+/, "")}`;
  assert.ok(outputFiles.includes(sidecar), `deployment is missing ${sidecar}`);
}

assert.ok(
  outputFiles.includes("static/.well-known/ai-catalog.json"),
  "deployment is missing the ARD catalog",
);

assert.ok(outputFiles.includes("functions/api/mcp.func/api/mcp.js"), "deployment is missing the MCP function");
assert.ok(outputFiles.includes("functions/api/a2a.func/api/a2a.js"), "deployment is missing the A2A Agent Concierge function");
assert.ok(outputFiles.includes("functions/api/markdown.func/api/markdown.js"), "deployment is missing the Markdown function");
assert.ok(outputFiles.includes("functions/api/csp-report.func/api/csp-report.js"), "deployment is missing the CSP report function");

console.log(
  `Deployment output validation passed: ${outputFiles.length} files, ` +
  `${canonicalDataFiles.length} canonical data resources, ${manifest.entries.length} Markdown sidecars, 0 duplicate artifacts.`
);
