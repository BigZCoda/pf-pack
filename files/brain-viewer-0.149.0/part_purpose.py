# part_purpose.py -- loaded into serve.py's namespace by load_part (0.131.0). It adds its own routes to ROUTE_ROWS.
#
# ---- a project's purpose, asked for the moment the project is started (0.131.0, 2026-11-20) ----
# Ask for the project purpose at creation time.
#   the purpose is a facet of the project (anatomy.json, type project), kept on its row in context/holon-registry.json
#   (`purpose`, `purposeSet`, `purposeBy`), the one place every project has; skills/mentee-project/project.py writes it,
#   from a chat or from here, so there is one write;
#   POST /api/projects/new {name, from?} starts a project through `project.py start` (from a task or a question: `from` is
#   "<holon>/<id>", and the item's words become the assignment); the page then asks what it is for;
#   POST /api/projects/purpose {project, text} writes it through `project.py purpose`, with no session needed, and logs one
#   line that the outbox reads, so the purpose rides the next answers batch as `- purpose · <id> · HH:MM · "<words>" ·
#   <its folder>`. The session that takes the batch runs the purpose step's prompt on it (CLAUDE.md section 5B step 6, and
#   skills/mentee-project/mentee-project-skill.md, "A purpose written in the viewer");
#   GET /api/projects and GET /api/thread carry it (`purpose` on each project; on a thread, its project's).
# Skipping the ask writes nothing: the project stands, its purpose reads as missing, and its purpose step stays open on its
# ledger, so it reaches Today. A team copy starts nothing and writes no purpose: both are the owner's.

PURPOSE_SCRIPT = os.path.join(CODE, "skills", "mentee-project", "project.py")
PURPOSE_MAX = 2000
PURPOSE_NAME_MAX = 120
PURPOSE_STEP_KEY = "mentee-project:%s:purpose"
_PURPOSE_LINE = re.compile(r"^\[(\d{4}-\d{2}-\d{2} \d{2}:\d{2})\] \[brain-viewer\] MODIFIED -- context/holon-registry\.json#([a-z0-9][a-z0-9-]*) -- (purpose (?:written|changed) in the viewer.*)$")
_PURPOSE_STATUS = re.compile(r"purpose_status:\s*\**\s*(PASS|ITERATE)", re.I)


def purpose_run(args):
    """project.py, run on this brain -> (ok, stdout, the reason it refused in its own words)."""
    try:
        r = subprocess.run([sys.executable, PURPOSE_SCRIPT] + args, cwd=BRAIN, capture_output=True, text=True,
                           encoding="utf-8", errors="replace", timeout=120,
                           env=dict(os.environ, BRAIN_ROOT=BRAIN, PYTHONIOENCODING="utf-8"))
    except Exception as e:                                         # noqa: BLE001
        return False, "", "project.py could not run: %s" % e
    err = (r.stderr or "").strip().splitlines()
    why = re.sub(r"^project\.py:\s*", "", err[-1]) if err else (r.stdout or "").strip()[-200:]
    return r.returncode == 0, r.stdout or "", why


def purpose_check(h):
    """The purpose check Claude wrote for this project (<its folder>/<id>-purpose.md): {file, status, mtime} or None."""
    path = str(h.get("path") or "").replace("\\", "/")
    if not path.endswith("/"):
        return None
    rel = "%s%s-purpose.md" % (path, h.get("id"))
    ap = os.path.join(BRAIN, rel.replace("/", os.sep))
    if not os.path.isfile(ap):
        return None
    status = None
    try:
        with open(ap, "r", encoding="utf-8-sig") as f:
            m = _PURPOSE_STATUS.search(f.read(60000))
        status = m.group(1).upper() if m else None
    except OSError:
        pass
    return {"file": rel, "status": status, "mtime": dt.datetime.fromtimestamp(os.path.getmtime(ap)).strftime("%Y-%m-%d")}


def purpose_payload(h, items=None):
    """The purpose facet as the pages read it: {text, set, by, from, check, step}. `step` is the purpose step on the
    project's own ledger, where it has one (started with the mentee-project skill): {id, mark, owner}."""
    text = " ".join(str(h.get("purpose") or "").split()) or None
    out = {"text": text, "set": h.get("purposeSet") if text else None, "by": h.get("purposeBy") if text else None,
           "from": h.get("from") or None, "check": purpose_check(h), "step": None}
    if items:
        key = PURPOSE_STEP_KEY % h.get("id")
        st = next((i for i in items if i.get("key") == key), None)
        if st:
            out["step"] = {"id": st["id"], "mark": st["mark"], "owner": st.get("owner")}
    return out


def purpose_sig(reg):
    """What the cached /api/projects answer also depends on: each project's purpose-check file."""
    out = []
    for h in reg.get("holons", []):
        c = purpose_check(h) if h.get("tasks") else None
        if c:
            try:
                st = os.stat(os.path.join(BRAIN, c["file"].replace("/", os.sep)))
                out.append((c["file"], st.st_mtime_ns, st.st_size))
            except OSError:
                pass
    return out


def purpose_for_subject(rel):
    """The purpose of the project a thread sits in: the registered project with a list whose folder is the longest prefix
    of the subject file's path (the rule tasks.py route uses), as {project, name, href, ...purpose}, or None."""
    rel = norm(rel)
    best, best_len = None, -1
    for h in registry().get("holons", []):
        hp = str(h.get("path") or "").replace("\\", "/").strip("/")
        if not h.get("tasks") or not hp:
            continue
        if rel.startswith(hp + "/") and len(hp) > best_len:
            best, best_len = h, len(hp)
    if not best:
        return None
    out = purpose_payload(best)
    out.update(project=best["id"], name=best.get("name") or best["id"], href="/projects?id=" + urllib.parse.quote(best["id"]))
    return out


def projects_new(data):
    """POST /api/projects/new {name, from?} -> (code, body). One project through project.py start."""
    if PROPOSE:
        return 403, {"error": "a team copy does not start projects; the owner's brain does"}
    name = re.sub(r"\s+", " ", str((data or {}).get("name") or "")).strip()[:PURPOSE_NAME_MAX]
    if not re.search(r"[A-Za-z0-9]", name):
        return 400, {"error": "a name is needed: what the project is, in a few words"}
    args = ["start", "--name", name]
    src = str((data or {}).get("from") or "").strip()
    if src:
        if not re.match(r"^[a-z0-9][a-z0-9-]*/[TQ]-\d{4}$", src):
            return 400, {"error": "the item it starts from is <list>/<id>"}
        args += ["--from", src]
    ok, out, why = purpose_run(args)
    if not ok:
        return 400, {"error": why or "the project could not be started"}
    m = re.search(r"^slug: (\S+)\s*$", out, re.M)
    if not m:
        return 500, {"error": "project.py started something but did not say its name"}
    slug = m.group(1)
    _PROJECTS_CACHE["key"] = None
    return 200, {"ok": True, "project": slug, "name": name, "href": "/projects?id=" + urllib.parse.quote(slug), "from": src or None}


def projects_purpose(data):
    """POST /api/projects/purpose {project, text} -> (code, body). The purpose through project.py purpose, then one log line
    the outbox reads, so it reaches the session with the next batch."""
    if PROPOSE:
        return 403, {"error": "a team copy does not write a project's purpose; the owner's brain does"}
    pid = str((data or {}).get("project") or "").strip()
    text = " ".join(str((data or {}).get("text") or "").split())[:PURPOSE_MAX]
    h = next((x for x in registry().get("holons", []) if x.get("id") == pid), None)
    if not h or not h.get("tasks"):
        return 404, {"error": "no project called %s" % (pid or "that")}
    if not text:
        return 400, {"error": "say what it is for, in any words; a rough sentence is enough"}
    changed = bool(str(h.get("purpose") or "").strip())
    ok, out, why = purpose_run(["purpose", pid, "--text", text, "--by", OWNER])
    if not ok:
        return 400, {"error": why or "the purpose could not be kept"}
    logged = log_line("context/holon-registry.json#%s -- purpose %s in the viewer for the project %s"
                      % (pid, "changed" if changed else "written", h.get("name") or pid))
    _PROJECTS_CACHE["key"] = None
    h2 = next((x for x in registry().get("holons", []) if x.get("id") == pid), h)
    return 200, {"ok": True, "project": pid, "purpose": purpose_payload(h2), "log": logged,
                 "said": [l for l in out.splitlines() if l.strip()]}


# ---- the outbox: a purpose written here rides the next answers batch (answers_read and answers_batch_lines call these) ----
def purpose_batch_row(pid, when, n):
    """A purpose as answers_read() carries it: the words as the registry holds them now (the last one written, if it was
    changed twice before a send), or None when the project is gone or holds none."""
    h = next((x for x in registry().get("holons", []) if x.get("id") == pid), None)
    text = " ".join(str((h or {}).get("purpose") or "").split())
    if not h or not text:
        return None
    return {"project": "purpose", "id": pid, "kind": "purpose", "when": when, "action": "purpose", "text": text.replace('"', "'"),
            "name": h.get("name") or pid, "ledger": str(h.get("path") or h.get("tasks") or ""), "presses": 1, "_n": n}


def purpose_batch_line(r, when):
    """`- purpose · <project id> · HH:MM · "<the purpose in full>" · <its folder>`"""
    return '- purpose · %s · %s · "%s" · %s' % (r["id"], when, r["text"], r["ledger"])


def _post_api_projects_new(self, u, q, body):
    # POST /api/projects/new -- a project started from the Projects page or from a task or question (0.131.0)
    try:
        data = json.loads(body or "{}")
    except ValueError:
        return self._send(400, {"error": "the request was not JSON"})
    code, out = projects_new(data)
    return self._send(code, out)


def _post_api_projects_purpose(self, u, q, body):
    # POST /api/projects/purpose -- what a project is for, saved at once (0.131.0)
    try:
        data = json.loads(body or "{}")
    except ValueError:
        return self._send(400, {"error": "the request was not JSON"})
    code, out = projects_purpose(data)
    return self._send(code, out)


def _get_api_projects_new(self, u, q, body):
    # GET /api/projects/new -- whether this server starts projects and keeps purposes. The pages draw their new presses
    # only on a yes, so a page file read from disk by a viewer started before 0.131.0 shows no press that would fail.
    return self._send(200, {"starts": not PROPOSE, "purpose": not PROPOSE})


ROUTE_ROWS.extend([
    ('GET', "exact", ('/api/projects/new',), _get_api_projects_new),
    ('POST', "exact", ('/api/projects/new',), _post_api_projects_new),
    ('POST', "exact", ('/api/projects/purpose',), _post_api_projects_purpose),
])
