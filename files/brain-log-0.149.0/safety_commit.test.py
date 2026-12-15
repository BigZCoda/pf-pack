#!/usr/bin/env python3
"""safety_commit.test.py -- identify oversized files by name before committing.

Each test builds a scratch brain in a temp folder: a git repo whose .gitignore holds the key files, a log with no ROUNDS
line today, a copy of safety_commit.py, and a stand-in log.py that records what would have been logged. A file over
95 MB is refused, named with its size on stdout and, on a real run, in a FLAGGED log line, and nothing is committed; a
file over 50 MB is named and committed. No remote is set, so nothing is ever pushed, and the brain's own repo and log
are not touched.

The token guard (2026-11-16): a staged file with a token-shaped line is held back (unstaged) while a clean file in the
same run is committed and pushed to a bare repository in the temp folder; the held file is named with its line and the
prefix type on stdout, in a FLAGGED log line and in a task for Claude (a stand-in tasks.py records the calls); a fake
listed in token-allow.txt with a reason passes; a placeholder does not trip it; a dry run says what it would hold and
touches nothing; and no output, log line or task ever carries the token. The fakes are built at run time, so this file
holds no token shape of its own.

    python skills/brain-log/safety_commit.test.py
"""

import os
import shutil
import subprocess
import sys
import tempfile
import unittest

HERE = os.path.dirname(os.path.abspath(__file__))
MB = 1024 * 1024
KEY_FILES = ["APIZZLE.txt", "PF App API.txt", "Onboarding API.txt", "pfk_key.txt", "deepseek_key.txt", "Claude SetupToken.txt", "hf_key.txt", "typeform_key.txt", "calendar_ical.txt", "tally_key.txt",
             "viewer/sharing-signin.json", "viewer/device-signin.json"]
STUB_LOG = 'import sys\nwith open(__file__ + ".lines", "a", encoding="utf-8") as f:\n    f.write(" | ".join(sys.argv[1:]) + "\\n")\n'
# A stand-in tasks.py: records each call; `repeat` exits with the number in tasks.py.repeat-exit (default 3, none open).
STUB_TASKS = (STUB_LOG + 'import os\nif sys.argv[1:2] == ["repeat"]:\n    p = __file__ + ".repeat-exit"\n'
              '    sys.exit(int(open(p).read()) if os.path.exists(p) else 3)\n')
# Made-up tokens, put together at run time so this file carries no token shape itself.
BODY = "".join("%s%d" % (c, i % 10) for i, c in enumerate("AbCdEfGhJkLmNpQrStUv"))
FAKES = {
    "pf_tok_": "pf" + "_tok_" + BODY, "pfk_": "pf" + "k_" + BODY, "frt_": "fr" + "t_" + BODY,
    "sk-ant-": "sk" + "-ant-" + BODY, "sk-": "sk" + "-" + BODY, "hf_": "h" + "f_" + BODY, "sbp_": "sb" + "p_" + BODY,
    "github_pat_": "github" + "_pat_" + BODY, "gh*_": "gh" + "p_" + BODY, "AIza": "AI" + "za" + BODY + BODY,
    "tly-": "tl" + "y-" + BODY, "JWT": "ey" + "J" + BODY + ".ey" + "J" + BODY + "." + BODY,
    "Bearer": "Authorization: Bear" + "er " + BODY + BODY,
}


class ScratchBrain(unittest.TestCase):

    def setUp(self):
        self.root = tempfile.mkdtemp(prefix="safety-commit-test-")
        os.makedirs(os.path.join(self.root, "skills", "brain-log"))
        os.makedirs(os.path.join(self.root, "context"))
        shutil.copy(os.path.join(HERE, "safety_commit.py"), os.path.join(self.root, "skills", "brain-log"))
        self.write("skills/brain-log/log.py", STUB_LOG)
        self.write(".gitignore", "\n".join(KEY_FILES + ["skills/brain-log/log.py.lines", "__pycache__/"]) + "\n")
        self.write("context/log.md", "# log\n[2026-01-01 09:00] [claude-code] MODIFIED -- a.md -- an old line\n")
        self.git("init", "-q", "-b", "main")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "start")

    def tearDown(self):
        shutil.rmtree(self.root, ignore_errors=True)

    def write(self, rel, text):
        p = os.path.join(self.root, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "w", encoding="utf-8", newline="\n") as f:
            f.write(text)

    def sized(self, rel, mb):
        p = os.path.join(self.root, rel)
        os.makedirs(os.path.dirname(p), exist_ok=True)
        with open(p, "wb") as f:
            f.truncate(int(mb * MB))

    def git(self, *args):
        return subprocess.run(["git", "-c", "user.name=test", "-c", "user.email=test@example.com"] + list(args),
                              cwd=self.root, capture_output=True, text=True, check=True).stdout

    def commits(self):
        return int(self.git("rev-list", "--count", "HEAD").strip())

    def logged(self):
        p = os.path.join(self.root, "skills", "brain-log", "log.py.lines")
        if not os.path.exists(p):
            return []
        with open(p, encoding="utf-8") as f:
            return f.read().splitlines()

    def run_it(self, *args):
        return subprocess.run([sys.executable, os.path.join(self.root, "skills", "brain-log", "safety_commit.py")] + list(args),
                              cwd=self.root, capture_output=True, text=True)


class TheKeyFiles(ScratchBrain):
    """The list here is the script's list (2026-11-17, T-0383: the device sign-in file joined both)."""

    def test_this_copy_matches_the_script(self):
        sys.path.insert(0, HERE)
        try:
            import safety_commit
        finally:
            sys.path.remove(HERE)
        self.assertEqual(safety_commit.KEY_FILES, KEY_FILES)
        self.assertIn("viewer/device-signin.json", KEY_FILES)

    def test_a_device_signin_file_git_does_not_ignore_refuses_the_commit(self):
        self.write(".gitignore", "\n".join([k for k in KEY_FILES if k != "viewer/device-signin.json"]
                                           + ["skills/brain-log/log.py.lines", "__pycache__/"]) + "\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("key file not ignored by git: viewer/device-signin.json", r.stdout)
        self.assertEqual(self.commits(), 1)


class TheSizeGuard(ScratchBrain):

    def test_a_dry_run_refuses_a_100_mb_file_by_name(self):
        self.sized("deliverables/studio/print-package.zip", 100)
        self.write("notes.md", "a small change\n")
        r = self.run_it("--dry-run")
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("REFUSED", r.stdout)
        self.assertIn("deliverables/studio/print-package.zip (100.0 MB)", r.stdout)
        self.assertNotIn("DRY RUN, would commit", r.stdout)
        self.assertEqual((self.commits(), self.logged()), (1, []))

    def test_a_real_run_refuses_logs_the_file_and_commits_nothing(self):
        self.sized("deliverables/studio/print-package.zip", 141)
        r = self.run_it()
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertEqual(self.commits(), 1)
        lines = self.logged()
        self.assertEqual(len(lines), 1, lines)
        self.assertIn("--action | FLAGGED", lines[0])
        self.assertIn("--text | deliverables/studio/print-package.zip -- safety commit REFUSED: 141.0 MB", lines[0])
        self.assertEqual(self.git("status", "--porcelain").strip(), "?? deliverables/")   # nothing staged

    def test_a_big_file_inside_a_new_folder_is_found(self):
        # git status folds an untracked folder into one line; the guard lists every file singly
        self.sized("new-folder/deeper/video.mp4", 96)
        r = self.run_it("--dry-run")
        self.assertEqual(r.returncode, 2)
        self.assertIn("new-folder/deeper/video.mp4 (96.0 MB)", r.stdout)

    def test_a_tracked_file_that_grew_over_the_guard_is_refused(self):
        self.write("data/export.json", "{}\n")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "small export")
        self.sized("data/export.json", 99)
        r = self.run_it("--dry-run")
        self.assertEqual(r.returncode, 2)
        self.assertIn("data/export.json (99.0 MB)", r.stdout)

    def test_a_file_over_50_mb_is_named_and_still_committed(self):
        self.sized("deliverables/recording.m4a", 60)
        r = self.run_it("--dry-run")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("WARNING, deliverables/recording.m4a is 60.0 MB", r.stdout)
        self.assertIn("DRY RUN, would commit 1 changed paths", r.stdout)

    def test_an_ignored_big_file_is_not_counted(self):
        self.write(".gitignore", "\n".join(KEY_FILES + ["skills/brain-log/log.py.lines", "*.zip"]) + "\n")
        self.sized("deliverables/studio/print-package.zip", 141)
        r = self.run_it("--dry-run")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("DRY RUN, would commit 1 changed paths", r.stdout)   # the .gitignore change only

    def test_a_deleted_file_is_not_sized(self):
        self.write("old.md", "x\n")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "old")
        os.remove(os.path.join(self.root, "old.md"))
        r = self.run_it("--dry-run")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("(1 deletions)", r.stdout)


class TheBackupSwitch(ScratchBrain):
    """The push obeys the viewer's switch (2026-11-11): off, the night's commit stays on the computer. A bare repository
    in the temp folder stands in for GitHub; nothing leaves the computer."""

    def setUp(self):
        super().setUp()
        self.origin = self.root + "-origin.git"
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", self.origin], check=True, capture_output=True)
        self.git("config", "user.name", "test")
        self.git("config", "user.email", "test@example.com")
        self.git("remote", "add", "origin", self.origin)
        self.git("push", "-q", "origin", "main")

    def tearDown(self):
        super().tearDown()
        shutil.rmtree(self.origin, ignore_errors=True)

    def pushed(self):
        there = subprocess.run(["git", "--git-dir", self.origin, "rev-parse", "main"], capture_output=True, text=True).stdout.strip()
        return there == self.git("rev-parse", "HEAD").strip()

    def test_with_no_setting_the_commit_is_pushed_as_before(self):
        self.write("notes.md", "a change\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("committed and pushed", r.stdout)
        self.assertEqual((self.commits(), self.pushed()), (2, True))

    def test_switched_off_the_commit_stays_on_the_computer(self):
        self.write("viewer/settings.json", '{"nightly_backup": false}\n')
        self.write("notes.md", "a change\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("on this computer; not pushed: the nightly backup to GitHub is off in the viewer's Settings", r.stdout)
        self.assertEqual((self.commits(), self.pushed()), (2, False))
        self.assertTrue(any("kept on this computer, not pushed" in l for l in self.logged()), self.logged())
        self.assertEqual(self.git("status", "--porcelain").strip(), "", "everything is committed all the same")

    def test_switched_on_again_the_next_night_pushes_both_commits(self):
        self.write("viewer/settings.json", '{"nightly_backup": false}\n')
        self.write("notes.md", "one\n")
        self.assertEqual(self.run_it().returncode, 0)
        self.write("viewer/settings.json", '{"nightly_backup": true}\n')
        self.write("notes.md", "two\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertEqual((self.commits(), self.pushed()), (3, True))

    def test_a_settings_file_that_does_not_read_keeps_the_commit_on_the_computer(self):
        self.write("viewer/settings.json", "{ not json\n")
        self.write("notes.md", "a change\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("not pushed: viewer/settings.json does not read", r.stdout)
        self.assertEqual((self.commits(), self.pushed()), (2, False))

    def test_a_dry_run_says_which_it_would_do(self):
        self.write("notes.md", "a change\n")
        self.assertIn("and push origin main", self.run_it("--dry-run").stdout)
        self.write("viewer/settings.json", '{"nightly_backup": false}\n')
        self.assertIn("and keep it on this computer", self.run_it("--dry-run").stdout)
        self.assertEqual(self.commits(), 1)


class TheTokenGuard(ScratchBrain):
    """A token pasted into any file stays out of the night's commit; the rest is committed and pushed (2026-11-16)."""

    def setUp(self):
        super().setUp()
        self.write("skills/brain-tasks/tasks.py", STUB_TASKS)
        self.write(".gitignore", "\n".join(KEY_FILES + ["skills/brain-log/log.py.lines", "skills/brain-tasks/tasks.py.*", "__pycache__/"]) + "\n")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "the stand-in ledger tool")
        self.origin = self.root + "-origin.git"
        subprocess.run(["git", "init", "-q", "--bare", "-b", "main", self.origin], check=True, capture_output=True)
        self.git("config", "user.name", "test")
        self.git("config", "user.email", "test@example.com")
        self.git("remote", "add", "origin", self.origin)
        self.git("push", "-q", "origin", "main")

    def tearDown(self):
        super().tearDown()
        shutil.rmtree(self.origin, ignore_errors=True)

    def tasked(self):
        p = os.path.join(self.root, "skills", "brain-tasks", "tasks.py.lines")
        if not os.path.exists(p):
            return []
        with open(p, encoding="utf-8") as f:
            return f.read().splitlines()

    def in_head(self, rel):
        return rel in self.git("ls-tree", "-r", "--name-only", "HEAD").splitlines()

    def pushed(self):
        there = subprocess.run(["git", "--git-dir", self.origin, "rev-parse", "main"], capture_output=True, text=True).stdout.strip()
        return there == self.git("rev-parse", "HEAD").strip()

    def assertNoToken(self, *texts):
        everything = "\n".join(texts) + "\n".join(self.logged()) + "\n".join(self.tasked())
        self.assertNotIn(BODY, everything, "a token's random part was printed, logged or put on a task")
        for label, fake in FAKES.items():
            self.assertNotIn(fake.split()[-1], everything, "the %s token was printed, logged or put on a task" % label)

    def test_every_shape_is_known_and_placeholders_are_not(self):
        import importlib.util
        spec = importlib.util.spec_from_file_location("sc", os.path.join(self.root, "skills", "brain-log", "safety_commit.py"))
        sc = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(sc)
        for label, fake in FAKES.items():
            self.assertEqual((sc.token_kind("x = '%s'" % fake) or ("none",))[0], label, label)
        for plain in ("pf" + "_tok_xxxxxxxxxxxxxxxx", "see the task" + "-a-long-kebab-slug-name-here", "Bear" + "er YOUR_ACCESS_TOKEN_GOES_HERE",
                      "the file pfk_key.txt", "risk-" + BODY, "hf_token_from_the_environment_var", "AI" + "zaSyXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXXX"):
            self.assertIsNone(sc.token_kind(plain), plain)

    def test_a_token_is_held_back_and_a_clean_file_is_committed_and_pushed(self):
        self.write("notes/leak.md", "a first line\nthe key is %s\n" % FAKES["pf_tok_"])
        self.write("notes/clean.md", "a clean change\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("safety commit: HELD BACK notes/leak.md: line 2 (pf_tok_)", r.stdout)
        self.assertIn("committed and pushed", r.stdout)
        self.assertIn("1 file(s) held back for a token-shaped line", r.stdout)
        self.assertEqual((self.commits(), self.pushed()), (3, True))
        self.assertTrue(self.in_head("notes/clean.md"))
        self.assertFalse(self.in_head("notes/leak.md"))
        self.assertEqual(self.git("status", "--porcelain").strip(), "?? notes/leak.md", "the held file is still on disk, untracked")
        flagged = [l for l in self.logged() if "--action | FLAGGED" in l]
        self.assertEqual(len(flagged), 1, self.logged())
        self.assertIn("--text | notes/leak.md -- safety commit HELD BACK a token-shaped line, line 2 (pf_tok_)", flagged[0])
        calls = self.tasked()
        self.assertEqual(len(calls), 2, calls)
        self.assertTrue(calls[0].startswith("repeat | --key | safety-commit:token:notes/leak.md | --source | safety-commit"), calls[0])
        self.assertTrue(calls[1].startswith("add | --file | context/brain-central-tasks.md | --owner | @claude | --source | safety-commit | "
                                            "--key | safety-commit:token:notes/leak.md | --text | The nightly safety commit kept notes/leak.md out"), calls[1])
        self.assertIn("a PF App personal token", calls[1])
        self.assertTrue(calls[1].endswith("--link | notes/leak.md"), calls[1])
        history = subprocess.run(["git", "--git-dir", self.origin, "log", "-p", "main"], capture_output=True, text=True).stdout
        self.assertNotIn(BODY, history, "the token never reached the stand-in for GitHub")
        self.assertNoToken(r.stdout, r.stderr)

    def test_a_token_added_to_a_tracked_file_keeps_the_old_version(self):
        self.write("notes/tracked.md", "line one\n")
        self.git("add", "-A")
        self.git("commit", "-q", "-m", "tracked")
        self.write("notes/tracked.md", "line one\nline two\nkey: %s\n" % FAKES["sk-ant-"])
        self.write("notes/other.md", "fine\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("HELD BACK notes/tracked.md: line 3 (sk-ant-)", r.stdout)
        self.assertEqual(self.git("show", "HEAD:notes/tracked.md"), "line one\n")
        self.assertTrue(self.in_head("notes/other.md"))
        self.assertEqual(self.git("status", "--porcelain").strip(), "M notes/tracked.md")
        self.assertNoToken(r.stdout, r.stderr)

    def test_a_name_with_a_space_and_an_accent_is_held_by_its_real_name(self):
        self.write("notes/Café notes [draft].md", "x\n%s\n" % FAKES["sbp_"])
        self.write("notes/clean.md", "fine\n")
        r = subprocess.run([sys.executable, os.path.join(self.root, "skills", "brain-log", "safety_commit.py")],
                           cwd=self.root, capture_output=True, text=True, encoding="utf-8", env=dict(os.environ, PYTHONIOENCODING="utf-8"))
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("HELD BACK notes/Café notes [draft].md: line 2 (sbp_)", r.stdout)
        self.assertTrue(self.in_head("notes/clean.md"))
        self.assertNotIn("Caf", " ".join(self.git("ls-tree", "-r", "--name-only", "HEAD").split("\n")))
        self.assertNoToken(r.stdout, r.stderr)

    def test_a_fake_in_the_allow_file_passes(self):
        self.write("skills/brain-log/token-allow.txt", "# fakes\nfixtures/*.test.py | made-up tokens for a test\n")
        self.write("fixtures/thing.test.py", "FAKE = %r\n" % FAKES["gh*_"])
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertNotIn("HELD BACK", r.stdout)
        self.assertTrue(self.in_head("fixtures/thing.test.py"))
        self.assertEqual(self.tasked(), [])
        self.assertNoToken(r.stdout, r.stderr)

    def test_an_allow_line_with_no_reason_is_ignored_and_named(self):
        self.write("skills/brain-log/token-allow.txt", "fixtures/thing.test.py\n")
        self.write("fixtures/thing.test.py", "FAKE = %r\n" % FAKES["hf_"])
        r = self.run_it()
        self.assertIn("WARNING, a line in skills/brain-log/token-allow.txt has no reason", r.stdout)
        self.assertIn("HELD BACK fixtures/thing.test.py: line 1 (hf_)", r.stdout)
        self.assertFalse(self.in_head("fixtures/thing.test.py"))
        self.assertNoToken(r.stdout, r.stderr)

    def test_a_placeholder_is_committed(self):
        self.write("docs/how.md", "Put pf" + "_tok_xxxxxxxxxxxxxxxx in the file, then send Bear" + "er YOUR_ACCESS_TOKEN_GOES_HERE.\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertNotIn("HELD BACK", r.stdout)
        self.assertTrue(self.in_head("docs/how.md"))

    def test_a_dry_run_names_what_it_would_hold_and_touches_nothing(self):
        self.write("notes/leak.md", "x\n%s\n" % FAKES["JWT"])
        self.write("notes/clean.md", "fine\n")
        r = self.run_it("--dry-run")
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        self.assertIn("DRY RUN, would HOLD BACK notes/leak.md: line 2 (JWT)", r.stdout)
        self.assertIn("less 1 file(s) held back", r.stdout)
        self.assertEqual((self.commits(), self.logged(), self.tasked()), (2, [], []))
        self.assertEqual(self.git("diff", "--cached", "--name-only").strip(), "", "the real index is untouched")
        self.assertNoToken(r.stdout, r.stderr)

    def test_a_second_night_repeats_the_open_task(self):
        self.write("skills/brain-tasks/tasks.py.repeat-exit", "0")
        self.write("notes/leak.md", "%s\n" % FAKES["tly-"])
        self.write("notes/clean.md", "fine\n")
        r = self.run_it()
        self.assertEqual(r.returncode, 0, r.stdout + r.stderr)
        calls = self.tasked()
        self.assertEqual(len(calls), 1, calls)
        self.assertTrue(calls[0].startswith("repeat | --key | safety-commit:token:notes/leak.md"), calls)

    def test_when_every_change_has_a_token_nothing_is_committed(self):
        self.write("notes/leak.md", "%s\n" % FAKES["AIza"])
        r = self.run_it()
        self.assertEqual(r.returncode, 2, r.stdout + r.stderr)
        self.assertIn("nothing committed tonight; every change was held back", r.stdout)
        self.assertEqual(self.commits(), 2)
        self.assertNoToken(r.stdout, r.stderr)


if __name__ == "__main__":
    unittest.main(verbosity=2)
