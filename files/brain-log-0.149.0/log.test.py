#!/usr/bin/env python3
"""log.test.py -- log.py when the PC's clock moves back (2026-11-30, the month-end check).

The fixture moves the local clock back three hours, leaving it three hours
behind the log's last stamp. Before this test, every --append in those hours was refused as an inversion and
--check called the lines written before the move IN THE FUTURE.

Runs in-process on a scratch brain in the temp folder: BRAIN_ROOT names it before log.py is loaded, so the module's
LOG is the scratch context/log.md, and the module's clock (`datetime.now`) is replaced by a stand-in. The PC's clock is
never changed and the real log is never written. The dispatcher is loaded the same way, its LOG pointed at the scratch
file, and only its line selection (read_log, window) is called, so nothing is filed and no cursor is written.

  1. The clock three hours behind: three appends succeed, each stamped with the log's last stamp, so the stamps
     never go down, and each carries the marker with the real local time.
  2. The clock catching up: the next append is stamped normally, with no marker.
  3. A gap beyond the bound (a wrong clock, a stamp typed days ahead) is still refused as an inversion, nothing
     written; a gap just inside the bound is held.
  4. The dispatcher's window holds every line written while the clock was behind: with the cursor on the last line
     before the move, with the cursor advanced onto a held line, and when the cursor line is gone (the fallback by
     stamp).
  5. --check is clean on such a file while the clock is still behind and after it catches up; a real inversion and
     a stamp days ahead still fail.

    python skills/brain-log/log.test.py
"""
import contextlib
import importlib.util
import io
import os
import shutil
import sys
import tempfile
from datetime import datetime as _RealDatetime
from pathlib import Path

HERE = os.path.dirname(os.path.abspath(__file__))
BRAIN = os.path.dirname(os.path.dirname(HERE))
FAILS = []


def check(cond, what, detail=""):
    print(("ok   " if cond else "FAIL ") + what + (("  -- " + str(detail)[:600]) if (detail and not cond) else ""))
    if not cond:
        FAILS.append(what)


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class Clock:
    value = None


class FakeDatetime(_RealDatetime):
    """datetime with a now() the test sets. strptime and the rest are the real ones."""

    @classmethod
    def now(cls, tz=None):
        return Clock.value


def at(s):
    Clock.value = FakeDatetime.strptime(s, "%Y-%m-%d %H:%M")


HEAD = "# Brain Operations Log\n> scratch copy for log.test.py\n\n"
BEFORE = ("[2026-11-30 14:50] [claude-code] MODIFIED -- a/one.md -- written before the time change\n"
          "[2026-11-30 15:09] [magnets] CREATED -- a/two.md -- the last line before the clock moved back\n")
LAST_BEFORE = "[2026-11-30 15:09] [magnets] CREATED -- a/two.md -- the last line before the clock moved back"


def entries(path):
    with io.open(path, encoding="utf-8") as f:
        return [ln for ln in f.read().split("\n") if ln.startswith("[")]


def call(fn, *args):
    out, err = io.StringIO(), io.StringIO()
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        rc = fn(*args)
    return rc, out.getvalue(), err.getvalue()


root = tempfile.mkdtemp(prefix="brain-log-test-")
saved_env = os.environ.get("BRAIN_ROOT")
try:
    os.makedirs(os.path.join(root, "context"))
    log_path = os.path.join(root, "context", "log.md")
    with io.open(log_path, "w", encoding="utf-8", newline="") as f:
        f.write(HEAD + BEFORE)

    os.environ["BRAIN_ROOT"] = root
    lg = load("brain_log_under_test", os.path.join(HERE, "log.py"))
    check(os.path.normcase(os.path.abspath(lg.LOG)) == os.path.normcase(os.path.abspath(log_path)),
          "the module under test writes the scratch log, not the brain's", lg.LOG)
    if os.path.normcase(os.path.abspath(lg.LOG)) != os.path.normcase(os.path.abspath(log_path)):
        raise SystemExit("refusing to go on: the module points at %s" % lg.LOG)
    lg.datetime = FakeDatetime

    # ---- 1. three hours behind: held at the last stamp, marked with the real local time ----
    results = []
    for clock, text in (("2026-11-30 12:10", "c/three.md -- first line after the clock moved back"),
                        ("2026-11-30 12:40", "c/four.md -- second line, still behind"),
                        ("2026-11-30 14:30", "c/five.md -- third line, 39 minutes short of the last stamp")):
        at(clock)
        results.append((clock,) + call(lg.append, "claude-code", "MODIFIED", text))
    check(all(rc == 0 for _c, rc, _o, _e in results), "1 three appends with the clock 3 hours behind all succeed",
          [(c, rc, e) for c, rc, _o, e in results])
    lines = entries(log_path)
    check(len(lines) == 5, "1 every line is in the file (2 before, 3 held)", lines)
    stamps = [ln[1:17] for ln in lines]
    check(stamps == sorted(stamps), "1 the stamps never go down", stamps)
    check(stamps[2:5] == ["2026-11-30 15:09"] * 3, "1 each held line carries the log's last stamp", stamps)
    check(all("(clock behind the log: local %s)" % c[11:] in ln for (c, _r, _o, _e), ln in zip(results, lines[2:5])),
          "1 each held line carries the marker with the real local time", lines[2:5])
    check([ln.split(" -- ")[1] for ln in lines[2:5]] == ["c/three.md", "c/four.md", "c/five.md"],
          "1 the marker goes at the end, so the path field the dispatcher reads is unchanged", lines[2:5])
    check(all("clock" in e and "behind" in e for _c, _r, _o, e in results),
          "1 each held append says so on stderr", [e for _c, _r, _o, e in results])

    # ---- 5 (first half). --check while the clock is still behind: the earlier stamps are 2.5 hours ahead ----
    at("2026-11-30 12:40")
    problems, info, _stats = lg.check()
    check(problems == [], "5 --check is clean while the clock is still behind (the lines before the move are ahead of it)",
          problems)
    check(any("3 line(s) were stamped with the log's last stamp" in i for i in info),
          "5 --check says, as information, that 3 lines were held", info)
    with io.open(log_path, encoding="utf-8") as f:
        kept = f.read()
    with io.open(log_path, "a", encoding="utf-8", newline="") as f:
        f.write("[2026-11-30 15:09] [month-end] MODIFIED -- f/doc.md -- says lines are marked "
                "(clock behind the log: local HH:MM) when held\n")
    _p, info, _s = lg.check()
    check(any("3 line(s) were stamped with the log's last stamp" in i for i in info),
          "5 a line that only quotes the marker in its text is not counted as held", info)
    with io.open(log_path, "w", encoding="utf-8", newline="") as f:
        f.write(kept)

    # ---- 2. the clock catches up: normal stamps resume ----
    at("2026-11-30 15:20")
    rc, _o, err = call(lg.append, "claude-code", "MODIFIED", "c/six.md -- the clock is past the last stamp")
    lines = entries(log_path)
    check(rc == 0 and lines[-1].startswith("[2026-11-30 15:20] [claude-code] MODIFIED -- c/six.md")
          and "clock behind" not in lines[-1] and "behind" not in err,
          "2 once the clock passes the last stamp, lines are stamped normally with no marker", (rc, lines[-1], err))
    at("2026-11-30 15:20")
    rc, _o, _e = call(lg.append, "claude-code", "MODIFIED", "c/seven.md -- same minute as the last line")
    lines = entries(log_path)
    check(rc == 0 and lines[-1].startswith("[2026-11-30 15:20]") and "clock behind" not in lines[-1],
          "2 a line in the same minute as the last one is a normal line, not a held one", lines[-1])

    # ---- 5 (second half). --check after the clock caught up ----
    at("2026-11-30 15:30")
    problems, info, _stats = lg.check()
    check(problems == [], "5 --check is clean after the clock caught up", problems)

    # ---- 3. a gap beyond the bound is still refused; one just inside is held ----
    with io.open(log_path, encoding="utf-8") as f:
        before = f.read()
    at("2026-11-29 13:19")                       # 26 h 01 min behind 15:20
    rc, _o, err = call(lg.append, "claude-code", "MODIFIED", "d/far.md -- the clock is a day and more behind")
    with io.open(log_path, encoding="utf-8") as f:
        after = f.read()
    check(rc == 2 and "inversion" in err and after == before,
          "3 a clock 26 h 01 min behind the last stamp is refused as an inversion and nothing is written", (rc, err))
    at("2026-11-27 09:00")
    rc, _o, err = call(lg.append, "claude-code", "MODIFIED", "d/far.md -- the clock is days behind")
    with io.open(log_path, encoding="utf-8") as f:
        after = f.read()
    check(rc == 2 and "inversion" in err and after == before, "3 a clock days behind is refused, nothing written", (rc, err))
    at("2026-11-29 13:21")                       # 25 h 59 min behind
    rc, _o, _e = call(lg.append, "claude-code", "MODIFIED", "d/near.md -- just inside the bound")
    lines = entries(log_path)
    check(rc == 0 and lines[-1].startswith("[2026-11-30 15:20]")
          and "(clock behind the log: local 2026-11-29 13:21)" in lines[-1],
          "3 a clock 25 h 59 min behind is held, and a marker on another day names the day", (rc, lines[-1]))

    # ---- 4. the dispatcher sees every line written while the clock was behind ----
    dp = load("dispatch_under_test", os.path.join(BRAIN, "skills", "dispatcher", "dispatch.py"))
    dp.LOG = Path(log_path)
    log_lines, events = dp.read_log(None)
    held = [e["raw"] for e in events if "clock behind the log" in e["raw"]]
    check(len(held) == 4, "4 the dispatcher parses every held line as an event", [e["raw"] for e in events])

    win, flags = dp.window(events, log_lines, "2026-11-30 15:09", LAST_BEFORE)
    got = [e["raw"] for e in win]
    check(flags == [] and all(h in got for h in held) and len(got) == len(events) - 2,
          "4 cursor on the last line before the move: the window holds every later line, held ones included",
          (flags, got))

    first_held = held[0] if held else "(no held line was written)"
    win, flags = dp.window(events, log_lines, "2026-11-30 15:09", first_held)
    got = [e["raw"] for e in win]
    check(flags == [] and first_held not in got and all(h in got for h in held[1:]) and len(got) == len(events) - 3,
          "4 cursor advanced onto a held line: the lines held after it at the same stamp are still in the window",
          (flags, got))

    gone = "[2026-11-30 15:09] [claude-code] MODIFIED -- c/three.md -- a line edited away under the bookmark"
    win, flags = dp.window(events, log_lines, "2026-11-30 15:09", gone)
    got = [e["raw"] for e in win]
    check(len(flags) == 1 and all(h in got for h in held),
          "4 cursor line gone (fallback by stamp): the lines held at the cursor's stamp are still in the window",
          (flags, got))

    # ---- 5 (sanity). what --check must still catch ----
    with io.open(log_path, "w", encoding="utf-8", newline="") as f:
        f.write(HEAD + BEFORE + "[2026-11-30 12:10] [claude-code] MODIFIED -- e/typed.md -- a stamp typed behind\n")
    at("2026-11-30 16:00")
    problems, _info, _stats = lg.check()
    check(any("OUT OF ORDER" in p for p in problems), "5 a real inversion still fails --check", problems)
    with io.open(log_path, "w", encoding="utf-8", newline="") as f:
        f.write(HEAD + BEFORE + "[2026-12-05 09:00] [claude-code] MODIFIED -- e/typed.md -- a stamp typed days ahead\n")
    problems, _info, _stats = lg.check()
    check(any("IN THE FUTURE" in p for p in problems), "5 a stamp days ahead of the clock still fails --check", problems)
finally:
    if saved_env is None:
        os.environ.pop("BRAIN_ROOT", None)
    else:
        os.environ["BRAIN_ROOT"] = saved_env
    shutil.rmtree(root, ignore_errors=True)

print("\n%s" % ("ALL PASS" if not FAILS else "%d FAILED: %s" % (len(FAILS), "; ".join(FAILS))))
sys.exit(1 if FAILS else 0)
