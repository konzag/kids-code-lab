#!/usr/bin/env python3
"""Download the Semgrep rule packs pinned in .semgrep/rules.lock (not kept in the repo).

  rules.py verify <outdir>   download the packs to <outdir>; exit 1 on checksum mismatch
  rules.py update <outdir>   download the packs, rewrite rules.lock (checksum + date) and rules.ids
  rules.py selftest          check that the JSON and the YAML form of a pack give the same checksum

rules.lock line format: <pack> <sha256> <date>
(pack = registry path such as p/default; '#' starts a comment).

rules.ids (SEMGREP-RULE-IDS, Chat 1 2026-12-29): one line per rule of every pinned pack, `<pack> <id> <severity>`,
sorted. Only ids and severities, never rule text (the Semgrep Rules License forbids storing the rules). `update`
writes it next to the lock, so a pack change shows in the update PR as added / removed / re-graded rules instead of
one opaque checksum; `verify` refuses a rules.ids that does not match the pinned packs.

The checksum is taken over the RULES, not over the downloaded bytes: semgrep.dev serves the same pack
sometimes as JSON and sometimes as YAML (whichever form the CloudFront edge cached first; the cache ignores
Accept and the query string), so a byte checksum flips without any rule changing (15/12/2026: 3be23ae... YAML
and 4a43258c... JSON, identical 1074 rules). Canonical form: parse, sort the rules by id, JSON with sorted
keys. JSON is parsed with the standard library; YAML with ruamel.yaml, which semgrep itself depends on (so it
is there wherever semgrep is installed), else PyYAML. Duplicate keys are refused, and semgrep runs the
canonical JSON that was hashed, never the raw download. `selftest` proves JSON = YAML and fails loudly if
no YAML parser is installed.
"""

import hashlib
import http.client
import json
import sys
import time
from pathlib import Path

LOCK = Path(__file__).with_name("rules.lock")
IDS = Path(__file__).with_name("rules.ids")
IDS_HEADER = "# <pack> <rule id> <severity>, written by rules.py update; ids only, no rule text (Semgrep Rules License)"
DUPLICATE = "rule pack has a duplicate key; refusing it (parsers could disagree on which one wins)"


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


def _no_duplicates(pairs: list) -> dict:
    keys = [k for k, _ in pairs]
    if len(keys) != len(set(keys)):
        raise SystemExit(DUPLICATE)
    return dict(pairs)


def parse(data: bytes) -> dict:
    try:
        return json.loads(data, object_pairs_hook=_no_duplicates)
    except ValueError:
        pass
    try:
        from ruamel.yaml import YAML  # ships with semgrep (pip package and image)
        from ruamel.yaml.constructor import DuplicateKeyError
    except ImportError:
        return _parse_pyyaml(data)
    try:
        return YAML(typ="safe", pure=True).load(data)  # safe: plain data only; duplicate keys raise
    except DuplicateKeyError:
        raise SystemExit(DUPLICATE) from None


def _parse_pyyaml(data: bytes) -> dict:
    try:
        import yaml  # PyYAML
    except ImportError:
        raise SystemExit("rule pack came as YAML but neither ruamel.yaml nor PyYAML is installed") from None

    class StrictLoader(yaml.SafeLoader):
        pass

    def mapping(loader, node):
        loader.flatten_mapping(node)
        return _no_duplicates(loader.construct_pairs(node, deep=True))

    StrictLoader.add_constructor(yaml.resolver.BaseResolver.DEFAULT_MAPPING_TAG, mapping)
    loader = StrictLoader(data)  # SafeLoader subclass: plain data only, no Python object tags
    try:
        return loader.get_single_data()
    finally:
        loader.dispose()


def canonical(data: bytes) -> bytes:
    """The checked form: semgrep runs exactly these bytes, never the raw download (no parser differential)."""
    doc = parse(data)
    rules = doc.get("rules") if isinstance(doc, dict) else None
    if not isinstance(rules, list) or not rules:
        raise SystemExit("rule pack has no 'rules' list")
    rules = sorted(rules, key=lambda r: str(r.get("id", "")))
    return json.dumps({"rules": rules}, sort_keys=True, separators=(",", ":"), ensure_ascii=False).encode(
        "utf-8"
    )


def checksum(data: bytes) -> str:
    return hashlib.sha256(canonical(data)).hexdigest()


def id_lines(pack: str, canon: bytes) -> list[str]:
    """`<pack> <id> <severity>` per rule of a canonical pack, sorted; ids and severities only."""
    out = []
    for rule in json.loads(canon)["rules"]:
        rid, sev = str(rule.get("id", "")), str(rule.get("severity", "")) or "-"
        if not rid or any(ch.isspace() for ch in rid + sev):
            raise SystemExit(f"rule pack {pack} has a rule id or severity that is empty or has whitespace")
        out.append(f"{pack} {rid} {sev}")
    return sorted(out)


def selftest() -> int:
    as_json = (
        b'{"rules":[{"id":"b.rule","languages":["python"],"pattern":"foo(...)","severity":"ERROR",'
        b'"message":"m"},{"id":"a.rule","languages":["generic"],"pattern":"x","severity":"INFO","message":"n"}]}'
    )
    as_yaml = (
        b"rules:\n- id: a.rule\n  languages: [generic]\n  pattern: x\n  severity: INFO\n  message: n\n"
        b"- id: b.rule\n  languages:\n  - python\n  pattern: foo(...)\n  severity: ERROR\n  message: m\n"
    )
    other = as_json.replace(b"foo(...)", b"bar(...)")
    one, two, three = checksum(as_json), checksum(as_yaml), checksum(other)
    if one != two or one == three:
        print(f"::error::rules.py selftest failed: json {one[:12]} yaml {two[:12]} changed-rule {three[:12]}")
        return 1
    for dup in (
        as_json.replace(b'"message":"m"}', b'"message":"m","pattern":"bar(...)"}'),
        as_yaml + b"  pattern: bar(...)\n",
    ):
        try:
            canonical(dup)
        except SystemExit:
            continue
        print("::error::rules.py selftest failed: a duplicate key was accepted")
        return 1
    ids = id_lines("p/x", canonical(as_yaml))
    if ids != ["p/x a.rule INFO", "p/x b.rule ERROR"] or id_lines("p/x", canonical(as_json)) != ids:
        print(f"::error::rules.py selftest failed: rule id list {ids}")
        return 1
    print(
        f"selftest ok: JSON and YAML form give {one[:12]}, "
        f"a changed rule gives {three[:12]}, duplicate keys refused, "
        "rule id list sorted with severities"
    )
    return 0


def main() -> int:
    if len(sys.argv) == 2 and sys.argv[1] == "selftest":
        return selftest()
    if len(sys.argv) != 3 or sys.argv[1] not in ("verify", "update"):
        print("usage: rules.py verify|update <outdir> | rules.py selftest", file=sys.stderr)
        return 2
    mode, out = sys.argv[1], Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    today = time.strftime("%Y-%m-%d", time.gmtime())
    lines = LOCK.read_text(encoding="utf-8").splitlines()
    bad = 0
    result = []
    ids: list[str] = []
    for line in lines:
        parts = line.split()
        if not parts or parts[0].startswith("#"):
            result.append(line)
            continue
        pack, want, stamp = parts[0], parts[1], parts[2]
        canon = canonical(fetch(pack))
        # Semgrep reads the canonical JSON that was hashed (JSON is valid YAML), not the downloaded bytes.
        (out / (pack.replace("/", "-") + ".yml")).write_bytes(canon)
        got = hashlib.sha256(canon).hexdigest()
        ids.extend(id_lines(pack, canon))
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
    ids_text = "\n".join([IDS_HEADER, *ids]) + "\n"
    if mode == "update":
        LOCK.write_bytes(("\n".join(result) + "\n").encode("utf-8"))
        IDS.write_bytes(ids_text.encode("utf-8"))
    elif not bad and (not IDS.exists() or IDS.read_text(encoding="utf-8") != ids_text):
        # Same checksum = same rules, so this only fails when rules.ids was edited by hand or left out of an update.
        print("::error::.semgrep/rules.ids does not match the pinned packs. Run the rules-update workflow.")
        bad = 1
    return bad


if __name__ == "__main__":
    sys.exit(main())
