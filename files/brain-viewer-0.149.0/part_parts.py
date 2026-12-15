# part_parts.py -- loaded into serve.py's namespace by load_part (0.144.0). It adds its own routes to ROUTE_ROWS.
#
# ---- the parts of the brain, drawn by the viewer (0.144.0, 2026-12-08, brain-viewer T-0547) ----
# A brain that keeps its parts as cards (brain-parts/, one card per part, its facets declared in the table behind
# `<!-- anatomy: facets of brain-part -->` in brain-parts/readme.md, written and checked by skills/anatomy/parts.py) had no
# page for them: no route, no search group, so the owner could not find or open one. Now the part is a kind the viewer
# draws the way it draws a person card:
#   its layout is the brain-part kind's in the Anatomy (viewer/anatomy-kinds.json, the brain's own kinds), read through
#   kind_layout() like every other kind's, arranged on /anatomy under Arrange a card, and drawn by the shared drawing
#   (BV.item.draw) with the part card's blocks in item-draw.js (BV.item.part); no second renderer;
#   what the page needs from the cards comes from the brain's own tool, skills/anatomy/parts.py (its json command, here
#   loaded as a module), so each facet's level is the Level column of the facets table read with the values, and nothing
#   here or on the page lists the facets: the layout's `facets:<level>` blocks are expanded from the table when read
#   (LAYOUT_EXPAND in serve.py);
#   GET /api/parts gives the index top down (the brain's own card, then each area in the order the tool's tree gives, each
#   part with its name and its purpose line) for /parts; GET /api/part?slug= gives one card, every facet with its label,
#   kind, level and value, and the layout, for /part; the search reaches the parts as a group of their own (SEARCH_PARTS'
#   part row, present only where the parts are).
# A brain without brain-parts/readme.md or without skills/anatomy/parts.py (a placed person's kit) has no parts: no menu
# entry (window.BV_PARTS.door), no search group, and both pages say there are none. Nothing here writes: the cards are set
# with parts.py set, never from the viewer. The station (the frame facet and its source) is left out in a team copy, since
# the facets table says it is shown only in the owner's own view.
# 0.145.0 (2026-12-08, brain-viewer T-0554, the card drawn as many pieces): both answers carry numbered, the parts tool's
# own four levels (its LEVELS), which the page numbers 1 to 4, and the index carries fill, how many of each level's facets
# each card has written, for the list's quiet mark per level (parts_fill). The tool's own keys are left as it gives them.
# 0.146.0 (2026-12-08, the parts plan's section 6: the brain's own card opens into one card per area): the tool's index
# carries each area's own card (card, part-<area>, None while it has none) and a card its areaCard and heads; both pass
# through as the tool gives them, the list and the part page draw them (parts.html, item-draw.js), and the search finds an
# area's card beside the parts. A home outside the brain (~/...) is passed as written and never opened here.
# 0.147.0 (2026-12-09, the tree on /parts, the owner's family tree of the brain): GET /api/part carries the parts tool's
# connected pieces (its handoffs, read from the map of what feeds what) as pieces, in and out, for the tree's nodes under a
# part's connections; GET /api/parts/stations serves the first-pass station leads for the tree's grouping by station, in
# the owner's own brain only (parts_station_rel, below); GET /api/parts says stations true where it may.
# 0.148.0 (2026-12-10): GET /api/parts/buckets serves a first grouping of the parts by sort, for a level of buckets between
# a group and its parts on the tree, where this brain's own settings name its file (parts_bucket_rel, below); GET
# /api/parts says buckets true only then.

PARTS_DIR_REL = "brain-parts"
PARTS_README_REL = PARTS_DIR_REL + "/readme.md"
PARTS_TOOL_REL = "skills/anatomy/parts.py"
PARTS_KIND = "brain-part"
# the facets the part page draws in its head, with its name and place blocks; the layout's facets:<level> leaves them out
PARTS_HEAD = ("name", "area", "frame")
# what a team copy leaves out: the station, shown only in the owner's own view (the facets table, row frame), and since
# 0.147.2 (2026-12-09) a keeper's four facets, what it keeps, whom it answers to and the owner's words each stands on,
# which name his frame and so are his own view like the station (brain-parts/readme.md, A keeper)
PARTS_OWNER_ONLY = ("frame", "frame-source", "keeps", "keeps-source", "answers-to", "answers-to-source")
_PARTS = {"modsig": None, "mod": None, "sig": None, "state": None}


def parts_present():
    """Whether this brain keeps its parts as cards: the facets table's readme and the tool that reads it are both here."""
    return (os.path.isfile(os.path.join(BRAIN, PARTS_README_REL.replace("/", os.sep)))
            and os.path.isfile(os.path.join(BRAIN, PARTS_TOOL_REL.replace("/", os.sep))))


def parts_tool():
    """This brain's skills/anatomy/parts.py as a module, loaded again only when the file changes, its BRAIN pointed here."""
    ap = os.path.join(BRAIN, PARTS_TOOL_REL.replace("/", os.sep))
    if not os.path.isfile(ap):
        return None
    sig = (ap, os.path.getmtime(ap))
    if _PARTS["mod"] is None or _PARTS["modsig"] != sig:
        import importlib.util
        spec = importlib.util.spec_from_file_location("bv_parts_tool", ap)
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        _PARTS.update(mod=mod, modsig=sig, sig=None, state=None)
    _PARTS["mod"].BRAIN = BRAIN
    return _PARTS["mod"]


def _parts_sig():
    """What the cards are read from: every card's name, time and size, the facets table's readme and the tool."""
    rows = []
    d = os.path.join(BRAIN, PARTS_DIR_REL)
    with os.scandir(d) as it:
        for e in it:
            if e.name.startswith("part-") and e.name.endswith(".md"):
                st = e.stat()
                rows.append((e.name, st.st_mtime, st.st_size))
    rm = os.stat(os.path.join(BRAIN, PARTS_README_REL.replace("/", os.sep)))
    tl = os.stat(os.path.join(BRAIN, PARTS_TOOL_REL.replace("/", os.sep)))
    return (BRAIN, tuple(sorted(rows)), rm.st_mtime, rm.st_size, tl.st_mtime, tl.st_size)


def _parts_state():
    """{mod, F, cards, index, card}: the tool, the facets table and the cards, read again only when one of them changed.
    Raises when the tool or the table cannot be read (the tool exits on a readme with no table: SystemExit is caught by
    the callers)."""
    mod = parts_tool()
    if mod is None:
        raise RuntimeError("%s is not in this brain" % PARTS_TOOL_REL)
    sig = _parts_sig()
    if _PARTS["sig"] == sig and _PARTS["state"] is not None:
        return _PARTS["state"]
    F = mod.Facets()
    cards = [(s, c) for s, r, c in mod.load_cards() if c is not None]
    state = {"mod": mod, "F": F, "cards": cards, "index": None, "fill": None, "card": {}}
    _PARTS.update(sig=sig, state=state)
    return state


def parts_door():
    """window.BV_PARTS.door: whether the menu draws parts of the brain. Never fails a page."""
    try:
        return bool(parts_present() and parts_tool() is not None)
    except (Exception, SystemExit):                                # noqa: BLE001
        return False


def parts_numbered(mod):
    """The four levels of a part, in the parts tool's own order (its LEVELS), which the page numbers 1 to 4; the Level
    column's other values (the station, the record) are not levels and carry no number. [] for a tool without the list."""
    return [str(x) for x in (getattr(mod, "LEVELS", None) or [])]


def parts_fill(st):
    """{slug: {level: [written, of]}} for the four levels: how many of each level's facets in the facets table are written
    on each card (0.145.0, the list's quiet mark per level). Read with the cards, through the tool's own get and empty."""
    mod, F = st["mod"], st["F"]
    by_level = {lv: [r["name"] for r in F.rows if r["level"] == lv] for lv in parts_numbered(mod)}
    out = {}
    for s, c in st["cards"]:
        out[s] = {lv: [sum(1 for f in names if not mod.empty(mod.get(c, F, f))), len(names)] for lv, names in by_level.items()}
    return out


def parts_index_api():
    """GET /api/parts: {present, top, areas: [{key, title, parts: [{slug, path, name, for, exists, area}]}], count, levels,
    path, readme, numbered, fill, stations}, top down as parts.py tree draws it; {present: false} in a brain without its
    parts. The tool's own index, with keys of the viewer's beside it: numbered, the four levels in the tool's order, and
    fill, how many of each level's facets each card has written (parts_fill, 0.145.0); stations, whether the tree may group
    the parts by station here (parts_station_rel, 0.147.0)."""
    if not parts_present():
        return 200, {"present": False, "areas": [], "count": 0}
    try:
        st = _parts_state()
        if st["index"] is None:
            st["index"] = st["mod"].index_json(st["F"])
        if st.get("fill") is None:
            st["fill"] = parts_fill(st)
        return 200, dict(st["index"], present=True, path=PARTS_DIR_REL, readme=PARTS_README_REL,
                         numbered=parts_numbered(st["mod"]), fill=st["fill"], stations=bool(parts_station_rel()),
                         buckets=bool(parts_bucket_rel()))
    except (Exception, SystemExit) as e:                          # noqa: BLE001
        return 200, {"present": False, "areas": [], "count": 0, "error": "the parts could not be read: %s" % e}


def parts_card_api(slug, _st=None, _layout=None):
    """GET /api/part?slug=: one card, every facet of the facets table in its order with its label, kind, level and value
    (parts.py card_json), the levels, and the part kind's layout for this copy's member (kind_layout). 404 when this brain
    has no parts or no card by that slug (either form, part-<slug> or <slug>)."""
    if not parts_present():
        return 404, {"present": False, "error": "No parts of the brain here"}
    try:
        st = _st or _parts_state()
        s = st["mod"].card_slug(slug)
        if not s:
            return 404, {"present": True, "error": "No part by that name", "slug": str(slug or "")}
        c = st["card"].get(s)
        if c is None:
            c = st["mod"].card_json(s, st["F"], st["cards"])
            st["card"][s] = c
        if c is None:
            return 404, {"present": True, "error": "No part by that name", "slug": s}
    except (Exception, SystemExit) as e:                          # noqa: BLE001
        return 500, {"present": False, "error": "the part could not be read: %s" % e}
    out = dict(c, facets=[dict(f) for f in c["facets"]])
    # 0.147.0: the tool's hand-offs (its handoffs, read from the map of what feeds what) under the page's two words, in
    # for the pieces that feed this part and out for the pieces it feeds, each as the tool gives it; the map's own path
    # is the tool's to name and is not sent
    ho = out.pop("handoffs", None) or {}
    out["pieces"] = {"in": list(ho.get("fed-by") or []), "out": list(ho.get("feeds") or [])}
    out["station"] = out.pop("frame", "")                          # the head's station, under its own word for the page
    if COPY:                                                       # the station and a keeper's facets: the owner's own view
        out.pop("station", None)
        for f in out["facets"]:
            if f["name"] in PARTS_OWNER_ONLY:
                f.update(value=[] if isinstance(f["value"], list) else "", empty=True)
    out.update(present=True, kind=PARTS_KIND, readme=PARTS_README_REL, head=list(PARTS_HEAD),
               layout=_layout if _layout is not None else kind_layout(PARTS_KIND)[0], drawing="shared", numbered=parts_numbered(st["mod"]))
    return 200, out


# ---- 0.147.0: the tree's second grouping, by station of the owner's frame ----
# The tree on /parts can group the parts by the station of the owner's frame each part's first-pass lead puts it at,
# instead of by area. The leads are a file in the owner's brain, made by two placers working apart and merged by a script
# ({standing, made, lead_per_station: {station: n} in the order its page gives the stations, parts: [{id, name, status
# (agreed, partly agreed, differ, fits none), lead: [station], line, flag}]}); none is his placement and none is written on
# a card. A part's station is shown in the owner's own view only (brain-parts/readme.md, A part's station), so this
# grouping holds to the same rule three ways: a team copy is refused outright (COPY, as the station facet is left out of
# GET /api/part there); the file is named only in this brain's own settings (viewer/settings.json parts_station_leads,
# the user layer, which no update, release or team export carries), so no other brain has one; and it must be a file of
# this brain. With none, GET /api/parts says stations false and the page draws no switch for it.
PARTS_STATION_KEY = "parts_station_leads"
_STATIONS = {"sig": None, "out": None}


def _parts_settings_rel(key):
    """The .json file of this brain that this brain's own settings name under key (the user layer, viewer/settings.json,
    which no update, release or team export carries); "" when none is named, or the name leaves the brain or is missing."""
    try:
        d = load_settings(os.path.join(BRAIN, SETTINGS_REL.replace("/", os.sep)))
    except Exception:                                              # noqa: BLE001
        return ""
    rel = str(d.get(key) or "").strip().replace("\\", "/")
    if not rel or rel.startswith(("/", "~")) or ":" in rel or ".." in rel.split("/") or not rel.endswith(".json"):
        return ""
    return rel if os.path.isfile(os.path.join(BRAIN, rel.replace("/", os.sep))) else ""


def parts_station_rel():
    """The station leads file this brain's own settings name, when it is a file of this brain; "" otherwise, and always ""
    in a team copy."""
    if COPY:
        return ""
    return _parts_settings_rel(PARTS_STATION_KEY)


def parts_stations_api():
    """GET /api/parts/stations -> {present, made, standing, stations: [{name, parts: [{slug, name, status, line, flag,
    also}]}], differ: [...], none: [...]}, the parts in the leads file's order under the station its lead names first (the
    one its page counts), in the page's order of stations, with any second station the placers named as also. 403 in a
    team copy; {present: false} where this brain names no leads file."""
    if COPY:
        return 403, {"present": False, "error": "A part's station is shown only in the owner's own brain"}
    if not parts_present():
        return 404, {"present": False, "error": "No parts of the brain here"}
    rel = parts_station_rel()
    if not rel:
        return 200, {"present": False}
    ap = os.path.join(BRAIN, rel.replace("/", os.sep))
    try:
        st = os.stat(ap)
        sig = (ap, st.st_mtime, st.st_size)
        if _STATIONS["sig"] == sig and _STATIONS["out"] is not None:
            return 200, _STATIONS["out"]
        with open(ap, "r", encoding="utf-8-sig") as f:
            d = json.load(f)
    except Exception as e:                                         # noqa: BLE001
        return 200, {"present": False, "error": "the station leads could not be read: %s" % e}

    def row(p):
        pid = str(p.get("id") or "")
        return {"slug": pid[5:] if pid.startswith("part-") else pid, "name": str(p.get("name") or pid), "status": str(p.get("status") or ""),
                "line": str(p.get("line") or ""), "flag": str(p.get("flag") or ""), "also": [str(x) for x in (p.get("lead") or [])[1:]]}
    parts = [p for p in (d.get("parts") or []) if isinstance(p, dict)]
    order = [str(k) for k in (d.get("lead_per_station") or {})]
    for p in parts:                                                # a station no count names comes after, in the order met
        if p.get("lead") and str(p["lead"][0]) not in order:
            order.append(str(p["lead"][0]))
    led = [p for p in parts if p.get("lead")]
    out = {"present": True, "made": str(d.get("made") or "")[:10], "standing": str(d.get("standing") or ""),
           "stations": [{"name": s, "parts": [row(p) for p in led if str(p["lead"][0]) == s]} for s in order],
           "differ": [row(p) for p in parts if not p.get("lead") and p.get("status") == "differ"],
           "none": [row(p) for p in parts if not p.get("lead") and p.get("status") != "differ"]}
    out["stations"] = [s for s in out["stations"] if s["parts"]]
    _STATIONS.update(sig=sig, out=out)
    return 200, out


# ---- 0.148.0 (2026-12-10): the tree's buckets, the parts of each group sorted by kind ----
# The owner on 12/09 and 12/10: there may be one more level, things grouped into buckets, and the buckets terms of
# different sorts; the tree is messy because things inside of things are not grouped by type. A first grouping by sort
# was made that day, by one reader from each card's own words, as a file of leads ({made, sorts: [{id, name, plural, is}]
# in their order, parts: [{id, name, area, sort (null for a whole brain or a neighbor app), under (the part a part sits
# beneath, or null)}]}); none is written on a card. The tree on /parts draws a level between a group (an area or a
# station) and its parts, one bucket per sort. The file is named only in this brain's own settings (viewer/settings.json
# parts_bucket_leads, the user layer), so a fresh brain, the kit and a team copy name none and draw no bucket. The sorts
# are not the owner's frame, so unlike the stations a team copy is not refused; it simply has no file named. GET
# /api/parts says buckets true only where one is named; GET /api/parts/buckets gives the sorts and each part's name, sort
# and under, nothing else of the file.
PARTS_BUCKET_KEY = "parts_bucket_leads"
_BUCKETS = {"sig": None, "out": None}


def parts_bucket_rel():
    """The bucket leads file this brain's own settings name, when it is a file of this brain; "" otherwise."""
    return _parts_settings_rel(PARTS_BUCKET_KEY)


def parts_buckets_api():
    """GET /api/parts/buckets -> {present, made, sorts: [{id, name, plural, is}] in the file's order, parts: {slug: {name,
    sort, under}}} (sort "" for a part the file gives no sort, under "" for none, both slugs without part-; the name the
    file gives, for a part it sets something under that has no card); {present: false} where this brain names no bucket
    leads file."""
    if not parts_present():
        return 404, {"present": False, "error": "No parts of the brain here"}
    rel = parts_bucket_rel()
    if not rel:
        return 200, {"present": False}
    ap = os.path.join(BRAIN, rel.replace("/", os.sep))
    try:
        st = os.stat(ap)
        sig = (ap, st.st_mtime, st.st_size)
        if _BUCKETS["sig"] == sig and _BUCKETS["out"] is not None:
            return 200, _BUCKETS["out"]
        with open(ap, "r", encoding="utf-8-sig") as f:
            d = json.load(f)
    except Exception as e:                                         # noqa: BLE001
        return 200, {"present": False, "error": "the buckets could not be read: %s" % e}
    slug = lambda x: (lambda s: s[5:] if s.startswith("part-") else s)(str(x or "").strip())
    sorts = [{"id": str(s["id"]), "name": str(s.get("name") or s["id"]), "plural": str(s.get("plural") or s.get("name") or s["id"]),
              "is": str(s.get("is") or "")} for s in (d.get("sorts") or []) if isinstance(s, dict) and s.get("id")]
    parts = {}
    for p in d.get("parts") or []:
        if isinstance(p, dict) and p.get("id"):
            parts[slug(p["id"])] = {"name": str(p.get("name") or ""), "sort": str(p.get("sort") or ""), "under": slug(p.get("under"))}
    out = {"present": True, "made": str(d.get("made") or "")[:10], "sorts": sorts, "parts": parts}
    _BUCKETS.update(sig=sig, out=out)
    return 200, out


PARTS_CARDS_MAX = 200


def parts_cards_api(slugs):
    """GET /api/parts/cards?slugs=a,b,c (0.147.0): several cards in one answer, {present, cards: {slug: the card as GET
    /api/part gives it, or {error}}}, so the tree's open all reads every card under a node in one or two requests rather
    than one each (a request costs far more than the card). At most PARTS_CARDS_MAX at a time."""
    if not parts_present():
        return 404, {"present": False, "error": "No parts of the brain here"}
    want = [x for x in dict.fromkeys(str(x).strip() for x in slugs) if x][:PARTS_CARDS_MAX]
    out = {}
    try:                                                           # the cards and the layout read once for the lot
        st, layout = _parts_state(), kind_layout(PARTS_KIND)[0]
    except (Exception, SystemExit) as e:                          # noqa: BLE001
        return 500, {"present": False, "error": "the parts could not be read: %s" % e}
    for s in want:
        code, j = parts_card_api(s, st, layout)
        out[s] = j if code == 200 else {"error": j.get("error") or "No part by that name"}
    return 200, {"present": True, "cards": out}


def parts_layout_expand(level, named):
    """The part layout's facets:<level> (LAYOUT_EXPAND in serve.py): the facets of that level in the facets table, in its
    order, less those the layout names as facet:<name> and the head's -> [(facet, label)]."""
    if not parts_present():
        return []
    try:
        F = _parts_state()["F"]
    except (Exception, SystemExit):                                # noqa: BLE001
        return []
    skip = set(named) | set(PARTS_HEAD)
    return [(r["name"], r["label"] or r["name"]) for r in F.rows if r["level"] == level and r["name"] not in skip]


LAYOUT_EXPAND[PARTS_KIND] = parts_layout_expand


def parts_samples(n):
    """For Arrange a card on /anatomy: the part cards with the most facets written first, [{id, name}]."""
    if not parts_door():
        return []
    st = _parts_state()
    mod, F = st["mod"], st["F"]

    def full(card):
        return sum(1 for r in F.rows if not mod.empty(mod.get(card, F, r["name"])))
    rows = sorted(st["cards"], key=lambda sc: (-full(sc[1]), str(sc[1]["fm"].get("name") or sc[0]).lower()))[:n]
    return [{"id": s, "name": str(c["fm"].get("name") or s)} for s, c in rows]


def parts_status():
    """The status file's row for the part pages (write_status)."""
    try:
        code, j = parts_index_api()
        return {"route": "/parts", "present": bool(j.get("present")), "cards": j.get("count") or 0}
    except Exception:                                              # noqa: BLE001
        return {"route": "/parts", "present": False, "cards": 0}


def search_part_rows(p, kinds, words, phrases):
    """The search's part group (SEARCH_PARTS' part row): a part is found by its name, its slug, its purpose line and its
    area; every row opens the part's page. Its card file is then left out of the files group."""
    if "part" not in kinds or not parts_door():
        return []
    code, idx = parts_index_api()
    if not idx.get("present"):
        return []
    rows = ([dict(idx["top"], areaTitle="")] if idx.get("top") else []) + [dict(x, areaTitle=a["title"]) for a in idx["areas"] for x in a["parts"]]
    rows += [dict(a["card"], areaTitle=a["title"]) for a in idx["areas"] if a.get("card")]   # 0.146.0: an area's own card
    out = []
    for r in rows:
        title = (str(r.get("name") or "") + " " + str(r.get("slug") or "").replace("-", " ")).lower()
        body = " ".join([str(r.get("for") or ""), str(r.get("areaTitle") or "")]).lower()
        if any(m in title or m in body for m in p["minus"]):
            continue
        ws = _search_words_score(title, body, words, phrases) if (words or phrases) else 0
        if ws is None:
            continue
        out.append((ws, r))
    out.sort(key=lambda t: (-t[0], str(t[1].get("name") or "").lower()))
    return [{"kind": "part", "title": r.get("name") or r["slug"], "slug": r["slug"], "path": r.get("path") or "",
             "stands": clip(r.get("for") or "", 220), "area": r.get("areaTitle") or "",
             "href": "/part?slug=" + urllib.parse.quote(r["slug"]), "score": round(s, 2)} for s, r in out]


SEARCH_READERS["part"] = search_part_rows


def _get_api_parts(self, u, q, body):
    # GET /api/parts -- the parts of the brain top down: the brain's own card, then each area with its parts (0.144.0)
    return self._send(*parts_index_api())


def _get_api_parts_stations(self, u, q, body):
    # GET /api/parts/stations -- the first-pass station leads, for the tree's grouping by station (0.147.0)
    return self._send(*parts_stations_api())


def _get_api_parts_buckets(self, u, q, body):
    # GET /api/parts/buckets -- the first grouping of the parts by sort, for the tree's buckets (0.148.0)
    return self._send(*parts_buckets_api())


def _get_api_parts_cards(self, u, q, body):
    # GET /api/parts/cards?slugs=a,b,c -- several parts at once, for the tree's open all (0.147.0)
    return self._send(*parts_cards_api(",".join(q.get("slugs") or []).split(",")))


def _get_api_part(self, u, q, body):
    # GET /api/part?slug= -- one part: every facet with its level from the facets table, and the part kind's layout (0.144.0)
    return self._send(*parts_card_api((q.get("slug") or [""])[0]))


ROUTE_ROWS.extend([
    ('GET', "exact", ('/api/parts',), _get_api_parts),
    ('GET', "exact", ('/api/parts/stations',), _get_api_parts_stations),
    ('GET', "exact", ('/api/parts/buckets',), _get_api_parts_buckets),
    ('GET', "exact", ('/api/parts/cards',), _get_api_parts_cards),
    ('GET', "exact", ('/api/part',), _get_api_part),
])
