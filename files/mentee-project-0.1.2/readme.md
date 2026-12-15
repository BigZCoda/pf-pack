# skills/mentee-project/ -- start a project and walk it through four steps on its ledger

**What's in here.**
- `mentee-project-skill.md`: the driver Claude follows. Trigger "start a project <name>" / "new project"; step 0 and the four steps (purpose, interviews, confines, outfitter), each with its prompt, result file and ledger task.
- `project.py`: the mechanical half. `start`, `finish`, `conversation`, `landed`, `ask`, `log`, `status`. Writes the ledger only through `skills/brain-tasks/tasks.py` and the log only through `skills/brain-log/log.py`; it takes no date argument anywhere.
- `prompts/`: the four step prompts (`mentee-project-purpose-prompt.md`, `mentee-project-interviews-prompt.md`, `mentee-project-confines-prompt.md`, `mentee-project-outfitter-prompt.md`).
- `check.py`: the folder's self-check. Compiles every `.py` here and scans every file for token values, a named program voice, and transcript line references. Run it before shipping a change: `python skills/mentee-project/check.py`.
- `component.json`: the pf-pack component record.

**Authoritative or derivative.** Authoritative for how a project is started and stepped through in this brain. The prompts are a cleaned-up copy of the program's step prompts (purpose feedback, interview planner, confines extractor, outfitter), with everything program-internal removed; a change to their substance comes from upstream, a change to how they run here is made here.

**When to read.** When the owner starts a project, asks where a project stands, or a transcript lands for a project. When changing what a step writes.

**When NOT to read.** For a single task or note that belongs to no project (use `tasks.py` directly), or for transcript processing itself (that is the transcript processor).

**What does NOT belong here.** Any project's own files (they live in `projects/<slug>/`), transcripts, keys or tokens, and anyone's answers.

**What it writes, per project.** `projects/<slug>/readme.md`, `<slug>-tasks.md` (the ledger), `<slug>-interviews.md` (the conversation list, links only), one result file per step (`<slug>-purpose.md`, `<slug>-interview-plan.md`, `<slug>-constraint-register.md`, `<slug>-stack.md`, written by Claude), and one row in `context/holon-registry.json` (created if the brain has none) so the Brain Viewer's `/projects` renders the ledger.

**The reporter.** Every `project.py` verb that writes appends one line to `context/log.md` through `log.py`, agent `mentee-project`, action CREATED (a project started, a step finished for the first time) or MODIFIED (a re-run, a partial result, a conversation, a question, a gate refusal), text `<file> -- <slug>: <what happened>`. The ledger writes that `tasks.py` makes log their own MODIFIED lines under the same agent.

**App access.** The project tool records progress in the local ledger and log. It never uploads tasks, conversations or summaries. The app connection is optional.

**Dependencies.** Use brain-tasks 0.108.1 or newer for step and conversation tags and the roles `@principal`, `@daily-user`, `@it` and `@tester`. A question for a named participant requires a people card. Ask before creating one.

**Naming.** The spec is `mentee-project-skill.md`; prompts are `mentee-project-<step>-prompt.md`; a project's files are `<slug>-<what>.md`.

**Last touched.** 2026-12-14 (0.1.2). The examples use roles and sample projects. The four steps and ledger format are unchanged.
