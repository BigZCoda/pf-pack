# part_meaning.py -- loaded into serve.py's namespace by load_part (0.128.8). It adds GET /api/search/meaning.
#
# ---- By meaning: the Search page's second set of results (0.128.8, 2026-11-17, brain-viewer T-0491) ----
# The owner, 11/16, asked for a search of "keywords, concepts or whatever, in a smart and adept way", and on 11/17 that it
# start by itself "once I stop typing". The search by words is part_search.py and answers in under a second. This is the
# other half: the brain's own meaning search (qmd, procedures/qmd-search.md, the one the agents use), which finds a file
# that says the same thing in other words.
#
# Why it was left out of the header box on 10/30, and what changed. Every question started qmd from nothing: WSL, node and
# the models loaded again each time, 17 seconds then, 8 to 23 on 11/17. Measured 11/17 on this computer, three questions:
#   one command per question, the question expanded, no reranking      14.9 to 20.3 s
#   one command per question, keywords and meaning, no reranking         7.0 to  8.9 s
#   kept running (this file), keywords and meaning, no reranking         11.5 s for the first question, then 2.5 s each
#   the same question again within MEANING_CACHE_TTL                      no wait: the answer is kept
# So the viewer starts `qmd mcp` (qmd's own server, which reads questions on its input and answers on its output) on the
# first question by meaning, keeps it while it is used, asks it for keywords and meaning without the reranking step, and
# keeps the last MEANING_CACHE answers. It is stopped after MEANING_IDLE quiet seconds, so it holds the graphics card's
# memory only while the page is in use; closing its input is how it is stopped (it shuts itself down), and it ends with the
# viewer the same way.
#
# What it may return: only a live file the search by words may read. Every path qmd sends goes through meaning_rel():
# inside this brain, no dot segment and no dot folder, none of SKIP_DIRS (archive/ among them), never a file in NEVER_READ
# (the key files, the sign-in files) or a *_key.txt, one of the search's own types, and there on the disk. qmd's own index
# leaves out archive/, the log and the key files too (its mask: every .md and the call transcripts); this is the second
# lock, so a change to that mask cannot put a key file on the page. A team copy has none: what it holds is the owner's.
#
# Only on the computer that has it: WSL with qmd in it (Windows), or qmd on the path (a Mac), and a qmd collection whose
# folder is this brain. Anything else answers {state: "off"} with a plain reason, and the page says so.
#
# GET /api/search/meaning?q=<words>&in=<the area's narrowing words>
#   -> {q, state: "ready", rows: [{kind, title, path, href, snippet, score}], ms, warm, cached, area}
#   -> {state: "off", why}            not set up here (no qmd, another brain, a team copy)
#   -> {state: "stale"}               a newer question came while this one waited; the page has already moved on
#   -> {state: "error", why}          qmd answered with an error, or did not answer within MEANING_TIMEOUT
#   -> {state: "skipped", why}        the area is not one meaning reads (tasks and questions, what you asked)
# Kinds: a thread's subject file is a thread (opens its page), a people card a person (opens People), any other file a
# file (opens beside the page). A list file is left out: its tasks and questions are found by their words.

MEANING_IDLE = 20 * 60            # seconds unused before the kept-running search is stopped
MEANING_TIMEOUT = 75              # seconds one question may take, the first one's model loading included
MEANING_LIMIT = 16                # files asked for; the page shows what the words did not already find
MEANING_CACHE = 50                # the last questions' answers kept
MEANING_CACHE_TTL = 30 * 60       # ... for this long (the index itself is refreshed each night and at rounds)
MEANING_INTENT = "finding something in the owner's own notes, plans, decisions, calls and documents"
_MEANING = {"proc": None, "lock": threading.Lock(), "io": threading.Lock(), "id": 0, "used": 0.0, "gen": 0,
            "root": None, "why": "", "checked": 0.0, "cache": collections.OrderedDict(), "err": []}


def meaning_command():
    """The command that runs qmd's server here, or None: WSL's qmd on Windows, qmd on the path elsewhere. A setting
    (`meaning_command`, a list) names another."""
    s = SETTINGS.get("meaning_command") if isinstance(SETTINGS, dict) else None
    if isinstance(s, list) and s and all(isinstance(x, str) for x in s):
        return s
    if os.name == "nt":
        return ["wsl.exe", "-e", "/usr/local/bin/qmd", "mcp"] if shutil.which("wsl.exe") or shutil.which("wsl") else None
    q = shutil.which("qmd")
    return [q, "mcp"] if q else None


def _meaning_brain_path():
    """This brain's folder as qmd sees it: /mnt/c/... inside WSL, the folder itself elsewhere."""
    b = os.path.abspath(BRAIN)
    if os.name == "nt" and re.match(r"^[A-Za-z]:\\", b):
        return ("/mnt/%s/%s" % (b[0].lower(), b[3:].replace("\\", "/"))).rstrip("/")
    return b.replace("\\", "/").rstrip("/")


def meaning_rel(path):
    """A path qmd sent, as a file of this brain the search may show, or None. qmd names a file as <collection>/<path>."""
    p = str(path or "").replace("\\", "/").strip()
    p = re.sub(r"^qmd://", "", p)
    root = _MEANING.get("root") or ""
    if root and p.startswith(root + "/"):
        p = p[len(root) + 1:]
    if not p or p.startswith("/") or re.match(r"^[A-Za-z]:", p):
        return None
    parts = p.split("/")
    if parts and parts[0] == _MEANING.get("collection"):
        parts = parts[1:]
    if not parts or any(s in ("", ".", "..") or s.startswith(".") or s in SKIP_DIRS for s in parts):
        return None
    leaf = parts[-1]
    if leaf in NEVER_READ or leaf.lower().endswith("_key.txt") or not leaf.lower().endswith(SEARCH_EXT):
        return None
    rel = "/".join(parts)
    ap = os.path.normpath(os.path.join(BRAIN, rel.replace("/", os.sep)))
    if not ap.startswith(os.path.normpath(BRAIN) + os.sep) or not os.path.isfile(ap):
        return None
    return rel


def _meaning_stop(why=""):
    p = _MEANING["proc"]
    _MEANING["proc"] = None
    if not p:
        return
    try:
        p.stdin.close()                       # qmd shuts itself down when its input closes
        p.wait(timeout=5)
    except Exception:                                              # noqa: BLE001
        try:
            p.kill()
        except Exception:                                          # noqa: BLE001
            pass


def _meaning_idle_watch(proc):
    """Stops the kept-running search after MEANING_IDLE quiet seconds; ends with the process it watches."""
    while _MEANING["proc"] is proc and proc.poll() is None:
        time.sleep(30)
        if _MEANING["proc"] is proc and time.time() - _MEANING["used"] > MEANING_IDLE:
            with _MEANING["io"]:
                if _MEANING["proc"] is proc:
                    _meaning_stop("quiet for %d minutes" % (MEANING_IDLE // 60))


def _meaning_rpc(method, params=None, note=False, timeout=MEANING_TIMEOUT):
    """One message to the kept-running search and, unless it is a note, its answer. Called with the io lock held."""
    p = _MEANING["proc"]
    msg = {"jsonrpc": "2.0", "method": method}
    if params is not None:
        msg["params"] = params
    if not note:
        _MEANING["id"] += 1
        msg["id"] = _MEANING["id"]
    p.stdin.write((json.dumps(msg) + "\n").encode("utf-8"))
    p.stdin.flush()
    if note:
        return None
    box = {}

    def read():
        while True:
            line = p.stdout.readline()
            if not line:
                box["eof"] = True
                return
            try:
                j = json.loads(line)
            except ValueError:
                continue
            if j.get("id") == msg["id"]:
                box["j"] = j
                return
    t = threading.Thread(target=read, daemon=True)
    t.start()
    t.join(timeout)
    if "j" in box:
        return box["j"]
    _meaning_stop("no answer")                # a search that does not answer is stopped, so the next question starts clean
    raise RuntimeError("the search by meaning stopped answering" if box.get("eof") else "the search by meaning took longer than %d seconds" % timeout)


def _meaning_start():
    """Starts qmd's server and checks it searches this brain. Returns None when ready, else why it is off."""
    cmd = meaning_command()
    if not cmd:
        return "Searching by meaning is not set up on this computer."
    try:
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
                             creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0) if os.name == "nt" else 0)
    except OSError:
        return "Searching by meaning is not set up on this computer."
    _MEANING["err"] = []
    threading.Thread(target=lambda: [_MEANING["err"].append(l) for l in p.stderr], daemon=True).start()   # never let it block
    _MEANING["proc"] = p
    try:
        _meaning_rpc("initialize", {"protocolVersion": "2024-11-05", "capabilities": {},
                                    "clientInfo": {"name": "brain-viewer", "version": VERSION}}, timeout=40)
        _meaning_rpc("notifications/initialized", note=True)
        st = _meaning_rpc("tools/call", {"name": "status", "arguments": {}}, timeout=40)
    except Exception:                                              # noqa: BLE001
        _meaning_stop("did not start")
        return "Searching by meaning is not set up on this computer."
    cols = ((st.get("result") or {}).get("structuredContent") or {}).get("collections") or []
    want = _meaning_brain_path().lower()
    col = next((c for c in cols if str(c.get("path") or "").rstrip("/").lower() == want), None)
    if not col:
        _meaning_stop("another brain")
        return "Searching by meaning is not set up for this brain."
    _MEANING.update(collection=col.get("name") or "", root=str(col.get("path") or "").rstrip("/"), used=time.time())
    threading.Thread(target=_meaning_idle_watch, args=(p,), name="meaning-idle", daemon=True).start()
    return None


def _meaning_snippet(s):
    """qmd's snippet as the lines of the file: its "@@ ..." line and the line numbers taken off."""
    out = []
    for line in str(s or "").replace("\r", "").split("\n"):
        line = re.sub(r"^\s*\d+:\s?", "", line)
        # 0.128.9: a transcript's time stamp ("[01:21:08]", "00:12:34") is the recorder's, not the words
        line = re.sub(r"^\s*\[?\d{1,2}:\d{2}(?::\d{2})?\]?\s*", "", line)
        if line.startswith("@@") or not line.strip():
            continue
        out.append(line.strip())
    return " ".join(out)[:SEARCH_SNIPPET + 60]


# 0.128.9 (the first look: two nonsense searches each got ten unrelated call files under "more your words missed"): the
# search by meaning always answers with its nearest files, and its scores are ranks (1, 1/2, 1/3 ...), so a floor on them
# says nothing. The floor is the question's own words instead: when none of its words (three letters or more, the
# question words and the small words left out) is written anywhere in the brain, nothing it finds is about the question,
# and the page shows nothing by meaning. Measured 11/17 on the vectors: nonsense sat at 0.36 to 0.40, real questions at
# 0.41 to 0.55, too close for a number to tell apart.
MEANING_SMALL = {"the", "and", "for", "with", "what", "why", "how", "who", "when", "where", "which", "was", "were", "are", "is",
                 "this", "that", "these", "those", "from", "into", "about", "does", "did", "can", "could", "would", "should",
                 "have", "has", "had", "not", "but", "you", "your", "our", "his", "her", "its", "they", "them", "there", "then"}
MEANING_MAX_CHARS = 300           # what is sent to the search by meaning: a 29,000-character paste made it give up after 82 s


def meaning_words_known(words):
    """Whether any of the question's own words is written somewhere in the brain (the words search's index)."""
    ws = [w for w in re.findall(r"[a-z][a-z'-]{2,}", str(words or "").lower()) if w not in MEANING_SMALL]
    if not ws:
        return True                                   # nothing to weigh: let the search by meaning answer
    try:
        idx = search_index()
    except Exception:                                              # noqa: BLE001
        return True
    keys = [w.encode("utf-8") for w in ws]
    for (_mt, _sz, blob, title) in idx.values():
        if blob is not None and any(k in blob for k in keys):
            return True
    return False


def _meaning_words(q):
    """The box's words for meaning: the narrowing words (in:, on:, file: ...) taken out, quotes and minus signs off."""
    p = search_parse(q)
    return " ".join(p["phrases"] + p["words"]).strip()


def _meaning_row(rel, hit, ledgers):
    """One file qmd found, as the row the page draws, or None for what is drawn elsewhere (a list's file)."""
    if rel in ledgers:
        return None
    lrel = rel.lower()
    snippet = _meaning_snippet(hit.get("snippet"))
    if is_subject_rel(rel):
        try:
            s = search_subject(rel)
        except Exception:                                          # noqa: BLE001
            return None
        return {"kind": "thread", "title": subject_short(s["name"]), "path": rel, "href": "/thread?subject=" + urllib.parse.quote(rel),
                "status": s["status"], "live": s["status"] not in ("settled", "dropped", "closed", "done"), "day": s["last"],
                "stands": snippet or s["stands"]}
    if lrel.startswith(PEOPLE_REL.lower() + "/") and lrel.count("/") == 1 and lrel.endswith(".md"):
        slug = rel.rsplit("/", 1)[-1][:-3]
        return {"kind": "person", "title": card_display_name(slug) or slug.replace("-", " "), "path": rel,
                "href": "/people?open=" + urllib.parse.quote(slug), "stands": snippet}
    idx = _SEARCH_IDX["files"] if _SEARCH_IDX["brain"] == BRAIN else {}
    title = (idx.get(rel) or (0, 0, None, ""))[3] or str(hit.get("title") or "")
    mt = (idx.get(rel) or (None,))[0]
    if lrel.endswith((".json", ".canvas")):
        snippet = ""                                    # 0.128.9: a data file's line is its machinery, not words
    # 0.128.9 (the first look, principle 7): the file as every page names it (search_face: its own title, a call file by
    # its call, a session's code taken out), rather than the raw import filename from the index.
    return {"kind": "doc", "title": search_face(rel, title), "path": rel, "snippet": snippet,
            "mtime": _search_mtime_day(mt) if mt else "", "record": _search_record(lrel)}


def _meaning_keep(row, p):
    """Whether a row is inside the area the box's narrowing words name (the same narrowing the words search applies)."""
    rel, lrel = row["path"], row["path"].lower()
    kinds = _search_kinds(p)
    if row["kind"] == "thread" and "thread" not in kinds:
        return False
    if row["kind"] == "person" and "person" not in kinds:
        return False
    if row["kind"] == "doc" and "doc" not in kinds:
        return False
    ins = [f["value"].strip("/") for f in p["filters"] if f["key"] == "in" and not f.get("neg")]
    outs = [f["value"].strip("/") for f in p["filters"] if f["key"] == "in" and f.get("neg")]
    if (ins or outs) and not search_doc_in(lrel, ins, outs):
        return False
    for f in p["filters"]:
        if f["key"] == "on" and not f.get("neg"):
            reach = search_on(f["value"])
            if rel not in reach["files"] and rel not in reach["threads"] and not (row["kind"] == "person" and rel.rsplit("/", 1)[-1][:-3] in reach["people"]):
                return False
    return True


def meaning_api(q, area=""):
    t0 = time.time()
    words = _meaning_words(q)
    if COPY:
        return {"state": "off", "why": "Searching by meaning stays in the brain it was set up in."}
    if len(words) < 2:
        return {"state": "skipped", "why": "Type at least two letters."}
    if len(words) > MEANING_MAX_CHARS:                # 0.128.9: a long paste is cut at a word, not sent whole
        words = words[:MEANING_MAX_CHARS].rsplit(" ", 1)[0] or words[:MEANING_MAX_CHARS]
    p = search_parse(area or "")
    kinds = _search_kinds(p)
    if not kinds & {"thread", "person", "doc"}:
        return {"state": "skipped", "why": "By meaning reads your files, threads and cards."}
    key = (words.lower(), (area or "").strip().lower())
    hit = _MEANING["cache"].get(key)
    if hit and time.time() - hit[0] < MEANING_CACHE_TTL:
        _MEANING["cache"].move_to_end(key)
        return dict(hit[1], cached=True, ms=int((time.time() - t0) * 1000))
    if not meaning_words_known(words):                # 0.128.9: the floor (above meaning_words_known)
        return {"q": q, "words": words, "area": area, "state": "ready", "rows": [], "floor": True, "warm": False,
                "ms": int((time.time() - t0) * 1000), "cached": False}
    _MEANING["gen"] += 1
    mine = _MEANING["gen"]
    with _MEANING["io"]:
        if mine != _MEANING["gen"]:
            return {"state": "stale"}             # a newer question waits behind this one: it is the one worth asking
        warm = bool(_MEANING["proc"] and _MEANING["proc"].poll() is None)
        if not warm:
            if _MEANING["why"] and time.time() - _MEANING["checked"] < 300:
                return {"state": "off", "why": _MEANING["why"]}
            why = _meaning_start()
            _MEANING.update(why=why or "", checked=time.time())
            if why:
                return {"state": "off", "why": why}
        _MEANING["used"] = time.time()
        lex = re.sub(r"[^\w\s'-]", " ", words).strip()
        searches = ([{"type": "lex", "query": lex}] if lex else []) + [{"type": "vec", "query": words}]
        try:
            j = _meaning_rpc("tools/call", {"name": "query", "arguments": {
                "searches": searches, "rerank": False, "limit": MEANING_LIMIT, "intent": MEANING_INTENT,
                "collections": [_MEANING["collection"]] if _MEANING.get("collection") else []}})
        except Exception as e:                                     # noqa: BLE001
            return {"state": "error", "why": str(e)}
        _MEANING["used"] = time.time()
    res = j.get("result") or {}
    if j.get("error") or res.get("isError"):
        why = (j.get("error") or {}).get("message") or " ".join(c.get("text", "") for c in res.get("content") or [])[:300]
        return {"state": "error", "why": why or "the search by meaning answered with an error"}
    ledgers = {norm(h["tasks"]) for h in registry().get("holons", []) if h.get("tasks")}
    rows, seen = [], set()
    for h in (res.get("structuredContent") or {}).get("results") or []:
        rel = meaning_rel(h.get("file"))
        if not rel or rel in seen:
            continue
        seen.add(rel)
        row = _meaning_row(rel, h, ledgers)
        if not row or not _meaning_keep(row, p):
            continue
        row["score"] = round(float(h.get("score") or 0), 3)
        rows.append(row)
    rows.sort(key=lambda r: (bool(r.get("record")), -r["score"]))   # the brain's own records after what the owner made
    out = {"q": q, "words": words, "area": area, "state": "ready", "rows": rows, "warm": warm,
           "ms": int((time.time() - t0) * 1000)}
    _MEANING["cache"][key] = (time.time(), out)
    while len(_MEANING["cache"]) > MEANING_CACHE:
        _MEANING["cache"].popitem(last=False)
    return dict(out, cached=False)


def _get_api_search_meaning(self, u, q, body):
    # GET /api/search/meaning?q=&in= -- the Search page's second set of results, by meaning (0.128.8, part_meaning.py)
    one = lambda k: (q.get(k) or [""])[0]
    try:
        return self._send(200, meaning_api(one("q"), one("in")))
    except Exception as e:                                         # noqa: BLE001
        return self._send(200, {"state": "error", "why": "%s: %s" % (type(e).__name__, e)})


ROUTE_ROWS.extend([
    ('GET', "exact", ('/api/search/meaning',), _get_api_search_meaning),
])
