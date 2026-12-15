// Today, left column. Optional personal plan + existing project ledgers.
// This view never writes a ledger, submits an answer or launches a session.
(function () {
  "use strict";
  function evaluate(data, plan, order = []) {
    if (plan.version !== 1 || !Array.isArray(plan.items)) throw Error("Unknown queue format");
    const all = new Map(), planned = new Map(), problems = [];
    for (const p of data.projects) {
      if (p.errors?.length) problems.push((p.short || p.name) + " has ledger errors.");
      for (const group of p.groups || []) for (const i of group.items || []) {
        const key = p.id + "/" + i.id;
        all.set(key, {...i, key, project:p.id, label:p.short || p.name || p.id});
      }
    }
    for (const spec of plan.items) {
      if (planned.has(spec.key)) throw Error("Duplicate queue entry " + spec.key);
      planned.set(spec.key, spec);
      if (!all.has(spec.key)) problems.push("Missing item " + spec.key);
    }
    const active = i => [" ", "?", "-"].includes(i.mark);
    const complete = i => i && ["x", "a"].includes(i.mark);
    const title = key => planned.get(key)?.title || all.get(key)?.text?.slice(0,80) || key;
    const reason = key => !all.has(key) ? "Missing record " + key :
      active(all.get(key)) ? "Waiting for " + title(key) : "Verify outcome of " + title(key);
    const rows = [], waiting = [], pool = [];
    const chosen = new Set([...order, ...planned.keys()]);
    const sort = new Map([...chosen].map((key, i) => [key, i]));
    for (const [key, item] of all) {
      if (!active(item)) continue;
      const spec = planned.get(key) || {};
      const held = item.until && item.until > data.today;
      const blocks = [], before = [];
      if (held) blocks.push("On hold until " + item.until);
      if (item.mark === "-") blocks.push(item.blocked || "Blocked in the ledger");
      for (const dep of spec.after || []) if (!complete(all.get(dep))) blocks.push(reason(dep));
      if (spec.gate) blocks.push(spec.gate);
      for (const dep of spec.beforeDelivery || []) if (!complete(all.get(dep))) before.push(reason(dep));
      const owner = (item.kind === "question" ? item.to : item.owner) || item.owner || "";
      const row = {...item, owner, title:title(key), spec, blocks, before, planned:planned.has(key)};
      if (!chosen.has(key)) pool.push(row);
      else if (blocks.length) waiting.push(row);
      else rows.push(row);
    }
    // First honor manual order, then an explicit request, then near deadlines.
    // A prerequisite inherits an earlier date from the work it unlocks.
    const pinned = new Map(order.map((key,i)=>[key,i]));
    const horizon = new Date(Date.parse(data.today) + 3*86400000).toISOString().slice(0,10);
    const byKey = new Map([...rows,...waiting].map(r=>[r.key,r]));
    for (const item of rows) {
      const seen = new Set();
      let earliest = item.due || "9999";
      function downstream(key) {
        if (seen.has(key)) return;
        seen.add(key);
        for (const [other,spec] of planned) {
          const child = byKey.get(other);
          if (!child || child.mark==="-" || child.until>data.today || spec.gate) continue;
          if (![...(spec.after||[]),...(spec.beforeDelivery||[])].includes(key)) continue;
          if (child.due && child.due < earliest) earliest=child.due;
          downstream(other);
        }
      }
      downstream(item.key);
      item.priority = pinned.has(item.key) ? 0 : item.spec.requestedFirst ? 1 : earliest<=horizon ? 2 : 3;
      item.deadline = item.priority===2 ? earliest : "";
      item.rationale = item.priority===0 ? "Your order on this browser" : item.priority===1 ? "Requested first" :
        item.priority===2 ? (earliest===item.due?(earliest<data.today?"Overdue":earliest===data.today?"Due today":"Due soon"):"Needed for work due "+earliest) : "";
    }
    rows.sort((a,b)=>a.priority-b.priority || a.deadline.localeCompare(b.deadline) || sort.get(a.key)-sort.get(b.key));
    waiting.sort((a,b)=>sort.get(a.key)-sort.get(b.key));
    pool.sort((a,b) => (a.blocks.length > 0) - (b.blocks.length > 0) ||
      (a.due || "9999").localeCompare(b.due || "9999") || (b.created || "").localeCompare(a.created || ""));
    return {rows, waiting, pool, problems};
  }
  if (typeof module !== "undefined" && module.exports) { module.exports = {evaluate}; return; }
  const state = {order:[], working:null, timer:null, root:null, busy:false, plan:null, store:null, expanded:new Set()};
  const esc = s => BV.esc(s == null ? "" : String(s));
  const css = `
  #workQueue { min-width:0; color:var(--ink); font:14px/1.45 var(--font-ui, sans-serif); background:var(--surface);
    border:1px solid var(--rule); border-radius:var(--radius-lg,14px); margin-bottom:16px; overflow-wrap:anywhere; }
  #workQueue summary {cursor:pointer}
  #workQueue>summary {padding:14px 16px;font-weight:650;font-size:17px}
  #workQueue .wq-num {float:right; font-size:12px; color:var(--accent); padding:4px}
  #workQueue .wq-body {padding:0 15px 16px}
  #workQueue .wq-dim {font-size:12px;color:var(--muted);line-height:1.5}
  #workQueue button {font:inherit;font-size:12px;padding:4px 8px;background:transparent;color:var(--ink);
    border:1px solid var(--rule);border-radius:7px;cursor:pointer}
  #workQueue button:disabled {opacity:.35;cursor:default}
  #workQueue button:hover:not(:disabled) {background:var(--open-tint)}
  #workQueue input {box-sizing:border-box;width:100%;padding:9px;border:1px solid var(--rule);border-radius:8px;
    background:var(--bg);color:inherit;font:inherit;margin:10px 0}
  #workQueue .wq-group {font-size:12px;font-weight:650;letter-spacing:.04em;margin:14px 0 5px}
  #workQueue .wq-item {border-top:1px solid var(--rule-soft);padding:11px 0}
  #workQueue .wq-item>summary {display:flex;align-items:baseline;gap:7px;list-style:none;font-weight:600}
  #workQueue .wq-item>summary:after {content:"+";color:var(--muted);margin-left:auto}
  #workQueue .wq-item[open]>summary:after {content:"−"}
  #workQueue .wq-index {color:var(--accent);font-variant-numeric:tabular-nums}
  #workQueue .wq-note {font-size:13px;margin:7px 0}
  #workQueue .wq-wait {border-left:3px solid #bd843e;padding-left:8px;font-size:13px;margin-top:6px}
  #workQueue .wq-tools {display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:8px}
  #workQueue .wq-tools a {margin-left:auto;color:var(--accent);font-size:13px}
  #workQueue .wq-route {padding:9px 10px;background:var(--open-tint);border-radius:8px;font-size:12px}
  #workQueue .wq-warn {color:var(--ink);background:var(--open-tint);font-weight:600}
  @media(min-width:1430px) {
    body.feedon .sheet:has(#workQueue) {max-width:1850px}
    body.feedon .duo:has(#workQueue) {grid-template-columns:clamp(286px,20vw,370px) minmax(0,1fr) var(--feedw);gap:18px}
    body.feedon #workQueue {position:sticky;top:0;max-height:var(--feedh,calc(100vh - 140px));overflow:auto;scrollbar-width:thin}
    body.feedon .duo-main {min-width:0}
  }
  @media(max-width:1429px) {
    #workQueue {grid-column:1/-1;max-height:54vh;overflow:auto}
    #workQueue>summary {font-size:15px;padding:10px 14px}
  }`;
  function mount() {
    const duo = document.getElementById("duo");
    if (!duo || state.root) return;
    const style = document.createElement("style");
    style.textContent = css; document.head.append(style);
    const host = state.root = document.createElement("details");
    host.id = "workQueue"; host.open = window.innerWidth >= 1430 || location.hash === "#workQueue";
    host.innerHTML = `<summary>Work queue <span class="wq-num"></span></summary><div class="wq-body">
      <div class="wq-route"></div><div class="wq-dim wq-sessions"></div>
      <div class="wq-warn" role="status"></div>
      <input type="search" aria-label="Find any open task or question" placeholder="Find a task, question or project">
      <div class="wq-dim">Planning only. Moves stay in this browser. Nothing starts or sends.</div>
      <div class="wq-list"></div>
      <button type="button" data-action="reset">Restore suggested order</button></div>`;
    duo.prepend(host);
    host.querySelector("input").oninput = render;
    host.addEventListener("click", change);
    host.addEventListener("toggle", e => {
      const k = e.target.dataset.key;
      if (k) { if (e.target.open) state.expanded.add(k); else state.expanded.delete(k); }
    }, true);
    if (location.hash === "#workQueue") host.scrollIntoView({block:"nearest"});
    window.addEventListener("hashchange", () => {
      if (location.hash === "#workQueue") { host.open = true; host.scrollIntoView({block:"nearest"}); }
    });
    sessions();
  }
  function sessions() {
    if (!state.root) return;
    const w = state.working;
    const text = !w || Date.now()-state.heard > 120000 ? "Session activity unavailable." :
      w.length ? "Recent Claude activity · " + w.map(s => (s.title || "Untitled session") + " (" + s.idleMin + " min ago)").join(", ") :
        "No recent Claude activity reported.";
    state.root.querySelector(".wq-sessions").textContent = text + " Session activity does not confirm an assignment.";
  }
  function row(i, pos, count, pool) {
    const due = i.due ? "Due " + i.due : "No date";
    const owner = i.owner === "@claude" ? "Agent" : i.owner.replace(/^@/, "") || "Unassigned";
    const type = i.kind === "question" ? "Question" : i.category || "Task";
    const meta = [i.label,type,owner,due].join(" · ");
    const why = i.spec.why || "Added from the open items list.";
    const actions = pool ? '<button type="button" data-action="add">Prioritize</button>' :
        `<button type="button" data-action="up" aria-label="Move up" ${pos===0?"disabled":""}>↑</button>
        <button type="button" data-action="down" aria-label="Move down" ${pos===count-1?"disabled":""}>↓</button>
        <button type="button" data-action="first" ${pos===0?"disabled":""}>First</button>`;
    const link = "/item?item=" + i.key.split("/").map(encodeURIComponent).join("/");
    return `<details class="wq-item" data-key="${esc(i.key)}" ${state.expanded.has(i.key)?"open":""}>
      <summary>${pos>=0?'<span class="wq-index">'+(pos+1)+'</span>':""}<span>${esc(i.title)}
      <div class="wq-dim" style="font-weight:400">${esc(meta)}</div>
      ${i.rationale?'<div class="wq-dim">'+esc(i.rationale)+'</div>':""}
      ${i.blocks.length?'<div class="wq-wait">'+esc(i.blocks[0])+'</div>':""}</span></summary>
      ${pool?"":'<div class="wq-note">'+esc(why)+'</div>'}
      ${i.spec.next?'<div class="wq-note"><b>Next</b> '+esc(i.spec.next)+'</div>':""}
      ${i.blocks.slice(1).map(s=>'<div class="wq-wait">'+esc(s)+'</div>').join("")}
      ${i.before.length?'<div class="wq-wait">Before delivery · '+esc(i.before.join(", "))+'</div>':""}
      <div class="wq-dim">${i.spec.route?"Proposed · "+esc(i.spec.route):"No session assigned here"}</div>
      <div class="wq-tools">${i.blocks.length?"":actions}
      ${!pool&&!i.planned?'<button type="button" data-action="remove">Unpin</button>':""}
      <a href="${esc(link)}">Open item ↗</a></div></details>`;
  }
  function render() {
    const host = state.root, m = state.model;
    if (!host || !m) return;
    const q = host.querySelector("input").value.trim().toLowerCase();
    const matches = i => !q || [i.key,i.text,i.label,i.title,i.owner,i.spec.why].join(" ").toLowerCase().includes(q);
    const group = (label, items, kind) => {
      const shown = items.filter(matches);
      if (!shown.length) return "";
      return '<div class="wq-group">'+label+' · '+shown.length+'</div>'+
        shown.slice(0,kind==="pool"?30:shown.length).map(i=>row(i,kind==="ready"?items.indexOf(i):-1,items.length,kind==="pool")).join("")+
        (kind==="pool"&&shown.length>30?'<p class="wq-dim">Showing 30. Narrow the search to see more.</p>':"");
    };
    host.querySelector(".wq-num").textContent = m.rows.length+" ready · "+m.waiting.length+" waiting";
    host.querySelector(".wq-route").textContent = state.router;
    host.querySelector(".wq-warn").textContent = [state.error,...m.problems].filter(Boolean).join(" ");
    const other = q ? group("Outside this plan",m.pool,"pool") :
      '<p class="wq-dim">'+m.pool.length+' other open items. Search to bring one forward.</p>';
    const html = group("Proposed order",m.rows,"ready")+group("Waiting",m.waiting,"waiting")+other;
    const list = host.querySelector(".wq-list");
    const focus = list.contains(document.activeElement) ? document.activeElement.closest("[data-key]")?.dataset.key : null;
    list.innerHTML = html || '<p>No matching open items.</p>';
    if (focus && state.background) Array.from(list.querySelectorAll("[data-key]")).find(el=>el.dataset.key===focus)?.querySelector("summary").focus({preventScroll:true});
    host.querySelector('[data-action="reset"]').hidden = !state.order.length;
  }
  function change(e) {
    const button = e.target.closest("button[data-action]");
    if (!button || button.disabled) return;
    const action = button.dataset.action, key = button.closest("[data-key]")?.dataset.key;
    const ids = state.model.rows.map(r=>r.key);
    const i = ids.indexOf(key);
    if (action === "reset") state.order = [];
    else if (action === "remove") state.order = state.order.filter(k=>k!==key);
    else {
      if (action === "add") {
        if (!state.model.pool.some(r=>r.key===key && !r.blocks.length)) return;
        ids.unshift(key);
      } else {
        if (i < 0) return;
        const target = action==="first"?0:i+(action==="up"?-1:1);
        if (target<0 || target>=ids.length) return;
        ids.splice(i,1); ids.splice(target,0,key);
      }
      state.order = [...new Set([...ids,...state.order])];
    }
    try { localStorage.setItem(state.store, JSON.stringify(state.order)); }
    catch (_) { state.error = "Order could not be saved in this browser."; }
    state.model = evaluate(state.data,state.plan,state.order);
    if (action==="add") state.root.querySelector("input").value="";
    render();
    const moved = Array.from(state.root.querySelectorAll("[data-key]")).find(n=>n.dataset.key===key);
    if (moved) moved.querySelector("summary").focus();
  }
  async function read(path) {
    const r = await fetch(path,{cache:"no-store",signal:AbortSignal.timeout(15000)});
    if (!r.ok) throw Error("Read failed");
    return r.json();
  }
  async function load(data) {
    if (state.busy) return;
    state.busy = true;
    try {
      const path = "/api/file-raw?path=viewer/work-queue.json";
      const r = await fetch(path,{cache:"no-store",signal:AbortSignal.timeout(15000)});
      if (r.status===404 && !state.root) return;
      if (!r.ok) throw Error();
      mount();
      const plan = await r.json();
      const source = data || await read("/api/projects");
      const prefs = await read("/api/file-raw?path=viewer/settings.json").catch(()=>null);
      const router = prefs?.answers_router_on === false ? "Answers router off · requests needing a session go to the main watcher." :
        prefs?.answers_router_on === true ? "Answers router on · rules apply to inbox batches only." : "Answers router status unavailable.";
      const store = "work-queue.v1."+plan.id;
      let order = [];
      try {
        const saved = JSON.parse(localStorage.getItem(store));
        if (Array.isArray(saved)) order=saved.filter(s=>typeof s==="string");
      } catch (_) {}
      const model = evaluate(source,plan,order);
      Object.assign(state,{plan,order,model,store,router,data:source,error:""});
      mount(); sessions();
      state.background = !data;
      render();
    } catch (_) {
      if (state.root) state.root.querySelector(".wq-warn").textContent="Refresh failed. Check the project before acting on this order.";
    } finally {
      state.background = false;
      state.busy = false;
    }
  }
  window.BV.workQueue = { load, activity(view) {
    if (view?.working) { state.working=view.working; state.heard=Date.now(); sessions(); }
  }};
  setInterval(()=>{ if (state.root && !document.hidden) load(); },60000);
  document.addEventListener("visibilitychange",()=>{ if(state.root&&!document.hidden) load(); });
})();
