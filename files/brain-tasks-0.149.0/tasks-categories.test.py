#!/usr/bin/env python3
"""tasks-categories.test.py -- a category describes what the owner needs to do.
A task for the owner or a question addressed to them carries one category: decide, review,
send, talk, do (a question: decide or review). `add --owner <owner>`, `ask --to <owner>` and `reassign` to him without one
are refused, and the refusal names where the item goes instead; `talk` names one person and writes their call tag; the
facet survives every verb that rewrites a line; the `category` verb sets or changes it; `list --for` filters and narrows
--json; `check` warns on the old uncategorized items and fails on one filed since the gate.

Every test builds its own scratch brain in a temp folder (a holon registry naming one ledger, the ledger, people cards,
viewer settings naming the owner and a team owner, a log) and runs the real tasks.py as a subprocess with BRAIN_ROOT
pointing there, so no brain file is touched.

    python3 skills/brain-tasks/tasks-categories.test.py
"""

import datetime as dt
import json
import os
import shutil
import subprocess
import sys
import tempfile
import textwrap
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
TASKS_PY = os.path.join(HERE, "tasks.py")
LEDGER_REL = "test-holon/test-holon-tasks.md"
P = ("--project", "test-holon")

LEDGER = textwrap.dedent("""\
    # Test holon — tasks and questions
    > scratch ledger for tasks-categories.test.py

    ## Inbox
    - [ ] T-0001 2026-10-16 @editor · Hang the sign at the booth
    - [ ] T-0002 2026-10-16 @claude · Draft the welcome email for the new mentor
    - [?] Q-0001 2026-10-16 @claude → @editor · Should the booth open at nine, yes or no? A yes sets the opening time on the flyer.
    - [ ] T-0003 2026-10-16 @venue-contact · Send the partner list
    - [ ] T-0004 2026-10-16 @venue-contact · Call the venue
    """)


class TheCategoryOfAnItemForTheOwner(unittest.TestCase):

    def setUp(self):
        self.brain = tempfile.mkdtemp(prefix="tasks-categories-")
        for d in ("context", "test-holon", "people", "viewer"):
            os.makedirs(os.path.join(self.brain, d), exist_ok=True)
        self.put("context/holon-registry.json", json.dumps({"holons": [
            {"id": "test-holon", "name": "Test holon", "path": "test-holon/", "tasks": LEDGER_REL}]}))
        self.put("viewer/settings.json", json.dumps({"owner": "editor", "team_owners": ["team"]}))
        self.put("context/log.md", "# Log\n")
        self.put(LEDGER_REL, LEDGER)
        for slug in ("guest-contact", "team-contact", "venue-contact", "event-contact"):
            self.put("people/%s.md" % slug, "# %s\n" % slug)

    def tearDown(self):
        shutil.rmtree(self.brain, ignore_errors=True)

    def put(self, rel, text):
        with open(os.path.join(self.brain, rel), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)

    def raw(self, rel=LEDGER_REL):
        with open(os.path.join(self.brain, rel), encoding="utf-8") as f:
            return f.read()

    def line(self, iid):
        return next(l for l in self.raw().splitlines() if (" %s " % iid) in l)

    def run_tasks(self, *args):
        return subprocess.run([sys.executable, TASKS_PY] + list(args), cwd=self.brain, capture_output=True, text=True,
                              encoding="utf-8", timeout=120, env=dict(os.environ, BRAIN_ROOT=self.brain, PYTHONIOENCODING="utf-8"))

    def ok(self, *args):
        r = self.run_tasks(*args)
        self.assertEqual(r.returncode, 0, "tasks.py %s failed: %s %s" % (" ".join(args), r.stdout, r.stderr))
        return r.stdout

    def refused(self, needle, *args):
        r = self.run_tasks(*args)
        self.assertNotEqual(r.returncode, 0, "tasks.py %s was accepted: %s" % (" ".join(args), r.stdout))
        self.assertIn(needle, r.stderr, "the refusal did not say %r: %s" % (needle, r.stderr))
        return r.stderr

    def items(self, *more):
        out = json.loads(self.ok("list", *P, "--json", *more))
        return {i["id"]: i for i in out[0]["items"]}

    # ---- the gate

    def test_a_task_for_the_owner_without_a_category_is_refused_with_the_routing_table(self):
        before = self.raw()
        err = self.refused("an item for @editor carries --for", "add", *P, "--owner", "@editor", "--text", "Look at the venue contract")
        for words in ("decide, review, send, talk, do", "Claude's own work to @claude", "(@team-contact, @venue-contact)",
                      "--call", "hold --until", "a command's text is never on an item: it goes in the chat as a code block",
                      "the item that says to run the one in the chat is a do"):
            self.assertIn(words, err)
        self.assertEqual(before, self.raw(), "a refusal writes nothing")
        err = self.refused("is not a category", "add", *P, "--owner", "@editor", "--for", "think", "--text", "Look at the venue contract")
        self.assertIn("Claude's own work to @claude", err)

    def test_the_owner_as_me_is_gated_too_and_another_owner_is_not(self):
        self.refused("an item for @editor carries --for", "add", *P, "--owner", "@me", "--text", "Look at the venue contract")
        self.ok("add", *P, "--owner", "@claude", "--text", "Draft the venue contract summary")
        self.ok("add", *P, "--owner", "@team-contact", "--text", "Book the venue walk-through")

    def test_a_brain_whose_owner_is_me_gates_me(self):
        os.remove(os.path.join(self.brain, "viewer", "settings.json"))
        err = self.refused("an item for @me carries --for", "add", *P, "--owner", "@me", "--text", "Look at the venue contract")
        self.assertIn("Where none fits, it does not go to @me", err)
        self.ok("add", *P, "--owner", "@me", "--for", "do", "--text", "Sign the venue contract")

    def test_each_task_category_is_written_and_read_back(self):
        for n, cat in enumerate(("decide", "review", "send", "do"), 5):
            self.assertIn("T-%04d added" % n, self.ok("add", *P, "--owner", "@editor", "--for", cat, "--text", "A %s item" % cat))
            self.assertIn("· for:%s" % cat, self.line("T-%04d" % n))
            self.assertEqual(self.items()["T-%04d" % n]["category"], cat)
        self.assertIn("[for send]", self.raw("context/log.md"))
        self.assertIn("· for:decide · due:2026-12-15", self.ok("add", *P, "--owner", "@editor", "--for", "Decide", "--due", "2026-12-15",
                                                               "--text", "By 12/15, the host renews") and self.line("T-0009"))

    # ---- talk

    def test_talk_names_one_person_and_writes_their_call_tag(self):
        self.refused("names nobody", "add", *P, "--owner", "@editor", "--for", "talk", "--text", "Confirm the seating plan")
        self.refused("names 2", "add", *P, "--owner", "@editor", "--for", "talk", "--people", "guest-contact,event-contact", "--text", "Confirm the seating plan")
        self.refused("--call names event-contact", "add", *P, "--owner", "@editor", "--for", "talk", "--people", "guest-contact",
                     "--call", "event-contact", "--text", "Confirm the seating plan")
        self.ok("add", *P, "--owner", "@editor", "--for", "talk", "--people", "guest-contact", "--text", "Confirm the seating plan")
        l = self.line("T-0005")
        self.assertIn("· for:talk", l)
        self.assertIn("· people:guest-contact", l)
        self.assertIn("· #call:guest-contact", l)
        self.ok("add", *P, "--owner", "@editor", "--for", "talk", "--call", "event-contact", "--text", "Ask about the Ramp card")
        self.assertIn("people:event-contact", self.line("T-0006"))
        self.assertIn("#call:event-contact", self.line("T-0006"))
        self.assertEqual(self.items()["T-0006"]["call"], "event-contact")
        self.assertIn("T-0006", self.ok("list", *P, "--call", "event-contact", "--open"))

    # ---- questions

    def test_a_question_to_the_owner_is_decide_or_review_only(self):
        q = "Should the flyer say nine or ten? Your answer sets the time printed."
        self.refused("an item for @editor carries --for", "ask", *P, "--to", "@editor", "--text", q, "--options", "nine | ten")
        err = self.refused("a question to @editor is decide or review, not send", "ask", *P, "--to", "@editor", "--for", "send", "--text", q, "--options", "nine | ten")
        self.assertIn("add --owner @editor --for send", err)
        self.refused("decide or review, not talk", "ask", *P, "--to", "@editor", "--for", "talk", "--text", q, "--options", "nine | ten")
        self.ok("ask", *P, "--to", "@editor", "--for", "decide", "--text", q, "--options", "nine | ten")
        self.assertIn("· for:decide · options:nine | ten", self.line("Q-0002"))
        self.ok("ask", *P, "--to", "@editor", "--for", "review", "--text", "Is the flyer draft right, line by line? Your marks go into the print file.")
        self.assertEqual(self.items()["Q-0003"]["category"], "review")
        self.ok("ask", *P, "--to", "@claude", "--from", "@editor", "--text", "Can the flyer go out Friday?")

    def test_the_pose_gate_still_speaks_first(self):
        self.refused("cannot be put to the owner", "ask", *P, "--to", "@editor", "--text", "The night agent found the flyer is late")

    def test_what_a_person_files_in_their_own_words_arrives_as_written(self):
        # a question a contact asks the owner, and a task whose source is a person's card (how the sharing service files a partner's)
        self.ok("ask", *P, "--to", "@editor", "--from", "@guest-contact", "--text", "Can we move the booth shift to Saturday?")
        self.assertNotIn("for:", self.line("Q-0002"))
        self.ok("add", *P, "--owner", "@editor", "--source", "guest-contact", "--text", "Bring the banner on Saturday")
        self.assertNotIn("for:", self.line("T-0005"))
        self.refused("an item for @editor carries --for", "add", *P, "--owner", "@editor", "--source", "team-brain", "--text", "Bring the banner")

    # ---- reassign

    def test_a_task_moved_to_the_owner_needs_a_category_and_keeps_it_when_it_leaves(self):
        self.refused("an item for @editor carries --for", "reassign", "T-0002", *P, "--owner", "@editor")
        self.assertIn("@claude ·", self.line("T-0002"))
        self.refused("is not a category", "reassign", "T-0002", *P, "--owner", "@editor", "--for", "maybe")
        self.ok("reassign", "T-0002", *P, "--owner", "@editor", "--for", "send")
        self.assertIn("T-0002 2026-10-16 @editor · Draft the welcome email for the new mentor · for:send", self.line("T-0002"))
        self.ok("reassign", "T-0002", *P, "--owner", "@team-contact")
        self.assertIn("@team-contact · Draft the welcome email for the new mentor · for:send", self.line("T-0002"))
        self.ok("reassign", "T-0002", *P, "--owner", "@editor")       # it carries its category back
        self.ok("reassign", "T-0003", *P, "--owner", "@editor", "--for", "talk", "--people", "venue-contact")
        self.assertIn("for:talk", self.line("T-0003"))
        self.assertIn("#call:venue-contact", self.line("T-0003"))

    # ---- the facet survives every verb that rewrites a line

    def test_the_category_survives_every_rewrite(self):
        self.ok("category", "T-0001", *P, "--for", "do")
        steps = [("retext", "--text", "Hang the sign at the booth before noon"), ("note", "--note", "the ladder is in the van"),
                 ("link", "--link", "people/guest-contact.md"), ("steps", "--set", "Find the ladder | Hang it"),
                 ("tag", "--tag", "future"), ("tag", "--tag", "future", "--remove"), ("people", "--people", "guest-contact"),
                 ("today", "--due", "2026-12-20"), ("hold", "--until", "2099-01-01"), ("reopen",), ("block", "--reason", "the van"),
                 ("reopen",), ("reassign", "--owner", "@claude"), ("reassign", "--owner", "@editor"), ("done",), ("reopen",)]
        for verb, *more in steps:
            self.ok(verb, "T-0001", *P, *more)
            self.assertIn("· for:do", self.line("T-0001"), "the category was lost by %s" % verb)
        self.ok("category", "Q-0001", *P, "--for", "decide")
        self.ok("options", "Q-0001", *P, "--options", "yes | no")
        self.ok("answer", "Q-0001", *P, "--text", "yes")
        self.assertIn("· for:decide", self.line("Q-0001"))
        self.ok("reopen", "Q-0001", *P)
        self.assertIn("· for:decide", self.line("Q-0001"))

    # ---- the category verb

    def test_the_category_verb_sets_changes_and_refuses(self):
        self.ok("category", "T-0001", *P, "--for", "review")
        self.assertIn("· for:review", self.line("T-0001"))
        self.refused("already reads exactly that", "category", "T-0001", *P, "--for", "review")
        self.ok("category", "T-0001", *P, "--for", "do")
        self.assertIn("T-0001 for do (was review)", self.raw("context/log.md"))
        self.refused("decide or review, not do", "category", "Q-0001", *P, "--for", "do")
        self.refused("category wants --for", "category", "T-0001", *P)
        self.refused("an item for him keeps a category", "category", "T-0001", *P, "--for", "none")
        # talk through the verb: the person, and their call tag; leaving talk takes the tag off
        self.refused("names nobody", "category", "T-0001", *P, "--for", "talk")
        self.ok("category", "T-0001", *P, "--for", "talk", "--people", "event-contact")
        self.assertIn("people:event-contact", self.line("T-0001"))
        self.assertIn("#call:event-contact", self.line("T-0001"))
        self.ok("category", "T-0001", *P, "--for", "decide")
        self.assertNotIn("#call:", self.line("T-0001"))
        self.assertIn("people:event-contact", self.line("T-0001"))
        self.refused("--call goes with talk", "category", "T-0001", *P, "--for", "review", "--call", "event-contact")
        # an item that is not the owner's may carry one and lose it
        self.ok("category", "T-0002", *P, "--for", "send")
        self.ok("category", "T-0002", *P, "--for", "none")
        self.assertNotIn("for:", self.line("T-0002"))

    # ---- list and json

    def test_list_filters_and_json_carries_the_category(self):
        self.ok("category", "T-0001", *P, "--for", "do")
        self.ok("category", "Q-0001", *P, "--for", "decide")
        out = self.ok("list", *P, "--for", "do")
        self.assertIn("T-0001", out)
        self.assertIn("for:do", out)
        self.assertNotIn("Q-0001", out)
        got = self.items("--for", "decide")
        self.assertEqual(list(got), ["Q-0001"], "--for narrows --json")
        every = self.items()
        self.assertEqual(every["T-0001"]["category"], "do")
        self.assertIsNone(every["T-0002"]["category"], "every item carries the key, null when it has none")
        self.assertIn("T-0002", self.items("--for", "none"))
        self.assertNotIn("T-0001", self.items("--for", "none"))
        self.refused("--for on list is one of", "list", *P, "--for", "think")

    # ---- check

    def test_check_warns_on_old_items_and_fails_on_one_filed_since_the_gate(self):
        r = self.run_tasks("check", *P)
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("WARN   2 open item(s) for @editor with no category", r.stdout)
        self.assertNotIn("UNSORTED", r.stdout)
        # one that got in around the gate today (a hand edit): the check fails on it
        today = dt.date.today().isoformat()
        self.put(LEDGER_REL, self.raw() + "- [ ] T-0009 %s @editor · Written by hand with no category\n" % today)
        r = self.run_tasks("check", *P, "--verbose")
        self.assertEqual(r.returncode, 2, r.stdout)
        self.assertIn("UNSORTED  1 of them filed since 2026-11-30, which the category gate refuses: T-0009", r.stdout)
        self.assertIn("T-0009  no category", r.stdout)
        for iid, cat in (("T-0009", "do"), ("T-0001", "do"), ("Q-0001", "decide")):
            self.ok("category", iid, *P, "--for", cat)
        r = self.run_tasks("check", *P)
        self.assertEqual(r.returncode, 0, r.stdout)
        self.assertNotIn("no category", r.stdout)


if __name__ == "__main__":
    unittest.main(verbosity=2)
