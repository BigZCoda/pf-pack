# part_marks.py -- loaded into serve.py's namespace by load_part (0.127.7). It adds its own routes to ROUTE_ROWS.
#
# ---- a note on the words you highlight (0.127.7, the owner's 11/16 ask) ----
# Words selected in a document, in the Reader or in the side panel, take a note for the owner or a question for Claude,
# and the passage stays marked whenever the document is shown again. There is NO new store: a note is a notepad file
# (POST /api/notepad, thoughts/notepad/, kept like every other note and sent with the next send) and a question is a
# ledger line (PUT /api/tasks, action ask). What ties either to the passage is the ANCHOR, carried in the link the note's
# About line and the question's link already hold, extending the Reader's section-and-item form:
#
#     <path>.md#<section-slug>~text=<start-words>[,<end-words>]
#
#   section-slug   the heading's slug as the Reader cuts it (BV.slug of the heading, "-2" for a repeat), "top" before
#                  the first heading
#   start-words    the passage's first five words, lower case, joined by "-" (each word is a run of a-z and 0-9);
#                  a passage of ten words or fewer is all of its words here and has no end half
#   end-words      the passage's last five words, the same way
#
# Like a browser's text fragment, the passage is found again by its words: the first place in the section where the
# start words are followed (within 800 words) by the end words, or anywhere in the document when the section has lost
# them; when only the start words are left they alone are marked; when neither is found the section's heading is marked,
# so a note is never lost silently. A heading slug never holds "~", so the section half still reads alone, and the item
# form ("<section>~<item-words>") never holds "=", so the two forms never meet. The link has no spaces and no " · ", so
# the ledger tool stores it verbatim.
#
# AN AGENT leaves a question for the owner on a passage with the ledger tool, no viewer needed, for example:
#
#     python skills/brain-tasks/tasks.py ask --file <ledger> --to @<owner> --text "<the question> (about the words \"<the words>\")" \
#         --link "docs/plan.md#pricing~text=the-first-five-words-here,the-last-five-words-here"
#
# The owner sees the passage marked in the Reader and the side panel, and answers the question on the text.
#
# GET /api/marks?path=<doc> answers every mark on one document: the open and answered questions and the open tasks whose
# link carries a passage anchor into it, and the notepad notes whose About line does. Each ledger and each note is read
# again only when its file changed (its time and size), so opening a document stays fast; the page paints the document
# first and asks for its marks after. POST /api/marks/remove {path} takes one passage note off its words (the remove
# press). The note itself is never deleted or edited: the notepad is additive only, so the path goes on a short list in
# the viewer's own folder (MARKS_OFF_REL) and the marks read passes over it. A note with no passage anchor is refused.

#
# ---- what the owner writes on a document waits for Send, and stays where he wrote it (0.127.9, the owner's 11/16 note) ----
# A note or a question the owner writes on a document, on a section (the Reader's Note and Ask) or on a passage, is
# drawn back under what it was written on: the section's heading, or the passage's panel. The marks read carries the
# section-level ones too (level "section": a note whose plain About line names <path>#<section>, a question the owner
# asked whose link does), each with whether it has gone with a Send.
#   A QUESTION he asks Claude on a document is filed through POST /api/marks/ask, and the viewer keeps it in its own
#   pending store, DOCWRITES_REL, until a batch carries it: answers_read() adds one row per unsent ask, the Send press
#   counts it, and the batch line is
#       - <project> <id> · question · asked <HH:MM> · "<first sentence>" · on: <path>#<fragment> · section: <title>
#   Nothing in the brain answers a question to Claude on its own (the question sweep takes only questions to the owner),
#   so the store is the whole hold; the ledger line is the tool's own and carries no mark of it.
#   A NOTE needs no store to wait: the notepad's own log line already rides the next send (0.93.0); the store only keeps
#   when each note went, so its block can say "sent 11:54".
# Until it has gone, it is the owner's to change: POST /api/marks/edit rewrites a note's words in its file, or a
# question's through the ledger tool's retext; POST /api/marks/delete deletes a note's file, or answers a question
# "withdrawn before it was sent" (the tool has no delete) and the store hides it from the marks and the batch. After it
# has gone it is part of the record: no edit; a note can still be taken off the page (POST /api/marks/remove).
# An ask with no record in the store (one filed before 0.127.9, or anywhere else) counts as sent.
DOCWRITES_REL = "viewer/doc-writes.json"
DOCWRITES_KEEP = 400                   # the sent and withdrawn records kept, newest last
DOCASK_SUFFIX = re.compile(r"\s*\(about the words “.*”\)\s*$")
DOCASK_WITHDRAWN = "withdrawn before it was sent"
_DOCW_LOCK = threading.Lock()

MARKS_OFF_REL = "viewer/passage-notes-off.json"
MARKS_FRAG = re.compile(r"^(?P<section>[^~]*)~text=(?P<start>[a-z0-9]+(?:-[a-z0-9]+)*)(?:,(?P<end>[a-z0-9]+(?:-[a-z0-9]+)*))?$")
MARKS_ABOUT = re.compile(r"^\s*(?:\*\*About:\*\*|About:)\s*\[\[([^\]|]+?)(?:\|[^\]]*)?\]\]\s*$")
_MARKS_LEDGERS = {}          # ledger absolute path -> ((mtime_ns, size), [rows])
_MARKS_NOTES = {}            # note absolute path -> ((mtime_ns, size), row or None)
_MARKS_LOCK = threading.Lock()


def marks_frag(frag):
    """`<section>~text=<start>[,<end>]` -> {section, start, end}, or None when the fragment is not a passage anchor."""
    m = MARKS_FRAG.match(str(frag or "").strip())
    if not m:
        return None
    return {"section": m.group("section") or "top", "start": m.group("start"), "end": m.group("end") or ""}


def _marks_target(raw):
    """A link as stored -> (document path, fragment): a [[wikilink|label]] unwrapped, a bare leaf resolved when it is unique."""
    t = str(raw or "").strip()
    m = re.match(r"^\[\[(.+?)\]\]$", t)
    if m:
        t = m.group(1).split("|")[0].strip()
    path, _, frag = t.partition("#")
    path = path.strip()
    if path and "/" not in path and frag:
        cands = resolve_map().get(path) or resolve_map().get(path + ".md") or []
        path = cands[0] if len(cands) == 1 else path
    return norm(path) or "", frag.strip()


def _marks_stat(ap):
    try:
        st = os.stat(ap)
    except OSError:
        return None
    return (st.st_mtime_ns, st.st_size)


def _marks_ledger_rows(h):
    """Every item on one ledger whose link carries a passage anchor: open tasks, open and answered questions. (0.127.9: the
    passage rows only, as before, for the Reader home's counts; the section-level ones are _marks_ledger_rows_all's.)"""
    return [r for r in _marks_ledger_rows_all(h) if r.get("level") != "section"]


def _marks_note_row(ap, rel):
    """One notepad note -> its mark row when its About line carries a passage anchor, else None (0.127.9: as before)."""
    r = _marks_note_row_all(ap, rel)
    return r if r and r.get("level") != "section" else None


def _marks_ledger_rows_all(h):
    """The passage rows, and (0.127.9) the questions the owner asked on a section of a document."""
    ap = os.path.join(BRAIN, h["tasks"].replace("/", os.sep))
    sig = _marks_stat(ap)
    if sig is None:
        return []
    have = _MARKS_LEDGERS.get(ap)
    if have and have[0] == sig:
        return have[1]
    rows = []
    try:
        p = ledger.parse(ledger.read(ap))
    except Exception:                                              # noqa: BLE001
        p = {"items": []}
    # 0.127.9: a question the owner asked on a section (the Reader's Ask) is a mark too, drawn under the section's heading
    mine = lambda it: it["kind"] == "question" and (it.get("owner") or "").lower() == OWNER.lower()
    hit = [it for it in p["items"] if any("~text=" in str(l) or (mine(it) and "#" in str(l)) for l in it.get("links") or [])]
    if hit:
        hold_map, wait_map = ledger_relations(p["items"], h["id"])
        for it in hit:
            if it["mark"] not in (" ", "?", "-", "a"):            # done tasks and closed items leave the text
                continue
            if it["kind"] == "task" and it["mark"] == "a":
                continue
            for raw in it["links"]:
                path, frag = _marks_target(raw)
                a = marks_frag(frag)
                if not path or not frag:
                    continue
                if a:
                    a = dict(a, level="passage")
                elif mine(it):
                    a = {"section": frag.split("~", 1)[0], "start": "", "end": "", "level": "section"}
                else:
                    continue
                r = dict(it); r.pop("line", None)
                r.update(project=h["id"], projectName=ledger_label(h), fragment=frag, link=str(raw).strip(),
                         holdsUp=hold_map.get(it["id"], []), waitsOn=wait_map.get(it["id"], []))
                rows.append({"kind": it["kind"], "key": "item:%s/%s" % (h["id"], it["id"]), "doc": path, "frag": frag,
                             "ledger": h["tasks"], "open": it["mark"] in (" ", "?", "-"), "item": r, **a})
    _MARKS_LEDGERS[ap] = (sig, rows)
    return rows


def _marks_note_row_all(ap, rel):
    """One notepad note -> its mark row when its About line carries a passage anchor or (0.127.9) names a section of a
    document in a plain About line, else None."""
    sig = _marks_stat(ap)
    if sig is None:
        return None
    have = _MARKS_NOTES.get(ap)
    if have and have[0] == sig:
        return have[1]
    row = None
    try:
        with open(ap, "r", encoding="utf-8-sig") as f:
            head = f.read(200000)
    except OSError:
        head = ""
    if "About:" in head:
        # the note's own lines (written when serve.py had two functions named note_parts, the later one about something
        # else; the notepad's is notepad_parts since 0.128.6, and this read stays as it was): the title, the **Taken:**
        # line, then the body
        all_lines = head.replace("\r\n", "\n").split("\n")
        parts, start = {"title": all_lines[0][2:].strip() if all_lines and all_lines[0].startswith("# ") else "", "taken": ""}, 0
        for i, line in enumerate(all_lines[:6]):
            if line.startswith("**Taken:**"):
                parts["taken"] = re.sub(r"\s+in the Brain Viewer.*$", "", line[len("**Taken:**"):].strip())
                start = i + 1
                break
        if parts:
            lines = all_lines[start:]
            about = None
            for k in range(len(lines) - 1, -1, -1):
                m = MARKS_ABOUT.match(lines[k])
                if m:
                    about = (k, m.group(1))
                    break
            if about:
                path, frag = _marks_target(about[1])
                a = marks_frag(frag)
                if a:
                    a = dict(a, level="passage")
                elif path and not lines[about[0]].lstrip().startswith("**"):
                    # 0.127.9: the Reader's Note on a section writes a plain About line naming <path>#<section> (or the
                    # document alone); a bold **About:** is a reply about a whole project, never a mark
                    a = {"section": frag.split("~", 1)[0], "start": "", "end": "", "level": "section"}
                if a and path:
                    quote = [l.strip()[1:].strip() for l in lines[:about[0]] if l.strip().startswith(">")]
                    words = "\n".join(l for l in lines[:about[0]] if not l.strip().startswith(">")).strip()
                    row = {"kind": "note", "key": "note:" + rel, "note": rel, "doc": path, "frag": frag,
                           "words": words, "quote": " ".join(q for q in quote if q), "taken": parts.get("taken", ""),
                           "title": parts.get("title", ""), "open": False, **a}
    _MARKS_NOTES[ap] = (sig, row)
    return row


def _marks_off_path():
    return os.path.join(BRAIN, MARKS_OFF_REL.replace("/", os.sep))


def _marks_off():
    """The notes taken off their words (the remove press): paths in the viewer's own folder, read fresh each time (a small file)."""
    try:
        with open(_marks_off_path(), "r", encoding="utf-8") as f:
            return set(json.load(f).get("off") or [])
    except (OSError, ValueError, AttributeError):
        return set()


def marks_api(rel):
    """Every mark on one document: ledger items and notepad notes whose link carries a passage anchor into it."""
    rel = norm(rel or "") or ""
    out = []
    with _MARKS_LOCK:
        off = _marks_off()
        for h in registry().get("holons", []):
            if h.get("tasks"):
                out += [r for r in _marks_ledger_rows_all(h) if r["doc"] == rel]
        nd = os.path.join(BRAIN, CAPTURE_REL.replace("/", os.sep))
        seen = set()
        try:
            ents = [e for e in os.scandir(nd) if e.is_file() and e.name.lower().endswith(".md") and e.name.lower() != "readme.md"]
        except OSError:
            ents = []
        for e in ents:
            seen.add(e.path)
            r = _marks_note_row_all(e.path, CAPTURE_REL + "/" + e.name)
            if r and r["doc"] == rel and r["note"] not in off:
                out.append(r)
        for k in [k for k in _MARKS_NOTES if k not in seen]:
            _MARKS_NOTES.pop(k, None)
    out = docw_decorate(out)
    out.sort(key=lambda r: (r.get("taken") or (r.get("item") or {}).get("created") or ""))
    return {"_servedAt": dt.datetime.now().isoformat(timespec="seconds"), "path": rel, "marks": out}


def _get_api_marks(self, u, q, body):
    # GET /api/marks?path=<doc>
    # the marks on one document's passages (0.127.7): what the Reader and the side panel highlight after they paint
    return self._send(200, marks_api(q.get("path", [""])[0]))


def _post_api_marks_remove(self, u, q, body):
    # POST /api/marks/remove {"path": "thoughts/notepad/<note>.md"}
    # the remove press on a passage note (0.127.7): the mark goes, the note stays in the notepad; a note with no passage
    # anchor is refused (0.127.9: a note on a section of a document is removed the same way)
    data = json.loads(body or "{}")
    rel = norm(str(data.get("path") or "")) or ""
    ap = note_abs(rel)
    if not ap:
        return self._send(403, {"error": "a passage note is removed where it lives: an existing .md directly inside %s/" % CAPTURE_REL})
    with _MARKS_LOCK:
        row = _marks_note_row_all(ap, rel)
    if not row:
        return self._send(403, {"error": "only a note left on a document is removed here"})
    if PROPOSE:
        return self._send(403, {"error": "a team copy does not remove the owner's notes"})
    try:
        with _MARKS_LOCK:
            off = _marks_off()
            off.add(rel)
            os.makedirs(os.path.dirname(_marks_off_path()), exist_ok=True)
            tmp = _marks_off_path() + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"off": sorted(off)}, f, indent=1)
            os.replace(tmp, _marks_off_path())
    except OSError as e:
        return self._send(500, {"error": "could not take the note off the words: %s" % e})
    note = log_line("%s -- a passage note taken off its words in the viewer (%s, on %s); the note stays in the notepad"
                    % (MARKS_OFF_REL, rel, row["doc"]))
    return self._send(200, {"ok": True, "path": rel, "doc": row["doc"], "log": note})


# ---- the pending store and the presses on what the owner wrote (0.127.9; the rules are in this file's header) ----

def _docw_path():
    return os.path.join(BRAIN, DOCWRITES_REL.replace("/", os.sep))


def docw_read():
    """{asks: [{project, ledger, id, link, section, at, sent?, withdrawn?}], notes: {note path: the batch it went in}}"""
    d = _json_read(_docw_path()) or {}
    asks = [a for a in (d.get("asks") or []) if isinstance(a, dict) and a.get("ledger") and a.get("id")]
    notes = d.get("notes") if isinstance(d.get("notes"), dict) else {}
    return {"asks": asks, "notes": dict(notes)}


def _docw_write(d):
    """Written whole and swapped in; the unsent asks always kept, the sent and withdrawn ones and the notes cut to the newest."""
    done = [a for a in d["asks"] if a.get("sent") or a.get("withdrawn")][-DOCWRITES_KEEP:]
    keep = {id(a) for a in done} | {id(a) for a in d["asks"] if not (a.get("sent") or a.get("withdrawn"))}
    notes = list(d["notes"].items())[-DOCWRITES_KEEP:]
    _json_write(_docw_path(), {"asks": [a for a in d["asks"] if id(a) in keep], "notes": dict(notes)})


def _docw_find(d, rel, iid):
    return next((a for a in d["asks"] if a["ledger"] == rel and a["id"] == iid), None)


def _docw_now():
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M")


def docask_rows(n0, cache):
    """answers_read()'s rows for the asks written on a document and not sent yet (still open on their ledger)."""
    out = []
    for a in docw_read()["asks"]:
        if a.get("sent") or a.get("withdrawn"):
            continue
        it = _ledger_row(a["ledger"], a["id"], cache)
        if not it or it["mark"] != "?":
            continue
        out.append({"project": a.get("project") or a["ledger"].split("/")[0], "id": a["id"], "kind": "docask",
                    "when": a.get("at") or _docw_now(), "action": "asked", "text": _first_sentence(it["text"]),
                    "ledger": a["ledger"], "link": a.get("link") or "", "section": a.get("section") or "",
                    "presses": 1, "_n": n0 + len(out)})
    return out


def docask_hidden():
    """(ledger, id) of every ask withdrawn before it was sent: the answer that closed it is no press to send."""
    return {(a["ledger"], a["id"]) for a in docw_read()["asks"] if a.get("withdrawn")}


def docask_batch_line(r, when):
    """`- <project> <id> · question · asked <HH:MM> · "<first sentence>" · on: <path>#<fragment> · section: <title>`"""
    sec = (" · section: %s" % r["section"].replace('"', "'")) if r.get("section") else ""
    return '- %s %s · question · asked %s · "%s" · on: %s%s' % (r["project"], r["id"], when, r["text"], r.get("link") or "a document", sec)


def docw_mark_sent(items, stamp):
    """After a batch is written: each ask it carried is sent at `stamp`, and each note it carried is remembered as sent then."""
    asks = [(r["ledger"], r["id"]) for r in items if r.get("kind") == "docask"]
    notes = [r["ledger"] for r in items if r.get("kind") in ("notepad", "thread") and str(r.get("ledger") or "").startswith(CAPTURE_REL + "/")]
    if not asks and not notes:
        return
    with _DOCW_LOCK:
        d = docw_read()
        for rel, iid in asks:
            a = _docw_find(d, rel, iid)
            if a:
                a["sent"] = stamp
        for rel in notes:
            d["notes"].pop(rel, None)
            d["notes"][rel] = stamp
        _docw_write(d)


def docw_pending_notes():
    """The notepad notes the next send would carry."""
    try:
        return {r["ledger"] for r in answers_read()[0]["items"] if r.get("kind") in ("notepad", "thread")}
    except Exception:                                              # noqa: BLE001 -- a mark read never fails over this
        return set()


def _docw_mine(it):
    return (it or {}).get("kind") == "question" and str((it or {}).get("owner") or "").lower() == OWNER.lower()


def docw_decorate(rows):
    """The marks read's rows with what the owner wrote told apart: mine, pending (waits for Send), sent (when it went), at
    (when it was written) and, for a question, its words without the quoted passage. A withdrawn ask is left out."""
    if not any(r["kind"] == "note" or _docw_mine(r.get("item")) for r in rows):
        return rows
    d = docw_read()
    pend = docw_pending_notes() if any(r["kind"] == "note" for r in rows) else set()
    out = []
    for r in rows:
        it = r.get("item") or {}
        if r["kind"] == "note":
            p = r["note"] in pend
            r = dict(r, mine=True, pending=p, sent="" if p else d["notes"].get(r["note"], ""), at=r.get("taken") or "")
        elif _docw_mine(it):
            a = _docw_find(d, r.get("ledger") or "", it.get("id"))
            if a and a.get("withdrawn"):
                continue
            r = dict(r, mine=True, pending=bool(a and not a.get("sent")) and it.get("mark") == "?", sent=(a or {}).get("sent") or "",
                     at=(a or {}).get("at") or it.get("created") or "", words=DOCASK_SUFFIX.sub("", str(it.get("text") or "")).strip())
        out.append(r)
    return out


def _docw_question(data):
    """-> (path, rel, iid, item, record, store) for the owner's question named by {project, id}, or raises LedgerError."""
    path, rel = ledger.resolve(str(data.get("project") or "") or None)
    iid = str(data.get("id") or "").strip()
    it = next((x for x in ledger.parse(ledger.read(path))["items"] if x["id"] == iid), None)
    if not it or not _docw_mine(it):
        raise ledger.LedgerError("no question of yours by that name on that ledger")
    d = docw_read()
    return path, rel, iid, it, _docw_find(d, rel, iid), d


def _docw_note(data):
    """-> (absolute path, relative path) of a note written on a document, or (None, the refusal)."""
    rel = norm(str(data.get("note") or "")) or ""
    ap = note_abs(rel)
    if not ap:
        return None, "no note at %s" % (rel or "that path")
    with _MARKS_LOCK:
        row = _marks_note_row_all(ap, rel)
    if not row:
        return None, "only a note written on a document is changed here"
    return ap, rel


SENT_SAYS = "it went with a send, so it is part of the record now"


def _note_rewrite(ap, words):
    """A note's own words replaced; its title follows them, and the quoted passage and the About line stay as they were."""
    with open(ap, "r", encoding="utf-8-sig") as f:
        raw = f.read()
    lines = raw.replace("\r\n", "\n").split("\n")
    head = next((i + 1 for i, l in enumerate(lines[:6]) if l.startswith("**Taken:**")), 1 if lines and lines[0].startswith("# ") else 0)
    about = next((k for k in range(len(lines) - 1, head - 1, -1) if MARKS_ABOUT.match(lines[k])), len(lines))
    keep = next((k for k in range(head, about) if lines[k].strip().startswith(">")), about)
    if lines and lines[0].startswith("# "):
        first = " ".join(" ".join(words.split("\n\n")[0].split()).split()[:8]).rstrip(",;:-").strip()
        lines[0] = "# %s" % (first or "note")
    out = lines[:head] + ["", words, ""] + lines[keep:]
    body = "\n".join(out)
    if "\r\n" in raw:
        body = body.replace("\n", "\r\n")
    with open(ap, "w", encoding="utf-8", newline="") as f:
        f.write(body)
    return len(body.encode("utf-8"))


def _post_api_marks_ask(self, u, q, body):
    # POST /api/marks/ask {"project", "text", "link": "<path>.md#<section>[~...]", "section": "<the heading's words>"}
    # a question from the owner to Claude written on a document (0.127.9): filed through the ledger tool, kept in the
    # viewer's pending store, and sent with the next batch
    data = json.loads(body or "{}")
    words = " ".join(str(data.get("text") or "").split())
    link = str(data.get("link") or "").strip()
    section = " ".join(str(data.get("section") or "").split())[:160]
    doc = norm(link.partition("#")[0]) or ""
    if not words:
        return self._send(400, {"error": "an empty question is not asked"})
    if "#" not in link or not doc.endswith(".md") or " " in link:
        return self._send(400, {"error": "a question on a document carries the document and the place in it: <path>.md#<section>"})
    args = dict(text=words, frm=OWNER, to="@claude", links=[link])
    try:
        path, rel = ledger.resolve(str(data.get("project") or "") or None)
        proj = next((h["id"] for h in registry().get("holons", []) if h.get("tasks") == rel), rel.split("/")[0])
        if PROPOSE:
            req = propose("tasks", rel, {"action": "ask", "args": args})
            return self._send(202, {"proposed": True, "request": req, "kind": "tasks", "target": rel, "project": proj})
        with _DOCW_LOCK:
            iid = ledger.apply(path, rel, "ask", agent="brain-viewer", **args)
            d = docw_read()
            d["asks"].append({"project": proj, "ledger": rel, "id": iid, "link": link, "section": section, "at": _docw_now()})
            _docw_write(d)
    except ledger.LedgerError as e:
        return self._send(400, {"error": str(e)})
    held = answers_hold_setting()["on"]
    answers_autosend_soon()
    return self._send(200, {"ok": True, "id": iid, "project": proj, "path": rel, "held": held,
                            "message": "Asked. It waits for Send with your other answers." if held else "Asked, and sent to Claude."})


def _post_api_marks_edit(self, u, q, body):
    # POST /api/marks/edit {"note": "thoughts/notepad/<note>.md", "text"} or {"project", "id", "text"}
    # the edit press on what the owner wrote on a document (0.127.9), only while it waits for Send
    data = json.loads(body or "{}")
    words = str(data.get("text") or "").replace("\r\n", "\n").strip()
    if not words:
        return self._send(400, {"error": "the words are empty; delete it instead"})
    if PROPOSE:
        return self._send(403, {"error": "a team copy does not change the owner's notes or questions"})
    if data.get("note"):
        ap, rel = _docw_note(data)
        if not ap:
            return self._send(404, {"error": rel})
        if rel not in docw_pending_notes():
            return self._send(409, {"error": SENT_SAYS})
        n = _note_rewrite(ap, words)
        logged = log_line("%s -- note edited in the viewer's notepad (on a document, brain-viewer, %d bytes)" % (rel, n))
        answers_autosend_soon()
        return self._send(200, {"ok": True, "note": rel, "log": logged, "message": "Saved. It still waits for Send."})
    try:
        path, rel, iid, it, a, _d = _docw_question(data)
        if not a or a.get("sent") or a.get("withdrawn") or it["mark"] != "?":
            return self._send(409, {"error": SENT_SAYS})
        m = DOCASK_SUFFIX.search(it["text"])
        ledger.apply(path, rel, "retext", agent="brain-viewer", id=iid,
                     text=" ".join(words.split()) + ((" " + m.group(0).strip()) if m else ""))
    except ledger.LedgerError as e:
        return self._send(400, {"error": str(e)})
    answers_autosend_soon()
    return self._send(200, {"ok": True, "id": iid, "message": "Saved. It still waits for Send."})


def _post_api_marks_delete(self, u, q, body):
    # POST /api/marks/delete {"note": "thoughts/notepad/<note>.md"} or {"project", "id"}
    # the delete press (0.127.9), only while it waits for Send: a note's file is deleted; a question is closed as withdrawn
    # (the ledger tool has no delete) and is never shown or sent
    data = json.loads(body or "{}")
    if PROPOSE:
        return self._send(403, {"error": "a team copy does not change the owner's notes or questions"})
    if data.get("note"):
        ap, rel = _docw_note(data)
        if not ap:
            return self._send(404, {"error": rel})
        if rel not in docw_pending_notes():
            return self._send(409, {"error": SENT_SAYS + "; it can be taken off the page instead"})
        os.remove(ap)
        with _MARKS_LOCK:
            _MARKS_NOTES.pop(ap, None)
        logged = log_line("%s -- a note on a document taken back before it was sent" % rel, action="DELETED")
        _docw_rearm()
        return self._send(200, {"ok": True, "note": rel, "log": logged, "message": "Deleted. It will not be sent."})
    try:
        path, rel, iid, it, a, d = _docw_question(data)
        if not a or a.get("sent") or a.get("withdrawn") or it["mark"] != "?":
            return self._send(409, {"error": SENT_SAYS})
        with _DOCW_LOCK:
            d = docw_read()
            a = _docw_find(d, rel, iid)
            a["withdrawn"] = _docw_now()
            _docw_write(d)
        try:
            ledger.apply(path, rel, "answer", agent="brain-viewer", id=iid, text=DOCASK_WITHDRAWN, by=OWNER)
        except ledger.LedgerError:
            with _DOCW_LOCK:
                d = docw_read()
                a = _docw_find(d, rel, iid)
                if a:
                    a.pop("withdrawn", None)
                    _docw_write(d)
            raise
    except ledger.LedgerError as e:
        return self._send(400, {"error": str(e)})
    _docw_rearm()
    return self._send(200, {"ok": True, "id": iid, "message": "Deleted. It will not be sent."})


def _docw_rearm():
    """After a delete: the quiet timer runs on only while something is still waiting."""
    try:
        if answers_hold_setting()["on"]:
            if answers_to_send():
                answers_hold_arm()
            else:
                _hold_stop(("quiet",))
    except Exception as e:                                         # noqa: BLE001 -- a delete never fails over this
        sys.stderr.write("answers hold after a delete: %s: %s\n" % (type(e).__name__, e))


ROUTE_ROWS.extend([
    ('GET', "exact", ('/api/marks',), _get_api_marks),
    ('POST', "exact", ('/api/marks/remove',), _post_api_marks_remove),
    ('POST', "exact", ('/api/marks/ask',), _post_api_marks_ask),         # 0.127.9
    ('POST', "exact", ('/api/marks/edit',), _post_api_marks_edit),       # 0.127.9
    ('POST', "exact", ('/api/marks/delete',), _post_api_marks_delete),   # 0.127.9
])
