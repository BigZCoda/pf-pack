# part_replies.py -- loaded into serve.py's namespace by load_part (0.128.0). It adds its own routes to ROUTE_ROWS.
#
# ---- Replies: everything you wrote to Claude and what Claude wrote back (0.128.0, the owner's 11/16 ask) ----
# Collect replies across cards, notes, uploads, threads and documents. This module also manages the
# last visit timestamp and the count on Today.
#
# Where an exchange comes from:
#   the answers inbox (context/answers-inbox.md), every batch of the last REPLIES_PAGE_DAYS days: a note or an answer on
#   an item, an ask on a document (`asked`), a notepad note, a file dropped on a page, a reply on a thread. Each takes the
#   batch's `processed:` clause as Claude's reply, by the same rule as GET /api/replies: a clause with an id (or `upload`,
#   or a thread's slug) in front belongs to that entry; a clause with none belongs to every entry of the batch still
#   without one. Presses with no words of his (done, hold, step, undo) and the battery's notes are not his writing.
#   the ledgers: every question he put to Claude (owner the brain's owner, to someone else) created in the same window,
#   so the asks filed before 0.127.9 sent them through batches are here too. Its ledger answer is the reply; when the
#   inbox carries the same item, the ledger answer wins over the batch clause (it is the answer itself).
# Times: a batch line's own HH:MM on the batch's day; a ledger question's asking and answering times come from the
# brain's log (`Q-.... asked of` / `Q-.... answered by` lines), else its day.
#
# GET  /api/exchanges            -> {since, waiting, replies, unanswered, counts, copy}
#        waiting     sent to Claude, no reply yet, from the last REPLIES_WAIT_DAYS days, oldest first
#        replies     every exchange that has a reply, newest reply first, each marked new when the reply came after `since`
#        unanswered  older than that and never replied to, newest first (drawn folded, so nothing is lost quietly)
# GET  /api/exchanges?summary=1  -> {new, waiting}: replies since the page was last opened, and what waits (Today's chip)
# POST /api/exchanges/seen       -> {since}: keeps the visit in viewer/replies-seen.json; two openings inside ten minutes
#                                   are one visit, so a reload keeps the new marks (the rule of Today's visit, 0.81.0)
# A team copy holds no owner's inbox: every read answers empty with copy: true, and seen writes nothing.

REPLIES_PAGE_DAYS = 45
REPLIES_WAIT_DAYS = 14
REPLIES_SEEN_REL = USER_REL + "/replies-seen.json"
_RX_BATCH = re.compile(r"^## Batch (\d{4}-\d{2}-\d{2} \d{2}:\d{2}) ")
_RX_ITEM = re.compile(r'^- (\S+) ([TQ]-\d{4}) · (task|question) · ([a-z]+)(?: (\d{2}:\d{2}))? · "(.*)$')
_RX_NOTEPAD = re.compile(r'^- notepad · (\d{2}:\d{2}) · on (.+?) · "(.*)" · (thoughts/notepad/\S+\.md)\s*$')
_RX_UPLOAD = re.compile(r"^- upload · (\d{2}:\d{2}) · (.*)$")
_RX_THREAD = re.compile(r'^- thread · (\S+) · reply (\d{2}:\d{2}) · "(.*)$')
_RX_PURPOSE = re.compile(r'^- purpose · ([a-z0-9][a-z0-9-]*) · (\d{2}:\d{2}) · "(.*)" · \S*\s*$')   # 0.131.0: what a project is for
_RX_DONE = re.compile(r"^processed: (\d{4}-\d{2}-\d{2} \d{2}:\d{2})(?: · (.*))?$")
_RX_LOG_Q = re.compile(r"^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\] \[[^\]]+\] MODIFIED -- (\S+) -- ([TQ]-\d{4}) (asked of|answered by) ")
_RX_NOTE_PATH = re.compile(r" · (thoughts/notepad/\S+\.md)\s*$")
_RX_PAREN_PATH = re.compile(r"\(([^()]+\.(?:md|txt|canvas))\)\s*$")
_RPL_LOCK = threading.Lock()
_rpl_cache = {"key": None, "out": None}
_rpl_log = {"key": None, "map": {}}
REPLY_PAGE_WORDS = {"today": "Today", "reader": "the Reader", "projects": "Projects", "people": "People", "threads": "Threads",
                    "thread": "a thread", "manual": "the manual", "battery": "Battery", "forge": "the Forge", "call": "the call page",
                    "files": "Files", "settings": "Settings", "artifacts": "Artifacts", "studio": "the Studio", "chat": "Chat"}


def _rpl_clip(text, n=140):
    t = " ".join(str(text or "").split())
    return t if len(t) <= n else t[:n - 1].rsplit(" ", 1)[0] + "…"


def _rpl_first_sentence(text, n=140):
    t = " ".join(str(text or "").split())
    m = re.match(r"^(.{20,}?[.?!])(\s|$)", t)
    return _rpl_clip(m.group(1) if m else t, n)


def _rpl_note_text(rel):
    """His own words from a notepad file: everything under the Taken line, pictures and their file lines left out."""
    ap = os.path.join(BRAIN, rel.replace("/", os.sep))
    try:
        with open(ap, "r", encoding="utf-8-sig", errors="replace") as f:
            lines = f.read().replace("\r\n", "\n").split("\n")
    except OSError:
        return None
    out, past = [], False
    for ln in lines:
        if not past:
            past = ln.startswith("**Taken:**")
            continue
        s = ln.strip()
        if s.startswith("![") or re.match(r"^[\w.-]+\.(png|jpe?g|gif|webp)$", s, re.I):
            continue
        out.append(ln)
    body = "\n".join(out).strip()
    return body or None


def _rpl_log_times():
    """(ledger path, id, 'asked'|'answered') -> 'YYYY-MM-DD HH:MM', the newest line of each, read off the brain's log."""
    ap = os.path.join(BRAIN, LOG_REL.replace("/", os.sep))
    try:
        st = os.stat(ap)
    except OSError:
        return {}
    key = (st.st_mtime_ns, st.st_size)
    if _rpl_log["key"] == key:
        return _rpl_log["map"]
    out = {}
    try:
        with open(ap, "r", encoding="utf-8-sig", errors="replace") as f:
            for ln in f:
                m = _RX_LOG_Q.match(ln)
                if m:
                    out[(m.group(2), m.group(3), "asked" if m.group(4) == "asked of" else "answered")] = m.group(1)
    except OSError:
        return {}
    _rpl_log.update(key=key, map=out)
    return out


def _rpl_ledgers():
    """{project: {"label", "path", "items": {id: item}}} for every registered ledger, parsed once per call."""
    out = {}
    for h in registry().get("holons", []):
        if not h.get("tasks"):
            continue
        ap = os.path.join(BRAIN, h["tasks"].replace("/", os.sep))
        if not os.path.isfile(ap):
            continue
        try:
            p = ledger.parse(ledger.read(ap))
        except Exception:
            continue
        out[h["id"]] = {"label": ledger_label(h), "path": h["tasks"], "items": {it["id"]: it for it in p["items"]}}
    return out


def _rpl_subject_by_slug(slug):
    for ap in glob.glob(os.path.join(BRAIN, "projects", "**", "subjects", slug + ".md"), recursive=True):
        return os.path.relpath(ap, BRAIN).replace(os.sep, "/")
    return None


def _rpl_doc_about(link):
    """A document link (path#fragment) as {title, href, file}: its own title, the section named after it when given."""
    path, _, frag = str(link or "").partition("#")
    path = path.strip()
    if not path:
        return None
    title = doc_title(path) or os.path.basename(path)
    sec = ""
    if frag:
        tail = frag.split("~")[-1]
        sec = tail.replace("-", " ").strip()
        sec = sec[:1].upper() + sec[1:] if sec else ""
    return {"title": title + (": " + _rpl_clip(sec, 70) if sec else ""), "href": "/reader?path=" + urllib.parse.quote(path, safe="/")
            + ("#" + frag if frag else ""), "file": path}


def _rpl_item_about(project, iid, led):
    it = (led.get(project) or {}).get("items", {}).get(iid)
    words = it["text"] if it else ""
    return {"title": _rpl_first_sentence(words, 130) or "an item", "href": "/thread?item=" + urllib.parse.quote(project + "/" + iid, safe="/"),
            "where": (led.get(project) or {}).get("label") or project}


def _rpl_parse_inbox(led, since_day):
    ap = os.path.join(BRAIN, ANSWERS_INBOX_REL.replace("/", os.sep))
    try:
        with open(ap, "r", encoding="utf-8-sig", errors="replace") as f:
            lines = f.read().replace("\r\n", "\n").split("\n")
    except OSError:
        return []
    allx, batch, entries, n = [], None, [], 0
    for line in lines:
        m = _RX_BATCH.match(line)
        if m:
            batch, entries = m.group(1), []
            continue
        if not batch or batch[:10] < since_day:
            continue
        day = batch[:10]
        e = None
        m = _RX_ITEM.match(line)
        if m:
            project, iid, kind, press, hm, rest = m.groups()
            if project not in led:
                # a line from a list this brain does not hold: the 11/10 sharing tests left stand-in rows ("C:",
                # "shared-riley-stone") in the real inbox; they are nobody's writing here
                continue
            if press in ("note", "answered"):
                k = rest.rfind('" · ')
                tail = rest[k + 4:] if k >= 0 else ""
                yours = tail.split(": ", 1)[1] if ": " in tail else ""
                e = {"kind": "note" if press == "note" else "answer", "at": "%s %s" % (day, hm or batch[11:]), "yours": yours.strip(),
                     "project": project, "id": iid, "match": iid, "about": _rpl_item_about(project, iid, led)}
            elif press == "asked":
                k = rest.find('" · on: ')
                first = rest[:k] if k >= 0 else rest.rstrip('"')
                on = rest[k + 8:] if k >= 0 else ""
                link = on.split(" · section: ")[0].strip()
                it = (led.get(project) or {}).get("items", {}).get(iid)
                about = _rpl_doc_about(link) or _rpl_item_about(project, iid, led)
                e = {"kind": "ask", "at": "%s %s" % (day, hm or batch[11:]), "yours": (it["text"] if it else first).strip(),
                     "project": project, "id": iid, "match": iid, "about": about}
        if e is None:
            m = _RX_NOTEPAD.match(line)
            if m:
                hm, page, first, rel = m.groups()
                full = _rpl_note_text(rel)
                pw = REPLY_PAGE_WORDS.get(page.strip().lower(), page.strip())
                e = {"kind": "notepad", "at": "%s %s" % (day, hm), "yours": full or first, "match": "notepad",
                     "about": {"title": "Notepad, on " + pw, "href": "/reader?path=" + urllib.parse.quote(rel, safe="/"), "file": rel}}
        if e is None:
            m = _RX_UPLOAD.match(line)
            if m:
                hm, rest = m.groups()
                parts = [p.strip() for p in rest.split(" · ")]
                where = parts[0] if parts else ""
                note = next((p[7:-1] if p.endswith('"') else p[7:] for p in parts if p.startswith('note: "')), "")
                fname = next((p for p in parts[1:] if not p.startswith("note: ") and not p.startswith("inbox/")), "a file")
                pm = _RX_PAREN_PATH.search(where)
                about = {"title": fname + (" · " + re.sub(r"\s*\([^()]*\)\s*$", "", where) if where else ""), "href": "", "file": None}
                if pm:
                    rel = pm.group(1)
                    if "/subjects/" in rel:
                        about["href"] = "/thread?subject=" + urllib.parse.quote(rel, safe="/")
                    else:
                        about["href"] = "/reader?path=" + urllib.parse.quote(rel, safe="/")
                        about["file"] = rel
                e = {"kind": "upload", "at": "%s %s" % (day, hm), "yours": note, "match": "upload", "about": about}
        if e is None:
            m = _RX_THREAD.match(line)
            if m:
                slug, hm, rest = m.groups()
                pm = _RX_NOTE_PATH.search(rest)
                full = _rpl_note_text(pm.group(1)) if pm else None
                k = rest.rfind('" · ')
                first = rest[:k] if k >= 0 else rest.rstrip('"')
                subj = _rpl_subject_by_slug(slug)
                e = {"kind": "thread", "at": "%s %s" % (day, hm), "yours": full or first, "match": slug,
                     "about": {"title": (doc_title(subj) if subj else None) or slug.replace("-", " "),
                               "href": ("/thread?subject=" + urllib.parse.quote(subj, safe="/")) if subj else "/threads"}}
        if e is None:
            m = _RX_PURPOSE.match(line)
            if m:                                                  # 0.131.0: the reply is Claude's purpose check, in a sentence
                pid, hm, words = m.groups()
                h = next((x for x in registry().get("holons", []) if x.get("id") == pid), None)
                e = {"kind": "purpose", "at": "%s %s" % (day, hm), "yours": words, "match": pid,
                     "about": {"title": "What %s is for" % ((h or {}).get("name") or pid), "href": "/projects?id=" + urllib.parse.quote(pid), "file": None}}
        if e is not None:
            n += 1
            e.update(key="x%d" % n, reply=None, replyAt=None)
            entries.append(e)
            allx.append(e)
            continue
        m = _RX_DONE.match(line)
        if m:
            reply_at, clause = m.group(1), (m.group(2) or "").strip()
            if not clause:
                continue
            mi = re.match(r"^([TQ]-\d{4})\s*[·:]\s*(.*)$", clause) or re.match(r"^([a-z0-9][a-z0-9-]{2,}) · (.*)$", clause)
            if mi and any(x["match"] == mi.group(1) for x in entries):
                for x in entries:
                    if x["match"] == mi.group(1) and not x["reply"]:
                        x.update(reply=mi.group(2).strip(), replyAt=reply_at)
            else:
                for x in entries:
                    if not x["reply"]:
                        x.update(reply=clause, replyAt=reply_at)
            entries = [x for x in entries if not x["reply"]]
    return allx


def exchanges_all():
    """Every exchange of the window, keyed by nothing: the list replies_page() sorts and splits."""
    if COPY:
        return []
    paths = [os.path.join(BRAIN, ANSWERS_INBOX_REL.replace("/", os.sep)), os.path.join(BRAIN, LOG_REL.replace("/", os.sep))]
    for h in registry().get("holons", []):
        if h.get("tasks"):
            paths.append(os.path.join(BRAIN, h["tasks"].replace("/", os.sep)))
    sig = []
    for ap in paths:
        try:
            st = os.stat(ap); sig.append((st.st_mtime_ns, st.st_size))
        except OSError:
            sig.append(None)
    key = (tuple(sig), ledger.today())
    with _RPL_LOCK:
        if _rpl_cache["key"] == key:
            return _rpl_cache["out"]
    try:
        since_day = (dt.date.fromisoformat(ledger.today()) - dt.timedelta(days=REPLIES_PAGE_DAYS)).isoformat()
    except ValueError:
        since_day = (dt.date.today() - dt.timedelta(days=REPLIES_PAGE_DAYS)).isoformat()
    led = _rpl_ledgers()
    times = _rpl_log_times()
    out = _rpl_parse_inbox(led, since_day)
    by_item = {(e.get("project"), e.get("id")): e for e in out if e.get("id") and e["kind"] == "ask"}
    n = len(out)
    for project, L in led.items():
        for it in L["items"].values():
            if it["kind"] != "question" or it.get("owner") != OWNER or not it.get("to") or it.get("to") == OWNER:
                continue
            if str(it.get("created") or "") < since_day:
                continue
            answered = it["mark"] == "a" and it.get("answer")
            reply_at = times.get((L["path"], it["id"], "answered")) or (str(it.get("answered") or "") if answered else None)
            hit = by_item.get((project, it["id"]))
            if hit:
                if answered:
                    hit.update(reply=str(it["answer"]), replyAt=reply_at or hit.get("replyAt"))
                continue
            link = next((str(x) for x in (it.get("links") or []) if "#" in str(x) or str(x).endswith(".md")), None)
            about = _rpl_doc_about(link) if link else None
            n += 1
            out.append({"key": "x%d" % n, "kind": "ask" if about else "question",
                        "at": times.get((L["path"], it["id"], "asked")) or str(it.get("created") or ""),
                        "yours": str(it.get("text") or ""), "project": project, "id": it["id"], "match": it["id"],
                        "about": about or _rpl_item_about(project, it["id"], led),
                        "reply": str(it["answer"]) if answered else None, "replyAt": reply_at if answered else None})
    for e in out:
        e.pop("match", None)
    with _RPL_LOCK:
        _rpl_cache.update(key=key, out=out)
    return out


def _rpl_seen_read():
    ap = os.path.join(BRAIN, REPLIES_SEEN_REL.replace("/", os.sep))
    try:
        with open(ap, "r", encoding="utf-8") as f:
            v = json.load(f)
        return v if isinstance(v, dict) else {}
    except (OSError, ValueError):
        return {}


def _rpl_now():
    return dt.datetime.now().strftime("%Y-%m-%d %H:%M")


def replies_page(summary=False):
    if COPY:
        return {"since": None, "waiting": [], "replies": [], "unanswered": [], "counts": {"waiting": 0, "replies": 0, "new": 0}, "copy": True} \
            if not summary else {"new": 0, "waiting": 0, "copy": True}
    rows = exchanges_all()
    seen = _rpl_seen_read()
    today = ledger.today()
    since = seen.get("since") or (today + " 00:00")
    last = seen.get("lastOpen") or since
    try:
        wait_cut = (dt.date.fromisoformat(today) - dt.timedelta(days=REPLIES_WAIT_DAYS)).isoformat()
    except ValueError:
        wait_cut = ""
    waiting = sorted([e for e in rows if not e.get("reply") and str(e.get("at") or "") >= wait_cut], key=lambda e: e.get("at") or "")
    old = sorted([e for e in rows if not e.get("reply") and str(e.get("at") or "") < wait_cut], key=lambda e: e.get("at") or "", reverse=True)
    done = sorted([e for e in rows if e.get("reply")], key=lambda e: (e.get("replyAt") or "", e.get("at") or ""), reverse=True)
    newer = lambda e, mark: len(str(e.get("replyAt") or "")) > 10 and str(e["replyAt"]) > mark
    if summary:
        return {"new": sum(1 for e in done if newer(e, last)), "waiting": len(waiting), "copy": False}
    out_done = [dict(e, new=newer(e, since)) for e in done]
    return {"since": since, "waiting": waiting, "replies": out_done, "unanswered": old, "copy": False,
            "counts": {"waiting": len(waiting), "replies": len(out_done), "new": sum(1 for e in out_done if e["new"])}}


def replies_seen():
    """Keep the visit: a new one when the last opening is more than ten minutes old, its since the previous opening."""
    if COPY:
        return 200, {"ok": True, "kept": False}
    now = _rpl_now()
    v = _rpl_seen_read()
    last = v.get("lastOpen")
    fresh = True
    if last:
        try:
            gap = (dt.datetime.strptime(now, "%Y-%m-%d %H:%M") - dt.datetime.strptime(last, "%Y-%m-%d %H:%M")).total_seconds()
            fresh = gap > 600
        except ValueError:
            fresh = True
    since = (last or (ledger.today() + " 00:00")) if fresh else (v.get("since") or last)
    rec = {"since": since, "lastOpen": now}
    ap = os.path.join(BRAIN, REPLIES_SEEN_REL.replace("/", os.sep))
    try:
        os.makedirs(os.path.dirname(ap), exist_ok=True)
        tmp = ap + ".tmp"
        with open(tmp, "w", encoding="utf-8") as f:
            json.dump(rec, f, indent=1)
        os.replace(tmp, ap)
    except OSError as e:
        return 500, {"error": "could not keep the visit: %s" % e}
    return 200, {"ok": True, "since": since}


def _get_api_exchanges(self, u, q, body):
    # GET /api/exchanges[?summary=1] -- the Replies page (0.128.0): what you wrote to Claude and what came back
    return self._send(200, replies_page(summary=(q.get("summary", [""])[0] == "1")))


def _post_api_exchanges_seen(self, u, q, body):
    # POST /api/exchanges/seen -- the Replies page opened: keep the visit (ten-minute rule), answer the since it marks by
    code, out = replies_seen()
    return self._send(code, out)


ROUTE_ROWS.extend([
    ('GET', "exact", ('/api/exchanges',), _get_api_exchanges),
    ('POST', "exact", ('/api/exchanges/seen',), _post_api_exchanges_seen),
])
