"""part_calendar.py -- the viewer reads the owner's calendar itself (viewer 0.130.0, 2026-11-18).

Refresh between sessions so rescheduled calls and their prep links appear on Today.

How: Google Calendar gives each calendar a secret address in iCal format. The owner pastes it once into
`calendar_ical.txt` at the brain root (a key file: never committed, never served, guarded wherever the others are). While
the viewer runs, serve.py's calendar loop fetches that address every few minutes, and this module turns the iCal text
into the rows of context/today-calendar.json and context/week-calendar.json, in the shape the session recap writes
(CLAUDE.md Section 5B step 7), so every page that reads those two files sees a call added or moved within minutes.

Python's standard library only (no dateutil, no tzdata on this computer): the time zones come from the VTIMEZONE blocks
Google puts in the file, and the repeat rules Google writes for meetings are expanded here (daily, weekly, monthly,
yearly, with INTERVAL, COUNT, UNTIL, BYDAY, BYMONTHDAY, BYMONTH, EXDATE, RDATE and moved or cancelled instances). A
series written with a rule this does not know is left out and named in the result's `skipped`, never guessed.

What is left out on purpose: an all-day entry (the files hold timed events), a cancelled event or instance, and an
event whose title holds one of the skip words (the `calendar_skip_titles` setting, empty until the owner lists the blocks his
brain never records there; 0.149.0 took the one word every brain got out of the code).
"""

import base64
import datetime as dt
import json
import os
import re
import time
import urllib.request

KEY_FILE = "calendar_ical.txt"
WD = {"MO": 0, "TU": 1, "WE": 2, "TH": 3, "FR": 4, "SA": 5, "SU": 6}
URL_RE = re.compile(r"https://[^\s<>\"')]+")
JOIN_HOSTS = ("meet.google.com", "zoom.us", "teams.microsoft.com", "webex.com", "whereby.com")


class Unsupported(Exception):
    """A repeat rule this module does not expand; the series is skipped and named, never guessed."""


# ---- the key file and the fetch ----

def ical_url(brain):
    """The secret address from calendar_ical.txt, or None when the file is absent or holds no address."""
    try:
        with open(os.path.join(brain, KEY_FILE), "r", encoding="utf-8-sig") as f:
            words = f.read().split()
    except OSError:
        return None
    for w in words:
        w = w.strip().strip("<>\"'")
        if w.lower().startswith("webcal://"):
            w = "https://" + w[len("webcal://"):]
        if w.lower().startswith("https://"):
            return w
    return None


def fetch(url, timeout=25):
    req = urllib.request.Request(url, headers={"User-Agent": "brain-viewer calendar"})
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read().decode("utf-8", "replace")


# ---- why a read did not work, in plain words (viewer 0.148.1, 2026-12-10, brain-viewer T-0561) ----
# Found 12/10: the key file held the calendar's public address, Google answered Not Found on every read since 12/07, and
# the loop swallowed the error, so nothing anywhere said so. These give the reason in words a person reads, and never the
# address or any piece of it: no exception's own text is passed on, since some carry the address they were given.
# 0.148.2 (the outside review of 0.148.1): the key file is named, so the reader knows which file to fix; its words never are
KEY_WORDS = "the key file %s in the brain's folder" % KEY_FILE
PUBLIC_WORDS = "the address in %s is the calendar's public one; it needs the secret address" % KEY_WORDS


def key_state(brain):
    """What the key file holds, never its words: (state, url). state is "absent" (no key file: the calendar read is off),
    "empty" (the file holds nothing), "no-address" (words, but no https or webcal address) or "address" (url is the
    address); url is None unless state is "address"."""
    p = os.path.join(brain, KEY_FILE)
    if not os.path.isfile(p):
        return "absent", None
    try:
        with open(p, "r", encoding="utf-8-sig") as f:
            words = f.read().split()
    except OSError:
        return "no-address", None
    if not words:
        return "empty", None
    url = ical_url(brain)
    return ("address", url) if url else ("no-address", None)


def is_public(url):
    """Whether an address is a calendar's public one rather than its secret one: Google's public address carries /public/
    and its secret one /private-<key>/."""
    u = str(url or "").lower()
    return "/private-" not in u and "/public/" in u


def key_words(state):
    """The reason for a key file that holds no address, in plain words."""
    return {"empty": "%s is empty" % KEY_WORDS,
            "no-address": "%s holds no calendar address" % KEY_WORDS}.get(state, "")


def failure_words(exc):
    """Why a fetch did not work, in plain words with no address in them: an HTTP answer by its standard name (never the
    server's own words), no network, a time-out, a refused secure connection, or the answer not being a calendar."""
    import http.client
    import socket
    import ssl
    import urllib.error
    if isinstance(exc, urllib.error.HTTPError):
        name = http.client.responses.get(getattr(exc, "code", 0) or 0)
        return "the calendar answered %s" % name if name else "the calendar answered with an error"
    if isinstance(exc, NotCalendar):
        return "the address did not answer with a calendar"
    reason = getattr(exc, "reason", exc) if isinstance(exc, urllib.error.URLError) else exc
    if isinstance(reason, (socket.timeout, TimeoutError)):
        return "the calendar did not answer in time"
    if isinstance(reason, ssl.SSLError):
        return "a secure connection to the calendar could not be made"
    if isinstance(reason, socket.gaierror):
        return "no network"
    if isinstance(reason, (ConnectionError, OSError)):
        return "the calendar could not be reached"
    if isinstance(exc, ValueError):
        return "the address in the key file could not be used"
    return "the calendar could not be read"


class NotCalendar(ValueError):
    """The address answered, with something that is not a calendar."""


# ---- reading the iCal text ----

def _unfold(text):
    out = []
    for ln in text.replace("\r\n", "\n").replace("\r", "\n").split("\n"):
        if ln[:1] in (" ", "\t") and out:
            out[-1] += ln[1:]
        elif ln:
            out.append(ln)
    return out


def _split(ln):
    q = False
    for i, ch in enumerate(ln):
        if ch == '"':
            q = not q
        elif ch == ":" and not q:
            head, val = ln[:i], ln[i + 1:]
            parts = re.findall(r'(?:[^;"]|"[^"]*")+', head)
            if not parts:
                return None
            params = {}
            for p in parts[1:]:
                if "=" in p:
                    k, v = p.split("=", 1)
                    params[k.strip().upper()] = v.strip().strip('"')
            return parts[0].strip().upper(), params, val
    return None


def _text(v):
    return re.sub(r"\\([\\,;nN])", lambda m: "\n" if m.group(1) in "nN" else m.group(1), v or "")


def parse(text):
    """-> {name, tzname, tz: {tzid: [component]}, events: [{PROP: [(params, value)]}]}"""
    cal = {"name": "", "tzname": "", "tz": {}, "events": []}
    stack, cur, tzid, sub = [], None, None, None
    for ln in _unfold(text):
        s = _split(ln)
        if not s:
            continue
        name, params, val = s
        if name == "BEGIN":
            kind = val.strip().upper()
            stack.append(kind)
            if kind == "VEVENT":
                cur = {}
            elif kind == "VTIMEZONE":
                tzid = None
            elif kind in ("STANDARD", "DAYLIGHT") and "VTIMEZONE" in stack:
                sub = {}
            continue
        if name == "END":
            kind = val.strip().upper()
            if kind == "VEVENT" and cur is not None:
                cal["events"].append(cur)
                cur = None
            elif kind in ("STANDARD", "DAYLIGHT") and sub is not None:
                if tzid:
                    cal["tz"].setdefault(tzid, []).append(sub)
                sub = None
            if stack:
                stack.pop()
            continue
        top = stack[-1] if stack else ""
        if top == "VEVENT" and cur is not None:
            cur.setdefault(name, []).append((params, val))
        elif top == "VTIMEZONE" and name == "TZID":
            tzid = val.strip()
        elif top in ("STANDARD", "DAYLIGHT") and sub is not None:
            sub[name] = val.strip()
        elif top == "VCALENDAR":
            if name == "X-WR-CALNAME":
                cal["name"] = _text(val).strip()
            elif name == "X-WR-TIMEZONE":
                cal["tzname"] = val.strip()
    return cal


# ---- time zones, from the VTIMEZONE blocks ----

def _offset(s):
    s = s.strip()
    sign = -1 if s.startswith("-") else 1
    s = s.lstrip("+-")
    return sign * dt.timedelta(hours=int(s[0:2]), minutes=int(s[2:4]), seconds=int(s[4:6] or 0) if len(s) >= 6 else 0)


def _naive(v):
    v = v.strip().rstrip("Z")
    return dt.datetime.strptime(v[:15], "%Y%m%dT%H%M%S") if "T" in v else dt.datetime.strptime(v[:8], "%Y%m%d")


def _rule(v):
    return {k.upper(): val for k, val in (p.split("=", 1) for p in v.split(";") if "=" in p)}


def _nth_weekday(year, month, token):
    """'2SU' the second Sunday, '-1SU' the last, of year-month; None when that day does not exist."""
    m = re.fullmatch(r"([+-]?\d{1,2})?([A-Z]{2})", token.strip().upper())
    if not m or m.group(2) not in WD:
        raise Unsupported("BYDAY " + token)
    wd, n = WD[m.group(2)], int(m.group(1) or 0)
    first = dt.date(year, month, 1)
    last = (dt.date(year + (month == 12), month % 12 + 1, 1) - dt.timedelta(days=1))
    days = [first + dt.timedelta(days=i) for i in range((last - first).days + 1)]
    hits = [d for d in days if d.weekday() == wd]
    if n == 0:
        return hits
    try:
        return [hits[n - 1] if n > 0 else hits[n]]
    except IndexError:
        return []


class Zone:
    """One TZID's offsets, from its STANDARD and DAYLIGHT components (Google writes a yearly rule for each)."""

    def __init__(self, comps):
        self.comps = comps

    def _transitions(self, year):
        out = []
        for c in self.comps:
            try:
                start, to, frm = _naive(c["DTSTART"]), _offset(c["TZOFFSETTO"]), _offset(c.get("TZOFFSETFROM", c["TZOFFSETTO"]))
            except (KeyError, ValueError):
                continue
            r = _rule(c["RRULE"]) if c.get("RRULE") else None
            if r and r.get("FREQ") == "YEARLY":
                months = [int(x) for x in r.get("BYMONTH", str(start.month)).split(",")]
                for mo in months:
                    if r.get("BYDAY"):
                        days = [d for tok in r["BYDAY"].split(",") for d in _nth_weekday(year, mo, tok)]
                    else:
                        days = [dt.date(year, mo, int(r.get("BYMONTHDAY", start.day)))]
                    for d in days:
                        when = dt.datetime.combine(d, start.time())
                        if when >= start:
                            out.append((when, to, frm))
            else:
                if start.year == year:
                    out.append((start, to, frm))
                for rd in (c.get("RDATE") or "").split(","):
                    if rd.strip():
                        w = _naive(rd)
                        if w.year == year:
                            out.append((w, to, frm))
        return out

    def offset(self, naive):
        ts = [t for y in (naive.year - 1, naive.year) for t in self._transitions(y) if t[0] <= naive]
        if ts:
            return max(ts, key=lambda t: t[0])[1]
        later = sorted((t for t in self._transitions(naive.year + 1)), key=lambda t: t[0])
        if later:
            return later[0][2]
        c = self.comps[0] if self.comps else {}
        return _offset(c.get("TZOFFSETTO", "+0000"))

    def aware(self, naive):
        return naive.replace(tzinfo=dt.timezone(self.offset(naive)))


def _machine_local(naive):
    """A time with no zone this file defines: read as this computer's wall clock."""
    return dt.datetime.fromtimestamp(time.mktime(naive.timetuple())).astimezone().replace(
        hour=naive.hour, minute=naive.minute, second=naive.second)


def _when(params, val, zones):
    """-> (aware datetime, None) for a timed value, or (None, date) for an all-day one."""
    val = val.strip()
    if params.get("VALUE") == "DATE" or ("T" not in val and len(val) == 8):
        return None, _naive(val).date()
    n = _naive(val)
    if val.endswith("Z"):
        return n.replace(tzinfo=dt.timezone.utc), None
    z = zones.get(params.get("TZID", ""))
    return (z.aware(n) if z else _machine_local(n)), None


# ---- repeat rules ----

def _until(v, zones, tzid):
    n = _naive(v)
    if v.strip().endswith("Z"):
        return n.replace(tzinfo=dt.timezone.utc)
    z = zones.get(tzid or "")
    return z.aware(n) if z else _machine_local(n)


def _months(y, m, step):
    m += step
    return y + (m - 1) // 12, (m - 1) % 12 + 1


def rule_starts(start_naive, rule, localize, stop_aware):
    """Every start of a series, as wall-clock times in its own zone localized by `localize`, from DTSTART on, until
    COUNT, UNTIL or `stop_aware`. COUNT counts from the first occurrence, so the walk always starts at DTSTART."""
    bad = [k for k in ("BYSETPOS", "BYWEEKNO", "BYYEARDAY", "BYHOUR", "BYMINUTE", "BYSECOND") if k in rule]
    if bad:
        raise Unsupported(",".join(bad))
    freq = rule.get("FREQ", "")
    step = max(1, int(rule.get("INTERVAL", "1") or 1))
    count = int(rule["COUNT"]) if rule.get("COUNT") else None
    until = rule.get("_until")
    byday = [t for t in (rule.get("BYDAY") or "").split(",") if t]
    bymd = [int(x) for x in (rule.get("BYMONTHDAY") or "").split(",") if x]
    bymonth = [int(x) for x in (rule.get("BYMONTH") or "").split(",") if x]
    tm = start_naive.time()
    n = 0

    def take(day):
        nonlocal n
        when = dt.datetime.combine(day, tm)
        if when < start_naive:
            return None
        aw = localize(when)
        if (until is not None and aw > until) or (count is not None and n >= count) or aw > stop_aware:
            return False
        n += 1
        return aw

    def month_days(y, m):
        if bymd:
            last = (dt.date(y + (m == 12), m % 12 + 1, 1) - dt.timedelta(days=1)).day
            return sorted(dt.date(y, m, d if d > 0 else last + 1 + d) for d in bymd if 1 <= (d if d > 0 else last + 1 + d) <= last)
        if byday:
            return sorted(set(d for t in byday for d in _nth_weekday(y, m, t)))
        try:
            return [dt.date(y, m, start_naive.day)]
        except ValueError:
            return []

    if freq == "DAILY":
        wds = set(WD[t[-2:]] for t in byday) if byday else None
        d = start_naive.date()
        while True:
            if (wds is None or d.weekday() in wds) and (not bymonth or d.month in bymonth):
                r = take(d)
                if r is False:
                    return
                if r:
                    yield r
            d += dt.timedelta(days=step)
            if localize(dt.datetime.combine(d, tm)) > stop_aware and count is None:
                return
    elif freq == "WEEKLY":
        wkst = WD.get(rule.get("WKST", "MO"), 0)
        wds = sorted(set(WD[t[-2:]] for t in byday) if byday else {start_naive.weekday()}, key=lambda w: (w - wkst) % 7)
        week0 = start_naive.date() - dt.timedelta(days=(start_naive.weekday() - wkst) % 7)
        k = 0
        while True:
            base = week0 + dt.timedelta(days=7 * step * k)
            if localize(dt.datetime.combine(base, tm)) > stop_aware + dt.timedelta(days=7):
                return
            for w in wds:
                r = take(base + dt.timedelta(days=(w - wkst) % 7))
                if r is False:
                    return
                if r:
                    yield r
            k += 1
    elif freq in ("MONTHLY", "YEARLY"):
        y, m = start_naive.year, start_naive.month
        while True:
            months = [m] if freq == "MONTHLY" else (bymonth or [start_naive.month])
            if dt.datetime(y, months[0], 1).replace(tzinfo=None) > (stop_aware.replace(tzinfo=None) + dt.timedelta(days=62)):
                return
            if freq == "MONTHLY" and bymonth and m not in bymonth:
                months = []
            for mo in months:
                for d in month_days(y, mo):
                    r = take(d)
                    if r is False:
                        return
                    if r:
                        yield r
            if freq == "MONTHLY":
                y, m = _months(y, m, step)
            else:
                y += step
    else:
        raise Unsupported("FREQ " + (freq or "(none)"))


# ---- the rows the two calendar files carry ----

def _first(ev, name):
    v = ev.get(name)
    return v[0] if v else ({}, "")


def _person(params, val, name_for):
    email = re.sub(r"(?i)^mailto:", "", (val or "").strip())
    cn = (params.get("CN") or "").strip()
    return name_for(email, cn if cn and "@" not in cn else "")


def _join(ev):
    for prop in ("X-GOOGLE-CONFERENCE", "URL"):
        v = _first(ev, prop)[1].strip()
        if v.startswith("https://"):
            return v
    for prop in ("LOCATION", "DESCRIPTION"):
        for u in URL_RE.findall(_text(_first(ev, prop)[1])):
            if any(h in u for h in JOIN_HOSTS):
                return u.rstrip(".,;")
    return None


def _eid_link(uid, calname, original_utc, tzname=""):
    """Google's own event link, rebuilt as its pages build it: base64 of the event id (with _<instant> on one instance of
    a series) and the calendar's address."""
    if not uid.endswith("@google.com") or "@" not in calname:
        return None
    eid = uid[:-len("@google.com")] + (("_" + original_utc.strftime("%Y%m%dT%H%M%SZ")) if original_utc else "")
    tok = base64.urlsafe_b64encode(("%s %s" % (eid, calname)).encode()).decode().rstrip("=")
    return "https://www.google.com/calendar/event?eid=%s&ctz=%s" % (tok, tzname or "America/Los_Angeles")


def events(text, first_day, days, name_for, skip_titles=()):
    """-> {calname, tzname, rows: [...], skipped: [...]}: every timed event that starts on first_day..first_day+days-1
    in this computer's zone, in the shape of the week file's rows, sorted by start."""
    cal = parse(text)
    zones = {k: Zone(v) for k, v in cal["tz"].items()}
    lo = dt.datetime.combine(first_day, dt.time()).astimezone()
    hi = lo + dt.timedelta(days=days)
    skip = [s.lower() for s in skip_titles if s]
    masters, moved, skipped = {}, {}, []
    for ev in cal["events"]:
        uid = _first(ev, "UID")[1].strip()
        if "RECURRENCE-ID" in ev:
            moved.setdefault(uid, []).append(ev)
        else:
            masters.setdefault(uid, []).append(ev)
    rows = []

    def row(ev, start, end, uid, original):
        title = _text(_first(ev, "SUMMARY")[1]).strip() or "(untitled)"
        if any(s in title.lower() for s in skip):
            return
        if _first(ev, "STATUS")[1].strip().upper() == "CANCELLED":
            return
        if not (lo <= start < hi):
            return
        org_p, org_v = _first(ev, "ORGANIZER")
        people = []
        for p, v in ev.get("ATTENDEE") or []:
            if (p.get("CUTYPE") or "INDIVIDUAL").upper() in ("RESOURCE", "ROOM"):
                continue
            nm = _person(p, v, name_for)
            if nm and nm not in people:
                people.append(nm)
        ls, le = start.astimezone(), end.astimezone()
        r = {"date": ls.date().isoformat(), "start": ls.isoformat(timespec="seconds"), "end": le.isoformat(timespec="seconds"),
             "title": title, "organizer": _person(org_p, org_v, name_for) if org_v else None,
             "attendees": [{"name": n} for n in people], "key": uid + ("@" + original.astimezone(dt.timezone.utc).strftime("%Y%m%dT%H%M%SZ") if original else "")}
        j = _join(ev)
        if j:
            r["join"] = j
        link = _eid_link(uid, cal["name"], original.astimezone(dt.timezone.utc) if original else None, cal["tzname"])
        if link:
            r["calendarLink"] = link
        if original and original.astimezone().date() != ls.date():
            r["originalDate"] = original.astimezone().date().isoformat()
        rows.append(r)

    def span(ev, start):
        ep, ev_end = _first(ev, "DTEND")
        if ev_end:
            end, _ = _when(ep, ev_end, zones)
            if end:
                return end
        dur = re.fullmatch(r"P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?", _first(ev, "DURATION")[1].strip() or "PT0S")
        if dur:
            d, h, m, s = (int(x or 0) for x in dur.groups())
            return start + dt.timedelta(days=d, hours=h, minutes=m, seconds=s)
        return start

    for uid, evs in masters.items():
        ev = evs[0]
        sp, sv = _first(ev, "DTSTART")
        if not sv:
            continue
        start, allday = _when(sp, sv, zones)
        if allday is not None:
            continue                                   # an all-day entry is not a timed event
        length = span(ev, start) - start
        rr = _first(ev, "RRULE")[1]
        if not rr:
            row(ev, start, start + length, uid, None)
            continue
        overridden = set()
        for o in moved.get(uid, []):
            op, ov = _first(o, "RECURRENCE-ID")
            ost, _ = _when(op, ov, zones)
            if ost:
                overridden.add(ost.astimezone(dt.timezone.utc))
        ex = set()
        for p, v in ev.get("EXDATE") or []:
            for one in v.split(","):
                w, _ = _when(p, one, zones)
                if w:
                    ex.add(w.astimezone(dt.timezone.utc))
        tzid = sp.get("TZID", "")
        zone = zones.get(tzid)
        localize = (lambda n: n.replace(tzinfo=dt.timezone.utc)) if sv.strip().endswith("Z") else (zone.aware if zone else _machine_local)
        wall = start.astimezone(dt.timezone.utc).replace(tzinfo=None) if sv.strip().endswith("Z") else _naive(sv)
        rule = _rule(rr)
        if rule.get("UNTIL"):
            rule["_until"] = _until(rule["UNTIL"], zones, tzid)
        try:
            starts = list(rule_starts(wall, rule, localize, hi))
        except (Unsupported, ValueError) as e:
            skipped.append("%s (%s)" % (_text(_first(ev, "SUMMARY")[1]).strip() or uid, e))
            continue
        for p, v in ev.get("RDATE") or []:
            for one in v.split(","):
                w, _ = _when(p, one, zones)
                if w:
                    starts.append(w)
        for s in starts:
            u = s.astimezone(dt.timezone.utc)
            if u in ex or u in overridden:
                continue
            row(ev, s, s + length, uid, s)
    for uid, evs in moved.items():
        for o in evs:
            sp, sv = _first(o, "DTSTART")
            op, ov = _first(o, "RECURRENCE-ID")
            start, allday = _when(sp, sv, zones) if sv else (None, None)
            original, _ = _when(op, ov, zones)
            if start is None or allday is not None:
                continue
            row(o, start, span(o, start), uid, original)
    rows.sort(key=lambda r: (r["start"], r["title"]))
    return {"calname": cal["name"], "tzname": cal["tzname"], "rows": rows, "skipped": skipped}


def write_files(brain, today_rel, week_rel, rows, first_day, days, tzname):
    """Write the two calendar files when what they hold changed. -> True when either was written."""
    now = dt.datetime.now().astimezone().isoformat(timespec="minutes")
    today = first_day.isoformat()
    by = "the viewer, from the calendar's secret iCal address (part_calendar.py)"
    week = {"schema": "brain-calendar-week/1", "writtenAt": now, "writtenBy": by, "timezone": tzname or "America/Los_Angeles",
            "from": today, "to": (first_day + dt.timedelta(days=days - 1)).isoformat(),
            "note": "Rewritten by the Brain Viewer every few minutes from the live calendar; the session recap and the night agent write the same shape.",
            "events": rows}
    tday = {"date": today, "writtenAt": now, "writtenBy": by, "timezone": week["timezone"],
            "events": [{k: v for k, v in r.items() if k != "date"} for r in rows if r["date"] == today]}
    wrote = False
    for rel, data, keys in ((week_rel, week, ("from", "to", "events")), (today_rel, tday, ("date", "events"))):
        ap = os.path.join(brain, rel.replace("/", os.sep))
        try:
            with open(ap, "r", encoding="utf-8-sig") as f:
                old = json.load(f)
        except (OSError, ValueError):
            old = {}
        if all(old.get(k) == data.get(k) for k in keys):
            continue
        tmp = ap + ".tmp"
        with open(tmp, "w", encoding="utf-8", newline="\n") as f:
            json.dump(data, f, indent=2, ensure_ascii=False)
            f.write("\n")
        os.replace(tmp, ap)
        wrote = True
    return wrote
