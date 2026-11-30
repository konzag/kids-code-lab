// AUTO-RELEASE (PROMPT-CC-GOV-APPS-2026-11-30 P5, owner GO 30/11): the tag a push gets, without a person.
//   staging -> vX.Y.Z-rc.N (a GitHub pre-release: the staging lab fetches it)
//   main    -> vX.Y.Z      (the release: the public lab fetches it after the train's merge)
// X.Y.Z = the VERSION file, or the next patch after the newest release when that one is already at or above it, so a
// release never needs a hand bump (a minor or major step is a VERSION change in a PR). A commit that already carries
// a tag of its kind gets none (a re-run, or the same commit on main and on staging is fine).
//   node tools/next-tag.mjs <staging|main> <head sha>   reads VERSION and `git tag --points-at` / `git tag -l v*`
// prints the tag to create, or nothing when none is due; exit 2 on bad input.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const SEMVER = /^(\d+)\.(\d+)\.(\d+)$/;
const TAG = /^v(\d+)\.(\d+)\.(\d+)(?:-rc\.(\d+))?$/;

const cmp = (a, b) => a[0] - b[0] || a[1] - b[1] || a[2] - b[2];
const parse = (t) => {
  const m = TAG.exec(t);
  return m ? { v: [+m[1], +m[2], +m[3]], rc: m[4] === undefined ? null : +m[4] } : null;
};

/** The tag for `branch` at a commit that carries `headTags`, given every tag of the repo; null when none is due. */
export function nextTag({ version, tags, headTags, branch }) {
  const base = SEMVER.exec(String(version).trim());
  if (!base) throw new Error(`VERSION must be X.Y.Z, got ${JSON.stringify(version)}`);
  if (branch !== "staging" && branch !== "main") throw new Error(`branch must be staging or main, got ${branch}`);
  const head = headTags.map(parse).filter(Boolean);
  if (branch === "main" && head.some((t) => t.rc === null)) return null;
  if (branch === "staging" && head.some((t) => t.rc !== null)) return null;
  const all = tags.map(parse).filter(Boolean);
  const finals = all.filter((t) => t.rc === null).map((t) => t.v).sort(cmp);
  let target = [+base[1], +base[2], +base[3]];
  const newest = finals.at(-1);
  if (newest && cmp(newest, target) >= 0) target = [newest[0], newest[1], newest[2] + 1];
  const name = `v${target.join(".")}`;
  if (branch === "main") return name;
  const rcs = all.filter((t) => t.rc !== null && cmp(t.v, target) === 0).map((t) => t.rc);
  return `${name}-rc.${rcs.length ? Math.max(...rcs) + 1 : 1}`;
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const [branch, sha] = process.argv.slice(2);
  if (!/^[0-9a-f]{40}$/.test(sha ?? "")) {
    console.error("next-tag: usage: next-tag.mjs <staging|main> <40-hex head sha>");
    process.exit(2);
  }
  const git = (...a) => execFileSync("git", a, { encoding: "utf8" }).split("\n").map((s) => s.trim()).filter(Boolean);
  try {
    const tag = nextTag({
      version: readFileSync(new URL("../VERSION", import.meta.url), "utf8"),
      tags: git("tag", "-l", "v*"),
      headTags: git("tag", "--points-at", sha),
      branch,
    });
    if (tag) console.log(tag);
  } catch (e) {
    console.error(`next-tag: ${e.message}`);
    process.exit(2);
  }
}
