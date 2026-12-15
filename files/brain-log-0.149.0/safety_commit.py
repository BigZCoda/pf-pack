#!/usr/bin/env python3
"""safety_commit.py -- nightly safety commit.

A safety commit covers days without rounds and later changes on days with rounds.
This runs from a Windows scheduled task after the night agent and commits and pushes everything when no
rounds ran today, or when work was logged after today's rounds (2026-10-02). It never replaces rounds; it stops
an unrounded day, or an evening after rounds, from sitting uncommitted.

  python skills/brain-log/safety_commit.py            do it
  python skills/brain-log/safety_commit.py --dry-run  say what it would do, write nothing

What it refuses (playbook step 8, the deletion gate; step 11, the pre-checks):
  - a ROUNDS line dated today with nothing logged after -> rounds ran and nothing since, nothing to do
  - a clean working tree                                  -> nothing to commit
  - more than 20 deleted files in the tree                -> review large deletions before committing
  - any of the seven key files not ignored by git         -> never commit a token
  - any file over 95 MB in the proposed commit             -> leave a margin below the 100 MB limit.
Each such file is named with its size on stdout and in a FLAGGED log line. Files over
50 MB but within the limit are named and still committed.
What it holds back (2026-11-16): after `git add -A` it reads the ADDED lines of the staged diff for token shapes
(pf_tok_, pfk_, frt_, sk-ant-, sk-, hf_, sbp_, ghp_ and the other gh*_, github_pat_, AIza, tly-, a three-part JWT
starting eyJ, Bearer and a long token). A file with a hit is unstaged and stays out of this commit. The rest is
committed and pushed, so the backup still happens. Each held file is one loud stdout line with its path, line numbers
and the prefix type (never the token), one FLAGGED log line, and a task for Claude on the central ledger (repeated, not
filed twice, while it stays open). A known fake or a key that is public by design is listed in token-allow.txt beside
this file: a path glob and a reason per line, never a blanket skip of test files.
Every outcome is one line on stdout (the task's history) and, when it commits, one SYNCED line through log.py.

The push is a person's choice (2026-11-11): the viewer's Settings page has a switch, Send this brain to my GitHub each
night, kept as `nightly_backup` in viewer/settings.json. With it off the commit is still made on this computer and
nothing is pushed. A settings file that is there and does not read counts as off: a person who turned the backup off
is never pushed against that choice by a broken file. With no settings file, or no such line, the push runs as before.
"""
import datetime as dt
import fnmatch
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile

BRAIN = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
# Keep the local-only file checks in sync with the ignore rules.
KEY_FILES = ["APIZZLE.txt", "PF App API.txt", "Onboarding API.txt", "pfk_key.txt", "deepseek_key.txt", "Claude SetupToken.txt", "hf_key.txt", "typeform_key.txt", "calendar_ical.txt", "tally_key.txt",
             "viewer/sharing-signin.json",   # the sharing sign-in (2026-11-09): a key file that lives in the viewer's own folder
             "viewer/device-signin.json"]    # the code other devices sign in to the viewer with (viewer 0.127.10, 2026-11-16)
MAX_DELETIONS = 20
MB = 1024 * 1024
MAX_FILE_MB = 95    # GitHub refuses a file over 100 MB on push; the guard leaves a margin (T-0097)
WARN_FILE_MB = 50   # GitHub warns on a file over 50 MB; named, still committed

# The token guard (2026-11-16). (label, what it is, pattern); the body group is the part a value would be random in.
# The first shape that hits a line names it, so sk-ant- comes before sk-, and a JWT before a Bearer.
TOKEN_SHAPES = [(label, what, re.compile(rx)) for label, what, rx in (
    ("pf_tok_", "a PF App personal token", r"pf_tok_(?P<body>[A-Za-z0-9_\-]{12,})"),
    ("pfk_", "a PF App admin key", r"(?<![A-Za-z0-9])pfk_(?P<body>[A-Za-z0-9_\-]{12,})"),
    ("frt_", "a Ferret token", r"(?<![A-Za-z0-9])frt_(?P<body>[A-Za-z0-9_\-]{12,})"),
    ("sk-ant-", "an Anthropic key", r"sk-ant-(?P<body>[A-Za-z0-9_\-]{20,})"),
    ("sk-", "a secret key of the OpenAI shape", r"(?<![A-Za-z0-9_\-])sk-(?P<body>[A-Za-z0-9_\-]{20,})"),
    ("hf_", "a Hugging Face token", r"(?<![A-Za-z0-9])hf_(?P<body>[A-Za-z0-9]{20,})"),
    ("sbp_", "a Supabase access token", r"(?<![A-Za-z0-9])sbp_(?P<body>[A-Za-z0-9]{20,})"),
    ("github_pat_", "a GitHub token", r"github_pat_(?P<body>[A-Za-z0-9_]{20,})"),
    ("gh*_", "a GitHub token", r"(?<![A-Za-z0-9])gh[pousr]_(?P<body>[A-Za-z0-9]{20,})"),
    ("AIza", "a Google API key", r"AIza(?P<body>[A-Za-z0-9_\-]{30,})"),
    ("tly-", "a Tally API key", r"(?<![A-Za-z0-9])tly-(?P<body>[A-Za-z0-9_\-]{16,})"),
    ("JWT", "a signed web token", r"(?P<body>eyJ[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,}\.[A-Za-z0-9_\-]{10,})"),
    ("Bearer", "a bearer token", r"(?i:bearer)\s+(?P<body>[A-Za-z0-9\-._~+/]{30,}=*)"),
)]
ALLOW_FILE = os.path.join(BRAIN, "skills", "brain-log", "token-allow.txt")
LEDGER = "context/brain-central-tasks.md"


def looks_random(body):
    """A real token's random part has a digit or both cases, and many different characters; a placeholder
    (xxxxxxxxxxxxxxxx, YOUR_TOKEN_HERE, a kebab-case slug) has neither."""
    mixed = any(c.isdigit() for c in body) or (any(c.isupper() for c in body) and any(c.islower() for c in body))
    return mixed and len(set(body)) >= 8


def token_kind(text):
    """(label, what) of the first token shape on a line, or None. Never returns the value."""
    for label, what, rx in TOKEN_SHAPES:
        for m in rx.finditer(text):
            if looks_random(m.group("body")):
                return label, what
    return None


def unquote_path(p):
    """git quotes a path with a quote, a backslash or a control character as a C string."""
    if not (len(p) >= 2 and p[0] == '"' and p[-1] == '"'):
        return p
    raw, i, s = bytearray(), 0, p[1:-1]
    simple = {"n": 10, "t": 9, "r": 13, "a": 7, "b": 8, "f": 12, "v": 11, '"': 34, "\\": 92}
    while i < len(s):
        c = s[i]
        if c == "\\" and i + 1 < len(s):
            nxt = s[i + 1]
            octal = s[i + 1:i + 4]
            if len(octal) == 3 and all(ch in "01234567" for ch in octal):
                raw.append(int(s[i + 1:i + 4], 8)); i += 4; continue
            raw.append(simple.get(nxt, ord(nxt))); i += 2; continue
        raw.extend(c.encode("utf-8")); i += 1
    return raw.decode("utf-8", "replace")


def scan_diff(diff):
    """{path: [(line, label, what)]} for every ADDED line of a unified diff that carries a token shape."""
    hits, path, in_hunk, n = {}, None, False, 0
    for line in diff.split("\n"):
        if line.startswith("diff --git "):
            path, in_hunk = None, False
            continue
        if not in_hunk:
            if line.startswith("+++ "):
                p = unquote_path(line[4:].rstrip("\r\t"))
                path = None if p == "/dev/null" else (p[2:] if p.startswith("b/") else p)
            elif line.startswith("@@"):
                m = re.match(r"@@ -\d+(?:,\d+)? \+(\d+)", line)
                n, in_hunk = (int(m.group(1)) if m else 0), True
            continue
        if line.startswith("@@"):
            m = re.match(r"@@ -\d+(?:,\d+)? \+(\d+)", line)
            n = int(m.group(1)) if m else n
        elif line.startswith("+"):
            kind = token_kind(line[1:]) if path else None
            if kind:
                hits.setdefault(path, []).append((n,) + kind)
            n += 1
        elif line.startswith(" "):
            n += 1
    return hits


def allowed():
    """(globs, lines with no reason) from token-allow.txt: a path glob, ' | ', and why, per line."""
    try:
        with open(ALLOW_FILE, encoding="utf-8-sig") as f:
            lines = f.read().splitlines()
    except FileNotFoundError:
        return [], []
    globs, bad = [], []
    for ln in lines:
        s = ln.strip()
        if not s or s.startswith("#"):
            continue
        glob, sep, why = s.partition("|")
        if sep and glob.strip() and why.strip():
            globs.append(glob.strip().replace("\\", "/"))
        else:
            bad.append(s)
    return globs, bad


def staged_token_hits(env=None):
    """{path: [(line, label, what)]} for the staged diff, the allow file applied. Raises when git cannot say."""
    r = subprocess.run(["git", "-c", "core.quotepath=off", "diff", "--cached", "-U0", "--no-color", "--no-ext-diff",
                        "--no-textconv", "--no-renames", "--src-prefix=a/", "--dst-prefix=b/"],
                       cwd=BRAIN, capture_output=True, env=env, check=False)
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode("utf-8", "replace").strip()[:200] or "git diff --cached failed")
    hits = scan_diff(r.stdout.decode("utf-8", "replace"))
    globs, _bad = allowed()
    return {p: v for p, v in hits.items()
            if not any(fnmatch.fnmatchcase(p.lower(), g.lower()) for g in globs)}


def dry_token_hits():
    """The same, for a dry run: `git add -A` into a copy of the index, so the real index is never touched."""
    idx = run(["git", "rev-parse", "--git-path", "index"]).stdout.strip()
    idx = idx if os.path.isabs(idx) else os.path.join(BRAIN, idx)
    tmpdir = tempfile.mkdtemp(prefix="safety-commit-index-")
    try:
        tmp = os.path.join(tmpdir, "index")
        if os.path.isfile(idx):
            shutil.copyfile(idx, tmp)
        env = dict(os.environ, GIT_INDEX_FILE=tmp)
        subprocess.run(["git", "add", "-A"], cwd=BRAIN, capture_output=True, env=env, check=True)
        return staged_token_hits(env)
    finally:
        shutil.rmtree(tmpdir, ignore_errors=True)


def held_line(path, found):
    where = ", ".join("line %d (%s)" % (n, label) for n, label, _what in found[:8]) + (" and more" if len(found) > 8 else "")
    return "%s: %s" % (path, where)


def run(args, check=True):
    return subprocess.run(args, cwd=BRAIN, capture_output=True, text=True, check=check)


def backup_setting():
    """(push, why not): whether tonight's commit is also sent to GitHub."""
    path = os.path.join(BRAIN, "viewer", "settings.json")
    try:
        with open(path, encoding="utf-8-sig") as f:
            d = json.load(f)
    except FileNotFoundError:
        return True, ""
    except Exception:  # noqa: BLE001 -- unreadable: keep it on this computer, and say so
        return False, "viewer/settings.json does not read, so the choice about the nightly backup is not known"
    if isinstance(d, dict) and d.get("nightly_backup") is False:
        return False, "the nightly backup to GitHub is off in the viewer's Settings"
    return True, ""


def files_to_commit():
    """(path, bytes) for every file `git add -A` would stage: tracked files changed against HEAD and untracked files
    git does not ignore, each listed singly (git status folds an untracked folder into one line). Deleted paths have
    no size and are skipped."""
    def names(args):
        r = subprocess.run(args, cwd=BRAIN, capture_output=True, encoding="utf-8", errors="replace", check=False)
        return [x for x in r.stdout.split("\0") if x] if r.returncode == 0 else []
    paths = set(names(["git", "diff", "--name-only", "-z", "--no-renames", "HEAD"]))
    paths |= set(names(["git", "ls-files", "-z", "--others", "--exclude-standard"]))
    out = []
    for rel in sorted(paths):
        full = os.path.join(BRAIN, rel)
        if os.path.isfile(full):
            out.append((rel, os.path.getsize(full)))
    return out


def staged_paths():
    """Every path in the index that differs from HEAD (what the commit would take)."""
    r = subprocess.run(["git", "diff", "--cached", "--name-only", "-z", "--no-renames"], cwd=BRAIN, capture_output=True, check=False)
    return [x for x in r.stdout.decode("utf-8", "replace").split("\0") if x]


def file_task(path, found):
    """A task for Claude on the central ledger, or a repeat on the one still open for this file. Never blocks the commit."""
    tasks = os.path.join(BRAIN, "skills", "brain-tasks", "tasks.py")
    key = "safety-commit:token:" + re.sub(r"[^A-Za-z0-9_./:-]", "-", path)[:100]
    lines = ", ".join("line %d" % n for n, _label, _what in found[:5]) + (" and more" if len(found) > 5 else "")
    whats = sorted({what for _n, _label, what in found})
    text = (f"The nightly safety commit kept {path} out of the commit and the GitHub backup: {lines} "
            f"{'holds' if len(found) == 1 else 'hold'} what looks like {' and '.join(whats)}. Take the token out of the "
            f"file and rotate it if it is real; if it is a known fake or public by design, add the file to "
            f"skills/brain-log/token-allow.txt with the reason. The next night's commit then takes the file.")

    def call(*args):
        return subprocess.run([sys.executable, tasks] + list(args), cwd=BRAIN, capture_output=True, text=True,
                              encoding="utf-8", errors="replace", check=False)
    try:
        r = call("repeat", "--key", key, "--source", "safety-commit", "--text", f"held back again, {lines}")
        if r.returncode == 3:      # none open: file it
            r = call("add", "--file", LEDGER, "--owner", "@claude", "--source", "safety-commit", "--key", key,
                     "--text", text, "--link", path)
        if r.returncode != 0:
            why = " ".join((r.stderr or r.stdout or "exit %d" % r.returncode).split())[:160]
            print(f"safety commit: WARNING, the task for {path} was not filed: {why}")
    except Exception as e:  # noqa: BLE001
        print(f"safety commit: WARNING, the task for {path} was not filed: {e}")


def main():
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="replace")   # a file name the console cannot spell never stops the night's commit
    unknown = [a for a in sys.argv[1:] if a != "--dry-run"]
    if unknown:
        # Unknown flags must never fall through to a real commit and push.
        print("usage: python skills/brain-log/safety_commit.py [--dry-run]   (unknown argument: %s; nothing done)" % " ".join(unknown))
        return 2
    dry = "--dry-run" in sys.argv
    today = dt.date.today().isoformat()
    log_path = os.path.join(BRAIN, "context", "log.md")
    # Skip only when the latest log entry is today's rounds line. Later changes still need a backup.
    rounds_line, lines_after = None, 0
    with open(log_path, encoding="utf-8", errors="replace") as f:
        for line in f:
            if not line.startswith("[" + today):
                continue
            if "] ROUNDS" in line[:60]:
                rounds_line, lines_after = line.strip(), 0
            elif rounds_line is not None:
                lines_after += 1
    after_rounds = rounds_line is not None
    if after_rounds and lines_after == 0:
        print(f"safety commit: rounds ran today ({rounds_line[:60]}...) and nothing was logged since, nothing to do")
        return 0
    status = run(["git", "status", "--porcelain"]).stdout.splitlines()
    if not status:
        print("safety commit: working tree clean, nothing to do")
        return 0
    deletions = sum(1 for l in status if l[:2].strip().startswith("D"))
    if deletions > MAX_DELETIONS:
        print(f"safety commit: REFUSED, {deletions} deleted files in the tree (gate {MAX_DELETIONS}); a human looks first")
        return 2
    for k in KEY_FILES:
        r = run(["git", "check-ignore", k], check=False)
        if r.returncode != 0:
            print(f"safety commit: REFUSED, key file not ignored by git: {k}")
            return 2
    logtool = os.path.join(BRAIN, "skills", "brain-log", "log.py")

    def log(action, text):
        subprocess.run([sys.executable, logtool, "--append", "--agent", "safety-commit", "--action", action,
                        "--text", text], cwd=BRAIN, check=False)

    # The size guard (T-0097): a file GitHub will refuse is caught here, by name, before anything is committed.
    sized = files_to_commit()
    big = [(p, b) for p, b in sized if b > MAX_FILE_MB * MB]
    large = [(p, b) for p, b in sized if WARN_FILE_MB * MB < b <= MAX_FILE_MB * MB]
    for p, b in large:
        print(f"safety commit: WARNING, {p} is {b / MB:.1f} MB (GitHub warns over {WARN_FILE_MB} MB); it is committed")
    if big:
        named = "; ".join(f"{p} ({b / MB:.1f} MB)" for p, b in big)
        if not dry:
            for p, b in big:
                log("FLAGGED", f"{p} -- safety commit REFUSED: {b / MB:.1f} MB, over the {MAX_FILE_MB} MB guard (GitHub refuses a file "
                               f"over 100 MB on push); nothing committed tonight; ignore it in .gitignore or move it out of the brain")
        print(f"safety commit: REFUSED, {len(big)} file(s) over {MAX_FILE_MB} MB, which GitHub refuses on push: {named}; "
              f"ignore or move {'it' if len(big) == 1 else 'them'} and the next run commits")
        return 2
    n = len(status)
    why = f"work logged after today's rounds ({lines_after} log lines since)" if after_rounds else "no rounds ran today"
    msg = f"Safety commit (after rounds) {today}" if after_rounds else f"Safety commit (no rounds ran) {today}"
    if large:
        why += "; over %d MB and committed: %s" % (WARN_FILE_MB, ", ".join(f"{p} ({b / MB:.1f} MB)" for p, b in large))
    push_on, why_off = backup_setting()
    for line in allowed()[1]:
        print(f"safety commit: WARNING, a line in skills/brain-log/token-allow.txt has no reason after ' | ' and is ignored: {line[:80]}")
    if dry:
        try:
            would_hold = dry_token_hits()
        except Exception as e:  # noqa: BLE001
            print(f"safety commit: DRY RUN, the token check could not read the changes ({e}); a real run would refuse")
            return 2
        for p, found in sorted(would_hold.items()):
            print(f"safety commit: DRY RUN, would HOLD BACK {held_line(p, found)}; the token is not shown")
        less = f", less {len(would_hold)} file(s) held back for a token-shaped line," if would_hold else ""
        tail = "and push origin main" if push_on else f"and keep it on this computer ({why_off})"
        print(f"safety commit: DRY RUN, would commit {n} changed paths ({deletions} deletions){less} as '{msg}' {tail}")
        return 0

    # The token guard (2026-11-16): stage everything, read the added lines, and keep any file with a token shape out
    # of tonight's commit. The rest is committed and pushed, so the backup still happens.
    run(["git", "add", "-A"])
    held = {}

    def unstage(paths):
        if paths:
            run(["git", "--literal-pathspecs", "reset", "-q", "--"] + sorted(paths), check=False)

    def hold(hits):
        fresh = {p: f for p, f in hits.items() if p not in held}
        unstage(fresh)
        held.update(fresh)
        for p, found in sorted(fresh.items()):
            print(f"safety commit: HELD BACK {held_line(p, found)}; the token is not shown; the file is not committed or "
                  f"pushed tonight, the rest is", flush=True)
            log("FLAGGED", f"{p} -- safety commit HELD BACK a token-shaped line, {held_line(p, found).split(': ', 1)[1]}; "
                           f"the file is not committed or pushed until the token is gone or the file is listed in "
                           f"skills/brain-log/token-allow.txt with a reason; the rest was committed")
            file_task(p, found)

    def refuse(e):
        run(["git", "reset", "-q"], check=False)
        log("FAILED", f"git: safety commit REFUSED, the token check could not read the staged changes: {e}")
        print(f"safety commit: REFUSED, the token check could not read the staged changes ({e}); nothing committed")
        return 2

    try:
        hold(staged_token_hits())
    except Exception as e:  # noqa: BLE001 -- a check that cannot run never lets a token through
        return refuse(e)
    staged = staged_paths()
    if not staged:
        print(f"safety commit: nothing committed tonight; every change was held back for a token-shaped line ({len(held)} file(s))")
        return 2
    n = len(staged)
    if held:
        why += "; held back for a token-shaped line: " + ", ".join(sorted(held))

    # This line is written before the commit so it travels in it. It claims the commit only; the push is
    # reported by its own line below once the result is known.
    follows = "push to origin main follows" if push_on else f"kept on this computer, not pushed: {why_off}"
    log("SYNCED", f"git: safety commit of {n} changed paths, {why}, as '{msg}'; {follows}")
    # The SYNCED and FLAGGED lines and any task just filed travel in the commit; the held files stay out, and anything
    # written since the first look is read again.
    run(["git", "add", "-A"])
    unstage(held)
    try:
        hold(staged_token_hits())
    except Exception as e:  # noqa: BLE001
        return refuse(e)
    if set(staged_paths()) & set(held):
        run(["git", "reset", "-q"], check=False)
        print("safety commit: REFUSED, a held-back file is still staged after the reset; nothing committed")
        return 2
    run(["git", "commit", "-q", "-m", msg, "-m",
         "Automatic 21:45 commit by skills/brain-log/safety_commit.py so an unrounded day never sits uncommitted. "
         "Rounds still owes the state files.\n\nCo-Authored-By: Claude Fable 5.1 <noreply@anthropic.com>"])
    kept = f"; {len(held)} file(s) held back for a token-shaped line" if held else ""
    if not push_on:
        print(f"safety commit: committed {n} changed paths as '{msg}' on this computer; not pushed: {why_off}{kept}")
        return 0
    push = run(["git", "push", "origin", "main"], check=False)
    if push.returncode != 0:
        reason = (push.stderr or push.stdout).strip().replace("\n", " ")[:200]
        log("FAILED", f"git: the safety commit '{msg}' is local only; git push origin main failed: {reason}")
        print(f"safety commit: committed {n} paths as '{msg}' but the push FAILED: {reason}{kept}")
        return 1
    print(f"safety commit: committed and pushed {n} changed paths as '{msg}'{kept}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
