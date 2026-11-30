// .github/workflows/tag.yml (AUTO-RELEASE, PROMPT-CC-GOV-APPS-2026-11-30 P5): the house rules of build.yml apply too.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const src = readFileSync(".github/workflows/tag.yml", "utf8");
// comment lines and trailing comments out (the checks read the YAML itself)
const code = src
  .split(/\r?\n/)
  .filter((l) => !l.trim().startsWith("#"))
  .map((l) => l.replace(/\s+#\s.*$/, ""))
  .join("\n");

test("KCL-U36 tag.yml runs on pushes to main and staging only", () => {
  assert.match(code, /^on:\n  push:\n    branches: \[main, staging\]\n\n/m);
  assert.doesNotMatch(code, /pull_request|workflow_dispatch|schedule/);
});

test("KCL-U37 GitHub-hosted runner, actions pinned by SHA, no ${{ }} inside run:", () => {
  for (const m of code.matchAll(/runs-on:\s*(\S+)/g)) assert.match(m[1], /^ubuntu-/);
  for (const m of code.matchAll(/uses:\s*(\S+)/g)) assert.match(m[1], /@[0-9a-f]{40}$/, m[1]);
  const run = code.slice(code.indexOf("run: |"));
  assert.doesNotMatch(run, /\$\{\{/);
});

test("KCL-U38 write permissions only on the job: contents (the tag) and actions (the dispatch); one tagger, never cancelled", () => {
  assert.match(code, /^permissions:\n  contents: read\n/m);
  assert.match(code, /    permissions:\n      contents: write\n      actions: write\n/);
  assert.match(code, /    concurrency:\n      group: tag\n      cancel-in-progress: false\n/);
});

test("KCL-U39 the tag comes from tools/next-tag.mjs and build.yml is dispatched on it", () => {
  assert.match(code, /TAG=\$\(node tools\/next-tag\.mjs "\$BRANCH" "\$SHA"\)/);
  assert.match(code, /gh workflow run build\.yml --ref "\$TAG"/);
});
