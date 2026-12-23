// HUB-83 (23/12): the play-only page must fetch the game with the session cookie. On staging the hub API sits behind
// Authelia; credentials "omit" got 401 and the child saw «Δεν μπόρεσα να φορτώσω το παιχνίδι». No page shipped from
// makecode/ may use "omit" for a call to the hub's own API (same origin); the spike copy under docs/ is not shipped.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { join } from "node:path";

function jsFiles(dir) {
  return readdirSync(dir).flatMap((n) => {
    const p = join(dir, n);
    if (statSync(p).isDirectory()) return n === "node_modules" || n.startsWith(".") ? [] : jsFiles(p);
    return /\.(m?js)$/.test(n) ? [p] : [];
  });
}

test("KCL-U40 the player fetches the game with credentials same-origin", () => {
  const src = readFileSync("makecode/player/play.js", "utf8");
  assert.match(src, /fetch\(GAME_URL\(id\), \{ credentials: "same-origin"/);
});

test("KCL-U41 no shipped page sends a hub API call with credentials omit", () => {
  const bad = jsFiles("makecode").filter((p) => /credentials:\s*["']omit["']/.test(readFileSync(p, "utf8")));
  assert.deepEqual(bad, []);
});
