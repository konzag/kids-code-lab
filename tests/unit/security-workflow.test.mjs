// GOV-REPO-02 (2026-12-07): the Security workflow (.github/workflows/security.yml) keeps the free vulnerability
// scans of the fleet's public game repos, blocking and pinned:
// - gitleaks (secrets, whole history), checksum-verified binary;
// - Semgrep SAST, pinned version; docs/spike/ is left out (the frozen spike scripts, never built or run);
// - Trivy fs (npm lockfile + secrets), checksum-verified, fails on HIGH/CRITICAL with a fix available.
// Public repo: GitHub-hosted runners only, read-only token, no `${{ }}` inside a run: script, no concurrency.
// Run: node --test tests/unit/security-workflow.test.mjs
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

const file = resolve(".github/workflows/security.yml");
const wf = () => readFileSync(file, "utf8").replace(/\r\n/g, "\n");

test("security.yml exists: named Security, runs on PRs and pushes to staging/main, read-only token", () => {
  assert.ok(existsSync(file), ".github/workflows/security.yml is missing");
  const src = wf();
  assert.match(src, /^name: Security$/m);
  assert.match(src, /^ {2}pull_request:\n {4}branches: \[main, staging\]$/m);
  assert.match(src, /^ {2}push:\n {4}branches: \[main, staging\]$/m);
  assert.match(src, /^permissions:\n {2}contents: read\n/m);
  assert.doesNotMatch(src, /^\s*concurrency\s*:/m);
  assert.doesNotMatch(src, /continue-on-error/);
});

test("security.yml: GitHub-hosted runners only, every action pinned by SHA, no ${{ }} in run scripts", () => {
  const src = wf();
  const runsOn = [...src.matchAll(/^\s*runs-on:\s*(\S+)/gm)].map((m) => m[1]);
  assert.ok(runsOn.length >= 3, "expected the gitleaks, semgrep and trivy jobs");
  assert.deepEqual([...new Set(runsOn)], ["ubuntu-24.04"]);
  assert.doesNotMatch(src, /self-hosted|vars\.RUNNER/);
  for (const [, ref] of src.matchAll(/uses:\s*\S+@(\S+)/g)) assert.match(ref, /^[0-9a-f]{40}$/);
  for (const [, body] of src.matchAll(/^\s+run: \|\n((?:\s{10,}.*\n?)+)/gm)) assert.doesNotMatch(body, /\$\{\{/);
  for (const [, line] of src.matchAll(/^\s+run: (?!\|)(.*)$/gm)) assert.doesNotMatch(line, /\$\{\{/);
});

test("security.yml: the three gates are blocking and their tools pinned", () => {
  const src = wf();
  assert.match(src, /GITLEAKS_SHA256: "[0-9a-f]{64}"/);
  assert.match(src, /gitleaks detect --source=\. --redact --no-banner/);
  assert.match(src, /pip install 'semgrep==\d+\.\d+\.\d+'/);
  assert.match(src, /rules\.py verify /);
  assert.match(src, /semgrep --config "\$RULES" --metrics=off --error --exclude-rule "\$SKIP" --exclude docs\/spike \./);
  assert.match(src, /TRIVY_SHA256: "[0-9a-f]{64}"/);
  assert.match(src, /trivy fs \. --severity HIGH,CRITICAL --ignore-unfixed --exit-code 1/);
  assert.equal((src.match(/sha256sum -c -/g) || []).length, 2);
});
