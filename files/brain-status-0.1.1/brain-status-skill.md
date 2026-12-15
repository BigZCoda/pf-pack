---
name: brain-status
version: 0.1.1
description: >-
  One read of a brain's state: every pack component's installed version against the published pf-pack manifest,
  skills the manifest does not know, files changed or added inside folder components, which features are switched on
  (token, ledgers, registry, survey, hooks, viewer, setup), the last pull and push, the inbox, and log activity.
  Writes context/brain-status.json and prints a short summary. Use on "check my brain", "what version am I on",
  or "is anything out of date".
---

# brain-status: what this brain has, what version it runs, what is switched on

> **Version** 0.1.1 (2026-12-14). Runs in an installed brain.
> Standard library Python 3.10+, Windows and Mac. Nothing in it needs a key.

## Run it

From the brain root (on a Mac, `python3`):

```
python skills/brain-status/status.py
```

It writes `context/brain-status.json`, appends one log line (agent `brain-status`, action `LINTED`) through `skills/brain-log/log.py`, and prints a summary of about ten lines: components behind, components available but not installed, extras, customizations count, features on and off, last pull and push, inbox count, log activity.

Options: `--json` (print the JSON too), `--offline` (no network; the cached manifest is used if there is one), `--manifest <path-or-url>` (a local pf-pack checkout's `pf-pack-manifest.json`, or another URL), `--brain <folder>` (check another brain **read-only**: nothing is written into it, no JSON, no cache, no log line), `--out <file>` (where the JSON goes; with `--brain`, nowhere unless given).

Run the check when requested. For a local check use `--offline`. This skips the manifest download and the viewer probe.

**Worked when:** the last printed line says `wrote .../context/brain-status.json` and the log has a new `[brain-status] LINTED` line.

## Triggers

- "check my brain", "what version am I on", "is anything out of date", "what's switched on"
- A session start or review can request a check if the owner configured it.
- Before `/update`, to see what it would find. This skill only reads; `/update` applies.

## What the JSON means

| Key | What it holds |
|---|---|
| `_generatedAt`, `_generatedBy` | the clock when it ran, and the script and version that wrote it |
| `brain` | the brain's root folder name |
| `owner` | the name on CLAUDE.md's `**Inhabitant:**` line; a brain without that line falls back to `viewer/settings.json`'s `owner`; else `uninhabited` |
| `maintainerCopy` | true when `skills/brain-viewer/release.py` exists: the brain the components are released from, where local-newer is expected |
| `manifestSource` | `network:<url>`, `file:<path>`, `cache:... (fetched <when>)`, or `unavailable` |
| `manifestUpdatedAt` | the manifest's own `updatedAt`, null without one |
| `components[]` | one row per manifest entry: `present`, `installed` and `installedFrom` (component.json, the spec's `version:` frontmatter, or the registry line, in that order), `manifest`, `updateAvailable` (true, false, or null when either side is unknown), `kind` (`skill` or `folder`). A `-mentee` suffix compares as its base version. Without a manifest, every local skill with a version is listed with nulls |
| `extras[]` | installed skill folders outside the manifest |
| `customizations[]` | per folder component (`update: replace-folder`): `added` (files inside its installRoot the manifest does not list), `changed` (listed files whose sha256 differs, path only; a CRLF copy of an LF release counts as the same), `missing`. Computed only when a manifest is available. A folder component is replaced whole on update, so anything here is lost by design when it updates |
| `features` | `tokenFile` (presence of `PF App API.txt` at the root, never its contents, plus a count of other key files), `ledgers` (count and paths: the registry's `tasks` entries plus any `*-tasks.md` in the ledger shape), `registry` (`context/holon-registry.json`), `survey` (`inbox/survey-*.md`, where brain-survey writes), `hooks` (`.claude/settings.json` in the brain), `viewer` (installed, version from its component.json, and `answersOn8765`: a 1-second socket connect, no request, null when offline), `setupComplete` (SETUP.md's `SETUP COMPLETE` header; null without a SETUP.md), `lastPull` (newest `[ferryman] PULL` line), `lastPush` (newest `[ferryman] SYNCED` line pushing to the PF App), `lastGitPush`, `inbox` (count and names, readme.md excluded) |
| `activity` | log lines in the last 7 and 30 days (rotated months under `archive/ledgers/` included), the last line's date, and the last three distinct agents |

`answersOn8765` is a property of the machine, not the brain: if any viewer is running on this computer it reads true, whichever brain is checked.

## Where it is read

Treat `context/brain-status.json` as private. It can include the owner, filenames, local paths, recent log excerpts and activity. This tool never sends the report to ProspectForge. Keep the file out of Git and other sync services. If the owner wants to share a result, review the requested fields and provide only the approved summary.

## Safety rails

- Read-only except three writes in its own brain: `context/brain-status.json`, `context/.pack-manifest-cache.json` after a successful fetch, and one log line. `--brain` writes none of them.
- Online mode can request the manifest and check the local viewer port. Offline mode skips both. No PF App calls.
- Token and key files are checked by name only.
