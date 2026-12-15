# part_feed.py -- loaded into serve.py's namespace by load_part (0.143.0). It adds its own routes to ROUTE_ROWS.
#
# ---- Today's live feed and its main focus (0.143.0, 2026-12-04, brain-viewer T-0537) ----
# Selecting a recent item in the feed makes it the main focus above Up first.
#
# This part only reads, except the one small file that keeps which thing he put in focus today:
#   GET  /api/today/feed[?working=0]  -> {at, today, working, items, counts, focus}
#        working  the Claude sessions at work now (heard from in the last FEED_WORK_IDLE_MIN minutes), each with its title,
#                 how long since it was heard from and the helpers it has running; ?working=0 leaves this out (Today's
#                 first paint waits on the rest, and reading the sessions costs most of a second)
#        items    newest first, the last FEED_HOURS hours: what he sent and what Claude replied (the answers inbox and
#                 the questions he put, the Replies page's read), the tasks and questions filed and closed (the log's
#                 ledger lines), and the documents made or changed for him (the log's lines on deliverables/). Rows of one
#                 kind by one hand within FEED_BURST_MIN minutes of each other are one row with the rest inside it.
#                 Each row: {key, kind, did, at, who, text, ...} and `target`, what a press on it focuses:
#                 item:<project>/<id>, note:<notepad file>, file:<path>, or none.
#        focusCleared  true when he cleared the main focus for today
#        focus    the main focus: {key, chosen, at, why}: the thing he pressed into focus today, else the newest thing he
#                 was working on (his latest note, answer or reply on an open item of his in the last FEED_FOCUS_HOURS
#                 hours; else what his latest notepad note became), else null.
#   POST /api/today/main-focus {key} | {latest: true} | {clear: true}
#        key: put that thing in focus for today; latest: back to the newest thing he was working on; clear: no main
#        focus today until he presses one. Kept in viewer/main-focus.json with its day, so tomorrow starts from the latest.
# A team copy holds no owner's inbox or log of his: the feed answers empty with copy: true and the focus write is refused.

FEED_HOURS = 24
FEED_WAIT_DAYS = 14
FEED_MAX = 150
FEED_BURST_MIN = 15
FEED_BURST_N = 3
FEED_FOCUS_HOURS = 6
FEED_WORK_IDLE_MIN = 15
FEED_WORK_CACHE_S = 20
FEED_SUB_MAX_MIN = 240
MAIN_FOCUS_REL = USER_REL + "/main-focus.json"
FEED_KINDS = ("reply", "asked", "task", "question", "made")
FEED_WORDS_MAX = 4000            # 0.143.1: a reply or his words whole (a row draws a few lines and opens to the rest)
_FEED_RX_ITEM = re.compile(r"^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})\] \[([^\]]+)\] \w+ -- (\S+) -- ([TQ]-\d{4}) "
                           r"(added for (@[\w.-]+)|asked of (@[\w.-]+)(?: by (@[\w.-]+))?|done\b|answered by (@[\w.-]+))")
_FEED_RX_FILE = re.compile(r"^\[(\d{4}-\d{2}-\d{2}) (\d{2}:\d{2})\] \[([^\]]+)\] (CREATED|MODIFIED) -- (deliverables/[^\s,]+)")
_FEED_SKIP_FILE_AGENTS = ("auto-prep", "brain-tasks", "team-brain", "patterns", "magnets", "today-pick", "in-progress")
_FEED_WORK = {"at": 0.0, "out": []}
_FEED_LOCK = threading.Lock()


def _feed_now():
    return dt.datetime.now()


def _feed_stamp(day, hhmm):
    """'YYYY-MM-DD HH:MM' from a day and a time, or the day alone when there is no time."""
    return "%s %s" % (day, hhmm) if hhmm else str(day)


def _feed_parse(stamp):
    s = str(stamp or "").strip().replace("T", " ")
    for fmt, n in (("%Y-%m-%d %H:%M:%S", 19), ("%Y-%m-%d %H:%M", 16), ("%Y-%m-%d", 10)):
        try:
            return dt.datetime.strptime(s[:n], fmt)
        except ValueError:
            continue
    return None


def _feed_who(handle):
    h = str(handle or "").strip()
    if not h or h == OWNER:
        return "you"
    if h in ("@claude", "@claude-code"):
        return "Claude"
    if "grokbot" in h:
        return "Grok Bot"
    return h.lstrip("@").replace("-", " ").title()


def _feed_items_index():
    """{(project, id): item} from the ledgers, with the project's short name."""
    out = {}
    for p in (projects_api() or {}).get("projects") or []:
        for g in p.get("groups") or []:
            for it in g.get("items") or []:
                out[(p.get("id"), it.get("id"))] = dict(it, project=p.get("id"), projectName=p.get("short") or p.get("name") or p.get("id"))
    return out


def _feed_open(it):
    return bool(it) and it.get("mark") in (" ", "?", "-")          # open, an open question, blocked


def _feed_mine(it):
    if not it:
        return False
    if it.get("kind") == "question":
        return (it.get("to") or it.get("owner")) == OWNER
    return it.get("owner") == OWNER


def _feed_item_words(it, n=1200):
    # 0.143.1 (T-0542): the item's whole words, the row drawing a few lines of them and opening to the rest on its "..."
    return _rpl_clip((it or {}).get("text") or "", n)


def _feed_exchanges(now):
    """What he sent and what came back, one row each: the reply when it came, else what he sent (waiting)."""
    lo = now - dt.timedelta(hours=FEED_HOURS)
    lo_wait = now - dt.timedelta(days=FEED_WAIT_DAYS)
    best = {}
    for e in exchanges_all() or []:
        about = e.get("about") or {}
        tgt = ("item:%s/%s" % (e["project"], e["id"])) if e.get("project") and e.get("id") else \
              ("note:" + about["file"]) if e.get("kind") == "notepad" and about.get("file") else \
              ("file:" + about["file"]) if about.get("file") else ""
        # one sending can sit in two batches (a note sent again with the next); it is one row, with its newest reply
        k = (str(e.get("at") or ""), " ".join(str(e.get("yours") or "").split())[:160], tgt)
        cur = best.get(k)
        if cur is None or (e.get("reply") and str(e.get("replyAt") or "") > str(cur.get("replyAt") or "")):
            best[k] = dict(e, _target=tgt)
    rows = []
    for e in best.values():
        sent = _feed_parse(e.get("at"))
        replied = _feed_parse(e.get("replyAt")) if e.get("reply") else None
        if replied:
            if replied < lo:
                continue
        elif not sent or sent < lo_wait:
            continue
        about = e.get("about") or {}
        # Use the subject of the reply or the title of the original note.
        name = about.get("title") or ""
        if e.get("kind") == "notepad":
            name = (file_face(about.get("file") or "") if about.get("file") else "") or _rpl_first_sentence(e.get("yours"), 90)
        rows.append({"kind": "reply" if replied else "asked", "did": e.get("kind") or "",
                     "at": (replied or sent).strftime("%Y-%m-%d %H:%M"), "sentAt": str(e.get("at") or ""),
                     "who": "Claude" if replied else "you",
                     "text": _rpl_clip(e.get("reply") if replied else e.get("yours"), FEED_WORDS_MAX),
                     "yours": _rpl_clip(e.get("yours"), FEED_WORDS_MAX) if replied else "",
                     "about": _rpl_clip(name, 120), "href": about.get("href") or "",
                     "target": e.get("_target") or "", "project": e.get("project") or "", "id": e.get("id") or ""})
    # one reply written to a whole batch (a processed line with no id) answers every note in it: one row, the newest note
    # first and the others named under it, so the same words are not drawn twice
    merged, out = {}, []
    for r in sorted(rows, key=lambda r: r.get("sentAt") or "", reverse=True):
        if r["kind"] != "reply":
            out.append(r)
            continue
        k = (r["at"], r["text"])
        if k in merged:
            merged[k].setdefault("also", []).append({"yours": r["yours"], "sentAt": r["sentAt"], "target": r["target"],
                                                     "about": r["about"]})
            continue
        merged[k] = r
        out.append(r)
    return out


def _feed_undo_presses(days):
    """{(project, id): [HH:MM, ...]}: the owner's own presses in the viewer on those days (the undo journal)."""
    out = {}
    for d in days:
        j = _json_read(os.path.join(BRAIN, ("%s/%s.json" % (UNDO_DIR_REL, d)).replace("/", os.sep))) or {}
        for pr in j.get("presses") or []:
            out.setdefault((pr.get("project") or "", pr.get("id") or ""), []).append(str(pr.get("at") or "")[11:16])
    return out


def _feed_hhmm_near(a, times, slack=2):
    try:
        ma = int(a[:2]) * 60 + int(a[3:5])
    except (ValueError, TypeError):
        return False
    for t in times:
        try:
            if abs(ma - (int(t[:2]) * 60 + int(t[3:5]))) <= slack:
                return True
        except (ValueError, TypeError):
            continue
    return False


def _feed_log(now, items):
    """The ledger lines (filed, asked, done, answered) and the documents made for him, from the log of the window."""
    lo = now - dt.timedelta(hours=FEED_HOURS)
    lo_s = lo.strftime("%Y-%m-%d %H:%M")
    paths = {h.get("tasks"): h.get("id") for h in registry().get("holons", []) if h.get("tasks")}
    presses = _feed_undo_presses(sorted({lo.date().isoformat(), now.date().isoformat()}))
    rows, files = [], {}
    for line in log_lines(since=lo.date().isoformat()):
        if not line.startswith("[") or line[1:17] < lo_s:
            continue
        m = _FEED_RX_ITEM.match(line)
        if m:
            day, hhmm, ledger_file, iid, verb = m.group(1), m.group(2), m.group(4), m.group(5), m.group(6)
            project = paths.get(ledger_file)
            it = items.get((project, iid)) if project else None
            if not it:
                continue
            row = {"at": _feed_stamp(day, hhmm), "target": "item:%s/%s" % (project, iid), "project": project, "id": iid,
                   "text": _feed_item_words(it), "open": _feed_open(it), "mine": _feed_mine(it)}
            if verb.startswith("added for"):
                row.update(kind="question" if it.get("kind") == "question" else "task", did="new", who="Claude",
                           whom=_feed_who(m.group(7)))
            elif verb.startswith("asked of"):
                row.update(kind="question", did="asked", who=_feed_who(m.group(9) or "@claude"), whom=_feed_who(m.group(8)))
            else:
                by = m.group(10) or ""
                mine = day == now.date().isoformat() and _feed_hhmm_near(hhmm, presses.get((project, iid), []))
                who = "you" if mine or (by and OWNER in by) else "Grok Bot" if "grokbot" in by else "Claude"
                row.update(kind="question" if verb.startswith("answered") else "task",
                           did="answered" if verb.startswith("answered") else "done", who=who)
            rows.append(row)
            continue
        f = _FEED_RX_FILE.match(line)
        if f and f.group(3) not in _FEED_SKIP_FILE_AGENTS:
            rel = f.group(5).rstrip(".;:)")
            if not os.path.isfile(os.path.join(BRAIN, rel.replace("/", os.sep))):
                continue
            prev = files.get(rel)
            files[rel] = {"kind": "made", "did": "made" if (f.group(4) == "CREATED" or (prev and prev["did"] == "made")) else "changed",
                          "at": _feed_stamp(f.group(1), f.group(2)), "who": "Grok Bot" if "grokbot" in f.group(3) else "Claude",
                          "text": (file_face(rel) or os.path.basename(rel)), "target": "file:" + rel, "path": rel}
    return rows + list(files.values())


def _feed_bursts(rows):
    """Rows of one kind, one change and one hand, each within FEED_BURST_MIN minutes of the last, become one row once
    there are FEED_BURST_N of them; replies and what waits on Claude never fold."""
    rows = sorted(rows, key=lambda r: r["at"])
    open_ = {}
    out = []
    for r in rows:
        if r["kind"] in ("reply", "asked"):
            out.append(r)
            continue
        sig = (r["kind"], r.get("did"), r.get("who"), r.get("whom") if r.get("did") == "new" else "")
        t = _feed_parse(r["at"])
        g = open_.get(sig)
        if g is not None and t and (t - _feed_parse(g[-1]["at"])).total_seconds() <= FEED_BURST_MIN * 60:
            g.append(r)
        else:
            g = [r]
            open_[sig] = g
            out.append({"_group": g})
    flat = []
    for r in out:
        g = r.get("_group")
        if g is None:
            flat.append(r)
        elif len(g) < FEED_BURST_N:
            flat.extend(g)
        else:
            head = g[-1]
            flat.append({"kind": head["kind"], "did": head.get("did"), "who": head.get("who"), "whom": head.get("whom"),
                         "at": head["at"], "from": g[0]["at"], "count": len(g), "target": "",
                         "group": sorted(g, key=lambda x: x["at"], reverse=True)})
    return sorted(flat, key=lambda r: r["at"], reverse=True)


def _feed_working():
    """The sessions at work now, read from the session transcripts (agents_api), kept FEED_WORK_CACHE_S seconds."""
    with _FEED_LOCK:
        if time.time() - _FEED_WORK["at"] < FEED_WORK_CACHE_S:
            return _FEED_WORK["out"]
    out = []
    try:
        sessions = (agents_api() or {}).get("sessions") or []
    except Exception:                                  # noqa: BLE001
        sessions = []
    for s in sessions:
        idle = s.get("minutesIdle")
        if idle is None or idle > FEED_WORK_IDLE_MIN:
            continue
        subs, seen = [], {}
        for a in s.get("subagents") or []:
            seen.setdefault(a.get("toolUseId") or a.get("agentId") or id(a), []).append(a)
        for parts in seen.values():
            if any(p.get("ended") or p.get("status") in ("completed", "failed", "stopped") for p in parts):
                continue
            a = next((p for p in parts if p.get("running")), None)
            if not a:
                continue
            st = _feed_parse(a.get("started"))
            if st and (dt.datetime.utcnow() - st).total_seconds() > FEED_SUB_MAX_MIN * 60:
                continue
            subs.append({"what": _rpl_clip(a.get("description") or "", 80), "model": _feed_model(a.get("model"))})
        title = " ".join(str(s.get("chatTitle") or s.get("title") or "").split()).lstrip("# ").strip()
        auto = bool(re.match(r"^(you are|the question sweep|# )", title, re.I))
        out.append({"title": _rpl_clip(title, 80) if title and title.lower() != "new session" else "",
                    "auto": auto, "idleMin": round(float(idle), 1), "model": _feed_model(s.get("model")), "helpers": subs,
                    "started": s.get("started") or ""})
    out.sort(key=lambda w: w["idleMin"])
    with _FEED_LOCK:
        _FEED_WORK.update(at=time.time(), out=out)
    return out


def _feed_model(m):
    m = str(m or "")
    for k, w in (("opus", "Opus"), ("fable", "Fable"), ("sonnet", "Sonnet"), ("haiku", "Haiku")):
        if k in m:
            return w
    return ""


def _feed_focus_read(today):
    j = _json_read(os.path.join(BRAIN, MAIN_FOCUS_REL.replace("/", os.sep))) or {}
    return j if j.get("day") == today else {}


def _feed_note_items(note_rel, items):
    """The items a notepad note became: the ones that link the note file, open first, newest first."""
    hits = [it for it in items.values() if note_rel in (it.get("links") or [])]
    hits.sort(key=lambda it: (not _feed_open(it), str(it.get("created") or "")), reverse=False)
    return hits


def _feed_focus(now, rows, items):
    today = now.date().isoformat()
    kept = _feed_focus_read(today)
    if kept.get("cleared"):
        return None
    if kept.get("key"):
        return {"key": kept["key"], "chosen": True, "at": kept.get("at") or "", "why": "you put it here"}
    lo = (now - dt.timedelta(hours=FEED_FOCUS_HOURS)).strftime("%Y-%m-%d %H:%M")
    mine = [r for r in rows if r["kind"] in ("reply", "asked") and str(r.get("sentAt") or "") >= lo]
    mine.sort(key=lambda r: r.get("sentAt") or "", reverse=True)
    for r in mine:
        if r["target"].startswith("item:"):
            it = items.get((r.get("project"), r.get("id")))
            if _feed_open(it) and _feed_mine(it):
                return {"key": r["target"], "chosen": False, "at": r["sentAt"], "why": "the latest thing you wrote on"}
    for r in mine:
        if r["target"].startswith("note:"):
            became = [it for it in _feed_note_items(r["target"][5:], items) if _feed_open(it)]
            if became:
                it = became[0]
                return {"key": "item:%s/%s" % (it["project"], it["id"]), "chosen": False, "at": r["sentAt"],
                        "why": "what your latest note became", "note": r["target"]}
            return {"key": r["target"], "chosen": False, "at": r["sentAt"], "why": "your latest note"}
    return None


def today_feed(working=True):
    """GET /api/today/feed -- (code, body)."""
    now = _feed_now()
    if COPY:
        return 200, {"copy": True, "at": now.isoformat(timespec="seconds"), "today": now.date().isoformat(),
                     "working": [], "items": [], "counts": {}, "focus": None}
    try:
        items = _feed_items_index()
        ex = _feed_exchanges(now)
        rows = _feed_bursts(ex + _feed_log(now, items))[:FEED_MAX]
        focus = _feed_focus(now, ex, items)
        if focus and focus["key"].startswith("note:"):
            focus["became"] = ["item:%s/%s" % (it["project"], it["id"]) for it in _feed_note_items(focus["key"][5:], items)][:6]
        elif focus and focus.get("note"):
            focus["became"] = ["item:%s/%s" % (it["project"], it["id"]) for it in _feed_note_items(focus["note"][5:], items)][:6]
    except Exception as e:                             # noqa: BLE001
        return 500, {"error": "the live feed could not be read: %s: %s" % (type(e).__name__, e)}
    counts = {k: 0 for k in FEED_KINDS}
    for r in rows:
        counts[r["kind"]] = counts.get(r["kind"], 0) + (r.get("count") or 1)
    for n, r in enumerate(rows):
        r["key"] = "f%d-%s" % (n, r.get("target") or r["kind"])
    return 200, {"at": now.isoformat(timespec="seconds"), "today": now.date().isoformat(),
                 "working": _feed_working() if working else None, "items": rows, "counts": counts, "focus": focus,
                 "focusCleared": bool(_feed_focus_read(now.date().isoformat()).get("cleared"))}


def _feed_target_ok(key):
    """None when key names a thing in this brain that can be in focus, else the reason it cannot."""
    k = str(key or "")
    if k.startswith("item:"):
        project, _, iid = k[5:].partition("/")
        if not re.match(r"^[TQ]-\d{4}$", iid):
            return "name an item as item:<project>/<id>"
        if (project, iid) not in _feed_items_index():
            return "%s is on no ledger here" % k[5:]
        return None
    if k.startswith("note:") or k.startswith("file:"):
        rel = norm(k[5:])
        if not rel or ".." in rel or not os.path.isfile(os.path.join(BRAIN, rel.replace("/", os.sep))):
            return "%s is not in this brain" % k[5:]
        if k.startswith("note:") and not rel.startswith("thoughts/notepad/"):
            return "a note is a file in thoughts/notepad/"
        return None
    return "name an item, a note or a file"


def today_main_focus(data):
    """POST /api/today/main-focus -- (code, body)."""
    if COPY:
        return 403, {"error": "a team copy keeps no main focus of the owner's"}
    data = data or {}
    now = _feed_now()
    today = now.date().isoformat()
    ap = os.path.join(BRAIN, MAIN_FOCUS_REL.replace("/", os.sep))
    if data.get("latest"):
        out = {"day": today, "latest": True, "at": now.isoformat(timespec="seconds")}
        said = "back to the latest"
    elif data.get("clear"):
        out = {"day": today, "cleared": True, "at": now.isoformat(timespec="seconds")}
        said = "no main focus today"
    else:
        key = str(data.get("key") or "").strip()
        why = _feed_target_ok(key)
        if why:
            return 400, {"error": why}
        out = {"day": today, "key": key, "at": now.isoformat(timespec="seconds")}
        said = "in focus"
    out["_about"] = ("Today's main focus, the box above Up first (viewer 0.143.0): what the owner pressed into focus from "
                     "the live feed, for this day only. Written by POST /api/today/main-focus; read by GET /api/today/feed.")
    try:
        os.makedirs(os.path.dirname(ap), exist_ok=True)
        _json_write(ap, out)
    except OSError as e:
        return 500, {"error": str(e)}
    log_line("%s -- main focus on Today: %s%s" % (MAIN_FOCUS_REL, said, (" (" + out["key"] + ")") if out.get("key") else ""))
    code, body = today_feed(working=False)
    return 200, {"ok": True, "focus": (body or {}).get("focus"), "cleared": bool(out.get("cleared")), "said": said}


def _get_api_today_feed(self, u, q, body):
    # GET /api/today/feed[?working=0] -- Today's live feed and its main focus (0.143.0)
    code, out = today_feed(working=q.get("working", ["1"])[0] != "0")
    return self._send(code, out)


def _post_api_today_main_focus(self, u, q, body):
    # POST /api/today/main-focus {key} | {latest: true} | {clear: true} -- what the main focus holds today (0.143.0)
    try:
        data = json.loads(body or "{}") if not isinstance(body, dict) else body
    except ValueError:
        return self._send(400, {"error": "the request was not JSON"})
    code, out = today_main_focus(data if isinstance(data, dict) else {})
    return self._send(code, out)


ROUTE_ROWS.extend([
    ('GET', "exact", ('/api/today/feed',), _get_api_today_feed),
    ('POST', "exact", ('/api/today/main-focus',), _post_api_today_main_focus),
])
