// GOV-REPO-02 (2026-12-07): Dependabot watches every ecosystem the repo has (npm at the root, GitHub Actions), with
// the fleet rules: PRs to `staging`, 7-day cooldown, weekly. docs/spike/scripts/ is NOT watched on purpose: the frozen
// spike scripts of docs/spike/SPIKE-REPORT.md are never built or run (tests/lint.mjs leaves them out too).
// No YAML library: one block per `- package-ecosystem:` entry.
// Run: node --test tests/unit/dependabot.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const file = resolve(".github/dependabot.yml");
const entries = () => readFileSync(file, "utf8").replace(/\r\n/g, "\n")
  .split(/^ {2}- (?=package-ecosystem:)/m).slice(1).map((block) => ({
    id: `${(block.match(/package-ecosystem:\s*"([^"]+)"/) || [])[1]} ${(block.match(/^\s*directory:\s*"([^"]+)"/m) || [])[1]}`,
    text: block,
  }));

test("dependabot.yml exists, version 2", () => {
  assert.ok(existsSync(file), ".github/dependabot.yml is missing");
  assert.match(readFileSync(file, "utf8"), /^version: 2$/m);
});

test("npm (root) and github-actions are watched; the frozen spike is not", () => {
  const ids = entries().map((e) => e.id);
  assert.ok(ids.includes("npm /"), "missing: npm /");
  assert.ok(ids.includes("github-actions /"), "missing: github-actions /");
  assert.ok(!ids.some((id) => id.includes("docs/spike")), "docs/spike is frozen: no Dependabot entry");
});

test("every entry targets staging, weekly, with a 7-day cooldown", () => {
  const all = entries();
  assert.ok(all.length > 0);
  for (const e of all) {
    assert.match(e.text, /target-branch:\s*"staging"/, `${e.id}: target-branch`);
    assert.match(e.text, /cooldown:\n\s+default-days: 7/, `${e.id}: cooldown`);
    assert.match(e.text, /interval:\s*"weekly"/, `${e.id}: schedule`);
  }
});
