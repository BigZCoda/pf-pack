# part_stoke.py -- loaded into serve.py's namespace by load_part (0.140.0). It adds its own routes to ROUTE_ROWS.
#
# ---- the live box of a call (0.140.0, 2026-12-02, brain-central T-0504) ----
# The live box adds suggestions during the call alongside questions prepared in advance.
# A Claude session following the call (skills/call-stoke/call-stoke-skill.md) writes what it hears worth his attention
# into context/live-calls/live-call-<date>-<prep key>.json through skills/call-stoke/live.py; this part only reads it:
#   GET /api/call/live?prep=<prep path>   the call's live file: {exists, file, state, fresh, quiet, replay, holder,
#                                         startedAt, beatAt, endedAt, sides, items} ({exists: false} when nobody followed it)
#   GET /api/calls/live                   the calls followed right now, for Today: {calls: [{prep, title, call, href, fresh,
#                                         quiet, replay, beatAt, count, items (the newest six)}]}
# "fresh" is a follower that beat in the last three minutes; a live file whose follower has not beat for three minutes is
# "quiet" (the page says so), and one silent for STOKE_STALE_MIN minutes is no longer offered on Today. Read-only: the
# follower is the one writer, so the page never races it.

STOKE_LIVE_REL = "context/live-calls"
STOKE_FRESH_S = 180
STOKE_STALE_MIN = 30
STOKE_TYPES = ("stoke", "question", "follow-up", "flag")
# ---- a rating on each item (0.143.4, 2026-12-04 evening, brain-viewer T-0531) ----
# The live file has one writer, so each rating is kept beside
# it in the viewer's own folder, viewer/live-ratings.json: {files: {<live file>: {<item id>: {rating, at, type, text,
# call}}}}. Every view of a live file carries its ratings; the follower reads them all before a call (live.py ratings), so
# what he marks useful or not useful teaches it what earns his attention.
#   POST /api/call/live/rate {file, id, rating: "useful" | "not useful" | null}  -> {ok, ratings: {<item id>: {...}}}
LIVE_RATINGS_REL = USER_REL + "/live-ratings.json"
LIVE_RATING_WORDS = ("useful", "not useful")


def live_ratings_for(rel):
    j = _json_read(os.path.join(BRAIN, LIVE_RATINGS_REL.replace("/", os.sep))) or {}
    return dict((j.get("files") or {}).get(rel) or {})


def live_rate(data):
    """POST /api/call/live/rate -- (code, body)."""
    if COPY:
        return 403, {"error": "a team copy keeps no ratings of the owner's calls"}
    rel = norm(str((data or {}).get("file") or ""))
    iid = str((data or {}).get("id") or "").strip()
    rating = (data or {}).get("rating")
    if not rel or ".." in rel or not rel.startswith(STOKE_LIVE_REL + "/live-call-") or not rel.endswith(".json"):
        return 400, {"error": "name a call's live file"}
    if rating is not None and rating not in LIVE_RATING_WORDS:
        return 400, {"error": "a rating is useful or not useful, or null to take it back"}
    d = stoke_read(os.path.join(BRAIN, rel.replace("/", os.sep)))
    if not d:
        return 404, {"error": "%s is not in this brain" % rel}
    item = next((i for i in (d.get("items") or []) if isinstance(i, dict) and str(i.get("id")) == iid), None)
    if not item:
        return 404, {"error": "the call's live box holds no item %s" % iid}
    ap_ = os.path.join(BRAIN, LIVE_RATINGS_REL.replace("/", os.sep))
    j = _json_read(ap_) or {}
    files = j.setdefault("files", {})
    mine = files.setdefault(rel, {})
    if rating is None:
        mine.pop(iid, None)
    else:
        mine[iid] = {"rating": rating, "at": dt.datetime.now().isoformat(timespec="seconds"), "type": item.get("type"),
                     "text": _rpl_clip(item.get("text"), 240), "call": d.get("title") or d.get("call") or ""}
    j["_about"] = ("How the owner rated the items of each call's live box (viewer 0.143.4), written by "
                   "POST /api/call/live/rate; read by the call page and Today, and by the session following a call "
                   "(skills/call-stoke/live.py ratings) to learn what earns his attention.")
    try:
        os.makedirs(os.path.dirname(ap_), exist_ok=True)
        _json_write(ap_, j)
    except OSError as e:
        return 500, {"error": str(e)}
    log_line("%s -- a live box item rated: %s %s on %s" % (LIVE_RATINGS_REL, iid, rating or "taken back", rel))
    return 200, {"ok": True, "ratings": mine}


def stoke_read(ap_):
    try:
        with open(ap_, "r", encoding="utf-8-sig") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else None
    except (OSError, ValueError):
        return None


def stoke_age(iso):
    """Seconds since an ISO time, or None."""
    try:
        t = dt.datetime.fromisoformat(str(iso or "").replace("Z", "+00:00"))
        t = t if t.tzinfo else t.astimezone()
        return (dt.datetime.now().astimezone() - t).total_seconds()
    except ValueError:
        return None


def stoke_view(d, rel, items=None):
    """What a page needs from one live file."""
    age = stoke_age(d.get("beatAt"))
    live = d.get("state") == "live"
    its = [i for i in (d.get("items") or []) if isinstance(i, dict) and i.get("type") in STOKE_TYPES and i.get("text")]
    return {"exists": True, "file": rel, "prep": d.get("prep"), "title": d.get("title") or "", "call": d.get("call"),
            "state": "live" if live else "ended", "fresh": bool(live and age is not None and age < STOKE_FRESH_S),
            "quiet": bool(live and (age is None or age >= STOKE_FRESH_S)), "replay": bool(d.get("replay")),
            "holder": d.get("holder") or "", "startedAt": d.get("startedAt"), "beatAt": d.get("beatAt"),
            "endedAt": d.get("endedAt"), "sides": d.get("sides") or {}, "count": len(its),
            "items": its if items is None else its[-items:], "ratings": live_ratings_for(rel)}


def stoke_file_for(prep_rel):
    """The live file of a prep, by its key and day: context/live-calls/live-call-<date>-<key>.json."""
    m = PREP_FILE_RE.match(os.path.basename(str(prep_rel or "")))
    if not m:
        return None
    return "%s/live-call-%s-%s.json" % (STOKE_LIVE_REL, m.group("date"), m.group("slug"))


def stoke_for_prep(prep_rel):
    if not prep_rel_ok(prep_rel):
        return 404, {"error": "no such prep: %s" % prep_rel}
    rel = stoke_file_for(prep_rel)
    d = stoke_read(os.path.join(BRAIN, rel.replace("/", os.sep))) if rel else None
    if not d:
        return 200, {"exists": False, "file": rel}
    return 200, stoke_view(d, rel)


def stoke_live_now():
    """The calls a session is following now (state live, heard from in the last STOKE_STALE_MIN minutes), newest first."""
    root = os.path.join(BRAIN, STOKE_LIVE_REL.replace("/", os.sep))
    out = []
    for fn in sorted(os.listdir(root)) if os.path.isdir(root) else []:
        if not (fn.startswith("live-call-") and fn.endswith(".json")):
            continue
        d = stoke_read(os.path.join(root, fn))
        if not d or d.get("state") != "live":
            continue
        age = stoke_age(d.get("beatAt"))
        if age is None or age > STOKE_STALE_MIN * 60:
            continue
        v = stoke_view(d, "%s/%s" % (STOKE_LIVE_REL, fn), items=6)
        v["href"] = "/call?prep=" + urllib.parse.quote(d["prep"]) if d.get("prep") else None
        out.append(v)
    out.sort(key=lambda v: str(v.get("beatAt") or ""), reverse=True)
    return {"calls": out}


def _get_api_call_live(self, u, q, body):
    # GET /api/call/live?prep= -- the call's live box (0.140.0)
    code, out = stoke_for_prep(q.get("prep", [""])[0])
    return self._send(code, out)


def _post_api_call_live_rate(self, u, q, body):
    # POST /api/call/live/rate {file, id, rating} -- a rating on one item of a call's live box (0.143.4, T-0531)
    try:
        data = json.loads(body or "{}") if not isinstance(body, dict) else body
    except ValueError:
        return self._send(400, {"error": "the request was not JSON"})
    code, out = live_rate(data if isinstance(data, dict) else {})
    return self._send(code, out)


def _get_api_calls_live(self, u, q, body):
    # GET /api/calls/live -- the calls followed now, for Today's Calls card (0.140.0)
    return self._send(200, stoke_live_now())


ROUTE_ROWS.extend([
    ('GET', "exact", ('/api/call/live',), _get_api_call_live),
    ('GET', "exact", ('/api/calls/live',), _get_api_calls_live),
    ('POST', "exact", ('/api/call/live/rate',), _post_api_call_live_rate),
])
