#!/usr/bin/env python3
"""redates.py -- how many times each open finding's day was moved (2026-12-04, brain-central T-0478).

Rounds Step 0.5 says a finding already kept and re-dated three or more times is done or struck, never kept again
(rounds v2.09). The ledger line carries no count of that: `tasks.py today --due` writes neither a repeat nor a note, so
`repeats` (how often a checker saw the finding again) undercounted it, and fifteen findings re-dated three times were
kept again at the 11/30 rounds. The count lives in the log: every `today --due` writes one line

    [YYYY-MM-DD HH:MM] [agent] MODIFIED -- <ledger file> -- T-nnnn due YYYY-MM-DD: <text>

This script reads those lines from every monthly log (archive/ledgers/*/log-*.md) and context/log.md, and prints, for
each open item filed by a finding source (FINDING_SOURCES in skills/brain-lint/lint.py), how many times its day was
moved, the ones at the threshold or over first.

    python skills/brain-tasks/redates.py              # findings moved 3 or more times
    python skills/brain-tasks/redates.py --min 1      # every finding that was moved at all
    python skills/brain-tasks/redates.py --json

Read-only. BRAIN_ROOT, else the brain this file sits in.
"""

import argparse
import glob
import importlib.util
import json
import os
import re
import subprocess
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
BRAIN = os.path.abspath(os.environ.get("BRAIN_ROOT") or os.path.join(HERE, "..", ".."))
LINE_RE = re.compile(r"^\[(\d{4}-\d{2}-\d{2}) \d{1,2}:\d{2}\] \[[^\]]+\] \w+ -- (\S+) -- ([TQ]-\d{4}) due (\d{4}-\d{2}-\d{2})")


def finding_sources():
    ap = os.path.join(BRAIN, "skills", "brain-lint", "lint.py")
    spec = importlib.util.spec_from_file_location("lint_for_redates", ap)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return tuple(mod.FINDING_SOURCES)


def open_findings(sources):
    out = {}
    for s in sources:
        r = subprocess.run([sys.executable, os.path.join(HERE, "tasks.py"), "list", "--open", "--source", s, "--json"],
                           capture_output=True, text=True, encoding="utf-8", cwd=BRAIN, env=dict(os.environ, BRAIN_ROOT=BRAIN))
        for led in json.loads(r.stdout or "[]"):
            for it in led.get("items") or []:
                if it.get("state") in ("open", "blocked", "question"):
                    out[(led["file"], it["id"])] = {"project": led["project"], "id": it["id"], "due": it.get("due"),
                                                   "source": it.get("source"), "text": it.get("text") or ""}
    return out


def moves(keys):
    logs = sorted(glob.glob(os.path.join(BRAIN, "archive", "ledgers", "*", "log-*.md")))
    logs.append(os.path.join(BRAIN, "context", "log.md"))
    got = {}
    for lf in logs:
        try:
            with open(lf, encoding="utf-8", errors="replace") as f:
                for line in f:
                    m = LINE_RE.match(line)
                    if m and (m.group(2), m.group(3)) in keys:
                        got.setdefault((m.group(2), m.group(3)), []).append("%s to %s" % (m.group(1), m.group(4)))
        except OSError:
            continue
    return got


def main(argv=None):
    ap = argparse.ArgumentParser(description="how many times each open finding's day was moved, from the logs")
    ap.add_argument("--min", type=int, default=3, help="print findings moved at least this many times (default 3)")
    ap.add_argument("--json", action="store_true")
    a = ap.parse_args(argv)
    items = open_findings(finding_sources())
    mv = moves(set(items))
    rows = sorted(({**items[k], "moved": len(v), "moves": v} for k, v in mv.items() if len(v) >= a.min),
                  key=lambda r: (-r["moved"], r["project"], r["id"]))
    if a.json:
        print(json.dumps(rows, ensure_ascii=False, indent=1))
        return 0
    for r in rows:
        print("%s %s moved %d times (%s), due %s: %s" % (r["project"], r["id"], r["moved"], "; ".join(r["moves"]),
                                                         r["due"], r["text"][:90]))
    print("redates: %d open finding(s) moved %d or more times; each is done or struck at rounds Step 0.5, never kept "
          "again" % (len(rows), a.min))
    return 0


if __name__ == "__main__":
    sys.exit(main())
