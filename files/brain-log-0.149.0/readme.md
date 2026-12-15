# skills/brain-log/ — the only correct way to write context/log.md

**What's in here.** `log.py`, the tool CLAUDE.md Section 7 requires every agent to use. It appends entries, validates the file, and rotates old months out. Its test is `log.test.py` (what happens when the PC's clock moves back; below). Beside it, `safety_commit.py`, the nightly commit the `Brain safety commit` task runs after the close (RULE 26), its test `safety_commit.test.py`, and `token-allow.txt`, the known fakes its token guard lets through. `__pycache__/` is build noise and is ignored.

**What it does.** `--append --agent <id> --action <VERB> --text "<what happened>"` writes one line and reads the system clock in the same call. There is deliberately no argument that accepts a timestamp. `--check` validates ordering, verbs and agent ids and runs automatically from the PostToolUse, Stop and SessionEnd hooks in the brain's own `.claude/settings.local.json` (project-scoped since 2026-10-14, so a session opened outside the brain does not run them). `--rotate` moves months before the current one into `archive/ledgers/YYYY-MM/`.

**Why it matters.** `context/dispatcher-cursor.md` bookmarks by timestamp, so a line stamped behind an advanced cursor is skipped forever and that work is never routed. Every observed instance of the drift came from an agent typing a clock by hand.

**Authoritative vs derivative.** Authoritative for how the log is written. The log itself is `context/log.md`; this folder holds only the instrument.

**When to read.** Before writing to the log by any other means, or when `--check` reports a break. Run `python skills/brain-log/log.py --help`, which carries the full rationale, the rotation contract and the monotonicity baseline.

**When NOT to read.** To find out what happened. That is the log, the hot cache and `context/active-session.md`.

**What does NOT belong here.** Log content, other skills' tools, and any wrapper that writes `context/log.md` without going through `log.py`.

**Naming.** One tool, named for what it does. A future helper takes a plain lowercase name in this folder.

**Last touched.** Nov 30, 2026 (what happens when the PC's clock moves back, and `log.test.py`) · Nov 16, 2026 (the safety commit's token guard and `token-allow.txt`) · Oct 21, 2026 (the safety commit's size guard, brain-central T-0097) · Sept 18, 2026 (readme created, librarian sweep LS-006).

## When the PC's clock moves back

Stamps are the PC's local time with no zone, so a time-zone change that moves the clock back leaves local time behind the log's last stamp until it catches up.

- **Up to 26 hours behind** (`HOLD_HOURS`, enough for any zone change): the append is not refused. The line is stamped with the log's last stamp, so the stamps never go down, and its text ends with `(clock behind the log: local 14:05)`, the real time (with the date when it is another day). `--append` says so on stderr and exits 0. Once the clock passes the last stamp, lines are stamped normally again.
- **More than 26 hours behind**: refused as an inversion, as before. That is a wrong clock or a line written ahead of it, not a zone change.
- **`--check`** treats a stamp ahead of the clock by up to 26 hours as information (the lines written before the change, and the held ones), not a break; further ahead is still IN THE FUTURE, and any stamp that goes down is still OUT OF ORDER.
- **The dispatcher** finds its place by the cursor's literal line, so lines held at the same stamp are all read. When that line is gone it falls back to the stamp, and that fallback now takes the cursor's own minute again (`>=`), so the held lines are not skipped.
- There is still no argument that accepts a timestamp.

Check it: `python skills/brain-log/log.test.py` (a scratch log in the temp folder and a stand-in clock inside the test; the PC's clock and the real log are never touched).

## Monthly rotation (added 2026-09-18)

`python skills/brain-log/log.py --rotate` moves every log line stamped **before the current month**
into `archive/ledgers/YYYY-MM/log-YYYY-MM.md`, one file per month, lines verbatim, and leaves
`context/log.md` holding its header, a managed pointer naming the months present, and the current
month. The same call rotates the second giant ledger's `## Run history` section into the same month
folders as `night-agent-observations-YYYY-MM.md`.

- **Why:** the live log passed **1.1 MB**, four times the ~262 KB read ceiling of the tool that reads
  it (night-agent obs#47). After the first rotation it is 585 KB (1,855 September lines) with 1,160
  lines archived across 2026-06, 2026-07 and 2026-08.
- **It refuses on a dirty `--check`.** Rewriting a file whose ordering is already broken is how a
  rotation turns a reported problem into a lost line.
- **It is idempotent** and it **reconciles and prints** the counts (before = live after + archived),
  so a lost line is loud rather than silent.
- **Runs at rounds step 10e.** `lint.py`'s **L19** is the standing check that it ran.
- **`--check` still validates the live file only** — that is what the three hooks call.
  **`--check --all`** validates the live file and every rotated month in order, plus the joins
  between them (a month may not overlap the next).
- **Readers reach back on their own:** `dispatch.py` reads the live file plus the months its window
  or its cursor line needs, the Brain Viewer's `log_lines(since)` does the same for every one of its
  readers, and lint's L8 and `newest_rounds_day` fall back to the covering month.
- **Active observations stay in the live ledger.** Evidence for one observation can span several
  months. Keep its weight history together and manage its size per entry.

**`--append` also warns (never refuses) on a bare basename.** A log line's first field is its path
field; `dispatch.py`'s `path_tokens()` accepts a bare token that carries a known extension, so
`push.py` counts as a file distinct from `skills/ferryman/push.py` and R3's touched-file counter
double-counts it. A refusal here would lose the log line, which is worse than a miscounted one,
so it warns to stderr and writes the line as given. **Log full repo-relative paths.**

## The safety commit's size guard (added 2026-10-21, brain-central T-0097)

`safety_commit.py` refuses, before it stages anything, when a file it would commit is **over 95 MB**: GitHub refuses a file over 100 MB on push. The guard looks at every file `git add -A` would take (tracked files changed since the last commit, and every new file git does not ignore, each one singly, even inside a new folder), and:

- **over 95 MB:** the run stops with exit 2 and commits nothing. Stdout names each file with its size (`safety commit: REFUSED, 1 file(s) over 95 MB, which GitHub refuses on push: deliverables/sample.zip (105.0 MB); ...`), and a real run writes one `FLAGGED` log line per file, opening with its path. Add the file to `.gitignore` or move it out of the brain; the next run commits the rest.
- **over 50 MB** (GitHub's warning size): the file is named on stdout and in the `SYNCED` line, and committed.
- `--dry-run` prints the same refusal or warning and writes nothing.

**The push is the person's choice (2026-11-11).** `nightly_backup` in `viewer/settings.json`, set by the switch *Send this brain to my GitHub each night* on the viewer's Settings page: with it false the night's commit is still made on the computer and nothing is pushed. A settings file that does not read counts as off; no file, or no such line, pushes as before.

## The safety commit's token guard (added 2026-11-16)

Ignoring known key files cannot catch a token pasted into another file. After staging, the tool reads the **added lines of the staged diff** for token shapes: `pf_tok_`, `pfk_`, `frt_`, `sk-ant-`, `sk-` and 20 or more characters, `hf_`, `sbp_`, `ghp_` and the other `gh*_`, `github_pat_`, `AIza`, `tly-`, a three-part JWT starting `eyJ`, and `Bearer` with 30 or more token characters. A match counts only when its random part looks random (a digit or both cases, and at least eight different characters), so `pf_tok_` followed by a run of x, `YOUR_TOKEN_HERE` and a kebab-case name never trip it.

- **On a hit** the file is unstaged and stays out of tonight's commit; **the rest is committed and pushed**, so the backup still happens. Stdout carries one loud line per file, `safety commit: HELD BACK <path>: line N (<prefix>)`, never the token; the log gets one `FLAGGED` line per file the same way; and Claude gets a task on `context/brain-central-tasks.md`, keyed `safety-commit:token:<path>`, which the next night repeats instead of filing again while it is open. The file stays on disk, untouched.
- **Known fakes** are listed in `skills/brain-log/token-allow.txt`: a path glob, ` | `, and the reason, one file per line. A line with no reason is ignored and named on stdout. It is not a blanket skip of test files: every file listed is one where a real token would also pass.
- When every change has a token, nothing is committed and the run exits 2. When the staged diff cannot be read, the run unstages everything, refuses and logs `FAILED`: a check that cannot run never lets a token through.
- `--dry-run` stages into a copy of the index, says what it would hold back, and leaves the real index, the log and the ledger alone.

Check it: `python skills/brain-log/safety_commit.test.py` (twenty-two tests against a scratch repo: dummy files of 60 to 141 MB with no remote, the switch and the token guard against a bare repository in the temp folder standing in for GitHub, with a stand-in ledger tool; the made-up tokens are put together at run time; nothing leaves the computer).

