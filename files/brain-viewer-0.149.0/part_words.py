# part_words.py -- loaded into serve.py's namespace by load_part (0.128.9). The words a file reads as, and how the brain
# writes a word. GET /api/titles answers from here (file_face), doc_name names a thread's files with it, and every page
# carries the words as window.BV_WORDS (render_page) so a name made of a file's or a person's slug keeps its capitals.
#
# ---- Why (the fix round after the second looks, 2026-11-17) ----
# 0.128.4 to 0.128.7 made words out of file names, ids and tags, and a name does not carry enough to make good words: two
# transcripts both read "Ana bruno call", 25 readmes read "Readme", "PF" read "Pf" 22 times, "Ana Acme" stood for Ana's
# card. The words now come from where the brain wrote them:
#   - a file reads as its own title, taken from inside it: a document's frontmatter title or first heading, a page's
#     <title> or first <h1>. A heading that is only a folder ("people/", "skills/brain-tasks/ -- the project ledger") reads
#     as that folder said in words.
#   - a call file with no title of its own (a transcript: its first line is the export's, "Team check-in - Transcript") is
#     named by its call and its day: the people on it as the cards write them, then the rest of its name, then m/d. A call's
#     intake report is "Report on the <call> m/d".
#   - anything else has no title here (None), and the page keeps its file name as written.
#   - how a word is written comes from the brain (brain_words): a word the ledgers and the vocabulary write with a capital
#     inside it (AI, API, GitHub, OpenOffice) the way they mostly write it; a word they never write in lower
#     case (a name, Bruno) as they write it; every word of a person card's name as the card writes it. Never a rule that
#     raises a first letter.
# Two files that would still read the same are told apart on the page (viewer-common.js, faceDedupe): by the day, else
# the folder said in words, else the kind of file.

WORDS_TTL = 600                       # seconds a reading of the brain's words is kept; how a name is written rarely changes
WORDS_FILES = ("projects/pf-build/architecture/pf-brain-components.md",)   # the frozen vocabulary, beside the ledgers
# written in capitals in the ledgers but words in a file's name: the log's verbs, the web's
WORDS_STOP = {"post", "patch", "put", "get", "delete", "head", "created", "modified", "extracted", "ingested", "linked",
              "synced", "linted", "decision", "rounds", "dispatched", "todo", "tbd", "fyi", "zz", "cc", "la", "pm", "am"}
_WORD_TOKEN = re.compile(r"(?<![\w\-/.@#`\\])([A-Za-z][A-Za-z0-9]*)(?![\w\-/@`\\]|\.\w)")
_WORDS = {"t": 0.0, "map": None}
_CARDS = {"t": 0.0, "list": None}


def _words_sources():
    out = []
    for h in (registry().get("holons") or []):
        t = h.get("tasks") if isinstance(h, dict) else None
        if t and isinstance(t, str):
            out.append(t)
    return out + list(WORDS_FILES)


def card_people():
    """Every people/ card as [{slug, name, main, first, others}]: name is the card's first heading (or its frontmatter
    name), main the part before a bracket ("Ana Vale (Anabel)" -> "Ana Vale"), others the names in the bracket
    that are a person's ("Anabel Vale"; an organisation's name is not one). Held for a minute."""
    now = time.time()
    if _CARDS["list"] is not None and now - _CARDS["t"] < 60:
        return _CARDS["list"]
    out = []
    root = os.path.join(BRAIN, PEOPLE_REL)
    for fn in sorted(os.listdir(root)) if os.path.isdir(root) else []:
        if not fn.endswith(".md") or fn.lower() == "readme.md":
            continue
        try:
            with open(os.path.join(root, fn), "r", encoding="utf-8-sig", errors="replace") as f:
                fm, body = split_fm(f.read(4000))
        except OSError:
            continue
        head = next((l[2:].strip() for l in body if l.startswith("# ")), "")
        name = re.sub(r"[*_`]", "", head or str(fm.get("name") or "")).split(" — ")[0].split(" -- ")[0].strip()
        if not name:
            continue
        main = name.split("(")[0].strip() or name
        first = main.split(" ")[0]
        others = []
        for alt in re.findall(r"\(([^)]+)\)", name) + [str(fm.get("name") or "").split("(")[0].strip()]:
            alt = alt.strip()
            if not alt or alt.lower() == main.lower():
                continue
            if re.fullmatch(r"[A-Z][a-z'-]+", alt):                            # one word: another first name
                others.append(alt + main[len(first):])
                others.append(alt)
            elif re.fullmatch(r"[A-Z][a-z'-]+(?: [A-Z]\.?)?(?: [A-Z][a-z'-]+)+", alt):   # another full name
                others.append(alt)
        out.append({"slug": fn[:-3], "name": name, "main": main, "first": first, "others": others})
    _CARDS["t"], _CARDS["list"] = now, out
    return out


def brain_words():
    """{lower case -> as the brain writes it}: see the head of this file. Read from the ledgers, the vocabulary and the
    people cards, held for WORDS_TTL seconds."""
    now = time.time()
    if _WORDS["map"] is not None and now - _WORDS["t"] < WORDS_TTL:
        return _WORDS["map"]
    forms = {}
    for rel in _words_sources():
        ap = os.path.join(BRAIN, rel.replace("/", os.sep))
        try:
            with open(ap, "r", encoding="utf-8", errors="replace") as f:
                text = f.read()
        except OSError:
            continue
        for m in _WORD_TOKEN.finditer(text):
            w = m.group(1)
            if len(w) < 2:
                continue
            c = forms.setdefault(w.lower(), {})
            c[w] = c.get(w, 0) + 1
    out = {}
    for k, c in forms.items():
        if k in WORDS_STOP or k.isdigit():
            continue
        low = c.get(k, 0)
        ranked = sorted(c.items(), key=lambda x: -x[1])
        inner = next(((f, n) for f, n in ranked if f != k and any(ch.isupper() for ch in f[1:])), None)
        if inner and inner[1] > low and inner[1] >= 3 and not (inner[0].isupper() and len(inner[0]) > 5):
            out[k] = inner[0]
            continue
        title = k[:1].upper() + k[1:]
        if not low and c.get(title, 0) >= 2 and len(k) > 2:            # never written in lower case: a name
            out[k] = title
    for p in card_people():
        for nm in [p["main"]] + p["others"]:
            for w in re.findall(r"[A-Za-z][A-Za-z'-]*", nm):
                if len(w) > 1 and any(ch.isupper() for ch in w) and w.lower() not in WORDS_STOP:
                    out[w.lower()] = w
    own = OWNER.lstrip("@")
    if own and own != "me":
        out[own.lower()] = own[:1].upper() + own[1:]
    _WORDS["t"], _WORDS["map"] = now, out
    return out


def written(word):
    """One word as the brain writes it, or as it came."""
    return brain_words().get(str(word or "").lower(), word)


# 0.137.0 (the 11/26 look at a thread: "PF Pricing, THE CANONICAL FILE", "the ONE process for handling a transcript"): a
# file's title written partly in capitals reads in ordinary case. A word in capitals is lowered when it is four letters or
# more, or a common word, or stands beside another lowered one; never when the brain writes it in capitals (AI, API, URL,
# brain_words) or it holds a digit. A title all in capitals keeps its first letter up.
_CAPS_COMMON = {"THE", "ONE", "AND", "FOR", "NOT", "ALL", "ANY", "NEW", "OLD", "OUR", "YOU", "ITS", "WHO", "HOW", "WHY", "OUT",
                "NOW", "USE", "BUT", "ARE", "WAS", "HAS", "HIS", "HER", "TWO", "OFF", "GET", "SET", "RUN", "SEE", "TO", "OF",
                "IN", "ON", "AT", "IS", "IT", "BY", "OR", "AN", "A", "AS", "BE", "DO", "NO", "SO", "UP", "WE"}
_CAPS_WORD = re.compile(r"\b[A-Z][A-Z']+\b")


def calm_caps(t):
    t = str(t or "")
    words = brain_words()
    marks = []
    for m in _CAPS_WORD.finditer(t):
        w = m.group(0)
        kept = words.get(w.lower()) == w or any(c.isdigit() for c in w)
        loud = not kept and (len(w) >= 4 or (len(w) >= 3 and w in _CAPS_COMMON))
        marks.append([m.start(), m.end(), w, loud, kept])
    if not any(x[3] for x in marks):
        return t
    # a short common word in capitals right beside a lowered one is part of the same shout ("THE CANONICAL FILE")
    for k, x in enumerate(marks):
        if x[3] or x[4] or x[2] not in _CAPS_COMMON:
            continue
        near = [marks[q] for q in (k - 1, k + 1) if 0 <= q < len(marks)]
        if any(n[3] and ((n[0] - x[1]) if n[0] > x[0] else (x[0] - n[1])) <= 1 for n in near):
            x[3] = True
    out, at = [], 0
    for s0, e0, w, loud, kept in marks:
        out.append(t[at:s0]); out.append(w.lower() if loud else w); at = e0
    out.append(t[at:])
    r = "".join(out)
    k = next((i for i, c in enumerate(r) if c.isalpha()), None)   # the first letter, after any mark ("⚠️ CORRECTION")
    first = next((c for c in t if c.isalpha()), "")
    return (r[:k] + r[k].upper() + r[k + 1:]) if k is not None and first.isupper() and r[k].islower() else r


def slug_words(stem):
    """A slug's words with the brain's capitals ("api-guide" -> "API guide"); never a first letter raised by rule."""
    return " ".join(written(w) for w in re.split(r"[-_\s]+", str(stem or "")) if w)


def _name_tokens():
    """(two-word card spellings -> card, one-word spellings -> name as written): the people the cards hold and the owner."""
    pairs, ones = {}, {}
    for p in card_people():
        if "-" in p["slug"]:
            pairs.setdefault(p["slug"].lower(), p["main"])                    # a card's file can be named for the company, not the person
        for nm in [p["main"]] + p["others"]:
            ws = nm.split()
            if len(ws) >= 2:
                pairs.setdefault("-".join(w.lower() for w in ws[:2]), p["main"])   # Anabel Vale is Ana Vale
            elif len(ws) == 1:
                ones.setdefault(ws[0].lower(), ws[0])
        ones.setdefault(p["first"].lower(), p["first"])
    own = OWNER.lstrip("@")
    if own and own != "me":
        ones.setdefault(own.lower(), own[:1].upper() + own[1:])
    return pairs, ones


def call_words(stem):
    """A call's name from its file's name, the date taken out: the people on it as the cards write them, joined the way
    a person says them, then the rest ("ana-bruno-cole-park-call" -> "Ana, Bruno and Cole Park call")."""
    toks = [t for t in re.split(r"[-_\s]+", str(stem or "")) if t]
    pairs, ones = _name_tokens()
    people, i = [], 0
    while i < len(toks):
        two = (toks[i] + "-" + toks[i + 1]).lower() if i + 1 < len(toks) else ""
        if two and two in pairs:
            people.append(pairs[two]); i += 2; continue
        if toks[i].lower() in ones:
            people.append(ones[toks[i].lower()]); i += 1; continue
        w = written(toks[i])
        if w != toks[i] and w[:1].isupper() and w[1:].islower() and len(people) and i + 1 < len(toks):
            people.append(w); i += 1; continue                                # a name the brain never writes in lower case
        break
    rest = " ".join(written(t) for t in toks[i:])
    if not people:
        return rest
    who = people[0] if len(people) == 1 else ", ".join(people[:-1]) + " and " + people[-1]
    return (who + (" " + rest if rest else "")).strip()


_FACE_DATE = re.compile(r"[-_ ]?(\d{4})-(\d{2})-(\d{2})(?:[-_ ]\d{4,6})?")


def _face_abs(rel):
    rel = norm(rel)
    if not rel:
        return None, None
    parts = rel.split("/")
    leaf = parts[-1]
    if parts[0] in SKIP_DIRS or leaf in NEVER_READ or leaf.lower().endswith("_key.txt") or any(p.startswith(".") for p in parts):
        return None, None
    return rel, os.path.join(BRAIN, rel.replace("/", os.sep))


def is_call_file(rel):
    """A file a call left: a transcript under any transcripts/ folder (the brain's or a holon's), not an intake report."""
    r = "/" + str(rel or "")
    return "/transcripts/" in r and "/import-reports/" not in r


def call_face(rel):
    """A call file by its call and its day: "Ana and Bruno call 11/13". None when its name holds no words."""
    leaf = str(rel or "").rsplit("/", 1)[-1]
    stem = os.path.splitext(leaf)[0]
    m = None
    for m in _FACE_DATE.finditer(stem):
        pass
    day = "%d/%d" % (int(m.group(2)), int(m.group(3))) if m else ""
    words = call_words(_FACE_DATE.sub(" ", stem).strip(" -_"))
    if not words:
        return None
    words = words[:1].upper() + words[1:]
    return (words + (" " + day if day else "")).strip()


_FOLDER_HEAD = re.compile(r"^((?:[a-z0-9][\w.-]*/)+)\s*(?:[—–:-]+\s*)?(.*)$", re.I)


def _folder_words(path):
    seg = [s for s in str(path or "").strip("/").split("/") if s]
    w = slug_words(seg[-1]) if seg else ""
    return (w[:1].upper() + w[1:] + " folder") if w else ""


def file_face(rel):
    """What a file reads as on a page: its own title from inside it, a call file named by its call and day, or None
    (the page keeps the file name as written). Cached on the file's time."""
    rel, ap = _face_abs(rel)
    if not rel or not os.path.isfile(ap):
        return None
    try:
        mt = os.path.getmtime(ap)
    except OSError:
        return None
    hit = _doc_titles.get(rel)
    if hit and hit[0] == mt:
        return hit[1]
    leaf = rel.rsplit("/", 1)[-1]
    low = leaf.lower()
    title = None
    m = re.match(r"import-?checkup-(.+)\.md$", low) if "/import-reports/" in "/" + rel else None
    if m:
        c = call_face(m.group(1) + ".txt")
        if c:
            lead = c.split(" ")[0].strip(",")
            named = lead.lower() in brain_words() or lead.lower() in _name_tokens()[1]
            title = "Report on the " + (c if named else c[:1].lower() + c[1:])
    elif low.endswith(".md"):
        try:
            with open(ap, "r", encoding="utf-8-sig", errors="replace") as f:
                fm, body = split_fm(f.read(6000))
        except OSError:
            fm, body = {}, []
        t = str(fm.get("title") or "").strip() or next((l[2:].strip() for l in body if l.startswith("# ")), "")
        t = re.sub(r"\[\[([^\]|]+)(?:\|([^\]]+))?\]\]", lambda x: x.group(2) or x.group(1), t)
        t = re.sub(r"[*_`]+", "", t).strip()
        fh = _FOLDER_HEAD.match(t) if t else None
        if fh and "/" in fh.group(1):
            rest = fh.group(2).strip()
            t = _folder_words(fh.group(1)) + (": " + rest if rest and rest.lower() not in ("readme", "read me") else "")
        # 0.137.0: a title in capitals reads in ordinary case, and a day written into it reads 11/20
        title = re.sub(r"\b(\d{4})-(\d{2})-(\d{2})\b", lambda m: "%d/%d" % (int(m.group(2)), int(m.group(3))), calm_caps(t)) or None
    elif low.endswith((".html", ".htm")):
        h = artifact_head(ap)
        title = (h.get("title") or h.get("h1") or "").strip() or None
    elif low.endswith(".canvas"):
        # 0.128.10 (the measuring of 0.128.9: drawings named by their files, "pf-data-flow-map"): a drawing's title is the
        # bold words of its top text card ("🧭 **PF Data-Flow Map (linear)** — ..."), else its first heading card
        try:
            if os.path.getsize(ap) < 2_000_000:
                with open(ap, "r", encoding="utf-8", errors="replace") as f:
                    nodes = [n for n in (json.load(f).get("nodes") or []) if isinstance(n, dict) and n.get("type") == "text" and n.get("text")]
                top = sorted(nodes, key=lambda n: (n.get("y") or 0, n.get("x") or 0))[:1]
                b = re.search(r"\*\*([^*]{3,90})\*\*", top[0]["text"]) if top else None
                if b:
                    title = b.group(1).strip()
                else:
                    h = next((n["text"].lstrip().splitlines()[0] for n in nodes if n["text"].lstrip().startswith("# ")), "")
                    title = re.sub(r"[*_`#]", "", h).strip() or None
        except (OSError, ValueError, AttributeError):
            title = None
    elif low.endswith(".json") and "/onboarding-profiles/" in "/" + rel:
        # 0.137.0, the fourth look (a person's Related Files read "onboarding-ana-vale-full.json"): a pulled
        # onboarding application reads as the person's, by their card's name
        m2 = re.match(r"onboarding-(.+?)(?:-full)?\.json$", low)
        slug = m2.group(1) if m2 else ""
        if slug and os.path.isfile(os.path.join(BRAIN, "people", slug + ".md")):
            n = card_display_name(slug) if "card_display_name" in globals() else slug_words(slug)
            title = "%s's onboarding application" % n
    elif low.endswith(".py"):
        # 0.138.0 (the thread page's Progress fold read "part_calendar.py", "calendar.test.py"): a code file reads as what
        # its own first line says it is ("part_calendar.py -- the calendar the viewer reads itself" reads "The calendar
        # the viewer reads itself"), else as its file name
        try:
            with open(ap, "r", encoding="utf-8", errors="replace") as f:
                head = f.read(3000)
            m3 = re.search(r'(?:"""|\'\'\')\s*[\w.\-]+\.py\s*(?:--|\u2014|-|:)\s*([^\n]{6,160})', head)
            if m3:
                t = re.sub(r"[`*_]+", "", m3.group(1)).strip().rstrip(".")
                t = re.sub(r"\s*\([^()]*(?:\d+\.\d+\.\d+|\d{4}-\d{2}-\d{2})[^()]*\)?\s*$", "", t).strip().rstrip(".,")   # its version and day
                title = (t[:1].upper() + t[1:]) if t else None
        except OSError:
            title = None
    if not title and is_call_file(rel):
        title = call_face(rel)
    if title and "_search_title_words" in globals():
        title = _search_title_words(title) or title      # a session's code is not a title ("the owner's words, session 6f734c7b")
    if title:
        title = re.sub(r"\s*\(run #\d+\)|,? run #\d+\b", "", title)    # 0.138.0: a run's number is the agent's
        title = title.replace(" — ", ", ").replace("—", ", ").replace(" -- ", ", ").strip()
        if len(title) > 90:
            title = title[:88].rsplit(" ", 1)[0] + "…"
    _doc_titles[rel] = (mt, title)
    return title
