// live-feed.js -- Today's live feed, the column at the right of the page (0.143.0, 2026-12-04, brain-viewer T-0537).
// Select a recent item to focus it above Up first. Like the call feed, show the newest rows first,
// filter by kind and briefly highlight new arrivals.
//
//   BV.liveFeed.html(view, opts)   the feed from GET /api/today/feed; opts {kind: the kind shown, all: the earlier rows
//                                  unfolded, focus: the main focus's key, fresh: Set of row ids new since the last draw,
//                                  open: Set of folded rows opened}
//   BV.liveFeed.mount(el, o)       draws into el and reads the feed again every few seconds while the page is in sight;
//                                  o.view: a first answer the page already has; o.onPick(row): a press on a row that has
//                                  something to focus; o.onView(view): every answer, after it is drawn; o.focus(): the
//                                  key the main focus holds now, so its row is marked
//   BV.liveFeed.redraw()           draws again (the page's focus changed)
//
// Read only: the feed is what the brain already wrote (the answers inbox, the ledgers, the log, the sessions). The one
// write a press leads to is the page's own (POST /api/today/main-focus), made by o.onPick.
(function (root) {
  "use strict";
  const BV = root.BV = root.BV || {};
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  // the kinds, in the order of the presses: [kind, one, many]
  const KINDS = [["reply", "reply", "replies"], ["asked", "waiting", "waiting"], ["task", "task", "tasks"], ["question", "question", "questions"], ["made", "made", "made"]];
  const WORD = Object.fromEntries(KINDS.map(([k, one]) => [k, one]));
  const MANY = Object.fromEntries(KINDS.map(([k, , many]) => [k, many]));
  const LATEST = 30, POLL_MS = 10000;

  const CSS = `
  .lfeed { display: flex; flex-direction: column; min-height: 0; height: 100%; }
  .lfeed .lf-top { padding: 14px 16px 8px; border-bottom: 1px solid var(--rule-soft); }
  /* the head keeps its right corner free: on a window whose header wraps, the Done tab drops just under the header onto
     this corner and steps out of sight wherever it would cover words */
  .lfeed .lf-head { display: grid; grid-template-columns: 8px minmax(0, 1fr); column-gap: 9px; align-items: center; margin: 0 0 6px;
    padding-right: 128px; min-height: 38px; align-content: start; }
  .lfeed .lf-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); display: inline-block; align-self: center; }
  .lfeed.stale .lf-dot { background: var(--muted); }
  .lfeed .lf-name { font-family: var(--font-ui); font-size: 12px; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); font-weight: 600; }
  .lfeed .lf-state { grid-column: 2; font-size: 12px; color: var(--muted); }   /* its own line under the name, on purpose */
  .lfeed .lf-work { margin: 6px 0 8px; }
  /* 0.143.1: one line a session, its title cut to the line, how long ago at its end; two shown, the rest one press away */
  .lfeed .lf-wk { margin: 0; padding: 2px 0; font-size: 13.5px; line-height: 1.35; color: var(--ink); display: grid;
    grid-template-columns: 12px minmax(0, 1fr) auto; gap: 0 6px; align-items: baseline; }
  .lfeed .lf-wk .lf-wkt { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; min-width: 0; }
  .lfeed .lf-wk .lf-help { grid-column: 2 / -1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .lfeed .lf-wkmore { font: inherit; font-size: 12.5px; color: var(--accent); background: none; border: 0; padding: 1px 0 0 18px; cursor: pointer;
    text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
  .lfeed .lf-wk .pulse { width: 7px; height: 7px; border-radius: 50%; background: var(--accent); align-self: center; animation: lfpulse 2.2s ease-in-out infinite; }
  .lfeed .lf-wk.idle .pulse { background: transparent; border: 1.5px solid var(--muted); width: 7px; height: 7px; box-sizing: border-box; animation: none; }
  @keyframes lfpulse { 0%, 100% { opacity: 1; } 50% { opacity: .65; } }
  .lfeed .lf-wk a { color: inherit; text-decoration: none; }
  .lfeed .lf-wk a:hover { color: var(--accent); text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
  .lfeed .lf-wk .when { color: var(--muted); font-size: 12px; white-space: nowrap; }
  .lfeed .lf-help { margin: 1px 0 0; font-size: 12.5px; color: var(--ink-soft); }
  .lfeed .lf-kinds .kindpresses { gap: 5px; }   /* the presses are BV.kinds (viewer-common.js), shared with the call's live box */
  .lfeed .lf-list { flex: 1; min-height: 0; overflow: auto; padding: 4px 16px 16px; }
  .lfeed .lf-item { display: block; width: 100%; text-align: left; font: inherit; color: inherit; background: none; border: 0;
    border-top: 1px solid var(--rule-soft); padding: 9px 8px 8px; margin: 0 -8px; width: calc(100% + 16px); border-radius: var(--radius); }
  .lfeed .lf-item:first-child { border-top: 0; }
  .lfeed .lf-item.press { cursor: pointer; }
  .lfeed .lf-item.press:hover { background: var(--hover); }
  .lfeed .lf-item.press:focus-visible { outline: 2px solid var(--accent); outline-offset: -2px; }
  .lfeed .lf-item.on { background: var(--hover); box-shadow: inset 3px 0 0 var(--accent); }
  .lfeed .lf-item.fresh { animation: lfnew 2.4s ease-out 1; }
  /* Claude's own housekeeping (its closes, what it files for itself, what it asks someone else) reads quieter than what
     is for you or from you */
  .lfeed .lf-item.quiet .lf-text { color: var(--ink-soft); font-size: 13px; -webkit-line-clamp: 2; }
  .lfeed .lf-item.quiet .lf-what { color: var(--muted); }
  @keyframes lfnew { from { background: var(--hover); } to { background: transparent; } }
  .lfeed .lf-meta { display: flex; gap: 7px; align-items: baseline; font-size: 12px; color: var(--muted); margin: 0 0 3px; }
  .lfeed .lf-tag { font-family: var(--font-mono); font-size: 10.5px; letter-spacing: .08em; text-transform: uppercase; border: 1px solid var(--rule);
    border-radius: 3px; padding: 0 5px; color: var(--ink-soft); white-space: nowrap; }
  .lfeed .lf-tag.k-reply { background: var(--accent); border-color: var(--accent); color: var(--bg); }
  .lfeed .lf-tag.k-asked { border-color: var(--accent); color: var(--accent); }
  .lfeed .lf-what { color: var(--ink-soft); }
  .lfeed .lf-at { margin-left: auto; font-family: var(--font-mono); font-size: 11px; white-space: nowrap; }
  .lfeed .lf-text { margin: 0; font-size: 14px; line-height: 1.42; color: var(--ink); overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 4; -webkit-box-orient: vertical; overflow: hidden; }
  .lfeed .lf-meta .lf-title { color: var(--ink); font-size: 13px; font-weight: 600; min-width: 0; flex: 1 1 auto; overflow: hidden;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }
  /* Expand a row in place with "..." and collapse it with "less". */
  .lfeed .lf-item.open .lf-text, .lfeed .lf-item.open .lf-yours { display: block; -webkit-line-clamp: unset; overflow: visible; }
  .lfeed .lf-morebtn { font: inherit; font-size: 15px; font-weight: 600; line-height: 1; letter-spacing: .08em; color: var(--accent); background: var(--bg);
    border: 1px solid var(--accent); border-radius: 999px; padding: 1px 10px 5px; margin: 6px 0 0; cursor: pointer; }
  .lfeed .lf-morebtn:hover { border-color: var(--accent); }
  .lfeed .lf-yours { margin: 0 0 3px; font-size: 12.5px; line-height: 1.38; color: var(--muted); font-style: italic; overflow-wrap: anywhere;
    display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; overflow: hidden; }
  .lfeed .lf-about { margin: 3px 0 0; font-size: 12px; color: var(--muted); overflow-wrap: anywhere; }
  .lfeed .lf-sub { margin: 6px 0 0; padding: 0 0 0 10px; border-left: 2px solid var(--rule-soft); }
  .lfeed .lf-sub .lf-item { padding: 5px 6px; margin: 0 -6px; width: calc(100% + 12px); }
  .lfeed .lf-sub .lf-text { font-size: 13px; }
  .lfeed .lf-open { font-size: 12.5px; color: var(--accent); margin: 4px 0 0; text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
  .lfeed .lf-none { margin: 10px 0; font-size: 13.5px; color: var(--muted); }
  .lfeed .lf-fold { margin: 8px 0 0; }
  .lfeed .lf-fold button { font: inherit; font-size: 13px; color: var(--accent); background: none; border: 0; padding: 2px 0; cursor: pointer;
    text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
  `;
  function injectCss() {
    if (typeof document === "undefined" || document.getElementById("lfeed-css")) return;
    const s = document.createElement("style"); s.id = "lfeed-css"; s.textContent = CSS; (document.head || document.documentElement).appendChild(s);
  }

  // "4:13pm" today, "yesterday 9:02pm", else "12/2"; the day is computed from the date, never written
  function when(stamp) {
    const m = /^(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?/.exec(String(stamp || ""));
    if (!m) return "";
    const d = new Date(+m[1], +m[2] - 1, +m[3]), now = new Date();
    const day = x => `${x.getFullYear()}-${x.getMonth()}-${x.getDate()}`;
    const y = new Date(now); y.setDate(now.getDate() - 1);
    const clock = m[4] ? `${(+m[4] % 12) || 12}:${m[5]}${+m[4] < 12 ? "am" : "pm"}` : "";
    if (day(d) === day(now)) return clock || "today";
    if (day(d) === day(y)) return clock ? "yesterday " + clock : "yesterday";
    return `${+m[2]}/${+m[3]}`;
  }
  const minsWords = n => n < 1 ? "now" : n < 2 ? "a minute ago" : `${Math.round(n)} min ago`;
  const plural = (n, w, ws) => `${n} ${n === 1 ? w : (ws || w + "s")}`;

  // what happened, in words, beside the kind's label
  function what(r) {
    const who = r.who === "you" ? "you" : (r.who || "Claude");
    if (r.group) {
      const n = r.count, thing = r.kind === "question" ? plural(n, "question") : r.kind === "made" ? plural(n, "document") : plural(n, "task");
      if (r.did === "done") return `${who} closed ${thing}`;
      if (r.did === "answered") return `${who} answered ${thing}`;
      if (r.did === "asked") return `${who} asked ${thing}`;
      if (r.did === "new") return `${who} filed ${thing}${r.whom ? " for " + (r.whom === "you" ? "you" : r.whom === who ? "itself" : r.whom) : ""}`;
      if (r.did === "changed") return `${who} changed ${thing}`;
      return `${who} made ${thing}`;
    }
    switch (r.kind) {
      case "reply": return r.did === "notepad" ? "Claude replied to your note" : r.did === "answer" ? "Claude replied to your answer"
        : r.did === "upload" ? "Claude replied about your file" : "Claude replied";
      case "asked": return "you sent it; no reply yet";
      case "task": return r.did === "done" ? `done by ${who}` : `new, for ${r.whom === "you" ? "you" : (r.whom || "Claude")}`;
      case "question": return r.did === "answered" ? (who === "you" ? "you answered" : `answered by ${who}`)
        : `asked of ${r.whom === "you" ? "you" : (r.whom || "you")}${who !== "Claude" && who !== "you" ? " by " + who : ""}`;
      case "made": return r.did === "changed" ? `${who} changed` : `${who} made`;
    }
    return "";
  }
  const rid = r => [r.kind, r.did || "", r.at, r.target || "", r.count || ""].join("|");
  // the words of a ledger item and of Claude's reply go through the door every card's words go through: an id is drawn as
  // the item's chip, a path as the file's name, a correction by its words (the easy-to-use rule 12); his own words do not
  const door = (t, project) => (BV.ledgerText ? BV.ledgerText(t, project || undefined) : esc(t));

  function rowHTML(r, opts, sub) {
    const press = !!r.target, on = press && opts.focus && opts.focus === r.target;
    const open = r.group && opts.open && opts.open.has(rid(r));
    const yours = r.kind === "reply" && r.yours ? `<p class="lf-yours">you: ${esc(r.yours)}</p>` : "";
    const also = r.also && r.also.length ? `<p class="lf-about">and ${plural(r.also.length, "other note")} you sent with it</p>` : "";
    // 0.143.1: a reply or what waits on Claude is named in its head by what it was about; the other kinds say what happened
    const named = (r.kind === "reply" || r.kind === "asked") && !!r.about;
    const about = r.about && !named && r.kind !== "made" ? `<p class="lf-about">on ${esc(r.about)}</p>` : "";
    const text = r.group ? "" : `<p class="lf-text">${r.kind === "made" ? esc(r.text) : door(r.text, r.project)}</p>`;
    const kids = r.group ? (open ? `<div class="lf-sub">${r.group.map(g => rowHTML(g, opts, true)).join("")}</div>`
      : `<p class="lf-open">show ${r.count === 1 ? "it" : "them"}</p>`) : "";
    const fresh = opts.fresh && opts.fresh.has(rid(r)) ? " fresh" : "";
    const forYou = r.kind === "reply" || r.kind === "asked" || r.kind === "made" || r.who === "you" || r.whom === "you" || (!r.group && r.mine);
    const quiet = forYou ? "" : " quiet";
    const tag = sub ? "" : `<span class="lf-tag k-${esc(r.kind)}">${esc(WORD[r.kind] || r.kind)}</span>`;
    const attrs = press ? ` role="button" tabindex="0" data-lfpick="${esc(r.target)}" title="put this in the main focus, above Up first"`
      : r.group ? ` role="button" tabindex="0" data-lfopen="${esc(rid(r))}" title="${open ? "fold them" : "show them"}"` : "";
    const opened = opts.more && opts.more.has(rid(r)) ? " open" : "";
    return `<div class="lf-item k-${esc(r.kind)}${press || r.group ? " press" : ""}${on ? " on" : ""}${fresh}${quiet}${opened}"${attrs} data-lfid="${esc(rid(r))}">`
      + `<div class="lf-meta">${tag}${named ? `<span class="lf-title" title="${esc(r.about)}">${esc(r.about)}</span>` : `<span class="lf-what">${esc(what(r))}</span>`}<span class="lf-at">${esc(when(r.at))}</span></div>`
      + yours + text + also + about + kids + `</div>`;
  }

  function workHTML(w, open) {
    if (!w || !w.length) return "";
    const shown = open ? w.slice(0, 8) : w.slice(0, 2), rest = w.length - Math.min(w.length, open ? 8 : 2);
    return `<div class="lf-work" aria-label="Claude at work now">` + shown.map(s => {
      const from = s.started ? new Date(s.started) : null;
      const at = from && !isNaN(from) ? from.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase().replace(" ", "") : "";
      const title = s.title || (s.auto ? "an automatic run" : at ? `a session from ${at}` : "a session with no name yet");
      const helpers = (s.helpers || []).slice(0, 2).map(h => `<p class="lf-help">with a helper${h.model ? " on " + esc(h.model) : ""}: ${esc(h.what)}</p>`).join("");
      return `<div class="lf-wk${s.idleMin >= 3 ? " idle" : ""}"><span class="pulse" aria-hidden="true"></span>`
        + `<a class="lf-wkt" href="/chat" title="${esc(title)}: every session running on this machine, on the Chat page">${esc(title)}</a>`
        + `<span class="when">${s.model ? esc(s.model) + " · " : ""}${esc(minsWords(s.idleMin))}</span>${helpers}</div>`;
    }).join("") + (w.length > 2 ? `<button type="button" class="lf-wkmore" data-lfwork="${open ? 0 : 1}">${open ? "fewer" : `and ${rest} more`}</button>` : "") + `</div>`;
  }


  function html(v, opts = {}) {
    injectCss();
    if (!v) return `<div class="lfeed stale"><div class="lf-top"><div class="lf-head"><span class="lf-dot"></span><span class="lf-name">Live feed</span><span class="lf-state">reading…</span></div></div></div>`;
    if (v.error) return `<div class="lfeed stale"><div class="lf-top"><div class="lf-head"><span class="lf-dot"></span><span class="lf-name">Live feed</span></div><p class="lf-none">The feed could not be read: ${esc(v.error)}</p></div></div>`;
    const rows = v.items || [];
    const counts = v.counts || {};
    const shown = opts.kind ? rows.filter(r => r.kind === opts.kind) : rows;
    const cut = opts.kind || opts.all ? shown.length : Math.min(LATEST, shown.length);
    const kinds = `<div class="lf-kinds">${BV.kinds.html(KINDS.map(([k, , many]) => [k, many]), counts, opts.kind, "lfkind")}</div>`;
    const work = v.working ? workHTML(v.working, opts.workOpen) : "";
    const list = shown.length ? shown.slice(0, cut).map(r => rowHTML(r, opts)).join("")
      : `<p class="lf-none">${opts.kind ? "Nothing of this kind in the last day." : "Nothing in the last day yet. What you send, Claude's replies and what gets filed, closed and made appear here as they happen."}</p>`;
    const fold = !opts.kind && shown.length > LATEST
      ? `<p class="lf-fold"><button type="button" data-lfall="${opts.all ? 0 : 1}">${opts.all ? "fewer" : `${shown.length - cut} earlier`}</button></p>` : "";
    const state = v.at ? `as of ${when(v.at.replace("T", " "))}` : "";
    return `<div class="lfeed${opts.stale ? " stale" : ""}"><div class="lf-top"><div class="lf-head"><span class="lf-dot" aria-hidden="true"></span><span class="lf-name">Live feed</span><span class="lf-state">${esc(state)}</span></div>`
      + work + kinds + `</div><div class="lf-list">${list}${fold}</div></div>`;
  }

  // ---- mounted: one feed per page, kept current ----
  const F = { el: null, view: null, kind: null, all: false, open: new Set(), more: new Set(), ids: null, timer: 0, o: {}, stale: false, sig: "" };
  // a row whose words are cut gets its "..." press (measured once drawn, so only rows that need one carry it); an opened
  // row gets "less"
  function moreMarks(root) {
    for (const it of root.querySelectorAll(".lf-item[data-lfid]")) {
      if (it.querySelector(":scope > .lf-morebtn")) continue;
      const open = it.classList.contains("open");
      const cut = !open && [...it.querySelectorAll(":scope > .lf-text, :scope > .lf-yours")].some(x => x.scrollHeight > x.clientHeight + 2);
      if (!open && !cut) continue;
      const b = document.createElement("button");
      b.type = "button"; b.className = "lf-morebtn"; b.dataset.lfmore = it.dataset.lfid;
      b.textContent = open ? "less" : "…"; b.title = open ? "fold it again" : "show all of it here";
      it.appendChild(b);
    }
  }
  const sig = v => !v ? "" : JSON.stringify([(v.items || []).map(rid), (v.working || []).map(w => [w.title, Math.min(3, Math.floor(w.idleMin)), (w.helpers || []).map(h => h.what)])]);
  function draw(fresh) {
    if (!F.el || !F.el.isConnected) return;
    const list = F.el.querySelector(".lf-list"), top = list ? list.scrollTop : 0;
    F.el.innerHTML = html(F.view, { kind: F.kind, all: F.all, open: F.open, more: F.more, workOpen: F.workOpen, fresh, focus: F.o.focus ? F.o.focus() : null, stale: F.stale });
    moreMarks(F.el);
    const l2 = F.el.querySelector(".lf-list"); if (l2 && top) l2.scrollTop = top;
  }
  async function poll() {
    clearTimeout(F.timer);
    if (typeof document !== "undefined" && document.visibilityState === "hidden") return;   // read again when it is back in sight
    let v = null;
    try { const r = await fetch("/api/today/feed", { cache: "no-store" }); v = await r.json(); if (!r.ok && !v.error) v = { error: "the server answered " + r.status }; }
    catch (e) { v = null; }
    if (v && !v.error) {
      const s = sig(v), ids = new Set((v.items || []).map(rid));
      const fresh = F.ids ? new Set([...ids].filter(x => !F.ids.has(x))) : null;
      const changed = s !== F.sig || F.stale;
      F.view = v; F.ids = ids; F.sig = s; F.stale = false;
      if (changed) draw(fresh && fresh.size ? fresh : null);
      else { const st = F.el && F.el.querySelector(".lf-state"); if (st) st.textContent = `as of ${when(v.at.replace("T", " "))}`; }
      if (F.o.onView) { try { F.o.onView(v); } catch (e) { /* the page's own trouble */ } }
    } else if (F.view) { F.stale = true; draw(null); }
    else { F.view = v || { error: "the server did not answer" }; draw(null); }
    F.timer = setTimeout(poll, POLL_MS);
  }
  function mount(el, o = {}) {
    injectCss();
    F.el = el; F.o = o;
    if (o.view && !F.view) { F.view = o.view; F.ids = new Set((o.view.items || []).map(rid)); F.sig = sig(o.view); }
    draw(null);
    poll();
  }
  if (typeof document !== "undefined") {
    document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible" && F.el) poll(); });
    const act = e => {
      const t = e.target && e.target.closest && e.target.closest(".lfeed [data-lfwork], .lfeed [data-lfmore], .lfeed [data-lfkind], .lfeed [data-lfall], .lfeed [data-lfopen], .lfeed [data-lfpick]");
      if (!t || !F.el || !F.el.contains(t)) return false;
      if (t.dataset.lfpick || t.dataset.lfopen) {
        const inner = e.target.closest("a, .idref, .filelink, [data-open], .wikilink, button, summary");
        if (inner && t.contains(inner) && inner !== t) return false;          // the chip or the link inside the row acts, not the row
      }
      if (t.dataset.lfwork) { F.workOpen = t.dataset.lfwork === "1"; draw(null); return true; }
      if (t.dataset.lfmore) {
        const it = t.closest(".lf-item"), k = t.dataset.lfmore, open = !F.more.has(k);
        open ? F.more.add(k) : F.more.delete(k);
        if (it) { it.classList.toggle("open", open); t.remove(); moreMarks(it.parentElement || it); }
        return true;
      }
      if (t.dataset.lfkind) { if (t.disabled) return true; F.kind = BV.kinds.next(F.kind, t.dataset.lfkind); draw(null); return true; }
      if (t.dataset.lfall) { F.all = t.dataset.lfall === "1"; draw(null); return true; }
      if (t.dataset.lfopen) { const k = t.dataset.lfopen; F.open.has(k) ? F.open.delete(k) : F.open.add(k); draw(null); return true; }
      if (t.dataset.lfpick) {
        const row = findRow(t.closest("[data-lfid]") && t.closest("[data-lfid]").dataset.lfid, t.dataset.lfpick);
        if (F.o.onPick) F.o.onPick(row || { target: t.dataset.lfpick });
        return true;
      }
      return false;
    };
    document.addEventListener("click", e => { if (act(e)) e.preventDefault(); });
    document.addEventListener("keydown", e => {
      if ((e.key === "Enter" || e.key === " ") && e.target && e.target.matches && e.target.matches(".lfeed [role=button]")) { if (act(e)) e.preventDefault(); }
    });
  }
  function findRow(id, target) {
    for (const r of (F.view && F.view.items) || []) {
      if (rid(r) === id) return r;
      for (const g of r.group || []) if (rid(g) === id) return g;
    }
    return ((F.view && F.view.items) || []).find(r => r.target === target) || null;
  }
  // the row a target was last seen on (the page's main focus draws a note or a file from it)
  function rowFor(target) {
    for (const r of (F.view && F.view.items) || []) {
      if (r.target === target) return r;
      for (const g of r.group || []) if (g.target === target) return g;
      for (const a of r.also || []) if (a.target === target) return Object.assign({}, r, a, { also: null });
    }
    return null;
  }

  BV.liveFeed = { html, mount, redraw: () => draw(null), rowFor, view: () => F.view, kinds: KINDS.map(k => k[0]), when };
})(typeof window !== "undefined" ? window : globalThis);
