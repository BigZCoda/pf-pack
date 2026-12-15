# part_readerhome.py -- loaded into serve.py's namespace by load_part (0.127.8). It adds its own routes to ROUTE_ROWS.
#
# ---- the Reader's home (0.127.8, the owner's 11/16 ask) ----
# The menu's reader press used to land on one fixed document. /reader with no path now opens a home: the documents the
# person is most likely to want next, each row one press that opens it in the Reader. This file is the server half: one
# read for the whole home, made after the page paints, and the one small write that keeps what was opened.
#
# GET /api/readerhome -> {recent, review, marks, written, own, copy}
#   recent    Continue reading: the documents last opened in the Reader or the side panel, newest first, each with the
#             section it was opened at when known. Kept in viewer/reader-recent.json (RH_RECENT_REL), the user layer, so it
#             follows the person to another computer the brain syncs to; the page also keeps the same list in the
#             browser (with the section last looked at), merged with this one, and a team copy keeps it in the browser only.
#   review    Waiting for your review: documents linked from open tasks and questions,
#             including links in unfinished steps. One
#             group per item, with the thread the item belongs to (a subject file it links, else the most specific thread
#             that gathers it: work_thread's rule, worked out once for every item and kept while nothing it reads changes).
#   marks     Your notes and questions: the documents carrying a passage note or an open passage question or task (read
#             through part_marks.py's own functions), or an open question whose link names one of their sections (the
#             section asks GET /api/docasks answers per document), each with its counts.
#   written   Written for you lately: the documents linked on the items of the From Claude page (findings_api(), that
#             page's own read), newest file first, with the total for the press to that page.
#   own       The brain's own pages: the guide's pages, the manual, What's new and the document the menu used to open;
#             only the rows whose file exists (the manual is a page of the viewer, always there).
# POST /api/readerhome/seen {path, section?, sectionTitle?} keeps one open: at most once per document open, never in a team
# copy (it answers {ok: true, kept: false} there and the page keeps its own list), a document the Reader can read only.

RH_RECENT_REL = USER_REL + "/reader-recent.json"
RH_RECENT_KEEP = 30           # what the file keeps
RH_RECENT_SHOW = 8            # what the home shows
RH_WRITTEN_SHOW = 6
RH_GUIDE_REL = "skills/brain-viewer/guide"
RH_GUIDE_ORDER = ("brain-guide-start-here.md", "brain-guide-what-it-can-do.md", "brain-guide-a-day.md", "brain-guide-part-by-part.md")
RH_LANDING_REL = "brain-viewer-holon/brain-viewer-build-doc.md"   # what /reader opened before 0.127.8
_RH_LOCK = threading.Lock()
_RH_THREADS = {"sig": None, "map": {}}
_RH_MD_LINK = re.compile(r"\[([^\[\]]+)\]\(([^)\s]+)\)")
_RH_WIKI = re.compile(r"\[\[([^\]|]+)(?:\|[^\]]*)?\]\]")


def _rh_doc(rel):
    """A brain document the Reader opens -> its absolute path, else None (a key file, archive, not markdown, not there)."""
    rel = norm(rel or "")
    if not rel or not rel.lower().endswith(".md"):
        return None
    ap = read_abs(rel)
    return ap if ap and os.path.isfile(ap) else None


def _rh_title(rel):
    ap = _rh_doc(rel)
    leaf = os.path.basename(rel or "")[:-3] if (rel or "").lower().endswith(".md") else os.path.basename(rel or "")
    return _file_title(ap, leaf) if ap else leaf


def _rh_mtime(rel):
    ap = _rh_doc(rel)
    try:
        return dt.datetime.fromtimestamp(os.path.getmtime(ap)).isoformat(timespec="minutes") if ap else ""
    except OSError:
        return ""


def _rh_link(raw):
    """One link as stored on an item -> (document path, fragment), or None when it is not a brain document that exists.
    A [[wikilink|label]] is unwrapped and a bare leaf resolved when it is unique, the way the section asks read a link."""
    t = str(raw or "").strip()
    m = re.match(r"^\[\[(.+?)\]\]$", t)
    if m:
        t = m.group(1).split("|")[0].strip()
    path, _, frag = t.partition("#")
    path = path.strip()
    if path.startswith("./"):
        path = path[2:]
    if not path or path.startswith(("/", "http://", "https://")):
        return None
    if "/" not in path:
        cands = resolve_map().get(path) or resolve_map().get(path + ".md") or []
        path = cands[0] if len(cands) == 1 else path
    rel = norm(path)
    return (rel, frag.strip()) if rel and _rh_doc(rel) else None


def _rh_step_links(it):
    """The places named in the words of an item's steps not yet ticked: a markdown link or a wikilink (BV's stepPlace)."""
    out = []
    for st in it.get("steps") or []:
        if not isinstance(st, dict) or st.get("done"):
            continue
        t = str(st.get("text") or "")
        out += [m.group(2) for m in _RH_MD_LINK.finditer(t)] + [m.group(1) for m in _RH_WIKI.finditer(t)]
    return out


# ---- reading the list of opens ----
def _rh_recent_path():
    return os.path.join(BRAIN, RH_RECENT_REL.replace("/", os.sep))


def _rh_recent_read():
    try:
        with open(_rh_recent_path(), "r", encoding="utf-8") as f:
            rows = json.load(f).get("recent") or []
    except (OSError, ValueError, AttributeError):
        return []
    return [r for r in rows if isinstance(r, dict) and r.get("path")]


def readerhome_seen(path, section="", title=""):
    """Keep one open at the head of the list -> (code, body)."""
    rel = norm(str(path or ""))
    if not rel or not _rh_doc(rel):
        return 400, {"error": "only a brain document that exists is kept as opened"}
    if COPY:
        return 200, {"ok": True, "kept": False, "why": "a team copy keeps what you opened in this browser only"}
    row = {"path": rel, "section": str(section or "")[:160], "sectionTitle": " ".join(str(title or "").split())[:160],
           "at": dt.datetime.now().isoformat(timespec="seconds")}
    with _RH_LOCK:
        rows = [r for r in _rh_recent_read() if r.get("path") != rel]
        rows = [row] + rows[:RH_RECENT_KEEP - 1]
        try:
            os.makedirs(os.path.dirname(_rh_recent_path()), exist_ok=True)
            tmp = _rh_recent_path() + ".tmp"
            with open(tmp, "w", encoding="utf-8") as f:
                json.dump({"recent": rows}, f, indent=1)
            os.replace(tmp, _rh_recent_path())
        except OSError as e:
            return 500, {"error": "could not keep it: %s" % e}
    return 200, {"ok": True, "kept": True, "path": rel}


# ---- the thread each item belongs to, worked out once for every item ----
def _rh_thread_map(items):
    """{(project, id): subject rel}: work_thread's rule (a subject file the item links, else the most specific thread that
    gathers it) applied to every item at once, one gather per thread, kept while nothing /api/threads reads has changed."""
    sig = _threads_sig(None)
    if _RH_THREADS["sig"] == sig:
        return _RH_THREADS["map"]
    out = {}
    try:
        idx = subject_index()
        depth = {}
        for row in idx.values():
            n, cur, seen = 0, row["parent"], set()
            while cur and cur not in seen and cur in idx:
                seen.add(cur)
                n, cur = n + 1, idx[cur]["parent"]
            depth[row["rel"]] = n
    except Exception:                                              # noqa: BLE001
        depth = {}
    for it in items:                                               # a subject file an item links takes it first
        for l in it.get("links") or []:
            p = norm(str(l).strip().strip("[]").split("|")[0].split("#")[0])
            if p and is_subject_rel(p):
                out.setdefault((it["project"], it["id"]), p)
                break
    for rel in sorted(thread_files(), key=lambda r: -depth.get(r, 0)):
        try:
            rows, held = thread_gather(thread_subject(rel), items)
        except Exception:                                          # noqa: BLE001
            continue
        for r in rows + held:
            out.setdefault((r["project"], r["id"]), rel)
    _RH_THREADS.update(sig=sig, map=out)
    return out


def _rh_review():
    groups = []
    for it in open_for_owner():
        if it["kind"] == "question" and (it.get("to") or OWNER) != OWNER:
            continue                                               # a question the owner put to someone else waits on them
        docs, seen = [], set()
        for raw in list(it.get("links") or []) + _rh_step_links(it):
            hit = _rh_link(raw)
            if not hit or hit[0] in seen:
                continue
            seen.add(hit[0])
            docs.append({"path": hit[0], "frag": hit[1], "title": _rh_title(hit[0])})
        if docs:
            groups.append({"item": {k: it.get(k) for k in ("id", "project", "projectName", "kind", "text", "due", "created", "owner", "to", "holdsUp")},
                           "docs": docs})
    if groups:
        try:
            tmap = _rh_thread_map(thread_ledgers())
        except Exception:                                          # noqa: BLE001
            tmap = {}
        names = {}
        for g in groups:
            sub = tmap.get((g["item"]["project"], g["item"]["id"]))
            if sub and sub not in names:
                try:
                    names[sub] = thread_subject(sub)["name"]
                except Exception:                                  # noqa: BLE001
                    names[sub] = os.path.basename(sub)[:-3]
            g["thread"] = {"subject": sub, "name": names.get(sub, "")} if sub else None
        # the items picked for the top of Today lead the section, in the pick's own order (the page orders the rest by due date)
        try:
            pk = today_pick_api()
            picks = [(p.get("holon"), p.get("id")) for p in (pk.get("items") or [])] if pk.get("current") else []
        except Exception:                                          # noqa: BLE001
            picks = []
        for g in groups:
            key = (g["item"]["project"], g["item"]["id"])
            g["picked"] = picks.index(key) if key in picks else None
    return groups


def _rh_marks():
    """Every document with a passage mark (part_marks.py's reads) or an open question on one of its sections."""
    docs = {}
    def bump(path, key):
        d = docs.setdefault(path, {"path": path, "notes": 0, "questions": 0, "tasks": 0})
        d[key] += 1
    with _MARKS_LOCK:
        off = _marks_off()
        for h in registry().get("holons", []):
            if h.get("tasks"):
                for r in _marks_ledger_rows(h):
                    if r["open"]:
                        bump(r["doc"], "questions" if r["kind"] == "question" else "tasks")
        nd = os.path.join(BRAIN, CAPTURE_REL.replace("/", os.sep))
        try:
            ents = [e for e in os.scandir(nd) if e.is_file() and e.name.lower().endswith(".md") and e.name.lower() != "readme.md"]
        except OSError:
            ents = []
        for e in ents:
            r = _marks_note_row(e.path, CAPTURE_REL + "/" + e.name)
            if r and r["note"] not in off:
                bump(r["doc"], "notes")
    # the section asks: an open question whose link names a section of a document (a passage link is counted above)
    for it in thread_ledgers():
        if it["kind"] != "question" or it["mark"] != "?":
            continue
        for raw in it.get("links") or []:
            hit = _rh_link(raw)
            if hit and hit[1] and "~text=" not in hit[1]:
                bump(hit[0], "questions")
                break
    out = []
    for d in docs.values():
        if _rh_doc(d["path"]):
            d["title"] = _rh_title(d["path"])
            d["at"] = _rh_mtime(d["path"])
            out.append(d)
    out.sort(key=lambda d: (-(d["questions"] + d["tasks"]), -d["notes"], d["title"].lower()))
    return out


def _rh_written():
    """The documents on the From Claude page's items (findings_api), newest file first."""
    seen, rows = set(), []
    try:
        items = findings_api().get("items") or []
    except Exception:                                              # noqa: BLE001
        items = []
    # documents only: an item also links the brain's own machinery (the log, a ledger, the answers inbox, a status file),
    # which changes every hour and is not something written for the owner to read
    try:
        ledgers = {h["tasks"] for h in registry().get("holons", []) if h.get("tasks")}
    except Exception:                                              # noqa: BLE001
        ledgers = set()
    own = {o.get("path") for o in _rh_own()}
    for it in items:
        for raw in it.get("links") or []:
            hit = _rh_link(raw)
            if not hit or hit[0] in seen:
                continue
            seen.add(hit[0])
            if hit[0].startswith(INPROG_SKIP_PREFIX) or hit[0] in ledgers or hit[0] in own or hit[0].endswith("-tasks.md"):
                continue
            if hit[0].startswith(CAPTURE_REL + "/"):               # the owner's own notepad notes are his words, not written for him
                continue
            rows.append({"path": hit[0], "title": _rh_title(hit[0]), "at": _rh_mtime(hit[0])})
    rows.sort(key=lambda r: r["at"], reverse=True)
    return {"items": rows[:RH_WRITTEN_SHOW], "total": len(rows)}


def _rh_own():
    out = []
    gd = os.path.join(BRAIN, RH_GUIDE_REL.replace("/", os.sep))
    try:
        names = [n for n in os.listdir(gd) if n.lower().endswith(".md") and n.lower() != "readme.md"]
    except OSError:
        names = []
    names.sort(key=lambda n: (RH_GUIDE_ORDER.index(n) if n in RH_GUIDE_ORDER else len(RH_GUIDE_ORDER), n))
    for n in names:
        rel = RH_GUIDE_REL + "/" + n
        if _rh_doc(rel):
            out.append({"kind": "guide", "path": rel, "title": _rh_title(rel)})
    out.append({"kind": "manual", "href": "/manual", "title": "The manual"})
    wn = whats_new_state().get("path") or (WHATS_NEW_REL if _rh_doc(WHATS_NEW_REL) else None)
    if wn and _rh_doc(wn):
        out.append({"kind": "whatsnew", "path": wn, "title": "What's new"})
    return out


def readerhome_api(landing="", paths=()):
    """`paths` are the documents the browser's own list holds: each that exists comes back in `titles`, so the page draws
    its rows by their names and drops a document that is gone."""
    titles = {}
    for p in list(paths)[:RH_RECENT_KEEP]:
        rel = norm(p)
        if rel and _rh_doc(rel):
            titles[rel] = _rh_title(rel)
    recent = []
    for r in _rh_recent_read():
        if _rh_doc(r["path"]):
            recent.append(dict(r, title=_rh_title(r["path"])))
        if len(recent) >= RH_RECENT_SHOW:
            break
    own = _rh_own()
    land = norm(landing or "") or RH_LANDING_REL
    if _rh_doc(land) and not any(o.get("path") == land for o in own):
        own.append({"kind": "landing", "path": land, "title": _rh_title(land)})
    return {"_servedAt": dt.datetime.now().isoformat(timespec="seconds"), "copy": COPY, "recent": recent, "titles": titles,
            "review": _rh_review(), "marks": _rh_marks(), "written": _rh_written(), "own": own}


def _get_api_readerhome(self, u, q, body):
    # GET /api/readerhome[?landing=<path>][&paths=<doc>,<doc>...]
    # the Reader's home (0.127.8): continue reading, waiting for your review, your notes and questions, written for you
    # lately, the brain's own pages; read after the page paints
    paths = [p for p in (q.get("paths", [""])[0] or "").split(",") if p.strip()]
    return self._send(200, readerhome_api(q.get("landing", [""])[0], paths))


def _post_api_readerhome_seen(self, u, q, body):
    # POST /api/readerhome/seen {"path": "<doc>", "section"?: "<slug>", "sectionTitle"?: "<words>"}
    # one document opened in the Reader or the side panel, kept at the head of Continue reading (0.127.8)
    try:
        data = json.loads(body or "{}")
    except ValueError:
        return self._send(400, {"error": "the body is JSON: {path, section?, sectionTitle?}"})
    code, out = readerhome_seen(data.get("path"), data.get("section"), data.get("sectionTitle"))
    return self._send(code, out)


ROUTE_ROWS.extend([
    ('GET', "exact", ('/api/readerhome',), _get_api_readerhome),
    ('POST', "exact", ('/api/readerhome/seen',), _post_api_readerhome_seen),
])
