#!/usr/bin/env python
"""tasks.py -- the project ledger: tasks and questions, one file per project, named by the holon registry.

WHY (asked for by the owner on 2026-09-04): a task list Claude writes to, one project file each, where tasks pass
between Claude and the user so the work is collaborative, and questions that need answers show up in the viewer with
their files linked, easy to answer, while the same agent keeps working on whatever it can until a question is
answered. Brain-side first; the viewer's Projects panel second; the PF App
merge third. The ledger is a declaration the viewer renders (derived never drawn); progress is counted at read time,
never stored.

THE FILE (one item per line, grouped under "## Milestone — <name>" headings; "## Inbox" is the default group):
  - [ ] T-0007 2026-09-04 @me · Get the cover's title font link · due:2026-09-06 · #design · → brain-viewer-holon/design-directions/references/
  - [x] T-0003 2026-09-04 @claude · Build the Holons panel · done:2026-09-04
  - [-] T-0009 2026-09-04 @claude · Restyle to the exact title face · blocked:Q-0002
  - [?] Q-0002 2026-09-04 @claude → @me · Which title face: the cover's exact one, or keep Grenze Gotisch? · → skills/brain-viewer/viewer-tokens.css
  - [a] Q-0001 2026-09-04 @claude → @me · May the viewer check boxes in this file? · answer:2026-09-04 yes, logged, same write path
  - [?] Q-0011 2026-09-09 @claude → @me · Should the workshop wait until training ends? · people:a-mentee · → people/a-mentee.md
  - [ ] T-0108 2026-09-10 @me · Put this down for a few days · until:2026-09-13
States: [ ] open · [x] done · [-] blocked · [?] question open · [a] question answered.
ON HOLD (2026-09-10). An
open task may carry `until:YYYY-MM-DD`: it is still open and still owed, it simply leaves the lists that ask for it now
(the home's Waiting on you, /projects, /people, the quest log) until that date, then comes back on its own. `hold` writes
the facet (three days by default, `--until` for a date), `reopen` clears it, `done` clears it with everything else, and
`list` leaves held items out unless `--held` is passed. A held item is not blocked: nothing is waiting on anyone else.
Since 2026-12-04 (brain-viewer T-0536) an open survey question (tagged `survey`) is held the same way; an answer clears
its `until:`. Any other question is answered, not held.
A DAY ON AN ITEM (2026-09-16, T-0150). `due:YYYY-MM-DD` is what the Brain Viewer's Today page reads into "Due today or
earlier", and it was the one facet with no verb behind it: a due date could only be set at birth, on `add`. `today` puts
one on an item that already exists -- the clock's own day with no argument, another day with `--due YYYY-MM-DD`, and
`--due none` (or `clear`) takes the day back off -- and `ask` now accepts `--due` so a question can be owed by a day the
same way a task is. It works on a task or a question, open or not; it does not change state, so a day on a done item is
a record, not a reopen. There is still no argument that accepts "today" as a literal: the clock is read at write time.
Segments split on " · ". Segment 0 = state, id, created date, owner (questions add "→ @to"). Segment 1 = the text.
Every later segment is one of: key:value (due, done, blocked, unblocked, until, answer, app, people, note, repeats, options), "→ link" (a path, a route, or a [[wikilink]]), "#tag".
`note:` is one line to keep in mind while doing the item; `→ link` on a DONE item is the result -- what it built -- and the Brain Viewer's timeline is those links read back.
A LINK IS ADDED, NOT SET (2026-10-21, brain-viewer T-0356). `link` and `done --link` ADD the links given to the ones the
item already carries; a link already there is not written twice, and a call that adds nothing writes nothing. On a done
item the links given lead (the result first, which is what the timeline reads); on an open item they follow the ones it
has. `--replace` sets the whole list instead (`link <id> --replace` with no --link clears it).
A LINK LANDS ON THE THREAD (2026-10-07, brain-central T-0136). When `link`, `done --link`, `add --link` or `ask --link`
sets links on an item that an in-progress project names in its `items` (for example, "sample T-0001" in context/in-progress.json),
every link that is a brain file on disk is added to that project's files through skills/in-progress/progress.py, once,
so the Brain Viewer's thread Files panel carries it with no hand step. Routes, URLs, folders and missing files are left
alone, a file already on the record is not added again, and the CLI prints one line per file added. Every ledger
rewrite goes through a temp file in the same folder and os.replace (T-0065, T-0087: a truncating open lost files).

FINDINGS (2026-09-17, piece 1 of deliverables/findings-routing-design-2026-09-17.md). The brain has six producers of
findings -- the night agent, brain-lint, the dispatcher, Extended Rounds, holon handoffs, the two inboxes -- and until
today none of them wrote to the ledgers, so the same finding was raised five nights running with nothing recording that
it had been raised before. The rule: every finding becomes a ledger item at birth, and a REPEAT is a note on the open
item, never a second item. Three things carry it, all built on machinery that already existed:
  `--source <slug>`  on add / ask -> the tag `#source:<slug>`: WHO found it (night-agent-86, brain-lint, dispatcher,
                     handoff, extended-rounds-2026-10). A plain slug: letters, digits, `-`, `_`; no `#`, no spaces.
  `--key <value>`    on add / ask -> the tag `#key:<value>`: the PRODUCER'S OWN stable id for the finding, so the next
                     run recognises its own work (`L12:people/a-mentee.md`, `R3:librarian`, `obs41`). Same rule plus
                     `/`, `:` and `.`. The match key is the producer's to choose and is meant to be conservative: when
                     in doubt it files a new item rather than repeating the wrong one.
  `repeat`           -> `repeats:N` on the item plus one dated line appended to its `note:` after " | ", so the
                     history of a standing finding reads in order on the item itself (what each verb does to a note
                     is in the readme, The file: `note` replaces, `repeat` and `done --note` append).
`list --source <prefix>` (prefix, so `--source night-agent` finds every run) and `list --key <value>` (exact) filter,
and `list --json` carries `source`, `key` and `repeats` on every item so the viewer's Findings view reads them without
re-parsing tags. `route <path>` answers WHICH LEDGER a finding belongs on -- the holon in the registry whose `path` is
the longest prefix of the file the finding names, brain-central when nothing matches -- so the six producers do not each
reimplement the mapping. Routing is read-only: it writes nothing and logs nothing.

A CALL-SCOPED ITEM (2026-09-18, viewer T-0192). `#call:<person-slug>` says the item is raised on that person's next
call: `--call <slug>` writes it on `add` / `ask`, `tag --call` on an item that exists, `list --call <slug>` reads it
(the readme's tag table says what the viewer and the call prep do with it).

A TAG ON AN ITEM THAT EXISTS (2026-09-18). Every tag could be written at birth and never afterwards, so re-scoping an
item meant hand-editing a ledger line. `tag <id> --tag <value>` adds one if it is absent, `--remove` takes one off, and
`--call <slug>` is the same verb with the slug validated into `call:<slug>`. Nothing else on the line moves.

THE POSE GATE (2026-10-05). `ask --to <the owner>` and `retext` on a question to the owner REFUSE a question the owner
cannot answer as written, and `check` FAILS on an open one (the rule is in the readme, How agents use it; the four tests
are the regexes below pose_reasons).

A TEXT TO JUDGE (2026-10-21, brain-central T-0184). A card that asks the owner to judge a short text (a purpose, a
sentence, a wording, a definition, a headline) carries that text set apart in quotes, as its own passage after a lead
that names it. The passage should be visually distinct from the question and its background.
`add` / `ask` / `retext` on an item addressed to the owner print a WARN when
its ask names such a text and no quoted passage of four words or more is on the card, and `check` counts it among the
COLD items. A WARN, never a refusal: the heuristic is rough (judge_reasons below).

THE CATEGORY OF AN ITEM FOR THE OWNER (2026-11-30, deliverables/question-categories-proposal-2026-11-30.md). An item
owned by the owner, or a question asked of him, carries `for:<category>`, one of decide, review, send, talk, do (a
question: decide or review only). `--for` sets it on add / ask / reassign, the `category` verb sets or changes it on an
item that exists, `list --for <category>` (or `--for none`) filters and narrows --json, and --json carries `category` on
every item. `add --owner <the owner>`, `ask --to <the owner>` and `reassign` to him are REFUSED without one, and the
refusal names where the item goes instead (route_help below). `talk` names exactly one person and writes that person's
call tag, so the call prep carries it. An item a person files in their own words (a question asked by a contact, or an
item whose #source: is a people/ card, as the sharing service files a partner's) arrives as written, as with the pose
gate. `check` counts the open owner items with no category and FAILS on one filed since the gate (CATEGORY_SINCE).

THE TAG TABLE, THE OWNER TABLE AND THE MILESTONES (2026-10-16). The readme is the one place the labelling rules are
written, so the tool reads it: `--tag` must be a tag in the readme's tag table (`test-*` by prefix; `call:`, `source:`
and `key:` through their own flags), `--owner`, `--to`, `--from` and `reassign --owner` must be an owner its owner table
allows (the brain's owner, @claude, @me, a people/ card by its slug, a listed team owner), and `--milestone` must name a
heading the ledger already has unless `--new-milestone` says it is new. Each refusal names what is allowed. With no
readable readme (a brain the tool was copied into without it) the tag and owner checks stand down rather than refuse
everything.

THE PRESSES ON A QUESTION (2026-10-05). The Brain Viewer answers a question with one press when it can name the choices,
and until today it could only guess them from the question's words; a three-way question that opened with "Should" was
drawn with Yes / No. A question may carry options:<a> | <b> | <c>, the presses as the asker names them, two to six short
phrases; the viewer draws exactly those and guesses only when the facet is absent. --options sets it on ask, the options
verb sets or clears it on a question that exists, and ask prints a WARN when the question sentence offers an "or" with
no options named. --json carries options on every item.

A PICK (2026-10-14, viewer 0.79.0). A question whose answer is a choice between things to look at carries a link per
option and the tag `pick`: options:Folio=deliverables/x/direction-1.html | Signal=deliverables/x/direction-2.html | none
of these. The part before `=` is the option's name (the press and the answer), the part after a brain-relative path to
the thing itself, never to a folder or its index; an option with no `=` stays plain. The Brain Viewer opens a pick's
workspace on its options side by side, each with its answer press under it. `ask --tag pick`, `options` on a pick and
`tag --tag pick` refuse a set in which fewer than two options carry a link, naming the ones that carry none; an answer
given as `Name=link` is written as the name.

PEOPLE (2026-09-09). An item may carry the people it concerns: `people:<slug>,<slug>`, each one a card in `people/` (validated on write;
no card, no tag -- the card is the truth about who exists, Correction #42). That is what routes a question to the person
it is about: the Brain Viewer's People panel shows a person's open questions and open @me tasks first, and answers them
there. `--people` sets the facet on `add` / `ask` and on the `people` action; `list --people <slug>` filters by it.
DATES COME FROM THE CLOCK AT WRITE TIME. There is no argument that accepts one (the log.py lesson).
Answering a question un-blocks every item that carries blocked:<that Q id>.

USAGE
  python skills/brain-tasks/tasks.py init   --project <holon-id> --name "Brain Viewer"      # create the file the registry names
  python skills/brain-tasks/tasks.py add    --project <holon-id> --owner @me --text "..." [--due YYYY-MM-DD] [--milestone "Design" [--new-milestone]] [--link <path>]... [--tag future]... [--people slug,slug] [--note "keep in mind..."] [--source brain-lint] [--key "L12:people/x.md"] [--call <slug>]
  python skills/brain-tasks/tasks.py ask    --project <holon-id> --to @me --text "..." [--from @claude] [--due YYYY-MM-DD] [--milestone ... [--new-milestone]] [--link ...]... [--tag ...]... [--people slug,slug] [--note "..."] [--source ...] [--key ...] [--call <slug>]
  python skills/brain-tasks/tasks.py people --project <holon-id> T-0003 --people a-mentor,a-teammate   # set who an existing item concerns ("" clears it)
  python skills/brain-tasks/tasks.py tag    --project <holon-id> T-0053 --call a-mentee    # this is raised on that person's next call: off the Today page, into their call prep
  python skills/brain-tasks/tasks.py tag    --project <holon-id> T-0053 --tag future [--remove]   # put a tag from the readme's table on an item that exists, or take one off
  python skills/brain-tasks/tasks.py options --project <holon-id> Q-0054 --options "keep | delete"   # the presses the viewer draws; "" clears them
  python skills/brain-tasks/tasks.py ask    --project <holon-id> --to @me --text "Which direction?" --tag pick --options "A=deliverables/x/a.html | B=deliverables/x/b.html | none of these"   # a pick: compared side by side
  python skills/brain-tasks/tasks.py done   --project <holon-id> T-0003 [T-0004 ...] [--link <what it built> [--replace]]
  python skills/brain-tasks/tasks.py link   --project <holon-id> T-0003 --link /glossary                  # ADD a link (on a done item it leads: the RESULT the timeline reads)
  python skills/brain-tasks/tasks.py link   --project <holon-id> T-0003 --link a.md --replace             # set the whole list instead; --replace alone clears it
  python skills/brain-tasks/tasks.py note   --project <holon-id> T-0050 --note "what to watch while testing this"  # set the keep-in-mind line on an item that exists
  python skills/brain-tasks/tasks.py retext --project <holon-id> T-0050 --text "the item, said again"             # rewrite ONLY the words of an item; its id, date, owner and every facet stay
  python skills/brain-tasks/tasks.py reassign --project <holon-id> T-0144 --owner @claude [--reason "why it moved"]  # move a TASK between owners; id, date, state and every facet stay (a question is not reassignable)
  python skills/brain-tasks/tasks.py category --project <holon-id> T-0150 --for review [--people <slug> | --call <slug>]   # what an item for the owner asks of him: decide, review, send, talk (one person, writes the call tag), do
  python skills/brain-tasks/tasks.py today  --project <holon-id> T-0150 [--due YYYY-MM-DD | --due none]  # put a day on an item: today by default, another day with --due, cleared with --due none
  python skills/brain-tasks/tasks.py hold   --project <holon-id> T-0108 [--until YYYY-MM-DD]   # put an open task down for a few days (default 3); it returns on its own
  python skills/brain-tasks/tasks.py reopen --project <holon-id> T-0003                        # also the way back from a hold
  python skills/brain-tasks/tasks.py block  --project <holon-id> T-0009 (--by Q-0002 | --reason "...")
  python skills/brain-tasks/tasks.py answer --project <holon-id> Q-0002 --text "..." [--by @me]
  python skills/brain-tasks/tasks.py repeat <id> --source night-agent-86 [--text "what it looks like this time"]   # a finding raised again: repeats:N + a dated line on the note
  python skills/brain-tasks/tasks.py repeat --key "L12:people/x.md" --source brain-lint [--text "..."]  # ...found by the producer's own key instead (exit 3 = no open item, exit 4 = more than one)
  python skills/brain-tasks/tasks.py route  <brain-relative path> [--json]                    # which ledger a finding about that file belongs on: "<holon-id>\t<ledger file>". Read-only
  python skills/brain-tasks/tasks.py list   [--project <holon-id>] [--open] [--owner @me] [--questions] [--people <slug>] [--call <slug>] [--source <prefix>] [--key <value>] [--for <category>|none] [--shared-with <name>|any] [--held] [--json]   # no --project = every registered ledger
  python skills/brain-tasks/tasks.py check  [--project <holon-id>]                            # every registered ledger; exit 2 on a broken line
--project resolves through context/holon-registry.json (the holon's "tasks" entry); --file <brain-relative path> bypasses it.
Every mutating call appends one MODIFIED line to context/log.md via log.py (agent = --agent, default brain-tasks).
The viewer's server imports this module and calls apply(); it never writes the file by hand.
"""
import argparse
import datetime as dt
import io
import json
import os
import re
import stat
import subprocess
import sys
import tempfile

HERE = os.path.dirname(os.path.abspath(__file__))
# CODE = the folder this tool ships in (<code>/skills/brain-tasks/tasks.py); BRAIN = the folder whose ledgers it writes.
# They are the same until someone points the viewer at another brain, which is what BRAIN_ROOT says (serve.py sets it
# from --brain before it imports this module, and log.py reads the same variable). Independent of the working directory.
CODE = os.path.dirname(os.path.dirname(HERE))
BRAIN = os.environ.get("BRAIN_ROOT") or CODE
REGISTRY = os.path.join(BRAIN, "context", "holon-registry.json")
LOG_PY = os.path.join(CODE, "skills", "brain-log", "log.py")   # the tool travels with the code; it logs into BRAIN's own log (BRAIN_ROOT, below)
PROGRESS_PY = os.path.join(CODE, "skills", "in-progress", "progress.py")   # the in-progress record's own writer (T-0136)
PEOPLE_DIR = os.path.join(BRAIN, "people")
# 0.48.0 of the viewer: the settings live in the brain's user layer, viewer/settings.json; the legacy place inside the
# viewer's code folder is still read for a brain the viewer has not been started on since the split.
VIEWER_SETTINGS = os.path.join(BRAIN, "viewer", "settings.json")
LEGACY_SETTINGS = os.path.join(BRAIN, "skills", "brain-viewer", "viewer-settings.json")
CODE_SETTINGS = os.path.join(CODE, "skills", "brain-viewer", "viewer-settings.json")
DEFAULT_OWNER = "@me"   # a brain with no `owner` setting answers to @me, never to one particular person


def owner_me():
    """The @name this brain treats as "me": viewer-settings.json's `owner` key, the same one the viewer reads -- the
    brain's own settings file first, the code copy's as the fallback. It is the DEFAULT and the label only -- an item's
    owner line stores whatever @name it was given, so a ledger written before the setting changed keeps reading exactly
    as it was written."""
    for ap in (VIEWER_SETTINGS, LEGACY_SETTINGS, CODE_SETTINGS):
        try:
            with open(ap, "r", encoding="utf-8-sig") as f:
                o = str(json.load(f).get("owner") or "").strip()
            if o:
                return "@" + o.lstrip("@")
        except Exception:
            continue
    return DEFAULT_OWNER


OWNER = owner_me()
SEP = " · "
STATES = {" ": "open", "x": "done", "-": "blocked", "?": "question", "a": "answered"}
ITEM_RE = re.compile(r"^- \[( |x|-|\?|a)\] ([TQ]-\d{4}) (\d{4}-\d{2}-\d{2}) (@[\w:.-]+)(?: → (@[\w:.-]+))?(?: · (.*))?$")
HEAD_RE = re.compile(r"^## (?:Milestone — )?(.+?)\s*$")
FIELD_KEYS = ("for", "due", "done", "blocked", "unblocked", "until", "answer", "app", "people", "note", "repeats", "options", "steps")
# THE CATEGORY OF AN ITEM FOR THE OWNER (2026-11-30): what it asks of him, stored as `for:<category>` and read into the
# item's `category`. The rule in words is in readme.md (The facets, and How agents use it); the five words are here.
CATEGORY_SEG = "for"
CATEGORIES = ("decide", "review", "send", "talk", "do")
QUESTION_CATEGORIES = ("decide", "review")      # a question to the owner is answered: a choice, or his words on a page
CATEGORY_SINCE = "2026-11-30"                   # the gate's first day: `check` fails on an uncategorized item filed since
OPTIONS_SEP = " | "
# THE STEPS ON A TASK (2026-10-16, viewer 0.86.0): what its owner does to finish it, each a short imperative line, in
# the `steps:` segment as `[ ] step one | [x] step two`. The Brain Viewer draws them under the item's words as a
# numbered list with a tick box each. The rule in words is in readme.md, The file; the numbers are here.
STEPS_SEP = " | "
STEPS_MAX = 12
STEP_CHARS = 200
STEP_RE = re.compile(r"^\[( |x|X)\]\s*(.*)$")
HOLD_DAYS = 3          # a few days (2026-09-10) when `hold` is given no date
SLUG_RE = re.compile(r"^[a-z0-9][a-z0-9.-]{0,60}$")
# A FINDING'S TWO TAGS (2026-09-17). `source:` is who found it, `key:` is that producer's own stable id for the finding.
# Both ride the tag segment that already existed, so no ledger line changes shape. A tag may not carry a space (the
# parser would stop reading it as a tag) nor a `#` (it is the tag marker), which is what these refuse.
SOURCE_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_-]{0,60}$")
KEY_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_./:-]{0,120}$")
SOURCE_TAG, KEY_TAG = "source:", "key:"
# A CALL-SCOPED ITEM (2026-09-18). Use `#call:<person-slug>` unless the item needs attention sooner. It is open and
# still owed, it simply belongs in that person's next call prep rather than on the Today page. It rides the tag segment
# that already existed, so no ledger line changes shape, and the slug is a people/ card like `people:` is.
CALL_TAG = "call:"
TAG_RE = re.compile(r"^[A-Za-z0-9][A-Za-z0-9_./:-]{0,120}$")
DEFAULT_LEDGER = ("brain-central", "context/brain-central-tasks.md")   # where a finding lands when no holon path claims it


class LedgerError(Exception):
    pass


def today():
    return dt.date.today().isoformat()


def registry():
    with io.open(REGISTRY, encoding="utf-8-sig") as f:
        return json.load(f)


def ledgers():
    """[(holon id, name, brain-relative ledger path)] for every holon whose registry row names a `tasks` file."""
    return [(h["id"], h.get("name", h["id"]), h["tasks"]) for h in registry().get("holons", []) if h.get("tasks")]


def purpose_of(rel):
    """THE PURPOSE FACET of the project whose ledger this is (2026-11-20): {text, set, by} off its registry row, or None.
    The row is the one place it is kept (skills/mentee-project/project.py purpose writes it); this only reads."""
    rel = str(rel or "").replace("\\", "/")
    try:
        rows = registry().get("holons", [])
    except (OSError, ValueError):
        return None
    h = next((x for x in rows if str(x.get("tasks") or "").replace("\\", "/") == rel), None)
    if not h or not str(h.get("purpose") or "").strip():
        return None
    return {"text": h["purpose"], "set": h.get("purposeSet"), "by": h.get("purposeBy")}


def resolve(project=None, file=None):
    """-> (absolute path, brain-relative path)."""
    if file:
        rel = file.replace("\\", "/")
        return os.path.join(BRAIN, rel.replace("/", os.sep)), rel
    for hid, _name, rel in ledgers():
        if hid == project:
            return os.path.join(BRAIN, rel.replace("/", os.sep)), rel
    raise LedgerError("holon %r has no `tasks` entry in context/holon-registry.json (add one, or pass --file)" % project)


def norm_owner(o):
    o = (o or "").strip()
    if not o:
        raise LedgerError("an owner is required (%s, @claude, a contact)" % OWNER)
    return o if o.startswith("@") else "@" + o


# ---- THE README IS WHAT THE TOOL READS (2026-10-16) ----
# skills/brain-tasks/readme.md is the one place the labelling rules are written, so the tag list and the owner list
# live there, in two tables whose header's first cell is `Tag` and `Owner`, and the tool parses them at the first
# write of a run. A tag the table does not carry, an owner the table does not allow, or a milestone the ledger does
# not have (without --new-milestone) is refused, naming what is allowed. The readme travels with the code (the pack,
# the team copy), so a mentee brain checks against the same tables; with no readable readme the two checks stand down.
README_MD = os.path.join(CODE, "skills", "brain-tasks", "readme.md")
_README_TABLES = None


def readme_tables():
    """{"tag": [first-cell tokens], "owner": [...]} from the readme's two tables; {} when the file is unreadable."""
    global _README_TABLES
    if _README_TABLES is not None:
        return _README_TABLES
    out = {}
    try:
        with io.open(README_MD, encoding="utf-8-sig") as f:
            lines = f.read().splitlines()
    except OSError:
        _README_TABLES = out
        return out
    # A table's header is the row right above its |---| line (2026-11-25): until then any row whose first cell read "owner"
    # started an owner table, so the readme's table of a task's facets, whose third row is `owner`, poured thirty facet
    # names into the list of who may own an item.
    cur, prev = None, None
    for line in lines:
        s = line.strip()
        if not s.startswith("|"):
            cur, prev = None, None
            continue
        cells = [c.strip() for c in s.strip("|").split("|")]
        if set(cells[0]) <= set("-: "):
            if cur is None and prev in ("tag", "owner"):
                cur = out.setdefault(prev, [])
            prev = None
            continue                                   # the |---| row under the header
        if cur is None:
            prev = cells[0].strip("*` ").lower()
            continue
        cur.extend(re.findall(r"`([^`]+)`", cells[0]))
    _README_TABLES = out
    return out


def defined_tags():
    """(exact tags, prefixes) the readme's tag table defines. `test-*` is the prefix `test-`; `call:<slug>` is the
    prefix `call:` (its value is a card, checked by norm_call)."""
    exact, prefixes = set(), []
    for tok in readme_tables().get("tag", []):
        t = tok.strip().lower()
        if t.endswith("*"):
            prefixes.append(t[:-1])
        elif "<" in t:
            prefixes.append(t.split("<", 1)[0])
        else:
            exact.add(t)
    return exact, prefixes


def check_tag(tag):
    """A --tag value against the readme's tag table. `source:` / `key:` / `call:` go through their own flags."""
    t = str(tag).strip().lower()
    for field, flag in ((SOURCE_TAG, "--source"), (KEY_TAG, "--key")):
        if t.startswith(field):
            raise LedgerError("a %s tag is written with %s, not --tag" % (field, flag))
    if t.startswith(CALL_TAG):
        return CALL_TAG + norm_call(t[len(CALL_TAG):])
    exact, prefixes = defined_tags()
    if not exact and not prefixes:
        return tag                                     # no readme to read: the check stands down
    if t in exact or any(t.startswith(p) and len(t) > len(p) for p in prefixes if p != CALL_TAG):
        return tag
    raise LedgerError("#%s is not a tag the readme defines; the tag table in skills/brain-tasks/readme.md has: %s. "
                      "Add a row there first (what it is for, what the viewer does with it), then write it"
                      % (t, ", ".join(sorted(exact) + [p + "*" for p in prefixes if p != CALL_TAG])))


def allowed_owners():
    """Every @name an item may be owned by or addressed to, lowercased: the brain's owner, @claude, @me, the names the
    readme's owner table lists outright, and every people/ card by its slug. None = no readme, stand down."""
    listed = [tok.strip().lower() for tok in readme_tables().get("owner", []) if tok.strip().startswith("@") and "<" not in tok]
    if not listed:
        return None
    return {OWNER.lower(), "@claude", DEFAULT_OWNER} | set(listed) | team_owners() | {"@" + s for s in known_people()}


def team_owners():
    """The @names of the people on this brain's team copy who can own a task here: `team_owners` in the viewer's
    settings, a list of short names (2026-11-11: it was a row of the readme's owner table, which ships with the code, so
    the readme named a person). Empty when the settings name none."""
    for ap in (VIEWER_SETTINGS, LEGACY_SETTINGS, CODE_SETTINGS):
        try:
            with open(ap, "r", encoding="utf-8-sig") as f:
                names = json.load(f).get("team_owners")
        except Exception:
            continue
        if isinstance(names, list):
            return {"@" + str(n).strip().lstrip("@").lower() for n in names
                    if re.match(r"^@?[a-z][a-z0-9-]*$", str(n).strip().lower())}
    return set()


def check_owner(o, what="--owner"):
    """norm_owner, then the readme's owner table (2026-10-16): the brain's owner, @claude, a card's slug, a listed team owner."""
    o = norm_owner(o)
    allowed = allowed_owners()
    if allowed is not None and o.lower() not in allowed:
        raise LedgerError("%s %s is not an owner this brain knows: %s, @claude, a people/ card by its slug (@a-mentee), or a team owner "
                          "named under team_owners in viewer/settings.json (skills/brain-tasks/readme.md, Who an item can be owned by)"
                          % (what, o, OWNER))
    return o


def check_milestone(parsed, milestone, new=False):
    """A --milestone names a heading the ledger has, or is marked new (2026-10-16). Inbox and none always pass."""
    ms = (milestone or "").strip()
    if not ms or ms == "Inbox" or new:
        return ms or None
    have = [g for g in parsed.get("order", []) if g != "Inbox"]
    if ms in have:
        return ms
    raise LedgerError("no milestone %r on this ledger (it has: %s); pass --new-milestone with it to start one"
                      % (ms, ", ".join(have) if have else "none yet"))


def clean(text):
    return " ".join(str(text or "").split()).replace(SEP, ", ")


LINE_REF_RE = re.compile(r"(?<!lint )\bL\d{2,4}\b")   # 2026-09-25: a transcript line ref is evidence for --link, never words he reads


def warn_line_refs(*texts):
    """A WARN, never a refusal: text or note carrying a transcript line reference outside a <!-- --> comment."""
    hit = next((m for m in (LINE_REF_RE.search(re.sub(r"<!--.*?-->", "", str(t), flags=re.S)) for t in texts if t) if m), None)
    if hit:
        sys.stderr.write("WARN: '%s' in --text/--note is a transcript line reference; the evidence goes in --link "
                         "(skills/brain-tasks/readme.md, How agents use it, 2026-09-25)\n" % hit.group(0))


# Describe and link references so each card can be read on its own. The checks are advisory.
# `check` counts open items for the legacy owner alias, and add / ask / retext print a WARN.
CORR_REF_RE = re.compile(r"(?:\bcorrections?\s+#?|(?<![\w#&])#)(\d{1,3})\b(?!\d)", re.I)
ITEM_ID_RE = re.compile(r"\b[TQ]-\d{4}\b")
EFFORT_RE = re.compile(r"\beffort\s*:|\bhalf an? (?:day|hour)\b|\b(?:an|one|two|three|a few|about an?|about \d+|~\s*\d+|\d+(?:\.\d+)?)\s*(?:-\s*\d+\s*)?"
                       r"(?:minutes?|mins?|hours?|hrs?|days?)(?: of (?:work|edits?|build(?:ing)?))?\b(?=[^.]*\b(?:effort|takes?|to build|of edits|of work)\b)"
                       r"|\b(?:takes?|about|roughly|~)\s*\d+\s*(?:minutes?|mins?|hours?|hrs?)\b", re.I)
_SENT_SPLIT = re.compile(r"(?<=[.?!])\s+")


def _sentence_of(text, pos):
    start = 0
    for m in _SENT_SPLIT.finditer(text):
        if m.end() > pos:
            return text[start:m.start()], pos - start
        start = m.end()
    return text[start:], pos - start


def cold_reasons(text, links=()):
    """Why a cold reader could not follow this item's words. Empty list = fine. Heuristic (2026-10-02, correction #98).
    - a correction number (#93, correction 93) is fine only when a link goes to the corrections file AND a clause follows
      it at once: '(', ':', ', which', ' that', ' on ', ' about ', ' says'.
    - an item id (T-0074, Q-0015) is fine only as '<a described thing of 4+ words> (ledger ID)' or 'ID (<3+ words>)'.
      Used inline as a noun ('per T-0074', 'blocked on Q-0015', 'brain-central T-0074') it is bare.
    - a time estimate ('Effort: an hour', 'half a day') is flagged; one is written only when quoted from a thing that ran."""
    t = re.sub(r"<!--.*?-->", "", str(text or ""), flags=re.S)
    out = []
    linked_corr = any(("corrections-log" in l or l.split("#", 1)[0].endswith("-brain.md")) for l in (links or ()))
    for m in CORR_REF_RE.finditer(t):
        after = t[m.end():m.end() + 10]
        clause = re.match(r"\s*(?:\(|:|,\s*which|\s+that\b|\s+on\b|\s+about\b|\s+says\b|,\s*the\b)", after, re.I)
        if not (linked_corr and clause):
            out.append("bare correction %s" % m.group(0).strip())
    for m in ITEM_ID_RE.finditer(t):
        sent, at = _sentence_of(t, m.start())
        before, after = sent[:at], sent[at + len(m.group(0)):]
        wrapped = re.search(r"\(\s*(?:[\w-]+\s+)?$", before) and re.match(r"\s*\)", after)
        described_before = wrapped and len(re.findall(r"[A-Za-z]{2,}", re.sub(r"\([^()]*$", "", before))) >= 4
        described_after = re.match(r"\s*\(([^()]*)\)", after) and len(re.findall(r"[A-Za-z]{2,}", re.match(r"\s*\(([^()]*)\)", after).group(1))) >= 3
        if not (described_before or described_after):
            out.append("bare id %s" % m.group(0))
    m = EFFORT_RE.search(t)
    if m:
        out.append("time estimate '%s'" % m.group(0).strip())
    return out


def warn_cold(text, links=()):
    """A WARN, never a refusal (2026-10-02, correction #98)."""
    r = cold_reasons(text, links)
    if r:
        sys.stderr.write("WARN: a cold reader cannot follow this item: %s. Write each reference out in a clause and --link "
                         "the file that holds it; state the ask first (skills/brain-tasks/readme.md, How agents use it, 2026-10-02)\n"
                         % "; ".join(r))


# ---- A TEXT TO JUDGE (2026-10-21, brain-central T-0184) ----
# The rule is in the readme (How agents use it, the cold-reader rules, rule 7). The ask is the question sentence (up to
# the first "?") or, with no "?" in the opening, the first 260 characters; a short text named there with a determiner
# ("this one-sentence purpose", "the new wording", "the draft headline") is a text he is asked to judge, and the card
# must carry it in quotes. Long forms (an email, a page, a document) are linked, not quoted, so they are not matched.
JUDGE_NOUN = (r"(?:purpose|sentence|sentences|wording|phrasing|definition|statement|tagline|headline|subject line|"
              r"slogan|blurb|one-liner)")
JUDGE_ADJ = r"(?:(?:one|two|three|single)[- ]sentence|draft|drafted|proposed|new|short|revised|rewritten|reworded|suggested|opening|closing|final)\s+"
# "this / that / these" + the noun (adjectives optional), or "the" + at least one adjective + the noun; a "line" counts
# only with an adjective ("the opening line", "this new line"), since a bare "that line" is as often a line on a drawing
JUDGE_NOUN_RE = re.compile(r"\b(?:this|that|these)\s+(?:" + JUDGE_ADJ + r"){0,3}" + JUDGE_NOUN + r"\b"
                           r"|\bthe\s+(?:" + JUDGE_ADJ + r"){1,3}" + JUDGE_NOUN + r"\b"
                           r"|\b(?:this|that|these|the)\s+(?:" + JUDGE_ADJ + r"){1,3}lines?\b", re.I)
QUOTED_RE = re.compile(r"[\"\u201c]([^\"\u201c\u201d]+)[\"\u201d]")


def judge_reasons(text):
    """Why a card that asks the owner to judge a text does not show him the text. Empty list = fine. Heuristic."""
    t = re.sub(r"<!--.*?-->", "", clean(text), flags=re.S)
    q = t.find("?")
    ask = t[:q] if 0 <= q < 400 else t[:260]
    m = JUDGE_NOUN_RE.search(ask)
    if not m:
        return []
    if any(len(re.findall(r"[\w'-]+", x)) >= 4 for x in QUOTED_RE.findall(t)):
        return []
    return ["it asks the owner to judge %r and no text on the card is set apart in quotes" % m.group(0).strip()]


def warn_judge(text):
    """A WARN, never a refusal (2026-10-21, brain-central T-0184)."""
    r = judge_reasons(text)
    if r:
        sys.stderr.write("WARN: %s. Put the exact words in quotes as their own passage after a lead that names them (The draft "
                         "purpose, in one sentence: \"...\"), and give any term from an app a defining clause "
                         "(skills/brain-tasks/readme.md, How agents use it, 2026-10-21)\n" % "; ".join(r))


# ---- THE POSE GATE (2026-10-05): a question the owner cannot answer as written is refused, not warned about ----
# The rule, its four tests and why it is a refusal rather than a WARN are in the readme (How agents use it); the regexes
# below are those four tests, and `check` FAILS (POSED) on an open question the gate would refuse. The mentee brains run
# the same tool with their own owner; the rule is the same there.
POSE_FIRST_WORDS = re.compile(r"^(?:accept|confirm|pick|choose|approve|rate|answer|say|name|decide|tell|read|check|mark|review|rank|sort|fill|write)\b", re.I)
POSE_FILING_RE = re.compile(
    r"\b(?:become|becomes|became|promot(?:e|ed|es|ion)|turn(?:ed|s)? (?:it|this|that) into|make (?:it|this|that))\b[^.?!]{0,60}"
    r"\b(?:a |an |the |its own |a standing )?(?:correction|rule|memory|observation)s?\b"
    r"|\b(?:correction|rule|memory|observation)s?\b[^.?!]{0,30}\bor\b[^.?!]{0,30}\b(?:archiv\w*|a rule|a correction|a memory|an observation)\b"
    r"|\barchiv(?:e|ed|es|ing) (?:it|this|that|the observation|the finding|the note|the entry)\b"
    r"|\b(?:a correction|a rule) or (?:a rule|a correction)\b", re.I)
POSE_MACHINERY_RE = re.compile(
    r"\bnight[- ]agent\b|\brun #?\d+\b|\bweight scale\b|\b\d\.\d on (?:its|a|the) 0 to 1\b|\bweight(?:ed)? (?:of|at) 0\.\d\b"
    r"|\bobs ?#?\d+\b|\bbrain-lint\b|\blint (?:L\d+|check|run|line)\b|\bdispatcher\b|\blibrarian\b|\bhot cache\b|\bstate files?\b"
    r"|\b(?:the|a|this|that|its|one) (?:[\w/-]+ )?finding\b|\bfindings\b|\brepeats?:\s*\d|\bmemory rule\b|\bauto-memory\b|#source:|#key:", re.I)
POSE_AUTOMATED = ("night-agent", "brain-lint", "dispatcher", "librarian", "ai-tools-scout", "scout", "brain-close", "safety-commit", "cron")
POSE_HELP = ("this question cannot be put to the owner as written:\n  %s\n"
             "  The pose gate is in skills/brain-tasks/readme.md, How agents use it: rewrite it so he can answer it cold, or decide it yourself when it is Claude's own call.")


def pose_reasons(text, to, source=None, asker=None):
    """Why a question may not be put to the owner as written. Empty list = fine. Only questions addressed to OWNER are
    checked; a question to @claude or to another person is not his to read. A question another PERSON asks the owner
    (asker: a contact, never @claude) is that person's own words, as a shared space brings them in: the gate keeps
    Claude's and an automated producer's questions answerable, it does not rewrite a person (2026-11-09)."""
    if norm_owner(to or OWNER) != OWNER:
        return []
    if asker and norm_owner(asker) not in ("@claude", OWNER):
        return []
    t = re.sub(r"<!--.*?-->", "", clean(text), flags=re.S)
    out = []
    if "?" not in t[:260] and not re.search("(^|[^A-Za-z])yes or no(?![A-Za-z])", t[:260], re.I) and not POSE_FIRST_WORDS.match(t):
        out.append("the question is not in the first sentence (no '?' in the first 260 characters)")
    probe = re.sub(r"\baccept (?:this|it) as a standing rule\b", "accept this", t, flags=re.I)
    m = POSE_FILING_RE.search(probe)
    if m:
        out.append("it asks the owner to choose among Claude's filing categories (%r); that choice is Claude's, or state the rule itself and ask yes or no" % m.group(0).strip())
    m = POSE_MACHINERY_RE.search(t)
    if m:
        out.append("it names Claude's machinery (%r); say what happened, not which agent or file noticed it" % m.group(0).strip())
    src = str(source or "").strip().lower()
    if src and src.startswith(POSE_AUTOMATED):
        out.append("it comes from an automated producer (%s): file a task Claude owns, text beginning 'Pose to the owner: ', and the session poses it" % src)
    return out


def question_to_owner_open(it):
    return it["kind"] == "question" and it["mark"] == "?" and norm_owner(it.get("to") or OWNER) == OWNER


# ---- THE CATEGORY GATE (2026-11-30): classify work by what it requires of the owner. ----
# See the readme, How agents use it and The facets.

def is_owner(o):
    """True when @name is the brain's owner: the settings' owner, or @me (which only ever means the owner)."""
    o = str(o or "").strip().lower()
    return bool(o) and ("@" + o.lstrip("@")) in (OWNER.lower(), DEFAULT_OWNER)


def filed_by_person(source=None, asker=None):
    """An item a person put on the owner's list in their own words: a question asked by a contact (never @claude, never
    the owner), or an item whose #source: is a people/ card (the sharing service files a partner's that way). It
    arrives as written, as the pose gate lets it (2026-11-09); the session gives it a category afterwards."""
    if asker and not is_owner(asker) and norm_owner(asker).lower() != "@claude":
        return True
    s = str(source or "").strip().lower()
    return bool(s) and s in known_people()


def routing_cards():
    """Up to two people/ cards to name in the routing line, so the example is this brain's own: the team's (a short
    name under team_owners that begins a card's slug), then whoever owns the most tasks across the ledgers."""
    cards = known_people()
    out = []
    for t in sorted(team_owners()):
        short = t.lstrip("@")
        hit = sorted(c for c in cards if c == short or c.startswith(short + "-"))
        if hit and hit[0] not in out:
            out.append(hit[0])
    counts = {}
    try:
        for _hid, _n, rel in ledgers():
            ap_ = os.path.join(BRAIN, rel.replace("/", os.sep))
            if not os.path.isfile(ap_):
                continue
            for m in re.finditer(r"^- \[[ x-]\] T-\d{4} \d{4}-\d{2}-\d{2} @([a-z0-9.-]+)", read(ap_), re.M):
                if m.group(1) in cards:
                    counts[m.group(1)] = counts.get(m.group(1), 0) + 1
    except Exception:                                          # noqa: BLE001 -- a refusal never fails on its example
        pass
    for c, _n in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0])):
        if c not in out:
            out.append(c)
    return ["@" + c for c in out[:2]]


def route_help():
    """The routing table, in the two lines every category refusal ends with."""
    cards = routing_cards()
    return ("Where none fits, it does not go to %s: Claude's own work to @claude; a teammate's or another person's to them "
            "by their card (%s); another person's answer as a question for their call (ask --to @<card> --call <card>); "
            "work still waiting on a reply or an event filed with the category it will have and held to its day (hold --until); "
            "a command's text is never on an item: it goes in the chat as a code block, and the item that says to run the one in "
            "the chat is a do. (skills/brain-tasks/readme.md, How agents use it)"
            % (OWNER, ", ".join(cards) if cards else "@<their-card>"))


def norm_category(value, kind="task"):
    """--for -> one of the five, lowercased; a question takes decide or review only. None when nothing was given."""
    s = str(value or "").strip().lower()
    if not s:
        return None
    allowed = QUESTION_CATEGORIES if kind == "question" else CATEGORIES
    if s not in allowed:
        if kind == "question" and s in CATEGORIES:
            raise LedgerError("a question to %s is decide or review, not %s: a %s is a task for him (add --owner %s --for %s)\n  %s"
                              % (OWNER, s, s, OWNER, s, route_help()))
        raise LedgerError("--for %r is not a category; an item for %s carries one of: %s%s\n  %s"
                          % (s, OWNER, ", ".join(CATEGORIES), " (a question: decide or review)" if kind == "question" else "", route_help()))
    return s


def need_category(value, kind="task"):
    """The gate on an item for the owner: a category, or the refusal with the routing table."""
    got = norm_category(value, kind)
    if not got:
        raise LedgerError("an item for %s carries --for, one of: %s (a question to him: decide or review only).\n  %s"
                          % (OWNER, ", ".join(CATEGORIES), route_help()))
    return got


def talk_person(people, call=None):
    """`talk` is settled with one person: -> (people list, that person's slug). --people names them, or --call when no
    --people is given; both given must agree. The call tag that follows puts the item in that person's call prep."""
    who = list(people or [])
    c = norm_call(call) if call not in (None, "") else None
    if not who and c:
        who = [c]
    if len(who) != 1:
        raise LedgerError("talk is something to settle with ONE person: name them with --people <card> (it %s); "
                          "a group conversation is split per person, or is a decide" % ("names %d" % len(who) if who else "names nobody"))
    if c and c != who[0]:
        raise LedgerError("talk names %s, and --call names %s: the call it is raised on is that person's own" % (who[0], c))
    return who, who[0]


def category_override(it, cat, people=None, call=None):
    """The facets a category puts on an item that exists -> the override for rewrite(): `category`, and for `talk` the one
    person (from --people, --call, or the item's own) with their call tag in place of any other; leaving `talk` takes off
    the call tag it wrote. people / call are the values the verb was given (None when not given)."""
    out = {"category": cat}
    tags = list(it.get("tags") or [])
    who = norm_people(people) if people not in (None, "", []) else None
    if cat == "talk":
        got, slug = talk_person(who if who is not None else ([] if call not in (None, "") else list(it.get("people") or [])), call)
        out["people"] = got
        out["tags"] = [t for t in tags if not t.startswith(CALL_TAG)] + [CALL_TAG + slug]
        return out
    if call not in (None, ""):
        raise LedgerError("--call goes with talk (the person it is settled with); to raise a %s on someone's call, tag it "
                          "afterwards with tag --call <card>" % cat)
    if who is not None:
        out["people"] = who
    if it.get("category") == "talk" and it.get("call"):
        out["tags"] = [t for t in tags if t != CALL_TAG + it["call"]]
    return out


def owner_item_open(it):
    """Open items the owner owes: open, blocked or held tasks he owns, and open questions asked of him."""
    if it["kind"] == "question":
        return it["mark"] == "?" and is_owner(it.get("to"))
    return it["mark"] in (" ", "-") and is_owner(it.get("owner"))


def category_problem(it):
    """Why an open owner item fails the category rule, or None: no category, or one that is not one of the five."""
    c = it.get("category")
    if not c:
        return "no category"
    allowed = QUESTION_CATEGORIES if it["kind"] == "question" else CATEGORIES
    if c not in allowed:
        return "category %r is not one of %s" % (c, ", ".join(allowed))
    return None


def known_people():
    """The slugs that have a card in people/. The cards are the truth about who exists (Correction #42); an item may only
    carry someone who has one, so a typo becomes a refusal instead of a person nobody can open."""
    try:
        return {fn[:-3] for fn in os.listdir(PEOPLE_DIR) if fn.endswith(".md") and fn != "readme.md"}
    except OSError:
        return set()


def norm_people(value):
    """--people "a,b" (or a list of either) -> a deduped, validated list of people/ slugs, order kept."""
    if value in (None, "", []):
        return []
    out = []
    for chunk in (value if isinstance(value, (list, tuple)) else [value]):
        for s in str(chunk).split(","):
            s = s.strip().lower()
            if not s:
                continue
            if not SLUG_RE.match(s):
                raise LedgerError("%r is not a people/ slug (lowercase, hyphens, the card's filename without .md)" % s)
            if s not in out:
                out.append(s)
    known = known_people()
    missing = [s for s in out if s not in known] if known else []
    if missing:
        raise LedgerError("no card in people/ for: %s -- add the card first, or fix the slug" % ", ".join(missing))
    return out


def norm_source(value, required=True):
    """--source -> the slug stored as the `#source:<slug>` tag: WHO found this (2026-09-17). Plain: letters, digits, `-`
    and `_`. A `#` or a space is refused because both break the tag segment -- the design doc's own `night-agent#86`
    is exactly the value this catches, and the producer writes `night-agent-86` instead."""
    s = str(value or "").strip()
    if not s:
        if required:
            raise LedgerError("--source is required (who found it: night-agent-86, brain-lint, dispatcher, handoff, extended-rounds-2026-10)")
        return None
    if not SOURCE_RE.match(s):
        raise LedgerError("--source wants a plain slug -- letters, digits, - and _, no '#' and no spaces -- not %r" % s)
    return s


def norm_key(value, required=True):
    """--key -> the value stored as the `#key:<value>` tag: the PRODUCER'S stable id for a finding, so its next run can
    recognise its own work and `repeat` it instead of filing a second item. Source's rule plus `/`, `:` and `.`, which
    is what lets a key name the file it is about (`L12:people/a-mentee.md`, `R3:librarian`, `obs41`)."""
    s = str(value or "").strip()
    if not s:
        if required:
            raise LedgerError("--key is required (the producer's own id for the finding, e.g. L12:people/a-mentee.md)")
        return None
    if not KEY_RE.match(s):
        raise LedgerError("--key wants the producer's id -- letters, digits and - _ . / : -- no '#' and no spaces -- not %r" % s)
    return s


def norm_call(value, required=True):
    """--call -> the people/ slug stored as the `#call:<slug>` tag: this item is raised on THAT PERSON'S next call, so it
    belongs in their call prep and not on the Today page (2026-09-18, viewer T-0192). One person, validated against
    people/ exactly the way `people:` is -- no card, no tag -- because the call prep is keyed by the slug."""
    s = str(value or "").strip().lower()
    if not s:
        if required:
            raise LedgerError("--call wants the people/ slug whose call this is raised on (e.g. --call a-mentee)")
        return None
    got = norm_people(s)
    if len(got) != 1:
        raise LedgerError("--call names ONE person's call, not %d (a group call has no single slug; leave it untagged)" % len(got))
    return got[0]


def norm_tag(value):
    """One #tag value as it is stored on the line (no leading '#'). A space or a '#' is refused: the parser reads a tag
    as a single segment starting with '#', so either would split the line into something else."""
    s = str(value or "").strip().lstrip("#")
    if not s:
        raise LedgerError("--tag is required (the tag to add or remove, without the '#')")
    if not TAG_RE.match(s):
        raise LedgerError("--tag wants a plain tag -- letters, digits and - _ . / : -- no '#' and no spaces -- not %r" % value)
    return s


def norm_tags(tags, source=None, key=None, call=None):
    """The #tag list for a new item: the finding tags first (source:, then key:), then the call tag, then whatever --tag
    gave, deduped and order kept. Validation happens here, so a malformed source never reaches a ledger line."""
    out = []
    for t in ([SOURCE_TAG + norm_source(source) if source not in (None, "") else None,
               KEY_TAG + norm_key(key) if key not in (None, "") else None,
               CALL_TAG + norm_call(call) if call not in (None, "") else None]
              + [check_tag(norm_tag(t)) for t in (tags or [])]):
        if t and t not in out:
            out.append(t)
    return out


def norm_rel(path_):
    """A brain-relative path, said one way: forward slashes, no leading ./ or /."""
    p = str(path_ or "").replace("\\", "/").strip()
    while p.startswith("./"):
        p = p[2:]
    return p.lstrip("/")


def route(path_):
    """WHICH LEDGER a finding about this file belongs on -> (holon id, brain-relative ledger path). The holon in
    context/holon-registry.json that names a `tasks` file and whose `path` is the LONGEST prefix of the given path wins;
    nothing matching is brain-central. Exposed as `tasks.py route <path>` so the night agent, brain-lint, the dispatcher
    and the handoff writer do not each reimplement the same ten lines (findings-routing design, 2026-09-17, piece 1).
    Read-only: it touches no file and writes no log line."""
    p = norm_rel(path_)
    best_len, best = -1, None
    for h in registry().get("holons", []):
        if not h.get("tasks"):
            continue
        hp = norm_rel(h.get("path")).rstrip("/")
        if not hp:
            continue
        if p == hp or p.startswith(hp + "/"):
            if len(hp) > best_len:
                best_len, best = len(hp), h
    if best:
        return best["id"], norm_rel(best["tasks"])
    for h in registry().get("holons", []):
        if h.get("id") == DEFAULT_LEDGER[0] and h.get("tasks"):
            return h["id"], norm_rel(h["tasks"])
    return DEFAULT_LEDGER


def open_by_key(key, project=None, file=None):
    """[(holon id, brain-relative path, absolute path, item)] for every OPEN item carrying `#key:<key>`. "Open" is the
    same set `list --open` shows: a task not done, or a question not answered. Scoped to one ledger when --project or
    --file says so, every registered ledger otherwise -- a producer's key is meant to be unique across the brain."""
    targets = [(project, file)] if (project or file) else [(hid, None) for hid, _n, _r in ledgers()]
    hits = []
    for proj, fil in targets:
        path, rel = resolve(proj, fil)
        if not os.path.isfile(path):
            continue
        for it in parse(read(path))["items"]:
            if it.get("key") == key and it["mark"] in " -?":
                hits.append((proj, rel, path, it))
    return hits


def norm_links(value):
    """--link "..." (repeatable) -> the item's `→ link` list, in the order given. A link is stored VERBATIM -- a route the
    viewer navigates to ("/glossary", "/reader?path=..."), a brain-relative path, or a [[wikilink]] -- so nothing is
    resolved here. The one refusal is a link carrying the segment separator, which would split the line into two fields.
    A value that is several file paths joined by commas ("a.md,b.md") is split into one link each (2026-12-04, brain-central
    T-0325: three pf-build items carried one comma-joined link that the viewer drew as one chip opening nothing); a route
    with a query or a [[wikilink]] is kept whole, and so is any value whose pieces do not all look like paths."""
    out = []
    pieces = []
    for l in (value if isinstance(value, (list, tuple)) else [value]) if value not in (None, "", []) else []:
        l = " ".join(str(l).split())
        if "," in l and "?" not in l and "[[" not in l:
            parts = [p.strip() for p in l.split(",") if p.strip()]
            if len(parts) > 1 and all(" " not in p and (p.startswith("/") or "." in p.rsplit("/", 1)[-1]) for p in parts):
                pieces.extend(parts)
                continue
        pieces.append(l)
    for l in pieces:
        if not l:
            continue
        if SEP.strip() in l and SEP in l:
            raise LedgerError("a link may not contain %r (it separates the segments of the line): %s" % (SEP, l))
        if l not in out:
            out.append(l)
    return out


def merge_links(have, given, lead=False):
    """The links an item carries after `link` / `done --link` without --replace (2026-10-21, brain-viewer T-0356): what it
    had plus what was given, each once. lead=True (a done item) puts the given links first, so the result is what the
    timeline reads; otherwise they follow the ones it had, in the order given."""
    have, given = list(have or []), list(given or [])
    if lead:
        return given + [l for l in have if l not in given]
    return have + [l for l in given if l not in have]


# ---------------- parse ----------------

def parse_item(line, n, group):
    m = ITEM_RE.match(line)
    if not m:
        return None
    st, iid, created, owner, to, rest = m.groups()
    it = {"state": STATES[st], "mark": st, "id": iid, "kind": "question" if iid.startswith("Q") else "task",
          "created": created, "owner": owner, "to": to, "text": "", "due": None, "done": None, "blocked": None,
          "unblocked": None, "until": None, "answer": None, "answered": None, "app": None, "note": None, "options": None, "steps": None, "people": [], "links": [], "tags": [],
          "repeats": None, "source": None, "key": None, "call": None, "category": None, "milestone": group, "line": n}
    segs = rest.split(SEP) if rest else []
    if segs:
        it["text"] = segs[0].strip()
    for s in segs[1:]:
        s = s.strip()
        if not s:
            continue
        if s.startswith("→ "):
            it["links"].append(s[2:].strip()); continue
        if s.startswith("#") and " " not in s:
            it["tags"].append(s[1:]); continue
        k, colon, v = s.partition(":")
        if colon and k in FIELD_KEYS:
            v = v.strip()
            if k == "answer":
                d, _, txt = v.partition(" ")
                it["answered"], it["answer"] = d, txt.strip()
            elif k == "people":
                it["people"] = [s.strip().lower() for s in v.split(",") if s.strip()]
            elif k == CATEGORY_SEG:
                it["category"] = v.lower() or None      # what an item for the owner asks of him (2026-11-30)
            else:
                it[k] = v
            continue
        it["text"] = (it["text"] + SEP + s) if it["text"] else s    # a stray segment stays with the text
    # The two finding tags, lifted to top-level fields so the viewer and every producer read them without re-parsing
    # tags (2026-09-17). They are STILL tags on the line -- nothing here writes -- so `retext`, `done`, `reassign` and
    # every other verb that rewrites through fields_of() carry them along the way they already carried `#design`.
    it["source"] = next((t[len(SOURCE_TAG):] for t in it["tags"] if t.startswith(SOURCE_TAG)), None)
    it["key"] = next((t[len(KEY_TAG):] for t in it["tags"] if t.startswith(KEY_TAG)), None)
    # the call this item is raised on, lifted the same way (2026-09-18, T-0192): the Brain Viewer's Today page leaves a
    # call-scoped item out and the person's call prep carries it, and both read this field rather than re-parsing tags.
    it["call"] = next((t[len(CALL_TAG):] for t in it["tags"] if t.startswith(CALL_TAG)), None)
    return it


def parse(text):
    lines = text.replace("\r\n", "\n").split("\n")
    groups, order, errors, header = {}, [], [], []
    cur = None
    for n, line in enumerate(lines, 1):
        h = HEAD_RE.match(line)
        if h:
            cur = h.group(1).strip()
            if cur not in groups:
                groups[cur] = []; order.append(cur)
            continue
        if line.startswith("- ["):
            g = cur or "Inbox"
            it = parse_item(line, n, g)
            if not it:
                errors.append("line %d does not parse as an item: %s" % (n, line[:120])); continue
            if g not in groups:
                groups[g] = []; order.append(g)
            groups[g].append(it)
        elif cur is None:
            header.append(line)
    items = [it for g in order for it in groups[g]]
    ids = [it["id"] for it in items]
    for d in sorted({i for i in ids if ids.count(i) > 1}):
        errors.append("duplicate id %s" % d)
    for it in items:
        if it["kind"] == "question" and it["mark"] not in "?a":
            errors.append("%s: a Q id with a task state [%s]" % (it["id"], it["mark"]))
        if it["kind"] == "task" and it["mark"] in "?a":
            errors.append("%s: a T id with a question state [%s]" % (it["id"], it["mark"]))
        for k in ("created", "due", "done", "until", "answered"):
            if it.get(k):
                try:
                    dt.date.fromisoformat(it[k])
                except ValueError:
                    errors.append("%s: bad %s date %r" % (it["id"], k, it[k]))
        # repeats:N -> an int, 0 when the segment is absent (2026-09-17). Normalised here rather than in parse_item so a
        # non-number is a FORMAT ERROR the way a bad date is, instead of a count that silently reads as none.
        r = it.get("repeats")
        if r in (None, ""):
            it["repeats"] = 0
        elif str(r).strip().isdigit():
            it["repeats"] = int(str(r).strip())
        else:
            errors.append("%s: bad repeats %r (it counts times raised, so a whole number)" % (it["id"], r))
            it["repeats"] = 0
        # steps:[ ] a | [x] b -> a list of {text, done} (2026-10-16). Lenient on read: a step written by hand with no
        # mark is an unticked step; the tool's own refusals (count, length, an id alone) apply on write.
        it["steps"] = steps_list(it.get("steps")) or None
    return {"header": header, "order": order, "groups": groups, "items": items, "errors": errors, "lines": lines}


def is_survey(it):
    """A question tagged `survey`: a page of statements answered on its own page, its one question answered by Finish."""
    return it.get("kind") == "question" and any(str(t).lower() == "survey" for t in (it.get("tags") or []))


def is_held(it, ref_date=None):
    """True while an open task is on hold: it carries an `until:` date that has not arrived. On the day itself it is back.
    A done or blocked item is never held -- hold is only ever "not now, and not because of anyone else". A question is
    answered, not held, with one exception since 2026-12-04 (brain-viewer T-0536, the owner: "Survey does not allow me to
    put it on hold or reply, make sure that they have those functions"): an open survey question, a page of statements
    too long to press through on any one day, is held the way a task is."""
    if not (it.get("until") and it["until"] > (ref_date or today())):
        return False
    return bool((it.get("mark") == " " and it.get("kind") != "question") or (it.get("mark") == "?" and is_survey(it)))


def summary(parsed, ref_date=None):
    """Counts for a progress view. Derived at read time, never stored."""
    ref = ref_date or today()
    tasks = [i for i in parsed["items"] if i["kind"] == "task"]
    qs = [i for i in parsed["items"] if i["kind"] == "question"]
    by_owner = {}
    for i in tasks:
        b = by_owner.setdefault(i["owner"], {"open": 0, "done": 0, "blocked": 0, "held": 0})
        b["open" if i["mark"] == " " else "done" if i["mark"] == "x" else "blocked"] += 1
        if is_held(i, ref):
            b["held"] += 1          # counted inside `open` as well: a held task is still open, it is just not asked for today
    return {"tasks": len(tasks), "open": sum(1 for i in tasks if i["mark"] == " "), "done": sum(1 for i in tasks if i["mark"] == "x"),
            "blocked": sum(1 for i in tasks if i["mark"] == "-"),
            "held": sum(1 for i in tasks if is_held(i, ref)),
            "overdue": sum(1 for i in tasks if i["mark"] == " " and i["due"] and i["due"] < ref),
            "questions_open": sum(1 for i in qs if i["mark"] == "?"), "questions_answered": sum(1 for i in qs if i["mark"] == "a"),
            "by_owner": by_owner}


# ---------------- read / write ----------------

def read(path):
    if not os.path.isfile(path):
        raise LedgerError("no ledger file at %s (run: tasks.py init --project <id> --name \"...\")" % path)
    with io.open(path, encoding="utf-8-sig") as f:
        return f.read()


def write(path, lines):
    # A temp file in the same folder, then os.replace (2026-10-07, brain-central T-0065 / T-0087): a truncating open
    # empties the ledger first, so an encode error or a lock landing after it lost the file. The old file's mode is kept.
    folder = os.path.dirname(os.path.abspath(path))
    fd, tmp = tempfile.mkstemp(prefix="." + os.path.basename(path) + ".", suffix=".tmp", dir=folder)
    try:
        with io.open(fd, "w", encoding="utf-8", newline="\n") as f:
            f.write("\n".join(lines).rstrip("\n") + "\n")
        try:
            os.chmod(tmp, stat.S_IMODE(os.stat(path).st_mode))
        except OSError:
            os.chmod(tmp, 0o644)
        # Windows refuses the swap for a moment while another reader (Obsidian, the viewer, a second session) holds the
        # ledger open (WinError 5, seen 2026-11-10 07:31 and 20:06); a short retry lets it land (brain engineer, run 2026-11-10).
        for attempt in range(6):
            try:
                os.replace(tmp, path)
                break
            except PermissionError:
                if attempt == 5:
                    raise
                import time
                time.sleep(0.25 * (attempt + 1))
    except BaseException:
        try:
            os.unlink(tmp)
        except OSError:
            pass
        raise


def fmt(mark, iid, created, owner, to, text, fields):
    head = "- [%s] %s %s %s" % (mark, iid, created, owner) + (" → %s" % to if to else "")
    return SEP.join([head, clean(text)] + [f for f in fields if f])


def norm_due(v):
    """A day, checked before it can reach a ledger line (2026-09-16, T-0150). `add --due` never validated, so a typo
    landed in the file and the viewer compared it as a string forever after. There is deliberately no "today" keyword:
    the `today` verb reads the clock itself, in the call that writes."""
    s = str(v or "").strip()
    try:
        return dt.date.fromisoformat(s).isoformat()
    except ValueError:
        raise LedgerError("--due wants a date as YYYY-MM-DD, not %r" % s)


def option_parts(opt):
    """One option as written -> (name, link or None). `Folio=deliverables/x/direction-1.html` is a LINKED option: the
    name is what the press says and what the answer records, the link the brain file to look at (2026-10-14, the pick
    question type). An option with no `=`, or whose part after it names no file or folder (no `/` and no extension), is a
    plain option, as before. The Brain Viewer's own parser (BV.pick.parts in viewer-common.js) reads it the same way."""
    s = " ".join(str(opt or "").split())
    name, eq, link = s.partition("=")
    name, link = name.strip(), link.strip()
    if eq and name and link and ("/" in link or re.search(r"\.[A-Za-z0-9]{1,8}(#.*)?$", link)):
        return name, link
    return s, None


def norm_options(value):
    """--options -> the options: field, the presses the Brain Viewer draws for a question, named by the asker, with | between
    them ("Friday | Monday | neither"). Two to six, each a short phrase; an empty value clears the field, and the
    viewer goes back to reading the presses off the question's words (2026-10-05: the owner found a three-way question
    drawn with Yes / No because the guess had nothing better to go on). An option may carry a link to the thing to look
    at, `Name=brain/relative/path` (2026-10-14, the pick type): the name is the short phrase, the link a brain path."""
    s = str(value or "").strip()
    if not s:
        return None
    parts = [clean(p).rstrip(".,;:") for p in s.split("|")]
    parts = [p for p in parts if p]
    if len(parts) < 2 or len(parts) > 6:
        raise LedgerError("--options wants two to six choices with | between them, not %r" % s)
    out = []
    for p in parts:
        name, link = option_parts(p)
        if len(name) > 48:
            raise LedgerError("an option is a short phrase, 48 characters at most: %r" % name)
        if link is None:
            out.append(name)
            continue
        rel = norm_rel(link)
        if link.startswith("/") or "://" in link or ".." in rel.split("#")[0].split("/") or re.match(r"^[A-Za-z]:", rel):
            raise LedgerError("the link of option %r is a path inside the brain, written from its root (deliverables/...), not %r" % (name, link))
        out.append("%s=%s" % (name, rel))
    return OPTIONS_SEP.join(out)


def steps_list(value):
    """The steps segment as written (or a list already parsed) -> [{text, done}]. An empty value is []."""
    if isinstance(value, list):
        return [{"text": " ".join(str(x.get("text") or "").split()), "done": bool(x.get("done"))} for x in value if isinstance(x, dict) and str(x.get("text") or "").strip()]
    out = []
    # 2026-11-17: a "|" inside a bracket link with a label, [[target|label]], is part of the step, not a cut between two
    # steps. Until this fix a step such as "Open [[file|the plan]]" was stored as two halves and drew with stray brackets.
    for part in re.split(r"\|(?![^\[\]]*\]\])", str(value or "")):
        p = " ".join(part.split())
        if not p:
            continue
        m = STEP_RE.match(p)
        if m:
            out.append({"text": m.group(2).strip(), "done": m.group(1).lower() == "x"})
        else:
            out.append({"text": p, "done": False})
    return [x for x in out if x["text"]]


def steps_field(steps):
    """[{text, done}] -> the segment's value, `[ ] a | [x] b`; "" when there are none."""
    return STEPS_SEP.join("[%s] %s" % ("x" if x.get("done") else " ", clean(x.get("text"))) for x in (steps_list(steps) if not isinstance(steps, list) else steps) if str(x.get("text") or "").strip())


def norm_steps(value):
    """--set -> the steps, checked before they reach the line: at most STEPS_MAX, each STEP_CHARS at most, none an id
    alone (an id without its clause tells the owner nothing: readme, The file). An empty value clears the field. A
    mark written in (`[x] a`) is kept, so an undo can put the list back as it was."""
    steps = steps_list(value)
    if not steps:
        return None
    if len(steps) > STEPS_MAX:
        raise LedgerError("steps are at most %d, not %d: split the item, or keep the rest in the linked file" % (STEPS_MAX, len(steps)))
    for n, st in enumerate(steps, 1):
        t = clean(st["text"]).rstrip(" |")
        if len(t) > STEP_CHARS:
            raise LedgerError("step %d is %d characters; a step is a short imperative line, %d at most: %r" % (n, len(t), STEP_CHARS, t[:60] + "..."))
        if re.fullmatch(r"(?:see |do |read )?[TQ]-\d{4}[.,;:]?", t, re.I):
            raise LedgerError("step %d is an id with no clause (%s): say what the owner does, and what the id is" % (n, t))
        st["text"] = t
    return steps


def steps_words(it):
    """One line on an item's steps for a log line or a print: `3 of 11 ticked`."""
    st = steps_list(it.get("steps") if isinstance(it, dict) else it)
    return "%d of %d ticked" % (sum(1 for x in st if x["done"]), len(st)) if st else "no steps"


# THE PICK QUESTION (2026-10-14, viewer 0.79.0). A question whose answer is a choice between things to look at (design
# directions, versions of one page, mockups, pictures) carries the tag `pick` and a link per option; the Brain Viewer
# opens its workspace on those things side by side with the answer under each. A pick with fewer than two linked
# options would open on nothing to compare, so `ask --tag pick`, `options` on a pick item and `tag --tag pick` refuse it,
# naming the options that carry no link. A plain option such as "none of these" sits beside the linked ones.
PICK_TAG = "pick"


def is_pick(tags):
    return any(str(t).lower() == PICK_TAG for t in tags or [])


def pick_check(options):
    """Refuse a pick whose options carry fewer than two links; warn (stderr) on a link that is not a file in the brain."""
    parts = [option_parts(p) for p in str(options or "").split("|") if p.strip()]
    linked = [(n, l) for n, l in parts if l]
    if len(linked) < 2:
        plain = [n for n, l in parts if not l]
        raise LedgerError("a pick question needs a link on at least two of its options, written Name=brain/relative/path%s"
                          % ((": %s %s no link" % (", ".join(repr(n) for n in plain), "carries" if len(plain) == 1 else "carry")) if plain
                             else ": it names no options (set them with --options \"A=path | B=path\")"))
    for n, l in linked:
        ap = os.path.join(BRAIN, norm_rel(l).split("#")[0].replace("/", os.sep))
        if os.path.isdir(ap):
            sys.stderr.write("WARN: option %r links a folder; link the thing to look at, not a folder or its index\n" % n)
        elif not os.path.isfile(ap):
            sys.stderr.write("WARN: option %r links %s, which is not a file in the brain yet\n" % (n, l))


def pick_answer(it, text):
    """On a question whose options carry links, an answer given as an option's `Name=link` (or its link alone) is written
    as the name: the answer records the choice, never the path."""
    t = clean(text).replace(" ", "").lower()
    for n, l in (option_parts(p) for p in str(it.get("options") or "").split("|") if p.strip()):
        if l and t in (("%s=%s" % (n, l)).replace(" ", "").lower(), norm_rel(l).replace(" ", "").lower()):
            return n
    return text


def fields_of(it, **override):
    d = dict(it); d.update(override)
    out = ["%s:%s" % (CATEGORY_SEG, d["category"])] if d.get("category") else []   # first: what it asks of the owner (2026-11-30)
    out += ["%s:%s" % (k, d[k]) for k in ("due", "done", "blocked", "unblocked", "until", "app", "repeats") if d.get(k)]
    if d.get("note"):
        out.append("note:%s" % clean(d["note"]))          # one line to keep in mind while doing this item; the viewer shows it under the item
    if d.get("options"):
        out.append("options:%s" % clean(d["options"]))    # the presses the viewer draws for a question, named by the asker (2026-10-05)
    if d.get("steps"):
        f = steps_field(d["steps"])                       # what the owner does to finish it, each with its tick (2026-10-16)
        if f:
            out.append("steps:%s" % f)
    if d.get("people"):
        out.append("people:%s" % ",".join(d["people"]))
    if d.get("answered"):
        out.append("answer:%s %s" % (d["answered"], clean(d.get("answer"))))
    out += ["#%s" % t for t in d.get("tags") or []]
    out += ["→ %s" % l for l in d.get("links") or []]
    return out


def rewrite(parsed, it, mark=None, **override):
    # owner and to come from it2, not it, so `reassign` can move an item between owners through the one write path
    it2 = dict(it); it2.update(override)
    parsed["lines"][it["line"] - 1] = fmt(mark or it["mark"], it["id"], it["created"], it2["owner"], it2["to"], it2["text"], fields_of(it2))


def next_id(parsed, prefix):
    nums = [int(i["id"][2:]) for i in parsed["items"] if i["id"].startswith(prefix)]
    return "%s-%04d" % (prefix, (max(nums) + 1) if nums else 1)


def insert(parsed, group, line):
    """Append a line at the end of a group's block (before its trailing blank lines); create the heading if missing."""
    lines = parsed["lines"]; group = (group or "Inbox").strip()
    idx = next((i for i, l in enumerate(lines) if HEAD_RE.match(l) and HEAD_RE.match(l).group(1).strip() == group), None)
    if idx is None:
        while lines and lines[-1].strip() == "":
            lines.pop()
        lines += ["", "## %s" % (group if group == "Inbox" else "Milestone — " + group), line]
        return
    end = next((j for j in range(idx + 1, len(lines)) if HEAD_RE.match(lines[j])), len(lines))
    k = end
    while k > idx + 1 and lines[k - 1].strip() == "":
        k -= 1
    lines.insert(k, line)


def find(parsed, iid):
    for it in parsed["items"]:
        if it["id"] == iid:
            return it
    raise LedgerError("no item %s in this ledger" % iid)


def log_line(agent, text, brain=None):
    # Set BRAIN_ROOT to the brain where the write happened so a scratch ledger or team copy
    # logs to its own context/log.md even when an in-process caller passes a different brain.
    brain = brain or BRAIN
    try:
        subprocess.run([sys.executable, LOG_PY, "--append", "--agent", agent, "--action", "MODIFIED", "--text", text],
                       cwd=brain, capture_output=True, text=True, timeout=30, env=dict(os.environ, BRAIN_ROOT=brain))
    except Exception as e:
        sys.stderr.write("log.py failed: %s\n" % e)


# ---------------- a link lands on the thread (2026-10-07, brain-central T-0136) ----------------
# A worker wrote a doc for a client's thread and named it in two item notes; the thread page's Files panel reads
# the in-progress record (context/in-progress.json), so the doc never showed there until the owner found it missing.
# Now a link set on an item that an in-progress project names lands on that project's files, through progress.py.

_PROGRESS = None


def _progress():
    """skills/in-progress/progress.py, imported by path once (it is a script, not a package)."""
    global _PROGRESS
    if _PROGRESS is None:
        import importlib.util
        spec = importlib.util.spec_from_file_location("in_progress_progress", PROGRESS_PY)
        m = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(m)
        _PROGRESS = m
    return _PROGRESS


# ---------------- the computed facet `shared` (2026-11-09, Brain Viewer 0.109.0) ----------------
# Who an item is shared with is read from the sharing register (skills/sharing/share.py) at every read and NEVER
# written on the item's line: the line itself crosses to the people it is shared with, so writing it there would tell
# one partner who else an item is shared with. A brain without the register, or a register that fails, shares nothing.

_SHARED = None


def _shared_index():
    """skills/sharing/share.py's shared_index(BRAIN), imported by path once; an empty index on any failure."""
    global _SHARED
    if _SHARED is None:
        idx = {"items": {}, "threads": {}, "labels": {}}
        try:
            path = os.path.join(BRAIN, "skills", "sharing", "share.py")
            if os.path.isfile(path):
                import importlib.util
                spec = importlib.util.spec_from_file_location("sharing_share", path)
                m = importlib.util.module_from_spec(spec)
                spec.loader.exec_module(m)
                got = m.shared_index(BRAIN)
                if isinstance(got, dict):
                    idx = {"items": dict(got.get("items") or {}), "threads": dict(got.get("threads") or {}),
                           "labels": dict(got.get("labels") or {})}
        except (Exception, SystemExit):
            idx = {"items": {}, "threads": {}, "labels": {}}
        _SHARED = idx
    return _SHARED


def mark_shared(p, hid):
    """Put the computed `shared` (space names) and `shared_with` (their labels) on every parsed item, in memory only.
    A ledger reached by --file has no holon id, so nothing on it reads as shared."""
    idx = _shared_index()
    for i in p["items"]:
        names = [str(n) for n in (idx["items"].get("%s/%s" % (hid, i["id"])) or [])] if hid else []
        i["shared"] = names
        i["shared_with"] = [str(idx["labels"].get(n) or n) for n in names]


def shared_filter(want):
    """--shared-with -> "any", or the set of space names it matches (a space name or its label, any case).
    A name that is neither raises LedgerError naming the spaces this brain has."""
    w = str(want).strip().lower()
    if w == "any":
        return "any"
    labels = _shared_index()["labels"]
    got = {n for n, lab in labels.items() if w in (str(n).lower(), str(lab).lower())}
    if not got:
        have = ", ".join("%s (%s)" % (n, lab) for n, lab in sorted(labels.items()))
        raise LedgerError("--shared-with %r is not a shared space of this brain; %s"
                          % (want, ("its spaces: " + have) if have else "this brain shares with nobody"))
    return got


def shared_keeps(i, want):
    """The --shared-with filter on one item (want: None, "any", or a set of space names)."""
    if want is None:
        return True
    names = i.get("shared") or []
    return bool(names) if want == "any" else any(n in want for n in names)


def link_file(link):
    """A `→ link` as the brain-relative FILE it names, or None. A route (/glossary, /reader?path=...), a URL, a folder,
    a path out of the brain and a file not on disk are all None; a [[wikilink]] counts only when it resolves to a file
    (as written, or with .md added); a #heading on a path is dropped."""
    l = str(link or "").strip().replace("\\", "/")
    absb = os.path.abspath(BRAIN).replace("\\", "/").rstrip("/") + "/"
    wiki = re.fullmatch(r"\[\[([^\]|#]+)(?:#[^\]|]*)?(?:\|[^\]]*)?\]\]", l)
    if wiki:
        l = wiki.group(1).strip()
    elif l.lower().startswith(absb.lower()):
        l = l[len(absb):]
    elif l.startswith("/") or "://" in l:
        return None
    p = norm_rel(re.split(r"[#?]", l, maxsplit=1)[0])
    if not p or ":" in p or ".." in p.split("/"):
        return None
    for cand in [p] + ([p + ".md"] if wiki and not p.lower().endswith(".md") else []):
        if os.path.isfile(os.path.join(BRAIN, cand.replace("/", os.sep))):
            return cand
    return None


def holon_of(rel):
    """The registry holon whose `tasks` file is this ledger, or None (a scratch ledger passed by --file)."""
    r = norm_rel(rel)
    try:
        return next((hid for hid, _n, t in ledgers() if norm_rel(t) == r), None)
    except Exception:
        return None


def register_links(rel, iid, links, agent="brain-tasks"):
    """Add every brain file among `links` to the files of each in-progress project whose `items` names "<holon> <iid>".
    -> [(project name, path added)]. Idempotent: a file already on the record is skipped before progress.py is called,
    so a repeat link writes nothing. No project names the item: nothing happens."""
    files = []
    for l in links or []:
        f = link_file(l)
        if f and f not in files:
            files.append(f)
    hid = holon_of(rel) if files else None
    if not hid:
        return []
    name = "%s %s" % (hid, iid)
    pg = _progress()
    out = []
    for p in list(pg.load(BRAIN).get("projects") or []):
        if name not in (p.get("items") or []):
            continue
        have = {x.get("path") for x in p.get("files") or []}
        new = [f for f in files if f not in have]
        if not new:
            continue
        label = p.get("name") or p.get("id")
        _p, added = pg.add(BRAIN, label, new, by=agent)
        out += [(label, f) for f in added]
    return out


class LedgerLock:
    """One writer at a time per ledger file, across processes (2026-11-09). apply() reads the file, changes it and
    writes it back; the command line, the viewer's server and the sharing sync all call it, and two of them between each
    other's read and write would lose one change with no error. The lock is a file in the system's temp folder named for
    the ledger's path, so nothing is added to the brain. A lock older than a minute belongs to a writer that died and is
    taken over; a writer that waits fifteen seconds says so and writes nothing."""
    WAIT, STALE = 15.0, 60.0

    def __init__(self, path):
        import hashlib
        key = hashlib.sha1(os.path.normcase(os.path.abspath(path)).encode("utf-8")).hexdigest()[:20]
        self.lock = os.path.join(tempfile.gettempdir(), "brain-ledger-%s.lock" % key)
        self.fd = None

    def __enter__(self):
        import time
        end = time.time() + self.WAIT
        while True:
            try:
                self.fd = os.open(self.lock, os.O_CREAT | os.O_EXCL | os.O_WRONLY)
                os.write(self.fd, str(os.getpid()).encode("ascii"))
                return self
            except FileExistsError:
                try:
                    if time.time() - os.path.getmtime(self.lock) > self.STALE:
                        os.unlink(self.lock)
                        continue
                except OSError:
                    pass                                       # it went away between the two calls: try again
                if time.time() > end:
                    raise LedgerError("another write to this list is still running; nothing was changed, try again")
                time.sleep(0.03)
            except PermissionError:                            # Windows: the other writer is removing its lock this instant
                if time.time() > end:
                    raise LedgerError("another write to this list is still running; nothing was changed, try again")
                time.sleep(0.03)

    def __exit__(self, *exc):
        try:
            if self.fd is not None:
                os.close(self.fd)
        finally:
            try:
                os.unlink(self.lock)
            except OSError:
                pass
        return False


def apply(path, rel, action, agent="brain-tasks", **a):
    """One structured mutation on a ledger. Returns the id touched. Used by the CLI and by the viewer's server.
    Since 2026-11-09 one writer at a time per ledger file (LedgerLock)."""
    with LedgerLock(path):
        return _apply(path, rel, action, agent, **a)


def _apply(path, rel, action, agent="brain-tasks", **a):
    parsed = parse(read(path))
    if parsed["errors"]:
        raise LedgerError("ledger has format errors; fix them first:\n  " + "\n  ".join(parsed["errors"]))
    d = today()
    changed = True          # False only for a `link` that adds nothing (T-0356): nothing is written and nothing logged
    if action in ("add", "ask", "note", "retext", "answer", "repeat"):
        warn_line_refs(a.get("text"), a.get("note"))
    if action in ("add", "ask"):
        warn_cold(a.get("text"), norm_links(a.get("links")))
        if (action == "ask" and norm_owner(a.get("to") or OWNER) == OWNER) or (action == "add" and norm_owner(a.get("owner") or "@claude") == OWNER):
            warn_judge(a.get("text"))      # 2026-10-21, T-0184: a text he is asked to judge stands in quotes
    if action == "ask":
        bad = pose_reasons(a.get("text"), a.get("to") or OWNER, a.get("source"), asker=a.get("frm"))
        if bad:
            raise LedgerError(POSE_HELP % "\n  ".join(bad))
    if action == "add":
        if not clean(a.get("text")):
            raise LedgerError("--text is required")
        iid = next_id(parsed, "T"); owner = check_owner(a.get("owner") or "@claude"); who = norm_people(a.get("people"))
        group = check_milestone(parsed, a.get("milestone"), a.get("new_milestone"))
        # the category gate (2026-11-30): a task for the owner says what it asks of him, or it is refused with the routing
        cat = (need_category if is_owner(owner) and not filed_by_person(a.get("source")) else norm_category)(a.get("category"))
        call = a.get("call")
        if cat == "talk":
            who, call = talk_person(who, call)       # one person, and their call tag, so the call prep carries it
        fields = ((["%s:%s" % (CATEGORY_SEG, cat)] if cat else [])
                  + (["due:%s" % norm_due(a["due"])] if a.get("due") else []) + (["note:%s" % clean(a["note"])] if clean(a.get("note")) else [])
                  + (["people:%s" % ",".join(who)] if who else [])
                  + ["#%s" % t for t in norm_tags(a.get("tags"), a.get("source"), a.get("key"), call)] + ["→ %s" % l for l in norm_links(a.get("links"))])
        insert(parsed, group, fmt(" ", iid, d, owner, None, a["text"], fields))
        note = "%s -- %s added for %s%s: %s%s%s" % (rel, iid, owner, (" [for %s]" % cat) if cat else "", clean(a["text"])[:90],
                                                    (" (about %s)" % ", ".join(who)) if who else "",
                                                    (" [found by %s]" % a["source"]) if a.get("source") else "")
    elif action == "ask":
        if not clean(a.get("text")):
            raise LedgerError("--text is required")
        iid = next_id(parsed, "Q"); frm = check_owner(a.get("frm") or "@claude", "--from"); to = check_owner(a.get("to") or OWNER, "--to")
        who = norm_people(a.get("people"))
        group = check_milestone(parsed, a.get("milestone"), a.get("new_milestone"))
        # --due on a question (2026-09-16, T-0150): a question can be owed by a day the way a task is, and the Today
        # page reads that day into "Due today or earlier" alongside the tasks.
        opts = norm_options(a.get("options"))
        # the category gate (2026-11-30): a question to the owner is a decide or a review, or it is refused with the routing
        cat = (need_category if is_owner(to) and not filed_by_person(a.get("source"), frm) else norm_category)(a.get("category"), "question")
        tags = norm_tags(a.get("tags"), a.get("source"), a.get("key"), a.get("call"))
        if is_pick(tags):
            pick_check(opts)        # 2026-10-14: a pick opens on its options side by side, so at least two carry a link
        # the presses are the asker's to name (2026-10-05): a question whose own sentence offers alternatives and names none
        # leaves the viewer guessing, so say so once on stderr; the write goes through either way
        qsent = clean(a["text"]).split("?")[0].strip()
        if not opts and re.search(r"\bor\b", qsent, re.I) and not re.search(r"yes or no$", qsent, re.I):
            sys.stderr.write("WARN: the question offers alternatives; name the presses with --options \"A | B\" so the viewer draws them instead of guessing\n")
        fields = ((["%s:%s" % (CATEGORY_SEG, cat)] if cat else []) + (["due:%s" % norm_due(a["due"])] if a.get("due") else [])
                  + (["note:%s" % clean(a["note"])] if clean(a.get("note")) else []) + (["options:%s" % opts] if opts else []) + (["people:%s" % ",".join(who)] if who else [])
                  + ["#%s" % t for t in tags] + ["→ %s" % l for l in norm_links(a.get("links"))])
        insert(parsed, group, fmt("?", iid, d, frm, to, a["text"], fields))
        note = "%s -- %s asked of %s by %s%s: %s%s%s" % (rel, iid, to, frm, (" [for %s]" % cat) if cat else "", clean(a["text"])[:90],
                                                         (" (about %s)" % ", ".join(who)) if who else "",
                                                         (" [found by %s]" % a["source"]) if a.get("source") else "")
    elif action in ("done", "reopen", "block", "answer", "people", "link", "note", "retext", "hold", "today", "reassign", "repeat", "tag", "options", "steps", "category"):
        it = find(parsed, a["id"]); iid = it["id"]
        if action == "category":
            # WHAT AN ITEM FOR THE OWNER ASKS OF HIM, on an item that exists (2026-11-30). `--for <category>` sets or
            # changes it (talk: one person and their call tag; leaving talk takes the tag off); `--for none` takes it off
            # an item that is not the owner's to answer. Every other facet is carried by rewrite() as always.
            raw = a.get("category")
            raw = raw.strip().lower() if isinstance(raw, str) else raw
            if not raw:
                raise LedgerError("category wants --for, one of: %s (a question: decide or review); --for none takes it off "
                                  "an item that is not %s's" % (", ".join(CATEGORIES), OWNER))
            if raw in ("none", "clear"):
                if not it.get("category"):
                    raise LedgerError("%s carries no category already" % iid)
                if owner_item_open(it) and not filed_by_person(it.get("source"), it.get("owner") if it["kind"] == "question" else None):
                    raise LedgerError("%s is open for %s, and an item for him keeps a category; move it first (reassign, or answer it)" % (iid, OWNER))
                was = it["category"]
                rewrite(parsed, it, **category_override(it, None))
                note = "%s -- %s category taken off (was %s): %s" % (rel, iid, was, it["text"][:80])
            else:
                cat = norm_category(raw, it["kind"])
                over = category_override(it, cat, a.get("people"), a.get("call"))
                if all(it.get(k) == v for k, v in over.items()):
                    raise LedgerError("%s already reads exactly that (for %s)" % (iid, cat))
                was = it.get("category")
                rewrite(parsed, it, **over)
                note = "%s -- %s for %s%s%s: %s" % (rel, iid, cat, (" (was %s)" % was) if was and was != cat else "",
                                                    (" with %s" % over["people"][0]) if cat == "talk" else "", it["text"][:80])
        elif action == "repeat":
            # THE SAME FINDING, RAISED AGAIN (2026-09-17). The survey's headline defect: one finding was raised five
            # nights running and nothing on the item recorded that it had been raised before, so each night read as the
            # first. A repeat is never a second item -- it is a count and a dated line on the one that is already open.
            # `note` REPLACES the keep-in-mind line, by design (it is one thing to keep in mind), so this APPENDS after
            # " | " instead: the history of a standing finding reads in order, on the item, without a second file.
            src = norm_source(a.get("source"))
            n = int(it.get("repeats") or 0) + 1
            said = "repeat %d (%s, %s)" % (n, src, d)
            more = clean(a.get("text"))
            if more:
                said += ": " + more
            prev = clean(it.get("note"))
            rewrite(parsed, it, repeats=n, note=(prev + " | " + said) if prev else said)
            res = a.get("result")
            if isinstance(res, dict):
                res["repeats"] = n          # so the caller can print "<id> repeat N" without re-reading the file
            note = "%s -- %s repeat %d from %s: %s%s" % (rel, iid, n, src, it["text"][:80], (" -- %s" % more[:60]) if more else "")
        elif action == "tag":
            # ONE TAG ON AN ITEM THAT EXISTS (2026-09-18, viewer T-0192). Every tag could be written at birth and never
            # afterwards, so re-scoping an item meant hand-editing a ledger line -- the one thing this tool exists to
            # prevent. `tag <id> --tag <value>` adds it if it is not already there, `--remove` takes it off, and
            # `--call <slug>` is the same verb with the people/ slug validated into `call:<slug>`. Nothing else on the
            # line moves: the id, the date, the owner, the state and every field are carried by rewrite() as always.
            # a tag put on an item that exists is checked against the readme's tag table like one written at birth
            # (2026-10-16); taking one off is not, so a retired tag can still be removed
            want = ([CALL_TAG + norm_call(a["call"])] if a.get("call") not in (None, "") else []) \
                + [(norm_tag(t) if a.get("remove") else check_tag(norm_tag(t))) for t in (a.get("tags") or [])]
            if not want:
                raise LedgerError("--tag (or --call) is required: the tag to add, or to take off with --remove")
            tags = list(it.get("tags") or [])
            gone, added = [], []
            for t in want:
                if a.get("remove"):
                    if t in tags:
                        tags.remove(t); gone.append(t)
                elif t not in tags:
                    tags.append(t); added.append(t)
            if not gone and not added:
                raise LedgerError("%s already reads exactly that (%s %s)" % (iid, "without" if a.get("remove") else "with", ", ".join("#" + t for t in want)))
            if is_pick(added):
                # 2026-10-14: a question becomes a pick only when it has something to compare
                if it["kind"] != "question":
                    raise LedgerError("%s is a task; a pick is a question whose answer is one of the things it links" % iid)
                pick_check(it.get("options"))
            rewrite(parsed, it, tags=tags)
            note = "%s -- %s %s %s: %s" % (rel, iid, "untagged" if gone else "tagged",
                                           ", ".join("#" + t for t in (gone or added)), it["text"][:70])
        elif action == "people":
            # who this item concerns: replaces the field outright (an empty --people clears it). Validated against people/.
            who = norm_people(a.get("people"))
            rewrite(parsed, it, people=who)
            note = "%s -- %s now carries %s" % (rel, iid, ("people: " + ", ".join(who)) if who else "no people")
        elif action == "options":
            # the presses for a question that already exists (2026-10-05); an empty --options clears them and the viewer
            # reads the question's words again. Only the options: segment changes.
            if it["kind"] != "question":
                raise LedgerError("%s is a task; options belong to a question" % iid)
            opts = norm_options(a.get("options"))
            if is_pick(it.get("tags")):
                pick_check(opts)    # 2026-10-14: the options of a pick keep at least two links
            rewrite(parsed, it, options=opts)
            note = "%s -- %s options: %s" % (rel, iid, opts or "(cleared)")
        elif action == "steps":
            # THE STEPS ON A TASK (2026-10-16, viewer 0.86.0): what its owner does to finish it. `--set "one | two"`
            # replaces the list (an empty --set clears it), `--tick N` / `--untick N` mark one step. Only the steps:
            # segment changes; the state, the note and every other field are carried by rewrite() as always. A tick from
            # the viewer logs `step N of M ticked: <words>`, which the answers outbox reads as a press (serve.py).
            if it["kind"] != "task":
                raise LedgerError("%s is a question; steps belong to a task, they are what its owner does to finish it" % iid)
            cur = steps_list(it.get("steps"))
            if a.get("steps") is not None:
                new = norm_steps(a["steps"])
                rewrite(parsed, it, steps=new)
                note = "%s -- %s steps set: %s" % (rel, iid, ("%d step%s: %s" % (len(new), "" if len(new) == 1 else "s", "; ".join(x["text"][:40] for x in new)[:160])) if new else "(cleared)")
            elif a.get("tick") is not None or a.get("untick") is not None:
                want = a.get("tick") is not None
                raw = a["tick"] if want else a["untick"]
                try:
                    n = int(str(raw).strip())
                except (TypeError, ValueError):
                    raise LedgerError("--%s wants the step's number, 1 to %d, not %r" % ("tick" if want else "untick", len(cur) or STEPS_MAX, raw))
                if not cur:
                    raise LedgerError("%s has no steps to %s; set them first with --set" % (iid, "tick" if want else "untick"))
                if n < 1 or n > len(cur):
                    raise LedgerError("%s has %d step%s; there is no step %d" % (iid, len(cur), "" if len(cur) == 1 else "s", n))
                if cur[n - 1]["done"] == want:
                    raise LedgerError("step %d of %s is already %s: %s" % (n, iid, "ticked" if want else "unticked", cur[n - 1]["text"][:60]))
                cur[n - 1]["done"] = want
                rewrite(parsed, it, steps=cur)
                note = "%s -- %s step %d of %d %s: %s" % (rel, iid, n, len(cur), "ticked" if want else "unticked", cur[n - 1]["text"][:80])
            else:
                raise LedgerError("steps wants --set \"one | two | ...\" (replaces the list; \"\" clears it), --tick N or --untick N; steps <id> alone prints them")
        elif action == "note":
            # the keep-in-mind line on an item that already exists (an empty --note clears it); `add` / `ask` set it at birth
            txt = clean(a.get("note") or a.get("text"))
            rewrite(parsed, it, note=txt or None)
            note = "%s -- %s keep in mind: %s" % (rel, iid, txt[:80] if txt else "(cleared)")
        elif action == "retext":
            # THE WORDS OF AN ITEM, rewritten in place (2026-09-09). Everything else on the line -- id, created date,
            # owner, due, note, people, tags, links, state -- is kept exactly as it was; only segment 1 changes. It
            # exists because an item's text can go stale (a route parenthetical the viewer now renders as a link) and
            # the alternative was hand-editing a ledger line, which is what this tool exists to prevent.
            txt = clean(a.get("text"))
            warn_cold(txt, it["links"])    # correction #98: with the item's own links, so a linked correction is seen
            if norm_owner((it.get("to") if it["kind"] == "question" else it["owner"]) or OWNER) == OWNER:
                warn_judge(txt)            # 2026-10-21, T-0184
            if it["kind"] == "question":
                bad = pose_reasons(txt, it.get("to"), asker=it.get("owner"))
                if bad:
                    raise LedgerError(POSE_HELP % "\n  ".join(bad))
            if not txt:
                raise LedgerError("--text is required (the item's new words)")
            was = it["text"]
            if txt == was:
                raise LedgerError("%s already reads exactly that" % iid)
            rewrite(parsed, it, text=txt)
            note = "%s -- %s retexted: %s" % (rel, iid, txt[:90])
        elif action == "reassign":
            # THE OWNER OF A TASK, moved in place (2026-09-15, T-0148): a queue change is one tool call instead of a hand
            # edit. Only segment 0's owner changes -- the id, the created date, the state and every field stay -- so the
            # line keeps its shape and its history. A question is not reassignable: its owner is who ASKED it, and its
            # `→ @to` is who owes the answer; moving either would rewrite who said what.
            if it["kind"] != "task":
                raise LedgerError("%s is a question; reassign moves a task between owners, and a question's owner is who asked it" % iid)
            new_owner = check_owner(a.get("owner"))
            if new_owner == it["owner"]:
                raise LedgerError("%s already belongs to %s" % (iid, new_owner))
            # the category gate (2026-11-30): a task moved TO the owner says what it asks of him, from --for or the
            # category it already carries; the facet stays on a task moved away, so it comes back with it
            over = {}
            if a.get("category"):
                over = category_override(it, norm_category(a["category"]), a.get("people"), a.get("call"))
            if is_owner(new_owner) and not filed_by_person(it.get("source")):
                if not over and category_problem(it):
                    need_category(None)              # refuses, naming the five and where the task goes instead
            was = it["owner"]
            why = clean(a.get("reason") or a.get("note") or a.get("text"))
            rewrite(parsed, it, owner=new_owner, **over)
            note = "%s -- %s reassigned %s → %s%s: %s%s" % (rel, iid, was, new_owner, (" [for %s]" % over["category"]) if over else "",
                                                          it["text"][:80], (" (%s)" % why[:80]) if why else "")
        elif action == "link":
            # THE LINKS ON AN ITEM (2026-09-09; ADDED, not set, since 2026-10-21, brain-viewer T-0356). On a done step
            # a link is what it BUILT -- a route (/glossary) or a file -- and the viewer's timeline reads the first one.
            # The verb was "replaced outright" until 10/21, so a link set in a second call dropped the first (the
            # team-copy review item lost its Sharing link that way); now it adds, and --replace sets the whole list.
            given = norm_links(a.get("links"))
            if a.get("replace"):
                links = given
            elif not given:
                raise LedgerError("link adds the --link given to %s's links: name at least one (--replace with no --link clears them)" % iid)
            else:
                links = merge_links(it["links"], given, lead=it["mark"] == "x")
            if links == it["links"]:
                changed = False
                if isinstance(a.get("result"), dict):
                    a["result"]["unchanged"] = True
                note = ""
            else:
                rewrite(parsed, it, links=links)
                added = [l for l in links if l not in it["links"]]
                dropped = [l for l in it["links"] if l not in links]
                if added and isinstance(a.get("result"), dict):
                    a["result"]["related"] = list(related_open_tasks(parsed, it, added))
                note = "%s -- %s %s" % (rel, iid, ("points at %s" % ", ".join(links)) if a.get("replace") and links
                                        else "links cleared (was %s)" % ", ".join(dropped) if a.get("replace")
                                        else "link added: %s" % ", ".join(added) if added else "links reordered: %s" % ", ".join(links))
        elif action == "today":
            # THE DAY AN ITEM IS OWED BY (2026-09-16, T-0150). The Today page's "Due today or earlier" reads `due:`, and
            # until now that field could only be written at birth -- so the section had nothing to show for anything
            # already on a ledger. The day with no argument is the CLOCK's, read here, in the call that writes; --due
            # names another day and --due none takes the day back off. A question takes a day as readily as a task.
            raw = a.get("due")
            raw = raw.strip() if isinstance(raw, str) else raw
            if raw in ("none", "clear", "no", "-", ""):
                if not it.get("due"):
                    raise LedgerError("%s carries no day already" % iid)
                was = it["due"]
                rewrite(parsed, it, due=None)
                note = "%s -- %s no longer due (was %s): %s" % (rel, iid, was, it["text"][:80])
            else:
                day = norm_due(raw) if raw else d
                if it.get("due") == day:
                    raise LedgerError("%s is already due %s" % (iid, day))
                rewrite(parsed, it, due=day)
                note = "%s -- %s due %s%s: %s" % (rel, iid, day, " (today)" if day == d else "", it["text"][:80])
        elif action == "hold":
            # ON HOLD, not done and not blocked (2026-09-10, T-0108): an open task the owner is not doing now, with the day it
            # comes back written on it. The default is three days; the date is checked here so a typo cannot reach the file.
            # Open survey questions can be held. Other questions can only be answered.
            if it["kind"] != "task" and not is_survey(it):
                raise LedgerError("%s is a question; a question is answered, not held (only a survey question is held)" % iid)
            if it["mark"] != (" " if it["kind"] == "task" else "?"):
                raise LedgerError("%s is %s -- only an open task or an open survey question can be put on hold" % (iid, it["state"]))
            u = (a.get("until") or "").strip() if isinstance(a.get("until"), str) else ""
            if u:
                try:
                    day = dt.date.fromisoformat(u)
                except ValueError:
                    raise LedgerError("--until wants a date as YYYY-MM-DD, not %r" % u)
                if day.isoformat() <= d:
                    raise LedgerError("%s is not in the future (it is %s today); a hold has to end on a later day" % (day.isoformat(), d))
            else:
                day = dt.date.fromisoformat(d) + dt.timedelta(days=HOLD_DAYS)
            rewrite(parsed, it, until=day.isoformat())
            note = "%s -- %s on hold until %s: %s" % (rel, iid, day.isoformat(), it["text"][:80])
        elif action == "done":
            if it["kind"] != "task":
                raise LedgerError("%s is a question; answer it instead" % iid)
            links = norm_links(a.get("links"))
            # 2026-10-21 (brain-viewer T-0356): the result is ADDED in front of the links the item had, so the timeline
            # reads it first and nothing the item linked is lost; --replace sets the list to the links given.
            if a.get("replace") and not links:
                raise LedgerError("--replace on done wants the --link that replaces %s's links (to clear them: link %s --replace)" % (iid, iid))
            setl = links if a.get("replace") else merge_links(it["links"], links, lead=True)
            # 2026-10-13: --note on done was silently dropped, so every close reason written with it was lost. It is
            # kept now, after any note the item already carries, never in place of it.
            extra = {}
            why = clean(a.get("note"))
            if why:
                extra["note"] = ("%s · %s" % (it["note"], why)) if it.get("note") else why
            rewrite(parsed, it, mark="x", done=d, blocked=None, until=None, **({"links": setl} if links else {}), **extra)
            note = "%s -- %s done: %s%s" % (rel, iid, it["text"][:90], (" → %s" % ", ".join(links)) if links else "")
        elif action == "reopen":
            # also the way back from a hold: the `until:` date goes with everything else that said "not now"
            was_held = it.get("until")
            rewrite(parsed, it, mark=" " if it["kind"] == "task" else "?", done=None, blocked=None, until=None, answered=None, answer=None)
            note = "%s -- %s %s" % (rel, iid, ("back from hold (was until %s)" % was_held) if was_held and it["mark"] in (" ", "?") else "reopened")
        elif action == "block":
            if it["kind"] != "task":
                raise LedgerError("%s is a question" % iid)
            rewrite(parsed, it, mark="-", blocked=clean(a.get("by") or a.get("reason") or "unspecified"))
            note = "%s -- %s blocked: %s" % (rel, iid, clean(a.get("by") or a.get("reason") or "unspecified")[:60])
        else:
            if it["kind"] != "question":
                raise LedgerError("%s is not a question" % iid)
            if not clean(a.get("text")):
                raise LedgerError("--text (the answer) is required")
            a["text"] = pick_answer(it, a["text"])     # 2026-10-14: a linked option's answer is its name, never its path
            rewrite(parsed, it, mark="a", answered=d, answer=a["text"], until=None)   # a held survey answered: the hold goes with it
            freed = []
            for other in parsed["items"]:
                if other["kind"] == "task" and other["mark"] == "-" and other["blocked"] == iid:
                    rewrite(parsed, other, mark=" ", blocked=None, unblocked=iid); freed.append(other["id"])
            note = "%s -- %s answered by %s: %s%s" % (rel, iid, norm_owner(a.get("by") or it["to"] or OWNER), clean(a["text"])[:80],
                                                   (" (unblocked %s)" % ", ".join(freed)) if freed else "")
    else:
        raise LedgerError("unknown action %r" % action)
    if changed:
        write(path, parsed["lines"])
        log_line(agent, note)
    if action in ("add", "ask", "done", "link") and a.get("links"):
        # T-0136: the ledger write has landed; a failure here is reported and never undoes it
        try:
            filed = register_links(rel, iid, norm_links(a.get("links")), agent)
        except Exception as e:                                     # noqa: BLE001
            filed = []
            sys.stderr.write("WARN: %s's links did not reach the in-progress record: %s\n" % (iid, e))
        res = a.get("result")
        if isinstance(res, dict):
            res["progress_files"] = filed
    return iid


def init(path, rel, hid, name, agent="brain-tasks"):
    if os.path.isfile(path):
        raise LedgerError("%s already exists" % rel)
    os.makedirs(os.path.dirname(path), exist_ok=True)
    write(path, ["# %s — tasks and questions" % name,
                 "> The project ledger for holon `%s`. One item per line, written by `skills/brain-tasks/tasks.py` (dates from the clock) or by hand in the same shape. Format: [[skills/brain-tasks/readme.md]]. Rendered by the Brain Viewer at `/projects`, where boxes get checked and questions get answered. Created %s." % (hid, today()),
                 "", "## Inbox", ""])
    ap, tail = os.path.normpath(os.path.abspath(path)), os.path.normpath(rel)
    home = ap[:-len(tail)].rstrip("\\/") if ap.lower().endswith(tail.lower()) else None
    log_line(agent, "%s -- ledger created for holon %s" % (rel, hid), brain=home or None)


# ---------------- CLI ----------------

def keeps(i, a):
    """The findings filters, shared by the printed list and --json (2026-09-17). `--source` is a PREFIX, so
    `--source night-agent` finds every run's items at once; `--key` is exact, because a key names one finding."""
    src, key = getattr(a, "source", None), getattr(a, "key", None)
    call = getattr(a, "call", None)
    cat = getattr(a, "category", None)
    if src and not (i.get("source") or "").startswith(src):
        return False
    if key and (i.get("key") or "") != key:
        return False
    # --for <category> is exact (2026-11-30); --for none is the items with no category, which the pass over the owner's
    # open items reads
    if cat:
        want = str(cat).strip().lower()
        if (i.get("category") or None) != (None if want in ("none", "-") else want):
            return False
    # --call <slug> is exact: the items raised on that person's next call (2026-09-18, T-0192), which is what the call
    # prep's Carried block reads. A bare `--call` with no value means every call-scoped item, whoever the call is with.
    if call is not None:
        want = str(call).strip().lower()
        if want and (i.get("call") or "") != want:
            return False
        if not want and not i.get("call"):
            return False
    return True


def print_list(rel, p, a):
    """One ledger as `list` prints it: the header line, then the items under their milestone headings."""
    s = summary(p)
    who = [w for chunk in a.people for w in str(chunk).split(",") if w.strip()]   # on `list`, --people filters
    print("%s -- %d tasks: %d open, %d done, %d blocked, %d overdue%s · %d questions open"
          % (rel, s["tasks"], s["open"], s["done"], s["blocked"], s["overdue"],
             " (%d on hold%s)" % (s["held"], ", shown" if a.held else ", left out") if s["held"] else "", s["questions_open"]))
    pu = purpose_of(rel)                     # the purpose facet (2026-11-20), one line under the header when there is one
    if pu:
        print("purpose: %s" % pu["text"])
    for g in p["order"]:
        # a task on hold is left out unless --held: it is open, it is simply not being asked for today (T-0108)
        rows = [i for i in p["groups"][g] if (not a.open or i["mark"] in " -?") and (not a.owner or i["owner"] == norm_owner(a.owner) or i["to"] == norm_owner(a.owner)) and (not a.questions or i["kind"] == "question") and (not who or any(w.strip().lower() in i["people"] for w in who)) and (a.held or not is_held(i)) and keeps(i, a) and shared_keeps(i, getattr(a, "shared_want", None))]
        if not rows:
            continue
        print("\n## %s" % g)
        for i in rows:
            extra = " ".join(x for x in [("for:" + i["category"]) if i.get("category") else "", "due:" + i["due"] if i["due"] else "", "blocked:" + i["blocked"] if i["blocked"] else "", "on hold until " + i["until"] if is_held(i) else "", ("people:" + ",".join(i["people"])) if i["people"] else "", ("shared:" + ",".join(i["shared"])) if i.get("shared") else "", ("call:" + i["call"]) if i.get("call") else "", ("options:" + i["options"]) if i.get("options") else "", ("steps:" + steps_words(i)) if i.get("steps") else "", ("source:" + i["source"]) if i.get("source") else "", "repeats:%d" % i["repeats"] if i.get("repeats") else "", ("answer: " + i["answer"]) if i["answer"] else ""] if x)
            print("  [%s] %s %s %s%s  %s  %s" % (i["mark"], i["id"], i["created"], i["owner"], (" → " + i["to"]) if i["to"] else "", i["text"], extra))
            if a.verbose:
                if i.get("note"):
                    print("    note: " + i["note"])
                for link in i["links"]:
                    print("    -> " + link)
    if p["errors"]:
        print("\nFORMAT ERRORS:\n  " + "\n  ".join(p["errors"]))


def related_open_tasks(parsed, source, added):
    """An incoming file may be evidence for another task. Suggest only, never edit a second item."""
    people = set(source.get("people") or [])
    if not people:
        return
    shown = set()
    for link in added:
        if not link.startswith("deliverables/"):
            continue
        terms = set(re.findall(r"[a-z]{5,}", link.lower()[len("deliverables/"):]))
        terms -= set(re.findall(r"[a-z]+", " ".join(people)))
        terms -= {"draft", "reply", "email", "notes", "follow", "report", "check", "meeting"}
        for other in parsed["items"]:
            if (other["id"] in shown or other["id"] == source["id"] or other["mark"] not in (" ", "-", "?")
                    or not people.intersection(other["people"]) or link in other["links"]):
                continue
            if terms.intersection(re.findall(r"[a-z]+", other["text"].lower())):
                shown.add(other["id"])
                yield other


def print_filed(iid, res):
    """One line per file a link put on an in-progress project (T-0136)."""
    for label, f in (res or {}).get("progress_files") or []:
        print("%s file added to in-progress %s: %s" % (iid, label, f))


def main(argv=None):
    ap = argparse.ArgumentParser(description="the project ledger: tasks and questions per project. The rules (the two kinds, "
                                             "the tags, the facets, the pose gate) are in skills/brain-tasks/readme.md")
    ap.add_argument("action", choices=["init", "add", "ask", "done", "reopen", "block", "answer", "people", "link", "note", "retext", "reassign", "hold", "today", "repeat", "tag", "options", "steps", "category", "route", "list", "check"])
    ap.add_argument("ids", nargs="*", help="item ids for done / reopen / block / answer / people / link / note / retext / reassign / hold / today / repeat / tag / steps / category; the path for route")
    ap.add_argument("--project"); ap.add_argument("--file")
    ap.add_argument("--name"); ap.add_argument("--text")
    ap.add_argument("--owner", help="on add, who the new task is for; on reassign, the owner it moves to (%s, @claude, any @name); on list, the owner to filter by" % OWNER)
    ap.add_argument("--to"); ap.add_argument("--from", dest="frm")
    ap.add_argument("--by"); ap.add_argument("--reason", help="on block, why; on reassign, why it moved (it goes in the log line, not on the item)")
    ap.add_argument("--due", help="on add / ask, the day the new item is owed by; on today, the day to put on an item that exists (default: the clock's own day) -- `none` takes the day back off")
    ap.add_argument("--milestone", help="on add / ask: the heading the item goes under; it must already be on the ledger unless --new-milestone is passed with it")
    ap.add_argument("--new-milestone", action="store_true", help="on add / ask: the --milestone is a new heading for this ledger, start it")
    ap.add_argument("--until", help="on hold: the day the task comes back (YYYY-MM-DD); default is %d days out" % HOLD_DAYS)
    ap.add_argument("--held", action="store_true", help="on list: include the tasks on hold (they are left out by default)")
    ap.add_argument("--link", action="append", default=[],
                    help="a → link: on add / ask the file it lives in; on done / link the RESULT -- what the item built (a route like /glossary, or a path). On done and link it is ADDED to the links the item has (on a done item it goes first); --replace sets the list instead")
    ap.add_argument("--replace", action="store_true",
                    help="on link / done: the --link given become the item's whole list of links instead of being added to it; `link <id> --replace` with no --link clears them")
    ap.add_argument("--note", help="one line to keep in mind while doing this item; the viewer shows it under the item")
    ap.add_argument("--options", help="on ask, and on the options verb: the presses the viewer draws for the question, named by you, | between them (\"Friday | Monday | neither\"); two to six short phrases; empty clears. An option may carry the thing to look at as Name=brain/relative/path, and a question tagged pick needs two such")
    ap.add_argument("--set", dest="steps", help="on steps: the steps the owner takes to finish a task, | between them (\"Look up the bill at site.com, Billing | Send her the number\"); each a short imperative line with the place to go when there is one, %d at most, %d characters each, never an id without its clause, never the history (that is the note). Replaces the list; \"\" clears it. steps <id> alone prints them" % (STEPS_MAX, STEP_CHARS))
    ap.add_argument("--tick", help="on steps: the number of the step to mark done (1 to the count)")
    ap.add_argument("--untick", help="on steps: the number of the step to mark not done again")
    ap.add_argument("--tag", action="append", default=[],
                    help="on add / ask, a #tag for the new item; on tag, the tag to put on (or take off) an item that exists. A tag the readme's tag table does not define is refused")
    ap.add_argument("--call", nargs="?", const="", default=None,
                    help="the people/ slug whose next call this item is raised on: stored as the #call: tag on add / ask / tag, so the Today page leaves it out and that person's call prep carries it; on list, the slug to filter by (bare --call = every call-scoped item)")
    ap.add_argument("--remove", action="store_true", help="on tag: take the tag off instead of putting it on")
    ap.add_argument("--for", dest="category",
                    help="what an item for the owner asks of him, one of: %s (a question to him: decide or review). Required on add --owner %s, "
                         "ask --to %s and reassign to him, refused otherwise with where the item goes instead; talk names ONE person "
                         "(--people or --call) and writes their call tag. On the category verb, sets or changes it (none takes it off an item "
                         "that is not his); on list, an exact filter (none = no category) that narrows --json too" % (", ".join(CATEGORIES), OWNER, OWNER))
    ap.add_argument("--people", action="append", default=[],
                    help="the people/ slugs this item concerns, comma-separated (on add / ask / people); on list, the slug to filter by")
    ap.add_argument("--source", help="who found it (night-agent-86, brain-lint, dispatcher, handoff): stored as the #source: tag on add / ask, required on repeat; on list, a PREFIX to filter by")
    ap.add_argument("--key", help="the producer's own stable id for a finding (L12:people/x.md, obs41): stored as the #key: tag on add / ask; on repeat, finds the one open item carrying it; on list, an exact filter")
    ap.add_argument("--shared-with", dest="shared_with", help="on list: only the items shared with that space, by its name or its label (any case); `any` = shared with anyone. It narrows --json too")
    ap.add_argument("--open", action="store_true"); ap.add_argument("--questions", action="store_true"); ap.add_argument("--json", action="store_true")
    ap.add_argument("--agent", default="brain-tasks")
    ap.add_argument("--verbose", action="store_true", help="on list: include notes and links in text output. On check: print each item a cold reader cannot follow, with why (correction #98)")
    a = ap.parse_args(argv)
    try:
        if a.action == "route":
            # WHICH LEDGER a finding about this file belongs on (2026-09-17). Read-only by design: no write, no log
            # line, so a producer may call it once per finding without leaving a trail of its own bookkeeping.
            if not a.ids:
                raise LedgerError("route wants a brain-relative path (e.g. route people/a-mentee.md)")
            hid, rel = route(a.ids[0])
            print(json.dumps({"holon": hid, "file": rel}, ensure_ascii=False) if a.json else "%s\t%s" % (hid, rel))
            return
        if a.action == "check":
            targets = [(a.project, None)] if a.project else [(hid, None) for hid, _n, _r in ledgers()]
            if a.file:
                targets = [(None, a.file)]
            bad = 0
            for proj, fil in targets:
                path, rel = resolve(proj, fil)
                if not os.path.isfile(path):
                    print("MISSING  %s (registry names it, no file)" % rel); bad += 1; continue
                p = parse(read(path)); s = summary(p)
                if p["errors"]:
                    bad += 1; print("BROKEN   %s" % rel)
                    for e in p["errors"]:
                        print("   " + e)
                else:
                    print("OK       %s -- %d tasks (%d open, %d done, %d blocked, %d overdue%s), %d questions open"
                          % (rel, s["tasks"], s["open"], s["done"], s["blocked"], s["overdue"],
                             ", %d on hold" % s["held"] if s["held"] else "", s["questions_open"]))
                    # correction #98 (2026-10-02): reported, never a failure -- the exit code is unchanged
                    cold = [(i["id"], cold_reasons(i["text"], i["links"]) + judge_reasons(i["text"])) for i in p["items"] if owner_item_open(i)]
                    cold = [(iid, r) for iid, r in cold if r]
                    if cold:
                        print("   COLD   %d open item(s) addressed to the owner a cold reader cannot follow (correction #98): %s"
                              % (len(cold), ", ".join(iid for iid, _r in cold)))
                        if a.verbose:
                            for iid, r in cold:
                                print("      %s  %s" % (iid, "; ".join(r)))
                    # the pose gate (2026-10-05): an open question to the owner the tool would now refuse FAILS the check,
                    # so the rounds check (playbook Step 0.5d runs `check`) catches one that got in before the gate or around it
                    posed = [(i["id"], pose_reasons(i["text"], i.get("to"), asker=i.get("owner"))) for i in p["items"] if question_to_owner_open(i)]
                    posed = [(iid, r) for iid, r in posed if r]
                    # the category gate (2026-11-30): every open item for the owner carries what it asks of him. Counted
                    # always; a FAILURE for one filed since the gate (it got in around it), never for one a person filed
                    unsorted = [(i, category_problem(i)) for i in p["items"] if owner_item_open(i)]
                    unsorted = [(i, r) for i, r in unsorted if r]
                    if unsorted:
                        print("   WARN   %d open item(s) for %s with no category (%s): %s"
                              % (len(unsorted), OWNER, ", ".join(CATEGORIES), ", ".join(i["id"] for i, _r in unsorted)))
                        hard = [i for i, _r in unsorted if i["created"] >= CATEGORY_SINCE
                                and not filed_by_person(i.get("source"), i.get("owner") if i["kind"] == "question" else None)]
                        if hard:
                            bad += 1
                            print("   UNSORTED  %d of them filed since %s, which the category gate refuses: %s"
                                  % (len(hard), CATEGORY_SINCE, ", ".join(i["id"] for i in hard)))
                        if a.verbose:
                            for i, r in unsorted:
                                print("      %s  %s" % (i["id"], r))
                    if posed:
                        bad += 1
                        print("   POSED  %d open question(s) to %s the pose gate refuses (2026-10-05): %s"
                              % (len(posed), OWNER, ", ".join(iid for iid, _r in posed)))
                        if a.verbose:
                            for iid, r in posed:
                                print("      %s  %s" % (iid, "; ".join(r)))
            sys.exit(2 if bad else 0)
        if a.action == "list":
            # EVERY REGISTERED LEDGER when neither --project nor --file is given (2026-09-17). The boot recap's own
            # command -- CLAUDE.md section 5B step 6, `list --open --owner @me` with no project -- answered "holon
            # None has no `tasks` field" until today. The registry is read the way `check` reads it: one target per
            # holon row that names a `tasks` file. One ledger prints exactly as it always did; several print one after
            # another under their own headers, and --json returns one object per ledger.
            targets = [(a.project, a.file)] if (a.project or a.file) else [(hid, None) for hid, _n, _r in ledgers()]
            if not targets:
                raise LedgerError("no holon in context/holon-registry.json names a `tasks` file (add one, or pass --file)")
            if a.category and a.category.strip().lower() not in CATEGORIES + ("none", "-"):
                raise LedgerError("--for on list is one of: %s, or none (the items with no category)" % ", ".join(CATEGORIES))
            # --shared-with (2026-11-09): resolved before anything prints, so an unknown name leaves stdout empty
            a.shared_want = None
            if a.shared_with is not None:
                try:
                    a.shared_want = shared_filter(a.shared_with)
                except LedgerError as e:
                    sys.stderr.write("tasks.py: %s\n" % e)
                    sys.exit(2)
            out, first = [], True
            for proj, fil in targets:
                path, rel = resolve(proj, fil)
                if not os.path.isfile(path):
                    if a.json:
                        out.append({"project": proj, "file": rel, "missing": True})
                    else:
                        print(("" if first else "\n") + "MISSING  %s (the registry names it, no file)" % rel)
                        first = False
                    continue
                p = parse(read(path))
                mark_shared(p, proj)   # the computed facet: in memory only, never written (2026-11-09)
                if a.json:
                    # --source / --key narrow the JSON too (2026-09-17): a producer asking "is my finding already
                    # filed?" wants its own items back, not the ledger. Items and groups are sliced together so they
                    # agree; `summary` stays the WHOLE ledger's counts, as it always was. The older filters
                    # (--open, --owner, --questions, --people, --held) still shape the printed list only -- unchanged.
                    q = {k: v for k, v in p.items() if k != "lines"}
                    if a.source or a.key or a.category:
                        q["items"] = [i for i in q["items"] if keeps(i, a)]
                        q["groups"] = {g: [i for i in rows if keeps(i, a)] for g, rows in q["groups"].items()}
                    if a.shared_want is not None:   # --shared-with narrows the JSON too (2026-11-09)
                        q["items"] = [i for i in q["items"] if shared_keeps(i, a.shared_want)]
                        q["groups"] = {g: [i for i in rows if shared_keeps(i, a.shared_want)] for g, rows in q["groups"].items()}
                    out.append({"project": proj, "file": rel} | q | {"summary": summary(p), "purpose": purpose_of(rel)})
                    continue
                if not first:
                    print("")
                first = False
                print_list(rel, p, a)
            if a.json:
                print(json.dumps(out, ensure_ascii=False, indent=1))
            return
        if a.action == "repeat":
            # An id names the item; --key finds it instead, which is how a producer that does not remember ids (a cron,
            # a lint run) reaches the item it filed last time. Exit 3 = nothing open under that key, so the caller files
            # a NEW item; exit 4 = more than one, which means the key is not unique and a human has to say which.
            src = norm_source(a.source)
            if a.ids:
                if len(a.ids) > 1:
                    raise LedgerError("repeat takes one item id (a repeat is one finding raised again)")
                path, rel = resolve(a.project, a.file); iid = a.ids[0]
            else:
                k = norm_key(a.key)
                hits = open_by_key(k, a.project, a.file)
                if not hits:
                    sys.stderr.write("no open item with key %s\n" % k); sys.exit(3)
                if len(hits) > 1:
                    sys.stderr.write("key %s is on %d open items: %s\n"
                                     % (k, len(hits), ", ".join("%s (%s)" % (h[3]["id"], h[1]) for h in hits)))
                    sys.exit(4)
                _proj, rel, path, it = hits[0]; iid = it["id"]
            res = {}
            apply(path, rel, "repeat", agent=a.agent, id=iid, source=src, text=a.text, result=res)
            print("%s repeat %d" % (iid, res.get("repeats", 0)))
            return
        path, rel = resolve(a.project, a.file)
        if a.action == "init":
            init(path, rel, a.project or rel, a.name or a.project or rel, a.agent); print("created %s" % rel); return
        if a.action in ("add", "ask"):
            res = {}
            iid = apply(path, rel, a.action, agent=a.agent, text=a.text, owner=a.owner, to=a.to, frm=a.frm, due=a.due, milestone=a.milestone, new_milestone=a.new_milestone, links=a.link, tags=a.tag, people=a.people, note=a.note, options=a.options, source=a.source, key=a.key, call=a.call, category=a.category, result=res)
            print("%s %s" % (iid, "added" if a.action == "add" else "asked"))
            print_filed(iid, res); return
        if not a.ids:
            raise LedgerError("give at least one item id")
        if a.action == "steps" and a.steps is None and a.tick is None and a.untick is None:
            # steps <id> prints them: read-only, no write, no log line
            parsed = parse(read(path))
            for iid in a.ids:
                it = find(parsed, iid)
                st = steps_list(it.get("steps"))
                print("%s · %s" % (iid, ("%d step%s, %s" % (len(st), "" if len(st) == 1 else "s", steps_words(it))) if st else "no steps"))
                for n, x in enumerate(st, 1):
                    print("  [%s] %d. %s" % ("x" if x["done"] else " ", n, x["text"]))
            return
        for iid in a.ids:
            res = {}
            apply(path, rel, a.action, agent=a.agent, id=iid, text=a.text, owner=a.owner, by=a.by, reason=a.reason, people=a.people, links=a.link, note=a.note, options=a.options, steps=a.steps, tick=a.tick, untick=a.untick, until=a.until, due=a.due, tags=a.tag, call=a.call, remove=a.remove, replace=a.replace, category=a.category, result=res)
            print("%s %s" % (iid, a.action))
            if res.get("unchanged"):
                print("%s already carries every link given; nothing written" % iid)
            print_filed(iid, res)
            for other in res.get("related", []):
                print("Also check %s %s in this ledger for the new file: %s" %
                      (other["id"], other["owner"], other["text"][:140]))
    except LedgerError as e:
        sys.exit("tasks.py: %s" % e)


if __name__ == "__main__":
    main()
