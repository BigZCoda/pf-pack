// live-box.js -- a call's live box, drawn the same way on the call page and on Today (0.140.0, 2026-12-02, T-0504).
// The owner, 12/02, after Claude followed a partner's interview of a candidate and sent him connections in chat as they came
// up: "Maybe it can be a live box of different types of questions and some are labeled as stokes or something idk."
// A Claude session following the call (skills/call-stoke/call-stoke-skill.md) writes each thing worth his attention into
// the call's live file through skills/call-stoke/live.py; this file draws it, one component for every page (Correction
// #133), and reads it again every few seconds while the call runs:
//
//   BV.liveBox.html(view, opts)        -> one call's box from GET /api/call/live (or one row of GET /api/calls/live)
//                                         opts {compact: Today's few newest items and a press to the call page}
//                                         opts {latest: n, the newest n drawn and the rest one press away (0.142.0)}
//   BV.liveBox.mountCall(el, prep, o)  fills el with the call's box and keeps it current; o.active() says whether the call
//                                         is on now (with no live file yet the page asks again while it is); o.latest(view)
//                                         the number of newest items it draws before its press for the rest; safe to call
//                                         again after the page redraws, it draws into the new element at once
//   BV.liveBox.mountToday(el)          the calls a session is following now, above Today's calls; nothing when none
//
// The box is read only: the follower is the one writer, so the page never races it. Newest first; the four kinds are
// labeled (stoke, question, follow-up, flag), and a press on a kind shows only that kind.
(function (root) {
  "use strict";
  const BV = root.BV = root.BV || {};
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const clock = iso => { const d = new Date(iso); return isNaN(d) ? "" : d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }).toLowerCase().replace(" ", ""); };
  const minsAgo = iso => { const d = new Date(iso); return isNaN(d) ? null : Math.max(0, Math.round((Date.now() - d.getTime()) / 60000)); };
  const KINDS = [["stoke", "stoke", "stokes"], ["question", "question", "questions"], ["follow-up", "follow-up", "follow-ups"], ["flag", "flag", "flags"]];
  const WORD = Object.fromEntries(KINDS.map(([k, one]) => [k, one]));
  const MANY = Object.fromEntries(KINDS.map(([k, , many]) => [k, many]));
  const LIVE_MS = 4000, WAIT_MS = 12000, IDLE_MS = 60000, TODAY_MS = 10000;

  const CSS = `
  .lbox { background: var(--surface); border: 1px solid var(--accent); border-radius: var(--radius-lg); padding: 12px 16px 10px; margin: 0 0 18px; }
  .lbox.ended { border-color: var(--rule); }
  .lbox .lb-head { display: flex; gap: 10px; align-items: baseline; flex-wrap: wrap; margin: 0 0 8px; }
  .lbox .lb-name { font-family: var(--font-ui); font-size: 12px; letter-spacing: .16em; text-transform: uppercase; color: var(--accent); font-weight: 600; }
  .lbox.ended .lb-name { color: var(--muted); }
  .lbox .lb-dot { width: 8px; height: 8px; border-radius: 50%; background: var(--accent); display: inline-block; align-self: center; }
  .lbox.quiet .lb-dot, .lbox.ended .lb-dot { background: var(--muted); }
  .lbox .lb-state { font-size: 12.5px; color: var(--muted); }
  .lbox .lb-title { font-family: var(--font-title); font-size: 18px; color: var(--ink); margin: 0 0 6px; }
  .lbox .lb-title a { color: inherit; text-decoration: none; border-bottom: 1px dotted var(--rule); }
  .lbox .lb-title a:hover { color: var(--accent); border-bottom-color: var(--accent); }
  .lbox .lb-kinds { margin: 0 0 8px; }   /* the presses themselves are BV.kinds (viewer-common.js), their look .kindpresses */
  .lbox .lb-list { max-height: 44vh; overflow: auto; }
  .lbox.compact .lb-list { max-height: none; overflow: visible; }
  /* 0.142.0 (the review after the fold: opened, the list kept its own 44vh scroll inside the side column, which scrolls
     already, and cut its third item in half): a box that folds is never capped; the column it sits in scrolls */
  .lbox.folds .lb-list { max-height: none; overflow: visible; }
  .lbox .lb-item { padding: 9px 0 8px; border-top: 1px solid var(--rule-soft); }
  .lbox .lb-item:first-child { border-top: 0; padding-top: 2px; }
  .lbox .lb-item.fresh { animation: lbnew 2.4s ease-out 1; }
  @keyframes lbnew { from { background: var(--hover); } to { background: transparent; } }
  .lbox .lb-meta { display: flex; gap: 8px; align-items: baseline; font-size: 12px; color: var(--muted); margin: 0 0 3px; }
  .lbox .lb-tag { font-family: var(--font-mono); font-size: 10.5px; letter-spacing: .08em; text-transform: uppercase; border: 1px solid var(--rule);
    border-radius: 3px; padding: 0 6px; color: var(--ink-soft); }
  .lbox .lb-tag.k-stoke { background: var(--accent); border-color: var(--accent); color: var(--bg); }
  .lbox .lb-tag.k-question { border-color: var(--accent); color: var(--accent); }
  .lbox .lb-tag.k-flag { border-color: var(--danger); color: var(--danger); }
  .lbox .lb-for { color: var(--ink-soft); }
  .lbox .lb-at { margin-left: auto; font-family: var(--font-mono); font-size: 11px; }
  .lbox .lb-text { margin: 0; font-size: 15px; line-height: 1.45; color: var(--ink); }
  .lbox .lb-why { margin: 3px 0 0; font-size: 13px; line-height: 1.4; color: var(--ink-soft); }
  .lbox .lb-said { margin: 3px 0 0; font-size: 12.5px; line-height: 1.4; color: var(--muted); font-style: italic; }
  .lbox .lb-said .who { font-style: normal; }
  /* 2026-12-04 (the owner's note during a guest's call: a stoke opens to a suggested talking point): the words he
     could say, folded under the stoke on the call page and on Today alike; a press on "What you could say" opens it */
  .lbox .lb-talk { margin: 5px 0 0; }
  .lbox .lb-talk summary { font-size: 13px; color: var(--accent); cursor: pointer; list-style: none; }
  .lbox .lb-talk summary::-webkit-details-marker { display: none; }
  .lbox .lb-talk summary::before { content: "▸"; display: inline-block; width: 1em; transition: transform .15s; }
  .lbox .lb-talk[open] summary::before { transform: rotate(90deg); }
  .lbox .lb-talk p { margin: 4px 0 0 1em; font-size: 14.5px; line-height: 1.45; color: var(--ink); }
  /* Rate an item during or after a call. Press the same rating again to remove it. */
  .lbox .lb-rate { display: flex; gap: 6px; margin: 5px 0 0; }
  .lbox .lb-rate button { font: inherit; font-size: 11.5px; line-height: 1.5; border: 1px solid var(--rule); background: transparent; color: var(--muted);
    border-radius: 999px; padding: 0 9px; cursor: pointer; }
  .lbox .lb-rate button:hover { border-color: var(--accent); color: var(--accent); }
  .lbox .lb-rate button.on { border-color: var(--accent); background: var(--accent); color: var(--bg); }
  .lbox .lb-none { margin: 2px 0 6px; font-size: 13.5px; color: var(--muted); }
  .lbox .lb-more { margin: 6px 0 0; font-size: 13px; }
  .lbox .lb-more a { color: var(--accent); }
  .lbox .lb-fold { margin: 4px 0 0; }
  .lbox .lb-fold button { font: inherit; font-size: 13.5px; color: var(--accent); background: none; border: 0; padding: 2px 0; cursor: pointer;
    text-decoration: underline; text-decoration-color: var(--rule); text-underline-offset: 3px; }
  .lbox .lb-fold button:hover { text-decoration-color: currentColor; }
  `;
  function injectCss() {
    if (typeof document === "undefined" || document.getElementById("lbox-css")) return;
    const s = document.createElement("style"); s.id = "lbox-css"; s.textContent = CSS; (document.head || document.documentElement).appendChild(s);
  }

  function stateWords(v) {
    const n = v.count || 0, so = `${n} so far`;
    if (v.state === "ended") return `the call has ended · ${n === 1 ? "one thing" : n + " things"} came up${v.replay ? " · a replay" : ""}`;
    if (v.quiet) { const m = minsAgo(v.beatAt); return `${so} · the follower has gone quiet${m != null ? ` (${m} min)` : ""}`; }
    return `${so} · listening${v.replay ? " · a replay of the call" : ""}`;
  }
  // compact (Today): the label, who it is for and the words; why and the line it came from are on the call page
  // the stokes the owner has opened to their talking point stay open when the box redraws (key: the live file and the item id)
  const openTalk = new Set();
  const RATE = ["useful", "not useful"];
  function rateHTML(file, id, cur) {
    if (!file || !id) return "";
    return `<div class="lb-rate" role="group" aria-label="rate it">${RATE.map(r => `<button type="button" data-lbrate="${esc(r)}" data-file="${esc(file)}" data-id="${esc(id)}"`
      + ` class="${cur === r ? "on" : ""}" aria-pressed="${cur === r}" title="${cur === r ? "take this rating back" : "rate it " + r + "; the session that follows your calls learns from it"}">${esc(r)}</button>`).join("")}</div>`;
  }
  function itemHTML(i, freshIds, compact, file, ratings) {
    const tk = (file || "") + "#" + i.id;
    const from = i.from || {};
    const said = from.said && !compact ? `<p class="lb-said">“${esc(from.said)}”${from.speaker ? ` <span class="who">· ${esc(from.speaker)}</span>` : ""}</p>` : "";
    return `<div class="lb-item k-${esc(i.type)}${freshIds && freshIds.has(i.id) ? " fresh" : ""}" data-kind="${esc(i.type)}" data-id="${esc(i.id)}">
      <div class="lb-meta"><span class="lb-tag k-${esc(i.type)}">${esc(WORD[i.type] || i.type)}</span>${i.for ? `<span class="lb-for">for ${esc(i.for)}</span>` : ""}<span class="lb-at">${esc(clock(from.t || i.at))}</span></div>
      <p class="lb-text">${esc(i.text)}</p>
      ${i.talk ? `<details class="lb-talk"${openTalk.has(tk) ? " open" : ""} data-talk="${esc(tk)}"><summary>What you could say</summary><p>${esc(i.talk)}</p></details>` : ""}
      ${i.why && !compact ? `<p class="lb-why">${esc(i.why)}</p>` : ""}${said}${rateHTML(file, i.id, ((ratings || {})[i.id] || {}).rating)}</div>`;
  }
  // one call's box; opts.compact (Today): the newest few and a press to the call; opts.kind: the kind shown; opts.fresh: ids
  // that arrived since the last draw, lit for a moment
  function html(v, opts = {}) {
    if (!v || !v.exists) return "";
    injectCss();
    const items = (v.items || []).slice().reverse();
    const shown = opts.kind ? items.filter(i => i.type === opts.kind) : items;
    const counts = Object.fromEntries(KINDS.map(([k]) => [k, items.filter(i => i.type === k).length]));
    const name = v.state === "ended" ? "What came up live" : "Live from the call";
    // 0.143.3 (T-0540): the one row of kind presses Today's live feed draws too
    const kinds = opts.compact ? "" : `<div class="lb-kinds">${BV.kinds.html(KINDS.map(([k, , many]) => [k, many]), counts, opts.kind, "lbkind")}</div>`;
    // 0.142.0 (the 12/03 look at the call page: the whole replay headed the side column and pushed the notes down):
    // opts.latest draws the newest n and a press for the rest ("5 earlier", or "all 9" when n is 0); opts.unfolded, the
    // rest shown, draws the press that folds them again at the top, under the kinds, so it is never a long scroll away.
    // A kind pressed shows all of that kind. A box that folds is never capped with a scroll of its own (.folds).
    const folds = !opts.compact && !opts.kind && opts.latest != null;
    const cut = opts.compact ? 3 : folds && !opts.unfolded ? Math.min(opts.latest, shown.length) : shown.length;
    const list = shown.length ? shown.slice(0, cut).map(i => itemHTML(i, opts.fresh, opts.compact, v.file, v.ratings)).join("")
      : `<p class="lb-none">${v.state === "ended" ? "Nothing came up that needed you." : "Nothing yet. Stokes, questions, follow-ups and flags appear here as the call goes."}</p>`;
    const fold = !folds ? "" : !opts.unfolded && shown.length > cut
      ? `<p class="lb-fold"><button type="button" data-lball="1">${cut ? `${shown.length - cut} earlier` : `all ${shown.length}`}</button></p>`
      : opts.unfolded && shown.length > opts.latest ? `<p class="lb-fold"><button type="button" data-lball="0">fewer</button></p>` : "";
    const more = opts.compact && v.href ? `<p class="lb-more"><a href="${esc(v.href)}">${shown.length > 3 ? `all ${v.count} on the call page` : "the call page"}</a></p>` : "";
    const title = opts.compact && v.title ? `<p class="lb-title">${v.href ? `<a href="${esc(v.href)}">${esc(v.title)}</a>` : esc(v.title)}</p>` : "";
    return `<div class="lbox${v.state === "ended" ? " ended" : ""}${v.quiet ? " quiet" : ""}${opts.compact ? " compact" : ""}${!opts.compact && opts.latest != null ? " folds" : ""}" data-livebox-file="${esc(v.file || "")}">
      <div class="lb-head"><span class="lb-dot" aria-hidden="true"></span><span class="lb-name">${name}</span><span class="lb-state">${esc(stateWords(v))}</span></div>
      ${title}${kinds}${opts.unfolded ? fold : ""}${list ? `<div class="lb-list">${list}</div>` : ""}${opts.unfolded ? "" : fold}${more}</div>`;
  }

  async function getJSON(url) {
    const r = await fetch(url, { cache: "no-store" });
    if (!r.ok) throw new Error(url + " answered " + r.status);
    return r.json();
  }
  const sig = v => v && v.exists ? [v.state, v.quiet, v.count, (v.items || []).map(i => i.id + (i.talk ? "+" : "")).join(","), JSON.stringify(v.ratings || {})].join("|") : "none";

  // ---- the call page: one box, kept current ----
  const CALL = { prep: null, el: null, view: null, kind: null, seen: null, timer: 0, active: () => false, latest: null, all: false };
  function drawCall(fresh) {
    if (!CALL.el || !CALL.el.isConnected) return;
    const latest = typeof CALL.latest === "function" ? CALL.latest(CALL.view) : CALL.latest;
    CALL.el.innerHTML = html(CALL.view, { kind: CALL.kind, fresh, latest: latest == null ? null : latest, unfolded: CALL.all });
    CALL.el.closest("[data-sec='live']") && (CALL.el.closest("[data-sec='live']").hidden = !(CALL.view && CALL.view.exists));
  }
  async function pollCall() {
    clearTimeout(CALL.timer);
    const prep = CALL.prep;
    if (!prep) return;
    let v = null;
    try { v = await getJSON("/api/call/live?prep=" + encodeURIComponent(prep)); } catch (e) { v = CALL.view; }
    if (prep !== CALL.prep) return;
    const before = sig(CALL.view);
    const old = new Set(((CALL.view && CALL.view.items) || []).map(i => i.id));
    CALL.view = v;
    if (sig(v) !== before) drawCall(CALL.seen ? new Set(((v && v.items) || []).map(i => i.id).filter(id => !old.has(id))) : null);
    CALL.seen = true;
    // live: every few seconds; no file yet: often while the call is on, once a minute before it (the page only has a
    // place for the box on the call's own day); ended: no more reads
    const next = v && v.exists ? (v.state === "live" ? LIVE_MS : 0) : (CALL.active() ? WAIT_MS : IDLE_MS);
    if (next) CALL.timer = setTimeout(pollCall, next);
  }
  function mountCall(el, prep, o = {}) {
    injectCss();
    CALL.el = el;
    if (o.active) CALL.active = o.active;
    if (o.latest !== undefined) CALL.latest = o.latest;
    if (prep !== CALL.prep) {
      CALL.prep = prep; CALL.kind = null; CALL.all = false;
      CALL.view = o.view && o.view.exists ? o.view : null; CALL.seen = CALL.view ? true : null;
      if (CALL.view) drawCall(null);
      pollCall();
    }
    else drawCall(null);
  }

  // ---- Today: every call followed now ----
  const TODAY = { el: null, calls: [], timer: 0, ids: null };
  async function pollToday() {
    clearTimeout(TODAY.timer);
    let calls = TODAY.calls;
    try { calls = (await getJSON("/api/calls/live")).calls || []; } catch (e) { /* drawn as it was */ }
    const ids = new Set(calls.flatMap(c => (c.items || []).map(i => c.file + "#" + i.id)));
    const fresh = TODAY.ids ? new Set(calls.flatMap(c => (c.items || []).filter(i => !TODAY.ids.has(c.file + "#" + i.id)).map(i => i.id))) : null;
    const changed = calls.map(sig).join(";") !== TODAY.calls.map(sig).join(";") || !TODAY.ids;
    TODAY.calls = calls; TODAY.ids = ids;
    if (changed && TODAY.el && TODAY.el.isConnected) {
      TODAY.el.innerHTML = calls.map(c => html(Object.assign({ exists: true }, c), { compact: true, fresh })).join("");
      TODAY.el.hidden = !calls.length;
    }
    TODAY.timer = setTimeout(pollToday, TODAY_MS);
  }
  function mountToday(el) { injectCss(); TODAY.el = el; if (el) el.hidden = true; pollToday(); }

  // a rating press: kept on the server beside the live file, then drawn again wherever that call's box is
  async function rate(btn) {
    const file = btn.dataset.file, id = btn.dataset.id, want = btn.classList.contains("on") ? null : btn.dataset.lbrate;
    btn.disabled = true;
    let j = null;
    try {
      const r = await fetch("/api/call/live/rate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ file, id, rating: want }) });
      j = await r.json(); if (!r.ok) j = null;
    } catch (err) { j = null; }
    btn.disabled = false;
    if (!j) return;
    if (CALL.view && CALL.view.file === file) { CALL.view.ratings = j.ratings; drawCall(null); }
    let todayHas = false;
    for (const c of TODAY.calls) if (c.file === file) { c.ratings = j.ratings; todayHas = true; }
    if (todayHas && TODAY.el && TODAY.el.isConnected) TODAY.el.innerHTML = TODAY.calls.map(c => html(Object.assign({ exists: true }, c), { compact: true })).join("");
  }
  if (typeof document !== "undefined") document.addEventListener("click", e => {
    const rb = e.target.closest && e.target.closest(".lbox [data-lbrate]");
    if (rb) { e.preventDefault(); if (!rb.disabled) rate(rb); return; }
    const f = e.target.closest && e.target.closest(".lbox [data-lball]");
    if (f) { CALL.all = f.dataset.lball === "1"; drawCall(null); return; }
    const b = e.target.closest && e.target.closest(".lbox [data-lbkind]"); if (!b || b.disabled) return;
    const was = CALL.kind;
    CALL.kind = BV.kinds.next(CALL.kind, b.dataset.lbkind);
    // Clearing the filter restores all items, even after a call ends. Use fewer to fold them again.
    if (was && !CALL.kind) CALL.all = true;
    drawCall(null);
  });

  if (typeof document !== "undefined") document.addEventListener("toggle", e => {
    const d = e.target; if (!d || !d.matches || !d.matches(".lbox details.lb-talk")) return;
    d.open ? openTalk.add(d.dataset.talk) : openTalk.delete(d.dataset.talk);
  }, true);

  BV.liveBox = { html, mountCall, mountToday, kinds: KINDS.map(k => k[0]) };
})(typeof window !== "undefined" ? window : globalThis);
