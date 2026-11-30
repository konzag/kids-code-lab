// tools/next-tag.mjs (AUTO-RELEASE, PROMPT-CC-GOV-APPS-2026-11-30 P5): the tag a push to staging / main gets.
import { test } from "node:test";
import assert from "node:assert/strict";
import { nextTag } from "../../tools/next-tag.mjs";

const NOW = ["v0.1.0-rc.1", "v0.1.0"]; // the two releases made by hand (04/11, 06/11)

test("KCL-U30 staging after v0.1.0 with VERSION 0.1.0: the next patch, rc.1", () => {
  assert.equal(nextTag({ version: "0.1.0", tags: NOW, headTags: [], branch: "staging" }), "v0.1.1-rc.1");
});

test("KCL-U31 staging counts the rc of the same target up", () => {
  const tags = [...NOW, "v0.1.1-rc.1", "v0.1.1-rc.2"];
  assert.equal(nextTag({ version: "0.1.0", tags, headTags: [], branch: "staging" }), "v0.1.1-rc.3");
});

test("KCL-U32 main releases the target the rcs were for", () => {
  const tags = [...NOW, "v0.1.1-rc.1", "v0.1.1-rc.2"];
  assert.equal(nextTag({ version: "0.1.0", tags, headTags: [], branch: "main" }), "v0.1.1");
  // after that release, staging starts the next patch
  assert.equal(nextTag({ version: "0.1.0", tags: [...tags, "v0.1.1"], headTags: [], branch: "staging" }), "v0.1.2-rc.1");
});

test("KCL-U33 a VERSION above the newest release wins (a minor or major step is a VERSION change)", () => {
  assert.equal(nextTag({ version: "0.2.0", tags: NOW, headTags: [], branch: "staging" }), "v0.2.0-rc.1");
  assert.equal(nextTag({ version: "0.2.0", tags: NOW, headTags: [], branch: "main" }), "v0.2.0");
  assert.equal(nextTag({ version: "1.0.0", tags: [], headTags: [], branch: "main" }), "v1.0.0");
});

test("KCL-U34 a commit that already carries a tag of its kind gets none; the other kind still does", () => {
  assert.equal(nextTag({ version: "0.1.0", tags: [...NOW, "v0.1.1-rc.1"], headTags: ["v0.1.1-rc.1"], branch: "staging" }), null);
  assert.equal(nextTag({ version: "0.1.0", tags: [...NOW, "v0.1.1"], headTags: ["v0.1.1"], branch: "main" }), null);
  // a fast-forward release: main's commit is the staging commit that has the rc
  assert.equal(nextTag({ version: "0.1.0", tags: [...NOW, "v0.1.1-rc.1"], headTags: ["v0.1.1-rc.1"], branch: "main" }), "v0.1.1");
});

test("KCL-U35 other tags are ignored; bad VERSION or branch is an error", () => {
  assert.equal(nextTag({ version: "0.1.0", tags: [...NOW, "latest", "v2", "v9.9.9-beta"], headTags: [], branch: "main" }), "v0.1.1");
  assert.throws(() => nextTag({ version: "0.1", tags: [], headTags: [], branch: "main" }), /VERSION must be X\.Y\.Z/);
  assert.throws(() => nextTag({ version: "0.1.0; rm -rf /", tags: [], headTags: [], branch: "main" }), /VERSION/);
  assert.throws(() => nextTag({ version: "0.1.0", tags: [], headTags: [], branch: "dev" }), /branch/);
});
