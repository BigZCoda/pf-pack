// reader-home.js -- the Reader's home (0.127.8, the owner's 11/16 ask).
// The menu's reader press used to land on one fixed document. With no document named, /reader is now a home: the
// documents most likely wanted next, in five sections, each a short list of rows, each row one press that opens the
// document in the Reader. A section with nothing in it is not drawn; each heading carries its count; the left column lists
// the sections as jump presses where a document has its outline. The frame paints first and the one read
// (GET /api/readerhome, part_readerhome.py) fills it after.
//   Continue reading          the documents last opened here or in the side panel, newest first, each at the section
//                             last looked at in this browser (else the one it was opened at)
//   Waiting for your review   the documents linked on your open tasks and questions, under the item they belong to,
//                             items in Today's order; a row carries the item's thread, so the Reader's thread fold shows
//   Your notes and questions  the documents with a note or a question on a passage, or an open question on a section
//   Written for you lately    the documents on the From Claude page's items, newest first, and a press to that page
//   The brain's own pages     the guide, the manual, What's new and the document the menu used to open
// On a document page the same file keeps the section the reader is on, in this browser's entry only (BV.readSeen keeps
// the open itself, once per open, in the brain's list too).
(function () {
  const { esc } = BV;
  const KEY = (BV.readSeen && BV.readSeen.KEY) || "bv.reader.recent";
  const SHOW = 8;
  const local = () => { try { const a = JSON.parse(localStorage.getItem(KEY) || "[]"); return Array.isArray(a) ? a.filter(x => x && x.path) : []; } catch (e) { return []; } };
  const localSave = a => { try { localStorage.setItem(KEY, JSON.stringify(a.slice(0, 20))); } catch (e) {} };
  const clip = (s, n) => { const t = String(s || "").replace(/\*\*|`/g, "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1) + "…" : t; };
  const plural = (n, one, many) => `${n} ${n === 1 ? one : many}`;
  const readerHref = (path, frag, thread) => `/reader?path=${encodeURIComponent(path)}` + (thread ? `&thread=${encodeURIComponent(thread)}` : "") + (frag ? "#" + frag : "");
  function when(iso) {
    const t = Date.parse(iso || ""); if (!t) return "";
    const d = new Date(t), now = new Date(), day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const n = Math.round((day(now) - day(d)) / 86400000);
    if (n <= 0) return "today";
    if (n === 1) return "yesterday";
    if (n < 7) return `${n} days ago`;
    return d.toLocaleDateString(undefined, { month: "short", day: "numeric" });
  }
  const dueWords = d => { if (!d) return ""; const t = Date.parse(d + "T12:00:00"); return t ? "due " + new Date(t).toLocaleDateString(undefined, { month: "short", day: "numeric" }) : "due " + d; };

  const SECTIONS = [
    { id: "continue", name: "Continue reading" },
    { id: "review", name: "Waiting for your review" },
    { id: "notes", name: "Your notes and questions" },
    { id: "written", name: "Written for you lately" },
    { id: "own", name: "The brain's own pages" },
  ];

  // one document row: the name is the press, the line under it says where or when
  const row = (href, title, meta, extra) => `<li><a class="rh-row" href="${esc(href)}"${extra || ""}><span class="t">${esc(title)}</span>${meta ? `<span class="m">${meta}</span>` : ""}</a></li>`;

  function continueRows(j) {
    const titles = j.titles || {}, byPath = new Map();
    for (const r of j.recent || []) byPath.set(r.path, Object.assign({}, r));
    for (const l of local()) {
      const s = byPath.get(l.path);
      if (!s) { if (titles[l.path]) byPath.set(l.path, Object.assign({}, l, { title: titles[l.path] })); continue; }
      if ((l.at || "") > (s.at || "")) s.at = l.at;
      if (l.section) { s.section = l.section; s.sectionTitle = l.sectionTitle || s.sectionTitle; }   // this browser saw where you stopped
    }
    return [...byPath.values()].sort((a, b) => String(b.at || "").localeCompare(String(a.at || ""))).slice(0, SHOW);
  }

  function sectionHTML(id, name, count, body, foot) {
    return `<section class="rh-sec" id="rh-${id}" data-rh="${id}"><h2>${esc(name)} <span class="rh-n">${count}</span></h2>${body}${foot || ""}</section>`;
  }

  function build(j) {
    const out = {};
    const cont = continueRows(j);
    if (cont.length) out.continue = { count: cont.length, html: `<ul class="rh-list">${cont.map(r => row(readerHref(r.path, r.section),
      r.title || r.path.split("/").pop(), [r.section ? `at ${esc(r.sectionTitle || r.section.split("~")[0].replace(/-/g, " "))}` : "", esc(when(r.at))].filter(Boolean).join(" · "))).join("")}</ul>` };

    // The order is what to read next, not every open item by age: the items picked for the top of Today, then what is due
    // from today on (soonest first), then what is overdue (the most recent first), then the undated (newest first). The
    // first REVIEW_SHOWN items are drawn; the rest wait behind one press, so the section stays a short list to act on.
    const REVIEW_SHOWN = 6;
    const d0 = new Date(), today = `${d0.getFullYear()}-${String(d0.getMonth() + 1).padStart(2, "0")}-${String(d0.getDate()).padStart(2, "0")}`;
    const band = g => g.picked != null ? 0 : g.item.due ? (g.item.due >= today ? 1 : 2) : 3;
    const groups = (j.review || []).slice().sort((a, b) => band(a) - band(b)
      || (band(a) === 0 ? a.picked - b.picked : band(a) === 1 ? a.item.due.localeCompare(b.item.due)
        : band(a) === 2 ? b.item.due.localeCompare(a.item.due) : String(b.item.created || "").localeCompare(String(a.item.created || ""))));
    if (groups.length) {
      const one = g => {
        const i = g.item, ref = `${encodeURIComponent(i.project || "")}/${encodeURIComponent(i.id)}`, th = g.thread && g.thread.subject;
        const itemHref = th ? `/thread?subject=${encodeURIComponent(th)}&item=${ref}` : `/thread?item=${ref}`;
        const meta = [g.picked != null ? "up first today" : "", i.kind === "question" ? "question" : "task", dueWords(i.due), g.thread && g.thread.name ? esc(g.thread.name) : ""].filter(Boolean).join(" · ");
        return `<div class="rh-group"><a class="rh-item" href="${esc(itemHref)}" title="open this item's page"><span class="t">${esc(clip(i.text, 110))}</span><span class="m">${meta}</span></a>`
          + `<ul class="rh-list">${g.docs.map(d => row(readerHref(d.path, d.frag, th), d.title, esc(d.path))).join("")}</ul></div>`;
      };
      const first = groups.slice(0, REVIEW_SHOWN), rest = groups.slice(REVIEW_SHOWN);
      out.review = { count: rest.length ? `${first.length} of ${groups.length}` : groups.length, html: first.map(one).join("")
        + (rest.length ? `<p class="rh-more"><button type="button" class="btn" data-rhrest title="show every open item of yours that has a document">the other ${rest.length}</button></p><div class="rh-rest" hidden>${rest.map(one).join("")}</div>` : "") };
    }

    const marks = j.marks || [];
    if (marks.length) out.notes = { count: marks.length, html: `<ul class="rh-list">${marks.map(d => row(readerHref(d.path),
      d.title, [d.notes ? plural(d.notes, "note", "notes") : "", d.questions ? plural(d.questions, "question", "questions") : "", d.tasks ? plural(d.tasks, "task", "tasks") : ""].filter(Boolean).join(" · "))).join("")}</ul>` };

    const w = j.written || {}, wi = w.items || [];
    if (wi.length) out.written = { count: (w.total || 0) > wi.length ? `${wi.length} of ${w.total}` : wi.length, html: `<ul class="rh-list">${wi.map(d => row(readerHref(d.path), d.title, esc(when(d.at)))).join("")}</ul>`,
      foot: `<p class="rh-more"><a class="btn" href="/from-claude">${(w.total || 0) > wi.length ? `the other ${w.total - wi.length} on From Claude` : "From Claude"}</a></p>` };

    const own = j.own || [];
    if (own.length) out.own = { count: own.length, html: `<ul class="rh-list">${own.map(o => row(o.href || readerHref(o.path), o.title,
      o.kind === "manual" ? "the brain and the viewer, chapter by chapter" : o.kind === "whatsnew" ? "what changed in the viewer, newest first" : o.kind === "landing" ? "the viewer's build document" : "the guide")).join("")}</ul>` };
    return out;
  }

  let ST = null;
  function paint(j) {
    const parts = build(j), body = document.getElementById("rhbody"); if (!body) return;
    const fresh = !parts.continue && !parts.review && !parts.notes && !parts.written;
    body.innerHTML = (fresh ? `<p class="rh-fresh">Documents appear here as they are opened.</p>` : "")
      + SECTIONS.filter(s => parts[s.id]).map(s => sectionHTML(s.id, s.name, parts[s.id].count, parts[s.id].html, parts[s.id].foot)).join("");
    const ol = document.querySelector("#outline .rh-jumps");
    if (ol) ol.innerHTML = SECTIONS.filter(s => parts[s.id]).map(s => `<button type="button" class="ol" data-rhgo="${s.id}" title="go to ${esc(s.name)}"><span class="n">${esc(s.name)}</span><span class="rh-n">${parts[s.id].count}</span></button>`).join("");
    if (BV.glossary && BV.glossary.scan) { try { BV.glossary.scan(body); } catch (e) {} }
  }

  async function start(opts) {
    ST = opts || {};
    document.title = "Reader";
    document.body.classList.add("rhome");
    const crumb = document.getElementById("crumb"); if (crumb) crumb.textContent = "home";
    const rail = document.getElementById("rail");
    if (rail) rail.innerHTML = `<div class="outline" id="outline"><h2 class="fold" data-fold="outline" role="button" tabindex="0" aria-expanded="true" title="fold this section"><span class="tw">▾</span>On this page</h2><div class="rh-jumps"></div></div>`;
    const main = document.getElementById("main");
    main.innerHTML = `<div class="page rh-page">
      <div class="dochead">
        <span class="rh-title">Your documents</span>
        <span class="status-line" id="status"></span>
        <form id="findform"><input type="search" name="q" placeholder="search the brain…" autocomplete="off" spellcheck="false" title="every live brain file by name and by text; a hit opens here at its line"><button class="btn" type="submit">find</button></form>
      </div>
      <div class="findhits" id="findhits"></div>
      <div id="rhbody"><p class="meta">reading…</p></div>
    </div>`;
    if (typeof ST.wireFind === "function") ST.wireFind();
    const paths = local().map(l => encodeURIComponent(l.path)).join(",");
    let j;
    try {
      const r = await fetch(`/api/readerhome?landing=${encodeURIComponent(ST.landing || "")}${paths ? "&paths=" + paths : ""}`);
      j = await r.json();
      if (!r.ok) throw new Error(j.error || r.status);
    } catch (e) {
      const b = document.getElementById("rhbody"); if (b) b.innerHTML = `<p class="meta">Could not read your documents: ${esc(e.message)}</p>`;
      return;
    }
    paint(j);
  }

  // the press under the first review items shows the rest in place
  document.addEventListener("click", e => {
    const m = e.target.closest("[data-rhrest]"); if (!m) return;
    const rest = m.closest("section").querySelector(".rh-rest"); if (rest) rest.hidden = false;
    m.parentElement.remove();
  });

  // a jump press in the left column brings its section to the top
  document.addEventListener("click", e => {
    const b = e.target.closest("[data-rhgo]"); if (!b) return;
    const s = document.getElementById("rh-" + b.dataset.rhgo); if (!s) return;
    const main = document.getElementById("main");
    main.scrollTop += s.getBoundingClientRect().top - main.getBoundingClientRect().top - 8;
    for (const x of document.querySelectorAll("#outline [data-rhgo]")) x.classList.toggle("on", x === b);
  });

  // ---- on a document: the open is kept once, then the section the eye is on is kept in this browser's entry ----
  function opened(path, section) {
    if (!path || !BV.isDoc(path) || !BV.readSeen) return;
    const t = section ? document.querySelector(`#outline .ol[data-go="${CSS.escape(section)}"] .n`) : null;
    BV.readSeen(path, section || "", t ? t.textContent.trim() : "");
    let tick = 0;
    const keep = () => {
      const on = document.querySelector("#outline .ol.on"); if (!on || !on.dataset.go) return;
      const a = local(), k = a.findIndex(x => x.path === path); if (k < 0) return;
      const n = on.querySelector(".n");
      if (a[k].section === on.dataset.go) return;
      a[k] = Object.assign({}, a[k], { section: on.dataset.go, sectionTitle: n ? n.textContent.trim() : "" });
      localSave(a);
    };
    const main = document.getElementById("main");
    if (main) main.addEventListener("scroll", () => { clearTimeout(tick); tick = setTimeout(keep, 700); }, { passive: true });
    window.addEventListener("hashchange", () => setTimeout(keep, 50));
  }

  BV.readerHome = { start, opened, build };
})();
