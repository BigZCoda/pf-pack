# skills/brain-status/ -- one read of what a brain has, what version it runs, and what is switched on

**Contents.** The skill describes the status fields. A normal run of `status.py` writes a private report in `context/brain-status.json` and logs the check. `check.py` uses an empty temporary folder by default. Pass `--brain` only for an authorized read-only check of a specific folder.

**Authoritative or derivative.** The script is authoritative for how a brain's state is read. Its output, `context/brain-status.json`, is a dated snapshot: true as of its `_generatedAt`, never a current-state source after that.

**When to read.** Before checking local versions, features or recent activity. The owner decides whether to share a redacted summary.

**When NOT to read.** To apply an update (that is `skills/update/`), or to find out what happened in a session (that is the log and `context/active-session.md`).

**What does NOT belong here.** Any brain's `brain-status.json` (it lives in that brain's `context/`), the manifest cache (`context/.pack-manifest-cache.json`), and token or key files, which the check notes by presence only and never opens.

**Naming.** The spec is `brain-status-skill.md`; the script is `status.py`; the self-check is `check.py`.

**Last touched.** 2026-12-14 (0.1.1). Self-checks no longer look for another installation by name.
