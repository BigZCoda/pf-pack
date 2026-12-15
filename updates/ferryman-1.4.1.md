# ferryman 1.4.1 (2026-12-14)

Local app credentials stay out of chat. Personal examples have been removed and verification withholds credential fragments. The optional app mirror remains read-only.

## Apply from 1.4.0

Use the files mapped by the `ferryman` entry for 1.4.1 in the pack manifest. Compare the local files before merging. Keep owner-specific adaptations private. Never read the contents of a credential file during an update.

- In `skills/ferryman/pull.py` merge the new first-line reader and neutral naming comment. Preserve the owner's own local naming choices. A missing or malformed local credential must fail without printing its value.
- In `skills/ferryman/pipeline-verify.py` merge the redacted check 6. Report the affected path without credential fragments.
- Update `skills/ferryman/ferryman-skill.md`, `skills/ferryman/transcript-intake-runbook.md` and `pf-app-holon/ferryman-rules.md`. Keep the local mirror out of Git and sync. Never request a token in chat. Leave app data untouched. A full pull can include contacts and shared calls and requires separate approval.
- Keep the no-send behavior of `push.py`. For installations older than 1.4.0, apply the no-send migration from `updates/ferryman-1.4.0.md` first, including replacement of the old sender. Use the 1.4.1 no-send script and keep the adapter contract unchanged.

Confirm that `push.py` exits without reading credentials or contacting the app. Do not run a pull as a test. Set the skill and registry version to 1.4.1 and log the change. Existing installations must separately review their Git exclusions and sync settings. This update does not replace the shell.
