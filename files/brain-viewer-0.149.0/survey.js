// survey.js -- a question set drawn as cards to press through (0.127.6): one renderer, two places. The survey page
// (survey.html) draws one set as the whole page; a task's workspace (thread.html) draws every set linked on the task in
// its Questions section, under Working on (the owner's 11/16 recording: the workspace had no place to answer the task's
// questions). Both read GET /api/survey, and both save each press, and each note when its box is left, through POST
// /api/survey/answer, so the file stays the record and the two places always agree. The saves of one set run one after
// another, and each sends what the card shows when it goes, so a press and a note leaving its box never cross.
// Layout lives in viewer-tokens.css (.sv-*).
window.BVSurvey = (function () {
  const esc = BV.esc;
  const answered = it => !!(it.choice || it.note);
  const count = S => (S.items || []).filter(answered).length;
  const progressText = S => `${count(S)} of ${(S.items || []).length} answered`;
  const answerWords = it => it.choice && it.note ? `${it.choice}. ${it.note}` : it.choice || it.note || "";
  const SETS = {};
  let seq = 0;

  // add(S, {prefix, flat, fold, onChange}) -> a set: one question set as the server read it, kept here so its cards,
  // its saves and its count stay together. prefix: the cards' id before the item's number (the survey page keeps item-);
  // flat: drawn inside another card, with no frame of its own; fold: an answered question is one line showing its
  // answer, with a press to change it; onChange(set): after any card of the set is marked again.
  function add(S, opts = {}) {
    const key = "s" + (++seq);
    const set = { key, S, base: String(S.path || "").split("/").slice(0, -1).join("/"), prefix: opts.prefix || `sv-${key}-`,
                  flat: !!opts.flat, fold: !!opts.fold, onChange: opts.onChange || null, chain: Promise.resolve() };
    SETS[key] = set;
    return set;
  }
  const itemOf = (set, n) => set.S.items.find(x => x.n === n);
  const cardOf = (set, n) => document.getElementById(set.prefix + n);
  const setOf = el => { const h = el && el.closest && el.closest("[data-svset]"); return h ? SETS[h.dataset.svset] || null : null; };

  function cardHTML(set, it) {
    const S = set.S, locked = !S.canWrite || it.line == null;
    const opts = (it.options || []).map(o => `<button type="button" class="btn sv-opt${o === it.choice ? " on" : ""}" data-opt="${esc(o)}" aria-pressed="${o === it.choice}"${locked ? " disabled" : ""}>${esc(o)}</button>`).join("");
    const folded = set.fold && answered(it);
    const line = set.fold ? `<div class="sv-line" role="button" tabindex="0" aria-expanded="${!folded}" data-svunfold="1" title="change this answer">
        <span class="sv-n">${it.n}.</span> <span class="sv-lt">${esc(it.title)}</span> <span class="sv-ans">${esc(answerWords(it))}</span> <span class="sv-chg">change</span></div>` : "";
    return `<li class="${set.flat ? "" : "card "}sv-item${set.flat ? " flat" : ""}${answered(it) ? " answered" : ""}${folded ? " folded" : ""}" id="${esc(set.prefix + it.n)}" data-n="${it.n}">${line}
    <h3><span class="sv-n">${it.n}.</span> ${esc(it.title)}</h3>
    ${it.statement ? `<div class="sv-st">${BV.md(it.statement, { base: set.base })}</div>` : ""}
    ${opts ? `<div class="sv-opts" role="group" aria-label="your answer to item ${it.n}">${opts}</div>` : ""}
    <input type="text" class="sv-note" value="${esc(it.note)}" maxlength="2000" autocomplete="off"
      placeholder="${opts ? "a line, if you want" : "your answer, in your own words"}" aria-label="${opts ? "a line on" : "your answer to"} item ${it.n}"${locked ? " disabled" : ""}>
    <p class="sv-say meta" aria-live="polite">${it.line == null ? "This item has no Answer line in the file, so it cannot be answered here; add one in the Reader." : ""}</p>
  </li>`;
  }

  // the set's cards in the file's order, a group heading wherever the file starts one
  function itemsHTML(set) {
    let section = "";
    const rows = set.S.items.map(it => {
      const head = it.section && it.section !== section ? `<li class="sv-section">${esc(it.section)}</li>` : "";
      section = it.section || section;
      return head + cardHTML(set, it);
    }).join("");
    return `<ol class="sv-items${set.flat ? " flat" : ""}" data-svset="${set.key}">${rows}</ol>`;
  }

  // one card drawn as the file holds it: its press, its mark, its folded line and the set's count
  function mark(set, n) {
    const it = itemOf(set, n), li = cardOf(set, n); if (!it || !li) return;
    for (const b of li.querySelectorAll(".sv-opt")) { const on = b.dataset.opt === it.choice; b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
    li.classList.toggle("answered", answered(it));
    const a = li.querySelector(".sv-ans"); if (a) a.textContent = answerWords(it);
    for (const el of document.querySelectorAll(`[data-svprog="${set.key}"]`)) el.textContent = progressText(set.S);
    if (set.onChange) set.onChange(set);
  }

  // one save: the card's choice and note as they are when the save goes, into that item's Answer line
  function save(set, n) {
    const li = cardOf(set, n), say = li && li.querySelector(".sv-say");
    if (say) say.textContent = "saving…";
    const job = set.chain.then(async () => {
      const on = li.querySelector(".sv-opt.on"), box = li.querySelector(".sv-note");
      const body = { path: set.S.path, n, choice: on ? on.dataset.opt : "", note: box ? box.value : "" };
      let r, j;
      try {
        r = await fetch("/api/survey/answer", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
        j = await r.json().catch(() => ({}));
      } catch (e) { r = { ok: false, status: 0 }; j = { error: e.message }; }
      const it = itemOf(set, n);
      if (r.ok) {
        it.choice = j.choice || ""; it.note = j.note || "";
        if (box && document.activeElement !== box) box.value = it.note;
        if (say) say.textContent = j.proposed ? BV.proposedText(j) : "saved";
      } else if (say) say.textContent = "not saved: " + (j.error || ("the server answered " + r.status));
      mark(set, n);               // a refused press goes back to what the file holds
      return r.ok;
    });
    set.chain = job.catch(() => false);
    return job;
  }

  function unfold(row) {
    const li = row.closest(".sv-item"); if (!li) return;
    li.classList.remove("folded");
    row.setAttribute("aria-expanded", "true");
    const first = li.querySelector(".sv-opt.on, .sv-opt, .sv-note"); if (first) try { first.focus(); } catch (e) {}
  }

  // the presses, once per page: a press saves at once, a note when its box is left (change fires then, and only when the
  // words moved; Enter leaves the box), a folded answer's line opens its card, and a line still being typed when the
  // page is left goes with it
  let wired = false;
  function wire() {
    if (wired) return; wired = true;
    document.addEventListener("click", e => {
      const b = e.target.closest && e.target.closest(".sv-opt");
      if (b) {
        const set = setOf(b); if (!set) return;
        e.preventDefault();
        if (b.disabled || b.classList.contains("on")) return;
        const li = b.closest(".sv-item");
        for (const x of li.querySelectorAll(".sv-opt")) { const on = x === b; x.classList.toggle("on", on); x.setAttribute("aria-pressed", String(on)); }
        save(set, +li.dataset.n);
        return;
      }
      const row = e.target.closest && e.target.closest(".sv-line[data-svunfold]");
      if (row && setOf(row)) { e.preventDefault(); unfold(row); }
    });
    document.addEventListener("change", e => {
      const box = e.target.closest && e.target.closest("input.sv-note"), set = box && setOf(box);
      if (set) save(set, +box.closest(".sv-item").dataset.n);
    });
    document.addEventListener("keydown", e => {
      const box = e.target.closest && e.target.closest("input.sv-note");
      if (box && setOf(box) && e.key === "Enter") { e.preventDefault(); box.blur(); return; }
      const row = e.target.closest && e.target.closest(".sv-line[data-svunfold]");
      if (row && setOf(row) && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); unfold(row); }
    });
    window.addEventListener("pagehide", () => {
      const box = document.activeElement && document.activeElement.closest && document.activeElement.closest("input.sv-note");
      const set = box && setOf(box);
      if (!set || !navigator.sendBeacon) return;
      const li = box.closest(".sv-item"), it = itemOf(set, +li.dataset.n), on = li.querySelector(".sv-opt.on");
      if (!it || box.value === it.note) return;
      navigator.sendBeacon("/api/survey/answer", new Blob([JSON.stringify({ path: set.S.path, n: it.n, choice: on ? on.dataset.opt : "", note: box.value })], { type: "application/json" }));
    });
  }

  // ---- a task's question sets (0.127.6) ----
  // The files a task links, on itself or in a step (a step's link may be the file or its survey page, /survey?path=), in
  // that order, each once: the candidates. read(paths) asks the survey reader for each and keeps what it reads as a
  // question set: a markdown file with at least one numbered question that carries an Answer line.
  const bare = s => String(s || "").trim().replace(/^\[\[|\]\]$/g, "").split("|")[0].trim();
  function fileOf(target) {
    let t = bare(target);
    const m = /^\/survey\?(.*)$/.exec(t);
    if (m) t = new URLSearchParams(m[1]).get("path") || "";
    t = t.split("#")[0].replace(/^\.\//, "").trim();
    return t && !/^(\/|https?:)/i.test(t) && /\.md$/i.test(t) ? t : "";
  }
  function linkedFiles(item) {
    const out = [];
    const keep = p => { if (p && !out.includes(p)) out.push(p); };
    for (const l of (item && item.links) || []) keep(fileOf(l));
    const steps = BV.steps && BV.steps.of ? BV.steps.of(item) : [];
    for (const s of steps) { const pl = BV.steps.place ? BV.steps.place(s.text) : null; if (pl) keep(fileOf(pl.target)); }
    return out;
  }
  async function read(paths) {
    const got = await Promise.all(paths.map(async p => {
      try {
        const r = await fetch("/api/survey?path=" + encodeURIComponent(p));
        if (!r.ok) return null;
        const j = await r.json();
        return (j.items || []).some(it => it.line != null) ? j : null;
      } catch (e) { return null; }
    }));
    return got.filter(Boolean);
  }
  const surveyHref = S => "/survey?path=" + encodeURIComponent(S.path);

  return { add, itemsHTML, cardHTML, mark, save, wire, answered, count, progressText, linkedFiles, read, surveyHref, idle: set => set.chain };
})();
