#!/usr/bin/env python3
"""Download the Semgrep rule packs pinned in .semgrep/rules.lock (not kept in the repo).

  rules.py verify <outdir>   download the packs to <outdir>; exit 1 on sha256 mismatch
  rules.py update <outdir>   download the packs, rewrite rules.lock (sha256 + date)

rules.lock line format: <pack> <sha256> <date>
(pack = registry path such as p/default; '#' starts a comment).
Standard library only, so it also runs inside the semgrep/semgrep image.
"""

import hashlib
import http.client
import sys
import time
from pathlib import Path

LOCK = Path(__file__).with_name("rules.lock")


def fetch(pack: str) -> bytes:
    last = "unknown error"
    for _ in range(3):
        try:
            # Fixed host; the default SSL context verifies certificates.
            # nosemgrep: httpsconnection-detected
            conn = http.client.HTTPSConnection("semgrep.dev", timeout=120)
            headers = {"User-Agent": "semgrep-rules-lock"}
            conn.request("GET", f"/c/{pack}", headers=headers)
            resp = conn.getresponse()
            data = resp.read()
            conn.close()
            if resp.status == 200:
                return data
            last = f"HTTP {resp.status}"
        except OSError as exc:
            last = str(exc)
        time.sleep(5)
    raise SystemExit(f"download of semgrep.dev/c/{pack} failed: {last}")


def main() -> int:
    if len(sys.argv) != 3 or sys.argv[1] not in ("verify", "update"):
        print("usage: rules.py verify|update <outdir>", file=sys.stderr)
        return 2
    mode, out = sys.argv[1], Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    today = time.strftime("%Y-%m-%d", time.gmtime())
    lines = LOCK.read_text(encoding="utf-8").splitlines()
    bad = 0
    result = []
    for line in lines:
        parts = line.split()
        if not parts or parts[0].startswith("#"):
            result.append(line)
            continue
        pack, want, stamp = parts[0], parts[1], parts[2]
        data = fetch(pack)
        (out / (pack.replace("/", "-") + ".yml")).write_bytes(data)
        got = hashlib.sha256(data).hexdigest()
        if mode == "update":
            if got != want:
                print(f"changed: {pack} {want[:12]} -> {got[:12]}")
                stamp = today
            result.append(f"{pack} {got} {stamp}")
        elif got != want:
            print(
                f"::error::Semgrep rules changed upstream: {pack} is {got}, "
                f"rules.lock expects {want}. "
                "Run the rules-update workflow (semgrep-rules-update.yml)."
            )
            bad = 1
        else:
            print(f"ok: {pack} {got}")
    if mode == "update":
        LOCK.write_bytes(("\n".join(result) + "\n").encode("utf-8"))
    return bad


if __name__ == "__main__":
    sys.exit(main())
