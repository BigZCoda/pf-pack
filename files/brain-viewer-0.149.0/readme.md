# The Brain Viewer

A local app that shows your brain folder in the browser: a home board of widgets, the day, your projects and their tasks and questions, a page per piece of work that runs across them where any one item can be worked on with its brief, files and history, the people you work with, one search box for the whole brain or one part of it (by its words and by what it means, with the last time you asked about it first), a reader for any markdown file, the drawings and maps, and a preview of any web page in the brain or on a local server at phone and desktop widths. It runs on your own computer at http://127.0.0.1:8765 and nothing leaves the machine.

## Set it up with Claude Code

Open Claude Code in your brain folder and paste:

> set up the viewer

Claude reads this file and does the steps below one at a time, telling you what each one showed. The steps are here in full so you can also follow them yourself.

## The steps

1. **Check Python.** Run `python --version` (on a Mac, `python3 --version`).
   It worked when it prints `Python 3.` followed by a number of 10 or more. If it is missing, install Python 3 from python.org and run the check again.

2. **Check the viewer is installed.** Look for the file `skills/brain-viewer/component.json` in your brain folder.
   It worked when the file is there and its `version` line names a version. If it is missing, run `python skills/update/install-component.py brain-viewer`; it worked when its last line starts with `installed brain-viewer`.

3. **Start it.** From the brain folder run `python skills/brain-viewer/serve.py`.
   It worked when the window prints a line starting `Brain Viewer v` with the version and the address. Leave that window open: closing it stops the viewer.

4. **Open it.** Go to http://127.0.0.1:8765 in your browser.
   It worked when the Today page shows the date at the top and the list of what is waiting on you under it. The home board of widgets is at http://127.0.0.1:8765/home.

5. **Check your own folder was made.** On its first start the viewer creates `viewer/` in your brain folder, with `settings.json`, `layouts/`, `looks/` and `widgets/` inside it.
   It worked when `viewer/settings.json` exists.

6. **Tell it who you are.** Open `viewer/settings.json` and set `owner` to your handle, for example `"owner": "@sam"`. Stop the viewer (Ctrl+C in its window) and start it again as in step 3.
   It worked when the Today page (http://127.0.0.1:8765/today) counts the questions addressed to that handle.

7. **Give it a project to show, if you have none yet.** If `context/holon-registry.json` does not exist in your brain folder, stop the viewer and run `python skills/brain-viewer/serve.py --init`, which creates the registry and a first project ledger and never overwrites a file that exists.
   It worked when the Projects page (http://127.0.0.1:8765/projects) lists one project.

## Finding your way

**Work queue on Today.** Open `/today#workQueue` to see the suggested order on the left, or above the main column on smaller screens. Expand an item for the reason, next step and any prerequisite. Search across open tasks and questions to pull one forward. First, up and down change the plan in this browser. Restore suggested order removes those local changes. None of these controls dispatches an agent, responds to a question or edits a task.

The queue appears on a personal installation with a `viewer/work-queue.json` plan. It reads the project ledgers at page load and every minute while visible. Holds and prerequisites come first. Among eligible tasks, the browser's order wins, then an explicit request to go first, then deadlines within three days including dates inherited from dependent work, then the order in the plan. The activity line uses the existing Claude feed. A generic agent owner or a proposed destination does not establish that a session has accepted the job. Test with `node skills/brain-viewer/work-queue.test.js` or add `--live` for a read-only check against the local Viewer.

New to your brain? The guide in `guide/` beside this file starts at `guide/brain-guide-start-here.md`: what your brain does, a day with it and what to say to Claude, each part of it, and a short presentation of what it can do. Today opens it from the line **Start here** near the top, and after you press got it, from **How your brain works** at the foot of the page.

Every page has a **?** at the top right: it says what the page is and what each part does, and its last press opens the page's chapter in the manual. The manual, at http://127.0.0.1:8765/manual (under **more** in the header), gathers every page's card and every folder's and module's readme into chapters, each with the file it came from and the day it last changed, and lists what you changed on your side: your notes on a section, your settings, your board, the widgets you wrote.

## Opening it on your phone or another computer

The viewer answers only this computer until you start a second one for your network, beside the first: `python skills/brain-viewer/serve.py --host 0.0.0.0 --port 8766`. It prints the address to open on the other device. There, the viewer asks for a code first: on this computer, open Settings (under **more**) and the code is under This viewer, with the same address. Each device types it once and stays signed in for 90 days; Make a new code signs every device out. Anyone on the same network can reach that address, so start it on a network you trust, such as your home.

## Updating it

Ask Claude Code to run `/update`. It compares your viewer with the published version and, when you say yes, stops the viewer, replaces `skills/brain-viewer/` with the new version, and starts it again. To see where you stand without changing anything, run `python skills/update/install-component.py brain-viewer --check`.

An update replaces the whole `skills/brain-viewer/` folder. Do not keep your own changes there: they are lost at the next update.

## What is yours

Everything you make in the viewer lives in `viewer/` in your brain folder, which an update never touches:

- `viewer/settings.json`: your settings, each one explained in the file's `_keys`.
- `viewer/layouts/`: your home board, saved when you arrange it in edit mode.
- `viewer/looks/`: looks you wrote or imported (a look is one file of colors and fonts; `skills/brain-viewer/looks/readme.md` explains them).
- `viewer/widgets/`: widgets you wrote. How to write one is in `skills/brain-viewer/widgets/readme.md` and `curriculum.md`; a widget declares `contract: 1` and must not reuse the name of a widget the viewer ships.

The full rules for widgets, looks and what an update may touch are in `brain-viewer-plugin-contract.md`: beside this file in a brain the pack installed, and in the viewer's holon (`brain-viewer-holon/brain-viewer-plugin-contract.md`) in the brain that makes the viewer.

## Testing a widget

The widget harness mounts one widget in a real page without a browser. Once, in `skills/brain-viewer/`, run `npm install` (it needs Node.js), then with the viewer running, `python skills/brain-viewer/widgets/harness.py --capture` to record the answers your own viewer gives. After that, `python skills/brain-viewer/widgets/harness.py viewer/widgets/<your file>.js` says whether your widget holds.
It worked when the last line says the widget holds.

## If something is wrong

Read the last lines the viewer's window printed. `http://127.0.0.1:8765/api/health` answers with the version and the last time the viewer stopped, and why.

## For an agent working in this folder

**What it is.** The viewer's code, the bedrock: `serve.py` and the `part_*.py` files it imports, one `<page>.html` per route, `viewer-common.js`, the instruments in `widgets/`, the looks in `looks/`, the image providers in `providers/`, the help cards in `help.json`, the shared pieces two pages load (`transcript.js`, the call's transcript; `live-box.js`, a call's live box on the call page and on Today, read from `part_stoke.py`'s routes, since 0.140.0; `live-feed.js`, Today's live feed in the column at the right, read from `part_feed.py`'s routes with the main focus above Up first, since 0.143.0, checked by `feed.test.py`), and the tests (`stoke.test.py`, added 2026-12-02 with 0.140.0, checks a prep's Stokes and the live box from the file to both pages; `<name>.test.py` and `.test.js` beside what they test; `team-copy.test.py`, added 2026-10-27, checks what a team copy opens and refuses; `shared-copy.test.py`, added 2026-10-28 with 0.96.0, checks a team copy that is the member's own brain: writes in place, the Share press, the settle at start, the owner's doors still shut; `fileview.test.py`, added 2026-10-30 with 0.101.0, checks that a linked file opens as itself in the drawer; `board.test.py`, added 2026-11-03 with 0.102.0, checks step boards; `sent.test.py`, added 2026-11-03 with 0.105.0, checks what was sent to you in every mode: the list, the file route and its path check, opened, bring in, archive, the pull with a shared copy's sync and at start, and the Artifacts page's order; `search.test.py`, extended 2026-11-17 with 0.128.8, checks the search behind the header box and the Search page (`search.html`; the server halves `part_search.py`, whose SEARCH_PARTS is the one list of what the search reaches, and `part_meaning.py`, the results by meaning from the brain's own meaning search kept running): the one list, one thread as an area, the guard on what meaning may return, the page in jsdom and Enter in a real browser; `page-backs.test.py`, added 2026-11-17 with 0.128.2, fails a page that is new or changed since the baseline without its back, the filled brief and a dated review kept in `brain-viewer-holon/page-backs/`, written through `page_back.py` (new, shots, review, status, check, baseline), a maintainer tool the release leaves out of the component and runs before anything else). Step boards are `part_board.py` (the server's half), `board.py` (the terminal's), `form.html` and their contract `step-boards-contract.md`. Every request passes `request_guard()` in `part_guard.py` first (0.127.10): the Host check, the Origin and Sec-Fetch-Site check on a write, and the sign-in for other devices with `signin.html`; its head says what each rule is for, and `request-guard.test.py` checks them. **Authoritative** for how the viewer behaves; an update replaces the folder whole, and the release (`release.py`) runs every test on a scratch brain before anything ships. **Read it** when changing or debugging the viewer. **Do not read it** to learn what the viewer does: the Manual page (`/manual`) and `help.json` say that in plain words. **What does not belong:** anything a person made in the viewer (settings, board layouts, looks, widgets and manual notes live in `viewer/`), a brain file of any kind, a key file. The words a file, a path, a command and a name read as are `part_words.py` (the server's half: a file's title from inside it, a call file by its call and day, how the brain writes a word) and the words section of `viewer-common.js` (titles, two files told apart, paths and commands as written); `words.test.py`, added 2026-11-17 with 0.128.9, is the table of real cases they must read as. `commands.test.py`, added with 0.128.10, draws every command and code span in this brain's lists the way a page does and fails when one comes out changed. A project's purpose (0.131.0) is `part_purpose.py`, the server's half: starting a project and keeping what it is for through `skills/mentee-project/project.py`, and the purpose line the answers batch carries; the panel and the purpose block are `BV.newProject` and `BV.purpose` in `viewer-common.js`, and `purpose.test.py` checks them. `people-card.test.py`, added 2026-11-24 with 0.132.0, checks that a person card's formatted side drops the bookkeeping (source lines, comments, fold tags) and opens with the status line and the Profile. The Anatomy's catalogue, `/anatomy`, is `anatomy-catalogue.html` (0.134.0; the Anatomy itself is `anatomy.json`, and `anatomy.js` the ? press that reads it). A kind's layout (0.135.0, 0.136.0) is drawn by `BV.item` in `viewer-common.js` (the person card's blocks in `item-draw.js`); `item-layout.test.py` checks the layouts the server reads and writes, `people-drawer.test.py`, `task-card-drawer.test.py`, `prep-drawer.test.py` and `thread-drawer.test.py` hold each drawing to snapshots taken before it moved (`*.golden.json`), and `arrange.test.py` checks Arrange a card on `/anatomy`. The parts of the brain (0.144.0) are `parts.html` (`/parts` and `/part`), `part_parts.py` (the server's half, reading the brain's own `skills/anatomy/parts.py`) and the part card's blocks in `item-draw.js` (`BV.item.part`), drawn by `BV.item.draw` with its groups option; `parts-page.test.py` checks them. Since 0.147.0 `parts.html` also draws the parts as a tree that opens in place (`/parts?view=tree`), each level's lead and each connected piece drawn by `BV.item.part` itself, and, in the owner's brain only, the same tree grouped by station from the leads file his settings name. The viewer's own calendar read is `part_calendar.py`; `calendar-status.test.py`, added 2026-12-10 with 0.148.1, checks that a failed read is kept in plain words with no address in them and shown on `/api/calendar/status`, in the status file and as one line on Today's calls band. `page-power.test.py`, added 2026-12-14 with 0.149.0, checks that a web page or an SVG in the brain is shown without the viewer's power (sandboxed, so it can neither read the viewer nor write to it), the folders the owner trusts in `raw_trusted`, and that a chat turn starts in Claude Code's ordinary permission mode unless `chat_permission_mode` names another. **Last touched:** 2026-12-14 (0.149.0: `page-power.test.py` named) · previously 2026-12-14 (`part_calendar.py` and `calendar-status.test.py` named) · previously 2026-12-09 (0.147.0, the parts tree: what `parts.html` draws since, named) · previously 2026-12-08 (0.144.0, the part pages: `parts.html`, `part_parts.py` and `parts-page.test.py` named) · previously 2026-11-26 (0.136.0, the layouts: `anatomy-catalogue.html`, `item-draw.js` and their tests named) · previously 2026-11-20 (0.131.0, a project's purpose: `part_purpose.py` and `purpose.test.py` named) · previously 2026-11-17 (0.128.9, the words: `part_words.py` and `words.test.py` named) · previously 2026-11-17 (0.128.8, the Search page: `search.html`, `part_meaning.py`, `search.test.py` named) · previously 2026-11-17 (0.128.2, the page backs: `page_back.py` and `page-backs.test.py` named) · previously 2026-11-16 (0.127.10, the request guard and the sign-in for other devices: `part_guard.py`, `signin.html`, `request-guard.test.py` named, and the section on opening it on a phone) · previously 2026-11-13 (0.127.1, the Stop press on Settings: `stop.test.py` named) · previously 2026-11-09 (0.109.0, sharing for any two people, round one: `sharing.test.py` named; the register it reads is `skills/sharing/`) · previously 2026-11-03 (0.105.0, `sent.test.py` named) · previously 2026-11-03 (0.102.0, step boards: `part_board.py`, `board.py`, `form.html`, `board.test.py` named) · previously 2026-10-30 (`fileview.test.py` named, the nightly brain engineer) · previously 2026-10-28 (0.96.0, the shared copy: `shared-copy.test.py` named; earlier the same day this section, the contract's two homes, `team-copy.test.py` named, and the manual verification).
