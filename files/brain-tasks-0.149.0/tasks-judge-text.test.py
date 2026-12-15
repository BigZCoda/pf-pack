#!/usr/bin/env python3
"""tasks-judge-text.test.py -- a card that asks the owner to judge a text shows the text in quotes (2026-10-21,
brain-central T-0184).

The first example mixes a draft with the question. The second quotes it separately.
The tool warns when a question for the owner names a text to review
in its ask and carries no quoted passage of four words or more, and `check` counts it among the COLD items.

Every test builds its own scratch brain in a temp folder (a holon registry naming one ledger, the ledger, a log, and a
viewer settings file naming the owner; since 2026-11-30 an item for him carries --for, its category) and runs the real tasks.py as a subprocess with BRAIN_ROOT pointing there, so no
brain file is touched.

    python skills/brain-tasks/tasks-judge-text.test.py
"""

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
WARN = "WARN: it asks the owner to judge"

# Keep the same workshop purpose in both examples. Only the second quotes the passage.
BEFORE = ("Does this one-sentence purpose fit the workshop? Each visitor builds a model in one session. "
          "A yes puts the purpose in the workshop guide.")
AFTER = ("Is this the right direction for the workshop? The draft purpose reads "
         "\"Each visitor builds a model in one session.\" A yes puts the purpose in the workshop guide.")

LEDGER = textwrap.dedent("""\
    # Test holon — tasks and questions
    > scratch ledger for tasks-judge-text.test.py

    ## Inbox
    - [?] Q-0001 2026-10-21 @claude → @editor · Is this the right direction for the welcome page, yes or no? A yes means it is built next.
    """)


class AJudgedTextStandsInQuotes(unittest.TestCase):

    def setUp(self):
        self.brain = tempfile.mkdtemp(prefix="tasks-judge-text-")
        for d in ("context", "test-holon", "viewer"):
            os.makedirs(os.path.join(self.brain, d), exist_ok=True)
        self.put("context/holon-registry.json", json.dumps({"holons": [
            {"id": "test-holon", "name": "Test holon", "path": "test-holon/", "tasks": LEDGER_REL}]}))
        self.put("viewer/settings.json", json.dumps({"owner": "editor"}))
        self.put("context/log.md", "# Log\n")
        self.put(LEDGER_REL, LEDGER)

    def tearDown(self):
        shutil.rmtree(self.brain, ignore_errors=True)

    def put(self, rel, text):
        with open(os.path.join(self.brain, rel), "w", encoding="utf-8", newline="\n") as f:
            f.write(text)

    def raw(self, rel=LEDGER_REL):
        with open(os.path.join(self.brain, rel), encoding="utf-8") as f:
            return f.read()

    def run_tasks(self, *args):
        r = subprocess.run([sys.executable, TASKS_PY] + list(args), cwd=self.brain, capture_output=True, text=True,
                           timeout=120, env=dict(os.environ, BRAIN_ROOT=self.brain))
        self.assertEqual(r.returncode, 0, "tasks.py %s failed: %s %s" % (" ".join(args), r.stdout, r.stderr))
        return r

    def test_an_unquoted_draft_is_warned_and_still_filed(self):
        r = self.run_tasks("ask", "--project", "test-holon", "--to", "@editor", "--for", "review", "--text", BEFORE, "--options", "it fits | change it")
        self.assertIn(WARN + " 'this one-sentence purpose'", r.stderr)
        self.assertIn("in quotes as their own passage", r.stderr)
        self.assertIn("a defining clause", r.stderr)
        self.assertIn("Q-0002 asked", r.stdout)
        self.assertIn("Q-0002", self.raw(), "a WARN is not a refusal: the question is filed")

    def test_a_quoted_draft_is_not_warned(self):
        r = self.run_tasks("ask", "--project", "test-holon", "--to", "@editor", "--for", "review", "--text", AFTER, "--options", "it fits | change it")
        self.assertNotIn(WARN, r.stderr)

    def test_a_question_to_claude_is_not_his_to_read(self):
        r = self.run_tasks("ask", "--project", "test-holon", "--to", "@claude", "--text", BEFORE)
        self.assertNotIn(WARN, r.stderr)

    def test_a_task_for_the_owner_is_checked_and_one_for_claude_is_not(self):
        text = "Read the draft purpose for the workshop and say whether it fits the schedule."
        self.assertIn(WARN + " 'the draft purpose'", self.run_tasks("add", "--project", "test-holon", "--owner", "@editor", "--for", "review", "--text", text).stderr)
        self.assertNotIn(WARN, self.run_tasks("add", "--project", "test-holon", "--owner", "@claude", "--text", text).stderr)

    def test_retext_into_the_bad_shape_is_warned(self):
        r = self.run_tasks("retext", "Q-0001", "--project", "test-holon", "--text", BEFORE)
        self.assertIn(WARN, r.stderr)

    def test_a_line_on_a_drawing_is_not_a_text_to_judge(self):
        text = "Open the onboarding drawing and drag a part across a line; that line should route around the part. Say if it does."
        self.assertNotIn(WARN, self.run_tasks("add", "--project", "test-holon", "--owner", "@editor", "--for", "review", "--text", text).stderr)

    def test_check_counts_an_open_one_among_the_cold_items(self):
        # The COLD report checks a fixed legacy alias, independent of the default owner.
        self.put("viewer/settings.json", json.dumps({"owner": "example"}))
        self.run_tasks("ask", "--project", "test-holon", "--to", "@example", "--for", "review", "--text", BEFORE, "--options", "it fits | change it")
        r = subprocess.run([sys.executable, TASKS_PY, "check", "--project", "test-holon", "--verbose"], cwd=self.brain,
                           capture_output=True, text=True, timeout=120, env=dict(os.environ, BRAIN_ROOT=self.brain))
        out = r.stdout + r.stderr
        self.assertIn("COLD", out)
        self.assertIn("Q-0002", out)
        self.assertIn("this one-sentence purpose", out)


if __name__ == "__main__":
    unittest.main(verbosity=2)
