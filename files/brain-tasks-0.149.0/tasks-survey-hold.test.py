#!/usr/bin/env python3
"""tasks-survey-hold.test.py -- a survey question is held the way a task is (2026-12-04, brain-viewer T-0536).

Only an open question tagged `survey` can be held, so a long survey can be finished later.

Claims:
1. `hold` on an open survey question writes `until:` (three days by default, `--until` for a day), and `is_held` reads it
   as held until that day; `list --open` leaves it out and `list --open --held` shows it.
2. `hold` on a question that is not a survey is still refused, and on an answered survey question too.
3. `reopen` brings a held survey question back open with no `until:`, and logs "back from hold".
4. `answer` on a held survey question answers it and takes the `until:` off.

Every test builds its own scratch brain in a temp folder and runs the real tasks.py with BRAIN_ROOT pointing there, so no
brain file is touched.

    python skills/brain-tasks/tasks-survey-hold.test.py
"""

import datetime as dt
import importlib.util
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

LEDGER = textwrap.dedent("""\
    # Test holon — tasks and questions
    > scratch ledger for tasks-survey-hold.test.py

    ## Inbox
    - [?] Q-0001 2026-12-04 @claude → @me · Which workshop activities should appear by default? · #survey · → deliverables/a-survey.md
    - [?] Q-0002 2026-12-04 @claude → @me · Is the sign ready, yes or no? A yes closes the hanging task.
    - [a] Q-0003 2026-12-04 @claude → @me · How did the first survey go? · #survey · answer:2026-12-04 Survey done
    - [ ] T-0001 2026-12-04 @me · Hang the sign
    """)


def load_tasks():
    spec = importlib.util.spec_from_file_location("tasks_under_test", TASKS_PY)
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


class ASurveyQuestionIsHeld(unittest.TestCase):

    def setUp(self):
        self.brain = tempfile.mkdtemp(prefix="tasks-survey-hold-")
        for d in ("context", "test-holon", "deliverables"):
            os.makedirs(os.path.join(self.brain, d), exist_ok=True)
        self.put("context/holon-registry.json", json.dumps({"holons": [
            {"id": "test-holon", "name": "Test holon", "path": "test-holon/", "tasks": LEDGER_REL}]}))
        self.put("context/log.md", "# Log\n")
        self.put("deliverables/a-survey.md", "# A survey\n")
        self.put(LEDGER_REL, LEDGER)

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
        env = dict(os.environ, BRAIN_ROOT=self.brain)
        return subprocess.run([sys.executable, TASKS_PY] + list(args), capture_output=True, text=True, env=env,
                              cwd=self.brain, encoding="utf-8")

    def test_1_hold_writes_until_and_is_held_reads_it(self):
        r = self.run_tasks("hold", "--project", "test-holon", "Q-0001")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("until:", self.line("Q-0001"))
        self.assertTrue(self.line("Q-0001").startswith("- [?] Q-0001"), "a held survey question stays open")
        later = (dt.date.today() + dt.timedelta(days=10)).isoformat()
        r = self.run_tasks("hold", "--project", "test-holon", "Q-0001", "--until", later)
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertIn("until:" + later, self.line("Q-0001"))
        tasks = load_tasks()
        it = next(i for i in tasks.parse(self.raw())["items"] if i["id"] == "Q-0001")
        self.assertTrue(tasks.is_held(it), "is_held reads a survey question with a day ahead as held")
        self.assertFalse(tasks.is_held(it, later), "on the day itself it is back")
        r = self.run_tasks("list", "--project", "test-holon", "--open")
        self.assertNotIn("Q-0001", r.stdout, "list --open leaves a held survey question out")
        r = self.run_tasks("list", "--project", "test-holon", "--open", "--held")
        self.assertIn("Q-0001", r.stdout, "list --open --held shows it")

    def test_2_other_questions_are_still_refused(self):
        r = self.run_tasks("hold", "--project", "test-holon", "Q-0002")
        self.assertNotEqual(r.returncode, 0, "a question that is not a survey is answered, not held")
        self.assertNotIn("until:", self.line("Q-0002"))
        r = self.run_tasks("hold", "--project", "test-holon", "Q-0003")
        self.assertNotEqual(r.returncode, 0, "an answered survey question is not held")
        self.assertNotIn("until:", self.line("Q-0003"))
        tasks = load_tasks()
        it = dict(next(i for i in tasks.parse(self.raw())["items"] if i["id"] == "Q-0002"), until="2999-01-01")
        self.assertFalse(tasks.is_held(it), "an until: on a question that is not a survey does not hold it")

    def test_3_reopen_brings_it_back(self):
        self.assertEqual(self.run_tasks("hold", "--project", "test-holon", "Q-0001").returncode, 0)
        r = self.run_tasks("reopen", "--project", "test-holon", "Q-0001")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(self.line("Q-0001").startswith("- [?] Q-0001"))
        self.assertNotIn("until:", self.line("Q-0001"))
        self.assertIn("back from hold", self.raw("context/log.md"))

    def test_4_answer_takes_the_hold_off(self):
        self.assertEqual(self.run_tasks("hold", "--project", "test-holon", "Q-0001").returncode, 0)
        r = self.run_tasks("answer", "--project", "test-holon", "Q-0001", "--text", "Survey done: 30 of 30 answered")
        self.assertEqual(r.returncode, 0, r.stderr)
        self.assertTrue(self.line("Q-0001").startswith("- [a] Q-0001"))
        self.assertNotIn("until:", self.line("Q-0001"))


if __name__ == "__main__":
    unittest.main(verbosity=2)
