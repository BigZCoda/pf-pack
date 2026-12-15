# part_guard.py -- loaded into serve.py's namespace by load_part (0.127.10). It adds its own routes to ROUTE_ROWS, and
# do_GET, do_PUT and do_POST call request_guard() before they do anything else.
#
# ---- who may ask this viewer anything (0.127.10, 2026-11-16, on the owner's yes after a safety audit) ----
# Until 0.127.10 the server checked neither where a request came from nor which name it was asked under, and the handlers
# read a body as JSON whatever its type. So a page on any website open in the browser could send a write here (a plain
# form, as text or multipart, needs no permission from the browser): start a chat turn, file a battery note as from the
# owner, put a batch in the answers inbox. A website could also point its own name at 127.0.0.1 (DNS rebinding) and read
# through GET what the pages read. And started with --host 0.0.0.0, every route was open to anyone on the same network.
# Two checks, in ONE function called at the top of every do_* method, so no route can skip them:
#
# 1. THE REQUEST GUARD (every mode; nobody types anything):
#    - The Host header names this viewer: 127.0.0.1, localhost or [::1] with its port; when the viewer listens on the
#      network, also the address the request arrived on, this computer's other addresses, its name (name.local, the full
#      name) with the port; and the names in the `viewer_hosts` setting and REPLIT_DEV_DOMAIN, for a viewer reached
#      through a proxy (a name listed with no port takes any port). Anything else is refused: that is the rebinding
#      defense, on GET as on every other verb. A request with no Host header is taken only from this computer.
#    - A write (POST, PUT, DELETE) is refused when Sec-Fetch-Site says cross-site, or when an Origin header is present
#      and is not this request's own Host (Origin "null", which a sandboxed frame sends, included).
#    - A GET of /api/ is refused when Sec-Fetch-Site says cross-site and the page is not being opened (Sec-Fetch-Mode is
#      not navigate): another site's <img> or <script> cannot make a read with a side effect. A link from elsewhere
#      still opens a page.
#    A request with no Origin and no Sec-Fetch-* header is a script (the tests, curl from the SessionStart hook, the
#    urllib callers in skills/, the headless children) and passes. No CORS header is ever sent.
#
# 2. THE SIGN-IN FOR OTHER DEVICES (only for a request that does not come from this computer):
#    "This computer" is a request whose client address is a loopback address or the very address it arrived on (a
#    device elsewhere cannot open a connection from this computer's own address), asked under a loopback name or one of
#    this computer's addresses. A NAME, even on this computer, asks for the code once: someone on the network can point
#    a name somewhere else, an address they cannot.
#    - Anything else needs the cookie bv_device. Without it a page gets the sign-in page (signin.html, one field), an
#      /api/ call or a write 401 JSON. The sign-in page's own look files and the sun pass, nothing else.
#    - The code: 8 characters from an alphabet with no 0, O, 1, I or L, made the first time the viewer listens on the
#      network (main()), or the first time a device asks, kept in viewer/device-signin.json with the devices signed in,
#      each as a SHA-256 of its token, never the token. That file is a key file: in NEVER_READ, in the brain's
#      .gitignore (written there before the file is, as the sharing sign-in is), never served to a page from another
#      device. The Settings page shows the code under This viewer, on this computer only (GET /api/viewer/devices answers
#      another device {here: false} and nothing else).
#    - POST /api/viewer/signin {"code"} with the right code sets bv_device, a long random token: HttpOnly,
#      SameSite=Strict, Path=/, ninety days, and the server forgets a device after ninety days too. Five wrong codes in
#      a minute from one address and that address waits out the minute, the right code included.
#    - POST /api/viewer/devices/new {"confirm": "new"} (this computer only, JSON) makes a new code and forgets every
#      device, so each one signs in again. The viewer on 8765 and the one started for the network on another port read
#      the same file, each read keyed on the file's time and size, so a new code made on either signs devices out of both.
#    The guard keeps nothing else: the wrong tries are in memory and go with the process.
import hmac
import ipaddress
import secrets

DEVICE_SIGNIN_REL = USER_REL + "/device-signin.json"
DEVICE_COOKIE = "bv_device"
DEVICE_DAYS = 90                      # how long a device stays signed in, in its cookie and on the server
DEVICE_KEEP = 50                      # the newest sign-ins kept; an older one signs in again
DEVICE_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"   # no 0 or O, no 1, I or L
DEVICE_CODE_LEN = 8
SIGNIN_TRIES = 5                      # wrong codes from one address ...
SIGNIN_WINDOW = 60                    # ... within this many seconds, and it waits
GUARD_DRAIN_MAX = 64 * 1024 * 1024    # a refused write's body is read off the socket up to this, so the answer arrives
LOOPBACK_NAMES = {"127.0.0.1", "localhost", "::1"}
SIGNIN_OPEN_GET = {"/static/viewer-tokens.css", "/static/sun-favicon.png", "/static/sun-mark.png", "/favicon.ico"}
SIGNIN_OPEN_POST = {"/api/viewer/signin"}
DEVICE_ABOUT = ("The code your other devices sign in to this viewer with, and the devices signed in, each kept as a hash. "
                "Made the first time the viewer listened on the network; a new code from the Settings page signs every "
                "device out. A key file: it stays on this computer.")
GUARD_WORDS = {
    "host": "This viewer answers only at its own address.",
    "write": "This viewer takes changes only from its own pages.",
    "read": "This viewer answers only its own pages.",
    "signin": "Sign in first: type the code shown on your computer's Settings page.",
}

_DEV_LOCK = threading.Lock()
_DEV_CACHE = {"key": None, "data": None}
_SIGNIN_FAILS = {}                    # an address -> the times of its wrong codes in the last SIGNIN_WINDOW seconds
_SIGNIN_LOCK = threading.Lock()
_MACHINE = {"at": 0.0, "names": frozenset(), "ips": frozenset()}


# ---------------------------------------------------------------- reading a request's names

def _hdr(headers, name):
    """One header's value, '' when absent. The handler's headers are case-blind; a plain dict (a test) is searched."""
    if headers is None:
        return ""
    v = None
    try:
        v = headers.get(name)
    except Exception:                                         # noqa: BLE001
        v = None
    if v is None and isinstance(headers, dict):
        low = name.lower()
        v = next((val for k, val in headers.items() if str(k).lower() == low), None)
    return str(v or "").strip()


def split_host(value):
    """A Host header -> (name, port). The name lower case without a trailing dot; the port an int, None when absent,
    -1 when it is not a number (so it matches nothing). '[::1]:8765' -> ('::1', 8765)."""
    v = (value or "").strip().lower()
    if not v:
        return "", None
    if v.startswith("["):
        end = v.find("]")
        if end < 0:
            return v, -1
        name, rest = v[1:end], v[end + 1:]
        port = rest[1:] if rest.startswith(":") else ""
    elif v.count(":") == 1:
        name, port = v.split(":")
    else:
        name, port = v, ""                                    # a bare name, or a bare IPv6 address
    name = name.rstrip(".")
    if not port:
        return name, None
    return (name, int(port)) if port.isdigit() else (name, -1)


def _origin_point(origin):
    """An Origin header -> (name, port), the port filled in from the scheme; None for 'null' or anything unreadable."""
    try:
        p = urllib.parse.urlsplit((origin or "").strip())
        port = p.port
    except ValueError:
        return None
    if p.scheme not in ("http", "https") or not p.hostname:
        return None
    return p.hostname.lower().rstrip("."), port or (443 if p.scheme == "https" else 80)


def same_origin(origin, host_value):
    """Is this Origin the request's own Host? A Host with no port is a proxy's default port, 80 or 443."""
    o = _origin_point(origin)
    if not o or not host_value:
        return False
    hn, hp = split_host(host_value)
    if o[0] != hn:
        return False
    return o[1] in (80, 443) if hp is None else o[1] == hp


def bound_to_network(bound):
    """Does a server bound to this address listen beyond this computer? 127.x and ::1 do not; 0.0.0.0, '' and an
    address on the network do."""
    b = str(bound or "").strip().lower()
    return not (b in ("localhost", "::1") or b.startswith("127."))


def machine_names():
    """(names, addresses) of this computer, lower case, read again once a minute: its name, name.local and its full
    name; every address its name resolves to, and the address it reaches the network from."""
    now = time.time()
    if now - _MACHINE["at"] < 60:
        return _MACHINE["names"], _MACHINE["ips"]
    names, ips = set(), set()
    try:
        hn = (socket.gethostname() or "").lower()
        if hn:
            names.update({hn, hn + ".local"})
            fq = (socket.getfqdn() or "").lower().rstrip(".")
            if fq:
                names.add(fq)
            for _fam, _t, _p, _c, sa in socket.getaddrinfo(hn, None):
                ips.add(str(sa[0]).split("%")[0].lower())
    except OSError:
        pass
    lan = lan_address()
    if lan:
        ips.add(lan)
    names -= ips
    names -= LOOPBACK_NAMES
    _MACHINE.update(at=now, names=frozenset(names), ips=frozenset(ips))
    return _MACHINE["names"], _MACHINE["ips"]


def lan_address():
    """The address this computer reaches its network from, or None (a UDP connect sends nothing)."""
    s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
    try:
        s.connect(("10.255.255.255", 1))
        ip = s.getsockname()[0]
        return None if ip.startswith("127.") or ip == "0.0.0.0" else ip
    except OSError:
        return None
    finally:
        s.close()


def extra_hosts():
    """The names a proxy may ask under: the `viewer_hosts` setting (a list, or one name) and REPLIT_DEV_DOMAIN."""
    raw = SETTINGS.get("viewer_hosts") or []
    raw = [raw] if isinstance(raw, str) else list(raw) if isinstance(raw, (list, tuple)) else []
    env = os.environ.get("REPLIT_DEV_DOMAIN", "").strip()
    if env:
        raw.append(env)
    return [split_host(str(x)) for x in raw if str(x).strip()]


def host_allowed(host_value, port, network, local_ip=""):
    """Is this Host header one of this viewer's own names, with its port?"""
    hn, hp = split_host(host_value)
    if not hn:
        return False
    for en, ep in extra_hosts():
        if hn == en and (ep is None or hp == ep):
            return True
    if hp != port and not (hp is None and port == 80):
        return False
    if hn in LOOPBACK_NAMES:
        return True
    if not network:
        return False
    if local_ip and hn == str(local_ip).lower():
        return True
    names, ips = machine_names()
    return hn in ips or hn in names


def from_this_computer(client_ip, local_ip, host_value):
    """Does this request come from the computer the viewer runs on (see the head of this file)?"""
    cip = str(client_ip or "").split("%")[0]
    try:
        loop = ipaddress.ip_address(cip).is_loopback
    except ValueError:
        return False
    if not (loop or (local_ip and cip == str(local_ip).split("%")[0])):
        return False
    if not host_value:
        return True                                           # a script with no Host header, from here
    hn, _hp = split_host(host_value)
    if hn in LOOPBACK_NAMES:
        return True
    try:
        ipaddress.ip_address(hn)
    except ValueError:
        return False                                          # a name: it signs in once, even here
    return hn == str(local_ip or "").lower() or hn in machine_names()[1]


# ---------------------------------------------------------------- the decision, and the one function every do_* calls

def guard_decide(verb, path, headers, client_ip, local_ip, port, network):
    """None to let the request through, else (status, kind, words): kind "json" for a JSON refusal, "signin" for the
    sign-in page. Pure but for the sign-in file it reads, so a test can call it with any client address."""
    host = _hdr(headers, "Host")
    here = from_this_computer(client_ip, local_ip, host)
    if host:
        if not host_allowed(host, port, network, local_ip):
            return 403, "json", GUARD_WORDS["host"]
    elif not here:
        return 403, "json", GUARD_WORDS["host"]
    site = _hdr(headers, "Sec-Fetch-Site").lower()
    if verb != "GET":
        origin = _hdr(headers, "Origin")
        if site == "cross-site" or (origin and not same_origin(origin, host)):
            return 403, "json", GUARD_WORDS["write"]
    elif site == "cross-site" and path.startswith("/api/") and _hdr(headers, "Sec-Fetch-Mode").lower() != "navigate":
        return 403, "json", GUARD_WORDS["read"]
    if here or device_cookie_ok(_hdr(headers, "Cookie")):
        return None
    if verb == "GET" and (path in SIGNIN_OPEN_GET or (path.startswith("/static/%s/" % LOOKS_DIR) and path.endswith(".css"))):
        return None
    if verb == "POST" and path in SIGNIN_OPEN_POST:
        return None
    if verb == "GET" and not path.startswith("/api/"):
        return 401, "signin", ""
    return 401, "json", GUARD_WORDS["signin"]


def _guard_point(h):
    """(client address, the address the request arrived on, the server's port, whether it listens on the network)"""
    try:
        local_ip = str(h.connection.getsockname()[0])
    except Exception:                                         # noqa: BLE001
        local_ip = ""
    addr = h.server.server_address
    return str(h.client_address[0]), local_ip, int(addr[1]), bound_to_network(addr[0])


def request_is_here(h):
    """Is this handler's request from the computer the viewer runs on?"""
    cip, local_ip, _port, _net = _guard_point(h)
    return from_this_computer(cip, local_ip, _hdr(h.headers, "Host"))


def _guard_send(h, code, body, ctype="application/json; charset=utf-8", extra=()):
    """An answer with headers of its own (a cookie), outside H._send, which starts nothing for a refusal."""
    if isinstance(body, (dict, list)):
        body = json.dumps(body, ensure_ascii=False).encode("utf-8")
    elif isinstance(body, str):
        body = body.encode("utf-8")
    h.send_response(code)
    h.send_header("Content-Type", ctype)
    h.send_header("Content-Length", str(len(body)))
    h.send_header("Cache-Control", "no-store")
    for k, v in extra:
        h.send_header(k, v)
    h.end_headers()
    h.wfile.write(body)


def _guard_drain(h):
    """Read a refused write's body off the socket, so the client gets the refusal and not a reset connection."""
    try:
        n = int(h.headers.get("Content-Length") or 0)
    except (TypeError, ValueError):
        n = 0
    if n <= 0 or n > GUARD_DRAIN_MAX:
        return
    while n > 0:
        chunk = h.rfile.read(min(n, 1 << 20))
        if not chunk:
            break
        n -= len(chunk)


def signin_page():
    """The sign-in page a device that is not signed in gets in place of any page, in the person's own look."""
    with open(os.path.join(HERE, "signin.html"), "r", encoding="utf-8") as f:
        return look_head(f.read())


def request_guard(h, verb):
    """THE GUARD (0.127.10): called first in every do_* method. True when it has answered the request itself (a
    refusal, or the sign-in page), and the method returns at once; False to go on to the routes."""
    try:
        path = urllib.parse.urlsplit(h.path).path
        cip, local_ip, port, network = _guard_point(h)
        out = guard_decide(verb, path, h.headers, cip, local_ip, port, network)
    except Exception as e:                                    # noqa: BLE001 -- closed, never open, on a fault of its own
        network, port = False, 0
        out = (500, "json", "The viewer could not check this request (%s: %s)." % (type(e).__name__, e))
    if out is None:
        return False
    code, kind, words = out
    if verb != "GET":
        _guard_drain(h)
    try:
        if kind == "signin":
            try:
                device_code_ensure(port if network else None)   # so this computer's Settings page has a code to show
            except OSError as e:
                sys.stderr.write("could not keep the sign-in code (%s)\n" % e)
            return _guard_send(h, code, signin_page(), "text/html; charset=utf-8") or True
        body = {"error": words}
        if code == 401:
            body["signin"] = True
        _guard_send(h, code, body)
    except (BrokenPipeError, ConnectionResetError):
        pass
    return True


# ---------------------------------------------------------------- the code and the devices

def _dev_path():
    return os.path.join(BRAIN, DEVICE_SIGNIN_REL.replace("/", os.sep))


def _code_clean(s):
    return re.sub(r"[^A-Z0-9]", "", str(s or "").upper())


def code_shown(code):
    c = _code_clean(code)
    return c[:4] + "-" + c[4:] if len(c) == 8 else c


def _new_code(old=""):
    while True:
        c = "".join(secrets.choice(DEVICE_CODE_ALPHABET) for _ in range(DEVICE_CODE_LEN))
        if c != old:
            return c


def device_read():
    """The sign-in file as a dict, or None when there is none (or it does not read). Read again only when its time or
    size changed, so the viewer for the network sees a new code made from the other one."""
    ap = _dev_path()
    try:
        st = os.stat(ap)
    except OSError:
        return None
    key = (st.st_mtime_ns, st.st_size)
    if _DEV_CACHE["key"] == key:
        return _DEV_CACHE["data"]
    try:
        with open(ap, "r", encoding="utf-8-sig") as f:
            d = json.load(f)
    except (OSError, ValueError):
        d = None
    d = d if isinstance(d, dict) and len(_code_clean(d.get("code"))) == DEVICE_CODE_LEN else None
    _DEV_CACHE.update(key=key, data=d)
    return d


def _dev_keep_out_of_git():
    """The sign-in file is a key file: in a brain that is a git folder, its .gitignore names it (and the temporary name
    it is written through) before it is written. A .gitignore that already keeps viewer/ out is left alone."""
    if not os.path.exists(os.path.join(BRAIN, ".git")):
        return
    gi = os.path.join(BRAIN, ".gitignore")
    want = DEVICE_SIGNIN_REL + "*"
    try:
        have = open(gi, "r", encoding="utf-8-sig").read() if os.path.isfile(gi) else ""
        lines = {ln.strip() for ln in have.splitlines()}
        if lines & {want, USER_REL + "/", USER_REL, "/" + USER_REL + "/", "/" + USER_REL}:
            return
        with open(gi, "a", encoding="utf-8", newline="\n") as f:
            f.write(("" if not have or have.endswith("\n") else "\n")
                    + "# the code other devices sign in to the viewer with, and their sign-ins: a key file, never committed\n"
                    + want + "\n")
    except OSError:
        pass


def _dev_write(d):
    ap = _dev_path()
    os.makedirs(os.path.dirname(ap), exist_ok=True)
    _dev_keep_out_of_git()
    tmp = ap + ".tmp"
    with open(tmp, "w", encoding="utf-8", newline="\n") as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
        f.write("\n")
    for i in range(10):                                       # the other viewer may hold it open for a read
        try:
            os.replace(tmp, ap)
            break
        except PermissionError:
            if i == 9:
                raise
            time.sleep(0.05)
    try:
        os.chmod(ap, 0o600)
    except OSError:
        pass
    _DEV_CACHE.update(key=None, data=None)


def _now_iso():
    return dt.datetime.now().isoformat(timespec="seconds")


def device_code_ensure(port=None):
    """The sign-in record, made with a new code when there is none. `port`, when given, is the port the viewer for the
    network listens on, kept so this computer's Settings page can say which address to open."""
    with _DEV_LOCK:
        d = device_read()
        if d and (port is None or d.get("port") == port):
            return d
        d = dict(d) if d else {"_about": DEVICE_ABOUT, "code": _new_code(), "madeAt": _now_iso(), "devices": []}
        if port is not None:
            d["port"] = int(port)
        _dev_write(d)
        return d


def device_code_new():
    """A new code, and every device forgotten."""
    with _DEV_LOCK:
        old = device_read() or {}
        d = {"_about": DEVICE_ABOUT, "code": _new_code(_code_clean(old.get("code"))), "madeAt": _now_iso(), "devices": []}
        if old.get("port"):
            d["port"] = old["port"]
        _dev_write(d)
        return d


def _token_hash(tok):
    return hashlib.sha256(("bv-device:" + tok).encode("utf-8")).hexdigest()


def _cookie_value(cookie_header, name):
    for part in (cookie_header or "").split(";"):
        k, _sep, v = part.strip().partition("=")
        if k == name:
            return v.strip().strip('"')
    return ""


def _live_devices(d):
    cutoff = dt.datetime.now() - dt.timedelta(days=DEVICE_DAYS)
    out = []
    for e in (d or {}).get("devices") or []:
        if not isinstance(e, dict) or not e.get("hash"):
            continue
        try:
            at = dt.datetime.fromisoformat(str(e.get("at")))
        except ValueError:
            continue
        if at >= cutoff:
            out.append(e)
    return out


def device_cookie_ok(cookie_header):
    """Does this Cookie header carry the token of a device signed in within the last ninety days?"""
    tok = _cookie_value(cookie_header, DEVICE_COOKIE)
    if not tok or not 20 <= len(tok) <= 200:
        return False
    d = device_read()
    if not d:
        return False
    want = _token_hash(tok)
    ok = False
    for e in _live_devices(d):
        ok = hmac.compare_digest(str(e["hash"]), want) or ok
    return ok


def device_signin(addr, code):
    """One try at the code from one address -> (status, answer, token or None)."""
    now = time.time()
    with _SIGNIN_LOCK:
        if len(_SIGNIN_FAILS) > 1000:                         # forget the addresses whose minute is over
            for a in [a for a, ts in _SIGNIN_FAILS.items() if not ts or now - ts[-1] >= SIGNIN_WINDOW]:
                _SIGNIN_FAILS.pop(a, None)
        fails = [t for t in _SIGNIN_FAILS.get(addr, []) if now - t < SIGNIN_WINDOW]
        _SIGNIN_FAILS[addr] = fails
        if len(fails) >= SIGNIN_TRIES:
            wait = max(1, int(SIGNIN_WINDOW - (now - fails[0]) + 0.999))
            return 429, {"error": "Too many wrong codes. Wait %s, then try again." % (
                "a minute" if wait > 50 else "%d seconds" % wait), "wait": wait}, None
    given = _code_clean(code)
    if not given:
        return 400, {"error": "Type the code first."}, None
    d = device_read() or device_code_ensure()
    if not hmac.compare_digest(given.encode("ascii", "replace"), _code_clean(d.get("code")).encode("ascii")):
        with _SIGNIN_LOCK:
            _SIGNIN_FAILS.setdefault(addr, []).append(now)
            left = SIGNIN_TRIES - len([t for t in _SIGNIN_FAILS[addr] if now - t < SIGNIN_WINDOW])
        return 401, {"error": "That is not the code on your computer's Settings page. Check it and try again.",
                     "left": max(0, left)}, None
    tok = secrets.token_urlsafe(32)
    with _DEV_LOCK:
        d = device_read() or d
        if _code_clean(d.get("code")) != given:               # a new code was made in between
            return 401, {"error": "The code was just changed on your computer. Type the new one.", "left": SIGNIN_TRIES}, None
        devices = _live_devices(d) + [{"hash": _token_hash(tok), "at": _now_iso()}]
        _dev_write(dict(d, devices=devices[-DEVICE_KEEP:]))
    with _SIGNIN_LOCK:
        _SIGNIN_FAILS.pop(addr, None)
    return 200, {"ok": True}, tok


def devices_state(h):
    """What this computer's Settings page shows under This viewer: the code, the address to open on the other device,
    whether the viewer for the network is running, how many devices are signed in."""
    _cip, _lip, port, network = _guard_point(h)
    d = device_read()
    if not d:
        return {"ok": True, "here": True, "network": network, "code": None, "devices": 0}
    net_port = port if network else d.get("port")
    lan = lan_address()
    out = {"ok": True, "here": True, "network": network, "code": code_shown(d.get("code")),
           "devices": len(_live_devices(d)), "madeAt": d.get("madeAt")}
    if net_port:
        out["address"] = "http://%s:%d" % (lan or socket.gethostname().lower(), int(net_port))
        out["running"] = True if network else port_answers(int(net_port))
    return out


# ---------------------------------------------------------------- the routes

def _post_api_viewer_signin(self, u, q, body):
    # POST /api/viewer/signin {"code": "<the code on this computer's Settings page>"}
    # 0.127.10: a device elsewhere on the network signs in once; the right code sets bv_device for ninety days
    try:
        data = json.loads(body or "{}")
    except ValueError:
        data = {}
    data = data if isinstance(data, dict) else {}
    code, out, tok = device_signin(str(self.client_address[0]), data.get("code"))
    extra = [("Set-Cookie", "%s=%s; Path=/; Max-Age=%d; HttpOnly; SameSite=Strict" % (DEVICE_COOKIE, tok, DEVICE_DAYS * 86400))] if tok else []
    _guard_send(self, code, out, extra=extra)


def _get_api_viewer_devices(self, u, q, body):
    # GET /api/viewer/devices
    # 0.127.10: the code other devices sign in with, for this computer's Settings page; another device gets {here: false}
    if not request_is_here(self):
        return self._send(200, {"ok": True, "here": False})
    return self._send(200, devices_state(self))


def _post_api_viewer_devices_new(self, u, q, body):
    # POST /api/viewer/devices/new {"confirm": "new"}
    # 0.127.10: a new code, and every device signed out; on this computer only, and only as JSON
    if not request_is_here(self):
        return self._send(403, {"error": "A new code can be made only on the computer the viewer runs on."})
    try:
        data = json.loads(body or "{}") or {}
    except ValueError:
        data = {}
    if "application/json" not in (self.headers.get("Content-Type") or "").lower() or not isinstance(data, dict) \
            or data.get("confirm") != "new":
        return self._send(400, {"error": 'send {"confirm": "new"} as JSON'})
    device_code_new()
    return self._send(200, devices_state(self))


ROUTE_ROWS.extend([
    ('POST', "exact", ('/api/viewer/signin',), _post_api_viewer_signin),
    ('GET', "exact", ('/api/viewer/devices',), _get_api_viewer_devices),
    ('POST', "exact", ('/api/viewer/devices/new',), _post_api_viewer_devices_new),
])
