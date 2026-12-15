// item-draw.js -- the shared drawing of an item from its kind's layout (viewer 0.135.0, 2026-11-25).
//
// The four editable layout layers
// (deliverables/anatomy-layout-layer-plan-2026-11-25.md): a kind's readme, its entry in the Anatomy, its layout, its items.
// A layout is a list of blocks, [{block, on, open?}], in the order they are drawn; GET /api/person carries the person card's
// (the member's own, viewer/layouts/kinds/<member>/person.json, read over the Anatomy's default). BV.item.draw puts the
// blocks in that order, leaves out a block that is off, opens or closes a fold as the layout says, and stamps each block's
// first element with data-part="<block>", so the ? press (the Anatomy's pieces of the open card) and the layout are one
// list. A block the page owns (the live prep, the Call preps fold, Open for you, the circle, the Ask box) comes in as a
// slot, {html, wire}: html is a string or a function of the block, wire runs after the drawing, guarded, so hiding one
// block cannot stop the next from being wired. BV.item.person(j, ctx) gives the person card's own blocks, drawn from the
// card's data; it is the drawing that sat in people.html until 0.135.0, moved here unchanged, and people.html keeps that
// drawing for one release behind the setting people_card_drawing: hand.
// 0.136.0: the shared drawing itself (BV.item.draw, wire, open, layout) moved into viewer-common.js, so every page has it
// (the task card on every page, the call page, the thread page); this file adds the person card's blocks to it.
(function () {
  if (!window.BV || (window.BV.item && window.BV.item.person)) return;
  const B = window.BV;
  const { esc, md } = B;
  const item = B.item || (B.item = {});
  // Facts entered by hand can be corrected in place (people.html wires it, POST
  // /api/person/facet, the people adapter's --set); a fact the adapter keeps, or a list of files, carries none
  item.fixPress = r => !r || r.mode === "computed" || r.kind === "map" ? "" : ` <button type="button" class="fixfact" data-fix="${esc(r.key)}"`
    + ` data-fixval="${esc(Array.isArray(r.value) ? r.value.join(", ") : String(r.value == null ? "" : r.value))}" data-fixlabel="${esc(r.label)}"`
    + `${r.changes ? ' data-fixchanges="1"' : ""} title="correct ${esc(String(r.label || "").toLowerCase())}">correct</button>`;
  const FIX = r => item.fixPress(r);
  const openAttr = (b, dflt) => ((b && "open" in b) ? b.open : dflt) ? " open" : "";

  // ---- the person card's blocks (moved from people.html, 0.135.0) -------------------------------------------------------
  const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const link = (path, label) => `<span class="filelink" data-open="${esc(path)}" title="${esc(path)}">${esc(label || path.split("/").pop())}</span>`;
  const MON = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
  // 0.137.0 (the 11/26 look: the status line opened on a raw "2026-11-24"): its day reads 11/24, the full day on hover
  const shortDay = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || "")); return m ? `${+m[2]}/${+m[3]}` : String(d || ""); };
  const dayWords = d => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(d || "")); return m ? `${MON[+m[2] - 1]} ${+m[3]}, ${m[1]}` : String(d || ""); };
  const entries = n => `${n} ${n === 1 ? "entry" : "entries"}`;
  const shownOf = sec => sec.shown != null ? sec.shown : sec.text;
  const headOf = sec => sec.heading || sec.title;
  const norm = t => String(t || "").replace(/[*_`]/g, "").replace(/\s+/g, " ").trim().toLowerCase();
  item.dayWords = dayWords;
  item.shownOf = shownOf;
  item.headOf = headOf;

  item.person = function (j, ctx) {
    ctx = ctx || {};
    // a wikilink with no words of its own reads as the person's name or the file's title (0.132.0)
    const wikiName = t => {
      const f = String(t).split("#")[0].trim(), s = (/^people\/([^\/]+?)(?:\.md)?$/.exec(f) || [])[1];
      if (s) { const n = ctx.nameOf ? ctx.nameOf(s) : null; return n || s.split("-").map(w => w ? w[0].toUpperCase() + w.slice(1) : w).join(" "); }
      return B.plainName(f);
    };
    const cardMd = text => B.ledger.doc(md(text || "").replace(/<a class="wikilink" href="#" data-wikilink="([^"]+)">([^<]*)<\/a>/g,
      (m, t, label) => label !== t || !/^people\//.test(t) ? m : `<a class="wikilink" href="#" data-wikilink="${t}">${esc(wikiName(t))}</a>`));   // 0.137.0, the fourth look: a file's link is named by BV.ledger.doc, its title, not its file name
    // the Share press under each section of a card (0.112.0); the card's own header draws none
    const secPress = (path, sec) => (sec && sec.title && sec.title !== "Card header" && B.shareItem && B.shareItem.section)
      ? B.shareItem.section(path, sec.title, sec.text) : "";
    function facetVal(r) {
      const v = r.value;
      if (r.kind === "email") return `<a href="mailto:${esc(v)}">${esc(v)}</a>`;
      if (r.kind === "phone") return `<a href="tel:${esc(String(v).replace(/[^\d+]/g, ""))}">${esc(v)}</a>`;
      if (r.kind === "url") {
        const u = /^https?:\/\//i.test(v) ? v : "https://" + v;
        return `<a href="${esc(u)}" target="_blank" rel="noopener">${esc(String(v).replace(/^https?:\/\/(www\.)?/i, "").replace(/\/$/, ""))}</a>`;
      }
      if (r.kind === "date") return esc(dayWords(v));
      // 0.137.0, the third pass: a list's tags in the words the server gives (a person by name), the first one raised
      if (r.kind === "list") { const w = (r.words || v.map(x => String(x).replace(/-/g, " "))).join(", "); return esc(w.charAt(0).toUpperCase() + w.slice(1)); }
      const fileFace = p => `<span class="filelink pathlink" data-open="${esc(p)}" data-face="${esc(p)}" data-title-of="${esc(p)}" title="opens beside the page">${esc(B.plainName(p))}</span>`;
      if (r.kind === "map") return v.map(m => `<span class="fk">${esc(m.kind.replace(/-/g, " "))}</span> ${m.paths.map(fileFace).join(", ")}`).join("<br>");
      return esc(String(v).replace(/\b(\d{4})-(\d{2})-(\d{2})\b/g, (m, y, mo, d) => `${+mo}/${+d}`));   // 0.137.0: a day inside a fact's words reads 9/11
    }
    const backHTML = (path, secs) => secs.map(sec => sec.title
      ? `<details class="fold sub"><summary>${esc(headOf(sec))} <span class="meta">${shownOf(sec).length > 900 ? "long" : ""}</span></summary><article class="md">${cardMd(shownOf(sec))}</article>${path ? secPress(path, sec) : ""}</details>`
      : `<article class="md">${cardMd(shownOf(sec))}</article>`).join("");
    const front = j.front || [], back = (j.back || []).filter(s => shownOf(s));
    const secNamed = name => front.find(s => norm(s.title) === norm(name));
    const pron = ((j.facets && j.facets.header) || []).find(r => r.key === "pronouns");

    const blocks = {
      name: () => `<h2 class="pname">${esc(j.name)}${pron ? ` <span class="pron">${esc(pron.value)}</span>` : ""}</h2>`,
      // 0.141.0: the blip, who the person is to PF in a sentence or two (the blip facet); the same words a hover on their
      // name shows anywhere
      blip: () => j.blip ? `<p class="pblip">${esc(j.blip)}</p>` : "",
      // 0.141.0: the side panel's press to the whole card on the People page (the person card's side view only)
      full: () => j.slug ? `<p class="pfull"><a class="btn" href="/people?open=${encodeURIComponent(j.slug)}" title="the whole card, with their preps, their open items and the history">open the full card</a></p>` : "",
      threads: () => (j.threads || []).length ? `<p class="pthreads meta">threads: ${j.threads.map(t => `<a href="${esc(t.href)}">${esc(t.name)}</a>`).join(" · ")}</p>` : "",
      // the card's one status, with the date of the fact it states (card format v2)
      stands: () => !j.stands ? `<p class="stands meta">No current line on the card.</p>`
        : `<p class="stands"><span class="sd" title="${esc(j.stands.date)}">${esc(shortDay(j.stands.date))}</span>${B.ledgerText(j.stands.text, "", { inline: true })}</p>`,
      // the Profile, the résumé view (0.132.0)
      "section:Profile": () => {
        const p = secNamed("Profile");
        if (!p || !shownOf(p)) return `<p class="profile none meta">No profile on this card yet.</p>`;
        return `<section class="profile"><h3>Profile</h3><article class="md">${cardMd(shownOf(p))}</article>${secPress(j.path, p)}</section>`;
      },
      // last contact, call frequency and the next call, computed on every read, never typed on a card
      facts: () => {
        const c = j.contact || {}, n = j.nextCall;
        const last = c.last
          ? `<span title="${c.kind === "call" ? "from a call on file" : "from the card's newest dated entry"}">${esc(shortDay(c.last))}${c.days != null ? ` · ${plural(c.days, "day")} ago` : ""}</span>`
          : "nothing dated on file";
        const freq = c.cadenceDays
          ? `about every ${plural(c.cadenceDays, "day")} · ${plural(c.calls90, "call")} in the last 90 days, ${plural(c.calls365, "call")} in the last year`
          : `${plural(c.calls365 || 0, "call")} on file in the last year, not enough for a frequency`;
        const next = n ? `${esc(n.call)} · ${link(n.path, "the prep")}${n.purpose ? ` <span class="meta">${esc(n.purpose)}</span>` : ""}` : "none with a prep on file";
        return `<dl class="facts pfacts">
    <dt>last contact</dt><dd>${last}</dd>
    <dt>call frequency</dt><dd>${freq}</dd>
    <dt>next call</dt><dd>${next}</dd></dl>`;
      },
      // a front section of its own (Role & Relationship, What they are building), open as the layout says
      "section:*": b => {
        const sec = secNamed(String(b.block).slice(8));
        if (!sec || !shownOf(sec)) return "";
        return `<details class="fold pfront"${openAttr(b, true)}><summary>${esc(headOf(sec))}</summary><article class="md">${cardMd(shownOf(sec))}</article>${secPress(j.path, sec)}</details>`;
      },
      // Contact, from the facets, the card's own Contact lines under them (0.133.0)
      contact: b => {
        const rows = (j.facets && j.facets.contact) || [], by = k => rows.find(r => r.key === k);
        const sec = secNamed("Contact"), prose = sec && shownOf(sec);
        const loc = by("location"), away = by("location-temporary"), until = by("location-until");
        const lines = [];
        if (loc) lines.push([loc.label, esc(loc.value) + FIX(loc)]);
        if (away) lines.push([away.label, esc(away.value) + (until ? ` <span class="meta">until ${esc(dayWords(until.value))}</span>` : "") + FIX(away)]);
        rows.filter(r => !["location", "location-temporary", "location-until"].includes(r.key)).forEach(r => lines.push([r.label, facetVal(r) + FIX(r)]));
        if (!lines.length && !prose) return "";
        return `<details class="fold pfront pcontact"${openAttr(b, true)}><summary>Contact</summary>
    ${lines.length ? `<dl class="facts cfacts">${lines.map(([t, v]) => `<dt>${esc(t)}</dt><dd>${v}</dd>`).join("")}</dl>` : ""}
    ${prose ? `<article class="md">${cardMd(prose)}</article>${secPress(j.path, sec)}` : ""}</details>`;
      },
      // Details: the facets agents use more than you read, and the Changes list, newest first (0.133.0)
      details: b => {
        const rows = (j.facets && j.facets.details) || [], ch = j.changes || [];
        if (!rows.length && !ch.length) return "";
        return `<details class="fold pdetails"${openAttr(b, false)}><summary>Details <span class="meta">${[rows.length ? plural(rows.length, "facet") : "", ch.length ? plural(ch.length, "change") : ""].filter(Boolean).join(" · ")}</span></summary>
    ${rows.length ? `<dl class="facts dfacts">${rows.map(r => `<dt title="${esc(r.means)}">${esc(r.label)}</dt><dd>${facetVal(r)}${FIX(r)}</dd>`).join("")}</dl>` : ""}
    ${ch.length ? `<h4 class="chhead">Changes</h4><ul class="changes">${ch.slice().reverse().map(c => c.text ? `<li>${esc(c.text)}</li>`
      : `<li><span class="sd">${esc(dayWords(c.date))}</span>${esc(c.label)}: ${esc(c.old)} → ${esc(c.new)}${c.why ? ` <span class="meta">· ${esc(c.why)}</span>` : ""}</li>`).join("")}</ul>` : ""}</details>`;
      },
      // History: the back of the card, and the older history one press inside it (0.133.0)
      history: b => `<details class="fold phistory"${openAttr(b, false)}><summary>History <span class="meta">${[plural(back.length, "section"), j.older ? `${entries(j.older.count)} older` : ""].filter(Boolean).join(" · ")}</span></summary>
      ${backHTML(j.path, back)}
      ${j.older ? `<div class="older"><button class="btn olderbtn" type="button">Older history <span class="meta">${entries(j.older.count)}${j.older.through ? `, the newest from ${esc(dayWords(j.older.through))}` : ""}</span></button><div class="olderbody"></div></div>` : ""}</details>`,
    };
    // the older history, read when pressed: people/history/<slug>-history.md
    async function showOlder(btn) {
      const box = btn.parentElement.querySelector(".olderbody");
      if (box.dataset.done) { box.hidden = !box.hidden; return; }
      box.innerHTML = `<p class="meta">reading the older history…</p>`;
      const r = await fetch(`/api/person/older?slug=${encodeURIComponent(j.slug)}`), o = await r.json();
      if (o.error) { box.innerHTML = `<p class="meta">${esc(o.error)}</p>`; return; }
      box.dataset.done = "1";
      box.innerHTML = backHTML("", (o.sections || []).filter(s => shownOf(s))) + `<p class="meta">${link(o.path, "the whole file")}</p>`;
    }
    const wire = container => {
      const ob = container.querySelector(".olderbtn");
      if (ob) ob.addEventListener("click", () => showOlder(ob));
    };
    return { blocks, wire, cardMd };
  };

  // ---- the part card's blocks (0.144.0, 2026-12-08, brain-viewer T-0547; in pieces since 0.145.0, T-0554) ---------------
  // A part of the brain (a card in brain-parts/, read by GET /api/part) drawn from its kind's layout the way the person card
  // is. name and place head it (the part's name, its area and its station); each facet is the block facet:<name>, made
  // here from the card's own list of facets, so nothing in this file names a facet; each facet sits under its level, the
  // Level column of the facets table carried on the facet, by the shared drawing's groups option (BV.item.draw).
  // 0.145.0 (the owner on 12/08, the watcher's card read as "one big blob"; it should look "like it has many parts"):
  //   each level is a piece of its own, numbered in the parts tool's own order (j.numbered), its lead the blocks the layout
  //   puts above back, and its back the blocks below back in that level, opened in place under the lead by one press (the
  //   groups option's FOLD); the record, a level of no number, is one fold at the end. back itself draws the press that
  //   opens or closes every level's back at once, and its open says how they start.
  //   A section written as "- " lines is drawn line by line, each line a piece with its address, level.line over the
  //   level's lines in the order the level is drawn (2.3, the third line of the definition), as the rule set gives it; a
  //   change, dated and about a level of its own, takes none. A line's
  //   shape, never its facet's name, says how it reads: **name** words *(since)* is a named line with its day as a tag;
  //   <day> · <level> · <what> Why: <why> a change, tagged with the level it changed at, the list narrowed to one level by
  //   the shared kind presses (BV.kinds); <what>, from <place>. and <what>, to <place>. what comes in and what goes out, and
  //   a level whose lead holds both is drawn as a flow, in on one side, the part between, out on the other (the group's
  //   head); <what> (<placed>) keeps its placing under it; a short lead before ": " is the line's name, and opens that part's
  //   card when a part has that name, or the area's fold on the list when an area has it. P.mark(el) then makes every
  //   other part's name in the card's words a press to its page.
  //   A set:<key> block of the layout starts a cluster of the facets after it in their level (the groups option's SUB),
  //   named by the block's own name. A facet that is a cluster's only piece and carries its name, or a level lead's only
  //   facet, shows no label of its own.
  //   What a card names opens: another part (a part-<slug>, or a part's name in a list or a line's name) its page; a path of
  //   the brain, bare in the words or listed, opens beside the page and reads as the file's name, never the path (the
  //   page then marks the people the card names, BV.personMark). P.draw(layout) gives the card; P.wire(el) wires its presses.
  // 0.146.0 (the parts plan's section 6: the brain's own card opens into one card per area): an area that has a card of its
  //   own (part-<area>, the parts tool's areaCard and the index's card) is opened by its name, under the part's name and as a
  //   line's lead, on its card's page; an area with none opens its fold on the list as before. A home outside the brain
  //   (~/...) is its words, never a file press: the viewer opens nothing outside the brain.
  item.part = function (j, ctx) {
    ctx = ctx || {};
    const facets = j.facets || [], byName = {}, levelTitle = {}, levelKeys = [];
    facets.forEach(f => { byName[f.name] = f; });
    (j.levels || []).forEach(l => { levelTitle[l.key] = l.title; levelKeys.push(l.key); });
    // (a server older than 0.145.0 sends no numbered: the tool lists its four levels first, so those are taken)
    const numbered = Array.isArray(j.numbered) ? j.numbered : levelKeys.slice(0, 4);
    const numOf = k => { const i = numbered.indexOf(k); return i < 0 ? null : i + 1; };
    const nameOf = s => (ctx.nameOf && ctx.nameOf(s)) || s.replace(/-/g, " ").replace(/^./, c => c.toUpperCase());
    const slugOfName = w => (ctx.slugOfName && ctx.slugOfName(String(w || "").replace(/[*_`]/g, "").trim())) || null;
    // an area's key, as a card's record writes it, read as the area's title (ctx.areaTitleOf; the card's own area from j)
    const areaTitleOf = k => { const w = String(k || "").trim(); return (w && ctx.areaTitleOf && ctx.areaTitleOf(w)) || (w && w === j.area ? j.areaTitle : null) || null; };
    const partHref = s => `/part?slug=${encodeURIComponent(s)}`;
    const partA = (s, words) => `<a class="partlink" href="${partHref(s)}">${esc(words)}</a>`;
    // a path of the brain in a facet's words is a link with no words of its own, so it reads as the file's name, whatever
    // comes before it (a bracket, a word, a quote, a colon, the start of the line) and whatever follows it; never a piece
    // of a longer path or a web address, never a path outside the brain (~/...), never one already inside a wikilink or
    // a [words](file) link (0.146.1: a path after an opening bracket, "(skills/battery/readme.md, ...", read as the path)
    const PATH_RE = /(?<![\w.\-\/~\\])(?<!\[\[)(?<!\]\()(?<!\|)((?:[\w.\-]+\/)+[\w.\-]*\w\.[a-z0-9]{1,6})(?![\w\/\-]|\.\w)/gi;
    // a code span that holds a lone path to a file of the brain is that file's press; a code span with anything else in it
    // (a command, a name, a folder) stays code; and a path inside a bare command (python skills/x.py json) stays as written
    const LONE_PATH = /^(?:[\w.\-]+\/)+[\w.\-]*\w\.[a-z0-9]{1,6}$/i;
    const inCmd = before => !!(B.inCommand && B.inCommand(before));
    const linkPaths = t => String(t || "").split(/(`[^`\n]+`)/).map((seg, i) => {
      if (i % 2) { const p = seg.slice(1, -1).trim(); return LONE_PATH.test(p) ? `[[${p}]]` : seg; }
      return seg.replace(PATH_RE, (m, p, off) => inCmd(seg.slice(0, off)) ? m : `[[${p}]]`);
    }).join("").replace(/^([\w\-]+\.(?:md|json|txt|py|html|js))(?=:\s)/, "[[$1]]");   // and a file at the root opening a source line
    const raise = t => String(t || "").replace(/^(\s*)([a-z])/, (m, a, c) => a + c.toUpperCase());
    // the backstop: a file press the shared door drew with the path as its face reads as the file's name
    const unesc = s => String(s).replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&");
    const namePaths = html => String(html).replace(/<span class="filelink pathlink" data-open="([^"]+)"[^>]*>([^<]+)<\/span>/g,
      (m, p, face, off, all) => face === p && /\//.test(face) && !inCmd(unesc(all.slice(0, off).replace(/<[^>]*>/g, ""))) ? B.fileLink(`[[${unesc(p)}]]`) : m);
    const docMd = text => namePaths(B.ledger.doc(md(linkPaths(text))));
    // a line's words read as a card's words do (BV.ledger.doc): a path in backticks or bare reads as the file's name
    const inl = text => docMd(text).trim().replace(/^<p>([\s\S]*)<\/p>$/, "$1");
    const DAY = /\b(\d{1,2}\/\d{1,2}(?:\/\d{2,4})?|\d{4}-\d{2}-\d{2})\b/;
    // a line's since or placing, its words as a card's words read, the first day in them a small tag
    const dayTagged = t => {
      let done = false;
      return inl(t).split(/(<[^>]+>)/).map(seg => done || seg.startsWith("<") ? seg
        : seg.replace(DAY, d => { done = true; return `<span class="ptag pday">${d}</span>`; })).join("");
    };
    // a folder reads as its name and the word folder, as a folder's link does in any words of the viewer
    const folderLink = p => /\/$/.test(p) ? `[[${p}|${raise(String(p).replace(/\/+$/, "").split("/").pop().replace(/[-_]+/g, " "))} folder]]` : p;
    // a list's item: another part opens its page, a file of the brain opens beside the page, any other words read as words
    // 0.148.1 (brain-viewer T-0557): an outside thing a list names by its key (outside:person-at-the-viewer) reads as its
    // name in the map of what feeds what ("A person at a viewer page"), which the card's connected pieces carry; one the
    // map does not name reads as its key made words, never as the key
    const outsideName = s => {
      const hit = [].concat((j.pieces && j.pieces.in) || [], (j.pieces && j.pieces.out) || []).find(p => p && p.id === s && p.name && p.name !== s);
      return hit ? String(hit.name) : raise(s.slice(s.indexOf(":") + 1).replace(/-/g, " "));
    };
    const listItem = x => {
      const s = String(x || "").trim(), m = /^part-([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(s);
      if (m) return partA(m[1], nameOf(m[1]));
      if (/^outside:[a-z0-9]+(?:-[a-z0-9]+)*$/.test(s)) return `<span class="poutname" title="outside the parts of the brain">${esc(outsideName(s))}</span>`;
      if (/^[\w.\-]+(?:\/[\w.\-]+)+\/?(?:#.*)?$/.test(s)) return B.fileLink(folderLink(s));
      const named = slugOfName(s);
      return named ? partA(named, s) : inl(raise(s));
    };
    const valueHTML = f => {
      const v = f.value;
      if (f.kind === "section") return `<div class="fval"><article class="md">${docMd(raise(v))}</article></div>`;
      // a part's home: each file or folder its own press, opening beside the page as a file press does everywhere; a glob
      // is its words; a path outside the brain (~/...) is no press, its words saying so on the page with the path after them
      // (0.146.1, the parts page's review: it was a hover, which the reader never sees)
      // 0.148.1: a path holding a placeholder in angle brackets (<slug>) is a pattern, like a glob: its words in code
      if (f.kind === "paths") return `<div class="fval fchips">${(v || []).map(p => `<span class="pchip">${/^~\//.test(p) ? `<span class="poutside">outside the brain's folder: <code>${esc(p)}</code></span>` : /[*?<>]/.test(p) ? `<code>${esc(p)}</code>` : B.fileLink(folderLink(p))}</span>`).join("")}</div>`;
      if (f.kind === "list") return `<div class="fval fchips">${(v || []).map(x => `<span class="pchip">${listItem(x)}</span>`).join("")}</div>`;
      if (f.kind === "date") return `<div class="fval">${esc(dayWords(v))}</div>`;
      // a choice that is an area's key reads as the area's title (0.146.1)
      if (f.kind === "choice") return `<div class="fval"><span class="pchoice">${esc(raise(areaTitleOf(v) || String(v || "").replace(/-/g, " ")))}</span></div>`;
      return `<div class="fval">${inl(raise(v))}</div>`;
    };

    // ---- a section's lines, each a piece with its address ----
    const listLines = v => {
      const ls = String(v || "").replace(/\r/g, "").split("\n").filter(l => l.trim());
      return ls.length && ls.every(l => /^\s*-\s+/.test(l)) ? ls.map(l => l.replace(/^\s*-\s+/, "").trim()) : null;
    };
    const shapeOf = (s, flow) => {
      let m;
      if ((m = /^\*\*(.+?)\*\*\s*([\s\S]*?)\s*(?:\*\((.*)\)\*)?\s*$/.exec(s))) return { t: "named", name: m[1], text: m[2], since: m[3] || "" };
      if ((m = /^(\S+)\s+·\s+([a-z]+)\s+·\s+([\s\S]*)$/.exec(s)) && levelTitle[m[2]]) {
        const w = /\s+Why:\s+/.exec(m[3]);
        return { t: "change", day: m[1], level: m[2], text: w ? m[3].slice(0, w.index) : m[3], why: w ? m[3].slice(w.index + w[0].length) : "" };
      }
      // what comes in or goes out: the words before the last ", from " or ", to ", and the place after it
      // 0.147.3: when a line holds both (Thread's "The open questions each with its tag, from which the next prep takes its
      // questions: ..., to Call prep and the automatic skeleton."), the later one is the place
      if (flow) {
        const mi = /^([\s\S]+),\s+from\s+([\s\S]+?)\.?$/.exec(s), mo = /^([\s\S]+),\s+to\s+([\s\S]+?)\.?$/.exec(s);
        if (mi && (!mo || mi[1].length > mo[1].length)) return { t: "in", text: mi[1], place: mi[2] };
        if (mo) return { t: "out", text: mo[1], place: mo[2] };
      }
      if ((m = /^([\s\S]+?)\s*\(([^()]*)\)\s*\.?$/.exec(s))) return { t: "placed", text: m[1], placed: m[2] };
      return { t: "plain", text: s };
    };
    // the facet's shape: every line in, every line out, every line a change, or lines of their own shapes
    const facetShape = ls => {
      const flow = ls.map(s => shapeOf(s, true).t), own = ls.map(s => shapeOf(s, false).t);
      return flow.every(t => t === "in") ? "in" : flow.every(t => t === "out") ? "out" : own.every(t => t === "change") ? "change" : "lines";
    };
    const lines = {}, addr = {}, shapes = {};
    facets.filter(f => f.kind === "section" && !f.empty).forEach(f => {
      const ls = listLines(f.value);
      if (!ls) return;
      lines[f.name] = ls;
      shapes[f.name] = facetShape(ls);
    });
    const leadOf = t => {
      const i = t.indexOf(": ");
      if (i < 1) return null;
      const w = t.slice(0, i);
      return w.split(/\s+/).length <= 8 && !/[`\[\]]/.test(w) ? { lead: w, rest: t.slice(i + 2) } : null;
    };
    const areaOfName = w => (ctx.areaOfName && ctx.areaOfName(String(w || "").trim())) || null;
    // 0.146.0: an area opens its own card when it has one (ctx.areaCardOf: an area's key to its card's slug), never the
    // page itself; an area with no card opens its fold on the list of parts, as before
    const areaCardOf = k => (k && ctx.areaCardOf && ctx.areaCardOf(k)) || null;
    const areaA = (k, words) => {
      const c = areaCardOf(k);
      const own = c && c !== j.slug;
      return `<a class="arealink" href="${own ? partHref(c) : "/parts#area-" + encodeURIComponent(k || "none")}" title="${own ? "opens the card of this area" : "opens this area on the list of parts"}">${esc(words)}</a>`;
    };
    const leadHTML = w => {
      const s = slugOfName(w), ar = s ? null : areaOfName(w);
      return s ? partA(s, w) : ar ? areaA(ar, w) : inl(w);
    };
    const lineHTML = (sh, a) => {
      const ad = a ? `<span class="paddr" title="its address on the card">${esc(a)}</span>` : "";
      const at = a ? ` id="line-${esc(a)}" data-addr="${esc(a)}"` : "";
      const body = t => {
        // 0.146.1: a line led by an area's key in code (`taking-in`: ...) is led by the area's title, a press to it, and its
        // words drop a repeat of that title
        const k = /^`([^`\s]+)`:\s+([\s\S]*)$/.exec(t), at = k && areaTitleOf(k[1]);
        if (at) { const rest = k[2].trim().toLowerCase() === String(at).trim().toLowerCase() ? "" : k[2]; return [`<b class="plname">${areaA(k[1], raise(at))}</b>`, rest ? inl(raise(rest)) : ""]; }
        const l = leadOf(t); return l ? [`<b class="plname">${leadHTML(l.lead)}</b>`, inl(raise(l.rest))] : ["", inl(raise(t))];
      };
      if (sh.t === "named") return `<li class="pline pl-named"${at}><div class="plhead">${ad}<b class="plname">${leadHTML(sh.name.replace(/[.:]\s*$/, ""))}</b></div>`
        + `${sh.text ? `<div class="pltext">${inl(raise(sh.text))}</div>` : ""}${sh.since ? `<div class="plfoot">${dayTagged(sh.since)}</div>` : ""}</li>`;
      if (sh.t === "change") return `<li class="pline pl-change" data-level="${esc(sh.level)}"${at}><div class="plhead"><span class="ptag pday">${esc(sh.day)}</span>`
        + `<span class="ptag plevel">${esc(levelTitle[sh.level] || sh.level)}</span></div><div class="pltext">${inl(raise(sh.text))}</div>`
        + `${sh.why ? `<div class="plwhy"><span class="plwl">Why</span> ${inl(raise(sh.why))}</div>` : ""}</li>`;
      if (sh.t === "in" || sh.t === "out") return `<li class="pline pl-${sh.t}"${at}><div class="plhead">${ad}<span class="plplace">${sh.t === "in" ? "from" : "to"} ${inl(sh.place)}</span></div>`
        + `<div class="pltext">${inl(raise(sh.text))}</div></li>`;
      const [nm, words] = body(sh.text);
      return `<li class="pline pl-${sh.t}"${at}>${ad || nm ? `<div class="plhead">${ad}${nm}</div>` : ""}<div class="pltext">${words}</div>`
        + `${sh.t === "placed" ? `<div class="plfoot">${dayTagged(sh.placed)}</div>` : ""}</li>`;
    };
    // a list of changes is narrowed to one level by the shared kind presses
    const changeCounts = ls => {
      const counts = {};
      ls.forEach(s => { const sh = shapeOf(s, false); counts[sh.level] = (counts[sh.level] || 0) + 1; });
      return counts;
    };
    const changeKinds = counts => levelKeys.filter(k => counts[k]).map(k => [k, levelTitle[k] || k]);
    const changePresses = ls => {
      const counts = changeCounts(ls), kinds = changeKinds(counts);
      return kinds.length > 1 && B.kinds ? `<div class="plevels" data-counts="${esc(JSON.stringify(counts))}">${B.kinds.html(kinds, counts, null, "plevel", "show one level's changes")}</div>` : "";
    };
    const hide = new Set();
    const facetHTML = (f, row) => {
      if (f.empty) return "";
      const lab = row && hide.has(row) ? "" : `<span class="flabel">${esc(f.label || f.name)}</span>`;
      const ls = lines[f.name];
      if (ls) {
        const shape = shapes[f.name], a = addr[f.name] || [];
        const items = ls.map((s, i) => lineHTML(shapeOf(s, shape === "in" || shape === "out"), a[i])).join("");
        return `<div class="pfacet pf-lines pf-${shape}">${lab}${shape === "change" ? changePresses(ls) : ""}<ol class="plines">${items}</ol></div>`;
      }
      return `<div class="pfacet pf-${esc(f.kind || "text")}">${lab}${valueHTML(f)}</div>`;
    };

    const blocks = {
      name: () => `<h2 class="pname">${esc(j.name)}</h2>`,
      // the area it sits in, and its station on the owner's frame (left out in a team copy, which carries no frame)
      place: () => {
        const bits = [];
        // the area is a press to its own card when it has one (j.areaCard, 0.146.0), else to its fold on the list of parts
        if (j.areaTitle) bits.push(`<span class="pl">Area</span> ${j.areaCard && j.areaCard !== j.slug ? `<a class="arealink" href="${partHref(j.areaCard)}" title="opens the card of this area">${esc(j.areaTitle)}</a>` : areaA(j.area, j.areaTitle)}`);
        if ("station" in j) bits.push(`<span class="pl">Station</span> ${esc(j.station || "not placed")}`);
        return bits.length ? `<p class="pplace">${bits.join(`<span class="sep"> · </span>`)}</p>` : "";
      },
      // the press that opens or closes every level's back at once (each level's own press opens its back alone)
      back: b => `<p class="pbacks"><button type="button" class="btn pbacksbtn" aria-pressed="${B.item.open(b, false)}">${B.item.open(b, false) ? "close every back" : "open every back"}</button></p>`,
    };
    facets.forEach(f => { blocks["facet:" + f.name] = row => facetHTML(f, row); });
    const facetOf = b => { const m = /^facet:(.+)$/.exec((b && b.block) || ""); return m ? byName[m[1]] : null; };
    const isSet = b => /^set:/.test((b && b.block) || "");

    // ---- the layout, level by level: each level's lead, then its back; set:<key> rows start a cluster ----
    const levelOf = new Map(), subOf = new Map(), backRows = new Set(), groups = {};
    let openBacks = false;
    function arrange(layout) {
      const L = (layout || []).filter(b => b && b.on !== false), at = L.findIndex(b => b.block === "back");
      const head = [], byLevel = new Map();
      levelOf.clear(); subOf.clear(); backRows.clear(); hide.clear();
      Object.keys(addr).forEach(k => { delete addr[k]; });
      openBacks = at >= 0 && B.item.open(L[at], false);
      L.forEach((b, i) => {
        let lv = facetOf(b) ? facetOf(b).level || null : null;
        if (isSet(b)) for (let k = i + 1; k < L.length && !isSet(L[k]); k++) { const g = facetOf(L[k]); if (g) { lv = g.level || null; break; } }
        if (!lv) { if (!isSet(b)) head.push(b); return; }
        if (!byLevel.has(lv)) byLevel.set(lv, { lead: [], rest: [] });
        const behind = at >= 0 && i > at;
        byLevel.get(lv)[behind ? "rest" : "lead"].push(b);
        levelOf.set(b, lv);
        if (behind) backRows.add(b);
      });
      const live = b => facetOf(b) && !facetOf(b).empty;
      for (const [lv, x] of byLevel) {
        // a cluster runs from its set row to the next one in the same run of the level
        for (const list of [x.lead, x.rest]) {
          let cur = null;
          for (const b of list) {
            if (isSet(b)) { cur = { key: b.block.slice(4), title: b.name || b.block.slice(4).replace(/-/g, " "), part: b.block }; subOf.set(b, cur); continue; }
            if (cur) subOf.set(b, cur);
          }
          for (const b of list) {
            const s = subOf.get(b);
            if (s && !isSet(b) && live(b) && String(facetOf(b).label || "").toLowerCase() === String(s.title).toLowerCase()) hide.add(b);
          }
        }
        const leadLive = x.lead.filter(live);
        if (leadLive.length === 1) hide.add(leadLive[0]);
        // every line's address, level.line, in the order the level is drawn (its lead, then its back); a change, which is
        // about a level and dated, takes none
        const n0 = numOf(lv);
        let k = 0;
        x.lead.concat(x.rest).forEach(b => {
          const f = facetOf(b);
          if (!n0 || !f || f.empty || !lines[f.name] || shapes[f.name] === "change") return;
          addr[f.name] = lines[f.name].map(() => `${n0}.${++k}`);
        });
        // a lead with what comes in and what goes out is drawn as a flow, the part between them
        const shs = leadLive.map(b => shapes[facetOf(b).name]);
        const flow = shs.includes("in") && shs.includes("out");
        const n = numOf(lv);
        groups[lv] = { key: lv, title: levelTitle[lv] || lv, n, cls: [n ? "plevel" : "", flow ? "pflow" : ""].filter(Boolean).join(" "),
          head: flow ? `<div class="pflow-mid" aria-hidden="true"><span class="pflow-arrow">&rarr;</span><span class="pflow-node">${esc(j.name)}</span><span class="pflow-arrow">&rarr;</span></div>` : "" };
      }
      return head.concat(...[...byLevel.values()].map(x => x.lead.concat(x.rest)));
    }
    const group = b => { const lv = levelOf.get(b); return lv ? groups[lv] : null; };
    const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
    // 0.147.0 (the tree on /parts, the owner's family tree of the brain): a named option, draw(layout, {level, only}),
    // draws one level alone, its lead (only "lead", the blocks the layout puts above The back) or its back (only "back",
    // the blocks below it, in their clusters, drawn in place and not folded), the same blocks as the part's page with the
    // same line addresses; a level with no lead says Not written yet, one with no back draws nothing. With no option the
    // whole card, as before.
    function draw(layout, o) {
      const rows = arrange(layout);
      const lv = o && o.level ? String(o.level) : "", behind = !!(o && o.only === "back");
      const pick = lv ? rows.filter(b => levelOf.get(b) === lv && backRows.has(b) === behind) : rows;
      return `<div class="pfront">${B.item.draw(pick, blocks, null, "", {
        group,
        fold: b => !lv && backRows.has(b),
        foldOpen: g => !!g.n && openBacks,
        foldWords: (g, n, whole) => whole ? `<span class="meta">${plural(n, "facet")}</span>` : `The back <span class="meta">${plural(n, "facet")}</span>`,
        sub: b => subOf.get(b) || null,
        empty: g => g.n && !behind ? `<p class="none inone">Not written yet</p>` : "",
      })}</div>`;
    }
    // what one level holds behind its lead, as the page counts it for The back: how many of its facets there are written
    const backCount = (layout, lv) => {
      arrange(layout);
      return [...backRows].filter(b => levelOf.get(b) === lv && facetOf(b) && !facetOf(b).empty).length;
    };

    // ---- 0.147.0: a connected piece, what passes between this part and another ----
    // GET /api/part's pieces (the parts tool's hand-offs, read from the map of what feeds what): in, the pieces that feed
    // this part, and out, the pieces it feeds, in the card's order, each {id, name, kind (a part, a source outside the
    // brain, or words), handoffs: [{what, material, travel, place}]}. piece(x) draws one as a piece of its own: its name,
    // and under it each thing handed over, marked with the color of its material (B.item.part.materials, the legend's
    // words) and, quietly, whether it is left in a place (with the files of the brain the place names, each by its name)
    // or handed straight across. The page puts it on its tree; a part's piece opens into that part there.
    const MATS = item.part.materials || [];
    const matOf = k => MATS.find(m => m.key === k) || { key: "unknown", title: String(k || "unknown"), means: "" };
    const pieceSlug = x => { const m = /^part-([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(String((x && x.id) || "")); return x && x.kind === "part" && m ? m[1] : null; };
    // the files of the brain a place names, each a press read as its name; no path outside the brain, no command
    const placeFiles = place => {
      const seen = new Set(), out = [];
      String(place || "").split(/(`[^`\n]+`)/).forEach((seg, i) => {
        const text = i % 2 ? seg.slice(1, -1) : seg;
        text.replace(/(?<![\w.\-\/~\\:])((?:[\w.\-]+\/)+(?:[\w.\-]*\w\.[a-z0-9]{1,6})?)(?![\w\/\-<]|\.\w)/gi, (m, p, off) => {
          if (/[<>*]/.test(p) || inCmd(text.slice(0, off)) || seen.has(p)) return m;
          seen.add(p); out.push(p); return m;
        });
      });
      return out.slice(0, 3);
    };
    const travelHTML = h => {
      if (h.travel === "direct") return `<span class="ptravel" title="handed straight to the next piece">handed straight across</span>`;
      const fs = placeFiles(h.place);
      return `<span class="ptravel" title="left in a place and picked up later">left in ${fs.length ? fs.map(p => B.fileLink(folderLink(p))).join(", ") : "a place"}</span>`;
    };
    // ---- 0.147.1: the pieces the card's own lines name ----
    // The independent look at 0.147.0 found the tree's pieces, read from the map, disagreeing with the card's own lines
    // above them (a card with 19 lines in, the tree with 15 pieces). Where the card's lines on what comes in and what goes
    // out are written ("<what>: <material>, <how>, from <place>." and "..., to <place>."), the pieces are those lines, one
    // each, in the card's order: the place is the piece, opening when it names a part, saying it is outside the brain when
    // the map names it as a source outside, and that it has no card of its own when it names neither; a line marked (built,
    // not run yet) is a piece built and not run. The map's hand-offs are drawn only where the card's lines are not written,
    // and pieceSource(dir) says which ("card" or "map") so the page can say so.
    const MAT_WORDS = [["raw material", "raw"], ["another part's own output", "part-output"], ["another part's output", "part-output"],
      ["extracted", "extracted"], ["refined", "refined"], ["raw", "raw"]];
    const flowOf = dir => facets.filter(f => !f.empty && lines[f.name] && shapes[f.name] === (dir === "out" ? "out" : "in")).flatMap(f => lines[f.name]);
    function cardPiece(s, mapList, dir) {
      const m0 = (dir === "out" ? /^([\s\S]+),\s+to\s+([\s\S]+?)\.?$/ : /^([\s\S]+),\s+from\s+([\s\S]+?)\.?$/).exec(s) || [s, s, ""];
      const place = String(m0[2] || "").replace(/\.\s*$/, "").trim();
      let what = String(m0[1] || ""), how = "";
      const i = what.lastIndexOf(": ");
      if (i > 0) { how = what.slice(i + 2); what = what.slice(0, i); }
      const mats = [];
      const head = MAT_WORDS.find(([w]) => how.toLowerCase().startsWith(w));
      if (head) { mats.push(head[1]); how = how.slice(head[0].length).replace(/^\s*,\s*/, ""); }
      else what.replace(/,\s+(raw material|raw|extracted|refined|another part's own output)(?=[\s,(]|$)/gi, (m, w) => {
        const k = (MAT_WORDS.find(([x]) => x === w.toLowerCase()) || [])[1]; if (k && !mats.includes(k)) mats.push(k); return m; });
      const built = /\s*\(built, not run yet\)\s*$/i.test(what);
      if (built) what = what.replace(/\s*\(built, not run yet\)\s*$/i, "");
      const slug = slugOfName(place);
      const lower = place.toLowerCase();
      const outside = !slug && (mapList || []).some(x => x && x.kind === "outside" && x.name && lower.includes(String(x.name).toLowerCase()));
      return { id: slug ? "part-" + slug : "place", name: slug ? nameOf(slug) : place, kind: slug ? "part" : outside ? "outside" : "none",
        card: true, built, handoffs: [{ what, materials: mats, travel: /handed straight across/i.test(how) ? "direct" : /^left\b/i.test(how) ? "left" : "", how, place }] };
    }
    const pieceSource = dir => flowOf(dir).length ? "card" : ((((j.pieces || {})[dir === "out" ? "out" : "in"]) || []).length ? "map" : "");
    function piece(x, o) {
      o = o || {};
      const hs = (x && x.handoffs) || [], slug = pieceSlug(x);
      if (x && x.card) {                                   // a piece the card's own line names: its words as the card writes them
        const tags = [x.built ? "built, not run yet" : "", x.kind === "outside" ? "outside the brain" : "",
          x.kind === "none" && !/no card/i.test(x.name) ? "no card of its own" : ""].filter(Boolean);
        const ms0 = [...new Set(hs.flatMap(h => h.materials || []))];
        const what = hs.map(h => { const ms = (h.materials || []).map(matOf);
          const dots = ms.length ? ms.map(m => `<i class="pmat pm-${esc(m.key)}" title="${esc(m.title)}: ${esc(m.means)}"></i>`).join("") : `<i class="pmat" title="no material named"></i>`;
          return `<li class="pwhat${ms.length === 1 ? " pm-" + esc(ms[0].key) : ""}"><span class="pdots">${dots}</span><span class="pwhat-t">${inl(raise(h.what))}${h.how ? `<span class="pwsep"> · </span><span class="ptravel">${inl(h.how)}</span>` : ""}</span></li>`; }).join("");
        return `<div class="ppiece pcard pm-${esc(ms0.length === 1 ? ms0[0] : "mixed")}" data-piece="${esc(x.id || "")}"${slug ? ` data-slug="${esc(slug)}"` : ""}>`
          + `<div class="ppiece-h"><span class="ppiece-name">${esc(raise(x.name))}</span>${tags.map(t => ` <span class="ptag pout">${esc(t)}</span>`).join("")}${o.after || ""}</div>`
          + `${what ? `<ul class="pwhats">${what}</ul>` : ""}</div>`;
      }
      const kinds = [...new Set(hs.map(h => h.material))];
      // a part the map names that has no card here reads as its name, never its id, and does not open
      const bare = !slug && /^part-([a-z0-9]+(?:-[a-z0-9]+)*)$/.exec(String((x && x.id) || ""));
      const nameHTML = slug ? `<span class="ppiece-name">${esc(x.name || nameOf(slug))}</span>`
        : `<span class="ppiece-name">${esc(bare ? nameOf(bare[1]) : raise(String(x.name || x.id || "").replace(/^outside:/, "").replace(/^([a-z0-9]+(?:-[a-z0-9]+)+)$/, k => k.replace(/-/g, " "))))}</span>${x.kind === "outside" ? ` <span class="ptag pout" title="a source or place outside the parts of the brain">outside the brain</span>` : ""}`;
      const what = hs.map(h => { const m = matOf(h.material);
        return `<li class="pwhat pm-${esc(m.key)}"><i class="pmat pm-${esc(m.key)}" title="${esc(m.title)}: ${esc(m.means)}"></i><span class="pwhat-t">${inl(raise(h.what))}<span class="pwsep"> · </span>${travelHTML(h)}</span></li>`; }).join("");
      return `<div class="ppiece pm-${esc((kinds.length === 1 ? kinds[0] : "mixed") || "unknown")}" data-piece="${esc((x && x.id) || "")}"${slug ? ` data-slug="${esc(slug)}"` : ""}>`
        + `<div class="ppiece-h">${nameHTML}${o.after || ""}</div>${what ? `<ul class="pwhats">${what}</ul>` : ""}</div>`;
    }
    const mapPieces = dir => (((j.pieces || {})[dir === "out" ? "out" : "in"]) || []).filter(Boolean);
    // the pieces on one side: the card's own lines where they are written, else the map's
    const pieces = dir => { const ls = flowOf(dir); return ls.length ? ls.map(s => cardPiece(s, mapPieces(dir), dir)) : mapPieces(dir); };
    // the parts the card's words name, each a press to its page, the way BV.personMark makes a person's name a press: a
    // part's whole name of two words or more, as its card writes it, in any line or paragraph, once per line, never inside
    // a link, a code, a label or a tag, the part's own name never (ctx.partNames: [[name, slug]])
    function mark(root) {
      const names = (ctx.partNames || []).filter(([w]) => /\s/.test(String(w || "").trim()));
      if (!root || !names.length || typeof document === "undefined") return 0;
      const by = new Map(names.map(([w, s]) => [w, s === j.slug ? null : s]));
      by.set(j.name, null);
      const reEsc = x => String(x).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      const re = new RegExp("(^|[^\\w])(" + [...by.keys()].sort((a, b) => b.length - a.length).map(reEsc).join("|") + ")(?!\\w)", "g");
      const SKIP = "a,button,code,pre,h1,h2,h3,h4,summary,.flabel,.ptag,.paddr,.plplace,.pflow-node,[data-open]";
      const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: x => x.parentElement && !x.parentElement.closest(SKIP) && x.nodeValue.trim() ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_REJECT });
      const nodes = [];
      while (walker.nextNode()) nodes.push(walker.currentNode);
      const seenBy = new Map();
      let made = 0;
      for (const node of nodes) {
        const blk = node.parentElement.closest("li,p,.fval,.pltext") || root;
        let seen = seenBy.get(blk);
        if (!seen) seenBy.set(blk, seen = new Set());
        const s = node.nodeValue;
        let m, last = 0, frag = null;
        re.lastIndex = 0;
        while ((m = re.exec(s))) {
          const w = m[2], slug = by.get(w), at = m.index + m[1].length;
          if (!slug || seen.has(slug)) continue;
          seen.add(slug);
          frag = frag || document.createDocumentFragment();
          frag.appendChild(document.createTextNode(s.slice(last, at)));
          const a = document.createElement("a");
          a.className = "partlink"; a.href = partHref(slug); a.textContent = w;
          frag.appendChild(a);
          last = at + w.length; made++;
        }
        if (frag) { frag.appendChild(document.createTextNode(s.slice(last))); node.replaceWith(frag); }
      }
      return made;
    }
    // the presses: every back at once, and a list of changes narrowed to one level
    function wire(el) {
      if (!el) return;
      const btn = el.querySelector(".pbacksbtn");
      const backs = () => [...el.querySelectorAll("section.igroup.plevel > details.igroup-fold")];
      const sync = () => {
        if (!btn) return;
        const all = backs(), open = all.length > 0 && all.every(d => d.open);
        btn.textContent = open ? "close every back" : "open every back";
        btn.setAttribute("aria-pressed", String(open));
        btn.hidden = !all.length;
      };
      if (btn) btn.addEventListener("click", () => { const all = backs(), to = !all.every(d => d.open); all.forEach(d => { d.open = to; }); sync(); });
      backs().forEach(d => d.addEventListener("toggle", sync));
      sync();
      el.querySelectorAll(".plevels").forEach(box => {
        let on = null;
        const counts = JSON.parse(box.dataset.counts || "{}"), kinds = changeKinds(counts);
        box.addEventListener("click", e => {
          const t = e.target.closest("[data-plevel]");
          if (!t || t.disabled) return;
          on = B.kinds.next(on, t.dataset.plevel);
          box.innerHTML = B.kinds.html(kinds, counts, on, "plevel", "show one level's changes");
          box.parentElement.querySelectorAll(".pl-change").forEach(li => { li.hidden = !!on && li.dataset.level !== on; });
        });
      });
    }
    return { blocks, draw, wire, mark, group, arrange, backCount, piece, pieces, pieceSource, pieceSlug, words: inl };
  };
  // 0.147.0: the four kinds of material a connected piece hands over, in the words of the map of what feeds what (its
  // legend), for the color on each piece and the legend beside the tree (the colors are the tokens --mat-<key> in
  // viewer-tokens.css)
  item.part.materials = [
    { key: "raw", title: "raw", means: "as its source made it", short: "as its source made it" },
    { key: "extracted", title: "extracted", means: "pulled out in one pass", short: "pulled out in one pass" },
    { key: "refined", title: "refined", means: "worked over again, checked or put together", short: "worked over again" },
    { key: "part-output", title: "another part's output", means: "a part's own record, such as a log line, a finding or a rule", short: "a part's own record" },
  ];
})();
