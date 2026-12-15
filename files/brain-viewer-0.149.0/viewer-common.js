// viewer-common.js -- shared by the Brain Viewer pages: escaping, a small markdown renderer, Obsidian canvas colors.
window.BV = (function () {
  const esc = s => String(s ?? "").replace(/[&<>"]/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;"}[c]));
  // 0.137.0: a page opened with ?embed=1 is drawn bare inside another page (the Anatomy page's preview of a layout): no
  // header, menu, notepad, quest log, keys strip or Send circle of its own, so the screen never carries two of each
  // (the 11/26 look at /anatomy). viewer-tokens.css hides them under html.embed.
  const EMBED = (() => { try { return new URLSearchParams(location.search).get("embed") === "1"; } catch (e) { return false; } })();
  if (EMBED && document.documentElement) document.documentElement.classList.add("embed");

  // ---- One guard for every key handler in the app (2026-09-10, ledger T-0112) ----
  // No page hotkey fires while the focus is in something you type into. A slash typed in the notepad was jumping to
  // the people filter, so every page's own keydown listener asks this first (`if (BV.typing(e)) return;`) and there is
  // one rule instead of nine. Escape is the way out of a box: pressed inside one it blurs the field and stops there,
  // so the second Escape is the page's own (fold the quest log, close a drawer) with nothing typed in between.
  const TYPED_INPUT = /^(text|search|url|tel|email|password|number|date|datetime-local|month|week|time)$/;
  function typing(e) {
    const t = e && e.target && e.target.nodeType === 1 && e.target.closest ? e.target : null;
    const el = t || document.activeElement;
    if (!el || !el.closest) return false;
    const f = el.closest("input, textarea, select, [contenteditable]");
    if (!f) return false;
    if (f.tagName === "INPUT" && !TYPED_INPUT.test((f.getAttribute("type") || "text").toLowerCase())) return false;   // a checkbox or a button is not a box you type in
    if (f.hasAttribute("contenteditable") && f.getAttribute("contenteditable") === "false") return false;
    if (e && e.type === "keydown" && e.key === "Escape") { try { f.blur(); } catch (_) {} }
    return true;
  }

  // Where a rendered document sits, so its own relative links resolve: md(text, { base: "folder/of/that/file" }).
  // Set for the length of one md() call, so every inline() inside it inherits it (2026-09-10, T-0021 + T-0079).
  let mdBase = "";
  const isURL = h => /^(https?:|mailto:|data:|tel:|#)/i.test(String(h || "").trim());
  function mdPath(p) {
    p = String(p || "").trim().replace(/^<|>$/g, "");
    if (!p) return "";
    if (/^\/api\/image\?path=/.test(p)) return decodeURIComponent(p.split("path=")[1] || "");
    p = p.replace(/^\.\//, "");
    if (!mdBase || p.startsWith("/") || (p.includes("/") && !p.startsWith("../"))) return p;   // already brain-relative
    const out = [];
    for (const x of (mdBase + "/" + p).split("/")) { if (!x || x === ".") continue; if (x === "..") out.pop(); else out.push(x); }
    return out.join("/");
  }
  function inline(s, base) {
    const prev = mdBase; if (base !== undefined) mdBase = base || "";
    s = esc(hideLineRefs(s));
    s = s.replace(/`([^`]+)`/g, "<code>$1</code>");
    s = s.replace(/\[\[([^\]|]+)(?:\|([^\]]+))?\]\]/g, (m, a, b) => `<a class="wikilink" href="#" data-wikilink="${a}">${b || a}</a>`);
    // A picture written into a document or a message is SHOWN: a thumbnail that opens in the image viewer (T-0021,
    // T-0079). The bytes come from GET /api/image, which serves images under the brain and refuses everything else, so
    // nothing here reaches the network -- an outside URL stays a link rather than becoming a fetch.
    s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, alt, src) => {
      if (isURL(src)) return `<a href="${src}" target="_blank" rel="noopener">${alt || src}</a>`;
      const path = mdPath(src);
      // only a real picture is fetched: an image tag whose target is not an image file is text the writer meant as
      // something else, and asking the server for it earns a 403 in the console for nothing
      if (!path || !isImage(path)) return `<em>[image: ${alt}]</em>`;
      return `<img class="mdimg" src="/api/image?path=${encodeURIComponent(path)}" data-img="${path}" alt="${alt}" title="${path}">`;
    });
    s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, label, href) => {
      if (isURL(href)) return `<a href="${href}" target="_blank" rel="noopener">${label}</a>`;
      if (href.startsWith("/")) return `<a href="${href}">${label}</a>`;                       // a route in this app
      const path = mdPath(href); if (!path) return m;
      if (isImage(path)) return `<span class="filelink" data-img="${path}" title="${path}">${label}</span>`;
      return `<span class="filelink" data-open="${path}" title="${path}">${label}</span>`;     // a file in the brain: the drawer opens it
    });
    // 0.148.1 (the look at Thread's card that evening: a glob in code, `projects/*/subjects/*.md`, read projects//subjects/.md
    // with its middle slanted): the marks for bold, slant and strike never reach inside a code span, which is held aside
    // while they are read and put back as it was; a bold run round a code span still reads bold
    const held = [];
    s = s.replace(/<code>[\s\S]*?<\/code>/g, m => "\u0006" + (held.push(m) - 1) + "\u0006");
    s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>").replace(/__([^_]+)__/g, "<strong>$1</strong>");
    s = s.replace(/(^|[^*])\*([^*\n]+)\*/g, "$1<em>$2</em>").replace(/~~([^~]+)~~/g, "<del>$1</del>");
    if (held.length) s = s.replace(/\u0006(\d+)\u0006/g, (m, n) => held[+n] == null ? m : held[+n]);
    // a prep's must-ask question ends `_must_`: drawn as the small tag the call page draws, never the underscores
    // (2026-10-28: the People page's prep and the Reader showed the marker raw)
    s = s.replace(/(^|\s)_must_(?=\s|$)/g, '$1<span class="mustmark">must</span>');
    // 0.137.0 (the 11/26 look at the call page: "_(since 10/09)_" and "_Claude's read:_" drawn with their marks): words
    // between single underscores are the slant they mean, each mark at a word's edge, so a name joined by underscores
    // (file_name) stays as written; never inside a code span
    s = s.split(/(<code[^>]*>[\s\S]*?<\/code>)/).map((seg, k) => k % 2 ? seg
      : seg.replace(/(^|[\s(\[>"“])_(?![\s_])([^_\n]*?[^\s_])_(?=$|[\s)\].,;:!?<"”])/g, "$1<em>$2</em>")).join("");
    mdBase = prev;
    return s;
  }

  // md(text) as before; md(text, {base}) resolves the document's own relative image and file links against that folder
  const FORM_TAG_WORDS = { short: "one line", long: "a paragraph", email: "an email address", phone: "a phone number", number: "a number",
    date: "a date", url: "a web address", choice: "pick one", multi: "pick any", yesno: "yes or no", scale: "a scale of 1 to 5", required: "required", optional: "optional" };
  const FORM_TAGS_RE = /^(\s*\d+\.\s+.*?\S)((?:\s+#(?:short|long|email|phone|number|date|url|choice|multi|yesno|scale(?:-\d+-\d+)?|required|optional))+)\s*$/i;
  function md(src, opts) {
    const prev = mdBase; mdBase = (opts && opts.base) || "";
    try { return mdBody(hideLineRefs(src)); } finally { mdBase = prev; }
  }
  function mdBody(src) {
    const lines = String(src ?? "").replace(/\r\n/g, "\n").split("\n"); let out = [], i = 0;
    // 0.128.9 (the second look at a form: "frontmatter" in the side panel): the file's head block is "about this file"
    if (lines[0] === "---") { let j = lines.indexOf("---", 1); if (j > 0) { out.push(`<details class="fm"><summary>about this file</summary><pre>${esc(lines.slice(1, j).join("\n"))}</pre></details>`); i = j + 1; } }
    // 0.128.9: a form's question (step-boards-contract.md, "A form") ends in tags that tell the form how to draw it; read in
    // a document they are words ("#short #required" reads "(one line, required)")
    for (let k = i; k < lines.length; k++) {
      const fm = FORM_TAGS_RE.exec(lines[k]); if (!fm) continue;
      const words = fm[2].trim().split(/\s+/).map(t => FORM_TAG_WORDS[t.slice(1).toLowerCase()] || (/^#scale-\d+-\d+$/i.test(t) ? "a scale of " + t.slice(7).replace("-", " to ") : t));
      lines[k] = `${fm[1]} *(${words.join(", ")})*`;
    }
    const listStack = [];
    const LI = /^(\s*)([-*+]|\d+\.)\s+(.*)$/, liLevel = ws => Math.floor(ws.replace(/\t/g, "  ").length / 2);
    const listContinues = k => {
      const nx = lines[k + 1]; if (nx == null || /^\s*$/.test(nx)) return false;
      const m = nx.match(LI); if (!m) return false;
      const lv = liLevel(m[1]), ty = /\d/.test(m[2]) ? "ol" : "ul";
      return lv >= listStack.length || listStack[lv] === ty;
    };
    const closeLists = (toLevel = -1) => { while (listStack.length && listStack.length - 1 > toLevel) { out.push(listStack.pop() === "ol" ? "</ol>" : "</ul>"); } };
    while (i < lines.length) {
      let l = lines[i];
      // A fold (2026-10-09, the owner's ask on a team call: a collapsible section for giving the team updates): a line
      // "<details>" (or "<details open>") opens one, the first "<summary>...</summary>" line names it (inline markdown,
      // no tags), "</details>" closes it; the body between is markdown. Any other HTML still renders as text.
      let fo = l.match(/^<details(\s+open)?>\s*$/i);
      if (fo) { closeLists(); let sum = "", buf = []; i++;
        while (i < lines.length && !/^<\/details>\s*$/i.test(lines[i])) {
          const sm = !sum && lines[i].match(/^<summary>(.*)<\/summary>\s*$/i);
          if (sm) sum = sm[1]; else buf.push(lines[i]); i++; }
        i++; out.push(`<details class="fold"${fo[1] ? " open" : ""}><summary>${inline(sum || "more")}</summary>${md(buf.join("\n"))}</details>`); continue; }
      if (/^```/.test(l)) { closeLists(); let buf = []; i++; while (i < lines.length && !/^```/.test(lines[i])) buf.push(lines[i++]); i++; out.push(`<pre><code>${esc(buf.join("\n"))}</code></pre>`); continue; }
      // A list survives ONE blank line between its items (2026-09-23, T-0247): the brain writes numbered lists loose,
      // a blank line between items, and closing on every blank made one <ol> per item, so every item read "1.". The
      // list stays open when the next line is an item at a deeper level or one of the same kind at an open level; two
      // blank lines, or anything that is not an item, closes it as before.
      if (/^\s*$/.test(l)) { if (listStack.length && listContinues(i)) { i++; continue; } closeLists(); i++; continue; }
      let h = l.match(/^(#{1,6})\s+(.*)$/); if (h) { closeLists(); out.push(`<h${h[1].length}>${inline(h[2])}</h${h[1].length}>`); i++; continue; }
      if (/^(-{3,}|\*{3,})\s*$/.test(l)) { closeLists(); out.push("<hr>"); i++; continue; }
      if (/^\|/.test(l)) { closeLists(); let rows = []; while (i < lines.length && /^\|/.test(lines[i])) rows.push(lines[i++]);
        rows = rows.filter(r => !/^\|\s*:?-{2,}/.test(r)); const cells = r => r.replace(/^\||\|$/g, "").split("|").map(c => inline(c.trim()));
        out.push("<table>" + rows.map((r, k) => `<tr>${cells(r).map(c => k === 0 ? `<th>${c}</th>` : `<td>${c}</td>`).join("")}</tr>`).join("") + "</table>"); continue; }
      if (/^>/.test(l)) { closeLists(); let buf = []; while (i < lines.length && /^>/.test(lines[i])) buf.push(lines[i++].replace(/^>\s?/, "")); out.push(`<blockquote>${md(buf.join("\n"))}</blockquote>`); continue; }
      let li = l.match(LI);
      if (li) {
        const level = liLevel(li[1]); const type = /\d/.test(li[2]) ? "ol" : "ul";
        while (listStack.length - 1 > level) out.push(listStack.pop() === "ol" ? "</ol>" : "</ul>");
        // an ordered list opened at a number other than 1 keeps that number (T-0247)
        while (listStack.length - 1 < level) {
          listStack.push(type); const n = type === "ol" && listStack.length - 1 === level ? parseInt(li[2], 10) : 1;
          out.push(type === "ol" ? (n !== 1 ? `<ol start="${n}">` : "<ol>") : "<ul>");
        }
        let text = inline(li[3].replace(/^\[( |x)\]\s*/i, (m, c) => c.toLowerCase() === "x" ? "☑ " : "☐ "));
        i++;
        // an indented line under an item that is not itself an item belongs to that item (T-0247): it used to close
        // the list and stand as a paragraph, which restarted the numbering after it. One blank line before it is allowed.
        const cont = k => lines[k] != null && /^(\s{2,}|\t)\S/.test(lines[k]) && !LI.test(lines[k]);
        while (i < lines.length) {
          if (cont(i)) { text += "<br>" + inline(lines[i].trim()); i++; }
          else if (/^\s*$/.test(lines[i]) && cont(i + 1)) { text += "<br><br>" + inline(lines[i + 1].trim()); i += 2; }
          else break;
        }
        out.push(`<li>${text}</li>`); continue;
      }
      closeLists(); let buf = [l]; i++; while (i < lines.length && lines[i].trim() && !/^(#{1,6}\s|```|\||>|\s*([-*+]|\d+\.)\s)/.test(lines[i])) buf.push(lines[i++]);
      out.push(`<p>${inline(buf.join(" "))}</p>`);
    }
    closeLists(); return out.join("\n");
  }

  // Obsidian canvas preset colors 1-6; hex passes through; none = neutral.
  const PALETTE = { "1": "#e93147", "2": "#ec7500", "3": "#e0ac00", "4": "#08b94e", "5": "#00bfbc", "6": "#7852ee" };
  function color(c) { if (!c) return null; if (PALETTE[c]) return PALETTE[c]; if (/^#?[0-9a-f]{6}$/i.test(c)) return c.startsWith("#") ? c : "#" + c; return null; }
  function tint(hex, alpha) { if (!hex) return `rgba(0,0,0,${alpha})`; const n = parseInt(hex.slice(1), 16); return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${alpha})`; }
  // Mix a hex toward the page ground (--bg from viewer-tokens.css) so canvas colors sit on it instead of shouting
  // (chosen direction 2026-09-04, principle 3: "canvas nodes keep the brain's six colors, desaturated to sit on sand").
  function soften(hex, k = 0.3) {
    if (!hex) return null;
    const g = (getComputedStyle(document.documentElement).getPropertyValue("--bg").trim() || "#efe9dc").replace("#", "");
    const a = parseInt(hex.slice(1), 16), b = parseInt(g.length === 3 ? g.replace(/./g, c => c + c) : g, 16);
    const ch = s => Math.round(((a >> s) & 255) * (1 - k) + ((b >> s) & 255) * k);
    return "#" + [16, 8, 0].map(s => ch(s).toString(16).padStart(2, "0")).join("");
  }

  // The image viewer (ledger T-0014): a reference image opened inside the app instead of a note to look on disk.
  // One overlay per page, built on first use; bytes come from GET /api/image (brain-relative paths only, the server rejects the rest).
  // Closes from its button, the Escape key, or a click on the scrim; the close control is delegated, so re-rendering never unbinds it.
  const isImage = p => /\.(png|jpe?g|gif|webp|svg)$/i.test(String(p ?? "").split(/[?#]/)[0]);
  // 0.58.0 (2026-10-02, viewer Q-0032: the picture viewer could not zoom, which made it unusable): the
  // picture sits on a stage that zooms and pans. The wheel zooms at the pointer; a drag pans; a double-click goes
  // between fit and full size (at the pointer); + and - zoom about the middle, 0 fits, 1 is full size, the arrows move
  // a zoomed picture; two fingers pinch on a touch screen. The readout in the caption says the zoom, and pressing it
  // fits again. A picture much taller than the window (the Reader direction pictures are 1400 x 7308) opens fitted to
  // the width at its top, because fitted whole it would be a strip too small to read.
  function lightbox(path) {
    let box = document.getElementById("lightbox");
    if (!box) {
      box = document.createElement("div"); box.className = "lightbox"; box.id = "lightbox"; box.hidden = true;
      box.innerHTML = `<figure class="card"><figcaption><button class="btn" type="button" data-close>close</button><code></code><span class="meta"></span>
        <span class="lb-zoom"><button class="btn" type="button" data-zoom="out" title="zoom out (-)">−</button><button class="btn lb-read" type="button" data-zoom="fit" title="the zoom; press to fit (0)">fit</button><button class="btn" type="button" data-zoom="in" title="zoom in (+)">+</button><button class="btn" type="button" data-zoom="one" title="full size (1)">100%</button></span></figcaption>
        <div class="lb-stage" title="wheel to zoom, drag to move, double-click for fit or full size"><img alt="" draggable="false"></div></figure>`;
      document.body.appendChild(box);
      const stage = box.querySelector(".lb-stage"), img = box.querySelector("img"), read = box.querySelector(".lb-read");
      const Z = box._z = { s: 1, x: 0, y: 0, fit: true, w: 0, h: 0 };
      const MAXS = 8;
      const sw = () => stage.clientWidth, sh = () => stage.clientHeight;
      const fitScale = () => Z.w ? Math.min(sw() / Z.w, sh() / Z.h, 1) : 1;
      const paint = () => {
        img.style.transform = `translate(${Z.x}px, ${Z.y}px) scale(${Z.s})`;
        read.textContent = Z.fit ? `fit · ${Math.round(Z.s * 100)}%` : `${Math.round(Z.s * 100)}%`;
        stage.classList.toggle("lb-pannable", Z.w * Z.s > sw() + 1 || Z.h * Z.s > sh() + 1);
      };
      // keep the picture on the stage: a side smaller than the stage is centered, a larger one keeps its edges outside
      const clampPos = () => {
        const W = Z.w * Z.s, H = Z.h * Z.s;
        Z.x = W <= sw() ? (sw() - W) / 2 : Math.min(0, Math.max(sw() - W, Z.x));
        Z.y = H <= sh() ? (sh() - H) / 2 : Math.min(0, Math.max(sh() - H, Z.y));
      };
      const fit = () => {
        if (!Z.w) return;
        const whole = fitScale(), width = Math.min(sw() / Z.w, 1);
        // a very tall picture: fitted to the width, at its top, when fitting it whole would shrink it past a third of that
        if (whole < width / 3) { Z.s = width; Z.x = 0; Z.y = 0; } else Z.s = whole;
        Z.fit = true; clampPos(); paint();
      };
      const zoomAt = (ns, px, py) => {
        if (!Z.w) return;
        ns = Math.max(Math.min(fitScale(), 0.05), Math.min(MAXS, ns));
        Z.x = px - (px - Z.x) * (ns / Z.s); Z.y = py - (py - Z.y) * (ns / Z.s); Z.s = ns; Z.fit = false;
        clampPos(); paint();
      };
      const mid = () => [sw() / 2, sh() / 2];
      const local = e => { const r = stage.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
      const close = () => { box.hidden = true; };
      box.addEventListener("click", e => {
        if (e.target === box || e.target.closest("[data-close]")) { close(); return; }
        const zb = e.target.closest("[data-zoom]"); if (!zb) return;
        const [mx, my] = mid(), k = zb.dataset.zoom;
        if (k === "in") zoomAt(Z.s * 1.25, mx, my); else if (k === "out") zoomAt(Z.s / 1.25, mx, my);
        else if (k === "one") zoomAt(1, mx, my); else fit();
      });
      stage.addEventListener("wheel", e => {
        if (!Z.w) return; e.preventDefault();
        const [px, py] = local(e), d = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
        zoomAt(Z.s * Math.exp(-d * 0.0015), px, py);
      }, { passive: false });
      stage.addEventListener("dblclick", e => {
        e.preventDefault(); const [px, py] = local(e);
        if (Z.fit) zoomAt(Math.max(1, Z.s * 2), px, py); else fit();
      });
      // drag to pan; two pointers pinch
      const P = new Map(); let pinch = null;
      stage.addEventListener("pointerdown", e => {
        if (e.pointerType === "mouse" && e.button !== 0) return;
        P.set(e.pointerId, local(e));
        try { stage.setPointerCapture(e.pointerId); } catch (_) {}
        if (P.size === 2) { const [a, b] = [...P.values()]; pinch = { d: Math.hypot(a[0] - b[0], a[1] - b[1]) || 1, s: Z.s }; }
        stage.classList.add("lb-drag");
      });
      stage.addEventListener("pointermove", e => {
        if (!P.has(e.pointerId)) return;
        const prev = P.get(e.pointerId), now = local(e); P.set(e.pointerId, now);
        if (P.size >= 2 && pinch) {
          const [a, b] = [...P.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1;
          zoomAt(pinch.s * d / pinch.d, (a[0] + b[0]) / 2, (a[1] + b[1]) / 2); return;
        }
        const dx = now[0] - prev[0], dy = now[1] - prev[1]; if (!dx && !dy) return;
        Z.x += dx; Z.y += dy; clampPos(); paint();
      });
      const up = e => { P.delete(e.pointerId); if (P.size < 2) pinch = null; if (!P.size) stage.classList.remove("lb-drag"); };
      stage.addEventListener("pointerup", up); stage.addEventListener("pointercancel", up);
      document.addEventListener("keydown", e => {
        if (box.hidden || typing(e)) return;
        if (e.key === "Escape") { close(); return; }
        const [mx, my] = mid();
        if (e.key === "+" || e.key === "=") { e.preventDefault(); zoomAt(Z.s * 1.25, mx, my); }
        else if (e.key === "-" || e.key === "_") { e.preventDefault(); zoomAt(Z.s / 1.25, mx, my); }
        else if (e.key === "0") { e.preventDefault(); fit(); }
        else if (e.key === "1") { e.preventDefault(); zoomAt(1, mx, my); }
        else if (/^Arrow/.test(e.key)) {
          e.preventDefault(); const st = 80;
          if (e.key === "ArrowUp") Z.y += st; else if (e.key === "ArrowDown") Z.y -= st; else if (e.key === "ArrowLeft") Z.x += st; else Z.x -= st;
          clampPos(); paint();
        }
      });
      window.addEventListener("resize", () => { if (box.hidden || !Z.w) return; if (Z.fit) fit(); else { clampPos(); paint(); } });
      img.onload = () => {
        box.querySelector(".meta").textContent = `${img.naturalWidth} × ${img.naturalHeight}`;
        Z.w = img.naturalWidth; Z.h = img.naturalHeight; img.style.width = Z.w + "px"; img.style.height = Z.h + "px";
        fit();   // the box is already shown, so the stage has its size now (a frame callback never runs in a hidden tab)
      };
      img.onerror = () => { Z.w = 0; read.textContent = "fit"; box.querySelector(".meta").textContent = "the server would not serve this file (not an image under the brain, or missing)"; };
    }
    const Z = box._z; Object.assign(Z, { w: 0, h: 0, s: 1, x: 0, y: 0, fit: true });
    const img = box.querySelector("img"); img.style.transform = ""; img.style.width = ""; img.style.height = "";
    const nm = box.querySelector("code"); nm.textContent = mediaWords(path); nm.title = path; nm.className = "lbname"; box.querySelector(".meta").textContent = "";   // 0.138.0: its name in words
    box.querySelector(".lb-read").textContent = "fit";
    box.hidden = false;
    const src = `/api/image?path=${encodeURIComponent(path)}`;
    if (img.getAttribute("src") === src && img.complete && img.naturalWidth) img.onload(); else img.src = src;
    box.querySelector("[data-close]").focus();
    return box;
  }

  // a picture inside rendered markdown, and a link to one, open in the image viewer wherever they appear (T-0021)
  document.addEventListener("click", e => {
    const im = e.target.closest("[data-img]"); if (!im) return;
    e.preventDefault(); lightbox(im.dataset.img);
  });

  // ---- propose mode (2026-09-08): a team copy of the brain proposes changes, it never edits in place ----
  // serve.py injects window.BV_MODE into every page ({mode:"normal"} or {mode:"propose", member, exported_at, ...}); /api/mode says the same.
  function mode() {
    const m = window.BV_MODE || { mode: "normal" };
    return Object.assign({ propose: m.mode === "propose", shared: m.mode === "shared" }, m);
  }
  // The feedback text every panel shows after a write that came back 202 {proposed:true, request:"requests/..."}.
  // 0.88.0: the line says where the request is, which is on this computer until the copy sends it (it said "sent" before)
  const proposedText = j => `Saved on this computer as ${j.request || "a request"}; it goes when you send it (Today's send press, or send-requests)`;

  // The strip under the header on every panel while in propose mode. Existing tokens only (.team-strip lives in viewer-tokens.css).
  // 0.82.0: it leads with the copy's own date, "Your copy: exported <date and time>", read in the member's own time zone
  // from team-brain.json's exported_at (serve.py re-reads it on every page), and links the copy's what's-new page when the
  // export wrote one, so the member sees how fresh her copy is and what the last export brought without asking.
  function copyDate(iso) {
    if (!iso) return "Your copy: export date unknown";
    const d = new Date(iso);
    if (isNaN(d)) return `Your copy: exported ${String(iso).slice(0, 10)}`;
    return `Your copy: exported ${d.toLocaleDateString(undefined, { month: "long", day: "numeric", year: "numeric" })}, `
      + d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
  }
  // 0.96.0, a shared copy: her own brain, so the strip says who she shares with and when it last synced, with one press
  // to sync now; a save to a shared file goes a moment after it is made, so nothing here counts requests.
  const syncWhen = iso => { const d = new Date(iso || ""); return isNaN(d) ? "" : d.toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
  function sharedStrip(m) {
    const strip = document.createElement("div"); strip.className = "team-strip"; strip.setAttribute("role", "status");
    const who = m.from || "the owner", sy = m.sync || {};
    const news = m.whats_new ? ` · <a class="whats-new" href="/reader?path=${encodeURIComponent(m.whats_new)}">what's new</a>` : "";
    const paint = s => {
      const line = s.running ? `syncing with ${who}…` : (s.line || "not synced yet on this computer");
      strip.innerHTML = `<span><strong class="copy-date">Your brain, sharing with ${esc(who)}</strong>${news} · ${esc(line)}${s.at && !s.running ? ` <span class="meta">(${esc(syncWhen(s.at))})</span>` : ""}</span><button type="button" class="linkish" data-syncnow="1">sync now</button>`;
    };
    paint(sy);
    strip.addEventListener("click", async e => {
      const b = e.target.closest("[data-syncnow]"); if (!b) return;
      b.disabled = true; paint({ running: true });
      let j = {};
      try { const r = await fetch("/api/shared/sync", { method: "POST" }); j = await r.json(); } catch (err) { j = { line: "could not sync: " + err.message }; }
      paint(j);
    });
    return strip;
  }
  function teamStrip() {
    const m = mode();
    if (m.shared && !document.querySelector(".team-strip")) {
      const strip = sharedStrip(m), bar = document.querySelector("header.bar");
      if (bar && bar.parentNode) bar.parentNode.insertBefore(strip, bar.nextSibling); else document.body.prepend(strip);
      return strip;
    }
    if (!m.propose || document.querySelector(".team-strip")) return null;
    const strip = document.createElement("div"); strip.className = "team-strip"; strip.setAttribute("role", "status");
    const news = m.whats_new ? ` · <a class="whats-new" href="/reader?path=${encodeURIComponent(m.whats_new)}">what's new</a>` : "";
    strip.innerHTML = `<span><strong class="copy-date">${esc(copyDate(m.exported_at))}</strong>${news} · proposing as ${esc(m.member || "unknown")}${m.source_commit ? ` (brain ${esc(String(m.source_commit).slice(0, 7))})` : ""} · every save here becomes a request, nothing is edited in place</span><a href="/sent#requests">requests</a>`;
    const bar = document.querySelector("header.bar");
    if (bar && bar.parentNode) bar.parentNode.insertBefore(strip, bar.nextSibling); else document.body.prepend(strip);
    return strip;
  }

  // "Propose a change": one component, reused by the dashboard and the Projects panel. A text box + Send -> POST /api/note
  // -> a `note` request about `target` (a brain-relative path, or "" for a general note). Returns the element, or null outside propose mode.
  function proposeBox(target, opts = {}) {
    if (!mode().propose) return null;
    const leaf = (target || "").split("/").filter(Boolean).pop();
    const box = document.createElement("details"); box.className = "propose-box";
    box.innerHTML = `<summary>${esc(opts.label || "propose a change")}${leaf ? ` <code>${esc(leaf)}</code>` : ""}</summary>
      <form><textarea rows="3" required placeholder="${esc(opts.placeholder || (leaf ? `what should change in ${leaf}, and why` : "what should change, and why"))}"></textarea>
      <div class="row"><button class="btn primary" type="submit">Send</button><span class="status-line"></span></div></form>`;
    const form = box.querySelector("form"), ta = box.querySelector("textarea"), status = box.querySelector(".status-line"), btn = box.querySelector("button");
    form.addEventListener("submit", async e => {
      e.preventDefault(); btn.disabled = true; status.textContent = "sending…";
      try {
        const r = await fetch("/api/note", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ target: target || "", text: ta.value }) });
        const j = await r.json();
        if (!r.ok) { status.textContent = "refused: " + (j.error || r.status); }
        else { status.textContent = proposedText(j); ta.value = ""; if (opts.onSent) opts.onSent(j); }
      } catch (err) { status.textContent = "could not send: " + err.message; }
      btn.disabled = false;
    });
    return box;
  }
  document.addEventListener("DOMContentLoaded", teamStrip);

  // 0.96.0: the Share line under a document or a drawing. GET /api/shared/state says whether the file is shared and with
  // whom. In a shared copy a file she made is hers until she presses Share with <owner>; a shared file says a save goes
  // to him a moment later. In the owner's brain a file of a folder he shares says so, with Send to <member> now; any other
  // file draws nothing. host: the element to put the line into. -> the line, or null when nothing is drawn.
  const SHARE_SEEN = new Map();    // path -> {at, st}: a page that re-renders asks the server once a minute, not every time
  async function shareLine(path, host, fresh) {
    if (!path || !host) return null;
    shareKindsSlot(path, host);       // 0.112.0: the Share press for a file or a drawing, to a space the sharing service carries
    let st, hit = SHARE_SEEN.get(path);
    if (hit && !fresh && Date.now() - hit.at < 60000) st = hit.st;
    else {
      try { const r = await fetch("/api/shared/state?path=" + encodeURIComponent(path)); st = await r.json(); } catch (e) { return null; }
      SHARE_SEEN.set(path, { at: Date.now(), st });
    }
    if (!st || st.mode === "none" || st.shared === null) return null;
    if (st.mode === "owner" && !st.shared) return null;
    let line = host.querySelector(".share-line");
    if (!line) { line = document.createElement("p"); line.className = "share-line meta"; host.appendChild(line); }
    const who = esc(st.with || "");
    const say = t => { const s = line.querySelector(".share-say"); if (s) s.textContent = t; };
    if (st.mode === "member") {
      line.innerHTML = st.shared
        ? `<span>Shared with ${who}: a save here goes to ${who} a moment after you make it.</span> <span class="share-say" aria-live="polite"></span>`
        : st.canShare ? `<span>Yours: only on this computer.</span> <button type="button" class="btn" data-share="1">Share with ${who}</button> <span class="share-say" aria-live="polite"></span>` : "";
    } else {
      line.innerHTML = `<span>Shared with ${who}: it goes to ${who} at the next sync.</span> <button type="button" class="btn" data-share="1">Send to ${who} now</button> <span class="share-say" aria-live="polite"></span>`;
    }
    // a box drawn over a clipped surface (the Forge's stage) must not scroll it when its press redraws the line
    const pin = () => { for (let el = host.parentElement; el; el = el.parentElement) {
      if (getComputedStyle(el).overflow === "hidden" && (el.scrollTop || el.scrollLeft)) { el.scrollTop = 0; el.scrollLeft = 0; } } };
    const b = line.querySelector("[data-share]");
    if (b) b.addEventListener("click", async () => {
      b.disabled = true; say(st.mode === "member" ? "sharing…" : "sending…");
      let r, j = {};
      try { r = await fetch("/api/shared/share", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path }) }); j = await r.json(); }
      catch (e) { r = { ok: false }; j = { error: e.message }; }
      if (r.ok && st.mode === "member") { await shareLine(path, host, true); say(j.line || "shared"); pin(); return; }
      say(r.ok ? (j.line || "sent") : (j.error || j.line || "not sent"));
      b.disabled = false; pin();
    });
    return line;
  }

  // 0.98.0: the Share press on a task and on a thread (the owner's ask of 10/29: a share press so the member he shares
  // with can see a task or a thread in her copy). GET /api/shared/items, read once per page, says what he has
  // put in front of the member and which task lists her copy holds. A task on one of those lists carries "share with
  // <name>" in its press row (Today, the thread page, the workspace), and a thread page carries it in its header
  // (BV.shareItem.thread). The press is POST /api/shared/item: the task or thread goes on her Today at her next sync;
  // once shared the row says so with one press to take it back. A press is drawn as a slot (.sharepress) whose words are
  // filled when the read lands and after every press, so a page that paints before the read still gets them. A question,
  // a team copy, or a brain with no team copy: nothing is drawn. Since 0.107.0 a task on a list that stays in the owner's
  // brain carries the press too (the read's `alone`): it goes to her as that one task, never its list.
  const SHARE_ITEMS = { st: null, ask: null };
  const shareMd = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? `${+m[2]}/${+m[3]}` : ""; };
  // 0.109.0: who a press can go to. The read carries one view per person or team this brain shares with (partners);
  // a server older than this page sends one view and no list, and that view stands in. A read made without the
  // thread's file (after a press) keeps what the earlier read said about it, per person.
  function sharePartners(st) {
    if (!st || st.mode !== "owner") return [];
    return (st.partners && st.partners.length) ? st.partners : [st];
  }
  function shareKeep(next, prev) {
    if (!next || !prev) return next;
    if (!next.subject && prev.subject) next.subject = prev.subject;
    const was = {};
    for (const p of sharePartners(prev)) was[p.name || ""] = p;
    for (const p of (next.partners || [])) if (!p.subject && was[p.name || ""] && was[p.name || ""].subject) p.subject = was[p.name || ""].subject;
    return next;
  }
  function shareItemsLoad(fresh) {
    if (!SHARE_ITEMS.ask || fresh) {
      SHARE_ITEMS.ask = fetch("/api/shared/items").then(r => r.json())
        .then(j => { SHARE_ITEMS.st = shareKeep(j, SHARE_ITEMS.st); sharePaint(); return j; })
        .catch(() => { SHARE_ITEMS.st = { mode: "none" }; return SHARE_ITEMS.st; });
    }
    return SHARE_ITEMS.ask;
  }
  // what one person's view says of this slot: null when nothing of it can go to them, else whether it is on their Today
  function shareFor(p, slot) {
    // 0.112.0: a file or a drawing goes to a partner whose read says this kind is carried
    const fk = slot.dataset.sharekind;
    if (/^shared\//.test(slot.dataset.path || "")) return null;   // what came from someone in a space is theirs: no press
    if (fk === "section") {                                        // a section of a people card (0.112.0)
      if (!(p.kinds || {}).section) return null;
      return { on: (p.sections || {})[`${slot.dataset.path}#${slot.dataset.heading}`], alone: false };
    }
    if (fk === "file" || fk === "drawing") {
      if (!(p.kinds || {})[fk]) return null;
      return { on: (p[fk === "file" ? "files" : "drawings"] || {})[slot.dataset.path], alone: false };
    }
    if (slot.dataset.sharekind === "thread") {
      if (!p.subject || p.subject.path !== slot.dataset.path || !p.subject.sends) return null;
      return { on: (p.threads || {})[slot.dataset.path], alone: false };
    }
    if (!(p.ledgers || {})[slot.dataset.project]) return null;
    if (slot.dataset.shareq === "1" && !p.questions) return null;   // 0.111.0: a question goes only to a partner who takes questions
    // 0.107.0: a task whose list stays home goes alone: its words, steps and note, never the rest of its list
    return { on: (p.items || {})[`${slot.dataset.project}/${slot.dataset.id}`], alone: !!(p.alone || {})[slot.dataset.project] };
  }
  function shareInner(slot) {
    const thread = slot.dataset.sharekind === "thread", whole = ["thread", "file", "drawing"].includes(slot.dataset.sharekind);
    const ps = sharePartners(SHARE_ITEMS.st).map(p => ({ p, f: shareFor(p, slot) })).filter(x => x.f);
    // 0.113.0: one press, everywhere: Share, or Shared with <names> once it is, and it opens the Share box (BV.shareBox):
    // who has access and what each can do, and one field to add a person. The picker that opened in place, and the
    // one-press share with <name>, are gone: every share goes through the box.
    if (/^shared\//.test(slot.dataset.path || "")) return "";       // what came from someone in a space is theirs
    const st = SHARE_ITEMS.st || {};
    const kind = slot.dataset.sharekind === "task" ? (slot.dataset.shareq === "1" ? "question" : "task") : slot.dataset.sharekind;
    const fresh = !!st.canInvite && (kind === "task" || kind === "question" || !!(st.kinds || {})[kind]);
    if (!ps.length && !fresh) return "";
    const what = thread ? "this thread" : kind === "file" ? "this file" : kind === "drawing" ? "this drawing"
      : kind === "section" ? "this section" : kind === "question" ? "this question" : "this task";
    const on = ps.filter(x => x.f.on), names = on.map(x => esc(x.p.with || "")).join(", ");
    return `<button type="button" class="btn sharebtn${on.length ? " shared" : ""}" data-sharebox="1" aria-haspopup="dialog" title="${on.length ? `who has access to ${what}, and share it with someone else` : `share ${what}`}">${on.length ? `Shared with ${names}` : "Share"}</button>`;
  }
  function sharePaint(root) {
    // 0.121.0: a read that answers after the page has gone (a closed window, a test's page torn down) paints nothing,
    // where it threw an unhandled error from shareThread's await (pick.test.py failed on it whenever the read was slow)
    const at = root || (typeof document !== "undefined" ? document : null);
    if (!at || !at.querySelectorAll) return;
    for (const s of at.querySelectorAll(".sharepress")) s.innerHTML = shareInner(s);
  }
  // the slot in a task's press row: empty until the read says the task's list goes to her copy
  function shareTaskPress(i, p) {
    if (!i || !p || !i.id) return "";
    if (/^shared-/.test(p)) return "";      // 0.113.0: an item on a space's own list came from someone there: it is not shared on
    if (/\[private\]/i.test(`${i.text || ""} ${i.note || ""}`)) return "";   // 0.107.0: marked private never goes, so no press
    // 0.111.0: a question draws the press too, offered only to the partners whose read says questions (the sharing service)
    const q = i.kind === "question";
    if (!SHARE_ITEMS.ask) shareItemsLoad();
    const slot = { dataset: { sharekind: "task", project: p, id: i.id, shareq: q ? "1" : "" } };
    return `<span class="sharepress" data-sharekind="task" data-project="${esc(p)}" data-id="${esc(i.id)}"${q ? ` data-shareq="1"` : ""}>${shareInner(slot)}</span>`;
  }
  // 0.112.0: the press under a document in the Reader or a drawing in the Forge (both call shareLine with the file's
  // path): drawn into its own slot in the same host, empty until the read says a partner takes that kind
  // 0.113.0: a file, a thread or a drawing that came from someone says whose it is, and that a change made here goes back
  // to them as a suggestion (the owner's side decides whether a clean change is taken in without asking; this side is not
  // told, so the line says what always holds)
  async function shareFromLine(path, host) {
    const m = /^shared\/([a-z0-9-]+)\//.exec(path || "");
    if (!m || !host) return false;
    let v = null;
    try { const j = await (await fetch("/api/sharing/space?space=" + encodeURIComponent(m[1]))).json(); v = j.view; } catch (e) { v = null; }
    const row = v && (v.from_them || []).find(t => t.path === path);
    if (!row || !row.from) return false;
    let wrap = host.querySelector(".share-from");
    if (!wrap) { wrap = document.createElement("p"); wrap.className = "share-from meta"; host.appendChild(wrap); }
    wrap.innerHTML = `${esc(row.from)}'s, shared with you on <a href="/share?space=${encodeURIComponent(m[1])}">their page</a>. Your changes are suggested to ${esc(row.from)}.`;
    return true;
  }
  async function shareKindsSlot(path, host) {
    if (await shareFromLine(path, host)) return;
    const kind = /\.canvas$/i.test(path) ? "drawing" : "file";
    await shareItemsLoad();
    let wrap = host.querySelector(".share-kinds");
    if (!wrap) { wrap = document.createElement("p"); wrap.className = "share-kinds meta"; host.appendChild(wrap); }
    wrap.innerHTML = `<span class="sharepress" data-sharekind="${kind}" data-path="${esc(path)}"></span><span class="share-say meta" aria-live="polite"></span>`;
    sharePaint(wrap);
    if (!wrap.querySelector(".sharepress").innerHTML) wrap.remove();
  }
  // 0.112.0: the press under a section of a people card (people.html): empty until the read says a partner takes card
  // sections; a section whose heading or words are marked private draws none
  function shareSection(card, heading, text) {
    if (!card || !heading || /\[private\]/i.test(`${heading}\n${text || ""}`)) return "";
    if (!SHARE_ITEMS.ask) shareItemsLoad();
    const slot = { dataset: { sharekind: "section", path: card, heading } };
    return `<p class="share-kinds meta"><span class="sharepress" data-sharekind="section" data-path="${esc(card)}" data-heading="${esc(heading)}">${shareInner(slot)}</span><span class="share-say meta" aria-live="polite"></span></p>`;
  }
  // ---- the Share box (0.113.0) ----
  // One small panel for every Share press: anchored under the press on a wide screen, a sheet from the bottom on a phone;
  // Escape, a press outside it, or Done closes it. Who has access (you, then each person or team, with what they can do and
  // Stop sharing), then one field that adds a person this brain shares with, a people card, or a new email address (the
  // invitation and the share in one go), then one quiet line on what never goes. GET/POST /api/sharing/access.
  const BOX = { el: null, anchor: null, thing: null, acc: null, say: "", made: null, need: null, confirm: {} };
  const boxThing = host => {
    const d = host.dataset, kind = d.sharekind === "task" ? (d.shareq === "1" ? "question" : "task") : d.sharekind;
    return kind === "section" ? { kind, card: d.path, heading: d.heading } : kind === "project" ? { kind, project: d.project }
      : (kind === "task" || kind === "question") ? { kind, project: d.project, id: d.id } : { kind, path: d.path };
  };
  const boxQS = t => Object.entries(t).filter(([, v]) => v).map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join("&");
  const boxWhat = k => ({ task: "this task", question: "this question", file: "this file", thread: "this thread", drawing: "this drawing", section: "this section", project: "this project" })[k] || "this";
  function boxClose(back) {
    if (!BOX.el) return;
    BOX.el.remove(); BOX.el = null;
    document.removeEventListener("mousedown", boxOutside, true);
    const host = BOX.anchor && BOX.anchor.closest("[data-sharekind]");
    if (back && BOX.anchor && document.body.contains(BOX.anchor)) BOX.anchor.focus();
    BOX.anchor = null;
    // the presses say who has access now; the press redrawn in the same place keeps the focus
    shareItemsLoad(true).then(() => {
      document.dispatchEvent(new CustomEvent("bv:shared"));
      const again = back && host && host.querySelector("[data-sharebox]");
      if (again) again.focus();
    });
  }
  function boxOutside(e) { if (BOX.el && !BOX.el.contains(e.target) && !(BOX.anchor && BOX.anchor.contains(e.target))) boxClose(false); }
  function boxPlace() {
    const el = BOX.el, a = BOX.anchor;
    if (!el || !a) return;
    if (window.innerWidth < 600) { el.classList.add("sheet"); el.style.left = el.style.top = ""; return; }
    el.classList.remove("sheet");
    const r = a.getBoundingClientRect(), w = Math.min(420, window.innerWidth - 24);
    el.style.width = w + "px";
    el.style.left = Math.max(12, Math.min(r.left, window.innerWidth - w - 12)) + window.scrollX + "px";
    const below = r.bottom + 6, h = el.offsetHeight || 320;
    el.style.top = (below + h > window.innerHeight - 8 && r.top > h + 12 ? r.top - h - 6 : below) + window.scrollY + "px";
  }
  function boxPaint() {
    const A = BOX.acc || {}, t = BOX.thing || {}, el = BOX.el;
    if (!el) return;
    const person = p => {
      const role = (p.roles || []).length && !p.fixed
        ? `<select data-boxrole="${esc(p.space)}" aria-label="what ${esc(p.label)} can do">${p.roles.map(r => `<option value="${esc(r.id)}"${r.id === p.role ? " selected" : ""}>${esc(r.label)}</option>`).join("")}</select>`
        : (p.roles || []).length ? `<span class="meta">${esc((p.roles.find(r => r.id === p.role) || {}).label || "")}</span>` : "";
      const stop = BOX.confirm[p.space]
        ? `<span class="meta">${esc(BOX.confirm[p.space])}</span> <button type="button" class="btn primary" data-boxstop="${esc(p.space)}" data-sure="1">Yes, stop sharing</button> <button type="button" class="btn" data-boxkeep="${esc(p.space)}">Keep sharing</button>`
        : `<button type="button" class="linkish" data-boxstop="${esc(p.space)}">Stop sharing</button>`;
      return `<li><span class="who">${esc(p.label)}${p.kind === "team" ? ` <span class="meta">team brain</span>` : ""}${p.invited ? ` <span class="meta">invited, gets it when they accept</span>` : ""}</span><span class="acts">${role}${stop}</span></li>`;
    };
    const opts = [...(A.add || []).map(p => p.label), ...(A.cards || []).map(c => c.name + (c.email ? ` (${c.email})` : ""))];
    const canAdd = (A.add || []).length || A.canInvite;
    const need = BOX.need ? `<input type="${BOX.need === "email" ? "email" : "text"}" class="boxneed" placeholder="${BOX.need === "email" ? "their email address" : "their name"}" aria-label="${BOX.need === "email" ? "their email address" : "their name"}">` : "";
    el.innerHTML = `<div class="sharebox-head"><h3>Share ${esc(boxWhat(t.kind))}</h3><button type="button" class="btn" data-boxdone="1">Done</button></div>
      <h4>Who has access</h4>
      <ul class="sharebox-people"><li><span class="who">${esc(A.owner || "You")} <span class="meta">you, the owner</span></span></li>${(A.people || []).map(person).join("")}</ul>
      ${canAdd ? `<h4>Add people</h4><form class="sharebox-add"><input type="text" list="sharebox-opts" class="boxadd" autocomplete="off" placeholder="${A.canInvite ? "a name, or an email address" : "someone you share with"}" aria-label="add people">${need}<button type="submit" class="btn primary">Add</button><datalist id="sharebox-opts">${opts.map(o => `<option value="${esc(o)}"></option>`).join("")}</datalist></form>` : ""}
      ${(A.mailboxes || []).length ? `<h4>Send to mailboxes</h4><form class="sharebox-send">
        <label><input type="checkbox" class="boxsendall"${BOX.sendAll !== false ? " checked" : ""}> everyone (${A.mailboxes.length})</label>
        <span class="boxwho"${BOX.sendAll !== false ? " hidden" : ""}>${A.mailboxes.map(b => `<label><input type="checkbox" name="to" value="${esc(b.space)}"${(BOX.sendTo || {})[b.space] ? " checked" : ""}> ${esc(b.person)}${b.joined ? "" : ` <span class="meta">not joined yet</span>`}</label>`).join("")}</span>
        <button type="submit" class="btn">Send a copy</button></form>
        <p class="meta sharebox-sendhelp">Each person gets their own copy in their mailbox and answers there.</p>` : ""}
      <p class="sharebox-say" aria-live="polite">${esc(BOX.say)}</p>
      ${BOX.made ? `<div class="sharebox-made"><textarea readonly aria-label="the text to send">${esc(BOX.made)}</textarea><button type="button" class="btn" data-boxcopy="1">copy</button></div>` : ""}
      <p class="sharebox-foot meta">${esc(A.foot || "Private marks, keys and an employer's work never go.")} <a href="/manual#sharing">How sharing works</a></p>`;
    boxPlace();
  }
  async function boxLoad() {
    try { const r = await fetch("/api/sharing/access?" + boxQS(BOX.thing)); BOX.acc = await r.json(); }
    catch (e) { BOX.acc = { people: [], add: [], line: e.message }; }
    if (BOX.acc && BOX.acc.ok === false && BOX.acc.line) BOX.say = BOX.acc.line;
    boxPaint();
  }
  async function boxPost(body) {
    BOX.say = "working…"; boxPaint();
    let j = {};
    try { const r = await fetch("/api/sharing/access", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({}, BOX.thing, body)) }); j = await r.json(); }
    catch (e) { j = { ok: false, line: "The viewer did not answer: " + e.message }; }
    if (j.access) BOX.acc = j.access;
    BOX.say = j.line || (j.ok ? "Done." : "That did not go through.");
    return j;
  }
  function boxOpen(anchor) {
    const host = anchor.closest("[data-sharekind]");
    if (!host) return;
    boxClose(false);
    Object.assign(BOX, { anchor, thing: boxThing(host), acc: null, say: "", made: null, need: null, confirm: {}, sendAll: true, sendTo: {} });
    const el = document.createElement("div");
    el.className = "sharebox"; el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Share " + boxWhat(BOX.thing.kind));
    el.innerHTML = `<p class="meta">Reading who has access…</p>`;
    document.body.appendChild(el); BOX.el = el;
    boxPlace();
    setTimeout(() => document.addEventListener("mousedown", boxOutside, true), 0);
    boxLoad().then(() => { const f = el.querySelector(".boxadd") || el.querySelector("[data-boxdone]"); if (f) f.focus(); });
  }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && BOX.el) { e.preventDefault(); boxClose(true); } });
  window.addEventListener("resize", () => boxPlace());
  document.addEventListener("click", async e => {
    const open = e.target.closest && e.target.closest("[data-sharebox]");
    if (open) { e.preventDefault(); if (BOX.anchor === open && BOX.el) boxClose(true); else boxOpen(open); return; }
    if (!BOX.el || !BOX.el.contains(e.target)) return;
    const b = e.target.closest("button");
    if (!b || b.type === "submit") return;
    e.preventDefault();
    if (b.dataset.boxdone) return boxClose(true);
    if (b.dataset.boxkeep) { delete BOX.confirm[b.dataset.boxkeep]; BOX.say = "Still shared."; return boxPaint(); }
    if (b.dataset.boxcopy) {
      const ta = BOX.el.querySelector(".sharebox-made textarea");
      let ok = false;
      try { await navigator.clipboard.writeText(ta.value); ok = true; } catch (err) { ta.select(); try { ok = document.execCommand("copy"); } catch (e2) { ok = false; } }
      BOX.say = ok ? "Copied. Send it to them; they get it when they accept." : "Select the text and copy it."; return boxPaint();
    }
    if (b.dataset.boxstop) {
      const j = await boxPost({ action: "stop", space: b.dataset.boxstop, sure: !!b.dataset.sure });
      if (j.confirm) { BOX.confirm[b.dataset.boxstop] = j.confirm; BOX.say = ""; } else delete BOX.confirm[b.dataset.boxstop];
      return boxPaint();
    }
  });
  // 0.114.0: Send to mailboxes: everyone, or untick it and tick the ones to send to
  document.addEventListener("change", e => {
    if (!BOX.el || !BOX.el.contains(e.target)) return;
    if (e.target.classList.contains("boxsendall")) { BOX.sendAll = e.target.checked; boxPaint(); return; }
    if (e.target.name === "to" && e.target.closest("form.sharebox-send")) { BOX.sendTo = Object.assign({}, BOX.sendTo, { [e.target.value]: e.target.checked }); }
  });
  document.addEventListener("submit", async e => {
    const f = e.target.closest && e.target.closest("form.sharebox-send");
    if (!f) return;
    e.preventDefault();
    const all = BOX.sendAll !== false, to = all ? "all" : Object.keys(BOX.sendTo || {}).filter(k => BOX.sendTo[k]);
    if (!all && !to.length) { BOX.say = "Tick at least one person, or everyone."; boxPaint(); return; }
    BOX.say = "sending…"; boxPaint();
    let j = {};
    try { const r = await fetch("/api/sharing/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(Object.assign({}, BOX.thing, { to })) }); j = await r.json(); }
    catch (err) { j = { ok: false, line: "The viewer did not answer: " + err.message }; }
    BOX.say = j.line || (j.ok ? "Sent." : "That did not go through.");
    boxPaint();
    const said = BOX.el && BOX.el.querySelector(".sharebox-say");     // the box grew: what it said is brought into view
    if (said && said.scrollIntoView) said.scrollIntoView({ block: "nearest" });
  });
  document.addEventListener("change", async e => {
    const s = e.target.closest && e.target.closest("select[data-boxrole]");
    if (!s || !BOX.el || !BOX.el.contains(s)) return;
    await boxPost({ action: "role", space: s.dataset.boxrole, role: s.value });
    boxPaint();
  });
  document.addEventListener("submit", async e => {
    const f = e.target.closest && e.target.closest("form.sharebox-add");
    if (!f) return;
    e.preventDefault();
    const A = BOX.acc || {}, v = (f.querySelector(".boxadd").value || "").trim(), extra = (f.querySelector(".boxneed") || {}).value || "";
    if (!v) return;
    const low = v.toLowerCase(), isMail = s => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s);
    const partner = (A.add || []).find(p => p.label.toLowerCase() === low);
    const card = (A.cards || []).find(c => low === c.name.toLowerCase() || low === `${c.name} (${c.email})`.toLowerCase());
    let j = null;
    if (partner) j = await boxPost({ action: "add", space: partner.space });
    else if (card && (card.email || isMail(extra.trim()))) j = await boxPost({ action: "invite", name: card.name, email: card.email || extra.trim(), card: card.slug });
    else if (isMail(v)) {
      if (!extra.trim()) { BOX.need = "name"; BOX.say = "Their name, as you call them."; boxPaint(); const n = BOX.el.querySelector(".boxneed"); if (n) n.focus(); return; }
      j = await boxPost({ action: "invite", name: extra.trim(), email: v });
    } else {
      if (!isMail(extra.trim())) { BOX.need = "email"; BOX.say = `${v}'s email address, to invite them.`; boxPaint(); const n = BOX.el.querySelector(".boxneed"); if (n) { n.focus(); } const a = BOX.el.querySelector(".boxadd"); if (a) a.value = v; return; }
      j = await boxPost({ action: "invite", name: v, email: extra.trim(), card: card ? card.slug : "" });
    }
    if (j && j.ok) { BOX.need = null; BOX.made = j.text || null; }
    boxPaint();
    if (BOX.made) { const ta = BOX.el.querySelector(".sharebox-made textarea"); if (ta) ta.focus(); }
  });
  // 0.112.0: opening a file, a drawing or a thread someone shared marks it opened (Today's band lets it go; the space's
  // page keeps it). The mark goes with keepalive, so the page can leave at once
  document.addEventListener("click", e => {
    const a = e.target.closest && e.target.closest("a[data-opened][data-space]");
    if (!a || !a.dataset.opened) return;
    try { fetch("/api/sharing/opened", { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ space: a.dataset.space, thing: a.dataset.opened }) }); } catch (err) { /* the open goes ahead */ }
  }, true);
  // the thread page's header: the same press for the subject file the page draws
  async function shareThread(path, host) {
    if (!path || !host) return;
    if (/^shared\//.test(path)) { host.innerHTML = ""; await shareFromLine(path, host); return; }   // 0.113.0: whose it is
    if (!SHARE_ITEMS.st || !SHARE_ITEMS.st.subject || SHARE_ITEMS.st.subject.path !== path) {
      SHARE_ITEMS.ask = fetch("/api/shared/items?subject=" + encodeURIComponent(path)).then(r => r.json())
        .then(j => { SHARE_ITEMS.st = j; return j; }).catch(() => ({ mode: "none" }));
      await SHARE_ITEMS.ask;
    }
    host.innerHTML = `<span class="sharepress" data-sharekind="thread" data-path="${esc(path)}"></span><span class="share-say meta" aria-live="polite"></span>`;
    sharePaint();
    if (!host.querySelector(".sharepress").innerHTML) host.innerHTML = "";     // nothing to draw: the header keeps no empty line
  }
  document.addEventListener("click", async e => {
    // 0.109.0: with two or more people to share with, share (or change) opens them in place, and done folds them back
    const pick = e.target.closest && e.target.closest("button[data-sharepick]");
    if (pick) {
      e.preventDefault();
      const s = pick.closest(".sharepress");
      if (s) {
        if (pick.dataset.sharepick === "open") s.dataset.open = "1"; else delete s.dataset.open;
        s.innerHTML = shareInner(s);
        const first = s.querySelector("button");
        if (first) first.focus();
      }
      return;
    }
    const b = e.target.closest && e.target.closest("button[data-shareitem]");
    if (!b || b.disabled) return;
    e.preventDefault();
    const slot = b.closest(".sharepress");
    const body = b.dataset.shareitem === "section" ? { kind: "section", card: b.dataset.path, heading: b.dataset.heading }
      : ["thread", "file", "drawing"].includes(b.dataset.shareitem) ? { kind: b.dataset.shareitem, path: b.dataset.path }
      : { kind: "task", project: b.dataset.project, id: b.dataset.id };
    body.share = !b.dataset.unshare;
    if (b.dataset.with) body.with = b.dataset.with;          // who it goes to; a server before 0.109.0 knows one person and ignores it
    b.disabled = true;
    let r, j = {};
    try { r = await fetch("/api/shared/item", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }); j = await r.json(); }
    catch (err) { r = { ok: false }; j = { error: err.message }; }
    if (r.ok && j.mode) SHARE_ITEMS.st = shareKeep(j, SHARE_ITEMS.st);
    const msg = r.ok ? (j.line || "done") : (j.error || "not shared");
    sharePaint();
    // the one line that says what the press did: the page's status line where it has one, and beside the press
    const status = document.getElementById("status");
    if (status) status.textContent = msg;
    let near = slot && slot.parentElement && slot.parentElement.querySelector(".share-say");
    if (!near && slot) { slot.insertAdjacentHTML("afterend", `<span class="share-say meta" aria-live="polite"></span>`); near = slot.nextElementSibling; }
    if (near) near.textContent = msg;
    b.disabled = false;
  });
  const shareItem = { press: shareTaskPress, thread: shareThread, section: shareSection, paint: sharePaint, load: shareItemsLoad, get state() { return SHARE_ITEMS.st; } };

  // 0.99.0: the channel with the other brain (skills/team-channel, the owner's ask of 10/29 for a peer-to-peer channel
  // with an agent on each side that answers when its person is away). GET /api/channel reads the threads; the card is
  // one fold on Today, open when something waits on this side's person. Each message says whose words it is: you, your
  // agent, the other person, their agent; what an agent passed to its person says so. A box writes to the other side
  // (POST /api/channel/send); a thread waiting on you carries its own reply box. Nothing is drawn where there is no channel.
  const CHAN = { d: null, card: null };
  const chanWhen = iso => { const t = new Date(iso || ""); return isNaN(t) ? "" : t.toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); };
  function chanWho(m, d) {
    if (m.mine) return m.by === "agent" ? "your agent" : "you";
    return m.by === "agent" ? `${d.other}'s agent` : d.other;
  }
  function chanAbout(a) {
    if (!a) return "";
    if (a.project && a.id) return `<a class="ch-about" href="/thread?item=${encodeURIComponent(a.project)}/${encodeURIComponent(a.id)}">the task it is about</a>`;
    if (a.path) return `<a class="ch-about" href="/thread?subject=${encodeURIComponent(a.path)}">the thread it is about</a>`;
    return "";
  }
  function chanThread(t, d) {
    const ms = t.messages.map(m => `<li class="ch-m${m.mine ? " ch-mine" : ""}${m.by === "agent" ? " ch-agent" : ""}">
        <div class="ch-who">${esc(chanWho(m, d))} <span class="meta">${esc(chanWhen(m.at))}</span>${m.passed ? ` <span class="ch-passed">passed to ${esc(m.mine ? "you" : d.other)}</span>` : ""}</div>
        <div class="ch-t">${md(m.text || "")}</div></li>`).join("");
    const waits = t.waits === "you" ? `<span class="badge overdue">waits on you</span>` : t.waits === "them" ? `<span class="meta">waits on ${esc(d.other)}</span>` : "";
    const about = chanAbout((t.messages[0] || {}).about);
    const box = `<form class="ch-box" data-chansend="1" data-reply="${esc(t.messages[t.messages.length - 1].id)}"${t.waits === "you" ? "" : " hidden"}>
        <textarea class="grow" rows="1" placeholder="reply to ${esc(d.other)}" required></textarea><button class="btn primary" type="submit">Reply</button></form>`;
    return `<div class="ch-thread${t.waits === "you" ? " waiting" : ""}">
        <div class="ch-head">${waits}${about}${t.waits === "you" ? "" : `<button type="button" class="btn ch-open" data-chanreply="1">reply</button>`}</div>
        <ol class="ch-ms">${ms}</ol>${box}</div>`;
  }
  function chanPaint() {
    const card = CHAN.card, d = CHAN.d;
    if (!card) return;
    if (!d || !d.on) { card.hidden = true; return; }
    card.hidden = false;
    const name = card.querySelector(".chan-name"); if (name) name.textContent = `Messages with ${d.other}`;
    const ts = d.threads || [], shown = ts.slice(0, 6), rest = ts.slice(6);
    const sum = card.querySelector("[id$=Sum]");
    if (sum) sum.textContent = d.waiting ? `${d.waiting} waiting on you` : ts.length ? `${ts.length} in the last thirty days` : "nothing yet";
    if (d.waiting && !CHAN.opened) { card.open = true; CHAN.opened = true; }
    const body = card.querySelector("[id$=Body]") || card;
    body.innerHTML = `<form class="ch-box ch-new" data-chansend="1"><textarea class="grow" rows="1" placeholder="write to ${esc(d.other)}" required></textarea><button class="btn primary" type="submit">Send</button></form>
      <p class="ch-say meta" aria-live="polite"></p>
      ${shown.map(t => chanThread(t, d)).join("") || `<p class="meta none">No messages with ${esc(d.other)} in the last thirty days.</p>`}
      ${rest.length ? `<details class="ch-more"><summary>${rest.length} earlier</summary>${rest.map(t => chanThread(t, d)).join("")}</details>` : ""}
      ${d.last ? `<p class="ch-last meta">Checked ${esc(chanWhen(d.last.at))}${d.running ? ", checking now" : ""}.</p>` : ""}`;
  }
  async function chanLoad() {
    try { const r = await fetch("/api/channel"); CHAN.d = r.ok ? await r.json() : { on: false }; } catch (e) { CHAN.d = { on: false }; }
    chanPaint();
    return CHAN.d;
  }
  function chanMount(card) { if (!card) return; CHAN.card = card; return chanLoad(); }
  document.addEventListener("click", e => {
    const b = e.target.closest && e.target.closest("[data-chanreply]");
    if (!b) return;
    e.preventDefault();
    const f = b.closest(".ch-thread").querySelector("form.ch-box");
    if (f) { f.hidden = !f.hidden; if (!f.hidden) f.querySelector("textarea").focus(); }
  });
  document.addEventListener("submit", async e => {
    const f = e.target.closest && e.target.closest("form[data-chansend]");
    if (!f) return;
    e.preventDefault();
    const ta = f.querySelector("textarea"), btn = f.querySelector("button"), text = (ta.value || "").trim();
    if (!text) return;
    btn.disabled = true;
    let r, j = {};
    try { r = await fetch("/api/channel/send", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, reply_to: f.dataset.reply || null }) }); j = await r.json(); }
    catch (err) { r = { ok: false }; j = { error: err.message }; }
    btn.disabled = false;
    const msg = r.ok ? (j.line || "sent") : (j.error || "not sent");
    if (r.ok) { ta.value = ""; await chanLoad(); }
    const say = CHAN.card && CHAN.card.querySelector(".ch-say"); if (say) say.textContent = msg;
    const status = document.getElementById("status"); if (status) status.textContent = msg;
  });
  const channel = { mount: chanMount, load: chanLoad, paint: chanPaint, get data() { return CHAN.d; } };

  // ---- ledger items: ONE set of components, used by /projects and by /people (2026-09-09, ideas E16) ----
  // 2026-09-09: questions must reach the specific areas they belong to. A
  // question is answered wherever it is shown, so the row, the question card and the write all live here rather than
  // being drawn twice. Every control carries its project, because the People panel shows items from several ledgers at once.
  // ---- the Reader (2026-09-09, ledger T-0046) ----
  // ONE slugger, so a ledger's "-> file.md#7-undecided-the-conversation" and the Reader's own outline agree on what a
  // heading is called: lowercase, every run of non-alphanumerics becomes one dash, ends trimmed. The "-2" suffix for a
  // repeated heading is added by the page, which is the only place that sees the whole document at once.
  const slug = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/-+/g, "-").replace(/^-|-$/g, "");
  const readerHref = (path, frag) => `/reader?path=${encodeURIComponent(path)}` + (frag ? "#" + frag : "");
  // the Forge (2026-09-09, T-0041): every .canvas link in the app opens the design surface; the read-only viewer stays at /canvases
  const forgeHref = path => `/forge?path=${encodeURIComponent(path)}`;
  // 0.66.0: the Forge has three modes; read and live are the old canvas viewer and live map (edit is forgeHref)
  const mapHref = (path, m) => `/forge?path=${encodeURIComponent(path)}` + (m && m !== "edit" ? `&mode=${m}` : "");

  // ---- the glyphs: one drawing per kind of thing, shared by the glossary page and the Forge's tiles (2026-09-09) ----
  // Presentation only, and deliberately crude: these stand in until real screenshots exist beside each part (build doc
  // section 14). Drawn with the tokens; the one literal is the canvas palette's purple lightened to sit on cream, because
  // minds are purple everywhere in the app.
  const GLYPH_PURPLE = "#8a72d6";
  const glyphSvg = (inner, vb) => `<svg viewBox="${vb || "0 0 26 26"}" width="26" height="26" aria-hidden="true">${inner}</svg>`;
  const GLYPH = {
    dot: () => glyphSvg(`<circle cx="13" cy="13" r="5" fill="var(--ink-soft)"/>`),
    ring: () => glyphSvg(`<circle cx="13" cy="13" r="9" fill="none" stroke="var(--rule)" stroke-width="1.6"/><circle cx="13" cy="13" r="3" fill="var(--ink-soft)"/>`),
    module: () => glyphSvg(`<circle cx="13" cy="13" r="9" fill="none" stroke="var(--rule)" stroke-width="1.6"/><circle cx="13" cy="13" r="3.4" fill="var(--ink-soft)"/><circle cx="20" cy="6" r="3.4" fill="var(--open)"/>`),
    cell: () => glyphSvg(`<circle cx="13" cy="13" r="9" fill="none" stroke="var(--rule)" stroke-width="1.4"/><path d="M5 9 A9 9 0 0 1 13 4" fill="none" stroke="var(--open)" stroke-width="3" stroke-linecap="round"/><path d="M15 4 A9 9 0 0 1 21 9" fill="none" stroke="var(--open)" stroke-width="3" stroke-linecap="round"/><circle cx="13" cy="14" r="3" fill="var(--ink-soft)"/>`),
    holon: () => glyphSvg(`<circle cx="13" cy="13" r="10" fill="none" stroke="var(--rule)" stroke-width="1.4"/><circle cx="13" cy="13" r="6" fill="none" stroke="var(--rule-soft)" stroke-width="1.2"/><circle cx="13" cy="13" r="2.4" fill="var(--ink-soft)"/>`),
    part: () => glyphSvg(`<circle cx="13" cy="13" r="9.5" fill="none" stroke="var(--rule-soft)" stroke-width="1.2"/><rect x="9" y="9" width="8" height="8" rx="1.5" fill="none" stroke="var(--ink-soft)" stroke-width="1.6"/>`),
    port: () => glyphSvg(`<circle cx="11" cy="13" r="8.5" fill="none" stroke="var(--rule)" stroke-width="1.4"/><circle cx="19.5" cy="13" r="3.4" fill="var(--surface)" stroke="var(--rule)" stroke-width="1.4"/>`),
    // ⇄ in two arrows: a boundary information crosses in both directions, with a port on either wall
    adapter: () => glyphSvg(`<rect x="7.5" y="4.5" width="11" height="17" rx="2" fill="none" stroke="var(--ink-soft)" stroke-width="1.5"/><path d="M2 9.5 h5.5 M2 16.5 h5.5 M18.5 9.5 h5.5 M18.5 16.5 h5.5" stroke="var(--rule)" stroke-width="1.3" stroke-linecap="round"/><path d="M13.5 8 L16 10.6 L13.5 13.2" fill="none" stroke="var(--open)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/><path d="M12.5 13 L10 15.6 L12.5 18.2" fill="none" stroke="var(--open)" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round"/>`),
    cable: () => glyphSvg(`<path d="M3 19 C9 19 9 7 15 7 L21 7" fill="none" stroke="var(--rule)" stroke-width="1.6"/><circle cx="3" cy="19" r="2.4" fill="var(--ink-soft)"/><path d="M18 4.6 L23 7 L18 9.4 z" fill="var(--rule)"/>`),
    bundle: () => glyphSvg(`<path d="M3 17 C9 17 9 6 16 6 L23 6" fill="none" stroke="var(--rule-soft)" stroke-width="1.2"/><path d="M3 20 C9 20 9 9 16 9 L23 9" fill="none" stroke="var(--rule-soft)" stroke-width="1.2"/><path d="M3 23 C9 23 9 12 16 12 L23 12" fill="none" stroke="var(--rule)" stroke-width="1.5"/><circle cx="11" cy="14" r="4.6" fill="var(--surface)" stroke="var(--rule)" stroke-width="1.3"/><text x="11" y="17" font-size="7" text-anchor="middle" fill="var(--ink-soft)">3</text>`),
    line: () => glyphSvg(`<path d="M3 17 L20 9" stroke="var(--rule)" stroke-width="1.6" fill="none"/><path d="M17 6.6 L22.5 8.4 L18.8 12.4 z" fill="var(--rule)"/>`),
    bubble: () => glyphSvg(`<path d="M3 17 L23 9" stroke="var(--rule-soft)" stroke-width="1.4" fill="none"/><circle cx="13" cy="13" r="4.6" fill="var(--open)"/>`),
    hook: () => glyphSvg(`<path d="M16 4 L16 14 A5 5 0 1 1 8 17.5" fill="none" stroke="var(--blocked)" stroke-width="2" stroke-linecap="round"/>`),
    agent: () => glyphSvg(`<circle cx="13" cy="13" r="7.5" fill="${GLYPH_PURPLE}" stroke="var(--rule)" stroke-width="1"/>`),
    store: () => glyphSvg(`<rect x="4" y="7" width="18" height="13" rx="2" fill="var(--done-tint)" stroke="var(--done)" stroke-width="1.5"/><path d="M7 12 h12 M7 15.5 h8" stroke="var(--done)" stroke-width="1.1"/>`),
    outside: () => glyphSvg(`<path d="M13 3.5 L21.4 8.2 L21.4 17.8 L13 22.5 L4.6 17.8 L4.6 8.2 z" fill="none" stroke="var(--ink-soft)" stroke-width="1.5"/>`),
    arc: () => glyphSvg(`<circle cx="13" cy="13" r="9" fill="none" stroke="var(--rule-soft)" stroke-width="1.1"/><path d="M4.6 10 A9 9 0 0 1 21.4 10" fill="none" stroke="var(--open)" stroke-width="3.4" stroke-linecap="round"/>`),
    core: () => glyphSvg(`<circle cx="13" cy="13" r="9" fill="none" stroke="var(--rule-soft)" stroke-width="1.1"/><rect x="9" y="9.5" width="8" height="7" rx="1.5" fill="var(--surface)" stroke="var(--ink-soft)" stroke-width="1.5"/>`),
    layers: () => glyphSvg(`<path d="M13 4 L22 9 L13 14 L4 9 z" fill="none" stroke="var(--ink-soft)" stroke-width="1.4"/><path d="M4 14 L13 19 L22 14" fill="none" stroke="var(--rule)" stroke-width="1.3"/>`),
    panel: () => glyphSvg(`<rect x="4" y="5.5" width="18" height="15" rx="2" fill="none" stroke="var(--rule)" stroke-width="1.5"/><path d="M4 10 h18" stroke="var(--rule)" stroke-width="1.2"/>`),
    canvas: () => glyphSvg(`<rect x="4" y="5.5" width="18" height="15" rx="2" fill="none" stroke="var(--rule-soft)" stroke-width="1.2"/><circle cx="10" cy="11" r="2.4" fill="none" stroke="var(--ink-soft)" stroke-width="1.3"/><circle cx="17" cy="15.5" r="2.4" fill="none" stroke="var(--ink-soft)" stroke-width="1.3"/><path d="M12 12 L15 14.6" stroke="var(--rule)" stroke-width="1.2"/>`),
    gate: () => glyphSvg(`<path d="M6 20 L6 9 A7 7 0 0 1 20 9 L20 20" fill="none" stroke="var(--ink-soft)" stroke-width="1.5"/><path d="M13 20 L13 11" stroke="var(--blocked)" stroke-width="1.6"/>`),
    ferry: () => glyphSvg(`<rect x="6" y="8.5" width="14" height="9" rx="2" fill="none" stroke="var(--ink-soft)" stroke-width="1.5"/><circle cx="4" cy="13" r="2.4" fill="var(--surface)" stroke="var(--rule)" stroke-width="1.3"/><circle cx="22" cy="13" r="2.4" fill="var(--surface)" stroke="var(--rule)" stroke-width="1.3"/>`),
    clock: () => glyphSvg(`<circle cx="13" cy="13" r="9" fill="none" stroke="var(--ink-soft)" stroke-width="1.5"/><path d="M13 7.5 L13 13 L17 15.5" fill="none" stroke="var(--ink-soft)" stroke-width="1.5" stroke-linecap="round"/>`),
    message: () => glyphSvg(`<path d="M4 7 h18 v11 h-11 l-4 3.5 v-3.5 h-3 z" fill="none" stroke="var(--open)" stroke-width="1.5" stroke-linejoin="round"/>`),
    output: () => glyphSvg(`<circle cx="13" cy="13" r="9" fill="none" stroke="var(--rule-soft)" stroke-width="1.1"/><circle cx="21" cy="13" r="4" fill="#ec7500" fill-opacity=".85" stroke="var(--surface)" stroke-width="1.2"/>`),
    blob: () => glyphSvg(`<path d="M3 13 A10 10 0 0 1 9 4.2" fill="none" stroke="var(--rule)" stroke-width="1.5"/><circle cx="17.5" cy="13" r="6.2" fill="var(--done-tint)" stroke="var(--done)" stroke-width="1.6"/><path d="M14.6 11.4 h5.8 M14.6 14.4 h4" stroke="var(--done)" stroke-width="1.1"/>`),
    packet: () => glyphSvg(`<rect x="5" y="8" width="16" height="10" rx="2" fill="var(--mouth-tint)" stroke="var(--mouth)" stroke-width="1.5"/><path d="M5 8 L13 14 L21 8" fill="none" stroke="var(--mouth)" stroke-width="1.2"/>`),
    package: () => glyphSvg(`<path d="M4 9.5 L13 5 L22 9.5 L22 18 L13 22.5 L4 18 z" fill="var(--mouth-tint)" stroke="var(--mouth)" stroke-width="1.5" stroke-linejoin="round"/><path d="M4 9.5 L13 14 L22 9.5 M13 14 L13 22.5" fill="none" stroke="var(--mouth)" stroke-width="1.2"/>`),
  };
  // glossary term anchor -> glyph. Anything unlisted falls back to its group's glyph.
  const GLYPH_BY_TERM = { node: "dot", module: "module", component: "ring", part: "part", port: "port", line: "line", bubble: "bubble",
    adapter: "adapter", cable: "cable", bundle: "bundle",
    cell: "cell", holon: "holon", hook: "hook", "primary-current": "bubble", dispatch: "line", ferryman: "ferry", agent: "agent",
    "assumed-output": "output", output: "output", field: "dot", package: "package", blob: "blob", packet: "packet", ledger: "store", panel: "panel", canvas: "canvas", registry: "store", log: "store",
    intent: "canvas", build: "layers", runtime: "bubble", "womb-phase": "layers", forge: "cell", stage: "layers",
    screen: "arc", form: "arc", dashboard: "arc", message: "message", step: "core", schedule: "clock", gate: "gate",
    skill: "agent", prompt: "agent", store: "store", catalogue: "store", app: "outside", service: "outside",
    person: "outside", "in-flight-bubble": "bubble" };
  const GLYPH_BY_GROUP = { "the things on a canvas": "ring", "the things that move and decide": "line",
    "the things that record and organize": "store", "the layers of a drawing": "layers", "the parts you can drop in": "part" };
  const glyph = name => (GLYPH[name] || GLYPH.dot)();
  const isDoc = p => /\.md$/i.test(String(p ?? "").split(/[?#]/)[0]);
  // ---- links drawn as links (0.89.0, 2026-10-21) ----
  // The owner, on a review item whose link was a chip named after its file and whose route opened in the side drawer:
  // a route (a page of this app, as /share) is a real link that navigates; a document opens in the drawer; every link
  // reads as the title of what it opens. serve.py injects every route the app answers with its page's <title>
  // (window.BV_ROUTES), so a slash in a sentence is never mistaken for one.
  const ROUTES = (typeof window !== "undefined" && window.BV_ROUTES) || {};
  const routeBase = t => String(t || "").trim().split(/[?#]/)[0];
  const isRoute = t => /^\/[a-z]/i.test(String(t || "").trim()) && Object.prototype.hasOwnProperty.call(ROUTES, routeBase(t));
  const routeTitle = t => ROUTES[routeBase(t)] || routeBase(t).replace(/^\//, "");
  // labelHTML arrives escaped, or is left out and the page's own title is the face
  const routeHTML = (t, labelHTML) => `<a class="routelink" href="${esc(String(t).trim())}" title="${esc(routeTitle(t))}: opens that page">${labelHTML || esc(routeTitle(t))}</a>`;
  const linkTarget = l => String(l || "").trim().replace(/^\[\[|\]\]$/g, "").split("|")[0].trim();
  // The row under a card: every link of the item, each drawn by the title of what it opens (0.89.1: the owner wants the
  // links at the bottom always, also when the words in the text link the same thing; 0.89.0 had left those out).
  function linksBelow(i) {
    return ((i && i.links) || []).filter(l => linkTarget(l));
  }
  // the button every drawer carries: the same file, opened by its headings, where its list items can be struck and moved
  const readerLink = (path, label) => isDoc(path)
    ? `<a class="btn" href="${readerHref(path)}" title="open this document in the Reader: an outline, folding sections, strike and reorder on every list item">${esc(label || "open in Reader")}</a>` : "";

  // Who the pages treat as "me". serve.py injects it into every page from viewer-settings.json's `owner` key
  // (the same key skills/brain-tasks/tasks.py reads), so nothing here is bound to one person's name.
  const OWNER = String(window.BV_OWNER || "@me");
  // THIS BRAIN'S OWN FACTS, read by the page rather than written into it (0.59.0): the keys of viewer/settings.json
  // that only a page uses (project_labels, project_order, people_hidden, studio_prompt_file, studio_negative), read
  // raw through /api/file-raw once per page. A missing or unreadable file is {}, and every key has a plain default,
  // so a fresh brain draws nothing that belongs to another one.
  let PREFS = null;
  const prefs = () => PREFS || (PREFS = fetch("/api/file-raw?path=" + encodeURIComponent("viewer/settings.json"), { cache: "no-store" })
    .then(r => r.ok ? r.json() : {}).then(j => (j && typeof j === "object" ? j : {})).catch(() => ({})));
  const ownerBadge = o => `<span class="badge ${o === OWNER ? "owner-self" : ""}">${esc(String(o || "").replace(/^@/, ""))}</span>`;
  // ---- the words a file, a path and a name read as (0.128.9, the fix round after the second looks, 11/17) ----
  // 0.128.4 to 0.128.7 made words out of file names, ids and tags, and a name does not carry enough to make good words:
  // two transcripts both read "Ana bruno call", 25 readmes read "Readme", "PF" read "Pf" 22 times, a script's path in a
  // step read "Onboarding api pull pull line 34". The words now come from where the brain wrote them:
  //   - a file reads as its own title, taken from inside it by the server (GET /api/titles, file_face in part_words.py):
  //     a document's first heading, a page's <title>, a call file by its call and its day. Until the title arrives, and
  //     for a file with none, it reads as its file name as written. A people card reads as the card's name, a picture
  //     as "a picture".
  //   - two different files never read the same: faceDedupe adds the day, else the folder said in words, else the kind.
  //   - a path written in an item's words, a step or a note that is not a link stays exactly as written (pathHTML).
  //   - inside a command nothing changes at all (cmdSpans: a code span, or a command line from its command word).
  //   - capitals come from how the brain writes the word (WORDS: window.BV_WORDS from the server, the words the ledgers
  //     and the vocabulary write in capitals, and every word of a people card's name), never from a first-letter rule.
  const WORDS = Object.assign({}, (typeof window !== "undefined" && window.BV_WORDS) || {});
  const TITLE_CACHE = new Map();      // a file's title as the server read it (null: it has none), once per page
  const PEOPLE_INFO = new Map();      // 0.141.0: a people card's slug -> {name, blip}, from the same read of GET /api/people
  const CARD_NAMES = new Map();       // a people card's slug -> the card's name, once GET /api/people has answered
  // a person on a card reads as the card's name: its main part ("Ana Vale (Anabel)" -> "Ana Vale"), the whole of it
  // when the main part is one word ("Ana (Acme Co)")
  // (a heading's tail after a dash is about the card, not its name: "Ana Reyes -- a scratch card" is Ana Reyes)
  const chipName = n => { const s = String(n || "").split(/\s+(?:—|–|--)\s+/)[0].trim(), main = s.split("(")[0].trim(); return main.includes(" ") ? main : s; };
  const cardName = slug => CARD_NAMES.has(slug) ? chipName(CARD_NAMES.get(slug)) : "";
  const writtenWord = w => WORDS[String(w).toLowerCase()] || w;
  // A slug uses the spelling found in the brain ("api-guide" becomes "API guide").
  const slugWords = s => String(s || "").split(/[-_\s]+/).filter(Boolean).map(writtenWord).join(" ");
  const leafOf = p => String(p || "").split(/[?#]/)[0].trim().replace(/^\.\//, "").replace(/\/+$/, "").split("/").pop() || String(p || "");
  // a brain file the server can name (not a picture, a web address, a route or a path outside the brain)
  const faceable = p => { const s = String(p || "").split(/[?#]/)[0].trim();
    return !!s && !isImage(s) && !/^([a-z]+:|[\/\\~])/i.test(s) && /\.[a-z0-9]{1,6}$/i.test(s); };
  // 0.138.0 (the look after 0.138.0's first pass: a picture opened headed by its path, a video by its file name, and a
  // prep's Context named both by their paths): a picture or a video reads as its name in words and its day
  // ("Placement sharing client corrected, 11/23"); a folder as its name and the word folder
  function mediaWords(path) {
    const p = String(path || "").split(/[?#]/)[0].trim().replace(/\/+$/, ""), leaf = p.split("/").pop() || p;
    const d = dayOfPath(p), stem = leaf.replace(/\.[a-z0-9]{2,5}$/i, "").replace(/[-_]?\d{4}-\d{2}-\d{2}[-_]?/g, " ");
    const w = slugWords(stem.trim()) || leaf;
    return (w.charAt(0).toUpperCase() + w.slice(1)) + (d ? ", " + d : "");
  }
  function plainName(path) {
    const p = String(path || "").split(/[?#]/)[0].trim().replace(/^\.\//, "");
    if (!p) return "a file";
    if (isImage(p)) { const d = dayOfPath(p); return d ? `a picture from ${d}` : "a picture"; }   // 0.128.10: told apart by its day, and by faceDedupe
    const t = TITLE_CACHE.get(p); if (t) return titleWords(t);       // a title this page has already read
    const card = /^people\/([^\/]+?)(?:\.md)?$/.exec(p);
    if (card) return cardName(card[1]) || slugWords(card[1]);
    if (/\.(mp4|mov|webm|mkv|avi|m4a|mp3|wav|ogg|flac)$/i.test(p)) return mediaWords(p);   // 0.138.0: a video or a recording in words
    return leafOf(p);                                                // the file's name as written
  }
  // 0.128.7: the names of the people the brain holds cards for (and its owner), lower case, once GET /api/people has
  // answered; 0.128.9: each with the card's own spelling (CARD_WORDS), so a name is written as the card writes it
  let NAMES = null;
  const CARD_WORDS = new Map();
  const nameWords = s => !NAMES ? s : String(s).replace(/\b[a-z][a-z'-]+\b/g, w => NAMES.has(w) ? (CARD_WORDS.get(w) || w[0].toUpperCase() + w.slice(1)) : w);
  // ---- two files never read the same (0.128.9) ----
  // Every face drawn for a file carries data-face (the file). After each fill, the faces on the page that read the same
  // but stand for different files get what tells them apart, in this order: the day in the file's name (m/d) when their
  // days differ, else the folder said in words, else the kind of file; the face it had is kept in data-face-base.
  const KIND_WORDS_OF = { md: "document", html: "page", htm: "page", json: "data", canvas: "drawing", txt: "text", py: "script", js: "script",
    sh: "script", ps1: "script", css: "styles", csv: "table", pdf: "PDF", docx: "Word file", xlsx: "spreadsheet", pptx: "slides" };
  // the last day a path names, as m/d: 2026-10-30, or 20261030 as a copy's stamp writes it
  const DAY_IN_PATH = /(?<!\d)(20\d\d)-?(0[1-9]|1[0-2])-?(0[1-9]|[12]\d|3[01])(?!\d)/g;
  const dayOfPath = p => { const all = [...String(p || "").matchAll(DAY_IN_PATH)]; if (!all.length) return "";
    const m = all[all.length - 1]; return `${+m[2]}/${+m[3]}`; };
  function faceDedupe(root) {
    if (typeof document === "undefined") return;
    const els = [...(root || document).querySelectorAll("[data-face]")].filter(e => !e.matches("[data-title-of]:not([data-titled])"));
    const faceText = e => { const f = e.querySelector(".frag"); return (f ? [...e.childNodes].filter(n => n !== f).map(n => n.textContent).join("") : e.textContent).trim(); };
    for (const e of els) if (!e.dataset.faceBase) e.dataset.faceBase = faceText(e);
    const groups = new Map();
    for (const e of els) {
      const b = e.dataset.faceBase; if (!b) continue;
      if (!groups.has(b)) groups.set(b, new Map());
      const g = groups.get(b), p = e.dataset.face.split("#")[0];
      if (!g.has(p)) g.set(p, []);
      g.get(p).push(e);
    }
    const put = (e, s) => { const f = e.querySelector(".frag"); e.textContent = s; if (f) { e.append(" "); e.appendChild(f); } };
    for (const [base, g] of groups) {
      const paths = [...g.keys()];
      if (paths.length < 2) { for (const es of g.values()) for (const e of es) if (faceText(e) !== base) put(e, base); continue; }
      const extra = new Map(paths.map(p => [p, ""]));
      const days = paths.map(dayOfPath);
      if (new Set(days).size > 1) paths.forEach((p, k) => { if (days[k] && !base.includes(days[k])) extra.set(p, " " + days[k]); });
      // what still reads the same: the folder said in words, as many folders up as tells them apart
      const still = ps => { const seen = new Map(); for (const p of ps) { const f = base + extra.get(p); seen.set(f, (seen.get(f) || 0) + 1); } return ps.filter(p => seen.get(base + extra.get(p)) > 1); };
      let left = still(paths);
      for (let up = 1; left.length && up <= 4; up++) {
        const where = p => p.split("/").slice(0, -1).slice(-up).map(slugWords).join(", ");
        const ws = left.map(where), distinct = new Set(ws).size;
        // a folder they share tells nothing apart: it is said only when it differs
        if (distinct === ws.length || (up === 4 && distinct > 1)) { left.forEach((p, k) => { if (ws[k]) extra.set(p, extra.get(p) + ` (in ${ws[k]})`); }); break; }
      }
      left = still(paths);
      for (const p of left) { const x = (/\.([a-z0-9]+)$/i.exec(p) || [])[1] || ""; extra.set(p, extra.get(p) + ` (${KIND_WORDS_OF[x.toLowerCase()] ? "the " + KIND_WORDS_OF[x.toLowerCase()] : leafOf(p)})`); }
      left = still(paths);
      for (const p of left) extra.set(p, extra.get(p) + ` (${leafOf(p)})`);
      for (const [p, es] of g) for (const e of es) { const want = base + extra.get(p); if (faceText(e) !== want) put(e, want); }
    }
  }
  function fileLink(l) {
    const wl = /^\[\[(.+)\]\]$/.exec(l), target = wl ? wl[1].split("|")[0] : l;
    const named = !!(wl && wl[1].includes("|"));
    const label = named ? wl[1].split("|").pop() : plainName(target);
    if (isRoute(target)) return routeHTML(target, named ? esc(label) : "");              // 0.89.0: a page of the app navigates
    if (/^https?:\/\//i.test(String(target).trim())) return `<a class="outlink" href="${esc(String(target).trim())}" target="_blank" rel="noopener" title="${esc(target)}">${esc(named ? label : String(target).replace(/^https?:\/\//i, "").split("/")[0])}</a>`;
    // A link with a "#" on a .md is a SECTION ASK (2026-09-09): it names the portion of the document that needs the owner.
    // Until 0.53.0 it was a real <a> to the Reader, so the same-looking link left the page on one item and opened
    // beside it on the next (2026-09-29: links in the projects area should open in the side viewer, not leave for the
    // md page). Now every document link opens in the drawer, and the
    // drawer scrolls to the section (data-frag, read by the shared jump in drawerOpen / the pending-frag hook).
    const hash = target.indexOf("#");
    if (hash > 0 && isDoc(target.slice(0, hash))) {
      // 0.128.4: the document by its name; the section is where the press lands, never an anchor written on the face
      const path = target.slice(0, hash), frag = target.slice(hash + 1);
      const face = named ? label : plainName(path);
      return `<span class="filelink" data-open="${esc(path)}" data-frag="${esc(frag)}"${named ? "" : ` data-face="${esc(path)}" data-title-of="${esc(path)}"`} title="opens beside the page, at that section">${esc(face)}</span>`;
    }
    // 0.89.0: the face is the file's name until the file's own title arrives (titleFill), unless the link names itself;
    // 0.128.4: never the path; 0.128.9: any file the server can name (a page, a call's transcript), not a document only,
    // and data-face, so two files that read the same are told apart (faceDedupe)
    const nameIt = !named && faceable(target);
    return `<span class="filelink" data-open="${esc(target)}"${nameIt ? ` data-face="${esc(target)}" data-title-of="${esc(target)}"` : ""} title="opens beside the page">${esc(label)}</span>`;
  }

  // ---- the shared read drawer (0.53.0, 2026-09-29) ----
  // One rule: a document link opens in the drawer on every page, scrolled to its section when the link names one;
  // "open in Reader" is the button inside the drawer for the full page. Since 0.54.1 (T-0152) the pages that keep a
  // global openFile (projects, people, today and the rest) only delegate to drawerOpen below, passing the section, and
  // their own click handlers still own their close button; this file records the section and jumps once the drawer
  // has painted. A page with no openFile of its own (the Reader, the Files page, home, the call screen) gets this
  // drawer straight from the capture handler, created on first use.
  let PENDING_FRAG = "";
  const fragKey = s => String(s ?? "").toLowerCase().replace(/[^a-z0-9]/g, "");
  function drawerJump(frag, tries) {
    const d = document.getElementById("drawer"); if (!frag) return;
    const want = fragKey(String(frag).split("~")[0]);   // 0.127.7: an item or passage link ("section~...") jumps to its section
    const h = d && !d.hidden ? [...d.querySelectorAll("h1,h2,h3,h4,h5,h6")].find(x => x.id === frag || fragKey(x.textContent) === want) : null;
    if (h) { h.scrollIntoView({ block: "start" }); h.classList.add("jumped"); setTimeout(() => h.classList.remove("jumped"), 2500); PENDING_FRAG = ""; return; }
    if ((tries || 0) < 30) setTimeout(() => drawerJump(frag, (tries || 0) + 1), 100);
  }
  function drawerEl() {
    let d = document.getElementById("drawer");
    if (!d) { d = document.createElement("aside"); d.className = "drawer auto"; d.id = "drawer"; d.hidden = true; document.body.appendChild(d); }
    // 0.128.7: a page's own panel inside a part of the page that is hidden (the Forge's, inside the drawing, while the
    // picker shows) opens into nothing; it moves to the page's foot and stands on its own, as a panel made here does
    // (the measuring pass, 11/17: "What this page is for" on the Forge's picker opened nothing)
    else if (d.parentElement && d.parentElement !== document.body && d.parentElement.closest("[hidden]")) { document.body.appendChild(d); d.classList.add("auto"); }
    drawerWire(d);   // 0.128.1: a panel made here on first use gets its drag edge and the Done tab's docking too
    const hd = document.querySelector("body > header, header.top, header");   // below the page header, not over it
    if (d.classList.contains("auto") && hd) d.style.top = Math.max(0, Math.round(hd.getBoundingClientRect().bottom)) + "px";
    return d;
  }
  // 0.54.1 (T-0152): this is the ONLY drawer body. The twelve pages that carried their own openFile (projects, people,
  // today, chat, the canvases and the rest) hand it here in one line, so a document reads the same beside every page:
  // "reading…" while it loads, a JSON file pretty-printed, the error when there is one, the touched date, "open in
  // Reader" carrying the section, and `edit` where GET /api/file says the file is editable (PUT /api/file with the
  // status line, then the page's own load() when it defines one, then the file reopened). The prep/card folds people.html
  // used to apply in here are gone: the drawer shows a document the way the Reader does, a flowing page.
  const pageId = () => (document.querySelector("nav.panels") || { dataset: {} }).dataset.page || "";
  // ---- the panel's way back is ONE arrow at its top left (0.128.1, 2026-11-16, brain-viewer T-0494) ----
  // Until 0.128.0 the panel carried two backs: a "‹ back to <page>" press floated to its top right (2026-10-05: the one
  // thing that stays put while the document scrolls; 0.70.0: named for where it goes) and, once a link inside the panel
  // had been followed, a second back link. Now one sticky arrow sits at the top left of every
  // screen: it goes to the document before when a link inside the panel was followed (#drawerBack), and otherwise closes
  // the panel back to the page (#closeDrawer, the id every page's own close handler already listens for). Where it goes
  // is its name (aria-label and the pointer's title), in the words every sub-view's back line uses.
  const ARROW_SVG = `<svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true" focusable="false"><path d="M16.5 10H4M9 4.5 3.5 10 9 15.5" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
  const drawerArrow = (id, words, more) => `<button class="btn darrow" id="${esc(id)}" type="button" aria-label="${esc(words)}" title="${esc(words)}${more ? " · " + esc(more) : ""}">${ARROW_SVG}</button>`;
  // 0.128.5 (the Replies review, principle 7: no path in front of him): the panel is headed by the file's title, or its name in
  // words until the title arrives, the way every file link reads since 0.128.4; the path stays on the head as data-path
  // for whatever reads the page, never on its face or under the pointer
  // 0.128.6: that name is one piece, BV.drawer.name(path, opts), so a page that draws its own panel head (People, the Forge,
  // Battery) heads it the same way; {title: false} where the path is not a brain file (Battery's mailbox), so no title is asked for
  const drawerName = (path, opts = {}) => { const p = String(path || ""), doc = opts.title !== false && faceable(p.split("#")[0]);   // 0.128.9: any file the server names
    return `<span class="dname" data-path="${esc(p)}"${doc ? ` data-title-of="${esc(p)}"` : ""}>${esc(plainName(p))}</span>`; };
  const drawerHead = (path, extra) => `${drawerBackHTML(`back to ${pageWord()}`)}<div class="dh">${drawerName(path)}${extra || ""}</div>`;
  // ---- the drawer's own way back (0.127.4, 2026-11-16) ----
  // The owner's 11/13 recording: a guide page open beside a question, its link to the next guide page pressed, and the
  // whole page left for the Reader. A link inside the drawer's document now opens in the drawer (a Reader link, a file
  // link, a wikilink), and the document it replaced goes on a short trail, so the arrow returns to it. The trail lives
  // while the drawer stays open; a file opened from the page itself starts it again.
  let DRAWER_TRAIL = [], DRAWER_AT = null, DRAWER_STEP = "", DRAWER_STEP_T = 0;
  const drawerBackHTML = closeWords => {
    const prev = DRAWER_TRAIL[DRAWER_TRAIL.length - 1];
    if (!prev) return drawerArrow("closeDrawer", closeWords, "close the file and stay on this page");
    const file = plainName(prev.path);   // 0.128.5: its name in words, never the file name
    const name = prev.title ? (prev.title.length > 44 ? prev.title.slice(0, 42).replace(/\s+\S*$/, "") + "…" : prev.title) : file;   // by its title, its name in words only when it has none
    return drawerArrow("drawerBack", `back to ${name}`, "the document shown before this one, here in the side panel");
  };
  // the next open is a step inside the drawer: the document now shown goes on the trail (a page's own openFile may open
  // a moment later, so the mark holds for a short while and no longer)
  function drawerStepIn() { DRAWER_STEP = "push"; clearTimeout(DRAWER_STEP_T); DRAWER_STEP_T = setTimeout(() => { if (DRAWER_STEP === "push") DRAWER_STEP = ""; }, 1500); }
  function drawerTrail(path, frag, wasShut) {
    const step = DRAWER_STEP; DRAWER_STEP = "";
    if (step === "push" && DRAWER_AT && !wasShut && DRAWER_AT.path !== path) {
      const h = document.querySelector("#drawer h1, #drawer h2") || document.querySelector("#drawer .dh .dname");   // the document still shown: its title (or the head's name) names the back press
      DRAWER_TRAIL.push({ path: DRAWER_AT.path, frag: DRAWER_AT.frag, title: h ? String(h.textContent || "").trim() : "" });
    }
    else if (step !== "back" && (wasShut || !DRAWER_AT || DRAWER_AT.path !== path)) DRAWER_TRAIL = [];
    DRAWER_AT = { path, frag };
  }
  function drawerBack() {
    const prev = DRAWER_TRAIL.pop(); if (!prev) return;
    DRAWER_STEP = "back"; drawerOpen(prev.path, prev.frag);
  }
  // a Reader link (/reader?path=<a brain file>#section) read as the file and its section; anything else is null
  function readerTarget(href) {
    let u; try { u = new URL(href, location.href); } catch (e) { return null; }
    if (u.origin !== location.origin || u.pathname !== "/reader") return null;
    const p = (u.searchParams.get("path") || "").trim(); if (!p) return null;
    let f = u.hash.slice(1); try { f = decodeURIComponent(f); } catch (e) {}
    return { path: p, frag: f };
  }
  const pageWord = () => { const id = pageId(); for (const g of NAV) for (const i of g.items) if (i.key === id) return i.label; return id || "the page"; };
  let DRAWER_SEQ = 0;   // a newer open (or the edit box) wins over a read still in flight
  // ---- a linked file opens as itself (0.101.0, 2026-10-30) ----
  // The owner pressed a link to a comparison page on a Today card and read its source code here: everything that was
  // not a document, a JSON or a picture was drawn as text. Now the drawer reads as text only what is text
  // (DRAWER_TEXT); anything else asks GET /api/file/view what it is (part_fileview.py): a web page or a PDF is framed
  // from /raw/ in a wider drawer with "open in a new tab", a Word file is its words, a spreadsheet its sheets as tables,
  // a slide deck its slides' words, a folder its files, a kind the viewer cannot draw says so with its download, and a
  // file that is not on this computer says so with the files it may have become. A CSV is drawn as a table.
  const DRAWER_TEXT = /\.(md|json|txt|py|js|mjs|css|csv)$/i;
  const rawHref = p => "/raw/" + String(p).split("/").map(encodeURIComponent).join("/");
  const dlHTML = p => `<a class="btn" href="/api/file-raw?path=${encodeURIComponent(p)}" download title="save the file itself to this computer">download</a>`;
  const sizeWords = n => n >= 1048576 ? (n / 1048576).toFixed(1) + " MB" : n >= 1024 ? Math.round(n / 1024) + " KB" : (n || 0) + " bytes";
  // a CSV's cells: quoted fields, doubled quotes and a line break inside quotes kept
  function csvRows(text) {
    const rows = []; let row = [], cell = "", q = false; const t = String(text || "");
    for (let i = 0; i < t.length; i++) {
      const c = t[i];
      if (q) { if (c === '"') { if (t[i + 1] === '"') { cell += '"'; i++; } else q = false; } else cell += c; }
      else if (c === '"') q = true;
      else if (c === ",") { row.push(cell); cell = ""; }
      else if (c === "\n" || c === "\r") { if (c === "\r" && t[i + 1] === "\n") i++; row.push(cell); rows.push(row); row = []; cell = ""; }
      else cell += c;
    }
    if (cell || row.length) { row.push(cell); rows.push(row); }
    return rows;
  }
  const DRAWER_ROWS = 500;   // a CSV's rows drawn; the rest are counted
  function tableHTML(rows, head) {
    if (!rows.length) return `<div class="empty">no rows</div>`;
    const tr = (r, tag) => `<tr>${r.map(c => `<${tag}>${esc(c)}</${tag}>`).join("")}</tr>`;
    const [h, ...b] = head ? rows : [null, ...rows];
    return `<div class="dtable"><table>${h ? `<thead>${tr(h, "th")}</thead>` : ""}<tbody>${b.map(r => tr(r, "td")).join("")}</tbody></table></div>`;
  }
  // a link whose file is not here: said plainly, with the files of the same name elsewhere or the same name dated otherwise
  function goneHTML(near) {
    const why = mode().propose || pageId() === "requests"
      ? "This copy holds only what was shared with you, so a private file, or one a request would create, is not in it."
      : "It may have been moved or renamed, or made on another computer and not brought here.";
    const list = (near || []).length ? `<div class="dnear"><div class="meta">It may be one of these now:</div><ul class="dlist">${near.map(p =>
      `<li><span class="filelink" data-open="${esc(p)}" title="${esc(p)}">${esc(p)}</span></li>`).join("")}</ul></div>` : "";
    return `<div class="dgone"><strong>This file is not on this computer.</strong><div class="meta">${why}</div>${list}</div>`;
  }
  // a framed page or PDF fills the drawer's height under its bar, and again when the window changes size
  function frameFit() {
    const d = document.getElementById("drawer"), f = d && !d.hidden ? d.querySelector(".dframe") : null; if (!f) return;
    f.style.height = Math.max(320, d.clientHeight - f.offsetTop - 22) + "px";
  }
  if (typeof window !== "undefined") window.addEventListener("resize", frameFit);
  async function drawerView(path, frag, seq, paint, fail) {
    const d = drawerEl(), at = path.replace(/\/+$/, "");
    let r, j;
    try { r = await fetch(`/api/file/view?path=${encodeURIComponent(at)}`); j = await r.json(); }
    catch (e) { fail(`could not read ${esc(path)}: ${esc(e.message)}`); return; }
    if (seq !== DRAWER_SEQ) return;
    if (j.kind === "missing") { paint(drawerHead(at) + goneHTML(j.near)); return; }
    if (!r.ok) { fail(esc(j.error || `the server answered ${r.status}`)); return; }
    const touched = j.mtime ? `<span class="meta" title="${esc(String(j.mtime).slice(0, 10))}">changed ${esc(String(j.mtime).slice(0, 10).replace(/^\d{4}-0?(\d{1,2})-0?(\d{1,2})$/, "$1/$2"))}</span>` : "";   // 0.138.0: its day as 10/28
    const newTab = what => `<a class="btn" href="${rawHref(at)}" target="_blank" rel="noopener" title="the ${what} in a browser tab of its own">open in a new tab</a>`;
    const source = j.source ? `<span class="btn filelink" data-open="${esc(j.source)}" title="${esc(j.source)}">the .md it was made from</span>` : "";
    const wide = on => d.classList.toggle("wide", !!on);
    let head = "", body = "";
    if (j.kind === "folder") {
      const files = (j.files || []).map(f => `<li><span class="filelink" data-open="${esc(f.path)}" title="${esc(f.path)}">${esc(f.name)}</span> <span class="meta">${esc(String(f.modified || "").slice(0, 10))}</span></li>`);
      const subs = (j.folders || []).map(s => `<li><span class="filelink" data-open="${esc(at + "/" + s + "/")}" title="${esc(at + "/" + s)}">${esc(s)}/</span></li>`);
      const more = j.count > (j.files || []).length ? `, the newest ${(j.files || []).length} shown` : "";
      head = `<a class="btn" href="/files?folder=${encodeURIComponent(at)}" title="this folder on the Files page, every column sorting">open on the Files page</a>`;
      body = `<div class="dnote">A folder: ${subs.length ? subs.length + " folder" + (subs.length === 1 ? "" : "s") + " and " : ""}${j.count} file${j.count === 1 ? "" : "s"}${more}, newest first.</div><ul class="dlist">${subs.join("")}${files.join("")}</ul>`;
    } else if (j.kind === "page" || j.kind === "pdf") {
      wide(true);
      head = newTab(j.kind === "page" ? "page" : "PDF") + (j.kind === "page" ? `<a class="btn" href="/preview?path=${encodeURIComponent(at)}" title="the page at desktop, tablet and phone widths">at other widths</a>` : dlHTML(at)) + touched;
      body = `<iframe class="dframe" src="${rawHref(at)}" title="${esc(plainName(at))}"></iframe>`;
    } else if (j.kind === "video") {
      head = newTab("video") + dlHTML(at) + touched;
      body = `<video class="dvideo" controls preload="metadata" src="${rawHref(at)}"></video>`;
    } else if (j.kind === "docx") {
      head = source + dlHTML(at) + touched;
      body = `<div class="dnote">The words of this Word file; its layout is in the download.</div><article class="md">${md(j.text || "")}</article>`;
    } else if (j.kind === "xlsx") {
      wide(true);
      head = source + dlHTML(at) + touched;
      body = (j.sheets || []).map(s => {
        const cut = s.rowsTotal > s.rows.length || s.colsTotal > (s.rows[0] || []).length
          ? ` <span class="meta">the first ${s.rows.length} of ${s.rowsTotal} rows${s.colsTotal > (s.rows[0] || []).length ? ` and ${(s.rows[0] || []).length} of ${s.colsTotal} columns` : ""}</span>` : "";
        return `<h3>${esc(s.name)}${cut}</h3>${tableHTML(s.rows, false)}`;
      }).join("") || `<div class="empty">no sheets in this workbook</div>`;
      body = `<div class="dnote">The cells of this spreadsheet; its formulas and formatting are in the download.</div>` + body;
    } else if (j.kind === "pptx") {
      head = source + dlHTML(at) + touched;
      body = `<div class="dnote">The words of this slide deck, slide by slide; its pictures and layout are in the download.</div><ol class="dslides">${(j.slides || []).map(s => `<li>${s.map(p => `<p>${esc(p)}</p>`).join("") || `<p class="meta">no words on this slide</p>`}</li>`).join("")}</ol>`
        + (j.slidesTotal > (j.slides || []).length ? `<div class="meta">the first ${(j.slides || []).length} of ${j.slidesTotal} slides</div>` : "");
    } else {
      head = dlHTML(at) + touched;
      body = `<div class="dgone"><strong>${j.why ? esc(j.why[0].toUpperCase() + j.why.slice(1)) + "." : `A .${esc(j.ext || "file")} file can't be shown in the viewer.`}</strong><div class="meta">${sizeWords(j.size)}; the download opens it in the program it belongs to.</div></div>`;
    }
    if (!paint(drawerHead(at + (j.kind === "folder" ? "/" : ""), head) + body)) return;
    d.scrollTop = 0;
    if (j.kind === "docx" && pageId() !== "glossary") glScan(d);
    frameFit();   // reading the frame's place lays the drawer out now; no wait for a paint, which a background tab never gives
  }
  // 0.127.8 (the owner's 11/16 ask, the Reader's home): a document opened in the side panel or the Reader goes to the head
  // of the home's Continue reading, in this browser (bv.reader.recent, with the section) and, once per open, in the brain's
  // own list (POST /api/readerhome/seen, part_readerhome.py; a team copy keeps the browser's list only). reader-home.js
  // draws the list and keeps the section last looked at in the browser's entry.
  const READ_SEEN_KEY = "bv.reader.recent";
  function readSeen(path, frag, title) {
    const at = new Date().toISOString(), sec = String(frag || ""), row = { path, section: sec, sectionTitle: title || "", at };
    try { const a = JSON.parse(localStorage.getItem(READ_SEEN_KEY) || "[]"); const keep = (Array.isArray(a) ? a : []).filter(x => x && x.path && x.path !== path);
          localStorage.setItem(READ_SEEN_KEY, JSON.stringify([row].concat(keep).slice(0, 20))); } catch (e) {}
    try { fetch("/api/readerhome/seen", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path, section: sec, sectionTitle: title || "" }) }).catch(() => {}); } catch (e) {}
  }
  readSeen.KEY = READ_SEEN_KEY;
  async function drawerOpen(path, frag) {
    const d = drawerEl(), seq = ++DRAWER_SEQ, wasShut = d.hidden; d.hidden = false; d.classList.remove("wide");
    path = String(path ?? "").trim(); frag = frag || "";
    drawerTrail(path, frag, wasShut);
    const paint = html => { if (seq === DRAWER_SEQ) d.innerHTML = html; return seq === DRAWER_SEQ; };
    const fail = html => paint(drawerHead(path) + `<div class="empty">${html}</div>`);
    paint(drawerHead(path) + `<div class="empty">reading…</div>`);
    if (!path) { fail("no file named"); return; }
    if (!path.includes("/")) {
      let j; try { j = await (await fetch(`/api/resolve?name=${encodeURIComponent(path)}`)).json(); } catch (e) { j = { error: `could not resolve ${path}: ${e.message}` }; }
      if (seq !== DRAWER_SEQ) return;
      if (j.path) path = j.path;
      else { fail(esc(j.error || "could not resolve " + path) + (j.candidates ? "<br>" + j.candidates.map(esc).join("<br>") : "")); return; }
    }
    // 0.141.0: a person's card reads in its side view, with its press to the full card; a link into one of its sections, a
    // brain without the shared drawing, or a read that fails draws the file as a document, as before
    const pm = /^people\/([a-z0-9]+(?:-[a-z0-9]+)*)\.md$/.exec(path);
    if (pm && !frag && pm[1] !== "readme" && await drawerPerson(pm[1], path, seq, paint, d)) return;
    if (/\.canvas$/i.test(path)) { d.hidden = true; location.href = mapHref(path, "read"); return; }   // 0.66.0: the Forge in its read mode, where the canvas viewer folded
    if (isImage(path)) { d.hidden = true; lightbox(path); return; }
    if (!DRAWER_TEXT.test(path)) return drawerView(path, frag, seq, paint, fail);   // 0.101.0: a page, a PDF, an Office file, a folder, anything else
    let r, j;
    try { r = await fetch(`/api/file?path=${encodeURIComponent(path)}`); j = await r.json(); }
    catch (e) { fail(`could not read ${esc(path)}: ${esc(e.message)}`); return; }
    if (seq !== DRAWER_SEQ) return;
    if (r.status === 404) return drawerView(path, frag, seq, paint, fail);   // not on this computer: said so, with what it may have become
    if (j.error || !r.ok) { fail(esc(j.error || `the server answered ${r.status}`)); return; }
    let body;
    if (/\.json$/i.test(path)) { let t = j.text; try { t = JSON.stringify(JSON.parse(j.text), null, 1); } catch (e) {} body = `<pre>${esc(t)}</pre>`; }
    else if (isDoc(path)) body = `<article class="md">${md(j.text, { base: path.split("/").slice(0, -1).join("/") })}</article>`;
    else if (/\.csv$/i.test(path)) {
      const rows = csvRows(j.text), shown = rows.slice(0, DRAWER_ROWS + 1);
      body = (rows.length > shown.length ? `<div class="dnote">the first ${DRAWER_ROWS} of ${rows.length - 1} rows</div>` : "") + tableHTML(shown, true);
      d.classList.add("wide");
    }
    else body = `<pre>${esc(j.text)}</pre>`;
    const full = isDoc(path) ? `<a class="btn" href="${readerHref(path, frag)}" title="the full page in the Reader${frag ? ", at this section" : ""}">open in Reader</a>` : "";
    const edit = j.editable ? `<button class="btn" id="editBtn" type="button" title="change this file here; the save is written and logged">edit</button>` : "";
    const touched = j.mtime ? `<span class="meta" title="${esc(String(j.mtime).slice(0, 10))}">changed ${esc(String(j.mtime).slice(0, 10).replace(/^\d{4}-0?(\d{1,2})-0?(\d{1,2})$/, "$1/$2"))}</span>` : "";   // 0.138.0: its day as 10/28
    paint(drawerHead(path, full + edit + touched + `<span class="status-line" id="saveStatus" style="margin:0"></span>`) + body);
    d.scrollTop = 0;
    const eb = d.querySelector("#editBtn"); if (eb) eb.addEventListener("click", () => drawerEdit(path, frag, j.text));
    if (pageId() !== "glossary") glScan(d);   // the glossary page marks its own terms and never its drawer
    if (isDoc(path)) readSeen(path, frag);   // 0.127.8: the Reader home's Continue reading
    if (frag) drawerJump(frag);
    if (isDoc(path)) psgPanel(d, path, frag);   // 0.127.7: the passages marked in it, and the words you select take a note
    if (/^deliverables\/call-prep\/[^/]+\.md$/.test(path)) personMark(d.querySelector("article.md"), prepScope(j.text));   // 0.141.0
  }
  // 0.141.0: the person card in the side panel, drawn from the card's side view (GET /api/person?layout=side) by the
  // shared drawing of a card (item-draw.js, read once the first time a page needs it) -> whether it drew the card
  let ITEM_DRAW_READ = null;
  const needItemDraw = () => (window.BV && window.BV.item && window.BV.item.person) ? Promise.resolve(true)
    : (ITEM_DRAW_READ || (ITEM_DRAW_READ = new Promise(res => { const s = document.createElement("script"); s.src = "/static/item-draw.js";
        s.onload = () => res(!!(window.BV && window.BV.item && window.BV.item.person)); s.onerror = () => res(false); document.head.appendChild(s); })));
  async function drawerPerson(slug, path, seq, paint, d) {
    let j;
    // the name and the blip at once, from the people list the page has read, while the card itself is read (a long card,
    // a full one, takes the server a few seconds)
    const quick = PEOPLE_INFO.get(slug);
    if (quick) paint(`${drawerBackHTML(`back to ${pageWord()}`)}<div class="dh pside-dh"></div><div class="pside"><h2 class="pname">${esc(chipName(quick.name))}</h2>`
      + (quick.blip ? `<p class="pblip">${esc(quick.blip)}</p>` : "") + `<p class="meta">reading the card…</p></div>`);
    try { const r = await fetch(`/api/person?slug=${encodeURIComponent(slug)}&layout=side`); if (!r.ok) return false; j = await r.json(); }
    catch (e) { return false; }
    if (seq !== DRAWER_SEQ) return true;
    if (!j || j.error || j.drawing === "hand" || !Array.isArray(j.layout) || !j.layout.length) return false;
    if (!(await needItemDraw())) return false;
    await peopleCards();
    if (seq !== DRAWER_SEQ) return true;
    const P = window.BV.item.person(j, { nameOf: s => cardName(s) });
    const open = `<a class="btn" href="${readerHref(path, "")}" title="the card as a document in the Reader">open in Reader</a>`;
    // the card's own name heads it, so the panel's head carries only the way back and the Reader press
    if (!paint(`${drawerBackHTML(`back to ${pageWord()}`)}<div class="dh pside-dh">${open}</div>` + `<div class="pside">${itemDraw.draw(j.layout, P.blocks, null, "")}</div>`)) return true;
    d.scrollTop = 0;
    try { P.wire(d); } catch (e) { /* the older history press only */ }
    return true;
  }
  // 0.128.9 (the second look at the starter page, principle 4: its files opened in a panel of its own): a file a page reads
  // from somewhere else than the brain (the starter page's kit and shell) opens in this same side panel, headed by its name,
  // with the one arrow back; BV.drawer.show(face, bodyHTML, extraHTML) -> the panel
  function drawerShow(face, bodyHTML, extra) {
    const d = drawerEl(); ++DRAWER_SEQ; d.hidden = false; d.classList.remove("wide");
    DRAWER_TRAIL = []; DRAWER_AT = null;
    d.innerHTML = `${drawerBackHTML(`back to ${pageWord()}`)}<div class="dh"><span class="dname">${esc(face)}</span>${extra || ""}</div>${bodyHTML || ""}`;
    d.scrollTop = 0;
    return d;
  }
  // the edit box: the file's text, save and cancel; the PUT is the one people.html used (GET /api/file's `editable` decides)
  function drawerEdit(path, frag, text) {
    const d = drawerEl(); DRAWER_SEQ++; d.hidden = false;
    d.innerHTML = drawerHead(path, `<button class="btn primary" id="saveBtn" type="button">save</button><button class="btn" id="cancelBtn" type="button">cancel</button><span class="status-line" id="saveStatus" style="margin:0"></span>`)
      + `<textarea class="edit" id="editor" spellcheck="false"></textarea>`;
    const ta = d.querySelector("#editor"); ta.value = text ?? ""; d.scrollTop = 0;
    d.querySelector("#cancelBtn").addEventListener("click", () => drawerOpen(path, frag));
    d.querySelector("#saveBtn").addEventListener("click", async ev => {
      const btn = ev.currentTarget, out = d.querySelector("#saveStatus"); btn.disabled = true; out.textContent = "saving…";
      try {
        const res = await fetch(`/api/file?path=${encodeURIComponent(path)}`, { method: "PUT", headers: { "Content-Type": "text/plain; charset=utf-8" }, body: ta.value });
        const jj = await res.json().catch(() => ({}));
        if (!res.ok) out.textContent = "refused: " + (jj.error || res.status);
        else if (jj.proposed) out.textContent = proposedText(jj);
        else {
          out.textContent = `saved · ${jj.bytes} bytes · ${jj.log}`;
          // the page re-reads what the file feeds (people: its cards and preps), then the file reopens as saved
          if (typeof window.load === "function") { try { await window.load(); } catch (e) {} }
          setTimeout(() => drawerOpen(path, frag), 700);
        }
      } catch (err) { out.textContent = "could not save: " + err.message; }
      btn.disabled = false;
    });
  }
  document.addEventListener("click", e => {
    const own = typeof window.openFile === "function";
    const close = e.target.closest("#closeDrawer");
    if (close && !own) { const d = document.getElementById("drawer"); if (d) d.hidden = true; return; }
    if (e.target.closest("#drawerBack")) { e.preventDefault(); e.stopPropagation(); drawerBack(); return; }
    const o = e.target.closest(".filelink[data-open]");
    const w = !o && e.target.closest("a.wikilink");
    if (!o && !w) {
      // 0.127.4: a Reader link inside the drawer's document opens in the drawer; a modified press still opens a new tab
      const rl = e.target.closest("#drawer article.md a[href]"), t = rl && readerTarget(rl.getAttribute("href"));
      if (!t || e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return;
      e.preventDefault(); e.stopPropagation(); drawerStepIn(); drawerOpen(t.path, t.frag); return;
    }
    if (e.target.closest("#drawer")) drawerStepIn();   // a file or wikilink inside the drawer is a step the back press returns from
    const frag = o ? (o.dataset.frag || "") : ((w.dataset.wikilink || "").split("#")[1] || "");
    if (own) { PENDING_FRAG = frag; if (frag) drawerJump(frag, 1); return; }   // the page's own openFile paints the drawer; this only jumps
    // no openFile on this page: the drawer takes the link, and the page's own bubble handler (the Reader's wikilink
    // navigation) does not run on top of it
    if (w) { const t = (w.dataset.wikilink || "").split("#")[0].trim(); if (!t) return; if (/\.canvas$/i.test(t)) return; e.preventDefault(); e.stopPropagation(); drawerOpen(t.endsWith(".md") || /\.[a-z0-9]+$/i.test(t) ? t : t + ".md", frag); return; }
    e.preventDefault(); e.stopPropagation(); drawerOpen(o.dataset.open, frag);
  }, true);
  // ---- the ledger id, one gesture off the reading line (2026-09-18) ----
  // 2026-09-18: a raw id like T-0087 in the reading line distracts the reader and belongs out of
  // the way. So a row reads its words, its project, its age and its links, and the id sits in the
  // corner behind three faint dots: hover it, or press it on a touch screen, and the id and the ledger it lives on
  // open beside it. The id is still IN the DOM -- `data-id` on that corner, the ledger as `data-path` -- so anything
  // that reads the page still has it, and no API payload changed.
  const idTag = (id, path) => !id ? "" : `<span class="idtag" data-id="${esc(id)}"${path ? ` data-path="${esc(path)}"` : ""} tabindex="0" role="button" aria-label="the ledger id for this item" title="its ledger id"><span class="dots" aria-hidden="true">⋮</span><span class="idpop"><code>${esc(id)}</code>${path ? `<span class="p filelink" data-open="${esc(path)}" title="${esc(path)} — open it">${esc(path)}</span>` : ""}</span></span>`;
  const idTagOf = e => (e && e.target && e.target.closest) ? e.target.closest(".idtag") : null;
  document.addEventListener("click", e => {
    const t = idTagOf(e);
    for (const el of document.querySelectorAll(".idtag.on")) if (el !== t) el.classList.remove("on");
    if (t && !e.target.closest(".idpop")) t.classList.toggle("on");   // a press inside the popover is a link, not a toggle
  });
  document.addEventListener("keydown", e => {
    const t = idTagOf(e);
    if (t && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); t.classList.toggle("on"); return; }
    if (e.key === "Escape") for (const el of document.querySelectorAll(".idtag.on")) el.classList.remove("on");
  });

  // ---- a ledger code inside ledger text reads as the thing it names (2026-09-21, viewer Q-0028) ----
  // The owner asked that a code like T-0202 written in ledger text link to the task itself, or at least show a name,
  // because a person does not recognize the numbers and reading them is tiring.
  // The decision: every T-#### / Q-#### written into an item's own words renders as a LINK to that item on Projects,
  // and its face is the item's first six words. The code itself lives in the title attribute, where it is there when the
  // reader wants it and out of the reading line otherwise -- the same rule the corner id tag follows. Nothing is
  // written back to any ledger file; this is a reading rule and it lives here so the four pages cannot disagree.
  const REF_RE = /\b([TQ]-\d{4})\b/g;
  const LEDGER = new Map();          // "<project>/<id>" -> { id, project, kind, text }
  function learnLedger(data) {
    let n = 0;
    if (data && data.defaultProject) DEFAULT_PJ = data.defaultProject;
    for (const p of (data && data.projects) || []) {
      if (!p.exists) continue;
      for (const g of p.groups || []) for (const i of g.items || []) {
        LEDGER.set(p.id + "/" + i.id, { id: i.id, project: p.id, projectName: p.name || p.id, kind: i.kind, text: i.text || "",
          state: i.state || "", note: i.note || "", due: i.due || "", done: i.done || "", answer: i.answer || "",
          to: i.to || "", owner: i.owner || "" }); n++;   // 0.142.0: whom it asks, so two chips with the same words are told apart
      }
    }
    if (n) repaintRefs();
    return n;
  }
  // ids run from 0001 on EVERY ledger (T-0107), so the item's OWN project is asked first; a code from another ledger
  // resolves only when exactly one loaded ledger carries it, because guessing here links the reader to the wrong item.
  // 0.137.0, the fourth look: a code written with no list (on a person's card, in a prep) that two lists share reads on the
  // brain's default list, the one the lists name (the call page already passed it)
  let DEFAULT_PJ = "";
  function findRef(id, project) {
    if (project && LEDGER.has(project + "/" + id)) return LEDGER.get(project + "/" + id);
    const hits = [];
    for (const v of LEDGER.values()) if (v.id === id) hits.push(v);
    if (hits.length === 1) return hits[0];
    return !project && DEFAULT_PJ && LEDGER.has(DEFAULT_PJ + "/" + id) ? LEDGER.get(DEFAULT_PJ + "/" + id) : null;
  }
  // 0.55.0 (asked 2026-09-21, again 2026-10-02): a reference is a CHIP, visibly not prose -- the kind word, then the
  // item's first words trimmed to about 40 characters, the full text in the tooltip -- and a press opens a PREVIEW card
  // beside it instead of navigating. On 9/21 the linked chips looked poor when pressed, and on
  // 10/02 the jump to another question page was confusing, with no sign of where it went or why. The
  // preview names the kind, its ledger, the id, the state, the full text, the note and the due date, with one small
  // "open in its ledger" link that goes where the old link went. One preview at a time; Escape, a press outside, or a
  // second press on the chip closes it. An unresolved code stays a plain span with the code.
  // 0.137.0 (the 11/26 look at a thread: a chip read "Undo the wrong contact merge the", cut mid-phrase at 40 characters):
  // an item's words on its chip end where a phrase ends: a clause's end within 64 characters when there is one, else the
  // last whole word, then never a short tail after a joining word ("of the Ana") or the joining word itself
  const REF_JOIN = new Set(["the", "a", "an", "of", "to", "and", "or", "for", "in", "on", "at", "by", "with", "from", "as", "is", "its", "that", "this", "into", "than", "then", "but", "so"]);
  function refFace(text) {
    const t = String(text || "").replace(/\s+/g, " ").trim();
    if (t.length <= 64) return t;
    const head = t.slice(0, 64);
    let cut = -1;
    for (const re of [/[:;—–]\s|\.\s/g, /,\s/g, /\s\(/g]) {
      let m; while ((m = re.exec(head))) if (m.index >= 24) cut = Math.max(cut, m.index);
      if (cut > 0) break;
    }
    const sp = head.lastIndexOf(" ");
    let words = (cut > 0 ? head.slice(0, cut) : head.slice(0, sp > 24 ? sp : 64)).trim().split(" ");
    const joining = w => REF_JOIN.has(String(w).toLowerCase().replace(/[^a-z]/g, ""));
    if (cut < 0) {
      let j = -1; words.forEach((w, k) => { if (k >= 4 && joining(w)) j = k; });
      if (j > 0 && j >= words.length - 3) words = words.slice(0, j);
    }
    while (words.length > 4 && joining(words[words.length - 1])) words.pop();
    return words.join(" ").replace(/[\s,;:.(-]+$/, "") + "…";
  }
  const refHref = it => `/projects?id=${encodeURIComponent(it.project)}#${it.kind === "question" ? "q" : "t"}-${encodeURIComponent(it.project)}-${encodeURIComponent(it.id)}`;
  const refKind = it => it.kind === "question" ? "question" : "task";
  // 0.142.0: `word` is the word written right before the code, or before the run of codes it is listed in ("demo
  // Q-0094, T-0168"); a code drawn before the lists are read keeps it (data-refwd), so repaintRefs can read it on the list
  // that word names once they are
  function refHTML(id, project, word) {
    const it = findRef(id, project);
    const d = ` data-ref="${esc(id)}" data-refpj="${esc(project || "")}"`;
    if (!it) return `<span class="idref"${d}${word ? ` data-refwd="${esc(word)}"` : ""} title="not on a loaded ledger">${esc(id)}</span>`;
    const full = refFull(it);
    const closed = it.state === "done" || it.state === "answered" ? " closed" : "";
    return `<span class="idref on ${it.kind === "question" ? "k-q" : "k-t"}${closed}"${d} role="button" tabindex="0" aria-haspopup="dialog" title="${esc(full)}"><span class="idref-k">${refKind(it)}</span><span class="idref-t">${esc(refFace(full))}</span></span>`;
  }
  // 0.89.1: a chip's hover and face read the item's words, not its link markup ([[target|words]], [words](target))
  const refFull = it => hideLineRefs(it.text).replace(/\[\[([^\]|]+)\|([^\]]+)\]\]/g, "$2").replace(/\[\[([^\]]+)\]\]/g, "$1")
    .replace(/\[([^\[\]]+)\]\(([^)\s]+)\)/g, "$1");
  // 0.142.0: chips that
  // would read the same for different items say what tells them apart, the words where their texts part, else whom each
  // asks (a question) or whose it is (a task) after the kind word: "question to Ana". refApart(items) gives each its
  // kind word and face (face null: the face stays), or null when nothing tells them apart.
  const refWho = it => { const h = it.kind === "question" ? it.to : it.owner; return !h ? "" : h === OWNER ? "you" : handleWords(h); };
  function refApart(its) {
    const fulls = its.map(it => refFull(it).replace(/\s+/g, " ").trim());
    if (new Set(fulls).size === its.length) {
      const words = fulls.map(f => f.split(" "));
      let k = 0; while (words.every(w => k < w.length && w[k] === words[0][k])) k++;
      return its.map((it, n) => {
        const w = words[n], end = Math.min(w.length, k + 3);
        let face = w.slice(0, end).join(" ");
        if (face.length > 96) face = w.slice(0, 4).join(" ") + " … " + w.slice(Math.max(4, k - 1), end).join(" ");
        return { kind: refKind(it), face: face.replace(/[\s,;:.(-]+$/, "") + (end < w.length ? "…" : "") };
      });
    }
    const who = its.map(refWho);
    if (who.every(Boolean) && new Set(who).size === its.length)
      return its.map((it, n) => ({ kind: refKind(it) + (it.kind === "question" ? " to " : " for ") + who[n], face: null }));
    return null;
  }
  // the same, on drawn words (the door's last step) and on a page (repaintRefs's): chips grouped by the face they read
  const CHIP_RE = /<span class="idref on ([^"]*)" data-ref="([TQ]-\d{4})" data-refpj="([^"]*)"([^>]*)><span class="idref-k">([^<]*)<\/span><span class="idref-t">([^<]*)<\/span><\/span>/g;
  function apartGroups(entries) {   // entries: [face, key, id, project]; returns key -> {kind, face}
    const byFace = new Map(), swap = new Map();
    for (const [face, key, id, pj] of entries) { if (!byFace.has(face)) byFace.set(face, new Map()); byFace.get(face).set(key, [id, pj]); }
    for (const refs of byFace.values()) {
      if (refs.size < 2) continue;
      const keys = [...refs.keys()], its = keys.map(k => findRef(refs.get(k)[0], refs.get(k)[1]));
      if (its.some(x => !x) || new Set(its).size < its.length) continue;
      const out = refApart(its); if (out) keys.forEach((k, n) => swap.set(k, out[n]));
    }
    return swap;
  }
  function apartHTML(html) {
    const s = String(html);
    if (s.indexOf('class="idref on') < 0) return s;
    const swap = apartGroups([...s.matchAll(CHIP_RE)].map(m => [m[6], m[3] + "/" + m[2], m[2], m[3]]));
    return !swap.size ? s : s.replace(CHIP_RE, (m, cls, id, pj, rest, kind, face) => {
      const w = swap.get(pj + "/" + id); if (!w) return m;
      return `<span class="idref on ${cls}" data-ref="${id}" data-refpj="${pj}"${rest}><span class="idref-k">${esc(w.kind)}</span><span class="idref-t" data-face0="${face}">${w.face == null ? face : esc(w.face)}</span></span>`;
    });
  }
  function apartDOM(root) {
    const scopes = new Map();   // the chips of one block of words (an article, a card, a section) are read side by side
    for (const el of (root || document).querySelectorAll("span.idref.on[data-ref]")) {
      const t = el.querySelector(".idref-t"); if (!t) continue;
      const sc = el.closest("article, section, .tc, .card, aside") || document.body;
      if (!scopes.has(sc)) scopes.set(sc, []);
      scopes.get(sc).push([el, t]);
    }
    for (const list of scopes.values()) {
      if (list.length < 2) continue;
      const swap = apartGroups(list.map(([el, t]) => [t.dataset.face0 || t.textContent, (el.dataset.refpj || "") + "/" + el.dataset.ref, el.dataset.ref, el.dataset.refpj || ""]));
      for (const [el, t] of list) {
        const w = swap.get((el.dataset.refpj || "") + "/" + el.dataset.ref); if (!w) continue;
        if (t.dataset.face0 == null) t.dataset.face0 = t.textContent;
        const k = el.querySelector(".idref-k"); if (k) k.textContent = w.kind;
        if (w.face != null) t.textContent = w.face;
      }
    }
  }
  // the preview card: one element, made on open, appended to the body so no card's overflow clips it, fixed to the viewport
  let REFPOP = null, REFPOP_FOR = null;
  function refPopClose() {
    if (REFPOP) REFPOP.remove();
    if (REFPOP_FOR) REFPOP_FOR.classList.remove("open");
    REFPOP = null; REFPOP_FOR = null;
  }
  function refPopOpen(chip) {
    const it = findRef(chip.dataset.ref, chip.dataset.refpj || "");
    refPopClose();
    if (!it) return;
    const meta = [`<code>${esc(it.id)}</code>`];
    if (it.state) meta.push(`<span class="badge ${esc(it.state)}">${esc(it.state)}${it.done ? " " + esc(it.done) : ""}</span>`);
    if (it.due) meta.push(`<span class="badge">due ${esc(it.due)}</span>`);
    const pop = document.createElement("div");
    pop.className = "refpop"; pop.setAttribute("role", "dialog"); pop.setAttribute("aria-label", refKind(it) + " " + it.id);
    pop.innerHTML = `<div class="rp-h"><span class="rp-k">${refKind(it)}</span> on <span class="rp-l">${esc(it.projectName || it.project)}</span></div>
      <div class="rp-m">${meta.join("")}</div>
      <div class="rp-t">${esc(hideLineRefs(it.text))}</div>
      ${it.answer ? `<div class="rp-n"><span class="kicker">answer</span> ${esc(hideLineRefs(it.answer))}</div>` : ""}
      ${it.note ? `<div class="rp-n"><span class="kicker">note</span> ${esc(hideLineRefs(it.note))}</div>` : ""}
      <div class="rp-f"><a href="${refHref(it)}">open in its ledger</a></div>`;
    document.body.appendChild(pop);
    REFPOP = pop; REFPOP_FOR = chip; chip.classList.add("open");
    const r = chip.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    const vw = document.documentElement.clientWidth, vh = window.innerHeight;
    const left = Math.min(Math.max(8, r.left), vw - w - 8);
    let top = r.bottom + 6;
    if (top + h > vh - 8 && r.top - h - 6 > 8) top = r.top - h - 6;    // no room below: open above the chip
    pop.style.left = left + "px"; pop.style.top = top + "px";   // fixed to the viewport: every page scrolls its own panel
  }
  if (typeof document !== "undefined") {
    // capture phase, so a row's or a card's own click handler never sees a press that was meant for a chip
    document.addEventListener("click", e => {
      const chip = e.target.closest && e.target.closest(".idref.on[data-ref]");
      if (chip) {
        e.preventDefault(); e.stopPropagation();
        if (REFPOP_FOR === chip) refPopClose(); else refPopOpen(chip);
        return;
      }
      if (REFPOP && (!(e.target.closest && e.target.closest(".refpop")) || e.target.closest(".refpop a"))) setTimeout(refPopClose, 0);
    }, true);
    document.addEventListener("keydown", e => {
      if (e.key === "Escape" && REFPOP) { e.stopPropagation(); refPopClose(); return; }
      const chip = e.target.closest && e.target.closest(".idref.on[data-ref]");
      if (chip && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); if (REFPOP_FOR === chip) refPopClose(); else refPopOpen(chip); }
    }, true);
    window.addEventListener("resize", () => refPopClose());
    // the panel under it scrolled, so the card would float away from its chip: close it (a scroll inside the card is its own)
    document.addEventListener("scroll", e => { if (REFPOP && !(e.target && e.target.closest && e.target.closest(".refpop"))) refPopClose(); }, true);
  }
  // Transcript line references (L612, L591 to L603, L726, L738) are an agent's evidence trail, never the owner's reading line.
  // 2026-09-25: line references kept showing on pages after repeated requests to stop, so a better display was
  // needed. The way: the reference stays
  // in the file, where an agent can follow it, and no page shows it. Lint rule ids (lint L15) are not line refs.
  // 0.50.1: every pattern stays on its own line ([ \t], never \s), each removal takes the space before it (so nothing is
  // left to collapse), and "[ ]" is never touched. md() runs this over a whole document: \s let "L612\n- 2026-09-24" eat
  // the next bullet, the space collapse took a nested list's indent and a code block's alignment, and "- [ ]" became
  // "- []" (md.test claims 5, 6 and 8). "at L726," goes before the tail rule so it does not leave "at,".
  const LREF = String.raw`L\d{1,4}(?:[ \t]*(?:to|,|and|-)[ \t]*L?\d{1,4})*`;
  const LREF_AT    = new RegExp(String.raw`\b[Aa]t[ \t]+${LREF}\b,?[ \t]*`, "g");                  // at L726, he said
  const LREF_PAREN = new RegExp(String.raw`[ \t]*\((?:${LREF})\)`, "g");                       // (L612) / (L591 to L603)
  // 0.55.1 (T-0284): a Source column separates with " · " and a table cell ends on "|", so a reference before either is a
  // tail too ("Tam, 7/24 L524 · superseded", "verbatim L524 |"), and a " ·" in front of one goes with it ("a · L524 · b"
  // reads "a · b"). A reference that OPENS a cell or a line before a " ·" takes the separator after it instead (LEAD).
  const LREF_LEAD  = new RegExp(String.raw`(?<=^|\|)([ \t]*)${LREF}[ \t]*·[ \t]*`, "gm");          // | L524 · superseded
  const LREF_TAIL  = new RegExp(String.raw`(?:,|[ \t]+·)?[ \t]*(?<!lint\s)\b${LREF}(?=[ \t]*[)\];:.,·|]|[ \t]*$)`, "gm"); // ..., L257) / ... L41) / 7/24 L524 ·
  const LREF_RANGE = new RegExp(String.raw`[ \t]*\bL\d{1,4}[ \t]*(?:to|-)[ \t]*L?\d{1,4}\b`, "g");  // L798 to L819 anywhere
  // 0.128.10: a code span, a fenced block and a command are passed over whole (the tidying of the words around a hidden
  // line reference took the space out of "git checkout -- .replit" and before each "..." of a command); the rest is
  // tidied as before
  const lrefTidy = t => t.replace(LREF_AT, "").replace(LREF_PAREN, "").replace(LREF_LEAD, "$1").replace(LREF_TAIL, "").replace(LREF_RANGE, "")
    .replace(/\([ \t]*[,;][ \t]*/g, "(").replace(/[ \t]*\([ \t]*\)/g, "").replace(/(?<!\[)[ \t]+([,;:.)\]])/g, "$1");
  function hideLineRefs(text) {
    const src = String(text == null ? "" : text).replace(/[ \t]*<!--[\s\S]*?-->/g, "");
    let keep = [];
    try {
      const fences = [...src.matchAll(/```[\s\S]*?(?:```|$)/g)].map(m => [m.index, m.index + m[0].length]);
      keep = fences.concat(cmdSpans(src).filter(([a]) => !fences.some(([f, z]) => a >= f && a < z)).map(([a, z]) => [a, z]))
        .sort((x, y) => x[0] - y[0]).filter((x, i, l) => !i || x[0] >= l[i - 1][1]);
    } catch (e) { keep = []; }
    if (!keep.length) return lrefTidy(src);
    let out = "", at = 0;
    for (const [a, z] of keep) { out += lrefTidy(src.slice(at, a)) + src.slice(a, z); at = z; }
    return out + lrefTidy(src.slice(at));
  }
  // THE one door every ledger body goes through: the line refs hidden, escaped, then the codes become links.
  // 0.55.1 (T-0284): {inline: true, base} keeps the line's own markdown (bold, code, links) and turns the codes into
  // chips in its text only, never inside a tag, a code span or a link label. A code written right after a project in a
  // code span ("`demo` T-0048", the way a card names another ledger's item) is looked up on THAT ledger. A card's
  // Where it stands line goes through this door on the Reader and on People, where it used to show the code raw.
  // 0.56.2 (2026-10-02, on the Q-0032 card: the file names written in the text should be links to the
  // pictures): a brain-relative path written in the text is a link. A path starts at one of the brain's top
  // folders and ends on a file extension; an abbreviated repeat ("and -B-2026-10-02.png") starts at no folder and stays
  // text. A picture shows the path as a link with a small thumbnail beside it, and a press on either opens the image
  // viewer (the shared lightbox, through the data-img handler above). A document, a canvas, a JSON or a CSV opens in
  // the drawer like every other document link (0.53.0; "open in Reader" is inside it); since 0.101.0 a page, a PDF, a
  // Word file or a spreadsheet does too, as itself, and a psd says it can't be shown, with its download. Never inside a code span, a link or a comment (comments are gone
  // before this runs). A [[people/x.md]] with no label of its own reads as the card's name (T-0285's note).
  const PATH_TOP = "deliverables|people|profiles|projects|transcripts|context|skills|thoughts|design|procedures|archive|[a-z][a-z0-9-]*-holon";   // any holon folder, by its suffix, rather than this brain's list of them
  const PATH_SRC = String.raw`(?<![\w\/.\-])(?:${PATH_TOP})\/[\w.\-\/~+@]*?\.(?:md|png|jpe?g|gif|webp|svg|pdf|json|txt|html?|canvas|psd|csv|xlsx|docx|pptx|py|m?js|sh|ps1)(?![\w\/\-]|\.\w)`;   // 0.128.4: + scripts, so their paths read as names too
  const PATH_RE = new RegExp(PATH_SRC, "g");
  const WIKI_SRC = String.raw`\[\[([^\]|]+)(?:\|([^\]]+))?\]\]`;
  // ---- a correction number reads as a link to that correction (0.58.0) ----
  // 2026-10-02 17:54, on a question about "#93": a bare "#93" gave no context, so it should link to what it names and
  // a task should carry enough to be understood when opened. A `#NN` in ledger text is a correction number (the
  // corrections log numbers its rules), so it is a link to the Reader at that rule, and its face says "correction" when
  // the words before it do not. The log is read once per page, after the cards are drawn: the link then lands on the
  // rule's own line, and its hover says the rule. A `#NN` after "run", "session", "step", "issue" or "PR" is not one.
  const ownerSlug = OWNER.replace(/^@/, "").toLowerCase();
  const CORR_PATH = /^[a-z0-9_-]+$/.test(ownerSlug) && ownerSlug !== "me"
    ? ownerSlug + "-corrections-log.md" : "corrections-log.md";
  const CORR_RE_SRC = String.raw`(?<![\w&#\/])#(\d{1,3})(?![\w\-])`;
  let CORR = null;
  function corrIndex() {
    return CORR || (CORR = fetch(`/api/file?path=${encodeURIComponent(CORR_PATH)}`).then(r => r.ok ? r.json() : {}).then(j => {
      const map = new Map();
      String((j && j.text) || "").split(/\r?\n/).forEach((l, k) => {
        const m = /^(\d{1,3})\.\s+\*\*(.+?)\*\*/.exec(l);
        if (m && !map.has(m[1])) map.set(m[1], { line: k + 1, rule: m[2].replace(/[*_`]/g, "").trim() });
      });
      return map;
    }).catch(() => new Map()));
  }
  const corrHref = line => `/reader?path=${encodeURIComponent(CORR_PATH)}${line ? "&line=" + line : ""}`;
  function corrHTML(n, before) {
    if (/\b(run|runs|session|step|issue|pr|no\.?|number|item|his|her|my|our|their|your)\s*$/i.test(before)) return null;
    const named = /\bcorrections?\s*$/i.test(before);
    return `<a class="corrlink" href="${corrHref(0)}" data-corr="${esc(n)}" title="correction ${esc(n)} in the corrections log">${named ? "" : "correction "}#${esc(n)}</a>`;
  }
  function corrFill(root) {
    const els = [...(root || document).querySelectorAll("a.corrlink[data-corr]:not([data-filled])")]; if (!els.length) return;
    for (const a of els) a.dataset.filled = "1";
    corrIndex().then(map => {
      for (const a of els) {
        const c = map.get(a.dataset.corr);
        if (!c) { a.title = `correction ${a.dataset.corr} is not in the corrections log`; continue; }
        a.href = corrHref(c.line); a.title = `correction ${a.dataset.corr}: ${c.rule}`;
      }
    });
  }
  // a ledger named just before a code ("brain-central T-0074", "viewer Q-0032") is the ledger the code is looked up on
  // The word is tried against the ledgers this page has read (LEDGER), as itself and in the registry's usual shapes
  // (x, x-holon, brain-x, brain-x-holon, x-mirror), so no ledger name is written here and a brain with other
  // ledgers resolves its own.
  const ledgerOfWord = (word, id) => {
    const w = String(word || "").toLowerCase(); if (!w) return "";
    return [w, w + "-holon", "brain-" + w, "brain-" + w + "-holon", w + "-mirror"].find(p => LEDGER.has(p + "/" + id)) || "";
  };
  // 0.142.0: the word itself, kept with a code drawn before the lists are read (data-refwd)
  const wordBefore = before => { const m = /([a-z][a-z-]*)(?:'s)?\s*$/i.exec(before); return m ? m[1].toLowerCase() : ""; };
  const ledgerBefore = (before, id) => ledgerOfWord(wordBefore(before), id);
  // what joins codes in one run: "Q-0094, T-0168", "T-0001 and T-0002", "T-0001/T-0002"
  const LIST_GAP = /^(?:\s*,\s*(?:(?:and|or)\s+)?|\s+(?:and|or)\s+|\s*\/\s*)$/i;

  // 0.89.0: a markdown link [words](target) and a route (/share) are links in ledger text too
  const MDL_SRC = String.raw`\[([^\[\]]+)\]\(([^)\s]+)\)`;
  const ROUTE_SRC = String.raw`(?<![\w\/.:\-;])\/[a-z][a-z0-9-]*(?:\?[\w=;&%.\-]*)?(?![\w\/\-])`;
  const LEDGER_RE = new RegExp(String.raw`${WIKI_SRC}|${MDL_SRC}|(${ROUTE_SRC})|(${PATH_SRC})|\b([TQ]-\d{4})\b|${CORR_RE_SRC}`, "g");
  // a card's name from its file: people/tam-rivera.md reads as the card's name ("Tam Rivera" until the cards are read);
  // any other target reads as written
  function wikiFace(target) {
    const m = /^people\/([^\/#]+?)(?:\.md)?$/.exec(String(target).trim());
    return m ? personWords(m[1]) : target;
  }
  // ---- INSIDE A COMMAND NOTHING CHANGES AT ALL (0.128.6, rewritten 0.128.9) ----
  // 0.128.4 read every path in an item's words as the file's name, so "python skills/team-brain/export.py --approve" read
  // "python Team brain export --approve", a command that will not run. 0.128.6 kept a path after a command word as
  // written, but only when nothing but flags and paths stood between them: "tasks.py done T-0396 --file
  // context/brain-central-tasks.md" still read "--file Brain central tasks", and the item code in it became the item's
  // words, in backticks too. Now the whole command is found first and left alone: a code span (`...`), or a command line
  // from its command word (written in lower case, and followed by a script, a flag or, for a tool with verbs, a verb) to
  // where the prose starts again: the end of the line, a sentence's full stop, a comma or semicolon, a bracket it did not
  // open, "·", a dash between words, a prose word ("python x.py --approve once the list is in" ends before "once"), or a
  // plain word after the flags that is not a flag's value. cmdSpans(s) -> [[start, end, "code" | "cmd"], ...].
  // 0.128.10 (the measuring of 0.128.9 on the real lists: "git checkout -- .replit" read "git checkout --.replit", and
  // "cp <the saved Drive doc> ... && python skills/import-checkup/intake.py ..." lost the space before each "..."): the
  // line-reference clean-up had run over the words before the command was found, and the command was cut short at "--",
  // at "&&" and at a placeholder. THE RULE, written once:
  //   - a code span (`...`) is code, always;
  //   - a command starts at a command word (CMD_WORDS, written in lower case) at the start of a line or after a space, a
  //     bracket or a quote, when the next word is a script, a path, a flag, a placeholder (<the file>, ...) or, for a tool
  //     with verbs (git, npm, gh, wsl ...), its verb;
  //   - it runs on through its arguments, quoted words and <placeholders> whole, and through && || | ; when the next word
  //     is a command word again;
  //   - it ends at the end of the line, at the quote that closes one opened just before it, at a comma, semicolon or colon
  //     ending a word, at a full stop ending a sentence (never "..."), at "·" or a spaced dash, at a bracket it did not
  //     open or a word that opens one, at a prose word or a capitalized word, or at a plain word after its flags that is
  //     not a flag's value.
  // Whatever this finds is emitted byte for byte (ledgerText, hideLineRefs): never cleaned, tokenized and rejoined, or
  // linked inside. commands.test.py checks it on every command and code span in this brain's lists.
  const CMD_WORDS = "python3?|pythonw|py|bash|sh|zsh|pwsh|powershell|cmd|git|cd|pushd|npx|npm|pnpm|yarn|node|deno|bun|pip3?|uv|uvx|gh|wsl|curl|wget|sudo|claude|ls|rm|rmdir|cp|mv|cat|grep|rg|sed|awk|chmod|mkdir|touch|tar|unzip|ssh|scp|rsync|docker|taskkill|schtasks|winget|brew|robocopy|xcopy|explorer|notepad";
  const CMD_VERBED = new Set(["git", "npm", "pnpm", "yarn", "npx", "gh", "pip", "pip3", "uv", "uvx", "wsl", "sudo", "docker", "brew", "winget"]);
  const CMD_HEAD = new RegExp(String.raw`(^|[\s(\[{"'>;:|&])(${CMD_WORDS})(?:\.exe)?(?=[ \t]+\S)`, "g");   // lower case only: "Claude to do" is prose
  const CMD_ONLY = new RegExp(String.raw`^(?:${CMD_WORDS})(?:\.exe)?$`);
  const CMD_JOIN = new Set(["&&", "||", "|", ";"]);
  const CMD_PROSE = new Set(["and", "then", "or", "to", "so", "which", "once", "when", "after", "before", "until", "if", "but", "that", "it", "from",
    "for", "with", "in", "on", "at", "the", "a", "an", "is", "are", "was", "were", "will", "would", "should", "each", "every", "this", "these",
    "those", "its", "as", "by", "not", "no", "never", "again", "first", "now", "here", "there", "also", "while", "where", "across"]);
  const pathy = t => /[\/\\.=:@<>~%{}0-9]/.test(t) || /^-/.test(t);
  function cmdSpans(text) {
    const s = String(text || ""), out = [];
    for (const m of s.matchAll(/`[^`\n]+`/g)) out.push([m.index, m.index + m[0].length, "code"]);
    const inCode = k => out.some(([a, b]) => k >= a && k < b);
    const tokAt = k => { while (k < s.length && (s[k] === " " || s[k] === "\t")) k++; const t = /^\S+/.exec(s.slice(k)); return t ? [k, t[0]] : [k, ""]; };
    CMD_HEAD.lastIndex = 0;
    let m;
    while ((m = CMD_HEAD.exec(s))) {
      const start = m.index + m[1].length;
      let word = m[2];
      if (inCode(start)) continue;
      const quote = m[1] === "'" || m[1] === '"' ? m[1] : "";      // a command written inside quotes ends at their close
      let k = start + m[0].length - m[1].length, end = start, flags = false, wantValue = false, bare = 0, first = true;
      const before = s.slice(0, start), opened = (before.match(/\(/g) || []).length > (before.match(/\)/g) || []).length;
      for (;;) {
        while (k < s.length && (s[k] === " " || s[k] === "\t")) k++;
        if (k >= s.length || s[k] === "\n" || s[k] === "\r") break;
        const c = s[k];
        if ((c === '"' || c === "'") && c !== quote) {             // a quoted word, spaces and all
          if (first) break;
          const close = s.indexOf(c, k + 1), nl = s.indexOf("\n", k);
          end = k = close < 0 || (nl >= 0 && nl < close) ? (nl < 0 ? s.length : nl) : close + 1;
          first = false; wantValue = false; continue;
        }
        if (c === "<") {                                            // a placeholder, whole: <the saved Drive doc>
          const close = s.indexOf(">", k + 1), nl = s.indexOf("\n", k);
          if (close > 0 && (nl < 0 || close < nl)) { end = k = close + 1; first = false; wantValue = false; continue; }
        }
        const t = /^\S+/.exec(s.slice(k))[0];
        if (/^[·—–]$/.test(t)) break;
        if (CMD_JOIN.has(t)) {                                      // && || | ; go on when another command follows
          const [nk, nt] = tokAt(k + t.length);
          if (!CMD_ONLY.test(nt)) break;
          word = nt.replace(/\.exe$/, ""); end = k = nk + nt.length; first = true; flags = false; wantValue = false; bare = 0; continue;
        }
        if (t === "--") {                                           // the end of the flags, before a path: "git checkout -- .replit"
          const [, nt] = tokAt(k + 2);
          if (!nt || !pathy(nt)) break;
          end = k = k + 2; first = false; wantValue = false; continue;
        }
        if (t[0] === "(") break;                                    // a word that opens a bracket is prose again
        let core = t, stop = false;
        if (quote && core.includes(quote)) {                        // the quote it was written in closes here
          core = core.slice(0, core.indexOf(quote)); stop = true;
          if (!core) break;
        } else {
          // a comma, a semicolon or a colon ending a word, or a sentence's full stop, ends it (a "..." does not); a closing
          // bracket ends it when it closes one opened before the command, or the word holds no opening one
          const pm = /^(.*?)([,;:!?]+|(?<!\.)\.$|\)+)$/.exec(t);
          if (pm && pm[1] && (!pm[2].startsWith(")") || opened || !pm[1].includes("("))) { core = pm[1]; stop = true; }
        }
        const isFlag = /^-{1,2}[\w-]/.test(core);
        if (first) {                                               // what the command word is followed by
          if (!(pathy(core) || (CMD_VERBED.has(word) && /^[a-z][\w-]*$/.test(core)))) break;
        } else if (!isFlag && !pathy(core)) {
          // a plain word: a prose word ends it even where a flag's value could stand
          if (CMD_PROSE.has(core.toLowerCase()) || /^[A-Z][a-z]/.test(core)) break;
          if (!wantValue && (flags || ++bare > 4)) break;
        }
        first = false;
        if (isFlag) { flags = true; wantValue = !/=/.test(core); } else wantValue = false;
        end = k + core.length; k += t.length;
        if (stop) break;
      }
      if (end > start + m[2].length) out.push([start, end, "cmd"]);
    }
    return out.sort((a, b) => a[0] - b[0]).filter((x, i, a) => !i || x[0] >= a[i - 1][1]);
  }
  // BV.inCommand(before): true when the words before a path leave it inside a code span or a command (the thread page's
  // own path code asks it too)
  function inCommand(before) {
    const line = String(before || "").split("\n").pop();
    if (((line.match(/`/g) || []).length) % 2 === 1) return true;
    const n = line.length;
    return cmdSpans(line + "x/x.py").some(([a, b]) => a < n && b > n);
  }
  // A brain path written in an item's words: 0.128.9 (the fix round after the second looks: "A path written inside a step
  // or a note, that is not a link, stays exactly as written") its face is the path as written, and it still opens beside
  // the page; p arrives escaped (a slice of escaped text). With a label (a link's own words, or a card's name) the face is
  // the label; {named: true} draws a wikilink with no words of its own, named by the file's title (titleFill).
  function pathHTML(p, label, o = {}) {
    // 0.148.1 (brain-viewer T-0557): a path holding a placeholder in angle brackets, or a glob, is a pattern, no file: its
    // link's own words, or the path as code, and never a press
    if (/&lt;|&gt;|[<>*?]/.test(p)) return label || `<code>${/[<>]/.test(p) ? esc(p) : p}</code>`;
    // 0.147.3: p arrives escaped, so its raw words are read back whole (a "<slug>" in a path's pattern was drawn as
    // "&lt;slug&gt;", escaped twice on its named face)
    const raw =p.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'").replace(/&amp;/g, "&"), enc = encodeURIComponent(raw);
    const face = label || (o.named ? esc(plainName(raw)) : p);
    if (isImage(p)) return `<span class="filelink pathlink" data-img="${p}" title="opens in the image viewer">${face}</span><img class="paththumb" src="/api/image?path=${enc}" data-img="${p}" alt="" loading="lazy" title="opens in the image viewer">`;
    const nameIt = o.named && !label && faceable(raw);
    return `<span class="filelink pathlink" data-open="${p}"${nameIt ? ` data-face="${p}" data-title-of="${p}"` : ""} title="opens beside the page">${face}</span>`;
  }
  // THE one door every ledger body goes through: the line refs hidden, escaped, then the codes become chips and the
  // paths become links (0.56.2).
  // 0.55.1 (T-0284): {inline: true, base} keeps the line's own markdown (bold, code, links) and turns the codes into
  // chips in its text only, never inside a tag, a code span or a link label. A code written right after a project in a
  // code span ("`demo` T-0048", the way a card names another ledger's item) is looked up on THAT ledger. A card's
  // Where it stands line goes through this door on the Reader and on People, where it used to show the code raw.
  // 0.128.9: the commands are taken out first (cmdSpans) and put back exactly as written, in the code face, after everything
  // else has run; a code span in plain text is drawn as code (it was drawn with its backticks), so the door passes over it.
  const CMD_MARK = "\u0005", CMD_BACK = /\u0005(\d+)\u0005/g;
  // 0.128.10: the door's reading of words already drawn: the codes become chips, the paths presses as written, a wikilink
  // and a [words](file) link their files, a correction number its link, a time in UTC the time here; never inside a code
  // span, a link or a press. ledgerText ends in it; BV.ledger.html(html) gives it to a page that draws its own markdown
  // (Battery's notes), so their words read as every card's do.
  function doorHTML(html, project) {
    let lastCode = null;
    const stack = [];   // open <a> and <span>: true where it is a link, whose label is never re-linked
    return apartHTML(foldListWords(html.split(/(<code[^>]*>[\s\S]*?<\/code>|<[^>]*>)/).map(seg => {
      if (!seg) return seg;
      const c = seg.match(/^<code[^>]*>([\s\S]*?)<\/code>$/);
      if (c) { lastCode = c[1]; return seg; }
      if (seg[0] === "<") {
        const t = /^<(\/?)(a|span)\b/i.exec(seg);
        if (t && t[1]) stack.pop();
        else if (t && !/\/>$/.test(seg)) stack.push(t[2].toLowerCase() === "a" || /\b(filelink|idref)\b/.test(seg));
        lastCode = null; return seg;
      }
      if (stack.some(Boolean)) { lastCode = null; return seg; }
      const pj = lastCode && /^[a-z0-9][a-z0-9-]*$/.test(lastCode) ? lastCode : "";
      lastCode = null;
      seg = utcLocal(seg);   // 0.128.7: a time written in UTC reads as the time here
      // 0.142.0: a list prefix can apply to several codes, for example "demo Q-0001, T-0002".
      // the list named before a code is carried to the codes listed right after it, joined by a comma, "and", "or" or a
      // slash, so each is read on that list; and the word is kept on a code the lists are not read for yet (refHTML)
      let carry = null;
      return seg.replace(LEDGER_RE, (m, wt, wl, mlw, mlt, route, path, id, corr, off) => {
        if (wt) {   // a wikilink in plain ledger text (inline mode drew its own above)
          const t = wt.trim(), file = t.split("#")[0];
          if (isRoute(t.replace(/&amp;/g, "&"))) return routeHTML(t.replace(/&amp;/g, "&"), wl || "");   // 0.89.0: [[/share|words]]
          const f = file && /\.[a-z0-9]+$/i.test(file) ? file : file + ".md";
          // 0.128.9: a wikilink is a link: its own words, a card's name, else the file's title from inside it
          return pathHTML(f, wl || (/^people\//.test(f) ? esc(wikiFace(file)) : ""), { named: true });
        }
        if (mlw) {  // 0.89.0: [words](target): a route navigates, an outside page opens a tab, a file opens in the drawer
          const t = mlt.replace(/&amp;/g, "&").replace(/^\.\//, "");
          if (isRoute(t)) return routeHTML(t, mlw);
          if (/^https?:\/\//i.test(t)) return `<a class="outlink" href="${esc(t)}" target="_blank" rel="noopener">${mlw}</a>`;
          if (/^[\w.\-][\w.\-\/~+@]*\.[a-z0-9]+(#.*)?$/i.test(t)) return pathHTML(esc(t.split("#")[0]), mlw);
          return m;
        }
        if (route) return isRoute(route.replace(/&amp;/g, "&")) ? routeHTML(route.replace(/&amp;/g, "&"), "") : m;
        if (path) return pathHTML(path);   // 0.128.9: the path as written, still a press
        if (corr) return corrHTML(corr, seg.slice(0, off)) || m;
        const before = seg.slice(0, off);
        const listed = carry && LIST_GAP.test(seg.slice(carry.end, off));
        const word = listed ? carry.word : wordBefore(before);
        const named = word ? ledgerOfWord(word, m) : "";
        carry = { end: off + m.length, word };
        return refHTML(m, pj && !before.trim() ? pj : named || project, word);
      });
    }).join("")));
  }
  // 0.128.10: a code span and a command are taken out of the raw words first, before the line references are hidden, the
  // markdown drawn or anything read, and put back byte for byte: a code span as <code class="cs"> (before the codes and
  // paths are read, so a list named in one still names the list of the code after it), a command as <code class="cmd">
  // after everything else has run. Nothing inside either is cleaned, tokenized and rejoined, or linked.
  function ledgerText(text, project, opts) {
    const inl = !!(opts && opts.inline);
    const src = String(text ?? "").replace(/[ \t]*<!--[\s\S]*?-->/g, ""), held = [];
    let kept = "", at = 0;
    for (const [a, b, kind] of cmdSpans(src)) {
      kept += src.slice(at, a) + CMD_MARK + (held.push({ s: src.slice(a, b), kind }) - 1) + CMD_MARK; at = b;
    }
    kept = hideLineRefs(kept + src.slice(at));
    let html = inl ? inline(kept, opts.base) : esc(kept);
    html = html.replace(CMD_BACK, (m, n) => { const h = held[+n]; return h && h.kind === "code" ? `<code class="cs">${esc(h.s.slice(1, -1))}</code>` : m; });
    // inline() already drew the wikilink; one that carries no label of its own reads as the card's name, and (0.128.9) any
    // other file as its own title
    // 0.89.0: a wikilink to a route is a link that navigates, in the line's own markdown as in plain text
    if (inl) html = html.replace(/<a class="wikilink" href="#" data-wikilink="(\/[^"]+)">([^<]*)<\/a>/g,
      (m, t, label) => isRoute(t) ? routeHTML(t, label === t ? "" : label) : m);
    if (inl) html = html.replace(/(<a class="wikilink" href="#" data-wikilink="([^"]+)">)([^<]*)<\/a>/g,
      (m, open, target, label) => label !== target ? m : /^people\//.test(target) ? `${open}${esc(wikiFace(target))}</a>`
        : faceable(target.split("#")[0]) ? pathHTML(target.split("#")[0], "", { named: true })
        : isImage(target) || /\.(mp4|mov|webm|m4a|mp3|wav)$/i.test(target) ? `${open}${esc(mediaWords(target))}</a>`   // 0.138.0: in words
        : /\/$/.test(target) ? `${open}${esc(slugWords(leafOf(target)) + " folder")}</a>` : m);
    const done = doorHTML(html, project);
    // the commands back, exactly as written, in the code face
    return held.length ? done.replace(CMD_BACK, (m, n) => held[+n] == null ? m : `<code class="cmd">${esc(held[+n].s)}</code>`) : done;
  }
  // 0.137.0 (the 11/26 look at the call page: a prep showed its cards' and subject files' paths and its items as codes):
  // a rendered document's words go through the same door a card's words do. A wikilink with no words of its own reads as
  // the card's name or the file's title, a path as the file's name, a code as the item's chip (BV.ledger.doc(html)). A
  // page applies it to what BV.md or BV.inline drew, never to a box a person types in.
  // 0.137.0, the third pass (the look after the second pass at People: a row's first open item cut "sectio…", "wh…"): a
  // line too long for its place loses whole words from its end, and ends with "…", instead of the browser cutting a word.
  // fitWords(el) fits one element (its whole words kept in data-full, so a wider place gets them back); fitWords.watch(root,
  // sel) fits every match now and again whenever one's width changes (a fold opened, the side panel opened or closed).
  function fitWords(el) {
    if (!el || !el.isConnected) return;
    if (el.dataset.full != null) el.innerHTML = el.dataset.full; else el.dataset.full = el.innerHTML;
    // 0.138.0 (the look after the 0.137.0 fourth pass: "machine…" was 1 px wider than its row and the browser cut it):
    // a line's width allows nothing over; its height keeps a pixel for rounding
    const over = () => el.scrollHeight > el.clientHeight + 1 || el.scrollWidth > el.clientWidth;
    if (!el.clientWidth || !over()) return;
    const texts = [], w = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = w.nextNode(); n; n = w.nextNode()) if (n.nodeValue.trim()) texts.push(n);
    const end = t => { t.nodeValue = t.nodeValue.replace(/\u2026$/, "").replace(/[\s,;:·(\-–—]+$/, "") + "\u2026"; };
    for (let guard = 0; over() && texts.length && guard < 400; guard++) {
      const t = texts[texts.length - 1], v = t.nodeValue.replace(/\u2026$/, ""), cut = v.replace(/\s*\S+\s*$/, "");
      if (cut.trim()) { t.nodeValue = cut; end(t); continue; }
      let p = t.parentNode; t.remove(); texts.pop();
      while (p && p !== el && !p.textContent.trim()) { const q = p.parentNode; p.remove(); p = q; }
      if (texts.length) end(texts[texts.length - 1]);
    }
  }
  fitWords.watch = (root, sel) => {
    if (!root) return;
    const els = [...root.querySelectorAll(sel)], widths = new WeakMap();
    els.forEach(fitWords);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(entries => {
      for (const e of entries) {
        const wd = Math.round(e.contentRect.width);
        if (widths.get(e.target) === wd) continue;
        widths.set(e.target, wd);
        fitWords(e.target);
      }
    });
    els.forEach(e => ro.observe(e));
  };
  // 0.137.0, the fourth look (the call page's side column slid under the menu bar): the bar's height, as --bv-head-h on
  // the page, for anything that stays in place below it while the page scrolls
  (function headHeight() {
    const set = () => { const b = document.querySelector("header.bar"); if (b) document.documentElement.style.setProperty("--bv-head-h", Math.round(b.getBoundingClientRect().height) + "px"); };
    const go = () => { set(); const b = document.querySelector("header.bar"); if (b && typeof ResizeObserver !== "undefined") new ResizeObserver(set).observe(b); };
    if (typeof document === "undefined") return;
    if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", go); else go();
  })();
  // 0.138.0: a folder reads as its name, "folder" and its day ("Agreements folder, 11/12")
  const folderWords = p => mediaWords(p).replace(/(, \d{1,2}\/\d{1,2})?$/, " folder$1");
  // 0.138.0 (the look after 0.138.0's first pass: a prep's Context showed `deliverables/agreements-2026-11-12/`): a lone
  // brain path written in code, not a command, is a file press with the file's name, like a link to it
  const CODE_PATH_RE = /<code>((?:deliverables|projects|people|context|transcripts|brain-viewer-holon|onboarding-app-holon)\/[^<\s`]+)<\/code>/g;
  // 0.148.1 (brain-viewer T-0557): a path holding a placeholder in angle brackets (projects/<project>/subjects/<slug>.md)
  // or a glob (projects/*/subjects/*.md) is a pattern, no file, so it stays code and is never a press
  const codePath = p => /&lt;|&gt;|[*?]/.test(p) ? null : /\/$/.test(p) ?`<span class="filelink" data-open="${esc(p)}" title="opens beside the page">${esc(folderWords(p))}</span>`
    : faceable(p) ? pathHTML(p, "", { named: true })
    : isImage(p) ? `<span class="filelink" data-img="${esc(p)}" title="opens the picture">${esc(mediaWords(p))}</span>`
    : /\.(mp4|mov|webm|m4a|mp3|wav)$/i.test(p) ? `<span class="filelink" data-open="${esc(p)}" title="opens beside the page">${esc(mediaWords(p))}</span>` : null;
  function docHTML(html, project) {
    const faced = String(html || "").replace(CODE_PATH_RE, (m, p) => codePath(p) || m).replace(/(<a class="wikilink" href="#" data-wikilink="([^"]+)">)([^<]*)<\/a>/g,
      (m, open, target, label) => label !== target ? m : /^people\//.test(target) ? `${open}${esc(wikiFace(target))}</a>`
        : faceable(target.split("#")[0]) ? pathHTML(target.split("#")[0], "", { named: true })
        : isImage(target) || /\.(mp4|mov|webm|m4a|mp3|wav)$/i.test(target) ? `${open}${esc(mediaWords(target))}</a>`   // 0.138.0: in words
        : /\/$/.test(target) ? `${open}${esc(folderWords(target))}</a>` : m);
    // 0.137.0, the third pass (the look after the second pass read "Ana Vale (Ana Vale)"): a name written right before
    // a link to that person's card reads once, and the name itself is the link
    // (and, since 0.138.0, the same name before a dot and the link: "**Ana Vale** · [[people/ana-vale.md]] · ...")
    const once = faced.replace(/(<(strong|b|em)>)?([^<>()·]{1,80})(<\/\2>)?\s*·\s*(<a class="wikilink"[^>]*>)([^<]+)<\/a>/g,
      (m, o, tag, text, c, aOpen, label) => {
        const t = text.replace(/\s+$/, "");
        if (!t.endsWith(label) || (o && !c)) return m;
        return t.slice(0, t.length - label.length) + (o || "") + aOpen + label + "</a>" + (c || "");
      }).replace(/(<(strong|b|em)>)?([^<>()]{1,80})(<\/\2>)?\s*\((<a class="wikilink"[^>]*>)([^<]+)<\/a>\)/g,
      (m, o, tag, text, c, aOpen, label) => {
        const t = text.replace(/\s+$/, "");
        if (!t.endsWith(label) || (o && !c)) return m;
        return t.slice(0, t.length - label.length) + (o || "") + aOpen + label + "</a>" + (c || "");
      });
    return doorHTML(once, project || "");
  }
  // 0.128.7 (the Replies review, principle 7): a list's name written right before a code on that list ("(demo
  // T-0181)", "`demo` T-0048") folds into the chip, which already says what the item is, so no "(demo" is left
  // standing in front of it
  const isListWord = (w, pj) => !!pj && [w, w + "-holon", "brain-" + w, "brain-" + w + "-holon", w + "-mirror"].includes(pj);
  // 0.137.0: brackets the writer put round a code ("(T-0061)") are dropped once it is a chip, which is its own enclosure:
  // the 11/26 look at a thread read the chip as inside doubled brackets
  const CHIP_IN_BRACKETS = /\(\s*(<span class="idref on[^"]*"[^>]*><span class="idref-k">[^<]*<\/span><span class="idref-t">[^<]*<\/span><\/span>)\s*\)/g;
  const foldListWords = html => String(html).replace(CHIP_IN_BRACKETS, "$1").replace(/(?:<code>([a-z][a-z0-9-]*)<\/code>|`([a-z][a-z0-9-]*)`|\b([a-z][a-z0-9-]*))(?:'s)?\s+(<span class="idref[^"]*" data-ref="[TQ]-\d{4}" data-refpj="([^"]*)")/gi,
    (m, c, b, w, span, pj) => isListWord(String(c || b || w || "").toLowerCase(), pj) ? span : m);
  // 0.128.7: a time written in UTC ("2026-11-17 05:09 UTC", "17:32 UTC") reads as this computer's time, with the day when
  // it is not today ("11/16 9:09pm"); a time with no day is taken as today's in UTC
  const UTC_RE = /\b(?:(\d{4})-(\d{2})-(\d{2})[ T])?(\d{1,2}):(\d{2})(?::\d{2})?\s*(?:UTC|GMT)\b/g;
  function utcLocal(s) {
    return String(s).replace(UTC_RE, (m, y, mo, d, h, mi) => {
      if (+h > 23 || +mi > 59) return m;
      const now = new Date(), t = new Date(Date.UTC(y ? +y : now.getUTCFullYear(), y ? +mo - 1 : now.getUTCMonth(), y ? +d : now.getUTCDate(), +h, +mi));
      if (isNaN(t)) return m;
      const clock = `${t.getHours() % 12 || 12}:${String(t.getMinutes()).padStart(2, "0")}${t.getHours() < 12 ? "am" : "pm"}`;
      return isoDay(t) === isoDay(now) ? clock : `${t.getMonth() + 1}/${t.getDate()} ${clock}`;
    });
  }
  // 0.128.7: an item's words as plain text, through the same door the cards use: a code reads as the item it names (or
  // "another item"), a path as the file's name (a command's own path as written), a link as its words, a time in UTC as
  // the time here. BV.ledger.words, for a page that takes words out of the viewer (Replies' report).
  function ledgerWords(text, project) {
    if (typeof document === "undefined") return String(text || "");
    const box = document.createElement("div");
    box.innerHTML = ledgerText(text, project);
    for (const el of box.querySelectorAll("span.idref")) el.textContent = el.classList.contains("on") ? ((el.querySelector(".idref-t") || el).textContent) : "another item";
    for (const el of box.querySelectorAll("img")) el.remove();
    return box.textContent.replace(/\s+/g, " ").trim();
  }
  // A page can paint before its ledgers are read (the review cards do), so a code left unresolved is upgraded in place
  // the moment a read lands rather than sitting there as a dead token.
  // 0.142.0: a code drawn before the lists were read is read on the list its written word names (data-refwd) when that
  // list has it, and that word, written right before the chip, folds into it as on a drawing made after the read
  // (foldListWords); then chips that would read the same are told apart (apartDOM)
  function repaintRefs(root) {
    for (const el of (root || document).querySelectorAll("span.idref[data-ref]:not(.on)")) {
      const wd = el.dataset.refwd || "", byWord = wd ? ledgerOfWord(wd, el.dataset.ref) : "";
      const pj = byWord || el.dataset.refpj || "";
      if (!findRef(el.dataset.ref, pj)) continue;
      const t = el.previousSibling;
      if (byWord && t && t.nodeType === 3) {
        const m = /(^|[\s(])([a-z][a-z-]*)(?:'s)?\s+$/i.exec(t.nodeValue);
        if (m && m[2].toLowerCase() === wd) t.nodeValue = t.nodeValue.slice(0, m.index + m[1].length);
      }
      el.outerHTML = refHTML(el.dataset.ref, pj);
    }
    apartDOM(root || document);
  }
  // BV.ledger.settle(root) (0.128.4, Replies): once the ledgers are read, a code no read ledger answers to alone (one on a
  // list this page did not read, or one two lists share and its line does not say which) reads as words, never as the code.
  // A page calls it after its repaint; a page that does not call it draws what it drew before.
  function settleRefs(root) {
    if (!LEDGER.size) return;
    for (const el of (root || document).querySelectorAll("span.idref[data-ref]:not(.on):not(.unsettled)")) {
      if (findRef(el.dataset.ref, el.dataset.refpj || "")) continue;
      el.classList.add("unsettled"); el.textContent = "another item"; el.title = "an item on a list this page does not show";
    }
  }
  // one read, shared, for a page that renders ledger text without loading the ledgers itself
  let LEDGER_PRIMED = null;
  function primeLedgers() {
    return LEDGER_PRIMED || (LEDGER_PRIMED = dayLoad().then(j => { learnLedger(j); return j; }).catch(() => null));
  }


  // ---- a box that grows with what is written in it (2026-09-18) ----
  // 2026-09-18: an extended answer on a review card needed more room for the response. Every box a sentence goes into carries `class="grow"`: two lines to start where it is a reply, taller
  // as the text is, up to half the window and then it scrolls, and no cap on the words. Enter makes a newline;
  // Ctrl+Enter (Cmd+Enter) sends, wherever sending is one thing -- a box inside a form submits it, and a page whose
  // send is a choice (the review cards' three presses) wires its own.
  function growBox(ta) {
    if (!ta) return;
    const cap = Math.max(120, Math.round(window.innerHeight * 0.5));
    ta.style.height = "auto";
    const want = ta.scrollHeight + 2;
    ta.style.height = Math.min(want, cap) + "px";
    ta.style.overflowY = want > cap ? "auto" : "hidden";
  }
  const growOf = e => (e && e.target && e.target.closest) ? e.target.closest("textarea.grow") : null;
  document.addEventListener("input", e => growBox(growOf(e)));
  document.addEventListener("focusin", e => growBox(growOf(e)));
  document.addEventListener("keydown", e => {
    const ta = growOf(e);
    if (!ta || e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
    const f = ta.closest("form"); if (!f) return;
    e.preventDefault();
    if (f.requestSubmit) f.requestSubmit(); else f.dispatchEvent(new Event("submit", { cancelable: true, bubbles: true }));
  });

  // ---- where an item came from, in words; the two finding tags off the card (0.58.0) ----
  // 2026-10-02, on that evening's cards: the `#source:extended-rounds-2026-10` and `#key:er-2026-10-S5` tags were drawn
  // as chips in the card. They are the producer's bookkeeping (tasks.py files and finds findings by them), never the owner's
  // reading line. So no card draws them: the source becomes one small muted line at the card's foot in plain words
  // ("from: the extended rounds audit, October 2026"), and the key is not shown at all. The tags stay in the file.
  const INTERNAL_TAG = /^(source|key):/;
  const SOURCE_WORDS = { "extended-rounds": "the extended rounds audit", "night-agent": "the night agent", [ownerSlug]: "you",
    chat: "a chat with Claude", "claude-code": "Claude", "import-checkup": "a transcript intake", "brain-lint": "the brain lint check",
    dispatcher: "the dispatcher", builder: "a build session", rounds: "rounds", review: "the review page", handoff: "a handoff",
    librarian: "the librarian", "pf-app-agent": "the PF App agent", boot: "the session start", gardener: "the gardener" };
  const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
  function sourceWords(slug) {
    const s = String(slug || "").trim(); if (!s) return "";
    const m = /^(.*?)(?:-v?(\d[\d.-]*))?$/.exec(s), base = m[1] || s, tail = m[2] || "";
    let words = SOURCE_WORDS[base] || base.replace(/[-_]+/g, " ");
    const ym = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(tail);
    if (ym) words += `, ${ym[3] ? +ym[3] + " " : ""}${MONTHS[+ym[2] - 1] || ym[2]} ${ym[1]}`;
    else if (/^\d+$/.test(tail)) words += ` (run ${tail})`;
    else if (tail) words += ` ${tail}`;
    return words;
  }
  const sourceOf = i => (i && i.source) || ((i && i.tags) || []).map(String).filter(t => t.startsWith("source:")).map(t => t.slice(7))[0] || "";
  // the tag chips a card may show: everything but the two finding tags
  // 0.128.7 (the words pass): a tag reads as words ("checklist", "test steps"), never "#..."; a tag that carries a value
  // after a colon ("call:ana-vale", like source: and key:) is a tool's bookkeeping and is not shown
  // 0.128.9 (the second looks: 17 open items had their call tag hidden, and 11 of them never say in their words that they
  // are for a call): a call tag ("call:ana-vale") reads "for the call with Ana Vale", the person as the card names
  // them; a tag's words keep the brain's capitals ("pf-app" reads "PF app")
  // 0.139.0 (the second look at 0.139.0: Projects said "for the call with Bruno Reyes" while Today listed him under Calls
  // to book): a talk's tag reads "to talk over with", which holds whether or not a call is booked
  const callTagWords = (v, talk) => `${talk ? "to talk over with" : "for the call with"} ${String(v || "").split("+").filter(Boolean).map(personWords).join(" and ")}`;
  const tagChips = (tags, o = {}) => (tags || []).map(String).map(t => t.replace(/^#/, "")).filter(t => !INTERNAL_TAG.test(t) && (!t.includes(":") || /^call:./.test(t)))
    .map(t => /^call:/.test(t) ? `<span class="tag calltag" data-call="${esc(t.slice(5))}"${o.talk ? ` data-talk="1"` : ""} title="what this item is for">${esc(callTagWords(t.slice(5), o.talk))}</span>`
      : `<span class="tag" title="a tag on this item">${esc(slugWords(t))}</span>`).join("");
  // the foot line; empty when the item names no source.
  // 0.128.4 (the Replies review, principle 7: where something came from is said in his words or not said): the line is
  // drawn only for a source he would name that way himself (you, a chat with Claude, Claude, a call, the rounds, the review
  // page); an agent's or a script's name for itself, or a slug no one wrote words for, draws no line. sourceWords keeps
  // every name for the pages that sort by what filed a thing (From Claude).
  const SAID_SOURCES = { [ownerSlug]: "you", chat: "a chat with Claude", "claude-code": "Claude", "import-checkup": "a call", rounds: "the rounds", review: "the review page" };
  const provLine = i => {
    const s = String(sourceOf(i) || "").trim(), base = (/^(.*?)(?:-v?\d[\d.-]*)?$/.exec(s) || [])[1] || s, w = SAID_SOURCES[base];
    return w ? `<div class="prov" title="where this item came from">from: ${esc(w)}</div>` : "";
  };

  // 0.128.5 (the Replies review, principle 6: nothing looks pressable that is not, and every name opens what it names): a
  // person on a card is drawn as plain words first (unchecked); personFill, in the fill watcher below, reads the brain's
  // people cards once per page (GET /api/people) and makes each one the brain holds a card for a link to that card on the
  // People page (has-card), and each one with no card plain words for good (no-card), which no press answers. Until 0.128.4
  // every person chip looked like a press, and on Replies and Battery none of them opened anything.
  // 0.128.7 (the words pass): a person's name is capitalized ("Ana Vale", not "ana vale")
  // 0.128.9: a person reads as the card's name (CARD_NAMES; a card's file named for a company reads as its person, "ana-acme" is "Ana
  // (Acme Co)"), and one with no card as the slug's words with the brain's capitals, a name's first letter raised
  const personWords = s => { const c = cardName(String(s || "")); if (c) return c;
    return String(s || "").split(/[-_\s]+/).filter(Boolean).map(w => WORDS[w.toLowerCase()] || CARD_WORDS.get(w.toLowerCase()) || w[0].toUpperCase() + w.slice(1)).join(" "); };
  const personChips = i => (i.people || []).map(s => `<span class="badge person unchecked" data-person="${esc(s)}" title="this item is about ${esc(personWords(s))}">${esc(personWords(s))}</span>`).join("");
  // a handle on an item ("@member") as the person: the owner is "you", Claude is Claude, anyone else the first name their
  // card writes (Ana), else the handle with its first letter raised, as a name is written
  const handleWords = h => { const s = String(h || "").replace(/^@/, ""); if (!s) return "";
    const low = s.toLowerCase(); if (low === "claude") return "Claude";
    for (const [slug, n] of CARD_NAMES) { if (slug === low || slug.split("-")[0] === low) { const f = chipName(n).split(" ")[0]; if (f.toLowerCase() === low || slug === low) return f; } }
    return CARD_WORDS.get(low) || WORDS[low] || s[0].toUpperCase() + s.slice(1); };
  let PEOPLE_CARDS = null;
  const peopleCards = () => PEOPLE_CARDS || (PEOPLE_CARDS = fetch("/api/people", { cache: "no-store" }).then(r => r.ok ? r.json() : null)
    .then(j => { const rows = ((j && j.people) || []).filter(p => p && p.slug);
      for (const p of rows) PEOPLE_INFO.set(String(p.slug), { name: p.name || p.slug, blip: String(p.blip || "").trim() });   // 0.141.0
      return new Map(rows.map(p => [String(p.slug), p.name || p.slug])); }).catch(() => new Map())
    .then(m => {   // 0.128.7: the names a file's name or a title capitalizes (nameWords): each card's first name, and the owner's
      const n = new Set([String(OWNER).replace(/^@/, "").toLowerCase()].filter(x => x && x !== "me"));
      for (const [slug, name] of m) {
        CARD_NAMES.set(slug, name);
        for (const w of String(name || "").match(/[A-Za-z][A-Za-z'-]*/g) || []) if (/[A-Z]/.test(w)) CARD_WORDS.set(w.toLowerCase(), w);   // 0.128.9: as the card writes it
        const first = String(name || slug).split(/[\s(]+/)[0].toLowerCase(); if (first.length > 1) n.add(first); n.add(String(slug).split("-")[0].toLowerCase());
      }
      NAMES = n; return m;
    }));
  function personFill(root) {
    const els = [...(root || document).querySelectorAll(".badge.person.unchecked[data-person]:not([data-pchecked])")]; if (!els.length) return;
    for (const e of els) e.dataset.pchecked = "1";
    peopleCards().then(cards => {
      for (const e of els) {
        if (!e.isConnected) continue;
        const slug = e.dataset.person, name = cards.get(slug);
        if (!name) { e.classList.remove("unchecked"); e.classList.add("no-card"); e.textContent = personWords(slug); e.title = `this item is about ${personWords(slug)}; there is no card for them in this brain`; continue; }
        const a = document.createElement("a");
        a.className = "badge person has-card"; a.dataset.person = slug; a.href = `/people?open=${encodeURIComponent(slug)}`;
        a.title = `open ${name} on the People page`; a.textContent = chipName(name) + (e.textContent.includes(" · ") ? " · " + e.textContent.split(" · ").slice(1).join(" · ") : "");   // 0.128.9: the card's name
        e.replaceWith(a);
      }
    });
  }
  // 0.128.9: a call tag drawn before the cards were read names the person again once they are
  function callTagFill(root) {
    const els = [...(root || document).querySelectorAll(".tag.calltag[data-call]:not([data-named])")]; if (!els.length) return;
    for (const e of els) e.dataset.named = "1";
    peopleCards().then(() => { for (const e of els) if (e.isConnected) e.textContent = callTagWords(e.dataset.call, e.dataset.talk === "1"); });
  }
  // a person with a card opens it: on People in place (its own openPerson), anywhere else on the People page. One handler
  // for every page, ahead of the pages' own (capture), so a chip with no card answers no press on any of them.
  // Anywhere except
  // People, the card opens in the side panel, laid out for side reading (the person card's side view, drawerPerson below),
  // with its press to the full card; a modified press still opens the People page in a new tab, as any link
  function personOpen(slug) {
    if (pcEl) { clearTimeout(pcShow); pcEl.hidden = true; }   // the press stops the hover's box, which a press never reaches
    if (pageId() === "people" && typeof window.openPerson === "function") { window.openPerson(slug); return; }
    drawerOpen(`people/${slug}.md`);
  }
  if (typeof document !== "undefined") document.addEventListener("click", e => {
    const pc = e.target && e.target.closest && e.target.closest(".badge.person[data-person], .personlink[data-person]"); if (!pc) return;
    if (pc.classList.contains("unchecked") || pc.classList.contains("no-card")) { e.preventDefault(); e.stopImmediatePropagation(); return; }
    e.stopImmediatePropagation();
    if (pc.tagName === "A" && (e.ctrlKey || e.metaKey || e.shiftKey || e.button)) return;   // a new tab, as any link
    e.preventDefault(); personOpen(pc.dataset.person);
  }, true);

  // ---- a person, one component on every page (0.141.0, 2026-12-03, brain-viewer T-0524) ----
  // Every name that stands for a
  // person with a card (a chip on an item, a link to their card in a document, a name a prep writes, a person on the call
  // page) shows the card's blip on hover and, pressed, opens the card (personOpen, above). BV.personMark(root, scope)
  // makes the names a prep writes in plain words into those links: every card's full name, and a first name when one card
  // holds it (among the people in the scope first: the prep's participants and the people it links, then among every
  // card), the first time each person is named in a paragraph, a line or a heading, so a paragraph is not underlined end
  // to end. Words that are a name and an ordinary word ("Will") are left alone unless the person is in the scope.
  const PERSON_HOVER = ".badge.person.has-card[data-person], a.personlink[data-person]:not(.pc), a.wikilink[data-wikilink^='people/']";
  const personSlugOf = el => (el && el.dataset && (el.dataset.person
    || ((/^people\/([a-z0-9]+(?:-[a-z0-9]+)*)(?:\.md)?(?:#.*)?$/.exec(el.dataset.wikilink || "") || [])[1]))) || "";
  let pcEl = null, pcHide = 0, pcShow = 0;
  function personCardEl() {
    if (pcEl) return pcEl;
    pcEl = document.createElement("div"); pcEl.className = "gl-card pcard-hover"; pcEl.hidden = true;
    document.body.appendChild(pcEl);
    pcEl.addEventListener("mouseenter", () => clearTimeout(pcHide));
    pcEl.addEventListener("mouseleave", personHoverHide);
    return pcEl;
  }
  function personHoverHide() { clearTimeout(pcShow); clearTimeout(pcHide); pcHide = setTimeout(() => { if (pcEl) pcEl.hidden = true; }, 160); }
  async function personHoverShow(el) {
    const slug = personSlugOf(el); if (!slug) return;
    await peopleCards();
    const info = PEOPLE_INFO.get(slug);
    if (!info || !el.isConnected || !el.matches(":hover")) return;
    const c = personCardEl();
    c.innerHTML = `<div class="gh"><b>${esc(chipName(info.name))}</b></div>` + (info.blip ? `<p class="gd">${esc(info.blip)}</p>` : `<p class="gd meta">No blip on this card yet.</p>`);
    c.hidden = false;
    const r = el.getBoundingClientRect(), w = c.offsetWidth, h = c.offsetHeight;
    const x = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let y = r.bottom + 8; if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 8);
    c.style.left = x + "px"; c.style.top = y + "px";
  }
  if (typeof document !== "undefined") {
    document.addEventListener("mouseover", e => {
      const el = e.target && e.target.closest && e.target.closest(PERSON_HOVER); if (!el) return;
      clearTimeout(pcHide); clearTimeout(pcShow); pcShow = setTimeout(() => personHoverShow(el), 140);
    });
    document.addEventListener("mouseout", e => { if (e.target && e.target.closest && e.target.closest(PERSON_HOVER)) personHoverHide(); });
    document.addEventListener("click", () => { clearTimeout(pcShow); if (pcEl) pcEl.hidden = true; }, true);
    document.addEventListener("keydown", e => { if (e.key === "Escape" && pcEl) pcEl.hidden = true; });
  }
  const PERSON_MARK_SKIP = ".ch,.tx,[data-livebox],a,button,code,pre,kbd,textarea,input,select,option,script,style,svg,h1,h2,h3,.badge,.tag,.id,.filelink,.must,[data-open],[data-person],[data-wikilink],[contenteditable],.no-person";
  // 0.149.0: the words here are ordinary ones that are also first names; a brain whose people have others lists them in
  // its settings, `person_mark_common` (read with the settings, below), so no brain's people are written into the code
  const PERSON_MARK_COMMON = new Set(["Will", "May", "Mark", "Hope", "Grant", "Rose", "June", "Art", "Joy", "Faith", "Chase", "Hunter"]);
  const PERSON_BLOCK = "p,li,h4,h5,h6,dd,dt,td,th,blockquote,summary,label";
  // the people a prep is about, from its frontmatter: participants, introduces and person (a prep's text)
  function prepScope(text) {
    const fm = /^---\n([\s\S]*?)\n---/.exec(String(text || "").replace(/\r\n/g, "\n")); if (!fm) return [];
    const out = [];
    for (const k of ["participants", "introduces", "person"]) {
      const m = new RegExp("^" + k + ":\\s*(.+)$", "m").exec(fm[1]); if (!m) continue;
      m[1].replace(/^\[|\]$/g, "").split(",").map(s => s.trim().replace(/^["']|["']$/g, "")).filter(Boolean).forEach(s => out.push(s));
    }
    return out;
  }
  async function personMark(root, scope) {
    if (!root || typeof document === "undefined") return 0;
    await peopleCards();
    const own = await prefs();                       // 0.149.0: the owner's own names that are ordinary words
    const common = new Set([...PERSON_MARK_COMMON, ...(Array.isArray(own.person_mark_common) ? own.person_mark_common.map(String) : [])]);
    if (!root.isConnected) return 0;
    const inScope = new Set((scope || []).map(String).filter(s => PEOPLE_INFO.has(s)));
    root.querySelectorAll("a.wikilink[data-wikilink^='people/'], [data-person]").forEach(a => { const s = personSlugOf(a); if (PEOPLE_INFO.has(s)) inScope.add(s); });
    const names = new Map(), firstAll = new Map(), firstIn = new Map();
    const text = root.textContent || "";
    const fullOf = info => chipName(info.name).replace(/\s*\(.*$/, "").trim();
    const firstsOf = (slug, info) => new Set([fullOf(info).split(/\s+/)[0], slug.split("-")[0].replace(/^./, c => c.toUpperCase())]);
    const addFirst = (map, f, slug) => { if (f && f.length > 1 && /^[A-Z][a-z]/.test(f)) map.set(f, map.has(f) && map.get(f) !== slug ? null : slug); };
    for (const [slug, info] of PEOPLE_INFO) {
      const full = fullOf(info);
      if (full.includes(" ")) { names.set(full, slug); if (text.includes(full)) inScope.add(slug); }
      for (const f of firstsOf(slug, info)) addFirst(firstAll, f, slug);
    }
    for (const slug of inScope) for (const f of firstsOf(slug, PEOPLE_INFO.get(slug))) addFirst(firstIn, f, slug);
    const owner = String(OWNER || "").replace(/^@/, "").toLowerCase();
    const firstOk = f => f.toLowerCase() !== owner && !names.has(f);
    for (const [f, slug] of firstIn) if (slug && firstOk(f)) names.set(f, slug);
    for (const [f, slug] of firstAll) if (slug && firstOk(f) && !firstIn.has(f) && !common.has(f)) names.set(f, slug);
    if (!names.size) return 0;
    const src = "\\b(" + [...names.keys()].sort((a, b) => b.length - a.length).map(reEsc).join("|") + ")\\b";
    const reOne = new RegExp(src), reAll = new RegExp(src, "g");
    const seenBy = new Map();
    const seenOf = blk => { let s = seenBy.get(blk); if (!s) seenBy.set(blk, s = new Set()); return s; };
    root.querySelectorAll("a.wikilink[data-wikilink^='people/']").forEach(a => seenOf(a.closest(PERSON_BLOCK) || root).add(personSlugOf(a)));
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: n => {
      const p = n.parentElement; if (!p || p.closest(PERSON_MARK_SKIP)) return NodeFilter.FILTER_REJECT;
      return reOne.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP; } });
    const nodes = []; while (walker.nextNode()) nodes.push(walker.currentNode);
    let made = 0;
    for (const n of nodes) {
      const seen = seenOf(n.parentElement.closest(PERSON_BLOCK) || root), s = n.nodeValue;
      let m, last = 0, frag = null; reAll.lastIndex = 0;
      while ((m = reAll.exec(s))) {
        const slug = names.get(m[1]); if (!slug || seen.has(slug)) continue;
        seen.add(slug); frag = frag || document.createDocumentFragment();
        frag.appendChild(document.createTextNode(s.slice(last, m.index)));
        const a = document.createElement("a"); a.className = "personlink"; a.dataset.person = slug;
        a.href = `/people?open=${encodeURIComponent(slug)}`; a.textContent = m[1];
        frag.appendChild(a); last = m.index + m[1].length; made++;
      }
      if (frag) { frag.appendChild(document.createTextNode(s.slice(last))); n.replaceWith(frag); }
    }
    return made;
  }

  // 0.141.0: ?peek=<a brain path> opens that file in the side panel once the page is up (the Anatomy page's preview of
  // the person card's side view uses it; any page answers it)
  if (typeof location !== "undefined" && typeof window !== "undefined") {
    const pk = new URLSearchParams(location.search).get("peek");
    if (pk) window.addEventListener("load", () => setTimeout(() => drawerOpen(pk), 400));
  }

  // one ledger mutation -> PUT /api/tasks?project=… (the server calls tasks.py: clock-stamped, validated, logged)
  async function ledgerAct(project, payload) {
    const r = await fetch(`/api/tasks?project=${encodeURIComponent(project)}`, { method: "PUT", headers: { "Content-Type": "application/json" }, body: JSON.stringify(payload) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.undo) undoToast(j.undo, UNDO_SAY[payload.action] || "Written.");   // 0.71.0: every press has a way back today
    return { ok: r.ok, status: r.status, json: j,
             message: !r.ok ? "refused: " + (j.error || r.status) : j.proposed ? proposedText(j) : `${j.id} ${payload.action} · written to the ledger and logged` };
  }

  // ---- a way back from every press, for the rest of the day (0.71.0, the Today direction rule 3) ----
  // The server keeps each answer, done, hold, note and reopen press as the item stood before it (GET /api/today/undo), and
  // a press answers with its number. A small bar at the bottom of the window then offers the undo, and the day's presses behind one
  // more press, each with its own undo and, on an answered question, a change of answer that opens its choices again.
  // POST /api/today/undo puts the item back through tasks.py and sends the undo to the session as a batch of its own. At
  // midnight the server starts a new day's file, so the presses before it are final. A page that redraws itself after an
  // undo registers through BV.undo.onChange; a page that registers nothing is reloaded.
  const UNDO = { bar: null, timer: 0, hooks: [] };
  const UNDO_SAY = { answer: "Answered.", done: "Done.", hold: "Held for a few days.", note: "Replied.", reopen: "Reopened.", steps: "Step marked." };   // 0.86.0: a tick
  const UNDO_VERB = { answered: "answered", done: "done", held: "held", note: "noted", reopened: "reopened", step: "ticked a step on" };
  const undoOnChange = fn => { if (typeof fn === "function") UNDO.hooks.push(fn); };
  async function undoChanged(res) {
    if (!UNDO.hooks.length) { location.reload(); return; }
    for (const fn of UNDO.hooks) { try { await fn(res); } catch (e) {} }
    try { refreshBadges(); } catch (e) {}
  }
  async function undoPost(body) {
    try {
      const r = await fetch("/api/today/undo", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      return { ok: r.ok, json: j, message: r.ok ? (j.message || "Taken back.") : "Not undone: " + (j.error || r.status) };
    } catch (e) { return { ok: false, json: {}, message: "Not undone: " + e.message }; }
  }
  async function undoLoad() {
    try { const r = await fetch("/api/today/undo"); const j = await r.json(); return r.ok ? j : { presses: [], error: j.error }; }
    catch (e) { return { presses: [], error: e.message }; }
  }
  // the day's presses as rows: when, what, the item's words, undo; an answered question's newest press also offers a change
  function undoListHTML(d) {
    const ps = (d && d.presses) || [];
    if (!ps.length) return `<p class="meta ub-none">${d && d.error ? esc("Could not read today's presses: " + d.error) : "No presses yet today."}</p>`;
    const newest = new Set(), seen = new Set();
    for (const p of ps) { const k = p.ledger + "/" + p.id; if (p.undone || seen.has(k)) continue; newest.add(p.n); seen.add(k); }
    return `<ol class="ub-rows">${ps.map(p => {
      const said = p.said && p.action !== "done" && p.action !== "reopened" ? `<span class="meta ub-said">${esc(p.said.length > 70 ? p.said.slice(0, 68) + "…" : p.said)}</span>` : "";
      const chg = !p.undone && newest.has(p.n) && p.kind === "question" && p.mark === "a"
        ? `<button type="button" class="btn" data-undo-chg="${p.n}" title="pick another answer; the new one goes to the session like any press">change answer</button>` : "";
      return `<li class="ub-row${p.undone ? " gone" : ""}" data-n="${p.n}"><span class="ub-at">${esc(String(p.at || "").slice(11))}</span><span class="ub-v">${esc(UNDO_VERB[p.action] || p.action)}</span>
        <span class="ub-t">${ledgerText(p.text || "", p.project)}${said}</span>
        <span class="ub-do">${p.undone ? `<span class="meta">undone ${esc(String(p.undone).slice(11))}</span>`
          : `<button type="button" class="btn" data-undo-n="${p.n}" title="put the item back as it stood before this press (and before any later press on it today)">undo</button>`}${chg}</span>
        <div class="ub-chg" hidden></div></li>`;
    }).join("")}</ol>`;
  }
  async function undoListPaint(box) {
    box.innerHTML = `<p class="meta ub-none">Reading today's presses…</p>`;
    const d = await undoLoad();
    box.innerHTML = undoListHTML(d);
    box._undo = d;
  }
  // one wiring for any box that holds the list (the bar's and the outbox's)
  function undoListWire(box, say) {
    box.addEventListener("click", async e => {
      const u = e.target.closest("button[data-undo-n]");
      if (u) {
        e.preventDefault(); u.disabled = true;
        const res = await undoPost({ n: +u.dataset.undoN });
        if (say) say(res.message);
        if (res.ok) { await undoChanged(res); await undoListPaint(box); } else u.disabled = false;
        return;
      }
      const c = e.target.closest("button[data-undo-chg]");
      if (c) {
        e.preventDefault();
        const row = c.closest("li.ub-row"), p = ((box._undo && box._undo.presses) || []).find(x => String(x.n) === c.dataset.undoChg); if (!p || !row) return;
        const q = { id: p.id, project: p.project, text: p.fullText || p.text, options: p.options, links: p.links };
        const pane = row.querySelector(".ub-chg");
        pane.innerHTML = `<div class="press">${choiceButtons(q, p.project, "undo-pick")}</div>
          <form class="ub-write" data-q="${esc(p.id)}" data-project="${esc(p.project)}"><textarea class="grow" rows="1" placeholder="another answer, in your words"></textarea><button class="btn" type="submit">answer</button></form>`;
        pane.hidden = !pane.hidden;
        return;
      }
      const k = e.target.closest("button[data-undo-pick]");
      if (k) { e.preventDefault(); k.disabled = true; await undoRepick(box, k.dataset.project, k.dataset.q, k.dataset.undoPick, say); }
    });
    box.addEventListener("submit", async e => {
      const f = e.target.closest("form.ub-write"); if (!f) return;
      e.preventDefault(); e.stopPropagation();
      const t = f.querySelector("textarea").value.trim(); if (!t) return;
      await undoRepick(box, f.dataset.project, f.dataset.q, t, say);
    });
  }
  async function undoRepick(box, project, id, text, say) {
    const res = await ledgerAct(project, { action: "answer", id, text, by: OWNER });
    if (say) say(res.ok ? `Answer changed to "${text}".` : res.message);
    if (res.ok) { await undoChanged(res); await undoListPaint(box); }
  }
  function undoBarEl() {
    if (UNDO.bar || !document.body) return UNDO.bar;
    const d = document.createElement("div");
    d.className = "undobar"; d.hidden = true; d.setAttribute("role", "status");
    d.innerHTML = `<span class="ub-say"></span><span class="ub-btns"></span><button type="button" class="btn ub-x" data-undo-bar="close" aria-label="close" title="close">×</button><div class="ub-list" hidden></div>`;
    document.body.appendChild(d);
    UNDO.bar = d;
    const say = m => { d.querySelector(".ub-say").textContent = m; };
    d.addEventListener("click", async e => {
      const b = e.target.closest("button[data-undo-bar]"); if (!b) return;
      e.preventDefault();
      if (b.dataset.undoBar === "close") { d.hidden = true; return; }
      if (b.dataset.undoBar === "list") { const l = d.querySelector(".ub-list"); l.hidden = !l.hidden; if (!l.hidden) await undoListPaint(l); return; }
      b.disabled = true;
      const res = await undoPost({ n: +b.dataset.n });
      say(res.message);
      if (res.ok) { b.remove(); await undoChanged(res); } else b.disabled = false;
    });
    undoListWire(d.querySelector(".ub-list"), say);
    d.addEventListener("mouseenter", () => clearTimeout(UNDO.timer));
    d.addEventListener("mouseleave", undoBarLater);
    return d;
  }
  function undoBarLater() {
    clearTimeout(UNDO.timer);
    UNDO.timer = setTimeout(() => { const d = UNDO.bar; if (d && d.querySelector(".ub-list").hidden) d.hidden = true; }, 15000);
  }
  function undoToast(n, what) {
    const d = undoBarEl(); if (!d || !n) return;
    d.querySelector(".ub-say").textContent = what;
    d.querySelector(".ub-btns").innerHTML = `<button type="button" class="btn" data-undo-bar="undo" data-n="${esc(n)}" title="put it back as it was; the session is told">undo</button><button type="button" class="btn" data-undo-bar="list" title="every press made today, each with its undo">today's presses</button>`;
    d.querySelector(".ub-list").hidden = true;
    d.hidden = false;
    undoBarLater();
  }

  // ---- a question whose choices are pictures (0.71.0, the Today direction rule 3, viewer T-0308 item 3) ----
  // When each named choice is a picture -- the option names an image file in the brain, or the question links one image
  // per choice (matched by the choice's word in the file's name, or in order when the counts agree) -- the presses are
  // thumbnails of those pictures with the choice's words under each. Every other question keeps its plain presses.
  const PIC_RE = /\.(png|jpe?g|gif|webp|svg)$/i;
  const PIC_IN = /([^\s|"'()]+\.(?:png|jpe?g|gif|webp|svg))(?![\w.])/i;
  const picPath = l => { const wl = /^\[\[(.+)\]\]$/.exec(String(l || "").trim()); const t = (wl ? wl[1].split("|")[0] : String(l || "")).split("#")[0].trim(); return PIC_RE.test(t) ? t : ""; };
  function choicePictures(q, ch) {
    if (!q || !ch || !ch.length) return null;
    const raw = q.options ? String(q.options).split("|").map(x => x.trim()).filter(Boolean) : [];
    const imgs = (q.links || []).map(picPath).filter(Boolean);
    const out = ch.map((c, k) => {
      const m = PIC_IN.exec(raw[k] || c); if (m) return m[1];
      const tok = String(c).toLowerCase().replace(/^(option|layout|choice|version|picture|image|design)\s+/, "").trim();
      if (!tok || /\s/.test(tok)) return "";
      return imgs.find(p => p.split("/").pop().toLowerCase().replace(PIC_RE, "").split(/[^a-z0-9]+/).includes(tok)) || "";
    });
    if (out.every(Boolean) && new Set(out).size === out.length) return out;
    if (imgs.length === ch.length && out.every(x => !x)) return imgs;
    return null;
  }
  const choiceWords = (c, path) => String(c).replace(new RegExp(PIC_IN.source, "ig"), "").replace(/\s+/g, " ").trim() || path.split("/").pop().replace(PIC_RE, "");
  function choiceButtons(q, p, attr) {
    const ch = choices(q); if (!ch) return "";
    const pics = choicePictures(q, ch);
    return ch.map((c, k) => pics
      ? `<button type="button" class="btn choice pic" data-${attr}="${esc(c)}" data-q="${esc(q.id)}" data-project="${esc(p)}" title="${esc(choiceWords(c, pics[k]))}"><img src="/api/image?path=${encodeURIComponent(pics[k])}" alt="" loading="lazy"><span>${esc(choiceWords(c, pics[k]))}</span></button>`
      : `<button type="button" class="btn choice" data-${attr}="${esc(c)}" data-q="${esc(q.id)}" data-project="${esc(p)}">${esc(c)}</button>`).join("");
  }

  // ---- the note box (2026-09-10, ledger T-0078 + T-0077; on every task row 2026-09-18, T-0193) ----
  // 2026-09-10: a task waiting on the owner is not always a box to tick -- sometimes the answer is a sentence, and ticking it
  // would close work that is not done. A note writes the item's `note:` line through the same tasks.py the checkboxes
  // use (POST /api/reply composes it and stamps the date) and LEAVES THE ITEM OPEN. A checkbox may carry one along:
  // whatever is sitting in the box is written first, then the item closes.
  // 2026-09-18, T-0193 -- some tasks had no place to leave a note, which left no way to say what to do about
  // them. The box used to appear only on an OPEN task of the owner's, so a task on Claude, or one already
  // closed, had nowhere to say anything. Every task row has it now; only a question is left out, because a question is
  // answered in its own box and the answer is a different field.
  // 0.127.0: extra is html put before the reply press (the task card's attach control)
  const replyBox = (i, p, extra) => `<form class="replyrow" data-reply="${esc(i.id)}" data-project="${esc(p)}"${i.ledger ? ` data-ledger="${esc(i.ledger)}"` : ""}>
      <textarea class="grow" rows="1" placeholder="reply, or paste a picture; the item stays as it is" title="Enter makes a new line; Ctrl+Enter (Cmd+Enter) sends the reply; a pasted picture is kept in the brain and drawn under it"></textarea>${extra || ""}<button class="btn" type="submit">reply</button></form>`;   // 0.94.0: the owner, 10/26: call it reply
  // the note under the row, without a reload (T-0193): the line the server composed is put straight into the row's own
  // `keep` block, which is the same element a repaint would draw. An empty answer changes nothing.
  function showNote(form, note) {
    const li = form && form.closest("li"); if (!li || !note) return;
    let keep = li.querySelector(".keep:not(.ans)");   // 0.128.4: never an answered question's answer line
    if (!keep) {
      keep = document.createElement("div");
      keep.className = "keep";
      form.parentNode.insertBefore(keep, form);
    }
    // 0.90.0 (T-0354): drawn the way a repaint draws it, so a picture in the note shows at once
    const html = noteBlock(note, form.dataset.project || "");
    if (html) keep.outerHTML = html; else keep.innerHTML = `<span class="kicker">note</span> ${esc(note)}`;
  }
  // ---- a picture pasted into a note box (0.90.0, brain-viewer T-0354) ----
  // The note box under an item (Today, the thread page, the workspace's item and its Notes box) takes a pasted picture
  // the way the notepad and the chat's message box do: the bytes go to the brain first through POST /api/paste (kind
  // "item-note", a dated name in thoughts/notepad/), and the box then carries ![picture](<path>) where the cursor is, so
  // the note written to the ledger names a real file and every page that draws the note draws the picture. 0.127.0: on
  // every card, Projects included (whose rows were attach.js hosts and linked a pasted picture onto the item); attach.js
  // takes a paste into a question's answer box only. The quest log wires its own boxes. In a team copy the server refuses to keep the picture and the
  // box says so in one line.
  function noteSay(form, text) {
    let el = form.querySelector(".npaste");
    if (!el) { el = document.createElement("span"); el.className = "npaste"; form.appendChild(el); }
    el.textContent = text;
  }
  async function notePaste(ta, files) {
    const form = ta.closest("form");
    for (const f of files) {
      noteSay(form, `keeping ${f.name || "the picture"}…`);
      try {
        const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1] || ""); fr.onerror = () => rej(new Error("could not read the file")); fr.readAsDataURL(f); });
        const r = await fetch("/api/paste", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: f.name || "pasted.png", type: f.type, data, kind: "item-note" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { noteSay(form, "the picture was not kept: " + (j.error || r.status)); return; }
        const tag = `![picture](${j.path})`, at = ta.selectionStart == null ? ta.value.length : ta.selectionStart, end = ta.selectionEnd == null ? at : ta.selectionEnd;
        const before = ta.value.slice(0, at), after = ta.value.slice(end);
        const lead = before && !/\s$/.test(before) ? " " : "", tail = after && !/^\s/.test(after) ? " " : "";
        ta.value = before + lead + tag + tail + after;
        const caret = (before + lead + tag + tail).length;
        try { ta.setSelectionRange(caret, caret); } catch (e) {}
        ta.dispatchEvent(new Event("input", { bubbles: true }));
        noteSay(form, "the picture is in the note; it is drawn under the note once you write it");
      } catch (err) { noteSay(form, "could not add the picture: " + err.message); return; }
    }
    ta.focus();
  }
  document.addEventListener("paste", e => {
    const ta = e.target && e.target.closest && e.target.closest("form[data-reply] textarea, form[data-notebox] textarea, form[data-thread-reply] textarea"); if (!ta) return;   // 0.94.0: the project's reply box too
    if (ta.closest("aside.quest")) return;
    const files = [...((e.clipboardData && e.clipboardData.items) || [])]
      .filter(i => i.kind === "file" && /^image\//.test(i.type || "")).map(i => i.getAsFile()).filter(Boolean);
    if (!files.length) return;            // words paste as words
    e.preventDefault();
    notePaste(ta, files);
  });
  async function replyAct(project, id, text, ledger) {
    const r = await fetch("/api/reply", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project, id, text, ledger: ledger || undefined }) });
    const j = await r.json().catch(() => ({}));
    if (r.ok && j.undo) undoToast(j.undo, "Replied.");          // 0.71.0: a reply can be taken back today
    return { ok: r.ok, status: r.status, json: j,
             message: !r.ok ? "refused: " + (j.error || r.status) : j.proposed ? proposedText(j)
                      : `${id} · your reply is on the ledger and the item stays as it is` };
  }
  // the words sitting in the reply box of whatever item this element belongs to (a checkbox carries them along)
  function pendingReply(el) {
    const li = el && el.closest("li"); const f = li && li.querySelector("form[data-reply]");
    const text = f ? f.querySelector("textarea").value.trim() : "";
    return text ? { form: f, id: f.dataset.reply, project: f.dataset.project, ledger: f.dataset.ledger, text } : null;
  }
  // one wiring for every page that renders ledger items: the reply box submits here, and a checkbox hands its pending
  // words over before it closes anything. `onDone` is the page's own refresh.
  function wireReplies(root, opts = {}) {
    (root || document).addEventListener("submit", async e => {
      const f = e.target.closest("form[data-reply]"); if (!f) return;
      if (f.closest("aside.quest")) return;   // the quest log floats over every page and wires its own boxes
      e.preventDefault();
      const ta = f.querySelector("textarea"), text = ta.value.trim(); if (!text) return;
      const btn = f.querySelector("button"); btn.disabled = true; ta.disabled = true;
      if (opts.status) opts.status("writing to the ledger…");
      const res = await replyAct(f.dataset.project, f.dataset.reply, text, f.dataset.ledger);
      ta.disabled = false; btn.disabled = false;
      if (res.ok) { ta.value = ""; showNote(f, res.json && res.json.note); if (opts.onDone) await opts.onDone(res); }
      // after the page has re-rendered, not before: a panel that redraws its status line would wipe the message
      if (opts.status) opts.status(res.message);
    });
    return { pending: pendingReply, reply: replyAct };
  }

  // ---- the steps on a task, and the note folded under them (0.86.0, 2026-10-16) ----
  // A task's `steps:` segment (skills/brain-tasks/tasks.py: `steps <id> --set | --tick N | --untick N`) is what its owner
  // does to finish it. Every page that draws an item draws them under its words as a numbered list with a tick box
  // each, before the chips and the note; on the pages where an item is acted on (Today, its thread page, the workspace)
  // an owner's open task ticks, and a tick goes through PUT /api/tasks like every other press: written to the ledger at
  // once, journaled for the day's undo, and sent to the session as its own batch line. Elsewhere the boxes are read-only.
  // The note sits under the steps; past NOTE_FOLD characters it is folded to its first line with a press to open it.
  const NOTE_FOLD = 200, NOTE_FIRST = 120;   // folded past NOTE_FOLD characters; the line shown is cut at NOTE_FIRST
  const stepsOf = i => Array.isArray(i && i.steps) ? i.steps.filter(s => s && String(s.text || "").trim()) : [];
  const stepsComplete = i => { const st = stepsOf(i); return st.length > 0 && st.every(s => s.done); };
  const stepsCount = (n, m) => n === m ? `all ${m} ticked` : `${n} of ${m} ticked`;
  // 0.93.0 (the easy-to-use rules 1 and 2): THE BOX IS THE ONLY TICK. Twice (10/21, 10/26) the owner pressed a step's
  // words to go where they said ("Read the draft's Decide-before-sending box", "Answer the five questions on the
  // overview"), the step ticked instead, and he unticked it within the minute. So the words are no longer a label
  // bound to the box: a link in them opens its place and the rest does nothing. A step that names a place (a markdown
  // link, a wikilink or a route in its words) also carries an open press at its right, the same place again as one
  // thumb-sized press on the phone.
  function stepPlace(text) {
    const t = String(text || "");
    let m = /\[([^\[\]]+)\]\(([^)\s]+)\)/.exec(t); if (m) return { target: m[2], label: m[1] };
    m = /\[\[([^\]|]+)(?:\|([^\]]*))?\]\]/.exec(t); if (m) return { target: m[1].trim(), label: (m[2] || "").trim() };
    m = new RegExp(ROUTE_SRC).exec(t); if (m && isRoute(m[0])) return { target: m[0], label: "" };
    return null;
  }
  function stepGoHTML(place) {
    if (!place) return "";
    const t = String(place.target || "").trim().replace(/^\.\//, "");
    if (isRoute(t)) return `<a class="stepgo routelink" href="${esc(t)}" title="open ${esc(routeTitle(t))}">open →</a>`;
    if (/^https?:\/\//i.test(t)) return `<a class="stepgo" href="${esc(t)}" target="_blank" rel="noopener" title="open ${esc(t)} in a new tab">open →</a>`;
    const path = t.split("#")[0], frag = t.split("#")[1] || "";
    if (/^[\w.\-][\w.\-\/~+@]*\.[a-z0-9]+$/i.test(path)) {
      if (isImage(path)) return `<span class="stepgo filelink" data-img="${esc(path)}" title="open the picture in the image viewer">open →</span>`;   // 0.128.4: no path under the pointer
      return `<span class="stepgo filelink" data-open="${esc(path)}"${frag ? ` data-frag="${esc(frag)}"` : ""} title="open ${esc(plainName(path))} beside the page">open →</span>`;
    }
    return "";
  }
  // 0.128.4: a step written with a bracket link and its label ([[target|label]]) is cut in two by the ledger tool, whose
  // step separator is the same bar: the line holds `[ ] Open [[target | [ ] label]], press ...` (found on two items on
  // 11/17; the cut is in skills/brain-tasks/tasks.py steps_list, not here). The halves are drawn as the one step they were
  // written as, the link whole with the label's words, and its box ticks or unticks both halves, each by its own number on
  // the ledger, so nothing the ledger holds is renumbered.
  function stepGroups(st) {
    const out = [];
    for (let k = 0; k < st.length; k++) {
      const a = st[k], t = String(a.text || ""), b = st[k + 1];
      if (b && t.lastIndexOf("[[") > t.lastIndexOf("]]") && /^[^\[\]]*\]\]/.test(String(b.text || ""))) {
        out.push({ text: t + "|" + b.text, done: !!(a.done && b.done), ns: [k + 1, k + 2], dones: [!!a.done, !!b.done] });
        k++; continue;
      }
      out.push({ text: t, done: !!a.done, ns: [k + 1], dones: [!!a.done] });
    }
    return out;
  }
  function itemStepsHTML(i, p, opts = {}) {   // not stepsHTML: that name is the quest log's numbered test steps, below
    const st = stepGroups(stepsOf(i));
    if (!st.length) return "";
    // 0.111.0: on a shared space's own list (shared-<name>) anyone in it ticks a step; the tick goes back to its owner
    const can = opts.act !== false && i.kind === "task" && i.mark === " " && ((i.owner || OWNER) === OWNER || /^shared-/.test(String(p || "")));
    const n = st.filter(s => s.done).length, all = n === st.length;
    return `<div class="stepsbox${all ? " all" : ""}" data-stepsof="${esc(p)}/${esc(i.id)}"><div class="stepshead"><span class="kicker">steps</span> <span class="sc">${stepsCount(n, st.length)}</span></div><ol class="steps">${st.map(s => {
      const id = `st-${p}-${i.id}-${s.ns[0]}`.replace(/[^\w-]/g, "_");
      const go = stepGoHTML(stepPlace(s.text));
      const both = s.ns.length > 1 ? ` data-steps="${s.ns.join(",")}" data-stepsdone="${s.dones.map(d => d ? 1 : 0).join(",")}"` : "";
      return `<li class="step${s.done ? " done" : ""}${go ? " hasgo" : ""}"><input type="checkbox" id="${esc(id)}" data-step="${s.ns[0]}"${both} data-stepid="${esc(i.id)}" data-project="${esc(p)}"${s.done ? " checked" : ""}${can ? "" : " disabled"} title="${can ? (s.done ? "untick this step" : "tick this step: it is written on the ledger at once") : "ticked on Today or on its thread page"}"><label>${ledgerText(s.text, p)}</label>${go}</li>`;
    }).join("")}</ol></div>`;
  }
  async function stepsAct(project, id, n, on) {
    const res = await ledgerAct(project, Object.assign({ action: "steps", id }, on ? { tick: n } : { untick: n }));
    if (res.ok && !(res.json && res.json.proposed)) res.message = id + " · step " + n + (on ? " ticked" : " unticked") + " on the ledger" + (holdOn() ? "; it goes to the session when you send" : ", and sent to the session");
    return res;
  }
  // when every step is ticked, done is the card's lead press (the card the box sits in: a Today row, a thread row, a workspace row)
  function stepsLead(cb) {
    const box = cb.closest(".stepsbox"); if (!box) return;
    const boxes = [...box.querySelectorAll("input[data-step]")], n = boxes.filter(b => b.checked).length, all = n === boxes.length;
    box.classList.toggle("all", all);
    const sc = box.querySelector(".sc"); if (sc) sc.textContent = stepsCount(n, boxes.length);
    const card = cb.closest("li.tc"); if (!card) return;   // 0.126.0: the task card (BV.card) on every page that acts
    const done = card.querySelector(".press .btn.done");
    if (done) { done.classList.toggle("primary", all); done.title = all ? "every step is ticked: close it on its own ledger" : "close it on its own ledger"; }
  }
  function wireSteps(root, opts = {}) {
    (root || document).addEventListener("change", async e => {
      const cb = e.target && e.target.closest && e.target.closest("input[type=checkbox][data-step]"); if (!cb || cb.disabled) return;
      const li = cb.closest("li.step"), on = cb.checked;
      if (li) li.classList.toggle("done", on);          // marked at once; the ledger's answer confirms it or puts it back
      stepsLead(cb);
      cb.disabled = true;
      if (opts.status) opts.status("writing to the ledger…");
      // 0.128.4: a step drawn whole from two stored halves (stepGroups) writes each half that is not already as asked
      let res = null;
      if (cb.dataset.steps) {
        const ns = cb.dataset.steps.split(",").map(Number), was = String(cb.dataset.stepsdone || "").split(",").map(x => x === "1");
        for (let k = 0; k < ns.length; k++) {
          if (was[k] === on) continue;
          res = await stepsAct(cb.dataset.project, cb.dataset.stepid, ns[k], on);
          if (!res.ok) break;
          was[k] = on;
        }
        cb.dataset.stepsdone = was.map(d => d ? 1 : 0).join(",");
        if (!res) res = { ok: true, message: "" };
      } else res = await stepsAct(cb.dataset.project, cb.dataset.stepid, +cb.dataset.step, on);
      cb.disabled = false;
      if (!res.ok) { cb.checked = !on; if (li) li.classList.toggle("done", !on); stepsLead(cb); if (opts.status) opts.status(res.message); return; }
      if (opts.onDone) await opts.onDone(res);
      if (opts.status) opts.status(res.message);
    });
    return { act: stepsAct };
  }
  const noteFirst = s => { const t = String(s || "").replace(/\s+/g, " ").trim(); const m = /^(.+?[.!?])(?:\s|$)/.exec(t); let f = m ? m[1] : t;
    if (f.length > NOTE_FIRST) f = f.slice(0, NOTE_FIRST - 1).replace(/\s+\S*$/, "") + "…"; return f; };
  // the note under an item: whole when short, else its first line with a press that opens the rest (opts.text is the
  // page's own text renderer when it has one; opts.kicker the label, "note" by default)
  // ---- pictures in a note (0.90.0, brain-viewer T-0354) ----
  // The owner's ask of 10/21: images linkable in the note section as well. A note on an item may carry a picture, pasted
  // into its note box (notePaste, below) or linked in its words, and wherever the note is drawn (Today, the thread page,
  // the workspace) the picture is drawn under the words as a thumbnail that opens the image viewer. Linked means a
  // picture in the brain written as ![words](path), ![[path]], [words](path), [[path]] or a bare path that starts at one
  // of the brain's folders; the first two are embeds and leave the words (the picture stands for them), the others stay
  // as words that link it. A web address stays a link: the viewer never fetches from outside (the markdown rule above).
  const NOTE_PIC_RE = new RegExp(String.raw`!\[([^\]]*)\]\(([^)\s]+)\)|!\[\[([^\]|]+)(?:\|[^\]]*)?\]\]|\[\[([^\]|]+)(?:\|[^\]]*)?\]\]|\[[^\[\]]*\]\(([^)\s]+)\)|(?<![\w\/.\-])((?:${PATH_TOP})\/[\w.\-\/~+@]*?\.(?:png|jpe?g|gif|webp|svg))(?![\w\/\-]|\.\w)`, "gi");
  function notePicPath(raw) {
    let p = String(raw || "").trim().replace(/^<|>$/g, "").replace(/&amp;/g, "&");
    if (!p || isURL(p)) return "";
    if (/^\/api\/image\?path=/.test(p)) { try { p = decodeURIComponent(p.split("path=")[1] || ""); } catch (e) { return ""; } }
    p = p.replace(/^\.\//, "").split("#")[0];
    if (!p || p.startsWith("/") || /^[a-z]:/i.test(p) || p.split("/").includes("..") || !isImage(p)) return "";
    return p;
  }
  // {text, pics}: the note's words with its embeds taken out, and every picture it names, in the order written
  function notePictures(note) {
    const pics = [];
    let cut = false;
    const add = raw => { const p = notePicPath(raw); if (p && !pics.includes(p)) pics.push(p); return p; };
    let text = String(note || "").replace(NOTE_PIC_RE, (m, alt, src, embed, wiki, mdl, bare) => {
      if (src !== undefined || embed !== undefined) { if (!add(src !== undefined ? src : embed)) return m; cut = true; return ""; }
      add(wiki !== undefined ? wiki : mdl !== undefined ? mdl : bare);
      return m;
    });
    // only where an embed was taken out does the gap it left close; a note with none keeps its words exactly as written
    if (cut) text = text.replace(/[ \t]{2,}/g, " ").replace(/[ \t]+([;,.])/g, "$1").trim();
    return { text, pics };
  }
  const notePicsHTML = (pics, words) => pics.length ? `<span class="nimgs">${pics.map((p, k) => { const name = picOf(words ? "your note: " + words : "", k, pics.length);
    return `<img class="nimg" src="/api/image?path=${encodeURIComponent(p)}" data-img="${esc(p)}" alt="${esc(name)}" title="${esc(name)}: opens in the image viewer" loading="lazy">`; }).join("")}</span>` : "";
  // the small thumbnail a linked path draws beside its words, taken out where the note's own row of pictures shows it
  const dropPathThumbs = (html, pics) => String(html).replace(/<img class="paththumb"[^>]*?data-img="([^"]*)"[^>]*>/g, (m, d) => pics.some(p => esc(p) === d) ? "" : m);
  // BV.noteHTML(note, project, draw?) -> {text, pics}: the words drawn by the page's renderer and the row of pictures,
  // for a page that lays the note out itself (the workspace's Notes and History)
  function noteHTML(note, p, draw) {
    const n = notePictures(note);
    return { text: n.text ? dropPathThumbs((draw || ledgerText)(n.text, p), n.pics) : "", pics: notePicsHTML(n.pics, noteFirst(n.text)) };
  }
  // 0.94.0: the ledger's own prefix on a reply ("note 2026-10-26: ...", "note (viewer, 2026-10-26): ...") reads on the face
  // as the day alone, so the word note is not drawn twice under the note kicker now that the press says reply
  // 0.128.7 (the Replies review, principle 7): the ledger tool's "repeat N (<who filed it>, <day>): ..." lines, written each
  // time a finding is filed again, are its bookkeeping, not words for the person; they are left off the note's face
  const noteFace = s => String(s || "").replace(/(?:^|\s*\|\s*)repeat \d+ \([^)]*\):[^|]*/g, "").replace(/^\s*\|\s*/, "")
    .replace(/\bnote(?: \(viewer, \d{4}-\d{2}-\d{2}\))? (\d{4})-(\d{2})-(\d{2}): /g, (m, y, mo, d) => `${+mo}/${+d}: `)
    // 0.137.0 (the 11/26 look at People: a note opened on "2026-09-25:"): a note's own day at its start reads as 9/25
    .replace(/(^|\|\s*|[.;]\s+)(\d{4})-(\d{2})-(\d{2}):\s/g, (m, pre, y, mo, d) => `${pre}${+mo}/${+d}: `);
  function noteBlock(note, p, opts = {}) {
    const s0 = noteFace(note); if (!s0.trim()) return "";
    const draw0 = opts.text || ledgerText, kick = esc(opts.kicker || "note");
    const n = notePictures(s0), s = n.text, pics = notePicsHTML(n.pics, noteFirst(n.text)), draw = (x, q) => dropPathThumbs(draw0(x, q), n.pics);
    if (!s) return `<div class="keep haspics"><span class="kicker">${kick}</span>${pics}</div>`;
    if (s.replace(/\s+/g, " ").trim().length <= NOTE_FOLD) return `<div class="keep${pics ? " haspics" : ""}"><span class="kicker">${kick}</span> ${draw(s, p)}${pics}</div>`;
    return `<div class="keep folded${pics ? " haspics" : ""}"><span class="kicker">${kick}</span> <span class="nfirst">${draw(noteFirst(s), p)}</span><span class="nfull" hidden>${draw(s, p)}</span> <button type="button" class="nmore" data-notemore="1" title="open the whole note">more</button>${pics}</div>`;
  }
  document.addEventListener("click", e => {
    const b = e.target && e.target.closest && e.target.closest("[data-notemore]"); if (!b) return;
    e.preventDefault();
    const k = b.closest(".keep"); if (!k) return;
    const open = k.classList.toggle("open");
    const f = k.querySelector(".nfirst"), w = k.querySelector(".nfull");
    if (f) f.hidden = open;
    if (w) w.hidden = !open;
    b.textContent = open ? "less" : "more"; b.title = open ? "fold the note to its first line" : "open the whole note";
  });

  // ---- Claude's reply on the card (0.93.0, 2026-10-26; the easy-to-use rules 9 and 10) ----
  // What the session wrote when it took in a press on this item (GET /api/replies, read off the answers inbox), drawn
  // under the note as a reply apart from his words: the kicker names it, the time stands beside it, the clause goes
  // through the ledger's door like any text. A card draws a placeholder; one fetch per page fills every placeholder
  // once the map arrives. Hide the placeholder when there is no reply. In 0.94.0
  // the block is the exchange, your side and Claude's as pairs, the latest open and the earlier ones folded
  const EXCHANGE_SHOWN = 5;
  // 0.128.3: a notepad note and a file dropped on a page are drawn with this block on Replies, where they are the only place
  // their reply is read (their own words for what he did)
  const SAID = { note: "you replied", reply: "you replied", answered: "you answered", done: "you marked it done", notepad: "you wrote", upload: "you dropped a file" };
  let EXCH = null;
  const exchange = () => EXCH || (EXCH = fetch("/api/replies", { cache: "no-store" }).then(r => r.ok ? r.json() : {}).then(j => (j && j.replies) || {}).catch(() => ({})));
  const exchangeHTML = (i, p) => (i && i.id && p) ? `<div class="reply" data-exchange="${esc(p)}/${esc(i.id)}" hidden></div>` : "";
  const PRESS_WORD = { note: "your note", answered: "your answer", done: "your done press", notepad: "your notepad", upload: "the file you dropped" };
  // BV.exchange.add({"<project>/<id>": [{at, press, yours, replyAt, reply}]}) (0.128.3, Replies): a page that already holds
  // exchanges hands them to this block, so a card draws every reply the page lists (Replies reads 45 days, /api/replies 30)
  // and a note on no list (the notepad, a dropped file) is drawn by the same block under a key of the page's own. They are
  // merged with what /api/replies has for the key, the same reply at the same time drawn once, newest first. A page hands
  // everything it holds for a key at once, so a second add for the key replaces the first (a page read again after a
  // press). A page that adds nothing draws exactly what it drew before.
  const EXCH_MORE = new Map();
  function exchangeAdd(map) {
    for (const [k, list] of Object.entries(map || {})) EXCH_MORE.set(k, (list || []).slice());
  }
  function exchangeList(key, base) {
    const more = EXCH_MORE.get(key);
    if (!more || !more.length) return base;
    const seen = new Set(), out = [];
    for (const e of base.concat(more)) {
      if (!e) continue;
      const k = `${e.replyAt || ""}\u0001${String(e.reply || "").trim()}`;
      if (seen.has(k)) continue;
      seen.add(k); out.push(e);
    }
    return out.sort((a, b) => String(b.replyAt || "").localeCompare(String(a.replyAt || "")) || String(b.at || "").localeCompare(String(a.at || "")));
  }
  const whenWord = s => { const m = /^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})$/.exec(String(s || "")); return m ? `${+m[2]}/${+m[3]} ${m[4]}` : String(s || ""); };
  function exchangeFill(root) {
    const els = [...(root || document).querySelectorAll(".reply[data-exchange]:not([data-filled])")]; if (!els.length) return;
    for (const el of els) el.dataset.filled = "1";
    exchange().then(map => {
      for (const el of els) {
        const key = el.dataset.exchange, p = key.split("/")[0];
        const list = exchangeList(key, map[key] || []).filter(e => e && e.reply).slice(0, EXCHANGE_SHOWN);
        if (!list.length) { el.remove(); continue; }
        // the newest reply is drawn; older ones fold behind one press (the fresh-eyes walk of 10/26: three replies took
        // 560 px at phone width, and an older one no longer matched the card)
        el.innerHTML = `<span class="kicker rk">replies</span>` + list.map((e, k) => `<div class="rline${k ? " older" : ""}"${k ? " hidden" : ""}>`
            + `<div class="you"><span class="kicker">${esc(SAID[e.press] || "you")}</span><span class="rat" title="${esc(PRESS_WORD[e.press] || "your press")}">${esc(whenWord(e.at))}</span>${e.yours ? `<span class="rt">${ledgerText(e.yours, p)}</span>` : ""}</div>`
            + `<div class="cl"><span class="kicker">Claude</span><span class="rat">${esc(whenWord(e.replyAt))}</span><span class="rt">${ledgerText(e.reply, p)}</span></div></div>`).join("")
          + (list.length > 1 ? `<button type="button" class="rmore" data-rmore="1" title="show the earlier replies">${list.length - 1} earlier ${list.length > 2 ? "replies" : "reply"}</button>` : "");
        el.hidden = false;
      }
    });
  }
  document.addEventListener("click", e => {
    const b = e.target && e.target.closest && e.target.closest("[data-rmore]"); if (!b) return;
    e.preventDefault();
    const box = b.closest(".reply"); if (!box) return;
    const open = box.classList.toggle("open");
    for (const r of box.querySelectorAll(".rline.older")) r.hidden = !open;
    const n = box.querySelectorAll(".rline.older").length;
    b.textContent = open ? "fewer" : `${n} earlier ${n > 1 ? "replies" : "reply"}`;
  });

  // ---- on hold (2026-09-10, ledger T-0108) ----
  // The owner's ask: deprioritizing a task, putting it down for a few days, instead of checking off something that is not done. A
  // held task carries `until:` a day that has not arrived: it is still open and still owed, it just leaves the lists
  // that ask for it now and comes back on its own. The server holds them back; these are the controls.
  const HOLD_DAYS = 3;
  // Open survey questions follow the same hold rule as tasks.py's is_held.
  const heldNow = (i, today) => !!(i && i.until && i.until > (today || isoToday())
    && ((i.mark === " " && i.kind !== "question") || (i.mark === "?" && isSurvey(i))));
  // the LOCAL day, not the UTC one: toISOString() after 5pm Pacific reads tomorrow, which offered "hold until" a day
  // past what the server would write and a minimum of the day after next
  const isoDay = d => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
  const isoToday = () => isoDay(new Date());
  const plusDays = n => { const d = new Date(); d.setDate(d.getDate() + n); return isoDay(d); };
  // 0.127.0: the hold presses (hold, not today, a day you pick, bring back) are the task card's (BV.card); the old row's
  // holdControl and holdBadge went with it
  async function holdAct(project, id, until) {
    return ledgerAct(project, until === null ? { action: "reopen", id } : { action: "hold", id, until: until || null });
  }
  // one delegated wiring per page, the way the reply boxes are wired: the pages differ only in what they reload after
  function wireHolds(root, opts = {}) {
    const run = async (project, id, until) => {
      const res = await holdAct(project, id, until);
      if (res.ok && opts.onDone) await opts.onDone(res);      // the reload first: a page that repaints its status line would wipe the message
      if (opts.status) opts.status(res.message);
      if (res.ok) refreshBadges();
      return res;
    };
    root.addEventListener("click", async e => {
      const h = e.target.closest("[data-hold]");
      // no date: the tool's own few days; 0.126.0: a card's "not today" carries data-until, the day after this one
      if (h) { e.preventDefault(); await run(h.dataset.project, h.dataset.hold, h.dataset.until || undefined); return; }
      const r = e.target.closest("[data-resume]");
      if (r) { e.preventDefault(); await run(r.dataset.project, r.dataset.resume, null); return; }
    });
    root.addEventListener("change", async e => {
      const d = e.target.closest("[data-hold-until]");
      if (!d || !d.value) return;
      await run(d.dataset.project, d.dataset.holdUntil, d.value);
    });
  }

  // ---- the send press and the clear-what's-settled check (0.60.0, 2026-10-05; the press made one floating button in 0.60.1; the check renamed and given tasks in 0.60.2) ----
  // SEND: one round press fixed to the bottom right of EVERY page, drawn here and nowhere else. It hands the main session
  // everything pressed in the viewer since the last send -- answers, dones, holds, notes -- as one batch: POST
  // /api/answers/submit appends it to context/answers-inbox.md, which the session watches. The count on it is the
  // server's (the viewer's own log lines since the last send, read back), refreshed after every press that writes (the
  // pages all end a write in refreshBadges) and once a minute. On hover or focus a label beside it says what a press
  // will do. It sits above whatever a page keeps in that corner (the keys strip, the chat's composer, an open notepad),
  // measured, so it covers none of them.
  // CLEAR WHAT'S SETTLED: runs the question sweep (open questions and, since 0.60.2, open tasks) (POST /api/sweep/run), mounted where a page asks for it
  // (outboxMount on Today's Waiting on you header and beside the Projects filters). While it runs it shows the sweep's
  // latest line and asks again every three seconds; when it ends the page's own repaint is called. One run at a time.
  const OB = { mounts: [], pending: null, flash: "", flashUntil: 0, sweep: null, poll: 0, err: "", ranHere: false, fab: null, timer: 0 };
  const obPlural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  const obClock = iso => { const m = /(?:T| )(\d{2}):(\d{2})/.exec(String(iso || "")); return m ? `${m[1]}:${m[2]}` : ""; };
  const OB_FLASH_MS = 10000;
  const SWEEP_WORDS = "Reads each open question and task of yours against the brain since it was written: closes what is done or already settled, rewrites what has gone stale, leaves the rest.";
  const SWEEP_LABEL = "Clear what's settled";
  const obPost = async (url, body) => {
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body || {}) });
      const j = await r.json().catch(() => ({}));
      return Object.assign({ httpOk: r.ok }, j, j.error || r.ok ? {} : { error: "the server answered " + r.status });
    } catch (e) { return { ok: false, error: e.message }; }
  };
  const obProposeMode = () => (window.BV_MODE || {}).mode === "propose";

  // ---- the floating send press ----
  const SEND_SVG = `<svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true" focusable="false" fill="none" stroke="currentColor"
      stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 18 L18 6"/><path d="M8.5 6 H18 V15.5"/></svg>`;
  const CLIP_SVG = `<svg class="clip" viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" focusable="false" fill="none" stroke="currentColor"
      stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11.5 12.2 19.3a5 5 0 0 1-7.1-7.1l8.5-8.5a3.3 3.3 0 0 1 4.7 4.7l-8.5 8.5a1.7 1.7 0 0 1-2.4-2.4l7.8-7.8"/></svg>`;
  function fabMount() {
    if (OB.fab || obProposeMode() || EMBED || !document.body) return;   // 0.137.0: none in a page drawn inside another
    const d = document.createElement("div");
    d.className = "obfab";
    d.innerHTML = `<span class="oblabel" aria-hidden="true"></span>
      <button type="button" class="obpress" aria-disabled="true">${SEND_SVG}<span class="obt"></span><span class="obn" hidden></span></button>
      <span class="obsr" role="status" aria-live="polite"></span>
      <div class="obnote" role="dialog" aria-label="Send with a note" hidden>
        <textarea rows="2" placeholder="a note for everything this sends (optional)" aria-label="a note for everything this sends"></textarea>
        <div class="obnrow"><button type="button" class="btn" data-obn="file" title="add a file, kept with this page, to what this sends">${CLIP_SVG}file</button>
          <span class="spacer"></span><button type="button" class="btn" data-obn="close">Cancel</button>
          <button type="button" class="btn primary" data-obn="send">Send</button></div>
      </div>`;
    document.body.appendChild(d);
    OB.fab = d;
    // 0.103.0 (T-0403): one press still sends; a note for the whole batch is written in a box opened by a right-click or
    // a long press on a phone, or by every press when the Settings page says so (send_note_box). Enter in the box sends,
    // an empty box sends as the plain press does, Escape closes it.
    let held = 0, swallow = false;
    d.querySelector(".obpress").addEventListener("click", async e => {
      e.preventDefault();
      const b = e.currentTarget;
      if (swallow) { swallow = false; return; }
      if (b.getAttribute("aria-disabled") === "true" || b.dataset.busy) return;
      if (obNoteBox()) { obNoteOpen(!obNoteIsOpen()); return; }
      await obSend(b);
    });
    d.querySelector(".obpress").addEventListener("contextmenu", e => { e.preventDefault(); obNoteOpen(true); });
    d.querySelector(".obpress").addEventListener("pointerdown", e => {
      if (e.pointerType === "mouse") return;
      clearTimeout(held);
      held = setTimeout(() => { swallow = true; obNoteOpen(true); }, 550);
    });
    for (const ev of ["pointerup", "pointercancel", "pointerleave"]) d.querySelector(".obpress").addEventListener(ev, () => clearTimeout(held));
    const nb = d.querySelector(".obnote"), nta = nb.querySelector("textarea");
    nb.addEventListener("click", async e => {
      const t = e.target.closest("[data-obn]"); if (!t) return;
      e.preventDefault();
      if (t.dataset.obn === "close") { obNoteOpen(false); return; }
      if (t.dataset.obn === "file") { dropPick(); return; }
      if (t.dataset.obn === "send") await obSend(d.querySelector(".obpress"), nta.value);
    });
    nta.addEventListener("keydown", async e => {
      if (e.key === "Escape") { e.preventDefault(); obNoteOpen(false); return; }
      if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); await obSend(d.querySelector(".obpress"), nta.value); }
    });
    // where it sits: measured against what each page keeps near the bottom right, on every change that can move those
    window.addEventListener("resize", obPlaceSoon);
    document.addEventListener("click", () => setTimeout(obPlaceSoon, 60), true);
    try { new MutationObserver(obPlaceSoon).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["hidden", "class", "open"] }); } catch (e) {}
    obPlace();
    outboxRefresh();
    OB.timer = setInterval(outboxRefresh, 30000);     // 0.92.0: half a minute, so a send the server made on its own shows soon
  }
  // Anything a page pins near the bottom right that the press must not sit on. Matched by what it is, so a page added
  // later is covered as soon as its corner thing carries one of these (or data-fab-avoid).
  const FAB_AVOID = ".keyshint, .keystab, form.composer, aside.notepad, #livehint, .counts, [data-fab-avoid]";
  let obPlacing = 0;
  // 0.92.0: a timeout, not an animation frame: the press is drawn on every page again, and a frame still pending when a
  // page is torn down (the tests' jsdom) throws, where a timeout does not
  function obPlaceSoon() { if (!obPlacing) obPlacing = setTimeout(() => { obPlacing = 0; obPlace(); }, 16); }
  function obPlace() {
    const fab = OB.fab; if (!fab) return;
    const W = window.innerWidth, H = window.innerHeight, GAP = 10, EDGE = 16;
    const colL = W - EDGE - 48, colR = W - EDGE;        // the press's own column, with a little room for its count
    let bottom = EDGE;
    for (const el of document.querySelectorAll(FAB_AVOID)) {
      if (fab.contains(el) || !el.getClientRects().length) continue;
      const cs = getComputedStyle(el); if (cs.display === "none" || cs.visibility === "hidden") continue;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height || r.right < colL - GAP || r.left > colR + GAP) continue;
      if (r.bottom < H - 260 || r.top > H) continue;    // only what sits in the bottom band of the window
      bottom = Math.max(bottom, Math.ceil(H - r.top + GAP));
    }
    bottom = Math.min(bottom, Math.round(H / 2));
    // 0.128.9 (the second looks: at 375 px the Send circle sat on presses on Today, a thread, Projects, People and
    // Replies): it takes the lowest place up the right edge where it covers no press and no words, and steps out of sight
    // while there is none; a scroll or a change looks again (floatDodge). Open (its note box), or busy, it stays put.
    const press = fab.querySelector(".obpress"), pr = press && press.getBoundingClientRect();
    if (press && pr.width && !fab.classList.contains("noting") && !fab.classList.contains("busy") && typeof coversContent === "function" && document.elementsFromPoint) {
      const w = pr.width, h = pr.height, right = pr.right, free = [];
      // 0.136.0: the press sits above the foot of its holder (the label beside it is taller), so each place is measured
      // where the press itself will be, not at the holder's foot: 11 px lower, the measure missed the line the press then
      // covered (the 11/25 review of People, the end of a Profile line on an open card)
      const lift = Math.max(0, Math.round(fab.getBoundingClientRect().bottom - pr.bottom));
      try {
        const presses = pressBoxes();                 // 0.128.10: measured once for every place it tries
        // 0.136.0: the words in the press's column, read once for every place it tries (every line box of what the
        // column's points meet), so each place is tested by its box alone: a climb up a card of text took a second
        // when each place sampled the page again, and the press covered words for that long
        const top = Math.max(0, H - Math.round(H / 2) - lift - h), words = columnWords(fab, right - w, right, top, H);
        for (let b = bottom; b <= Math.round(H / 2); b += 12) {
          const box = { left: right - w, right, width: w, height: h, top: H - b - lift - h, bottom: H - b - lift };
          if (!presses.some(q => meets(q, box)) && !words.some(q => meets(q, box))) { free.push(b); break; }
        }
      } catch (e) { free.push(bottom); }              // a page torn down mid-measure keeps the press where it was
      fab.style.visibility = free.length ? "" : "hidden";
      if (free.length) bottom = free[0];
    }
    if (fab.style.bottom !== bottom + "px") fab.style.bottom = bottom + "px";
  }
  function fabWords() {
    // 0.92.0: the count is everything the press would send (toSend: the presses since the last send and anything an undo
    // set aside); the words say when it goes on its own
    const p = OB.pending || {}, n = p.toSend != null ? p.toSend : (p.count || 0), h = p.hold || {};
    if (OB.flashUntil > Date.now() && OB.flash) return { say: OB.flash, n, flash: true };
    if (p.error) return { say: "Could not count what is waiting to be sent: " + p.error, n: 0 };
    if (!n) return { say: "Nothing waiting to be sent: your answers go to the main agent when you press this, leave the viewer, or stop pressing for a few minutes", n };
    const at = h.awaySendsAt ? obClock(h.awaySendsAt) : h.sendsAt ? obClock(h.sendsAt) : "";
    const how = obNoteBox() ? " Press it to add a note first." : " Right-click it, or hold it on a phone, to add a note.";   // 0.103.0
    return { say: `Send ${obPlural(n, "answer")} to the main agent now. Otherwise ${n === 1 ? "it goes" : "they go"} when you leave the viewer${at ? ` or at ${at}` : ""}.${how}`, n };
  }
  // 0.103.0 (T-0403): the note box over the Send press
  const obNoteBox = () => !!(((OB.pending || {}).sendNote || {}).box);
  const obNoteIsOpen = () => !!(OB.fab && !OB.fab.querySelector(".obnote").hidden);
  function obNoteOpen(on) {
    if (!OB.fab) return;
    const nb = OB.fab.querySelector(".obnote");
    nb.hidden = !on;
    OB.fab.classList.toggle("noting", !!on);
    obNotePaint();
    if (on) setTimeout(() => nb.querySelector("textarea").focus(), 0);
  }
  function obNotePaint() {
    if (!OB.fab) return;
    const p = OB.pending || {}, n = p.toSend != null ? p.toSend : (p.count || 0);
    const s = OB.fab.querySelector('[data-obn="send"]');
    s.textContent = n ? `Send ${n > 99 ? "99+" : n}` : "Send";
    s.disabled = !n;
    s.title = n ? `send ${obPlural(n, "answer")} to the main agent, with the note above as the first line` : "nothing is waiting to be sent yet; add a file or press something first";
  }
  function obPaint() {
    const fab = OB.fab; if (!fab) return;
    const b = fab.querySelector(".obpress"), lab = fab.querySelector(".oblabel"), badge = fab.querySelector(".obn");
    if (b.dataset.busy) return;
    const w = fabWords();
    lab.textContent = w.say;
    b.title = w.say;
    b.setAttribute("aria-label", w.say);
    b.setAttribute("aria-disabled", w.n ? "false" : "true");
    fab.classList.toggle("has", !!w.n);
    fab.classList.toggle("say", !!w.flash);
    badge.hidden = true;                                  // 0.92.0: the count is in the press's own words, Send 3
    badge.textContent = "";
    const t = fab.querySelector(".obt"); if (t) t.textContent = w.n ? `Send ${w.n > 99 ? "99+" : w.n}` : "";
    obNotePaint();
  }
  async function outboxRefresh() {
    if (!OB.fab) return;
    try { const r = await fetch("/api/answers/pending"); const j = await r.json(); OB.pending = r.ok && !j.error ? j : { error: j.error || "the server answered " + r.status }; }
    catch (e) { OB.pending = { error: e.message }; }
    obPaint();
  }
  async function obSend(b, note) {
    b.dataset.busy = "1";
    OB.fab.classList.add("busy");
    OB.fab.querySelector(".oblabel").textContent = "Sending…";
    const said = String(note || "").trim();
    const j = await obPost("/api/answers/submit", said ? { press: true, note: said } : { press: true });
    delete b.dataset.busy;
    OB.fab.classList.remove("busy");
    if (j.ok) { const nta = OB.fab.querySelector(".obnote textarea"); if (nta) nta.value = ""; obNoteOpen(false); }
    OB.flash = j.ok ? `Sent ${j.count} at ${obClock(j.batch)}${j.note ? ", your note first" : ""}` : j.count === 0 && !j.error ? "Nothing was waiting to be sent" : `Not sent: ${j.error || "no reason given"}`;
    OB.flashUntil = Date.now() + OB_FLASH_MS;
    const sr = OB.fab.querySelector(".obsr"); if (sr) sr.textContent = OB.flash;
    setTimeout(obPaint, OB_FLASH_MS + 100);
    await outboxRefresh();
    if (j.ok) for (const h of psgHosts()) psgLoad(h);   // 0.127.9: what was written on the open document now says when it went
  }

  // ---- the clear-answered check, mounted by a page ----
  // outboxMount(el, { project: () => id | null, onSweepDone: async status => {...} }); a team copy shows none.
  function outboxMount(el, opts = {}) {
    if (!el) return null;
    if (obProposeMode()) { el.hidden = true; return null; }
    el.classList.add("outbox");
    el.innerHTML = `<span class="ob-group ob-check">
        <span class="obtip"><button type="button" class="btn" data-ob="sweep" title="${esc(SWEEP_WORDS)}">${esc(SWEEP_LABEL)}</button><span class="tiplabel" aria-hidden="true">${esc(SWEEP_WORDS)}</span></span>
        <span class="ob-say" data-ob="sweepsay" aria-live="polite"></span></span>
      <span class="ob-group ob-undo"><button type="button" class="btn" data-ob="presses" title="every answer, done, hold and note pressed today, each with its undo until midnight">today's presses</button></span>
      <div class="ub-list ob-undolist" hidden></div>`;
    const m = { el, opts };
    OB.mounts.push(m);
    const ul = el.querySelector(".ob-undolist");
    undoListWire(ul, msg => { const s = el.querySelector("[data-ob=sweepsay]"); if (s) s.textContent = msg; });
    el.addEventListener("click", async e => {
      const b = e.target.closest("button[data-ob]"); if (!b || b.disabled) return;
      e.preventDefault();
      if (b.dataset.ob === "sweep") await sweepRun(m, b);
      if (b.dataset.ob === "presses") {
        ul.hidden = !ul.hidden; b.classList.toggle("on", !ul.hidden);
        if (ul.hidden) return;
        // kept inside the window wherever the page put the outbox: shifted back by however far it ran over an edge
        ul.style.right = "0px";
        const r = ul.getBoundingClientRect(), over = r.right - (window.innerWidth - 8), under = 8 - r.left;
        if (over > 0) ul.style.right = over + "px"; else if (under > 0) ul.style.right = -under + "px";
        await undoListPaint(ul);
      }
    });
    sweepRefresh();
    return m;
  }
  async function sweepRefresh() {
    if (!OB.mounts.length) return;
    let s;
    try { const r = await fetch("/api/sweep/status"); s = await r.json(); } catch (e) { s = { state: "unknown", error: e.message }; }
    const was = OB.sweep && OB.sweep.state;
    OB.sweep = s || {};
    if (was && was !== OB.sweep.state) OB.err = "";     // a refusal to start is old news once the check has moved on
    sweepPaint();
    if (OB.sweep.state === "running") { if (!OB.poll) OB.poll = setInterval(sweepRefresh, 3000); return; }
    if (OB.poll) { clearInterval(OB.poll); OB.poll = 0; }
    if (was === "running") {       // it ended: the lists it may have changed are drawn again
      for (const m of OB.mounts) if (m.opts.onSweepDone) { try { await m.opts.onSweepDone(OB.sweep); } catch (e) {} }
      refreshBadges();
    }
  }
  async function sweepRun(m, btn) {
    btn.dataset.busy = "1"; btn.disabled = true; btn.textContent = "starting…";
    const project = m.opts.project ? m.opts.project() : null;
    const j = await obPost("/api/sweep/run", project ? { project } : {});
    delete btn.dataset.busy;
    OB.err = j.ok ? "" : (j.error || "the check did not start");
    if (j.ok) OB.ranHere = true;
    await sweepRefresh();
  }
  function sweepWords(s) {
    if (OB.err) return esc(`not started: ${OB.err}`);
    const fresh = OB.ranHere || String(s.finishedAt || s.startedAt || "").slice(0, 10) === isoToday();
    if (s.state === "running") { const line = (s.log || []).slice(-1)[0]; return esc(line || `checking since ${obClock(s.startedAt)}`); }
    if (!fresh) return "";
    if (s.state === "done") {
      // questions from `counts` (the first status shape); tasks from tasksDone / tasksStruck / tasksRetexted / tasksKept,
      // read at the top of the file or inside `counts`, and left out when the runner wrote none (an older status file)
      const c = s.counts || {}, closed = (c.resolved || 0) + (c.closed || 0), left = (c.kept || 0) + (c.unsure || 0);
      const tk = k => (c[k] != null ? c[k] : s[k]);
      const hasTasks = ["tasksDone", "tasksStruck", "tasksRetexted", "tasksKept"].some(k => tk(k) != null);
      // 0.128.9 (the second look at Projects, principle 7: "questions: closed 0, rewritten 0, left 3" is a tally, not words):
      // what the check did, in a sentence, and nothing said of what it did not do
      const tClosed = (+tk("tasksDone") || 0) + (+tk("tasksStruck") || 0), tRe = +tk("tasksRetexted") || 0, tLeft = +tk("tasksKept") || 0;
      const did = [closed ? obPlural(closed, "question") + " closed" : "", c.rewritten ? obPlural(c.rewritten, "question") + " reworded" : "",
        hasTasks && tClosed ? obPlural(tClosed, "task") + " closed" : "", hasTasks && tRe ? obPlural(tRe, "task") + " reworded" : ""].filter(Boolean);
      const open = [left ? obPlural(left, "question") : "", hasTasks && tLeft ? obPlural(tLeft, "task") : ""].filter(Boolean).join(" and ");
      const said = (did.length ? did.join(", ") : "nothing was settled enough to close") + (open ? `; ${open} still open` : "");
      return `${OB.ranHere ? "" : `checked at ${esc(obClock(s.finishedAt))}: `}${esc(said)}`
        + (s.reportHref ? ` <a href="${esc(s.reportHref)}" title="the check's report, in the Reader">the report</a>` : "");
    }
    if (s.state === "failed") return esc(`the check stopped: ${s.error || "it gave no reason"}`);
    if (s.state === "refused") return esc(`the check did not run: ${s.error || "it gave no reason"}`);
    if (s.state === "unknown" && s.error) return esc(s.error);
    return "";
  }
  function sweepPaint() {
    const s = OB.sweep || {};
    for (const m of OB.mounts) {
      const btn = m.el.querySelector('[data-ob="sweep"]'), say = m.el.querySelector('[data-ob="sweepsay"]');
      const tip = m.el.querySelector(".obtip .tiplabel");
      if (!btn || !say || btn.dataset.busy) continue;
      if (s.state === "missing") {
        btn.disabled = true; btn.textContent = "the check is not installed yet"; btn.title = s.error || ""; if (tip) tip.textContent = s.error || ""; say.textContent = ""; continue;
      }
      const running = s.state === "running", scoped = m.opts.project && m.opts.project();
      const words = running ? "A check is running; one at a time." : SWEEP_WORDS + (scoped ? " Only the ledger chosen above." : "");
      btn.disabled = running;
      btn.textContent = running ? "checking…" : SWEEP_LABEL;
      btn.title = words;
      if (tip) tip.textContent = words;
      say.innerHTML = sweepWords(s);
    }
  }
  // While answers are held (the
  // default; the Settings page turns it off), the press is back on every page, and the page tells the server when the
  // viewer goes out of sight (POST /api/answers/away; what is held goes after a short grace) and when a viewer page is in
  // sight again (POST /api/answers/here, also at every page load, so moving between viewer pages never sends). The
  // quiet-minutes timer is the server's own.
  const holdOn = () => !!(((OB.pending || {}).hold || {}).on);
  function holdSay(where) {
    const url = "/api/answers/" + where;
    if (where === "away") { try { if (navigator.sendBeacon && navigator.sendBeacon(url, "")) return; } catch (e) {} }
    fetch(url, { method: "POST", keepalive: true, headers: { "Content-Type": "application/json" }, body: "{}" })
      .then(() => { if (where === "here") outboxRefresh(); }).catch(() => {});
  }
  async function holdBoot() {
    if (obProposeMode() || !document.body) return;
    holdSay("here");
    try { const r = await fetch("/api/answers/pending"); const j = await r.json(); if (!r.ok || j.error) return; OB.pending = j; }
    catch (e) { return; }
    if (!holdOn()) return;
    fabMount();
    document.addEventListener("visibilitychange", () => holdSay(document.visibilityState === "hidden" ? "away" : "here"));
    window.addEventListener("pagehide", () => holdSay("away"));
    window.addEventListener("pageshow", e => { if (e.persisted) holdSay("here"); });
  }
  document.addEventListener("DOMContentLoaded", holdBoot);

  // ---- a file dropped on any page (0.103.0, 2026-11-03, brain-viewer T-0403) ----
  // The owner, 11/03, in the notepad: a file dragged onto the page it belongs to should land as part of what that page is
  // about, and something should work out what it is for. So a file dragged onto any page, or picked with the file press
  // in the notepad or in the Send press's note box, opens one small panel that says what the page is about (GET
  // /api/upload/context reads it from the page's address on the server: the call and its people, the thread, the item,
  // the project, the card, the file; Today is Today), with a note box. Add sends the bytes to POST /api/upload, which keeps
  // the file in inbox/uploads/ with that context and the note; it joins the next batch, or goes at once when the Settings
  // page says so. The viewer saves and labels, nothing more: the session works out what it is (file-drop-contract.md).
  // A part of a page that takes a file itself (the call page's transcript box, the notepad's pictures) keeps it: its own
  // handler marks the drop handled, and the veil stands aside while the file is over it.
  const DROP = { ctx: null, ctxFor: "", veil: null, panel: null, depth: 0, files: [], busy: false, done: null, timer: 0, mounted: false };
  const DROP_OWN = ".tx, aside.notepad .nbody, [data-own-drop]";
  const dropHasFiles = e => [...((e.dataTransfer && e.dataTransfer.types) || [])].includes("Files");
  const dropRoute = () => location.pathname + location.search;
  const dropSize = n => n < 1024 ? `${n} bytes` : n < 1048576 ? `${Math.round(n / 1024)} KB` : `${(n / 1048576).toFixed(1)} MB`;
  async function dropContext() {
    const r = dropRoute();
    if (DROP.ctx && DROP.ctxFor === r) return DROP.ctx;
    try {
      const res = await fetch("/api/upload/context?route=" + encodeURIComponent(r)), j = await res.json();
      if (res.ok && j && j.label) { DROP.ctx = j; DROP.ctxFor = r; }
    } catch (e) {}
    return DROP.ctx && DROP.ctxFor === r ? DROP.ctx : { label: "this page", kind: "page" };
  }
  function dropVeil(on, over) {
    if (!on) { if (DROP.veil) DROP.veil.hidden = true; return; }
    if (!DROP.veil) {
      const v = document.createElement("div");
      v.className = "dropveil"; v.hidden = true;
      v.innerHTML = `<div class="dropsay"><span class="k">Drop to add it to</span><strong></strong></div>`;
      document.body.appendChild(v);
      DROP.veil = v;
    }
    const own = over && over.closest && over.closest(DROP_OWN);
    DROP.veil.hidden = !!own;
    DROP.veil.querySelector("strong").textContent = (DROP.ctx && DROP.ctxFor === dropRoute()) ? DROP.ctx.label : "this page";
    if (!(DROP.ctx && DROP.ctxFor === dropRoute())) dropContext().then(c => { if (DROP.veil) DROP.veil.querySelector("strong").textContent = c.label; });
    // a drag let go outside the window, or taken back with Escape, sends no drop: the veil goes when the drag stops moving
    clearTimeout(DROP.timer);
    DROP.timer = setTimeout(() => { DROP.depth = 0; dropVeil(false); }, 900);
  }
  function dropMount() {
    if (DROP.mounted || obProposeMode() || !document.querySelector("nav.panels")) return;
    DROP.mounted = true;
    document.addEventListener("dragenter", e => { if (!dropHasFiles(e)) return; DROP.depth++; dropVeil(true, e.target); });
    document.addEventListener("dragover", e => {
      if (!dropHasFiles(e)) return;
      e.preventDefault();                       // the browser would otherwise open the file in place of the page
      if (!(e.target.closest && e.target.closest(DROP_OWN))) e.dataTransfer.dropEffect = "copy";
      dropVeil(true, e.target);
    });
    document.addEventListener("dragleave", e => { if (!dropHasFiles(e)) return; if (--DROP.depth <= 0) { DROP.depth = 0; dropVeil(false); } });
    document.addEventListener("drop", e => {
      DROP.depth = 0; clearTimeout(DROP.timer); dropVeil(false);
      if (!dropHasFiles(e) || e.defaultPrevented) return;
      e.preventDefault();
      dropOffer([...((e.dataTransfer && e.dataTransfer.files) || [])]);
    });
  }
  document.addEventListener("DOMContentLoaded", dropMount);
  // the file press (the notepad, the Send note box): the same panel, for a file picked rather than dragged
  function dropPick() {
    const inp = document.createElement("input");
    inp.type = "file"; inp.multiple = true; inp.style.display = "none";
    inp.addEventListener("change", () => { const fs = [...(inp.files || [])]; inp.remove(); if (fs.length) dropOffer(fs); });
    document.body.appendChild(inp); inp.click();
  }
  function dropPanel() {
    if (DROP.panel) return DROP.panel;
    const el = document.createElement("div");
    el.className = "droppanel no-gloss"; el.hidden = true;
    el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "Add a file to this page");
    document.body.appendChild(el);
    el.addEventListener("click", async e => {
      const t = e.target.closest("[data-dp]"); if (!t || t.disabled) return;
      e.preventDefault();
      const what = t.dataset.dp;
      if (what === "close") return dropClose();
      if (what === "more") return dropPick();
      if (what === "leave") { DROP.files.splice(+t.dataset.n, 1); return DROP.files.length ? dropPaint() : dropClose(); }
      if (what === "add") return dropAdd();
      if (what === "back") return dropTakeBack(t);
    });
    el.addEventListener("keydown", e => {
      if (e.key === "Escape" && !DROP.busy) { e.preventDefault(); dropClose(); return; }
      if (e.key === "Enter" && !e.shiftKey && e.target.matches("textarea") && !DROP.done) { e.preventDefault(); dropAdd(); }
    });
    // a file dragged onto the open panel joins it, whatever the page under it takes
    el.addEventListener("dragover", e => { if (dropHasFiles(e) && !DROP.done) { e.preventDefault(); e.dataTransfer.dropEffect = "copy"; } });
    el.addEventListener("drop", e => { if (!dropHasFiles(e) || DROP.done) return; e.preventDefault(); e.stopPropagation(); dropOffer([...e.dataTransfer.files]); });
    DROP.panel = el;
    return el;
  }
  async function dropOffer(files) {
    files = (files || []).filter(Boolean);
    if (!files.length) return;
    const el = dropPanel();
    if (DROP.done || el.hidden) { DROP.files = []; DROP.done = null; }
    DROP.files = DROP.files.concat(files);
    const keep = el.querySelector("textarea") ? el.querySelector("textarea").value : "";
    await dropContext();
    dropPaint(keep);
    el.hidden = false;
    setTimeout(() => { const ta = el.querySelector("textarea"); if (ta) ta.focus(); }, 0);
  }
  function dropPaint(note = "") {
    const el = dropPanel(), c = DROP.ctx || { label: "this page" };
    if (DROP.done) {
      const d = DROP.done, names = d.files.map(f => f.name).join(", ");
      const when = d.batch ? `It went to the main agent at ${obClock(d.batch)}.` : "It goes with your next Send.";
      el.innerHTML = `<button class="dpx" type="button" data-dp="close" aria-label="close">×</button>
        <p class="dp-done">Added <strong>${esc(names)}</strong> to ${esc(d.context.label)}. ${esc(when)}</p>
        ${d.note ? `<p class="dp-yours"><span class="k">your note</span> ${esc(d.note)}</p>` : ""}
        <div class="dp-row"><span class="spacer"></span>${d.batch ? "" : `<button class="btn" type="button" data-dp="back" title="remove ${d.files.length === 1 ? "it" : "them"} before ${d.files.length === 1 ? "it goes" : "they go"}; nothing reaches the main agent">take it back</button>`}
          <button class="btn primary" type="button" data-dp="close">Done</button></div>
        <p class="dp-say meta" aria-live="polite"></p>`;
      return;
    }
    el.innerHTML = `<button class="dpx" type="button" data-dp="close" aria-label="close">×</button>
      <p class="dp-to"><span class="k">Add to</span> <strong>${esc(c.label)}</strong></p>
      <ul class="dp-files">${DROP.files.map((f, i) => `<li><span class="n">${esc(f.name || "file")}</span><span class="meta">${esc(dropSize(f.size || 0))}</span>
        <button class="btn" type="button" data-dp="leave" data-n="${i}" title="leave this file out" aria-label="leave ${esc(f.name || "this file")} out">×</button></li>`).join("")}</ul>
      <textarea class="dp-note" rows="2" placeholder="what it is for (optional)" aria-label="what it is for, optional">${esc(note)}</textarea>
      <div class="dp-row"><button class="btn" type="button" data-dp="more" title="pick another file to add with these">${CLIP_SVG}another file</button><span class="spacer"></span>
        <button class="btn" type="button" data-dp="close">Cancel</button><button class="btn primary" type="button" data-dp="add">Add</button></div>
      <p class="dp-say meta" aria-live="polite"></p>`;
  }
  function dropClose() {
    if (!DROP.panel || DROP.busy) return;
    DROP.panel.hidden = true; DROP.files = []; DROP.done = null;
  }
  const dropRead = f => new Promise((ok, no) => {
    const fr = new FileReader();
    fr.onload = () => ok(String(fr.result || ""));
    fr.onerror = () => no(new Error(`${f.name} could not be read`));
    fr.readAsDataURL(f);
  });
  async function dropAdd() {
    const el = dropPanel(); if (DROP.busy || !DROP.files.length) return;
    const say = el.querySelector(".dp-say"), add = el.querySelector('[data-dp="add"]'), ta = el.querySelector("textarea");
    DROP.busy = true; if (add) { add.disabled = true; add.textContent = "Adding…"; }
    try {
      const files = [];
      for (const f of DROP.files) files.push({ name: f.name, data: await dropRead(f) });
      const r = await fetch("/api/upload", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ route: dropRoute(), note: ta ? ta.value : "", files }) });
      const j = await r.json().catch(() => ({}));
      if (!r.ok || !j.ok) throw new Error(j.error || `the viewer answered ${r.status}`);
      DROP.done = j;
      DROP.busy = false;
      dropPaint();
      if (OB.fab) outboxRefresh();
    } catch (e) {
      DROP.busy = false;
      if (add) { add.disabled = false; add.textContent = "Add"; }
      if (say) say.textContent = `Not added: ${e.message}`;
    }
  }
  async function dropTakeBack(btn) {
    const d = DROP.done; if (!d) return;
    btn.disabled = true;
    const say = DROP.panel.querySelector(".dp-say"), left = [];
    for (const f of d.files) {
      const j = await obPost("/api/upload/takeback", { path: f.path });
      if (!j.ok) left.push(`${f.name}: ${j.error || "not taken back"}`);
    }
    if (OB.fab) outboxRefresh();
    if (left.length) { btn.disabled = false; say.textContent = left.join(" · "); return; }
    DROP.done = null; DROP.panel.hidden = true; DROP.files = [];
  }

  // ---- the day (2026-09-15, ledger T-0150) ----
  // The owner asked for one place to see the questions that are holding work back. The Today page
  // is composed IN THE BROWSER out of one read every page already makes -- GET /api/projects, which carries every
  // ledger the registry names and the server's own `today` -- so nothing is computed on the server and nothing is
  // stored anywhere (rules 1 and 2). It lives here rather than in the page because the home's "today" link paints its
  // count from the same function: the number on the link and the page it opens cannot disagree.
  const DAY_RECENT_DAYS = 7;
  const dayBack = (iso, n) => { const p = String(iso || "").split("-").map(Number); return p[0] ? isoDay(new Date(p[0], p[1] - 1, p[2] - n)) : ""; };
  // newest first, everywhere on this page: asked (or created) descending, then id descending
  const byNewestDay = (a, b) => String(b.created || "").localeCompare(String(a.created || "")) || String(b.id || "").localeCompare(String(a.id || ""));
  function dayModel(data) {
    const today = (data && data.today) || isoToday();
    const items = [];
    for (const p of (data && data.projects) || []) {
      if (!p.exists) continue;
      for (const g of p.groups || []) for (const i of g.items || [])
        items.push(Object.assign({}, i, { project: p.id, projectName: p.short || p.name, milestone: g.name, ledger: p.path }));
    }
    // what a question blocks: an open task writes `blocked:` in its own words, which may be the question's id alone
    // ("blocked:Q-0002") or a sentence naming it, so the id is looked for INSIDE that text -- and only on the same
    // ledger, because ids run from Q-0001 on every file.
    const holdsUp = q => items.filter(i => i.kind === "task" && i.mark !== "x" && i.blocked
                                        && i.project === q.project && String(i.blocked).includes(q.id));
    const questions = items.filter(i => i.kind === "question" && i.mark === "?" && (i.to || OWNER) === OWNER)
      .sort(byNewestDay).map(q => Object.assign({}, q, { holds: holdsUp(q).map(i => i.text) }));
    const cut = dayBack(today, DAY_RECENT_DAYS);
    const recent = questions.filter(q => String(q.created || "") >= cut), older = questions.filter(q => String(q.created || "") < cut);
    // ---- the blocking ones first (2026-09-16, ledger T-0163) ----
    // The most important questions, the ones blocking work, should come first and be easy to reach. Important is not a judgement made here: a question is blocking when an OPEN TASK on its own
    // ledger carries `blocked:` naming it, which is exactly the relation `tasks.py block` writes and `answer` releases.
    // Most held up first, then newest, so the one question that frees three pieces of work sits above the one that frees
    // one. The rest keep the order they had, newest first, split at the seven-day line the page already folds on.
    const blocking = questions.filter(q => q.holds.length)
      .sort((a, b) => b.holds.length - a.holds.length || byNewestDay(a, b));
    const rest = questions.filter(q => !q.holds.length);
    const restRecent = rest.filter(q => String(q.created || "") >= cut), restOlder = rest.filter(q => String(q.created || "") < cut);
    // due today or earlier: an open task past its day or on it, a held task whose day has come (it is back), and a
    // question carrying a due date. Each item once, whichever reason came first, with the reason kept for the row.
    const due = [], seen = new Set();
    const add = (i, why, sort) => { const k = i.project + "/" + i.id; if (seen.has(k)) return; seen.add(k); due.push(Object.assign({}, i, { why, daysort: sort })); };
    for (const i of items) {
      const open = i.mark === " ";
      if (i.kind === "task" && open && i.due && i.due < today) add(i, "overdue", "0" + i.due);
      else if (i.kind === "task" && open && i.due === today) add(i, "due today", "1");
      else if (i.kind === "task" && open && i.until && i.until <= today) add(i, "back today", "2");
      else if (i.kind === "question" && i.mark === "?" && i.due && i.due <= today) add(i, i.due < today ? "overdue" : "due today", i.due < today ? "0" + i.due : "1");
    }
    due.sort((a, b) => String(a.daysort).localeCompare(String(b.daysort)) || byNewestDay(a, b));
    const closed = items.filter(i => (i.kind === "task" && i.done === today) || (i.kind === "question" && i.answered === today)).sort(byNewestDay);
    return { today, cut, recentDays: DAY_RECENT_DAYS, items, questions, recent, older, blocking, rest, restRecent, restOlder, due, closed,
             counts: { waiting: questions.length, older: older.length, due: due.length, closed: closed.length,
                       blocking: blocking.length, rest: rest.length, restOlder: restOlder.length,
                       total: questions.length + due.length } };
  }
  // the one read the page and the home's link both make
  async function dayLoad() {
    const r = await fetch("/api/projects");
    const j = await r.json();
    if (!r.ok || j.error) throw new Error(j.error || ("the server answered " + r.status));
    learnLedger(j);                                   // every code in every body can now read as the item it names
    return j;
  }

  // a task row: the checkbox writes done / reopen. `opts.project` is the ledger it belongs to; `opts.today` marks overdue.
  // ---- the Workspace link (0.63.0): one item's page, everything needed to answer or do it; on every item the app draws ----
  const workHref = (i, project) => { const p = project || (i && i.project) || ""; return p && i && i.id ? `/item?item=${encodeURIComponent(p)}/${encodeURIComponent(i.id)}` : ""; };   // 0.125.1: /item, not the old /work address, so no "moved" line on every press
  const workLink = (i, project) => { const h = workHref(i, project); return h ? `<a class="worklink" href="${h}" title="open its workspace: the item, its brief, its files, its people and its thread on one page">workspace</a>` : ""; };

  // ---- 10/28: where a press lands, and one order for "most relevant first" ----
  // The owner, 10/28, after a press from Today's In progress strip opened a page with the item somewhere below: "the page
  // could scroll and go to the box where it could flash when taken there." land() opens the folds around the item a link
  // named, brings its box to the top of the page, flashes it twice (.landing) and leaves the outline on it (.refhit).
  // Every page that takes an item in its address lands on it this way. Most pages scroll inside their main column, under
  // the header, so the box stops a little below that column's top; a page that scrolls as a whole stops it under the
  // sticky header instead.
  function land(el) {
    if (!el) return;
    for (let d = el.closest("details"); d; d = d.parentElement && d.parentElement.closest("details")) d.open = true;
    let box = null;
    for (let p = el.parentElement; p && p !== document.body && !box; p = p.parentElement) {
      const o = getComputedStyle(p).overflowY;
      if ((o === "auto" || o === "scroll") && p.scrollHeight > p.clientHeight) box = p;
    }
    const hd = document.querySelector("header.bar");
    // inside a column: room for its sticky back line and the label of the group the box is in
    el.style.scrollMarginTop = (box ? 48 : Math.round(hd ? hd.getBoundingClientRect().bottom : 0) + 12) + "px";
    el.classList.add("refhit", "landed");
    el.classList.remove("landing"); void el.offsetWidth; el.classList.add("landing");
    clearTimeout(el._landT); el._landT = setTimeout(() => el.classList.remove("landing"), 2000);
    requestAnimationFrame(() => { if (el.scrollIntoView) el.scrollIntoView({ block: "start" }); });   // jsdom has no scrolling
  }
  // Today's In progress strip and the
  // thread page rank with this one function, so the next move an instrument previews is the first of the owner's items
  // its thread draws. In order: the thread's own items (they link it, or sit on its own ledger) before those that only
  // name its people or its words; the owner's before anyone else's; one other work waits on before one that holds
  // nothing; the soonest due day (one past its day is the soonest, and none comes after every dated one); the newest by
  // the day it was asked or filed; then its ledger and id, so a set filed together reads in its own order.
  // a thread row's `why` is the list of reasons the thread takes it in; a Today row's is one word (late, today), never own
  const rankOwn = i => !!i && (i.own === true || (Array.isArray(i.why) && i.why.some(w => w === "linked" || w === "own ledger")));
  const rankWho = i => i.who || (i.kind === "question" ? (i.to || OWNER) : i.owner);
  function rank(a, b) {
    return (rankOwn(a) ? 0 : 1) - (rankOwn(b) ? 0 : 1)
      || (rankWho(a) === OWNER ? 0 : 1) - (rankWho(b) === OWNER ? 0 : 1)
      || ((b.holdsUp || []).length ? 1 : 0) - ((a.holdsUp || []).length ? 1 : 0)
      || String(a.due || "9999-99-99").localeCompare(String(b.due || "9999-99-99"))
      || String(b.created || "").localeCompare(String(a.created || ""))
      || String(a.project || "").localeCompare(String(b.project || "")) || String(a.id || "").localeCompare(String(b.id || ""));
  }

  // ---- the survey type (0.78.0): a question tagged `survey` is answered on a page of its own ----
  // A survey puts many statements at once, each answered with one press and a line if wanted, so its card carries ONE
  // press, Take the survey, in place of the choices and the answer box (Today, the thread page and the workspace). It
  // opens /survey with the item's first linked .md (the survey file) and the question itself as <ledger>:<id>, which the
  // page's Finish answers. A survey question that links no .md keeps the ordinary presses: there is no page to open.
  const isSurvey = i => !!i && (i.tags || []).some(t => String(t).toLowerCase() === "survey");
  const surveyDoc = i => (i.links || []).map(l => String(l || "").trim().replace(/^\[\[|\]\]$/g, "").split("|")[0].split("#")[0].replace(/^\.\//, ""))
    .find(l => /\.md$/i.test(l) && !/^\/|^[a-z][a-z0-9+.-]*:/i.test(l)) || "";
  function surveyHref(i, project) {
    const p = project || (i && i.project) || "", doc = isSurvey(i) ? surveyDoc(i) : "";
    return doc && p && i.id ? `/survey?path=${encodeURIComponent(doc)}&q=${encodeURIComponent(p + ":" + i.id)}` : "";
  }
  const surveyPress = (i, project) => { const h = surveyHref(i, project);
    return h ? `<a class="btn primary survey" href="${esc(h)}" title="answer it on its own page: one press per statement, a line if you want, then Finish">Take the survey</a>` : ""; };

  // ---- the pick type (0.79.0): a question tagged `pick` is answered by choosing between things to look at ----
  // Its options carry a link each, `Name=brain/relative/path` (read here the way the ledger tool's option_parts reads
  // it: the name is the press and the answer, the link the thing itself; an option with no `=` is plain), and its
  // workspace opens on those things side by side with the answer under each (workspace.js pickBlock). Today, the thread
  // page and the workspace list draw one lead press, Compare, that opens it; Today keeps the option presses beside it, so
  // an answer already known is one press. A pick with fewer than two linked options is an ordinary question.
  function optionParts(raw) {
    const s = String(raw || "").replace(/\s+/g, " ").trim(), k = s.indexOf("=");
    if (k > 0) {
      const name = s.slice(0, k).trim(), link = s.slice(k + 1).trim();
      if (name && link && (link.includes("/") || /\.[A-Za-z0-9]{1,8}(#.*)?$/.test(link))) return { name, link };
    }
    return { name: s, link: "" };
  }
  const optionList = i => String((i && i.options) || "").split("|").map(x => x.trim()).filter(Boolean).map(optionParts);
  const isPick = i => !!i && i.kind !== "task" && (i.tags || []).some(t => String(t).toLowerCase() === "pick")
    && optionList(i).filter(o => o.link).length >= 2;
  function pickHref(i, project) {
    const p = project || (i && i.project) || "";
    return isPick(i) && p && i.id ? `/thread?item=${encodeURIComponent(p)}/${encodeURIComponent(i.id)}` : "";
  }
  // opts.href: where the press goes instead (the thread page focuses the item in place); opts.focus: the data-focus key
  const pickPress = (i, project, opts = {}) => { const h = pickHref(i, project) && (opts.href || pickHref(i, project));
    return h ? `<a class="btn primary pick" href="${esc(h)}"${opts.focus ? ` data-focus="${esc(opts.focus)}"` : ""} title="open it on the things to choose between, side by side, each with its answer press under it">Compare</a>` : ""; };
  // after an answer pressed on the comparison: back to the page the user came from (the app's own trail), Today when
  // there is none. The thread page focused in place came from the thread page itself.
  function pickReturn() {
    const here = location.pathname + location.search, a = trailRead();
    for (let k = a.length - 1; k >= 0; k--) {
      if (a[k].u.split("#")[0] !== here) { ssSet(TRAIL_POP, "1"); location.href = a[k].u; return a[k].u; }
    }
    location.href = "/"; return "/";
  }

  // ---- the kind line (0.81.0): a card whose item carries a tag that changes what kind of card it is says so, once ----
  // A survey, a pick and a test each draw other presses than an ordinary question or task, and a friction card is not an
  // item at all, so each card of those kinds carries one small sentence under its words and above its presses: what the
  // kind is and what its press does, for someone meeting it cold. Today, the thread page, the workspace and the shared
  // row and card all draw it from here. A survey that links no page and a pick with fewer than two things to look at are
  // ordinary questions, and say nothing.
  const KIND_WORDS = {
    survey: "A survey: a page of statements to answer one by one; Take the survey opens it, and Finish answers this question.",
    pick: "A pick: a choice between things to look at; Compare opens them side by side, and the press under one answers this question.",
    test: "A test: numbered steps to try in this app; done means they held.",
    friction: "A pattern the brain thinks you reacted to; say whether it annoyed you, or leave a line.",
  };
  const isTestTagged = i => !!i && i.kind === "task" && (i.tags || []).some(t => { t = String(t).toLowerCase(); return t === "test" || /^test-/.test(t); });
  function kindOf(i, project) {
    if (!i) return "";
    if (i.kind === "question" && surveyHref(i, project || i.project || "_")) return "survey";
    if (isPick(i)) return "pick";
    if (isTestTagged(i)) return "test";
    return "";
  }
  // kindLine(item, project) for a ledger item, or kindLine("friction") for a kind named outright
  const kindLine = (i, project) => { const k = typeof i === "string" ? i : kindOf(i, project);
    return k && KIND_WORDS[k] ? `<div class="kindline" data-kind="${esc(k)}">${esc(KIND_WORDS[k])}</div>` : ""; };

  // ---- one place to act, one place to read (0.65.0, 2026-10-06, Round 1 of the viewer review) ----
  // An item is acted on on Today (and on its own Thread page, the one place its context is read, and the rating page for
  // the things to try). Every other page that draws the task card -- the People drawer, the Reader, the chat -- shows
  // the item's state and a link to it on Today instead of its own presses. Today opens the linked item at the top of its
  // queue (`/?item=<ledger>/<id>`), with its presses, whether or not it is due. Projects has acted again since 0.93.0
  // (the easy-to-use rule 5) and Battery answers its questions since 0.122.0; 0.127.0 names both here, so the card
  // they draw acts without an option.
  // 0.128.3: Replies acts too (the page charter's principle 5, he acts where he reads): a card there carries its presses
  // 0.137.0: People acts too (the charter's principle 5, "he acts where he reads", after the 10/06 one-place rule): the
  // tasks under an open card's Open for you carry their presses (the 11/26 look: "nothing can be done here yet")
  const ACT_PAGES = new Set(["today", "thread", "threads", "fromclaude", "projects", "battery", "replies", "search", "people"]);   // 0.66.0: work folded into threads, review into fromclaude; 0.128.8: search
  const actsHere = opts => opts.act === true || (opts.act !== false && ACT_PAGES.has(pageId()));
  const todayHref = (i, project) => { const p = project || (i && i.project) || ""; return p && i && i.id ? `/?item=${encodeURIComponent(p)}/${encodeURIComponent(i.id)}` : "/"; };
  const todayLink = (i, project) => `<a class="todaylink" href="${todayHref(i, project)}" title="answer it, close it or put it off on Today">on Today</a>`;
  function stateMark(i) {
    const s = i.kind === "question" ? (i.mark === "?" ? ["open", "\u25CB", "waiting for an answer"] : ["done", "\u2713", "answered"])
      : i.mark === "x" ? ["done", "\u2713", "done"] : i.mark === "-" || i.blocked ? ["blocked", "\u25CC", "waiting on another item"]
      : heldNow(i) ? ["held", "\u25D4", "put off until " + (i.until || "later")] : ["open", "\u25CB", "open"];
    return `<span class="smark ${s[0]}" title="${esc(s[2])}" aria-label="${esc(s[2])}">${s[1]}</span>`;
  }

  // 0.127.0: itemRow and itemRowRead (the shared row, 0.8.0 to 0.126.0) and the question card's document press (askDocs,
  // 2026-09-23 to 0.126.0) are gone: every task and question on every page is the task card below (BV.card), whose file
  // chips name a document by its title or first heading (titleFill) as the document press did.
  // 0.89.0: a document link drawn with its file name reads as the document's title once GET /api/titles answers
  // (0.128.9: TITLE_CACHE is declared with the words, above, since plainName reads it)
  // 0.128.7 (the words pass): a document's title as a person would say it; 0.128.9: the title is the file's own words, as
  // written (the server names a call file and a call's report by the call, part_words.py), so only a time in UTC is read
  // as the time here, a day written as a date at the end reads as m/d, and a name the brain holds a card for in lower case
  // is written as the card writes it ("review for ana" reads "review for Ana"). No first letter is raised by rule.
  function titleWords(t) {
    let s = String(t || "").replace(/^\s*import[- ]?checkup\s*(?:report)?\s*[—–:-]+\s*/i, "");
    s = utcLocal(s).replace(/(\s*[—–,-]\s*)(\d{4})-(\d{2})-(\d{2})\s*$/, (m, sep, y, mo, d) => s.includes(`${+mo}/${+d}`) ? "" : `${sep}${+mo}/${+d}`);
    return nameWords(s);
  }
  // 0.128.9: every file face is named by the server, a hundred paths to a request (the server reads no more than that in
  // one; Projects draws 570 links, and every one past the first hundred was left with its file's name for good)
  function titleFill(root) {
    const els = [...(root || document).querySelectorAll("[data-title-of]:not([data-titled])")]; if (!els.length) return;
    for (const e of els) e.dataset.titled = "1";
    const want = [...new Set(els.map(e => e.dataset.titleOf))].filter(p => !TITLE_CACHE.has(p));
    const asks = [];
    for (let k = 0; k < want.length; k += 100) {
      const part = want.slice(k, k + 100);
      asks.push(fetch("/api/titles?" + part.map(p => "path=" + encodeURIComponent(p)).join("&"))
        .then(r => r.ok ? r.json() : {}).then(j => {
          if (j && j.words && typeof j.words === "object") for (const [w, f] of Object.entries(j.words)) if (!WORDS[w]) WORDS[w] = f;
          for (const p of part) TITLE_CACHE.set(p, ((j && j.titles) || {})[p] || null);
        }).catch(() => {}));
    }
    Promise.all([Promise.all(asks), peopleCards().catch(() => null)]).then(() => {   // 0.128.7: the names a title capitalizes are read first
      for (const e of els) {
        const t0 = TITLE_CACHE.get(e.dataset.titleOf);
        if (!t0) { delete e.dataset.faceBase; continue; }     // no title: the file's name as written stays
        const t = titleWords(t0), frag = e.querySelector(".frag");
        e.textContent = t; if (frag) { e.append(" "); e.appendChild(frag); }
        e.dataset.faceBase = t;
      }
      faceDedupe(document);
    });
  }
  // what a page draws is filled in after it is drawn: corrections, document titles and Claude's replies (0.127.0: the
  // question card's document press, which this watcher used to fill, is gone with the card)
  let fillTimer = null;
  function fillWatch() {
    if (!window.MutationObserver || !document.body) return;
    new MutationObserver(() => { clearTimeout(fillTimer); fillTimer = setTimeout(() => { corrFill(document); titleFill(document); exchangeFill(document); personFill(document); callTagFill(document); faceDedupe(document); }, 60); })
      .observe(document.body, { childList: true, subtree: true });
  }
  if (typeof document !== "undefined") {
    if (document.body) fillWatch(); else document.addEventListener("DOMContentLoaded", fillWatch);
  }

  // ---- a question's presses (moved here from projects.html in 0.58.0; rewritten 0.59.3, 2026-10-05) ----
  // The asker names them when it can: the item's `options` field (tasks.py `ask --options "A | B | C"`, or the `options`
  // verb on a question that exists) is the presses, read before any guess. Without one they are read off the question's
  // own words: a short list stated right after the question ("Accept, reword, or strike." / "Options: a, b."), "yes or
  // no", named alternatives ("A, B, or C", "light or dark", the list after a colon or after a wh-question's last comma),
  // and in a question that opens with an auxiliary ("Should X become A or B, or C?") the alternatives are the short
  // tails, never the whole clause. A wh-question with no list, two questions joined by "and", or a choice longer than a
  // short phrase -> null, the box. Projects and Today's queue both draw from this one rule. 10/05: the owner found a
  // three-way question drawn with Yes / No, which is what the old rule fell back to whenever it could not split the sentence.
  const WH = /\b(which|what|how|who|whom|when|where|why)\b/i;
  const AUX = /^(is|are|do|does|did|should|shall|can|could|will|would|may|has|have)\b/i;
  const wordsOf = x => String(x || "").trim().split(/\s+/).filter(Boolean);
  function namedPresses(list) {
    // a candidate that still carries a question inside it ("no, and if yes, which day") is not a press
    const out = list.map(x => String(x || "").trim().replace(/^(or|and|else)\s+/i, "").replace(/[.,;:\s]+$/, "")).filter(Boolean)
      .filter(x => !WH.test(x) && !AUX.test(x) && !/,\s*and\s+/i.test(x) && !/^something else/i.test(x));
    if (out.length < 2 || out.length > 6 || out.some(x => wordsOf(x).length > 9)) return null;
    return out.map(x => x.charAt(0).toUpperCase() + x.slice(1));
  }
  function choices(q) {
    const item = q && typeof q === "object" ? q : null;
    // Explicit choices bypass the wording checks used to infer choices from a question.
    if (item && item.options) {
      // 0.79.0: an option may carry the thing to look at (`Name=path`); the press is its name only
      const named = String(item.options).split("|").map(x => optionParts(x).name.replace(/[.;:\s]+$/, "")).filter(Boolean);
      if (named.length >= 2 && named.length <= 6) return named.map(x => x.charAt(0).toUpperCase() + x.slice(1));
    }
    const t = String((item ? item.text : q) || "").replace(/<!--[\s\S]*?-->/g, "").replace(/\([^()]*\)/g, "").replace(/\s+/g, " ");
    const end = t.lastIndexOf("?"); if (end < 0) return null;
    // a list stated after the question: the first sentence when it is a bare short list, an "Options:" sentence anywhere
    const after = t.slice(end + 1).trim().split(/(?<=[.!])\s+/);
    for (let k = 0; k < after.length; k++) {
      const m = /^(?:options|choices|answers)\s*:\s*(.+)$/i.exec(after[k].trim());
      if (!m && k > 0) continue;
      const body = m ? m[1] : after[k].trim();
      if (!body) continue;
      const parts = body.split(/,\s*or\s+|\s+or\s+|,\s*/i);
      if (parts.length >= 2 && (m || (/\bor\b/i.test(body) && parts.every(x => wordsOf(x).length <= 4)))) { const r = namedPresses(parts); if (r) return r; }
    }
    const head = t.slice(0, end);
    const cut = Math.max(head.lastIndexOf(". "), head.lastIndexOf("? "), head.lastIndexOf("! "), head.lastIndexOf("; "));
    const s = head.slice(cut + 1).trim().replace(/[,\s]+$/, "");
    if (/(^|[\s,])yes or no$/i.test(s)) return ["Yes", "No"];
    const colon = s.lastIndexOf(": ");
    let tail = colon >= 0 ? s.slice(colon + 2) : s;
    // a wh-question's list sits after its last comma: "Where does it live, the brain root or profiles/?"
    if (colon < 0 && WH.test(tail) && /\bor\b/i.test(tail) && tail.lastIndexOf(", ") >= 0) tail = tail.slice(tail.lastIndexOf(", ") + 2);
    if (/\bor\b/i.test(tail)) {
      let parts;
      if (/,\s*or\s+/i.test(tail)) { const [a, ...rest] = tail.split(/,\s*or\s+/i); parts = a.split(/,\s+|\s+or\s+/i).concat(rest); }
      else parts = tail.split(/\s+or\s+/i);
      // the clause came along with the first alternative ("Should the background be light"): keep its tail, as many
      // words as the longest of the others
      if (parts.length >= 2 && (AUX.test(parts[0]) || WH.test(parts[0].split(" ")[0]))) {
        const k = Math.min(4, Math.max(...parts.slice(1).map(x => wordsOf(x).length)));
        parts = [wordsOf(parts[0]).slice(-k).join(" ")].concat(parts.slice(1));
      }
      return namedPresses(parts);     // alternatives too long or too many for a press: the box, never a Yes / No
    }
    if (WH.test(s)) return null;
    if (/,\s*and\s+(is|are|do|does|did|should|shall|can|could|will|would|may|has|have)\b/i.test(s)) return null;
    return ["Yes", "No"];
  }

  // ---- the one task card (0.126.0, the task-renderers audit of 2026-11-12) ----
  // A task, a question, a decision, a survey, a pick and an answered question are drawn by this one function on every
  // page that draws one (Today, the thread page, the workspace, Projects, People, the chat, the Reader and Battery since
  // 0.127.0). Seven renderers had grown one per page (Today's queueRow and heldRow, itemRow,
  // questionCard, the workspace's row, the thread page's row, Projects' rowHTML/qHTML, Battery's rows), and a feature
  // landed in one copy and not the others. Its parts are the union of what they drew; what a page needs differently is
  // a named option below, never a second renderer and never a string replace on the card's HTML afterwards. The options
  // a card was drawn with are listed on it (data-tc-opts), and card.test.py draws one task and one question through
  // every page that calls this and fails when two cards differ in a way no named option explains. BV.card.wire(root,
  // opts) is the one handler for the card's presses. A change to how an item is drawn is made here and checked on every
  // page that draws it (card.test.py).
  //
  // BV.card(item, opts) -> one `<li class="tc ...">`. The item is a ledger item as GET /api/projects, /api/thread or
  // /api/work carries it; holdsUp and waitsOn, when the page has worked them out, are lists of {id, project, text}.
  // A file the item links is always one press that opens the side panel (a PDF included); nothing in the card leaves
  // the page to open a file. The named options:
  //   project    the ledger id when the item does not carry it
  //   today      YYYY-MM-DD, for late, due today and back today (default: this computer's day)
  //   number     the number in the left column (Today's lists, the thread page's lists)
  //   why        Up first and the ranked lists: {text, tag, reason, pin}, or a string: the picked mark or the rank's
  //              reason, and why it is up here
  //   fresh      the new-since-your-last-look mark {why, by, at}: a "new" badge with what changed and when
  //   label      (item) => the project's short name (Today reads the ledgers' short names from the settings); false: no
  //              project name (0.127.0: Projects with one project chosen, the chat's per-project folds)
  //   focusHref  (item) => the address that focuses an item in place (the thread page): the workspace press, Compare
  //              and a press on the card focus it here (BV.card.wire's focus)
  //   inPage     (project, id) => true when that item is drawn on this page, so a holds-up press focuses it in place
  //              (with focusHref); any other holds-up or waiting-on press opens that item's workspace
  //   focused    the item the page is focused on, outlined
  //   landed     the item an address named: outlined (BV.land's mark), "flash" while the flash runs
  //   facets     the workspace's own card: the line of asked by, written, due, holds up and blocked by
  //   work       false on the item's own workspace: no workspace press
  //   pickShown  the comparison band above draws this pick's presses and box, so the card draws none of them
  //   text       (text, project) => html: the page's own text renderer (the thread page names paths and refs)
  //   nameFile   (path) => {name, href?}: names a linked file by what it is (the thread page); href only for a
  //              thread's subject file, which opens that thread
  //   keep       Today's Passed over fold: a keep it press first (Today's rank handles it, not the ledger)
  //   undo       Today's Closed today: the item was pressed today, so it carries undo (and change answer)
  //   closable   false: no done press (an item shared with you that only its owner closes)
  //   foot       html for one line at the card's foot (who shared it; where a member's press stands)
  //   id         the element id, when t-/q-<project>-<id> is not it
  //   readOnly   true: no presses, saying where it is pressed (default: BV.actsHere, the 10/06 one-place-to-act rule)
  //   noToday    read only, with no "on Today" press (a shared item that is not on this person's Today)
  //   compact    0.127.0, the Projects list: true, or {open}. A row in a list rather than a card on its own: a checkbox in
  //              the kind label's place closes or reopens a task (the done and reopen presses give way to it; anything
  //              else shows its state mark there), the one day that matters in a column at the right (done, since, today,
  //              late, due or written) in place of those badges, and a task's words clipped to two lines until they are
  //              pressed, which opens its second layer: its steps, note, replies, presses and where it came from
  //              (BV.card.wire toggles it and tells the page through opened; {open: true} draws it open after a repaint)
  //   minimal    0.127.0, Today's instruments: the next move on a project: its words cut to one line and the one press its
  //              kind carries (a named choice, Take the survey, Compare, the answer box, done); nothing else
  //   answerInReplies  0.128.3, Replies: an answered question whose answer is the "you answered" line of its replies block
  //              (the page hands that block the answer and Claude's reply to it), so the card does not draw the answer twice
  //   reply      0.128.4, Replies: a question carries the task's reply press and box too, open or answered, so what Claude
  //              said can be answered where it is read (the item stays as it is; the note goes with the next send)
  // Where the card can be pressed it is a picture host for attach.js (0.127.0): the attach control sits in its answer
  // box or its reply box, and the pictures it links are drawn as thumbnails under its files.
  const TC_OPTS = ["number", "why", "fresh", "label", "focusHref", "inPage", "focused", "landed", "facets", "work", "pickShown",
                   "text", "nameFile", "keep", "undo", "closable", "foot", "id", "readOnly", "noToday", "compact", "minimal", "answerInReplies", "reply"];
  const TC_NEW = { filed: "filed for you", reassigned: "handed to you", returned: "back to you", answered: "answered", noted: "noted", changed: "changed",
                   replied: "Claude replied" };   // 0.128.3: Replies marks a card whose reply came since the page was last opened
  const tcDay = iso => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || "")); return m ? `${+m[2]}/${+m[3]}` : ""; };
  // 0.128.9: a handle reads as the person ("for Ana", never "for ana")
  const tcWho = w => { const s = String(w || ""); return !s ? "" : s === OWNER ? "you" : handleWords(s); };
  // when a change was: the time today, the day before that (never a weekday written from memory)
  function tcWhen(at, today) {
    const m = /^(\d{4}-\d{2}-\d{2})T(\d{2}):(\d{2})/.exec(String(at || ""));
    if (!m) return "";
    if (m[1] === today) return m[2] === "00" && m[3] === "00" ? "today" : `${(+m[2] % 12) || 12}:${m[3]}${+m[2] < 12 ? "am" : "pm"}`;
    return tcDay(m[1]);
  }
  function tcFresh(f, today) {
    if (!f) return "";
    const words = f.why === "answered" && f.by ? `answered by ${tcWho(f.by)}` : (TC_NEW[f.why] || "changed"), when = tcWhen(f.at, today);
    const say = esc(words) + (when ? " " + esc(when) : "");
    return `<span class="badge new" title="new since you last looked: ${say}">new</span><span class="newwhy">${say}</span>`;
  }
  function tcWhy(w) {
    if (!w) return "";
    if (typeof w === "string") return `<div class="pickwhy"><span class="kicker">why it is up here</span> ${esc(w)}</div>`;
    if (w.tag || w.pin) return `<div class="pickwhy ranked">${w.pin ? `<span class="rtag r-pin" title="a session picked it for the top today">picked</span> `
      : `<span class="rtag r-${esc(w.reason || "")}">${esc(w.tag)}</span> `}${esc(w.text || "")}</div>`;
    return w.text ? `<div class="pickwhy"><span class="kicker">why it is up here</span> ${esc(w.text)}</div>` : "";
  }
  // one item another one holds up or waits on, as a press: focused in place when it is on this page, else its workspace
  function tcRel(x, opts) {
    const raw = String((x && x.text) || ""), cut = raw.length > 110 ? raw.slice(0, 108).replace(/\s+\S*$/, "") + "…" : raw;
    const words = ledgerText(cut, x.project).replace(/<span class="idref-k">[^<]*<\/span>/g, "").replace(/<[^>]+>/g, "");
    if (!x.id || !x.project) return `<span class="relx">${words}</span>`;
    const k = x.project + "/" + x.id;
    if (opts.focusHref && opts.inPage && opts.inPage(x.project, x.id))
      return `<a class="idpress" href="${esc(opts.focusHref(x))}" data-focus="${esc(k)}" title="work on it here">${words}</a>`;
    return `<a class="idpress" href="${esc(workHref(x, x.project))}" title="open its workspace">${words}</a>`;
  }
  // one link of the item as a chip at the card's foot: a file opens the side panel (fileLink), a page of the app goes there
  // 0.128.10 (the measuring of 0.128.9: Shared showed "example-video.mp4"): a recording or a video an item
  // links is named for what it is on this item, and its place and day among the item's others ("video 2 of 3, 11/4")
  const MEDIA_KIND = [[/\.(mp4|mov|webm|mkv|avi)$/i, "video"], [/\.(m4a|mp3|wav|ogg|flac)$/i, "recording"]];
  const mediaKind = t => (MEDIA_KIND.find(([re]) => re.test(String(t || "").split(/[?#]/)[0])) || [])[1] || "";
  function tcFile(l, opts, media) {
    const raw = String(l || "").trim();
    const mk = !/^\[\[[^\]]*\|/.test(raw) && mediaKind(linkTarget(raw));
    if (mk && media) {
      const t = linkTarget(raw), same = media.filter(x => mediaKind(x) === mk), k = same.indexOf(t), d = dayOfPath(t);
      return fileLink(`[[${t}|${same.length > 1 ? `${mk} ${k + 1} of ${same.length}` : `the ${mk}`}${d ? ", " + d : ""}]]`);
    }
    if (opts.nameFile && raw && !raw.startsWith("/") && !/^https?:/i.test(raw) && !/^\[\[[^\]]*\|/.test(raw)) {
      const t = linkTarget(raw), nm = opts.nameFile(t.split("#")[0]);
      if (nm && nm.href) return `<a class="wslink" href="${esc(nm.href)}" title="open that thread">${esc(nm.name)}</a>`;
      if (nm && nm.name) return fileLink(`[[${t}|${nm.name}]]`);
    }
    return fileLink(l);
  }
  // the attach control (attach.js does the press: a file picker, then POST /api/attach) and where it says how it went
  const TC_ATTACH = `<button type="button" class="att-clip" data-attach title="attach a picture to this item; it is linked on the item and drawn under it">attach</button><span class="att-msg" aria-live="polite"></span>`;
  const tcBox = (i, p, ch, hidden, extra) => `<form class="qbox" data-q="${esc(i.id)}" data-project="${esc(p)}"${hidden ? " hidden" : ""}><textarea class="grow" rows="1" placeholder="${ch ? "or answer in your own words" : "answer"}" title="Enter for a new line, Ctrl+Enter sends" required></textarea>${extra || ""}<button class="btn primary" type="submit">Answer</button></form>`;
  // the pictures an item links (a brain path to an image, never a route or a web address), as thumbnails for the lightbox
  const tcPics = i => [...new Set(linksBelow(i).map(l => linkTarget(l).split("#")[0].trim().replace(/^\.\//, ""))
    .filter(t => t && !t.startsWith("/") && !/^[a-z]+:/i.test(t) && isImage(t)))];
  // 0.128.10 (the measuring of 0.128.9: "a picture" stood for six different pictures): a picture is named by the item it
  // belongs to, and by its place among that item's pictures when there are several
  const picOf = (words, k, n) => { const w = String(words || "").replace(/\s+/g, " ").trim(), cut = w.length > 60 ? w.slice(0, 58).replace(/\s+\S*$/, "") + "…" : w;
    return (n > 1 ? `picture ${k + 1} of ${n}` : "the picture") + (cut ? ` on "${cut}"` : ""); };
  const tcThumb = (path, k, all, i) => { const name = picOf(i && refFace ? refFace(hideLineRefs(i.text || "")) : "", k, (all || []).length);
    return `<img class="att-thumb" src="/api/image?path=${encodeURIComponent(path)}" data-img="${esc(path)}" alt="${esc(name)}" title="${esc(name)}: opens in the image viewer" loading="lazy">`; };   // 0.128.4: no path under the pointer
  // the one day a compact row shows at its right: done, since (what holds other work), today, late, due, or written
  function tcWhenCol(i, isQ, open, holds, late, dueToday) {
    if (!isQ && i.mark === "x") return [`done ${tcDay(i.done)}`, ""];
    if (isQ && !open) return [`answered ${tcDay(i.answered)}`, ""];
    if (holds.length) return [`since ${tcDay(i.created)}`, ""];
    if (dueToday) return ["today", "now"];
    if (late) return [`due ${tcDay(i.due)}`, "late"];
    if (i.due) return [`due ${tcDay(i.due)}`, ""];
    return [tcDay(i.created), ""];
  }
  // 0.131.0: an open task or question becomes a project with one press; its words become the assignment, the two link each
  // other, and the person is asked what the project is for (BV.newProject). Not on a list shared from another brain, not
  // on a project's own framework steps, and not in a team copy. It sits on the card's line of facts beside workspace, a
  // quiet word, never in the row of presses, where it read as one more answer to a question (the second look, 11/20).
  const mkProjPress = (i, p) => !p || !i.id || /^shared/.test(p) || obProposeMode() || /^mentee-project:/.test(String(i.key || "")) ? ""
    : `<button type="button" class="mkproj needs-np" data-mkproj="${esc(p + "/" + i.id)}" title="start a project from this: its words become the assignment, and you are asked what the project is for">make it a project</button>`;
  // ... and a project's own purpose step, while it is the person's, opens the same ask where the step is drawn (Today too)
  const purposeStepPress = (i, p) => {
    const m = /^mentee-project:([a-z0-9-]+):purpose$/.exec(String(i.key || ""));
    if (!m || obProposeMode() || i.owner === "@claude") return "";
    return `<button type="button" class="btn primary needs-np" data-purpose-edit="${esc(m[1])}" data-purpose-name="${esc(i.pname || i.projectName || i.label || m[1])}" title="say what the project is for; a rough sentence is enough">write what it is for</button>`;
  };
  // ---- the call row, built once (0.137.0, 2026-11-27; Today's lead card since 0.85.0, moved here word for word) ----
  // The 11/26 look at People, principle 4: "the week's calls are still this page's own rows rather than the call row Today
  // draws". One call is drawn one way on every page: its day (when it is not today) and time, now / next / held / its end,
  // its title, its people as chips, the prep's state and purpose (or, held, what came out of it), and its presses (join,
  // open the prep or the call page, add the transcript). The row is a press to the call page (data-href); the page wires
  // the press, the person chips and the transcript press. BV.callRow(event, when, {today}) -> one <div class="call lead">.
  const crClock = t => { const m = /(?:^|T)(\d{1,2}):(\d{2})/.exec(String(t || "")); if (!m) return String(t || ""); const h = +m[1];
    return `${((h % 12) || 12)}:${m[2]}${h < 12 ? "am" : "pm"}`; };
  const crWeekday = iso => { const p = String(iso || "").slice(0, 10).split("-").map(Number); return p[0] ? new Date(p[0], p[1] - 1, p[2]).toLocaleDateString(undefined, { weekday: "short" }) : ""; };
  const crFirst = s => { const t = String(s || "").replace(/\s+/g, " ").trim(); const m = /^(.+?[.!?])(?:\s|$)/.exec(t); const f = m ? m[1] : t;
    return f.length > 150 ? f.slice(0, 148).replace(/\s+\S*$/, "") + "…" : f; };
  const crHref = e => { const prep = e.preps && e.preps[0];
    return prep ? `/call?prep=${encodeURIComponent(prep.path)}` : `/call?date=${encodeURIComponent(String(e.start).slice(0, 10))}&start=${encodeURIComponent(e.start)}`; };
  function crPeople(e) {
    return (e.people || []).filter(p => !p.self).map(p => {
      const org = e.organizer && p.name === e.organizer ? " · organizes" : "";
      return p.slug
        ? `<span class="badge person" data-person="${esc(p.slug)}" title="open ${esc(p.name)} on the People page">${esc(p.name)}${org}</span>`
        : `<span title="nobody in people/ answers to this name: flagged, never created for you">${esc(p.name)}${org} <span class="meta">no card</span></span>`;
    }).join("") || `<span class="meta">no attendees on the invite</span>`;
  }
  function crState(prep) {
    if (!prep || !prep.path) return `<span class="state">no prep</span>`;
    if (prep.state === "skeleton") return `<span class="state skel" title="the prep has its people and subjects, and nothing written for this call yet">skeleton, not written yet</span>`;
    if (prep.state === "held") return `<span class="state">held, notes in</span>`;
    return `<span class="state ready">prep ready</span>`;
  }
  function crTx(e) {
    if (!window.BV || !BV.transcript) return "";
    const prep = e.preps && e.preps[0];
    return `<button class="btn primary" data-tx-today data-prep="${esc(prep ? prep.path : "")}" data-date="${esc(String(e.date || e.start || "").slice(0, 10))}"
    data-meeting="${esc(e.title || "")}" data-href="${esc(crHref(e))}" title="choose the transcript file Gemini made; it is filed against this call and the call page shows what happened">add the transcript</button>`;
  }
  function callRowHTML(e, when, d) {
    const prep = e.preps && e.preps[0], past = when === "held";
    const day = e.date && e.date !== (d && d.today) ? crWeekday(e.date) + " " : "";
    let line = "", press = "";
    if (past) {
      const o = e.outcome;
      line = o ? `held · ${o.kind === "report" ? "its recording landed and was read in" : "its recording landed, not read in yet"}` : "held · no recording in the brain yet";
      press = o && o.path ? `<a class="btn" href="/reader?path=${esc(encodeURIComponent(o.path))}" data-open="${esc(o.path)}" title="${esc(o.title || o.path)}">what came out of it</a>`
        : crTx(e);
    } else {
      press = (e.join && when === "now" ? `<a class="btn primary" href="${esc(e.join)}" target="_blank" rel="noopener" title="join the call in a new tab">join</a>` : "")
        + `<a class="btn${e.join && when === "now" ? "" : " primary"}" href="${esc(crHref(e))}" title="${prep ? "the prep as boxes to tick, and the notes box" : "its people and the notes box"}">${prep ? "open the prep" : "open the call page"}</a>`
        + (e.join && when !== "now" && !day ? `<a class="btn" href="${esc(e.join)}" target="_blank" rel="noopener" title="join the call in a new tab">join</a>` : "");
    }
    return `<div class="call lead ${past ? "past" : when}" data-href="${esc(crHref(e))}" role="link" tabindex="0" title="open the call page">
    <div class="when">${esc(day + crClock(e.start))}<span class="to">${esc(past ? "held" : when === "now" ? "now" : when === "next" ? "next" : e.end ? "to " + crClock(e.end) : "")}</span></div>
    <div>
      <div class="title">${esc(e.title)}</div>
      <div class="who">${crPeople(e)}</div>
      ${line ? `<div class="outline">${esc(line)}</div>` : `<div class="outline"${prep && prep.purpose ? ` title="${esc(prep.purpose)}"` : ""}>${crState(prep)}${prep && prep.purpose ? " · " + esc(crFirst(prep.purpose)) : ""}</div>`}
    </div>
    <div class="lpress">${press}</div></div>`;
  }

  // ---- the shared drawing of an item from its kind's layout (item-draw.js in 0.135.0; here since 0.136.0) ----
  // A layout is a list of blocks, [{block, on, open?, side?, keep?, name?}], in the order they
  // are drawn (the Anatomy's types.<kind>.layout, or the member's own, viewer/layouts/kinds/<member>/<kind>.json).
  // BV.item.draw puts the blocks in that order, leaves out a block that is off or draws nothing, and stamps each block's
  // first element with data-part="<block>", so the ? press and the layout are one list. A block's function gets its row of
  // the layout, so a fold starts open or closed as it says (BV.item.open(row, the default)). A block the page owns comes in
  // as a slot, {html, wire}: html a string or a function of the row, wire run after the drawing, guarded, so hiding one
  // block cannot stop the next from being wired. BV.item.layout(kind) is the member's layout of a kind the server wrote
  // into the page's head (window.BV_LAYOUTS: the task, the question, the prep, the thread), or null where the kind is
  // drawn the way it was before (the setting hand_drawing, kept one release) or the page has none.
  const itemStamp = (html, id) => { const h = String(html || ""); return h.trim() ? h.replace(/^(\s*<[a-zA-Z][\w-]*)/, `$1 data-part="${esc(id)}"`) : ""; };
  // 0.144.0 (brain-viewer T-0547, the part of the brain): the named option GROUPS, for a kind whose blocks sit under
  // headings (a part's facets under its four levels). draw(layout, blocks, slots, sep, { group, empty }): group(row) gives
  // the heading a block sits under, {key, title, cls?}, or null for none; consecutive blocks with the same key are drawn
  // inside one <section class="igroup" data-group="<key>"> under <h3 class="igroup-h"><title></h3>. A group whose blocks
  // all draw nothing is left out, or holds what empty(group) gives when the page passes it (a level with nothing written
  // yet). A row with no group draws as before. Any kind may use it; with no group option the drawing is as it was.
  // 0.145.0 (brain-viewer T-0554, a part's card drawn as many pieces, not one block): more named options of GROUPS, each
  // off unless the page passes it, so the drawing above is unchanged without them. Any kind may use them.
  //   A group may carry n, a number drawn before its title (<span class="igroup-n">), and head, html drawn under its
  //   heading before its blocks (a part's connections draw the part itself there, between what comes in and what goes out).
  //   FOLD: fold(row) true puts the block in its group's fold, one press away under the group's other blocks:
  //   <details class="igroup-fold" data-fold="<key>">, its summary foldWords(group, n) (html; n the folded blocks that draw
  //   something; "<n> more" when not given), its blocks in <div class="igroup-foldbody">, open when foldOpen(group) says
  //   so. A group whose rows are all folded is drawn as one fold with its heading as the press (<section class="igroup
  //   ifolded">); a group whose other blocks draw nothing holds empty(group) above its fold.
  //   SUB: sub(row) gives the cluster a block sits in inside its group, {key, title, part?}, or null; consecutive blocks with
  //   one key are drawn in <div class="isub" data-sub="<key>"> under <h4 class="isub-h"><title></h4>, among the group's
  //   blocks or in its fold alike, stamped data-part="<part>" when the cluster is a block of the layout itself (a part's
  //   set:<key>), so the ? press and Arrange a card find it; a cluster with nothing drawn is left out.
  const itemDraw = {
    draw(layout, blocks, slots, sep, opts) {
      const join = sep == null ? "\n    " : sep;
      const one = b => {
        const s = slots && slots[b.block];
        let html = "";
        if (s) html = typeof s.html === "function" ? s.html(b) : (s.html || "");
        else {
          const f = (blocks || {})[b.block] || (String(b.block).startsWith("section:") ? (blocks || {})["section:*"] : null);
          html = f ? f(b) : "";
        }
        return itemStamp(html, b.block);
      };
      const rows = (layout || []).filter(b => b && b.on !== false);
      if (!opts || typeof opts.group !== "function") return rows.map(one).filter(Boolean).join(join);
      const folds = typeof opts.fold === "function", subs = typeof opts.sub === "function";
      // a run of drawn blocks, in their clusters when the page gives them (SUB)
      const run = list => {
        if (!subs) return list.map(x => x.h).filter(Boolean).join(join);
        const got = [];
        let sc = null;
        const shut = () => {
          if (!sc) return;
          const inner = sc.hs.filter(Boolean);
          if (inner.length) got.push(`<div class="isub" data-sub="${esc(sc.s.key)}"${sc.s.part ? ` data-part="${esc(sc.s.part)}"` : ""}><h4 class="isub-h">${esc(sc.s.title || sc.s.key)}</h4>${join}${inner.join(join)}</div>`);
          sc = null;
        };
        for (const x of list) {
          const s = opts.sub(x.b) || null;
          if (!s) { shut(); if (x.h) got.push(x.h); continue; }
          if (!sc || sc.s.key !== s.key) { shut(); sc = { s, hs: [] }; }
          sc.hs.push(x.h);
        }
        shut();
        return got.join(join);
      };
      const out = [];
      let cur = null;
      const close = () => {
        if (!cur) return;
        const g = cur.g, cls = g.cls ? " " + esc(g.cls) : "";
        const lead = cur.parts.filter(x => !x.f), back = cur.parts.filter(x => x.f);
        const leadHTML = run(lead), backHTML = run(back), n = back.filter(x => x.h).length;
        const open = folds && typeof opts.foldOpen === "function" && opts.foldOpen(g) ? " open" : "";
        const words = whole => typeof opts.foldWords === "function" ? opts.foldWords(g, n, whole) || "" : `${n} more`;
        const title = `<h3 class="igroup-h">${g.n != null && g.n !== "" ? `<span class="igroup-n">${esc(g.n)}</span>` : ""}${esc(g.title || g.key)}</h3>`;
        cur = null;
        if (folds && !lead.length && back.length) {            // every row folded: the group is one fold, its heading the press
          if (backHTML) out.push(`<section class="igroup ifolded${cls}" data-group="${esc(g.key)}"><details class="igroup-fold" data-fold="${esc(g.key)}"${open}><summary>${title}${words(true)}</summary>${join}<div class="igroup-foldbody">${backHTML}</div></details></section>`);
          return;
        }
        const body = leadHTML || (typeof opts.empty === "function" ? opts.empty(g) || "" : "");
        const fold = backHTML ? `<details class="igroup-fold" data-fold="${esc(g.key)}"${open}><summary>${words(false)}</summary>${join}<div class="igroup-foldbody">${backHTML}</div></details>` : "";
        if (body || fold) out.push(`<section class="igroup${cls}" data-group="${esc(g.key)}">${title}${g.head ? join + g.head : ""}${join}${body}${fold ? join + fold : ""}</section>`);
      };
      for (const b of rows) {
        const g = opts.group(b) || null;
        if (!g) { close(); const h = one(b); if (h) out.push(h); continue; }
        if (!cur || cur.g.key !== g.key) { close(); cur = { g, parts: [] }; }
        cur.parts.push({ b, h: one(b), f: folds && !!opts.fold(b) });
      }
      close();
      return out.join(join);
    },
    wire(container, layout, slots) {
      for (const b of layout || []) {
        const s = slots && slots[b.block];
        if (!s || !s.wire || b.on === false) continue;
        try { s.wire(container); } catch (e) { if (window.console) console.warn("the " + b.block + " block could not be wired", e); }
      }
    },
    open: (b, dflt) => !!((b && "open" in b) ? b.open : dflt),
    layout(kind) {
      const L = window.BV_LAYOUTS && window.BV_LAYOUTS[kind];
      return L && !L.hand && Array.isArray(L.blocks) && L.blocks.length ? L.blocks : null;
    },
    stamp: itemStamp,
  };

  // 0.139.0 (2026-11-30): what an item for the owner asks of him, as the card says it, and as a form offers it
  const CAT_WORDS = { decide: "decide", review: "review", send: "send", talk: "talk", do: "do" };
  const CAT_CHOICES = {
    task: [["do", "something to do"], ["decide", "a decision"], ["review", "something to read and answer"], ["send", "words to send"]],
    question: [["decide", "a decision"], ["review", "something to read and answer"]],
  };
  // a form's category choice: shown where the item is for the owner (a task he adds for himself, or a question to him);
  // a form with a "to" choice shows it only while "to" is the owner (the listener below)
  function categoryPick(kind = "task", opts = {}) {
    const list = CAT_CHOICES[kind] || CAT_CHOICES.task, dflt = opts.value || list[0][0];
    return `<select name="category" class="catpick"${opts.hidden ? " hidden" : ""} title="what it asks of you" aria-label="what it asks of you">${list.map(([v, w]) =>
      `<option value="${v}"${v === dflt ? " selected" : ""}>${w}</option>`).join("")}</select>`;
  }
  if (typeof document !== "undefined") document.addEventListener("change", e => {
    const to = e.target.closest && e.target.closest("form select[name=to]"); if (!to) return;
    const pick = to.form && to.form.querySelector("select.catpick"); if (pick) pick.hidden = to.value !== OWNER;
  });
  function cardHTML(i, opts = {}) {
    const p = opts.project || i.project || "", isQ = i.kind === "question", key = p + "/" + i.id;
    const t = opts.today || isoToday(), ro = opts.readOnly === true || (opts.readOnly !== false && !actsHere(opts));
    const who = i.who || (isQ ? (i.to || OWNER) : i.owner), mine = (who || OWNER) === OWNER;
    const open = isQ ? i.mark === "?" : i.mark !== "x", held = heldNow(i, t);   // 0.143.6: a held survey question too
    const survey = isQ && open && surveyHref(i, p), pick = isQ && open && !survey && pickHref(i, p), ch = isQ ? choices(i) : null;
    const late = open && i.due && i.due < t, dueToday = open && i.due === t;
    const holds = Array.isArray(i.holdsUp) ? i.holdsUp : [], waits = Array.isArray(i.waitsOn) ? i.waitsOn : [];
    const text = opts.text || ledgerText;
    // 0.139.0 (2026-11-30, the item categories, deliverables/question-categories-proposal-2026-11-30.md): an open item of
    // the owner's says what it asks of him (decide, review, send, talk, do) where it said task or question; a survey and a
    // pick keep their own word, which says more
    const cat = open && mine && CAT_WORDS[i.category] ? i.category : null;
    const kind = !isQ ? (i.mark === "x" ? "done" : held ? "on hold" : cat ? CAT_WORDS[cat] : "task")
      : !open ? "answered" : survey ? "survey" : pick ? "pick" : cat ? CAT_WORDS[cat] : ch ? "decision" : "question";
    // review opens what is to be read, send the draft: the item's first link, as a press beside the others
    const targets = linksBelow(i).map(l => String(linkTarget(l) || "")).filter(Boolean);
    const firstLink = targets[0] || "";
    // a send's draft is a link that is one (0.139.0, the review of 0.139.0: "the draft" opened a call's transcript): a file
    // under deliverables/ named as a draft, an email, a letter, a message or a follow-up, else one there that is not a
    // prep, a check or a picture; with none, no press
    const leafOf_ = t => t.split("#")[0].split("/").pop();
    const draftLink = targets.find(t => /(^|\/)deliverables\//.test(t) && /draft|email|letter|message|follow-?up|reply|outreach|note-to/i.test(leafOf_(t))) || "";
    // a review's page: the first link that is not a call's transcript or its intake report (the second look at 0.139.0:
    // the held review of a plan opened the call it came from)
    const readLink = targets.find(t => !/^(transcripts\/|.*\/import-reports\/)/.test(t)) || firstLink;
    const openPress = (target, word, title) => !target ? "" : /^\/|^https?:/i.test(target)
      ? `<a class="btn primary catopen" href="${esc(target)}"${/^https?:/i.test(target) ? ` target="_blank" rel="noopener"` : ""} title="${esc(title)}">${word}</a>`
      : `<span class="btn primary catopen filelink" data-open="${esc(target.split("#")[0])}"${target.includes("#") ? ` data-frag="${esc(target.split("#").slice(1).join("#"))}"` : ""} title="${esc(title)}">${word}</span>`;
    const btn = (attr, words, title, cls) => `<button type="button" class="btn${cls ? " " + cls : ""}" ${attr} data-project="${esc(p)}" title="${esc(title)}">${words}</button>`;
    const used = TC_OPTS.filter(k => opts[k] !== undefined && opts[k] !== null && !(k === "readOnly" && !ro));
    if (ro && !used.includes("readOnly")) used.push("readOnly");
    // minimal (Today's instruments): the words cut to one line and the one press the kind carries, nothing else
    if (opts.minimal) {
      let mp = "", mb = "";
      if (!ro && open) {
        if (survey) mp = surveyPress(i, p);
        else if (pick) mp = pickPress(i, p);
        else if (ch) mp = choiceButtons(i, p, "qchoice");
        else if (isQ) { mp = `<button type="button" class="btn" data-qwrite="1" title="open the answer box">answer</button>`; mb = tcBox(i, p, false, true); }
        else if (opts.closable !== false) mp = btn(`data-qdone="${esc(i.id)}"`, "done", "close it on its own ledger", "done");
      }
      const raw = String(i.text || ""), cut = raw.length > 110 ? raw.slice(0, 108).replace(/\s+\S*$/, "") + "…" : raw;
      return `<li class="tc minimal ${isQ ? "is-q" : "is-t"}${ro ? " readonly" : ""}" id="${esc(opts.id || "next-" + (isQ ? "q-" : "t-") + p + "-" + i.id)}" data-key="${esc(key)}" data-tc-opts="${esc(used.join(" "))}">`
        + `<span class="qk">next</span><div class="body"><div class="t">${text(cut, p)}</div>${mp ? `<div class="press">${mp}</div>` : ""}${mb}</div></li>`;
    }
    const cmp = !!opts.compact, cOpen = cmp && !!opts.compact.open;
    const box = cmp && !ro && !isQ && opts.closable !== false;      // the compact row's checkbox: done, or a done task reopened
    // what it says about the item, one line
    const meta = [];
    if (opts.fresh) meta.push(tcFresh(opts.fresh, t));
    const lab = opts.label ? opts.label(i) : null;
    // 0.128.4 (the page charter's principle 6, every name one press out): the list's name opens that list on Projects, at
    // this item, the address the workspace's "on the ... list" press uses
    if (lab !== false) meta.push(p && i.id ? `<a class="badge listname" href="/projects?id=${encodeURIComponent(p)}#${isQ ? "q" : "t"}-${esc(p)}-${esc(i.id)}" title="open its list">${esc(lab || i.label || i.projectName || p)}</a>`
      : `<span class="badge">${esc(lab || i.label || i.projectName || p)}</span>`);
    if (cat && cmp) meta.push(`<span class="badge cat" title="what it asks of you">${esc(CAT_WORDS[cat])}</span>`);   // 0.139.0
    if (who) meta.push(`<span class="who">${isQ ? `asked of ${esc(tcWho(who))}${i.owner && i.owner !== OWNER && i.owner !== who ? ` by ${esc(tcWho(i.owner))}` : ""}` : `for ${esc(tcWho(who))}`}</span>`);
    if (!cmp) {                // a compact row says its one day in the column at its right
      if (late) meta.push(`<span class="badge overdue">due ${esc(tcDay(i.due))}</span>`);
      else if (dueToday) meta.push(`<span class="badge overdue">due today</span>`);
      else if (open && i.due) meta.push(`<span class="badge">due ${esc(tcDay(i.due))}</span>`);
    }
    if (!isQ && i.mark === " " && i.until && i.until === t) meta.push(`<span class="badge" title="this was on hold until ${esc(i.until)}; it is back">back today</span>`);
    if (held) meta.push(`<span class="badge held" title="on hold until ${esc(i.until)}; it comes back on its own that day">back ${esc(tcDay(i.until))}</span>`);
    if (!cmp && !isQ && i.mark === "x" && i.done) meta.push(`<span class="badge done">done ${esc(tcDay(i.done))}</span>`);
    if (!cmp) meta.push(`<span title="written ${esc(i.created || "")}">${esc(tcDay(i.created))}</span>`);
    if (!isQ && open && (String(i.note || "").includes("note " + t + ":") || String(i.note || "").includes("note (viewer, " + t + "):")))
      meta.push(`<span class="badge" title="you replied on it today">replied today</span>`);
    if (i.unblocked) meta.push(`<span class="badge">freed by ${ledgerText(i.unblocked, p)}</span>`);
    meta.push(tagChips(i.tags, { talk: i.category === "talk" }), personChips(i));
    if (opts.work !== false) meta.push(opts.focusHref
      ? `<a class="worklink" href="${esc(opts.focusHref(i))}" data-focus="${esc(key)}" title="work on this item here: its brief, files, history and replies">workspace</a>`
      : workLink(i, p));
    if (!ro && open) meta.push(mkProjPress(i, p));   // 0.131.0: beside workspace, a quiet word
    // 0.128.4: a picture it links is drawn as the picture (its thumbnail, below), never also as a link with its file name
    const picSet = new Set(tcPics(i));
    const media = linksBelow(i).map(l => linkTarget(l)).filter(mediaKind);
    const files = linksBelow(i).filter(l => !picSet.has(linkTarget(l).split("#")[0].trim().replace(/^\.\//, ""))).map(l => tcFile(l, opts, media)).filter(Boolean);
    // the pictures it links; where it can be pressed the strip is drawn empty too, so an attached picture has a place
    const pics = tcPics(i), attach = !ro ? TC_ATTACH : "";
    const thumbs = pics.length || attach ? `<div class="att-thumbs">${pics.map((x, k, all) => tcThumb(x, k, all, i)).join("")}</div>` : "";
    // what it holds up and waits on, each a press
    const rel = (cls, kick, list) => list.length ? `<div class="rel ${cls}"><span class="kicker">${kick}</span>${list.map(x => tcRel(x, opts)).join("; ")}</div>` : "";
    const waitsLine = waits.length ? rel("waits", "waiting on:", waits)
      : i.blocked && open ? `<div class="rel waits"><span class="kicker">waiting on:</span>${ledgerText(i.blocked, p)}</div>` : "";
    const facets = opts.facets ? `<p class="tc-facets"><span><b>${isQ ? "asked by" : "for"}</b> ${esc(tcWho(isQ ? i.owner : who))}${isQ ? `, of ${esc(tcWho(who))}` : ""}</span>`
      + `<span><b>written</b> ${esc(tcDay(i.created))}</span><span><b>due</b> ${i.due ? esc(tcDay(i.due)) : "no day"}</span>`
      + `<span><b>holds up</b> ${holds.length ? holds.map(x => tcRel(x, opts)).join("; ") : "nothing"}</span>`
      + `<span><b>blocked by</b> ${waits.length ? waits.map(x => tcRel(x, opts)).join("; ") : i.blocked ? ledgerText(i.blocked, p) : "nothing"}</span></p>` : "";
    const answer = isQ && !open && !opts.answerInReplies ? `<div class="keep ans"><span class="kicker">answered${i.to || i.answered ? ` by ${esc(tcWho(i.answeredBy || i.to || OWNER))}${i.answered ? " " + esc(tcDay(i.answered)) : ""}` : ""}</span> ${text(i.answer || "", p)}</div>` : "";
    // the presses
    let press = "", below = "";
    // the hold presses (hold, not today when it is due or late, and a day you pick, last in the row), a task's and, since
    // 0.143.6, a survey's
    const holdPresses = () => btn(`data-hold="${esc(i.id)}"`, "hold", `put it down for ${HOLD_DAYS} days; it comes back on its own, still open`, "hold")
      + (late || dueToday ? btn(`data-hold="${esc(i.id)}" data-until="${esc(plusDays(1))}"`, "not today", "push it to tomorrow: it leaves today and comes back tomorrow, still open", "hold") : "");
    // 0.137.0 (the 11/26 look at a thread: a grey date box with no word for what it does): it says hold until
    const holdDay = () => `<label class="holdlab" title="hold it until the day you pick here">hold until <input type="date" class="holdpick" data-hold-until="${esc(i.id)}" data-project="${esc(p)}" min="${esc(plusDays(1))}" value="${esc(plusDays(HOLD_DAYS))}" title="hold it until the day you pick here" aria-label="hold it until this day"></label>`;
    if (!ro) {
      if (opts.keep) press += `<button type="button" class="btn" data-rkeep="${esc(key)}" title="back into the list, its days on top counted again from today">keep it</button>`;
      if (isQ && open) {
        if (!mine) {
          press += `<button type="button" class="btn" data-qwrite="1" title="answer it yourself; it is asked of ${esc(tcWho(who))}">answer</button>`;
          below = tcBox(i, p, false, true, attach);
        } else if (survey) {
          // Show the survey action, then hold or restore, then reply.
          press += surveyPress(i, p);
          press += held ? btn(`data-resume="${esc(i.id)}"`, "bring back", "bring it back now; it is open and yours again") : holdPresses();
          if (!opts.reply) { press += btn(`data-qnote="1"`, "reply", "reply; the survey stays open"); below += `<div class="qnote" hidden>${replyBox(i, p, attach)}</div>`; }
        } else if (!opts.pickShown) {
          if (held) press += btn(`data-resume="${esc(i.id)}"`, "bring back", "bring it back now; it is open and yours again");   // 0.143.6: a survey with no page, held by the tool
          if (cat === "review") press += openPress(readLink, "open it", "open what to look at beside the page");   // 0.139.0
          if (pick) press += pickPress(i, p, opts.focusHref ? { href: opts.focusHref(i), focus: key } : {});
          if (ch) press += choiceButtons(i, p, "qchoice");
          below = tcBox(i, p, ch, false, attach);
        }
        press += shareTaskPress(i, p);
        // 0.128.4 (reply): a word on the question without answering it, the task's own reply press and box
        if (opts.reply) { press += btn(`data-qnote="1"`, "reply", "reply; the question stays open"); below += `<div class="qnote" hidden>${replyBox(i, p, attach)}</div>`; }
        if (mine && survey && !held) press += holdDay();   // 0.143.6: a day you pick, last in the row as on a task
      } else if (isQ) {
        // 0.128.4 (reply): answer what came back, with the task's own reply press and box; the question stays answered
        if (opts.reply) { press += btn(`data-qnote="1"`, "reply", "reply to what came back; the question stays answered"); below += `<div class="qnote" hidden>${replyBox(i, p, attach)}</div>`; }
        press += btn(`data-reopen="${esc(i.id)}"`, "open it again", "open the question again");
        if (opts.undo) press += btn(`data-undoitem="${esc(i.id)}"`, "undo", "put it back as it stood before today's presses on it; the session is told")
          + (ch ? btn(`data-chgans="${esc(i.id)}"`, "change answer", "pick another answer") : "");
        if (opts.undo && ch) below = `<div class="chg" hidden>${choiceButtons(i, p, "chgpick")}${tcBox(Object.assign({}, i), p, true, false)}</div>`;
      } else if (open) {
        const all = stepsComplete(i);   // 0.86.0: once every step is ticked, done is the lead press
        press += purposeStepPress(i, p);   // 0.131.0
        // 0.139.0: a review opens what is to be read, its notes box beside it; a send opens the draft, and is sent or changed
        if (cat === "review") press += openPress(readLink, "open it", "open what to read beside the page; your notes go in the box below");
        if (cat === "send") press += openPress(draftLink, "the draft", "open the draft beside the page");
        if (held) press += btn(`data-resume="${esc(i.id)}"`, "bring back", "bring it back now; it is open and yours again");
        if (opts.closable !== false && !box) press += btn(`data-qdone="${esc(i.id)}"`, cat === "send" ? "sent" : "done",
          cat === "send" ? "it went out: close it on its own ledger" : all ? "every step is ticked: close it on its own ledger" : "close it on its own ledger", "done" + (all ? " primary" : ""));
        const holds = i.mark === " " && !held;   // tasks.py holds an open task, never a blocked one
        if (holds) press += holdPresses();
        press += btn(`data-qnote="1"`, cat === "send" ? "change this" : cat === "review" ? "notes" : "reply",
          cat === "send" ? "say what to change in the draft; the item stays open" : cat === "review" ? "your notes on it; the item stays open" : "reply; the item stays open") + shareTaskPress(i, p);
        // a day you pick: last in the row, so the presses before it keep their places
        if (holds) press += holdDay();
        below = `<div class="qnote"${cat === "review" && !cmp ? "" : " hidden"}>${replyBox(i, p, attach)}</div>`;   // 0.139.0: a review's notes box starts open
      } else {
        if (!box) press += btn(`data-reopen="${esc(i.id)}"`, "reopen", "open it again; it is yours to do");
        press += btn(`data-qnote="1"`, "reply", "reply; the item stays as it is");
        if (opts.undo) press += btn(`data-undoitem="${esc(i.id)}"`, "undo", "put it back as it stood before today's presses on it; the session is told");
        below = `<div class="qnote" hidden>${replyBox(i, p, attach)}</div>`;
      }
    }
    // read only: its state, and the one place it is pressed (the 10/06 rule), where the presses would be
    const where = ro ? `<div class="tc-where">${stateMark(i)}<span class="meta">${esc(isQ ? (open ? "waiting for an answer" : "answered") : i.mark === "x" ? "done" : held ? "on hold" : "open")}</span>${open && !opts.noToday ? todayLink(i, p) : ""}</div>` : "";
    // a card focuses itself in place only where it is not its own workspace (the workspace's card keeps focusHref for its presses)
    const focusable = !!opts.focusHref && opts.work !== false;
    // the left column: the kind label; on a compact row the checkbox (or the state mark where it cannot be closed here)
    const lead = !cmp ? `<span class="qk">${esc(kind)}</span>`
      : box ? `<input type="checkbox" class="tcbox" data-tcdone="${esc(i.id)}" data-project="${esc(p)}"${i.mark === "x" ? " checked" : ""} title="${i.mark === "x" ? "put it back on the list: it is open again" : "mark it done: written to the ledger at once"}" aria-label="${i.mark === "x" ? "done; press to reopen it" : "mark it done"}">`
      : stateMark(i);
    const [whenWords, whenCls] = cmp ? tcWhenCol(i, isQ, open, holds, late, dueToday) : ["", ""];
    // 0.136.0: the card's body is drawn from the task's or the question's layout (BV.item.draw), each block what the
    // card drew before; the page's own foot stays last. With the kind in hand_drawing it is the body as it was, below.
    const said = cat === "do" ? String(i.text || "").replace(/`[^`\n]*\s[^`\n]*`/g, "the command in the chat") : i.text;   // 0.139.0
    const words = `<div class="t"${cmp && !isQ ? ` title="press the words to open its steps, note and presses"` : ""}>${text(said, p)}</div>`;
    const lay = itemDraw.layout(isQ ? "question" : "task");
    const bodyHTML = lay ? "\n        " + itemDraw.draw(lay, {
        text: () => words,
        kind: () => kindLine(i, p),
        why: () => tcWhy(opts.why),
        relations: () => rel("frees", "frees:", holds) + waitsLine,
        steps: () => itemStepsHTML(i, p, { act: !ro }),
        line: () => `<div class="m">${meta.filter(Boolean).join("")}</div>`,
        files: () => files.length ? `<div class="tc-files">${files.join("")}</div>` : "",
        pictures: () => thumbs,
        facets: () => facets,
        answer: () => answer,
        note: () => noteBlock(i.note, p, opts.text ? { text: opts.text } : {}),
        exchange: () => exchangeHTML(i, p),
        presses: () => (press ? `<div class="press">${press}</div>` : "") + below,
        where: () => where,
        source: () => provLine(i),
      }, null, "\n        ") + (opts.foot || "") + "\n      "
      : `
        ${words}
        ${kindLine(i, p)}
        ${tcWhy(opts.why)}
        ${rel("frees", "frees:", holds)}${waitsLine}
        ${itemStepsHTML(i, p, { act: !ro })}
        <div class="m">${meta.filter(Boolean).join("")}</div>
        ${files.length ? `<div class="tc-files">${files.join("")}</div>` : ""}${thumbs}
        ${facets}${answer}
        ${noteBlock(i.note, p, opts.text ? { text: opts.text } : {})}
        ${exchangeHTML(i, p)}
        ${press ? `<div class="press">${press}</div>` : ""}${below}${where}
        ${provLine(i)}${opts.foot || ""}
      `;
    const cls = ["tc", isQ ? "is-q" : "is-t", opts.number !== undefined && opts.number !== null ? "has-n" : "", cmp ? "compact" : "", cOpen ? "open" : "",
      late || dueToday ? "due" : "", holds.length ? "blocking" : "", held ? "held" : "", !open ? (isQ ? "answered" : "done") : "",
      i.mark === "-" ? "blocked" : "", opts.fresh ? "fresh" : "", ro ? "readonly" : "", opts.focused ? "focused" : "",
      focusable ? "focusable" : "", opts.landed ? "refhit landed" + (opts.landed === "flash" ? " landing" : "") : ""].filter(Boolean).join(" ");
    return `<li class="${cls}" id="${esc(opts.id || (isQ ? "q-" : "t-") + p + "-" + i.id)}" data-key="${esc(key)}" data-tc-opts="${esc(used.join(" "))}"${attach ? ` data-attach-item="${esc(i.id)}" data-attach-ledger="${esc(p)}"` : ""}${focusable ? ` title="press it to work on it here"` : ""}>${idTag(i.id, i.ledger || "")}
      ${opts.number !== undefined && opts.number !== null ? `<span class="n">${esc(opts.number)}</span>` : ""}
      ${lead}
      <div class="body">${bodyHTML}</div>${cmp ? `<span class="when${whenCls ? " " + whenCls : ""}">${esc(whenWords)}</span>` : ""}</li>`;
  }

  // BV.card.wire(root, opts): the one handler for every card's presses on a page, and for the same presses an
  // instrument's next move on Today carries. A press writes once, through PUT /api/tasks (or POST /api/reply), dims its
  // card, puts up the undo bar, then hands the page its repaint; no alert box. opts:
  //   status(message)               the page's status line; 0.127.0: after a done or an answer on a card that frees other
  //                                 work, the message says so ("Done. That frees ..."; Projects' line, on every page now)
  //   after(res, {project, payload}) the page's repaint after a write (payload is null after a reply, hold or tick)
  //   focus(key)                    the page focuses an item in place (the thread page); without it a focus press is a link
  //   opened(key, open)             0.127.0: a compact row's words were pressed, so it opened or closed (Projects keeps it
  //                                 open across its repaints)
  // The reply boxes, the hold presses and the step ticks are wired here too (wireReplies, wireHolds, wireSteps), so a
  // page that calls this calls none of those.
  function cardWire(root, opts = {}) {
    root = root || document;
    const say = m => { if (opts.status) opts.status(m); };
    const mineHere = el => !(el.closest && el.closest("aside.quest, .ub-list, .undobar"));
    const repaint = async (res, ctx) => { if (opts.after) await opts.after(res, ctx || null); try { refreshBadges(); } catch (e) {} };
    async function write(el, project, payload) {
      const li = el && el.closest && (el.closest("li.tc") || el.closest("li"));
      // what the card frees, read before the write: after it the item no longer holds anything
      const frees = li && li.matches("li.tc") && /^(done|answer)$/.test(payload.action)
        ? [...li.querySelectorAll(":scope > .body > .rel.frees > :is(a, .relx)")].map(a => a.textContent.trim()).filter(Boolean) : [];
      if (li) li.classList.add("going");
      const res = await ledgerAct(project, payload);
      const msg = res.ok && frees.length && !(res.json && res.json.proposed) ? `${UNDO_SAY[payload.action]} That frees ${frees.join("; ")}.` : res.message;
      say(msg);
      if (!res.ok) { if (li) li.classList.remove("going"); if (el && "disabled" in el) el.disabled = false; return res; }
      await repaint(res, { project, payload });
      say(msg);                  // after the repaint: a page that redraws its status line would wipe it
      return res;
    }
    const toggle = (el, sel) => { const li = el.closest("li"), b = li && li.querySelector(sel); if (!b) return; b.hidden = !b.hidden; const ta = !b.hidden && b.querySelector("textarea"); if (ta) ta.focus(); };
    root.addEventListener("click", async e => {
      const tg = e.target; if (!tg || !tg.closest || !mineHere(tg)) return;
      const qc = tg.closest("[data-qchoice]");
      if (qc) { e.preventDefault(); qc.disabled = true; await write(qc, qc.dataset.project, { action: "answer", id: qc.dataset.q, text: qc.dataset.qchoice, by: OWNER }); return; }
      const cp = tg.closest("[data-chgpick]");
      if (cp) { e.preventDefault(); cp.disabled = true; await write(cp, cp.dataset.project, { action: "answer", id: cp.dataset.q, text: cp.dataset.chgpick, by: OWNER }); return; }
      const qd = tg.closest("[data-qdone]");
      if (qd) {
        e.preventDefault(); qd.disabled = true;
        const pend = pendingReply(qd);          // words left in its reply box are written before it closes
        if (pend) { const r = await replyAct(pend.project, pend.id, pend.text, pend.ledger); if (r.ok) pend.form.querySelector("textarea").value = ""; }
        await write(qd, qd.dataset.project, { action: "done", id: qd.dataset.qdone }); return;
      }
      const ro = tg.closest("[data-reopen]");
      if (ro) { e.preventDefault(); ro.disabled = true; await write(ro, ro.dataset.project, { action: "reopen", id: ro.dataset.reopen }); return; }
      // 0.127.0: a compact row's checkbox: done (words in its reply box are written first), or a done task reopened
      const bx = tg.closest("input[type=checkbox][data-tcdone]");
      if (bx) {
        e.preventDefault(); bx.disabled = true;
        const li = bx.closest("li.tc"), closing = !(li && li.classList.contains("done"));
        const pend = closing && pendingReply(bx);
        if (pend) { const r = await replyAct(pend.project, pend.id, pend.text, pend.ledger); if (r.ok) pend.form.querySelector("textarea").value = ""; }
        await write(bx, bx.dataset.project, { action: closing ? "done" : "reopen", id: bx.dataset.tcdone }); return;
      }
      // 0.127.0: a press on a compact task's words opens its second layer, or folds it again
      const cw = tg.closest("li.tc.compact.is-t > .body > .t");
      if (cw && !tg.closest("a, button, .idref, .filelink, [data-img], [data-open]")) {
        const li = cw.closest("li.tc"); li.classList.toggle("open");
        if (opts.opened) opts.opened(li.dataset.key, li.classList.contains("open"));
        return;
      }
      const qw = tg.closest("[data-qwrite]"); if (qw) { e.preventDefault(); toggle(qw, "form.qbox"); return; }
      const qn = tg.closest("[data-qnote]"); if (qn) { e.preventDefault(); toggle(qn, ".qnote"); return; }
      const ca = tg.closest("[data-chgans]"); if (ca) { e.preventDefault(); toggle(ca, ".chg"); return; }
      const ui = tg.closest("[data-undoitem]");
      if (ui) {
        e.preventDefault(); ui.disabled = true;
        const res = await undoPost({ ledger: ui.dataset.project, id: ui.dataset.undoitem });
        say(res.message);
        if (res.ok) await undoChanged(res); else ui.disabled = false;
        return;
      }
      if (opts.focus && !e.ctrlKey && !e.metaKey && !e.shiftKey) {
        const fo = tg.closest(".tc a[data-focus]");
        if (fo) { e.preventDefault(); await opts.focus(fo.dataset.focus); return; }
        const card = tg.closest("li.tc.focusable");
        if (card && !tg.closest("a, button, form, textarea, input, select, label, summary, img, .idtag, .filelink, .idref, .stepsbox, .press, .nmore, .rmore"))
          await opts.focus(card.dataset.key);
      }
    });
    root.addEventListener("submit", async e => {
      const f = e.target;
      if (!f || !f.matches || !f.matches("form[data-q]") || f.dataset.reply || !mineHere(f)) return;
      e.preventDefault();
      const ta = f.querySelector("textarea"), words = ta ? ta.value.trim() : "";
      if (!words) return;
      await write(f, f.dataset.project, { action: "answer", id: f.dataset.q, text: words, by: OWNER });
    });
    const done = { status: say, onDone: async res => repaint(res, null) };
    wireReplies(root, done); wireHolds(root, done); wireSteps(root, done);
    // 0.131.0: a project started from a card, or a purpose written in the panel (BV.newProject), reads the page back
    if (root === document) for (const ev of ["bv:purpose", "bv:project-started"]) document.addEventListener(ev, () => repaint(null, null));
    return { write };
  }
  const card = Object.assign(cardHTML, { wire: cardWire, options: TC_OPTS });

  // ---- something he wrote that is on no list (0.128.5, 2026-11-17, the page charter's principle 4) ----
  // A notepad note, a file dropped on a page and a reply on a whole thread are his words on no ledger, so the task card
  // cannot draw them: it draws a list item, and its presses write on one. This is their one part, the way BV.card is a
  // task's: the card's frame, the kind where the card's kind sits (notepad, file, thread), what it was about (a note or a
  // document opens beside the page, a thread is the oval to its page), the card's own new mark (tcFresh), and under it the
  // card's own replies block (his words and Claude's as pairs, filled by exchangeFill under the row's key) or, while nothing
  // came back, his words and when he sent them. Until 0.128.4 Replies drew this with a row of its own; it is the only page
  // that draws one today, and any other gets it here. A page's difference is a named option, never a second row.
  //
  // BV.wrote(row, opts) -> one `<li class="wr k-<kind>">`. row:
  //   kind     notepad | upload | thread
  //   key      the replies block's key, "<kind>/<what>": the key the page handed its exchanges under (BV.exchange.add)
  //   about    {title, file?, href?, where?}: what it was about, as GET /api/exchanges sends it
  //   yours    his words, drawn while nothing came back
  //   sentAt   "YYYY-MM-DD HH:MM", when he sent them
  // The named options (listed on the row as data-wr-opts):
  //   fresh    the new mark {why, at}, the card's own: why is one of the card's reasons ("replied"), at an ISO time
  //   waiting  true: no reply yet, so his words and when he sent them stand where the replies would
  //   foot     html for one line at its foot
  //   reply    0.128.7: a reply on a whole thread carries the thread's own reply press and box, so what Claude said there
  //            is answered where it is read (the Replies review, principle 5); the reply is a note about the thread
  //            (POST /api/notepad with about, the thread page's own write) and rides the next send. A notepad note and a
  //            dropped file have no box: they are on no thread and no list.
  // BV.wrote.sent(stamp) says when something was sent ("sent 3 hours ago", "sent 11/16"), for a card's foot beside it.
  const WROTE_KIND = { notepad: "notepad", upload: "file", thread: "thread", purpose: "purpose" };   // purpose: 0.131.0
  const WROTE_OPTS = ["fresh", "waiting", "foot", "reply"];
  const wroteSubject = href => { const m = /[?&]subject=([^&#]+)/.exec(String(href || "")); try { return m ? decodeURIComponent(m[1]) : ""; } catch (e) { return ""; } };
  function wroteReplyHTML(subject) {
    return `<div class="press"><button type="button" class="btn" data-wrote-open="1" title="reply about the whole thread; it reaches the session with your next send">reply</button></div>`
      + `<form class="replyrow" data-wrote-reply="${esc(subject)}" hidden><textarea class="grow" rows="2" placeholder="reply about the whole thread; it reaches the session with your next send" title="Ctrl+Enter (Cmd+Enter) sends it"></textarea><button class="btn" type="submit">reply</button></form>`
      + `<p class="wwait wsay" aria-live="polite" hidden></p>`;
  }
  if (typeof document !== "undefined") {
    document.addEventListener("click", e => {
      const b = e.target && e.target.closest && e.target.closest("[data-wrote-open]"); if (!b) return;
      e.preventDefault();
      const f = b.closest("li.wr") && b.closest("li.wr").querySelector("form[data-wrote-reply]"); if (!f) return;
      f.hidden = !f.hidden;
      const ta = !f.hidden && f.querySelector("textarea"); if (ta) ta.focus();
    });
    document.addEventListener("submit", async e => {
      const f = e.target; if (!f || !f.matches || !f.matches("form[data-wrote-reply]")) return;
      e.preventDefault();
      const ta = f.querySelector("textarea"), text = ta ? ta.value.trim() : ""; if (!text) return;
      const btn = f.querySelector("button[type=submit]"); if (btn) btn.disabled = true;
      let j = {};
      try {
        const r = await fetch("/api/notepad", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, page: "threads", about: f.dataset.wroteReply }) });
        j = await r.json().catch(() => ({})); if (!r.ok) j.ok = false;
      } catch (err) { j = { ok: false, error: err.message }; }
      if (btn) btn.disabled = false;
      const say = f.parentElement && f.parentElement.querySelector(".wsay");
      if (j.ok || j.proposed) {
        ta.value = ""; f.hidden = true;
        if (say) { say.hidden = false; say.textContent = j.proposed ? "Kept as a request on this computer until you send it." : "Your reply is kept; it reaches the session with your next send."; }
        try { outboxRefresh(); } catch (err) { /* the send press counts it on its next look */ }
      } else if (say) { say.hidden = false; say.textContent = "Not kept: " + (j.error || "no reason given"); }
    });
  }
  const wroteParse = s => { const m = /^(\d{4})-(\d{2})-(\d{2})(?: (\d{2}):(\d{2}))?/.exec(String(s || "")); return m ? new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 0), +(m[5] || 0)) : null; };
  function wroteSent(s) {
    const d = wroteParse(s); if (!d) return "";
    if (!/\d{2}:\d{2}$/.test(String(s || ""))) return `sent ${d.getMonth() + 1}/${d.getDate()}`;
    const m = Math.max(0, Math.round((Date.now() - d.getTime()) / 60000)), n = (k, w) => `${k} ${w}${k === 1 ? "" : "s"}`;
    return m < 1 ? "sent just now" : m < 60 ? `sent ${n(m, "minute")} ago` : m < 1440 ? `sent ${n(Math.round(m / 60), "hour")} ago` : `sent ${d.getMonth() + 1}/${d.getDate()}`;
  }
  // what it was about: a note or a document opens beside the page, a thread is its oval; a dropped file is its name in
  // words, then the oval of the thread it was dropped on (or the document's link)
  function wroteAbout(row) {
    const a = row.about || {}, title = a.title || "something you wrote";
    const link = words => a.file ? fileLink(`[[${a.file}|${words}]]`)
      : a.href && /^\/thread\?/.test(a.href) ? `<a class="wslink" href="${esc(a.href)}" title="open the thread">${esc(words)}</a>`
      : a.href ? `<a href="${esc(a.href)}">${esc(words)}</a>` : `<span class="plain">${esc(words)}</span>`;
    if (row.kind === "upload") {
      const k = title.indexOf(" · "), name = k > 0 ? title.slice(0, k) : title, rest = k > 0 ? title.slice(k + 3).replace(/^on (the thread |the page |)/, "") : "";
      return `<span class="plain">${esc(/\.[a-z0-9]{1,5}$/i.test(name) ? plainName(name) : name)}</span>${rest && (a.file || a.href) ? link(rest) : ""}`;
    }
    return link(title);
  }
  function wroteHTML(row, opts = {}) {
    const kind = String(row.kind || "note"), key = String(row.key || ""), a = row.about || {};
    const used = WROTE_OPTS.filter(k => opts[k] !== undefined && opts[k] !== null && opts[k] !== false);
    const meta = (opts.fresh ? tcFresh(opts.fresh, isoToday()) : "") + (a.where ? `<span>${esc(a.where)}</span>` : "");
    const body = opts.waiting
      ? noteBlock(row.yours || "", "", { kicker: "you wrote" }) + `<p class="wwait">no reply yet${row.sentAt ? " · " + esc(wroteSent(row.sentAt)) : ""}</p>`
      : (key ? `<div class="reply" data-exchange="${esc(key)}" hidden></div>` : "");
    const subject = opts.reply && kind === "thread" ? wroteSubject(a.href) : "";
    return `<li class="wr k-${esc(kind)}" data-key="${esc(key)}" data-wr-opts="${esc(used.join(" "))}"><span class="qk">${esc(WROTE_KIND[kind] || "note")}</span><div class="body">`
      + `<div class="tc-files">${wroteAbout(row)}</div>${meta ? `<div class="m">${meta}</div>` : ""}${body}${subject ? wroteReplyHTML(subject) : ""}${opts.foot || ""}</div></li>`;
  }
  const wrote = Object.assign(wroteHTML, { sent: wroteSent, kinds: WROTE_KIND, options: WROTE_OPTS });

  // ---- kind presses (0.143.3, brain-viewer T-0540 with T-0538) ----
  // The call's live box (stokes, questions, follow-ups, flags) and Today's live feed (replies, waiting, tasks, questions,
  // made) sort a live list by kind with one row of presses: a press shows only that kind, the same press again shows every
  // kind. Both live-box.js and live-feed.js draw this shared row,
  // its look in viewer-tokens.css (.kindpresses). kinds: [[kind, words]]; counts: {kind: n}; on: the kind shown or null;
  // attr: the data attribute the page listens on (data-<attr>="<kind>"). A kind with nothing in it cannot be pressed,
  // except the one shown, so the press that brings every kind back is never disabled. kinds.next(on, kind) is the press.
  function kindsHTML(kinds, counts, on, attr, label) {
    return `<div class="kindpresses" role="group" aria-label="${esc(label || "show one kind")}">` + (kinds || []).map(([k, words]) => {
      const n = (counts || {})[k] || 0, isOn = on === k;
      return `<button type="button" data-${esc(attr)}="${esc(k)}" class="${isOn ? "on" : ""}" aria-pressed="${isOn}"${n || isOn ? "" : " disabled"}`
        + ` title="${isOn ? "show every kind" : "show only the " + esc(words)}">${esc(words)} ${n}</button>`;
    }).join("") + `</div>`;
  }
  const kinds = { html: kindsHTML, next: (on, k) => (on === k ? null : k) };

  // ---- the list tools, built once (0.128.5, 2026-11-17, the page charter's principle 8; brain-viewer T-0482) ----
  // A page that lists things gets its working parts here, once, the way
  // every task is drawn by the one card: a find box, a choice of what to show, a choice of order, folds that collapse and
  // remember it, and a report that takes the list out. The page keeps how a row is drawn and where the rows go. The choices
  // live in the address (q, show, order), so a list can be linked and the back press returns to it. Replies is the first
  // page on it (0.128.5); Usage, Sent, Artifacts, Files, From Claude and Projects come later (T-0482).
  //
  // BV.listTools(cfg) -> tools. cfg:
  //   page     the page's id, for the folds it remembers
  //   box      the find box (an <input>) where the page draws it; the tools wire it: typing finds, Escape empties it
  //   focus    true: on a computer with a keyboard the cursor starts in the box (a phone's keyboard waits for a press)
  //   fields   [row => text, ...]: what the find reads, the first counting most. A row is found when every word typed is in
  //            one of them; all of them in the first comes first, some next, none after, then the order chosen
  //   show     [{key, words, test(row)}]: the choices of what to show; the first is everything and has no test
  //   order    [{key, words, cmp(a, b)}]: the orders; the first is the one the list opens in
  //   report   {title, file, sections() -> [{title, rows}], row(row) -> markdown}: what the report press takes out
  //   change   () => the page's repaint after any choice
  // tools.q / .show / .order        the choices now (show and order are the chosen entries)
  // tools.find(rows)                the rows the box finds, ranked; null while nothing is typed
  // tools.keep(rows)                the rows the show choice keeps
  // tools.sort(rows)                the rows in the order chosen
  // tools.html()                    the tools line: what to show, the order, the report press; the page places it, once
  // tools.wire(el)                  wires that line where the page drew it
  // tools.fold(id, title, html, o)  a fold with its count, folded until opened and then kept open on this page (this
  //                                 browser); o: {n, open: true | "wide" (open on a wide window until he folds it),
  //                                 hidden, list: the id of the list inside}
  // tools.report()                  takes the list out as it stands (the find, the show and the order applied) as a
  //                                 markdown file saved to this computer's downloads; nothing in the brain is written
  const LT_WORDS = q => String(q || "").toLowerCase().split(/\s+/).map(w => w.replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}]+$/gu, "")).filter(w => w.length > 1);
  const LT_WIDE = "(min-width: 981px)";
  function listTools(cfg = {}) {
    const P = new URLSearchParams(location.search);
    const shows = (cfg.show && cfg.show.length ? cfg.show : [{ key: "", words: "everything" }]);
    const orders = (cfg.order && cfg.order.length ? cfg.order : [{ key: "", words: "as listed", cmp: () => 0 }]);
    const pick = (list, k) => list.find(x => x.key === (k || "")) || list[0];
    const T = { q: P.get("q") || "", show: pick(shows, P.get("show")), order: pick(orders, P.get("order")), line: null };
    const fields = cfg.fields || [];
    const foldKey = id => `bv.fold.${cfg.page || pageId() || "page"}.${id}`;
    function remember() {
      const u = new URL(location.href);
      const set = (k, v) => { if (v) u.searchParams.set(k, v); else u.searchParams.delete(k); };
      set("q", T.q.trim()); set("show", T.show.key); set("order", T.order.key);
      try { history.replaceState(history.state, "", u.pathname + u.search + u.hash); } catch (e) {}
    }
    const changed = () => { remember(); if (cfg.change) cfg.change(); };
    T.sort = rows => (rows || []).slice().sort(T.order.cmp || (() => 0));
    T.keep = rows => (rows || []).filter(r => !T.show.test || T.show.test(r));
    T.find = rows => {
      const ws = LT_WORDS(T.q); if (!ws.length) return null;
      const out = [];
      for (const r of rows || []) {
        const texts = fields.map(f => String(f(r) || "").toLowerCase());
        if (!ws.every(w => texts.some(t => t.includes(w)))) continue;
        const first = texts[0] || "", n = ws.filter(w => first.includes(w)).length;
        out.push({ r, tier: n === ws.length ? 2 : n ? 1 : 0 });
      }
      const cmp = T.order.cmp || (() => 0);
      return out.sort((a, b) => b.tier - a.tier || cmp(a.r, b.r)).map(x => x.r);
    };
    T.html = () => {
      const opt = (list, cur) => list.map(x => `<option value="${esc(x.key)}"${x === cur ? " selected" : ""}>${esc(x.words)}</option>`).join("");
      return `<div class="lt-line" data-lt-line="1">`
        + (shows.length > 1 ? `<label class="lt-pick"><span class="lt-k">show</span><select data-lt="show" title="what the list shows">${opt(shows, T.show)}</select></label>` : "")
        + (orders.length > 1 ? `<label class="lt-pick"><span class="lt-k">order</span><select data-lt="order" title="the order of the list">${opt(orders, T.order)}</select></label>` : "")
        + (cfg.report ? `<button type="button" class="btn lt-report" data-lt-report="1" title="take the list out as it stands, as a file saved to this computer">report</button>` : "")
        + `<span class="lt-say" aria-live="polite"></span></div>`;
    };
    T.wire = el => {
      const line = el && (el.matches && el.matches("[data-lt-line]") ? el : el.querySelector("[data-lt-line]")); if (!line) return;
      T.line = line;
      line.addEventListener("change", e => {
        const s = e.target.closest("select[data-lt]"); if (!s) return;
        if (s.dataset.lt === "show") T.show = pick(shows, s.value); else T.order = pick(orders, s.value);
        changed();
      });
      line.addEventListener("click", e => { if (e.target.closest("[data-lt-report]")) { e.preventDefault(); T.report(); } });
    };
    T.fold = (id, title, html, o = {}) => {
      let open = o.open === true || (o.open === "wide" && typeof matchMedia === "function" && matchMedia(LT_WIDE).matches);
      const kept = lsGet(foldKey(id)); if (kept === "1") open = true; else if (kept === "0") open = false;
      // 0.137.0: o.cls, a page's own class beside lt-fold (People's relationship folds keep their look), and o.after,
      // the page's own words drawn after the title and the count (why the fold exists, what waits in it)
      // 0.146.0: o.href, the title a press to that page (the parts list's area that has a card of its own), its hover
      // o.hrefWords; a press elsewhere on the line still opens and closes the fold
      const head = o.href ? `<a class="lt-fold-a" href="${esc(o.href)}"${o.hrefWords ? ` title="${esc(o.hrefWords)}"` : ""}>${esc(title)}</a>` : esc(title);
      return `<details class="lt-fold${o.cls ? " " + esc(o.cls) : ""}" id="${esc(id)}" data-lt-fold="${esc(foldKey(id))}"${open ? " open" : ""}${o.hidden ? " hidden" : ""}><summary>${head}${o.n ? ` <span class="n">${esc(o.n)}</span>` : ""}${o.after || ""}</summary>`
        + `<ol class="tcs"${o.list ? ` id="${esc(o.list)}"` : ""}>${html || ""}</ol></details>`;
    };
    T.report = () => {
      const r = cfg.report; if (!r) return;
      const secs = ((r.sections && r.sections()) || []).filter(s => s && s.rows && s.rows.length);
      const d = new Date(), pad = n => String(n).padStart(2, "0"), day = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
      const applied = [T.q.trim() ? `found by "${T.q.trim()}"` : "", T.show !== shows[0] ? `showing ${T.show.words}` : "", T.order.words].filter(Boolean).join(" · ");
      let md = `# ${r.title || "Report"}\n\nTaken out ${d.getMonth() + 1}/${d.getDate()} at ${d.getHours() % 12 || 12}:${pad(d.getMinutes())}${d.getHours() < 12 ? "am" : "pm"}${applied ? " · " + applied : ""}.\n`;
      for (const s of secs) md += `\n## ${s.title} (${s.rows.length})\n\n` + s.rows.map(x => r.row(x)).join("\n\n") + "\n";
      if (!secs.length) md += "\nNothing in the list as it stands.\n";
      const say = t => { const el = T.line && T.line.querySelector(".lt-say"); if (el) el.textContent = t; };
      try {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(new Blob([md], { type: "text/markdown;charset=utf-8" }));
        a.download = `${r.file || cfg.page || "list"}-${day}.md`;
        document.body.appendChild(a); a.click();
        setTimeout(() => { try { URL.revokeObjectURL(a.href); } catch (e) {} a.remove(); }, 2000);
        const n = secs.reduce((k, s) => k + s.rows.length, 0);
        say(`The report is in your downloads, ${n === 1 ? "the one thing" : `all ${n} things`} the list holds.`);
      } catch (e) { say(`The report could not be made: ${e.message || e}`); }
    };
    // the box: what is typed finds, a moment after the last key; Escape empties it
    const box = cfg.box;
    if (box) {
      box.value = T.q;
      let typing = 0;
      box.addEventListener("input", () => { clearTimeout(typing); typing = setTimeout(() => { T.q = box.value; changed(); }, 90); });
      box.addEventListener("keydown", e => { if (e.key === "Escape" && box.value) { e.preventDefault(); e.stopPropagation(); box.value = ""; T.q = ""; changed(); } });
      if (cfg.focus && typeof matchMedia === "function" && matchMedia("(hover: hover) and (pointer: fine)").matches) box.focus({ preventScroll: true });
    }
    return T;
  }
  // a fold he opens or closes is kept that way for that page in this browser: read from his press on its line (a press or
  // Enter), never from a fold the page drew open on a wide window
  if (typeof document !== "undefined") document.addEventListener("click", e => {
    const s = e.target && e.target.closest && e.target.closest("details[data-lt-fold] > summary"); if (!s) return;
    const f = s.parentElement; setTimeout(() => lsSet(f.dataset.ltFold, f.open ? "1" : "0"), 0);
  });

  // ---- the notification counts in the top bar (2026-09-09): open items waiting on the owner, from GET /api/badges ----
  // 2026-09-09: the bubbles can carry notification marks. The nav is where they live until the bubbles home exists.
  let BADGES = null;
  async function badges(force) {
    if (BADGES && !force) return BADGES;
    try {
      const r = await fetch("/api/badges");
      BADGES = r.ok ? await r.json() : null;
    } catch (e) { BADGES = null; }
    return BADGES;
  }
  function paintNavCounts(b) {
    if (!b) return;
    const put = (href, n, title) => {
      const a = document.querySelector(`nav.panels a[href="${href}"]`); if (!a) return;
      const old = a.querySelector(".navcount"); if (old) old.remove();
      if (!n) return;
      const s = document.createElement("span"); s.className = "navcount"; s.textContent = n; s.title = title; a.appendChild(s);
    };
    put("/", b.waiting, `${b.total_questions} questions and ${b.waiting - b.total_questions} tasks are waiting on you`);
    put("/people", b.people_items, `${b.people_items} open items are about someone with a card`);
    put("/projects", b.waiting, `${b.total_questions} questions and ${b.waiting - b.total_questions} tasks are waiting on you`);
    put("/sent", b.sent_unopened, `${b.sent_unopened} sent to you and not opened yet`);   // 0.105.0
  }
  // ---- select and archive (0.105.0): rows a person hides from a page's default list into its Archived fold, or puts
  // back. Kept in the viewer's own layer (POST /api/archive, viewer/archived.json); no file is moved, copied or deleted.
  async function archiveSet(list, keys, archived) {
    const r = await fetch("/api/archive", { method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ list, keys, archived: archived !== false }) });
    const j = await r.json().catch(() => ({}));
    if (!r.ok || j.error) throw new Error(j.error || "the server answered " + r.status);
    return j;
  }
  // every press that writes calls this afterwards, so the outbox's count (0.60.0) moves with the nav counts
  const refreshBadges = async () => { outboxRefresh(); return paintNavCounts(await badges(true)); };
  document.addEventListener("DOMContentLoaded", () => badges().then(paintNavCounts));

  // ---- drag an edge to make a panel wider (2026-09-09, ledger T-0060) ----
  // The side panel should be resizable. The handle is a FIXED strip laid over the panel's edge rather than a child of
  // it, because every panel that needs this scrolls its own content and a child handle would scroll away with it. The
  // width is remembered per browser under bv.w.<key>; every localStorage touch is wrapped, so a private window or blocked
  // site data costs the remembered width and nothing else. Double-click the handle to put it back where it started.
  const WKEY = k => "bv.w." + k;
  const lsGet = k => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const lsDel = k => { try { localStorage.removeItem(k); } catch (e) {} };
  function resizable(el, key, opts) {
    if (!el || el.dataset.bvResize) return null;
    const o = Object.assign({ edge: "right", min: 180, max: 900, apply: null, title: "" }, opts || {});
    el.dataset.bvResize = "1";
    const bar = document.createElement("div");
    bar.className = "resizer " + (o.edge === "left" ? "on-left" : "on-right");
    bar.title = o.title || "drag to resize · double-click to put it back";
    document.body.appendChild(bar);
    const clamp = w => Math.max(o.min, Math.min(o.max, Math.round(w)));
    const width = () => el.getBoundingClientRect().width;
    const setW = w => { w = clamp(w); if (o.apply) o.apply(w); else el.style.width = w + "px"; lsSet(WKEY(key), String(w)); place(); };
    function place() {
      const r = el.getBoundingClientRect();
      if (!r.width && !r.height) { bar.hidden = true; return; }
      bar.hidden = false;
      bar.style.top = r.top + "px"; bar.style.height = r.height + "px";
      bar.style.left = ((o.edge === "left" ? r.left : r.right) - 3) + "px";
    }
    const saved = parseInt(lsGet(WKEY(key)) || "", 10);
    const start = width();
    if (saved && Math.abs(saved - start) > 1) { if (o.apply) o.apply(clamp(saved)); else el.style.width = clamp(saved) + "px"; }
    let from = null;
    bar.addEventListener("mousedown", e => {
      e.preventDefault(); from = { x: e.clientX, w: width() };
      document.body.classList.add("resizing"); bar.classList.add("on");
    });
    window.addEventListener("mousemove", e => {
      if (!from) return;
      setW(from.w + (o.edge === "left" ? from.x - e.clientX : e.clientX - from.x));
    });
    window.addEventListener("mouseup", () => { if (!from) return; from = null; document.body.classList.remove("resizing"); bar.classList.remove("on"); });
    bar.addEventListener("dblclick", () => { lsDel(WKEY(key)); if (o.apply) o.apply(null); else el.style.width = ""; place(); });
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    try { new ResizeObserver(place).observe(el); } catch (e) {}
    try { new MutationObserver(place).observe(el, { attributes: true, attributeFilter: ["hidden", "style", "class"] }); } catch (e) {}
    place(); setTimeout(place, 120); setTimeout(place, 600);
    return { place, set: setW };
  }

  // ---- every side panel wired in one place (0.128.1, 2026-11-16, brain-viewer T-0494) ----
  // The owner, 11/16: the side panel could no longer be dragged wider, and the Done tab sat on top of its back press.
  // One cause for both: the drag edge (nav(), T-0060) and the Done tab's docking (questWatchDrawer, T-0065) were attached
  // to the `aside.drawer` the page carried when it loaded. Since 0.53.0 fifteen pages carry none (the manual, Settings,
  // the survey, home, the call screen and the rest): drawerEl() makes the panel on the first file pressed, after both
  // had looked, so on those pages the panel had no edge to drag and the tab never stepped aside. drawerWire runs for a
  // panel the page carries (nav, questWatchDrawer) and for one drawerEl makes, once per panel.
  // The dragged width is the --bv-drawer-w property, not an inline width, so the stylesheet's phone rule (the whole
  // screen below 600 px) still wins over a width dragged on a wide window, and a width never runs past the window.
  function drawerWire(d) {
    if (!d || !d.dataset || d.dataset.bvWired) return d;
    d.dataset.bvWired = "1";
    resizable(d, "drawer", { edge: "left", min: 320, max: Math.max(520, Math.round(window.innerWidth * 0.9)),
      // 0.137.0: on the panel's holder too, so a page that keeps beside the panel (People) knows its width
      apply: w => { for (const el of [d, d.parentElement]) { if (!el || !el.style) continue; if (w == null) el.style.removeProperty("--bv-drawer-w"); else el.style.setProperty("--bv-drawer-w", w + "px"); } },
      title: "drag to make the side panel wider or narrower · double-click to put it back" });
    try { new MutationObserver(() => { questDock(d); paintBack(); }).observe(d, { attributes: true, attributeFilter: ["hidden", "style", "class"] }); } catch (e) {}
    questDock(d);
    return d;
  }

  // ---- the search, on every page (0.100.0, 2026-10-30, brain-viewer T-0399; the file search of 2026-09-17, T-0158) ----
  // One box in the top bar, one route behind it (GET /api/search, part_search.py). The owner asked on 10/30 that it lead
  // with what he acts on and take filter words, so the list is drawn in groups: threads, tasks and questions, people,
  // then files, each ranked by the server, each group's "all N" press narrowing the box to that kind. Filter words typed
  // into the box (thread:, task:, is:open, for:me, in:..., since:7d) narrow it; an empty box offers them as presses, with
  // the searches made in this browser and the threads worked on lately (GET /api/search?hints=1, which also has the
  // server read the files in, so the first search does not wait). After a key word with a colon the list offers its
  // values; Tab takes the first. "/" or Ctrl+K puts the cursor in the box, the arrows walk the rows, Escape closes it.
  let fsBox = null, fsList = null, fsRows = [], fsAt = -1, fsTimer = 0, fsSeq = 0, fsHints = null, fsHintsP = null;
  const FS_RECENT = "bv.search.recent";
  const fsRecent = () => { try { const a = JSON.parse(lsGet(FS_RECENT) || "[]"); return Array.isArray(a) ? a.filter(x => typeof x === "string") : []; } catch (e) { return []; } };
  const fsRemember = q => { q = String(q || "").trim(); if (q.length > 1) lsSet(FS_RECENT, JSON.stringify([q, ...fsRecent().filter(x => x !== q)].slice(0, 6))); };
  function fsPlace() {
    if (!fsBox || !fsList || fsList.hidden) return;
    const r = fsBox.getBoundingClientRect(), w = fsList.offsetWidth || 560;
    fsList.style.top = (r.bottom + 4) + "px";
    fsList.style.left = Math.max(16, Math.min(r.left, window.innerWidth - w - 16)) + "px";
  }
  function fsClose() { if (fsList) { fsList.hidden = true; fsAt = -1; } }
  function fsHintsLoad() {
    if (!fsHintsP) fsHintsP = fetch("/api/search?hints=1").then(r => r.json()).then(j => (fsHints = j)).catch(() => { fsHintsP = null; return null; });
    return fsHintsP;
  }
  // a row opens where its kind is read: a thread or an item on its thread page, a person on People, a drawing in the
  // Forge, any other file in the Reader at its line
  const fsHref = r => r.href ? r.href : /\.canvas$/i.test(r.path) ? forgeHref(r.path)
                    : readerHref(r.path) + (r.line > 1 ? "&line=" + r.line : "");
  const FS_KIND = { thread: "thread", task: "task", question: "question", person: "person", chat: "chat", doc: "file" };
  const fsDay = d => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(d || ""); return m ? (+m[2]) + "/" + (+m[3]) : ""; };
  // 0.128.8: a line from inside a file read as words, for the Search page's rows: heading and list marks off, a table
  // row's bars as dots, a line number dropped, a link the clip cut off kept as its words, then the cards' own door (a
  // code as the item it names, a path as the file's name, a link as its words)
  const fsLine = s => String(s || "")
    .replace(/^\s*(?:#+|[-*>]|\d+\.)\s+/, "").replace(/\bL\d{2,}\b\s*/g, "")
    .replace(/^\s*\|\s*|\s*\|\s*$/g, "").replace(/\s*\|\s*/g, " · ").replace(/(?:\s*·\s*){2,}/g, " · ")
    .replace(/\[([^\]]+)\]\([^)\s]*(?:…|\.\.\.)?\s*$/, "$1…").replace(/!?\[\[[^\]]*$/, "…")
    .replace(/\*\*|__|`/g, "").replace(/(^|\s)\*(?=\S)/g, "$1").replace(/(\S)\*(?=\s|$|[.,;:!?])/g, "$1")
    .replace(/(?:[A-Za-z]:\/)?(?:[\w.-]+\/)+[\w.-]+\.(?:md|json|py|js|html|txt|canvas|css)\b/g, p => plainName(p))
    .replace(/(?:[\w.-]+\/){2,}[\w.-]*…/g, "…")
    .replace(/(^|\s)[-:]{3,}(?=\s|$)/g, "$1").replace(/(?:\s*·\s*){2,}/g, " · ").replace(/^\s*·\s*|\s*·\s*$/g, "").trim();   // a table's rule row is no words
  const fsWords = s => { const t = fsLine(s); return t ? ledgerWords(t, "") : ""; };
  // 0.128.8: whether this viewer serves the Search page (a viewer started before it keeps the old Enter and no menu entry)
  const searchPage = () => !!(window.BV_ROUTES && window.BV_ROUTES["/search"]);
  // One result row, the header box's and the Search page's (BV.search.row). o.page (the Search page): plain words only, no
  // file path and no line number, a file named by its title and opened beside the page (data-open, the page's side panel).
  // A kind the box does not know yet (a new part of the brain, SEARCH_PARTS in part_search.py) is drawn by its title, its
  // day and its line, so a new part needs no change here.
  function fsRowHTML(r, o = {}) {
    const k = r.kind, meta = [], words = o.page ? fsWords : (s => s);
    let title = r.title, sub = "", open = "";
    if (k === "thread") {
      // no "for you" count here: the server counts only the items that link the thread (a weight in its rank), while
      // the thread page gathers by its people and words too, and two numbers for one thread would disagree
      if (r.live === false) meta.push(esc(r.status || "closed"));
      if (r.people && r.people.length) meta.push(esc(r.people.join(", ")));
      if (r.day) meta.push(fsDay(r.day));
      sub = words(r.stands);
    } else if (k === "task" || k === "question") {
      meta.push(esc(r.projectName));
      if (r.state !== "open") meta.push(esc(r.state));
      if (r.mine && r.state !== "held") meta.push("<b>" + (k === "question" ? "yours to answer" : "yours") + "</b>");
      else if (r.who && r.state !== "done" && r.state !== "answered") meta.push(esc(r.who.replace(/^@/, "")));
      if (r.due && r.state !== "done" && r.state !== "answered") meta.push("due " + fsDay(r.due));
      if (r.onPick) meta.push("up first today");
    } else if (k === "person") {
      if (r.mine) meta.push("<b>" + r.mine + " for you</b>");
      if (r.role) meta.push(esc(r.role));
      sub = words(r.stands);
    } else if (k === "chat") {
      if (r.day) meta.push(fsDay(r.day));
    } else if (k === "doc" || (r.path && !r.href)) {
      title = r.title || (o.page ? plainName(r.path) : r.path.split("/").pop());
      if (!o.page) meta.push('<span class="p">' + esc(r.path) + "</span>");
      if (r.line > 1 && !o.page) meta.push("line " + r.line);
      if (r.mtime) meta.push(fsDay(r.mtime));
      sub = r.snippet && r.snippet !== r.path ? words(r.snippet) : "";
      if (o.page && !/\.canvas$/i.test(r.path)) open = r.path;
    } else {
      if (r.day) meta.push(fsDay(r.day));
      sub = words(r.stands || r.snippet || "");
    }
    if (r.alike) meta.push("<i>and " + r.alike + " more " + (r.alike === 1 ? "file" : "files") + " with this name</i>");
    const href = o.page && open ? readerHref(r.path) : fsHref(r);
    return '<a class="fsrow fs-' + esc(k) + '" href="' + esc(href) + '"' + (open ? ' data-open="' + esc(open) + '"' : "") + '><span class="k">' + (FS_KIND[k] || esc(k)) + "</span>"
      + '<span class="t">' + esc(title) + '</span><span class="w">' + meta.join(" · ") + "</span>"
      + (sub ? '<span class="s">' + esc(sub) + "</span>" : "") + "</a>";
  }
  // the word under the cursor when it is a key word with a colon: "in:vie" -> {key: "in", part: "vie", from, to}
  function fsToken() {
    const v = fsBox.value, end = fsBox.selectionEnd == null ? v.length : fsBox.selectionEnd;
    const from = v.slice(0, end).search(/\S*$/), m = /^-?([a-z]+):(\S*)$/i.exec(v.slice(from, end));
    return m ? { key: m[1].toLowerCase(), part: m[2].toLowerCase(), from, to: end } : null;
  }
  function fsValues(t) {
    if (!t || !fsHints) return [];
    const key = (fsHints.keys || []).find(k => k.key === t.key + ":" || (k.also || []).includes(t.key + ":"));
    if (!key || key.kind) return [];
    const vals = ((fsHints.values || {})[key.key.slice(0, -1)] || []).map(v => typeof v === "string" ? { value: v, says: "" } : v);
    if (t.part && vals.some(v => v.value === t.part)) return [];          // typed in full: nothing left to offer
    return vals
      .filter(v => !t.part || v.value.startsWith(t.part) || (v.says || "").toLowerCase().includes(t.part)).slice(0, 10)
      .map(v => Object.assign({}, v, { key: key.key }));
  }
  const fsChip = (add, words, title, cls) => '<button type="button" class="fschip ' + (cls || "") + '" data-add="' + esc(add) + '" title="' + esc(title || "") + '">' + esc(words) + "</button>";
  function fsValuesHTML(t) {
    const vals = fsValues(t);
    if (!vals.length) return "";
    return '<div class="fsvals"><span class="fsh">' + esc(vals[0].key) + " <span>Tab takes the first</span></span>"
      + vals.map(v => fsChip(v.key + v.value + " ", v.value, v.says, "val")).join("") + "</div>";
  }
  function fsHintsHTML() {
    const h = fsHints;
    if (!h) return '<div class="fsnone">reading the filter words…</div>';
    const keys = h.keys || [];
    const kind = keys.filter(k => k.kind).map(k => fsChip(k.key + " ", k.key, k.says));
    // a value word goes in whole when its example is a real value (is:open), as its key alone when the value is the
    // person's own to type (with:)
    const val = keys.filter(k => !k.kind).map(k => /:name$/.test(k.example) ? fsChip(k.key, k.key + "…", k.key + " " + k.says)
                                                                             : fsChip(k.example + " ", k.example, k.key + " " + k.says));
    const recent = fsRecent();
    return '<div class="fsblock"><div class="fsh">Only one kind <span>press one, then type</span></div><div class="fschips">' + kind.join("") + "</div></div>"
      + '<div class="fsblock"><div class="fsh">Narrow it <span>more than one can go in the box</span></div><div class="fschips">' + val.join("") + "</div></div>"
      + (recent.length ? '<div class="fsblock"><div class="fsh">Searched lately</div><div class="fschips">' + recent.map(q => fsChip(q, q, "search for it again", "again")).join("") + "</div></div>" : "")
      + ((h.recent || []).length ? '<div class="fsblock"><div class="fsh">Threads worked on lately</div>' + h.recent.map(r => fsRowHTML(Object.assign({ kind: "thread" }, r))).join("") + "</div>" : "")
      + '<div class="fsfoot">Every word typed is looked for. "Quoted words" stay together; a minus in front leaves a word out. / or Ctrl+K from any page, the arrows move, Enter opens'
      + (searchPage() ? ' the Search page with every result.' : ".") + "</div>";
  }
  function fsPaint(j) {
    if (!fsList) return;
    const t = fsToken(), vals = t ? fsValuesHTML(t) : "";
    const filters = ((j && j.filters) || []).filter(f => !f.implied);
    const chips = filters.length ? '<div class="fsfilters">' + filters.map(f =>
      '<button type="button" class="fschip on" data-drop="' + esc(f.text) + '" title="take it out of the box">' + esc(f.text) + " ×</button>").join("") + "</div>" : "";
    const groups = (j && j.groups) || [];
    fsRows = groups.flatMap(g => g.rows);
    fsAt = -1;
    let body;
    if (!groups.length) {
      const said = j && j.error ? j.error : j && j.q ? "nothing matches “" + j.q + "”" + (filters.length ? " with those filter words" : "") : "";
      body = vals ? "" : '<div class="fsnone">' + esc(said) + "</div>";
    } else {
      body = groups.map(g => '<div class="fsgroup"><span class="fsg">' + esc(g.label) + '</span><span class="n">' + g.total + "</span>"
        + (g.more ? fsChip(g.more + " ", "all " + g.total, "only " + g.label.toLowerCase(), "more") : "") + "</div>"
        + g.rows.map(fsRowHTML).join("")).join("")
        + '<div class="fsfoot">' + j.total + " found · " + j.ms + " ms · what you act on first, then files"
        + (searchPage() && j.q ? ' · <a href="/search?q=' + esc(encodeURIComponent(j.q)) + '">Enter shows all ' + j.total + " on the Search page</a>" : "") + "</div>";
    }
    fsList.innerHTML = vals + chips + body;
    fsList.hidden = false; fsPlace();
  }
  async function fsRun(q) {
    const mine = ++fsSeq;
    try {
      const r = await fetch("/api/search?q=" + encodeURIComponent(q));
      const j = await r.json();
      if (mine === fsSeq) fsPaint(j);
    } catch (e) { if (mine === fsSeq) fsPaint({ q, groups: [], error: "search failed: " + e.message }); }
  }
  function fsUpdate() {
    clearTimeout(fsTimer);
    const q = fsBox.value.trim();
    if (!q) {
      ++fsSeq;
      return fsHintsLoad().then(() => {
        if (fsBox.value.trim() || document.activeElement !== fsBox) return;
        fsRows = []; fsList.innerHTML = fsHintsHTML(); fsList.hidden = false; fsPlace();
      });
    }
    const t = fsToken();
    if (t && !t.part && fsValues(t).length) {            // a key word just typed: offer its values before searching
      ++fsSeq; fsRows = [];
      fsList.innerHTML = fsValuesHTML(t) + '<div class="fsnone">press one, or type it</div>';
      fsList.hidden = false; fsPlace();
      return;
    }
    if (q.length < 2) return fsClose();
    // the rows of the last answer stay while the next is asked for; anything else (the empty box's offers) gives way
    if (!fsList.querySelector(".fsgroup")) { fsRows = []; fsList.innerHTML = '<div class="fsnone">looking…</div>'; fsList.hidden = false; fsPlace(); }
    fsTimer = setTimeout(() => fsRun(q), 200);
  }
  // words into the box: a value replaces the half-typed key word under the cursor, a filter word goes at the end, a
  // past search takes the whole box
  function fsAdd(add) {
    const t = fsToken();
    let v = fsBox.value;
    if (t && add.toLowerCase().startsWith(t.key + ":")) v = v.slice(0, t.from) + add + v.slice(t.to);
    else if (/^-?[a-z]+:/i.test(add)) v = (v && !/\s$/.test(v) ? v + " " : v) + add;
    else v = add;
    fsBox.value = v; fsBox.focus();
    try { fsBox.setSelectionRange(v.length, v.length); } catch (e) {}
    fsUpdate();
  }
  function fsDrop(text) {
    const low = text.toLowerCase();
    const v = fsBox.value.split(/\s+/).filter(w => w && w.toLowerCase() !== low && w.toLowerCase() !== "-" + low).join(" ");
    fsBox.value = v ? v + " " : ""; fsBox.focus(); fsUpdate();
  }
  function fsWalk(d) {
    const rows = fsList.hidden ? [] : [...fsList.querySelectorAll(".fsrow")];
    if (!rows.length) return;
    fsAt += d;
    if (fsAt < 0) fsAt = rows.length - 1;
    if (fsAt >= rows.length) fsAt = 0;
    rows.forEach((a, i) => a.classList.toggle("on", i === fsAt));
    rows[fsAt].scrollIntoView({ block: "nearest" });
  }
  function mountSearch() {
    const bar = document.querySelector("header.bar");
    if (!bar || bar.querySelector("form.filesearch")) return null;
    if (pageId() === "search") return null;   // 0.128.8: on the Search page the header box steps aside; the page's box is the search
    const f = document.createElement("form");
    f.className = "filesearch";
    f.innerHTML = '<input type="search" name="q" placeholder="search the brain…" autocomplete="off" spellcheck="false" aria-label="search the brain"'
      + ' title="threads, tasks and questions, people and files, in that order. Filter words narrow it: thread: task: question: person: file: is:open for:me in: with: tag: due: since:. / or Ctrl+K puts the cursor here">';
    const spacer = bar.querySelector(".spacer");
    if (spacer) bar.insertBefore(f, spacer.nextSibling); else bar.appendChild(f);
    fsBox = f.querySelector("input");
    fsList = document.createElement("div");
    fsList.className = "fsres"; fsList.hidden = true;
    document.body.appendChild(fsList);
    f.addEventListener("submit", e => {
      e.preventDefault();
      const q = fsBox.value.trim();
      // 0.128.8 (the owner's answer, 11/17: keep the short list): a row picked with the arrows opens that row; Enter with
      // words opens the Search page with them and every result. A viewer that does not serve the page keeps the old Enter.
      const picked = fsList.hidden ? null : fsList.querySelector(".fsrow.on");
      if (picked) { fsRemember(fsBox.value); location.href = picked.href; return; }
      if (q.length > 1 && searchPage()) { fsRemember(q); location.href = "/search?q=" + encodeURIComponent(q); return; }
      const on = fsList.hidden ? null : fsList.querySelector(".fsgroup ~ .fsrow");
      if (on) { fsRemember(fsBox.value); location.href = on.href; }
      else if (q.length > 1) fsRun(q);
    });
    fsBox.addEventListener("input", fsUpdate);
    fsBox.addEventListener("keydown", e => {
      if (e.key === "ArrowDown") { e.preventDefault(); fsWalk(1); }
      else if (e.key === "ArrowUp") { e.preventDefault(); fsWalk(-1); }
      else if (e.key === "Escape") { fsClose(); fsBox.blur(); }
      else if (e.key === "Tab" && !e.shiftKey) {
        const first = fsList.hidden ? null : fsList.querySelector(".fsvals .fschip");
        if (first) { e.preventDefault(); fsAdd(first.dataset.add); }
      }
    });
    fsBox.addEventListener("focus", () => { if (!fsBox.value.trim()) fsUpdate(); else if (fsList.innerHTML) { fsList.hidden = false; fsPlace(); } });
    // a press inside the list keeps the cursor in the box: a chip adds or takes out words, a row opens and is remembered
    fsList.addEventListener("mousedown", e => { if (e.target.closest(".fschip")) e.preventDefault(); });
    fsList.addEventListener("click", e => {
      const c = e.target.closest(".fschip");
      if (c) { e.preventDefault(); return c.dataset.drop ? fsDrop(c.dataset.drop) : fsAdd(c.dataset.add); }
      if (e.target.closest(".fsrow")) fsRemember(fsBox.value);
    });
    document.addEventListener("click", e => { if (!e.target.closest(".fsres") && !e.target.closest("form.filesearch")) fsClose(); });
    window.addEventListener("resize", fsPlace);
    document.addEventListener("keydown", e => {
      if (typing(e)) return;
      if (e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k")) { e.preventDefault(); fsBox.focus(); fsBox.select(); }
    });
    setTimeout(fsHintsLoad, 1500);                      // the filter words, and the server reads the files in meanwhile
    return f;
  }

  // ---- the back button (2026-09-10, ledger T-0061) ----
  // The app moves without reloading -- a project picked in the rail, a file in the drawer, a section in the Reader --
  // and every page does that with history.replaceState, so the browser's own back button leaves the app instead of
  // stepping back inside it. This keeps the app's own trail of places, in this tab only (sessionStorage, nothing in the
  // brain): a page load records where you are, the button walks back down that trail, and whatever is open ON TOP of
  // the page (a picture, a read drawer) closes first so one press never skips a step.
  const TRAIL = "bv.trail", TRAIL_POP = "bv.trail.pop", TRAIL_MAX = 40;
  const ssGet = k => { try { return sessionStorage.getItem(k); } catch (e) { return null; } };
  const ssSet = (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} };
  const ssDel = k => { try { sessionStorage.removeItem(k); } catch (e) {} };
  const herePath = () => location.pathname + location.search + location.hash;
  const trailRead = () => { try { return JSON.parse(ssGet(TRAIL) || "[]"); } catch (e) { return []; } };
  const trailWrite = a => ssSet(TRAIL, JSON.stringify(a.slice(-TRAIL_MAX)));
  const placeLabel = () => {
    const t = (document.title || "").trim() || (document.querySelector("nav.panels") || { dataset: {} }).dataset.page || "the app";
    // 10/28: an item's anchor (#q- or #t-<ledger>-<id>, where a press lands) is not words: the page's own name says it
    const h = decodeURIComponent(location.hash.replace(/^#/, ""));
    const frag = /^[qt]-.+-[TQ]-\d{4}$/.test(h) ? "" : h.replace(/-/g, " ").trim();
    return frag ? `${t} · ${frag}` : t;
  };
  const backHooks = [];
  // a page with its own idea of "one step back" registers it here; the newest hook is asked first and a hook that
  // returns true has handled the press (nothing navigates)
  const onBack = fn => { backHooks.push(fn); return fn; };
  function trailPush(label) {
    // a hash-only move (the Reader's sections) changes the URL without reloading, so a press of Back lands here rather
    // than in trailLand: the flag decides which of the two this is, and the trail never ping-pongs between two sections
    if (ssGet(TRAIL_POP)) return trailLand();
    const a = trailRead(), u = herePath(), last = a[a.length - 1];
    if (last && last.u === u) last.t = label || last.t || placeLabel();
    else a.push({ u, t: label || placeLabel() });
    trailWrite(a); paintBack(); return a;
  }
  function trailLand() {      // one call per page load: a press of Back pops the trail, anything else pushes onto it
    if (ssGet(TRAIL_POP)) {
      ssDel(TRAIL_POP);
      const a = trailRead(), u = herePath();
      while (a.length && a[a.length - 1].u !== u) a.pop();
      if (!a.length) a.push({ u, t: placeLabel() });
      trailWrite(a); paintBack(); return a;
    }
    return trailPush();
  }
  const backTarget = () => { const a = trailRead(); return a.length > 1 ? a[a.length - 2] : null; };
  function goBack() {
    const lb = document.getElementById("lightbox");
    if (lb && !lb.hidden) { lb.hidden = true; paintBack(); return true; }
    for (let i = backHooks.length - 1; i >= 0; i--) { try { if (backHooks[i]()) { paintBack(); return true; } } catch (e) {} }
    const dr = document.querySelector("aside.drawer");
    if (dr && !dr.hidden) { dr.hidden = true; paintBack(); return true; }
    const t = backTarget();
    if (t) { ssSet(TRAIL_POP, "1"); location.href = t.u; return true; }
    if (history.length > 1) { history.back(); return true; }
    return false;
  }
  function paintBack() {
    const b = document.querySelector("header.bar button.back"); if (!b) return;
    const t = backTarget(), lb = document.getElementById("lightbox"), dr = document.querySelector("aside.drawer");
    const onTop = (lb && !lb.hidden) ? "the picture" : (dr && !dr.hidden) ? "the open file" : null;
    b.disabled = !(onTop || t || history.length > 1);
    b.title = onTop ? `close ${onTop} and stay here` : t ? `back to ${t.t}` : b.disabled ? "nothing to go back to yet" : "back";
  }
  function mountBack() {
    const bar = document.querySelector("header.bar"); if (!bar || bar.querySelector("button.back")) return null;
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn back"; b.innerHTML = `<span aria-hidden="true">‹</span> back`;
    b.onclick = () => { if (!goBack()) paintBack(); };
    const first = bar.querySelector("img.mark") || bar.querySelector("h1");
    if (first) bar.insertBefore(b, first); else bar.prepend(b);
    paintBack(); return b;
  }
  document.addEventListener("DOMContentLoaded", trailLand);

  // ---- the way back from a sub-view (0.70.0, the navigation direction rule 1) ----
  // A page opened onto one thing -- a call, the Reader on a file, a drawing in the Forge, one thread, a page in Preview --
  // carries one line under the header, "‹ back to <where you came from>", in the same place and the same words on every
  // page. Where you came from is the app's own trail (the page and its anchor); opened from a typed address or a new tab,
  // it is the page that lists such things. The drawer's close press says the same words (drawerHead). reach.test.py
  // checks every entry here is drawn and that the drawer carries it.
  const SUBVIEWS = {
    call:    { when: () => true, href: "/#callcard", label: "today's calls" },
    reader:  { when: q => q.has("path"), href: "/files", label: "files" },
    forge:   { when: q => q.has("path") || q.has("adapter"), href: "/forge", label: "the Forge's drawings" },
    threads: { when: q => q.has("subject") || q.has("item"), href: "/threads", label: "threads" },
    preview: { when: q => q.has("path") || q.has("url"), href: "/files", label: "files" },
    opportunities: { when: () => true, href: "/people", label: "people" },   // 0.74.0: the opportunities page sits under People
    parts:   { when: q => q.has("slug"), href: "/parts", label: "parts of the brain" },   // 0.144.0: one part's page
  };
  function mountBackTo() {
    const navEl = document.querySelector("nav.panels"), bar = document.querySelector("header.bar");
    const sv = SUBVIEWS[(navEl && navEl.dataset.page) || ""];
    if (!bar || !sv || !sv.when(new URLSearchParams(location.search)) || document.querySelector("p.backto")) return null;
    const t = backTarget(), fromTrail = t && t.u.split("#")[0] !== (location.pathname + location.search);
    // back to the page it was opened from; when that page is the listing itself, to the listing's own section
    const to = fromTrail ? (!t.u.includes("#") && sv.href.startsWith(t.u + "#") ? sv.href : t.u) : sv.href;
    const p = document.createElement("p");
    p.className = "backto";
    p.innerHTML = `<a href="${esc(to)}">‹ back to ${esc(fromTrail ? t.t : sv.label)}</a>`;
    if (fromTrail) p.firstChild.addEventListener("click", () => ssSet(TRAIL_POP, "1"));
    if (!document.getElementById("bv-backto-css")) {
      const st = document.createElement("style"); st.id = "bv-backto-css";
      st.textContent = `p.backto { flex: none; margin: 6px 0 0; padding: 0 16px; font-size: 13px; } p.backto a { color: var(--ink-soft); text-decoration: none; } p.backto a:hover { color: var(--accent); text-decoration: underline; }`;
      document.head.appendChild(st);
    }
    (document.querySelector(".team-strip") || bar).insertAdjacentElement("afterend", p);   // 0.82.0: a team copy's date line stays first under the header
    // 0.137.0 (the 11/26 look at a thread: the way back sat at the window's left edge while the title started about 110 px
    // in): the line starts where the page's own words start, measured from the page's first block, and again on a resize
    const align = () => {
      const first = document.querySelector("main .sheet, main > .sheet, #sheet, main > :not(script):not(style)");
      const x = first ? Math.round(first.getBoundingClientRect().left + parseFloat(getComputedStyle(first).paddingLeft || "0")) : 0;
      p.style.paddingLeft = (x > 16 ? x : 16) + "px";
    };
    align(); setTimeout(align, 300); window.addEventListener("resize", align);
    return p;
  }
  document.addEventListener("DOMContentLoaded", mountBackTo);

  // ---- a redirect carries a line (0.70.0, the navigation direction rule 6) ----
  // An old address that now lands somewhere else says so on the landing page: where it went and why, in one line, once
  // per browser session, with a dismiss. serve.py's redirect sets the cookie bv_moved=<old route>; /maps also arrives as
  // ?moved=maps (0.69.0). One entry per route in REDIRECT_ROUTES; reach.test.py fails when one is missing. For one
  // release, then the redirect leaves the table and its line leaves here.
  const MOVED = {
    work:     "The work page is now each item's thread, so a piece of work reads on one page.",
    review:   "Review is now From Claude, the one page for everything Claude filed for your say.",
    findings: "Findings are now a section of From Claude, the one page for everything Claude filed for your say.",
    requests: "What was sent to you has a page of its own now, sent to you in the menu, where each thing opens where it is.",   // 0.105.0
    canvases: "The canvas viewer is now the Forge's read mode, so every drawing opens in one place.",
    live:     "The live map is now the Forge's live mode, so every drawing opens in one place.",
    map:      "The map page is now the Forge, where every drawing is picked and opened.",
    maps:     "The picker of drawings lives here now, inside the Forge, so the header's forge entry opens it.",
    agents:   "Agents is now the Running now strip in Chat, so the agents and the talk are in one room.",
    holons:   "The holons now sit on Projects, beside the list of the project they belong to.",
    status:   "The status lamps now sit at the foot of the system board, with the rest of what runs on its own.",
    glossary: "The glossary is a chapter of the manual now: the words the viewer uses, each with its definition, and the keys at the end.",   // 0.96.0
  };
  function mountMoved() {
    let from = new URLSearchParams(location.search).get("moved") || "";
    const ck = /(?:^|;\s*)bv_moved=([a-z-]+)/.exec(document.cookie || "");
    if (ck) { from = from || ck[1]; document.cookie = "bv_moved=; Path=/; Max-Age=0; SameSite=Lax"; }
    const text = MOVED[from], bar = document.querySelector("header.bar");
    if (!text || !bar || ssGet("bv.moved." + from)) return null;
    ssSet("bv.moved." + from, "1");
    const p = document.createElement("p");
    p.className = "movedline"; p.id = "movedLine";
    p.innerHTML = `<span>The old /${esc(from)} address brought you here. ${esc(text)}</span> <button class="btn" type="button" title="hide this line">got it</button>`;
    p.querySelector("button").onclick = () => p.remove();
    if (!document.getElementById("bv-moved-css")) {
      const st = document.createElement("style"); st.id = "bv-moved-css";
      st.textContent = `p.movedline { flex: none; margin: 8px 16px 0; padding: 8px 14px; font-size: 13.5px; color: var(--ink-soft); border-left: 3px solid var(--accent); background: var(--surface); display: flex; gap: 12px; align-items: baseline; justify-content: space-between; }`;
      document.head.appendChild(st);
    }
    (document.querySelector("p.backto") || document.querySelector(".team-strip") || bar).insertAdjacentElement("afterend", p);
    return p;
  }
  document.addEventListener("DOMContentLoaded", mountMoved);

  // ---- the top nav, ONE definition for every page (2026-09-09, the straight line step 1) ----
  // A page declares itself with <nav class="panels" data-page="projects"></nav> and this paints it, so the order changes
  // in one place. In a team copy chat does not exist (rules 4): the copy's home stays the dashboard at "/" and no chat
  // link is drawn. Grouped 2026-09-17 (T-0160).
  // 0.66.0 (2026-10-06, Round 2 of the viewer review, the menu folds, the owner's yes): nineteen entries to
  // eleven, in the order of a day. The folded pages answer with a 302 to where they went (serve.py REDIRECTS): Work into
  // the Thread page, Findings + Review + Requests into "from Claude", Canvases + Live + Map into the Forge's read and live
  // modes (Maps is the picker), Agents into Chat, Holons into Projects and Status into the home board's footer. The
  // glossary has no entry: the "?" panel opens it. "call" shows only while a call on today's calendar is live. Every
  // entry carries one plain line on hover. "more" is a fold: programme content, studio, preview, system (the board), and
  // since 0.84.0 usage (what used the plan), an instrument beside the board, so nothing new sits in the header row itself.
  const NAV = [
    { group: "your day", items: [
      { key: "today", href: "/", label: "today", title: "Everything waiting on you, in one order, and the one place an item is answered, closed or put off" },
      { key: "call", href: "/call", label: "call", live: true, title: "The call happening now: its people, its prep and the notes box" },
      { key: "sent", href: "/sent", label: "sent to you", title: "What was sent to you: a video plays here, a document opens beside the page, and a copy goes into your folder on one press" },   // 0.105.0: in this row while something sent is not opened, else under more (window.BV_SENT)
      { key: "fromclaude", href: "/from-claude", label: "from Claude", title: "What the overnight checks found" },   // 0.96.0: the rating cards and To try are gone; 0.105.0: what was sent is its own page
      { key: "replies", href: "/replies", label: "replies", title: "Everything you wrote to Claude and what came back, from every thread, newest first, and what is still waiting on Claude" },   // 0.128.0
      // 0.128.8: drawn only where the viewer serves the page (window.BV_ROUTES names /search), so a viewer started before it has no dead entry
      { key: "search", href: "/search", label: "search", title: "One box for your whole brain or one part of it: the last time you asked about it first, then threads, tasks and questions, people, calls and files, by their words and by what they mean" },
    ] },
    { group: "the work", items: [
      { key: "threads", href: "/threads", label: "threads", title: "One page per piece of work that runs across the projects: where it stands, what needs doing, its files and its next call" },
      { key: "projects", href: "/projects", label: "projects", title: "Each project's list: its milestones, what is open on it, and every part of the brain it belongs to" },
      { key: "people", href: "/people", label: "people", title: "Everyone you work with: their card, this week's calls with the prep beside each, and what is open about them" },
      // 0.115.2: in the header row, not under more, so what the battery made is one press away. 0.116.0: drawn only on a
      // computer with a battery mailbox (window.BV_BATTERY.door), so a brain without one gets no entry to an empty page
      { key: "battery", href: "/battery", label: "battery", title: "Your two agents working together: whose turn it is, what they made, newest first, and everything they wrote each other" },
    ] },
    { group: "the brain", items: [
      { key: "chat", href: "/chat", label: "chat", title: "Talk to the brain's agents, and see every session running on this machine" },
      { key: "reader", href: "/reader", label: "reader", title: "Your documents: what you were reading, what waits for your review, and any document read as a page" },
      { key: "files", href: "/files", label: "files", title: "Every file in the brain in one table, newest first, opened here" },
      { key: "maps", href: "/forge", label: "forge", title: "The Forge: the drawings of how the brain works, picked here and each read, seen live or changed in place" },   // 0.69.0: the entry opens the Forge itself, with the picker inside it (the navigation direction, rule 2); /maps redirects there.   // 0.68.1 named the entry for the Forge again, after a tour found it missing from the bar
    ] },
    { group: "more", fold: true, items: [
      // 0.113.0: everything shared with you and by you, in one place; under more, beside sent to you, so the header row stays one line
      { key: "shared", href: "/shared", label: "shared", title: "Everything shared with you and everything you shared, with whom, each one press from where it lives" },
      // Artifacts opens from More.
      { key: "artifacts", href: "/artifacts", label: "artifacts", title: "Everything built in the brain, the sites and pages, by name: open one in a new tab or look at it here" },
      { key: "mentee", href: "/mentee", label: "programme content", title: "Every piece the mentees see, in programme order, editable in place" },
      { key: "studio", href: "/studio", label: "studio", title: "Make pictures from a brief, star the good ones, and attach one to a task" },
      { key: "preview", href: "/preview", label: "preview", title: "A web page shown at phone, tablet and laptop widths, reloaded when it changes" },
      { key: "home", href: "/home", label: "system", title: "The board of instruments: the lamps for what runs on its own, the flow, the horizon and the chat" },
      { key: "usage", href: "/usage", label: "usage", title: "What used the plan today and this week: the prompts and actions that cost the most, and why each did" },   // 0.84.0
      // 0.122.0: drawn only on a computer with a kit to build brains from (window.BV_STARTER.door)
      { key: "starter", href: "/starter", label: "starter brain", title: "What a brain built for a new person contains and how its pieces work together, read from the files each time" },
      // 0.134.0: the Anatomy's catalogue, every kind of thing the brain holds and its parts, one press from more
      { key: "anatomy", href: "/anatomy", label: "anatomy", title: "Every kind of thing the brain holds, what it is made of, how each part is filled, and the pages that draw it" },
      // 0.144.0: the parts of the brain, top down, each opening its page; drawn only in a brain that keeps its parts as
      // cards (window.BV_PARTS.door)
      { key: "parts", href: "/parts", label: "parts of the brain", title: "The brain's own card, then each area and its parts: what each part is for, what makes it that part, what it takes in and hands on, and the tool that does it today" },
      { key: "share", href: "/share", label: "sharing", title: "One person's copy of the brain as ticks: what goes, what is held back, and which parts of each people card" },   // 0.87.0
      { key: "settings", href: "/settings", label: "settings", title: "What you can change in the viewer: first, whether your answers wait for you to send them, and for how many quiet minutes" },   // 0.92.0
      { key: "manual", href: "/manual", label: "manual", title: "The manual of the brain and the viewer: every page's card and every folder's and module's readme, by chapter, with what you changed on your side" },   // 0.94.0
    ] },
  ];
  // the pages that fold into an entry light that entry
  const NAV_ALIAS = { forge: "maps", live: "maps", glossary: "", work: "threads", thread: "threads", opportunities: "people", survey: "today", part: "parts" };   // part: 0.144.0   // 0.78.0: a survey is opened from Today and Finish goes back there
  // "call" is drawn while a call on today's calendar is on (from ten minutes before its start to its end), or, since
  // 0.70.0, all day for a call that only a prep dated today names; it opens that call's page; read once per page load from GET /api/calls
  let LIVE_CALL = null;
  async function liveCall() {
    try {
      const j = await (await fetch("/api/calls")).json();
      const now = Date.now();
      const e = (j.events || []).find(ev => ev.call && Date.parse(ev.start) - 10 * 60000 <= now && now <= Date.parse(ev.end));
      if (!e) {
        // 0.70.0 (rule 4): a call only its prep knows about is live for the whole of its day
        const po = (j.prepCalls || []).find(c => (c.preps || []).length);
        return po ? { title: `${po.title} (not on the calendar)`, href: `/call?prep=${encodeURIComponent(po.preps[0].path)}` } : null;
      }
      const prep = (e.preps || [])[0];
      return { title: e.title, href: prep ? `/call?prep=${encodeURIComponent(prep.path)}` : `/call?date=${encodeURIComponent(String(e.start).slice(0, 10))}&start=${encodeURIComponent(e.start)}` };
    } catch (err) { return null; }
  }
  // ---- what's new (0.91.0, 2026-10-22) ----
  // The first entry of the header's more fold, on every page: the viewer's own what's-new page in the Reader. While the
  // running version is not the one last marked seen (Seen on Today's Changed since you last looked band), a small dot
  // sits on the word more and beside the link. It lives in the fold, not the row, because the row is full at 1440 to
  // 1560 px and a link there pushed the header to two rows. serve.py injects {version, seen, path} as
  // window.BV_WHATSNEW; with no such page in this brain, no link. At phone width the menu press carries the dot too.
  const wnState = () => window.BV_WHATSNEW || null;
  const wnUnseen = () => { const w = wnState(); return !!(w && w.path && w.version && w.version !== w.seen); };
  const WN_DOT = `<i class="wndot" aria-label="not seen yet"></i>`;
  function whatsNewLink() {
    const w = wnState(); if (!w || !w.path) return "";
    const unseen = wnUnseen();
    const title = unseen ? `The viewer is now ${w.version}: what changed, newest first. The dot goes once you press Seen on Today.`
      : "What changed in the viewer, newest first, in plain words";
    return `<a class="whatsnew" href="/reader?path=${encodeURIComponent(w.path)}" title="${esc(title)}">what's new${unseen ? WN_DOT : ""}</a>`;
  }
  function whatsNewSeen(version) {
    // the dots go in place: the page list is not drawn again, so its counts and its open fold stay as they are
    const w = wnState(); if (w) w.seen = version || w.version;
    const unseen = wnUnseen();
    if (!unseen) {
      document.querySelectorAll("nav.panels .wndot").forEach(d => d.remove());
      document.querySelectorAll("nav.panels a.whatsnew").forEach(a => { a.title = "What changed in the viewer, newest first, in plain words"; });
    }
    const bar = document.querySelector("header.bar"); if (bar) bar.classList.toggle("wn-unseen", unseen);
  }
  function navStyle() {
    if (document.getElementById("bv-navmore-css")) return;
    const st = document.createElement("style"); st.id = "bv-navmore-css";
    st.textContent = `nav.panels details.navmore { display: inline-block; position: relative; }
      nav.panels details.navmore > summary { list-style: none; cursor: pointer; }
      nav.panels details.navmore > summary::-webkit-details-marker { display: none; }
      nav.panels details.navmore > summary::after { content: " \\25BE"; font-size: .8em; }
      nav.panels details.navmore[open] > .navdrop { position: absolute; right: 0; top: 100%; z-index: 60; display: flex; flex-direction: column;
        gap: 2px; min-width: 170px; padding: 6px; background: var(--surface); border: 1px solid var(--rule); border-radius: var(--radius); box-shadow: var(--frame); }
      nav.panels details.navmore .navdrop a { white-space: nowrap; }`;
    document.head.appendChild(st);
  }
  function nav(page) {
    const el = document.querySelector("nav.panels"); if (!el) return null;
    page = page || el.dataset.page || "";
    const lit = page in NAV_ALIAS ? NAV_ALIAS[page] : page;
    let groups = NAV;
    if (mode().propose) {   // a team copy has no chat: its home stays the dashboard, and no chat link is drawn
      groups = [{ group: "", items: [{ key: "mentee", href: "/", label: "programme content", title: "Every piece the mentees see, in programme order" }] }]
        .concat(NAV.map(g => Object.assign({}, g, { items: g.items.filter(i => i.key !== "home" && i.key !== "mentee" && i.key !== "chat" && i.key !== "share" && i.key !== "shared")   // 0.87.0: a copy shares nothing of its own
          .map(i => i.key === "today" ? Object.assign({}, i, { href: "/today", title: "What reaches you from the brain's owner, and what you owe: answer it here" }) : i) })));   // 0.88.0: Today is back in a copy, at /today
    }
    // 0.105.0: sent to you is drawn only in a brain where something can be sent (an exchange, a team copy, its requests).
    // It sits in the your day row, with its count, while something sent is not opened, as call sits there while a call is
    // on; otherwise it is the first entry under more, because one more word in the row takes the header to two rows from
    // about 1610 px down, and at 1536 px (a 1920 screen at 125%) the row was one line. Where it is drawn is read once, as
    // the page is served (window.BV_SENT {door, unopened}), so it never moves while a page is open; only its count does.
    {
      const S0 = window.BV_SENT, door = S0 && typeof S0 === "object" ? !!S0.door : S0 !== false;
      const inRow = door && !!(S0 && typeof S0 === "object" && S0.unopened > 0);
      const sentItem = NAV[0].items.find(i => i.key === "sent");
      const B0 = window.BV_BATTERY, battery = !!(B0 && B0.door);   // 0.116.0: battery only where a mailbox exists
      const T0 = window.BV_STARTER, starter = !!(T0 && T0.door);   // 0.122.0: starter brain only where a kit exists
      const P0 = window.BV_PARTS, parts = !!(P0 && P0.door);         // 0.144.0: parts of the brain only where the brain keeps them
      groups = groups.map(g => {
        let items = g.items.filter(i => (i.key !== "sent" || (inRow && !g.fold)) && (i.key !== "battery" || battery || i.key === lit)
                                        && (i.key !== "starter" || starter || i.key === lit) && (i.key !== "search" || searchPage() || i.key === lit)
                                        && (i.key !== "parts" || parts));
        if (g.fold && door && !inRow && sentItem) items = [sentItem].concat(items);
        return Object.assign({}, g, { items });
      });
    }
    navStyle();
    const link = i => `<a href="${esc(i.live && LIVE_CALL ? LIVE_CALL.href : i.href)}"${i.key === lit ? ' class="on"' : ""}${i.live ? ' data-livecall="1"' : ""} title="${esc(i.live && LIVE_CALL ? `${i.title}: ${LIVE_CALL.title}` : i.title)}">${esc(i.label)}</a>`;
    el.innerHTML = groups.map(g => Object.assign({}, g, { items: g.items.filter(i => !i.live || LIVE_CALL || i.key === lit) })).filter(g => g.items.length).map(g =>
        g.fold
          // 0.91.0: the fold opens on what's new, and while it is unseen the word more carries the dot
          ? `<span class="navgroup"><details class="navmore"><summary class="${g.items.some(i => i.key === lit) ? "on" : ""}" title="${esc((wnState() && wnState().path ? ["what's new"] : []).concat(g.items.map(i => i.label)).join(", "))}">${esc(g.group)}${wnUnseen() ? WN_DOT : ""}</summary><span class="navdrop">${whatsNewLink()}${g.items.map(link).join("")}</span></details></span>`
          : `<span class="navgroup" data-group="${esc(g.group)}">` + g.items.map(link).join("") + `</span>`).join("");   // 0.75.0 (Q-0040, layout A): no group labels; the thin rule between groups is the grouping
    { const bar = document.querySelector("header.bar"); if (bar) bar.classList.toggle("wn-unseen", wnUnseen()); }
    if (LIVE_CALL === null && !nav.asked) { nav.asked = true; liveCall().then(c => { if (c) { LIVE_CALL = c; nav(page); paintNavCounts(BADGES); } }); }
    if (!nav.wired) { nav.wired = true; document.addEventListener("click", e => { const m = el.querySelector("details.navmore[open]"); if (m && !m.contains(e.target)) m.open = false; }); }
    el.dataset.page = page;
    mountBack();   // one step back inside the app, left of the title (T-0061)
    mountDay();    // 0.75.0 (Q-0040): the full day beside the title, on every page
    mountSearch(); // find any brain file by name or by text, from any page (T-0158)
    mountFold();   // 0.90.0 (T-0340): at phone width the header is one line, the rest behind the menu press
    // the read drawer takes a drag on its left edge, like the Reader's rail (T-0060); one width for every page
    drawerWire(document.querySelector("aside.drawer"));
    // the "?" button (2026-09-21, the home redesign). Help should be one press away and say what is going on on
    // the page. It opens a panel that says, in plain words, what THIS page
    // is and what its parts are, read from help.json; the glossary is one press further in, from inside the panel.
    // Before this it opened the glossary straight away, which answered a word and never the page.
    const bar = document.querySelector("header.bar");
    if (bar && page !== "glossary" && !bar.querySelector("button.help")) {
      const b = document.createElement("button");
      b.type = "button"; b.className = "btn help"; b.textContent = "?";
      b.title = "what this page is, and what each part of it does";
      b.onclick = () => helpOpen();
      // 0.128.10 (the measuring of 0.128.9: at 1000 px "?" took a line of its own): it is the menu's last press, so it
      // wraps with the menu, never alone below it
      const nv = bar.querySelector("nav.panels");
      if (nv) nv.appendChild(b); else bar.appendChild(b);
    }
    // 0.143.1: the live feed is one press away on every
    // page, just before "?". On Today the feed is the page's own column, and on a narrower window this press opens it
    // there (the page sets BV.feedOwnPress); on any other page it opens in a panel at the right, and a press on a row puts
    // that thing in Today's Main focus and goes there. A team copy has no feed of the owner's, so no press.
    const teamCopy = ["propose", "shared"].includes((window.BV_MODE || {}).mode);
    if (bar && page !== "glossary" && !teamCopy && !bar.querySelector("button.feedbtn")) {
      const f = document.createElement("button");
      f.type = "button"; f.className = "btn feedbtn"; f.textContent = "live feed";
      f.title = "what Claude is doing and what came back to what you sent, as it happens";
      f.setAttribute("aria-expanded", "false");
      f.onclick = () => feedPanelToggle(f);
      const nv = bar.querySelector("nav.panels"), help = bar.querySelector("button.help");
      if (help && help.parentNode) help.parentNode.insertBefore(f, help); else if (nv) nv.appendChild(f); else bar.appendChild(f);
    }
    return el;
  }

  // ---- the live feed's panel on every page but Today (0.143.1, brain-viewer T-0542) ----
  // live-feed.js draws the feed; it is read here only when the press is first used. A press on a row writes Today's
  // Main focus (POST /api/today/main-focus) and goes to Today, where that thing is drawn with its presses.
  let FEEDP = null;
  function feedScript() {
    if (window.BV && BV.liveFeed) return Promise.resolve();
    return new Promise((ok, no) => { const sc = document.createElement("script"); sc.src = "/static/live-feed.js"; sc.onload = ok; sc.onerror = no; document.head.appendChild(sc); });
  }
  function feedPanelPlace() {
    const bar = document.querySelector("header.bar");
    if (FEEDP && bar) FEEDP.style.top = Math.round(bar.getBoundingClientRect().bottom + 8) + "px";
  }
  async function feedPanelToggle(btn) {
    if (typeof BV.feedOwnPress === "function") { BV.feedOwnPress(); return; }
    if (FEEDP) {
      FEEDP.hidden = !FEEDP.hidden; feedPanelPlace();
      if (btn) btn.setAttribute("aria-expanded", String(!FEEDP.hidden));
      return;
    }
    FEEDP = document.createElement("aside");
    FEEDP.className = "feedpanel"; FEEDP.setAttribute("aria-label", "live feed");
    document.body.appendChild(FEEDP); feedPanelPlace();
    if (btn) btn.setAttribute("aria-expanded", "true");
    try { await feedScript(); } catch (e) { FEEDP.textContent = "The live feed could not be loaded."; return; }
    BV.liveFeed.mount(FEEDP, { onPick: async row => {
      if (!row || !row.target) return;
      try { await fetch("/api/today/main-focus", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ key: row.target }) }); }
      catch (e) { /* Today shows the latest instead */ }
      location.href = "/today";
    } });
  }
  if (typeof document !== "undefined") {
    window.addEventListener("resize", feedPanelPlace);
    document.addEventListener("keydown", e => { if (e.key === "Escape" && FEEDP && !FEEDP.hidden) { FEEDP.hidden = true; const b = document.querySelector("button.feedbtn"); if (b) b.setAttribute("aria-expanded", "false"); } });
    document.addEventListener("pointerdown", e => {
      if (!FEEDP || FEEDP.hidden || FEEDP.contains(e.target) || (e.target.closest && e.target.closest("button.feedbtn, aside.drawer"))) return;
      FEEDP.hidden = true; const b = document.querySelector("button.feedbtn"); if (b) b.setAttribute("aria-expanded", "false");
    });
  }

  // ---- the header at phone width (0.90.0, brain-viewer T-0340) ----
  // At 375 px the sticky header stood about 250 px tall on every page, a third of a phone screen, so a page's own
  // content started below the fold. Below 600 px it is one line now: back, the sun, the page's name and a menu press;
  // the press unfolds everything else the header holds (the day, the search, the page's own controls, the menu, "?")
  // under that line, and a press outside the header, Escape or a second press folds it again. Above 600 px nothing
  // changes: the press and its line break are not drawn (viewer-tokens.css, the phone-width header).
  function mountFold() {
    const bar = document.querySelector("header.bar"); if (!bar || bar.querySelector(":scope > .barfold")) return null;
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn barfold"; b.setAttribute("aria-expanded", "false");
    b.title = "the rest of the header: the day, the search, this page's controls and the menu";
    b.innerHTML = `<span class="bfi" aria-hidden="true">≡</span> menu`;
    const brk = document.createElement("span"); brk.className = "barbreak"; brk.setAttribute("aria-hidden", "true");
    const h = bar.querySelector(":scope > h1");
    if (h) { h.insertAdjacentElement("afterend", b); b.insertAdjacentElement("afterend", brk); } else { bar.append(b, brk); }
    const set = open => {
      bar.classList.toggle("unfolded", open);
      b.setAttribute("aria-expanded", open ? "true" : "false");
      b.innerHTML = open ? `<span class="bfi" aria-hidden="true">×</span> close` : `<span class="bfi" aria-hidden="true">≡</span> menu`;
      window.dispatchEvent(new Event("resize"));     // what sits under the header (the quest log) re-reads its bottom edge
    };
    b.addEventListener("click", e => { e.preventDefault(); set(!bar.classList.contains("unfolded")); });
    document.addEventListener("click", e => { if (bar.classList.contains("unfolded") && !bar.contains(e.target)) set(false); });
    document.addEventListener("keydown", e => { if (e.key === "Escape" && bar.classList.contains("unfolded")) set(false); });
    return b;
  }

  // ---- the day in the header (0.75.0, viewer Q-0040, layout A) ----
  // One row, filled from the left: back, the sun, the title, the full day, the search box, the entries, the "?". The day
  // is computed from the date, never written, and never cut: it does not shrink, and it turns over at midnight.
  const dayText = () => new Date().toLocaleDateString(undefined, { weekday: "long", month: "long", day: "numeric" });
  function mountDay() {
    const bar = document.querySelector("header.bar"); if (!bar) return null;
    let d = bar.querySelector("span.day");
    if (!d) {
      d = document.createElement("span"); d.className = "day";
      const h = bar.querySelector("h1");
      if (h) h.insertAdjacentElement("afterend", d); else bar.appendChild(d);
      setInterval(() => { const t = dayText(); if (d.textContent !== t) d.textContent = t; }, 60000);
    }
    d.textContent = dayText();
    return d;
  }

  // ---- the "?" panel: what this page is, in plain words (2026-09-21) ----
  // One entry per route in skills/brain-viewer/help.json, served at GET /api/help. A page adds nothing and declares
  // nothing: the panel finds its own route. Since 0.94.0 the panel ends with one press to this page's card in the
  // manual (/manual?at=<route>), the whole book behind the card, and then the glossary. A page that wants to add to it sets BV.help.extra to a function returning
  // {title, rows:[{name, line}]} -- which is how the home board names the tiles it is carrying -- and, since 0.148.1, an
  // optional what(words) that gives the card's first paragraph as the page is drawn now.
  const HELP = { data: null, el: null, extra: null };
  async function helpLoad() {
    if (HELP.data) return HELP.data;
    try { HELP.data = await (await fetch("/api/help")).json(); }
    catch (e) { HELP.data = { pages: {}, error: e.message }; }
    return HELP.data;
  }
  const helpEntry = (route) => ((HELP.data || {}).pages || {})[route || location.pathname] || null;
  function helpClose() { if (HELP.el) { HELP.el.remove(); HELP.el = null; } }
  async function helpOpen() {
    if (HELP.el) return helpClose();
    const d = await helpLoad(), e = helpEntry(), page = (document.querySelector("nav.panels") || { dataset: {} }).dataset.page || "";
    const extra = typeof HELP.extra === "function" ? HELP.extra() : null;
    const rows = list => `<ul class="hp">${list.map(r => `<li><b>${esc(r.name)}</b> ${esc(r.line)}</li>`).join("")}</ul>`;
    const el = document.createElement("aside");
    el.className = "card helppanel";
    // 0.94.0: one press from the card to this page's card in the manual, in the card's top row so a long card never hides it
    // 0.148.1: the page's extra may also give what(words): the card's first paragraph as the page is drawn now (the parts
    // tree with its buckets), the help file's words passed in; with none the help file's words stand
    const what = e && extra && typeof extra.what === "function" ? (extra.what(e.what) || e.what) : e && e.what;
    el.innerHTML = `<div class="hh"><b>${esc(document.title || "this page")}</b><a class="hm" href="/manual?at=${encodeURIComponent(location.pathname)}">its chapter in the manual</a><button class="btn" type="button" data-hx>close</button></div>`
      + (e ? `<p class="hw">${esc(what)}</p>` + ((e.parts || []).length ? rows(e.parts) : "")
           : `<p class="hw">${esc(d.error ? "the help file could not be read: " + d.error : "No entry written for this page yet.")}</p>`)
      + (extra && extra.rows && extra.rows.length ? `<p class="kicker">${esc(extra.title || "on this page")}</p>` + rows(extra.rows) : "")
      // 0.110.0: the Anatomy drawn on the page itself, its pieces outlined where they sit (anatomy.js, read on the first press)
      + `<p><button class="btn primary hpieces" type="button">show its pieces on the page</button></p>`
      + `<a class="hg" href="#">every word this app uses, with a definition</a>`;
    el.querySelector("[data-hx]").onclick = helpClose;
    el.querySelector(".hpieces").onclick = () => {
      helpClose();
      if (window.BVAnatomy) return window.BVAnatomy.open();
      const s = document.createElement("script"); s.src = "/static/anatomy.js";
      s.onload = () => window.BVAnatomy && window.BVAnatomy.open();
      document.head.appendChild(s);
    };
    el.querySelector(".hg").onclick = ev => { ev.preventDefault(); helpClose(); openGlossary(null, page); };
    document.body.appendChild(el); HELP.el = el;
    helpBack(el);
    return el;
  }
  // 0.128.4 (the page charter's principle 10, every page carries its back): when the page has a back, a file at
  // brain-viewer-holon/page-backs/<page>.md, the card gains one line under its top row that opens it in the side panel.
  // The page is named by its address (/replies -> replies, / -> today), then by its menu entry; each is asked for with
  // GET /api/mtime, which answers 404 quietly for a page with no back, and such a page shows nothing new.
  const BACK_DIR = "brain-viewer-holon/page-backs/";
  async function helpBack(el) {
    const route = location.pathname.replace(/^\/+|\/+$/g, "") || "today";
    // 0.128.7: the back is named by the page's FILE, which the server says as it serves the page (window.BV_PAGEFILE):
    // /mentee is mentee-dashboard.html, so its back was never found by the address (the measuring pass, 11/17); the
    // address and the menu entry follow, for a server older than that line
    const file = String(window.BV_PAGEFILE || "").replace(/\.html?$/i, "");
    for (const name of [...new Set([file, route, pageId()])].filter(n => /^[a-z0-9-]+$/.test(n || ""))) {
      const path = BACK_DIR + name + ".md";
      let ok = false;
      try { ok = (await fetch("/api/mtime?path=" + encodeURIComponent(path), { cache: "no-store" })).ok; } catch (e) { return; }
      if (!ok) continue;
      if (!el.isConnected || el.querySelector(".hb")) return;
      const p = document.createElement("p");
      p.className = "hb";
      p.innerHTML = `<a href="#" title="who this page is for, its one main action, its parts and the decisions behind it, and a review by someone who did not build it">What this page is for</a>`;
      p.querySelector("a").onclick = ev => { ev.preventDefault(); helpClose(); drawerOpen(path); };
      const top = el.querySelector(".hh");
      if (top) top.insertAdjacentElement("afterend", p); else el.prepend(p);
      return;
    }
  }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && HELP.el && !typing(e)) helpClose(); });

  // ---- the glossary (2026-09-09, the straight line step 2, ledger T-0040) ----
  // Words should carry their definitions behind them: vocabulary hyperlinked through a hover, so a reader does not
  // have to hold every term in mind. One source
  // (the `glossary` key of skills/brain-viewer/help.json since 2026-10-16, served by serve.py; the markdown seed in the
  // viewer's holon is a tombstone), read once per page here, and every page asks for a scan after it renders. A term is wrapped ONCE PER BLOCK so a page does not turn into underline soup, and never
  // inside code, a link, an input, a badge or a summary, so nothing that was clickable stops being clickable.
  const GL = { ready: null, terms: [], keys: [], groups: [], byNeedle: new Map(), byAnchor: new Map(), byName: new Map(), re: null, available: false };
  // The explicit marker (2026-09-24, T-0196): {{back}} or {{Where it stands}} written by an agent that MEANS the term.
  // It renders as the plain words, underlined, for ANY term or alias -- including the everyday words that are off the
  // auto list, which is the point: a word like back is underlined only where someone said it is the term.
  const GL_MARK = /\{\{([^{}\n]{2,48})\}\}/g;
  // 0.89.0: an item's own words and the pick's why line are never underlined (the owner, on "review" read as a proposal)
  const GL_SKIP = "code,pre,kbd,a,button,input,textarea,select,option,summary,label,svg,script,style,.gl,.badge,.tag,.id,.filelink,.navcount,[data-open],[data-person],[data-wikilink],[contenteditable],.no-gloss,.tc .t,.item .t,.qt,.pickwhy,.reply,.routelink,.fsres,.call .title";   // 0.100.0: the search list is its own words, never a definition; 0.143.9: a call's title is the calendar's words
  const GL_BLOCK = "p,li,td,th,h2,h3,h4,h5,h6,blockquote,figcaption,dd,dt,.t,.qt,.desc,.m,.msg,.note,.empty,div,section,article";
  const reEsc = s => String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  function glLoad() {
    if (GL.ready) return GL.ready;
    GL.ready = (async () => {
      try {
        const r = await fetch("/api/glossary"); const j = r.ok ? await r.json() : null;
        if (!j) return GL;
        GL.available = !!j.available; GL.note = j.note || ""; GL.file = j.file;
        GL.terms = j.terms || []; GL.keys = j.keys || []; GL.groups = j.groups || [];
        const needles = [];
        for (const t of GL.terms) {
          GL.byAnchor.set(t.anchor, t);
          for (const n of [t.term].concat(t.aliases || [])) { const k = String(n).toLowerCase().trim(); if (k && !GL.byName.has(k)) GL.byName.set(k, t); }
          if (!t.hover) continue;
          // only the aliases the server calls real second names are matched in prose (`needles`); `a card` is not one
          for (const n of [t.term].concat(t.needles || t.aliases || [])) {
            const k = String(n).toLowerCase().trim();
            if (k.length < 3) continue;
            if (!GL.byNeedle.has(k)) { GL.byNeedle.set(k, t); needles.push(k); }
          }
        }
        needles.sort((a, b) => b.length - a.length);   // longest first: "primary current" wins over "current"
        if (needles.length) GL.re = new RegExp("\\b(" + needles.map(reEsc).join("|") + ")\\b", "gi");
      } catch (e) { /* no glossary, no underlines: every page still works */ }
      return GL;
    })();
    return GL.ready;
  }

  let glCardEl = null, glHideTimer = null;
  function glCard() {
    if (glCardEl) return glCardEl;
    glCardEl = document.createElement("div"); glCardEl.className = "gl-card"; glCardEl.hidden = true;
    document.body.appendChild(glCardEl);
    glCardEl.addEventListener("mouseenter", () => clearTimeout(glHideTimer));
    glCardEl.addEventListener("mouseleave", glHideSoon);
    return glCardEl;
  }
  const glHideSoon = () => { clearTimeout(glHideTimer); glHideTimer = setTimeout(() => { if (glCardEl) glCardEl.hidden = true; }, 160); };
  function glShow(el) {
    const t = GL.byAnchor.get(el.dataset.gl); if (!t) return;
    clearTimeout(glHideTimer);
    const navEl = document.querySelector("nav.panels"), page = navEl ? (navEl.dataset.page || "") : "";
    const c = glCard();
    c.innerHTML = `<div class="gh"><b>${esc(t.term)}</b>${(t.aliases || []).length ? `<span class="meta">also: ${esc(t.aliases.join(", "))}</span>` : ""}<span class="meta grp">${esc(t.group)}</span></div>
      <p class="gd">${inline(t.definition)}</p>${t.example ? `<p class="gx"><span class="kicker">example</span> ${inline(t.example)}</p>` : ""}
      <a class="gmore" href="/manual#term-${esc(t.anchor)}">more</a>`;   // 0.96.0: the words are a chapter of the manual
    c.querySelector(".gmore").onclick = e => { e.preventDefault(); openGlossary(t.anchor, page); };
    c.hidden = false;
    const r = el.getBoundingClientRect(), w = c.offsetWidth, h = c.offsetHeight;
    let x = Math.min(Math.max(8, r.left), window.innerWidth - w - 8);
    let y = r.bottom + 8; if (y + h > window.innerHeight - 8) y = Math.max(8, r.top - h - 8);
    c.style.left = x + "px"; c.style.top = y + "px";
  }
  function openGlossary(anchor, page) {
    // 0.96.0 (the clean-up, the owner's yes): the glossary page folded into the manual; the small side window now opens the
    // manual at the word, or at the vocabulary chapter when no word is named (page is kept for the callers; the chapter is one)
    const url = "/manual" + (anchor ? "#term-" + anchor : "#ch-the-words-the-viewer-uses");
    const w = window.open(url, "bv-glossary", "width=520,height=820,menubar=no,toolbar=no,location=no");
    if (w) w.focus(); else location.href = url;   // a blocked pop-up must not swallow the click
    return w;
  }
  document.addEventListener("mouseover", e => { const g = e.target.closest && e.target.closest(".gl[data-gl]"); if (g) glShow(g); });
  document.addEventListener("mouseout", e => { if (e.target.closest && e.target.closest(".gl[data-gl]")) glHideSoon(); });
  document.addEventListener("click", e => { const g = e.target.closest && e.target.closest(".gl[data-gl]"); if (g) glShow(g); else if (glCardEl && !e.target.closest(".gl-card")) glCardEl.hidden = true; });
  document.addEventListener("keydown", e => { if (typing(e)) return; if (e.key === "Escape" && glCardEl) glCardEl.hidden = true; });

  let glQueue = new Set(), glFrame = 0;
  function glSpan(t, shown) {
    const s = document.createElement("span");
    s.className = "gl"; s.dataset.gl = t.anchor; s.textContent = shown;
    s.title = t.term + " — " + String(t.definition || "").split(". ")[0];
    return s;
  }
  function glPass(root) {
    if ((!GL.re && !GL.byName.size) || !root || !root.nodeType) return 0;
    const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
      acceptNode(n) {
        if (!n.nodeValue || n.nodeValue.length < 3 || !/[A-Za-z]{2}/.test(n.nodeValue)) return NodeFilter.FILTER_REJECT;
        const p = n.parentElement;
        if (!p || p.closest(GL_SKIP)) return NodeFilter.FILTER_REJECT;
        return NodeFilter.FILTER_ACCEPT;
      }
    });
    const nodes = []; let n;
    while ((n = walker.nextNode())) nodes.push(n);
    const used = new Map(); let wraps = 0;
    for (const node of nodes) {
      if (wraps > 200) break;                       // a cap, so a very long page cannot cost a visible pause
      const block = (node.parentElement.closest(GL_BLOCK) || node.parentElement);
      let seen = used.get(block); if (!seen) used.set(block, seen = new Set());
      const text = node.nodeValue; let frag = null;
      // the auto pass over one run of plain text: first occurrence of a term per block, as it always was
      const auto = (str, into) => {
        let last = 0, m, hit = false;
        if (GL.re) {
          GL.re.lastIndex = 0;
          while ((m = GL.re.exec(str))) {
            const t = GL.byNeedle.get(m[0].toLowerCase());
            if (!t || seen.has(t.anchor)) continue;     // first occurrence per block only
            // 0.128.7 (the words pass): a word inside a file path or a command ("skills/team-brain/export.py") is part of
            // the path, never a term with a definition: a slash, a dot or a dash joined to it on either side skips it
            const pre = str[m.index - 1] || "", post = str[m.index + m[0].length] || "";
            if (/[\/\\_.-]/.test(pre) || /[\/\\_-]/.test(post) || (post === "." && /\w/.test(str[m.index + m[0].length + 1] || ""))) continue;
            seen.add(t.anchor); hit = true;
            into.appendChild(document.createTextNode(str.slice(last, m.index)));
            into.appendChild(glSpan(t, m[0])); last = m.index + m[0].length; wraps++;
          }
        }
        into.appendChild(document.createTextNode(str.slice(last)));
        return hit;
      };
      if (text.includes("{{")) {
        // marked terms first: each {{...}} becomes its words, underlined when they name a term (the braces never show)
        const f = document.createDocumentFragment(); let pos = 0, mm, changed = false;
        GL_MARK.lastIndex = 0;
        while ((mm = GL_MARK.exec(text))) {
          auto(text.slice(pos, mm.index), f);
          const words = mm[1].trim(), t = GL.byName.get(words.toLowerCase());
          if (t) { seen.add(t.anchor); f.appendChild(glSpan(t, words)); wraps++; }
          else f.appendChild(document.createTextNode(words));
          pos = mm.index + mm[0].length; changed = true;
        }
        if (changed) { auto(text.slice(pos), f); frag = f; }
      }
      if (!frag) { const f = document.createDocumentFragment(); if (auto(text, f)) frag = f; }
      if (frag) node.parentNode.replaceChild(frag, node);
    }
    return wraps;
  }
  // Pages call this after they render. Several calls in one frame do one pass (a chat streaming its answer would
  // otherwise scan on every token).
  let glBusy = false;
  async function glFlush(roots) {
    await glLoad();
    if (!GL.re && !GL.byName.size) return;
    glBusy = true;                                  // our own wrapping is a DOM change: the watcher below must ignore it
    try { for (const r of roots) { try { if (r === document.body || (r && r.isConnected && !r.closest(".gl-card,.keyshint"))) glPass(r); } catch (e) {} } }
    finally { setTimeout(() => { glBusy = false; }, 0); }
  }
  function glScan(root) {
    glQueue.add(root || document.body);
    if (glFrame) return;
    glFrame = requestAnimationFrame(() => { glFrame = 0; const roots = glQueue; glQueue = new Set(); glFlush(roots); });
  }
  // Every panel paints itself from JS, several of them repeatedly (a chat streams, a ledger re-renders on every write),
  // so instead of a scan call at each of ~30 render sites the definitions follow the DOM: what gets added gets scanned
  // once the page goes quiet for a moment. The quiet window is what keeps a streaming answer from being scanned per
  // token, and glBusy keeps our own spans from starting the cycle again.
  let glWatchRoots = new Set(), glWatchTimer = null;
  function glWatch() {
    if (!window.MutationObserver || document.querySelector("nav.panels")?.dataset.page === "glossary") return;
    new MutationObserver(muts => {
      if (glBusy) return;
      for (const m of muts) {
        for (const n of m.addedNodes || []) {
          if (n.nodeType === 1 && !(n.classList && n.classList.contains("gl"))) glWatchRoots.add(n);
          else if (n.nodeType === 3 && n.parentElement) glWatchRoots.add(n.parentElement);
        }
      }
      if (!glWatchRoots.size) return;
      clearTimeout(glWatchTimer);
      glWatchTimer = setTimeout(() => { const r = glWatchRoots; glWatchRoots = new Set(); glFlush(r); }, 260);
    }).observe(document.body, { childList: true, subtree: true });
  }

  // The keys that apply on this page, named in the corner (2026-09-09: any hotkey needs a good explanation).
  // Declared in the glossary seed's Keys section; nothing here binds a key.
  // CLOSABLE since 2026-09-17 (ledger T-0138; asked 9/11 and again 9/17: the hint box at the bottom needs a close
  // button too). Closed, it becomes a small "keys" tab in the same corner that puts it back. The choice is remembered
  // per browser under bv.keyshint, and every localStorage touch is wrapped -- a private window costs the memory of the
  // choice and nothing else, and the strip simply starts open there.
  const KEYSHINT_KEY = "bv.keyshint";
  async function keysHint(page) {
    await glLoad();
    page = page || (document.querySelector("nav.panels") || { dataset: {} }).dataset.page || "";
    const mine = GL.keys.filter(k => (k.pages || []).some(p => p === page || p === "every page"));
    if (!mine.length || document.querySelector(".keyshint")) return null;
    const d = document.createElement("div"); d.className = "keyshint";
    // 0.142.0 (the 12/03 look at the call page: the strip read "saves the note you are writing wi…"): a key's words end
    // on a whole word, never a joining one ("saves the note you are writing…"), the whole sentence on hover
    const gist = w => { const s = String(w).split(/[:;,.]/)[0].trim(); if (s.length <= 34) return s;
      const words = s.slice(0, 35).split(" ").slice(0, -1);
      while (words.length > 2 && REF_JOIN.has(words[words.length - 1].toLowerCase())) words.pop();
      return words.join(" ") + "…"; };
    // One spot for open and close (2026-09-24, T-0197; asked 9/18: the x belongs in the same place as the keys
    // button, so opening and closing is easy): the strip ends in a "keys ×" press pinned to its own bottom-right
    // corner, which is the exact box the folded "keys" tab occupies, so the pointer never moves between the two.
    d.innerHTML = `<span class="kitems">` + mine.map(k => `<span title="${esc(k.what)}"><kbd>${esc(k.key)}</kbd> ${esc(gist(k.what))}</span>`).join("")
      + `</span><button type="button" class="keysx" title="hide the keys — the same spot puts them back" aria-label="hide the keys">keys ×</button>`;
    const tab = document.createElement("button");
    tab.type = "button"; tab.className = "keystab"; tab.textContent = "keys";
    tab.title = "show the keys that work on this page";
    const show = on => { d.hidden = !on; tab.hidden = on; lsSet(KEYSHINT_KEY, on ? "on" : "off"); };
    d.querySelector(".keysx").onclick = () => show(false);
    tab.onclick = () => show(true);
    document.body.appendChild(d); document.body.appendChild(tab);
    tab.hidden = true;
    if (lsGet(KEYSHINT_KEY) === "off") { d.hidden = true; tab.hidden = false; }
    return d;
  }

  // ---- nothing that floats covers a press (0.128.7, the measuring pass of 11/17) ----
  // The keys strip at the bottom right and the folded quest tab at the top right float over the page, and on seven pages
  // they sat on a press (Chat's send, the mentee dashboard's Mark reviewed, the effort presses, rows on Today, People,
  // Files, Projects and the Forge). Each is looked at whenever the page moves (a scroll, a resize, a change to the page):
  // while it would cover something to press, it steps out of sight, and it is back as soon as the press has moved from
  // under it. An open quest panel is the person's own doing and is left where it is.
  // 0.128.9 (the second looks, 11/17): the rule covered presses only, so at 1400 px the keys strip lay over the first Up
  // first card's words on Today and a row on People; and the Send circle and the notepad tab were never in it, so at 375 px
  // the Send circle sat on presses on five pages and at 1400 px the notepad tab on People's Candidates fold. Now a float
  // steps aside from words as well as presses, and both are in the rule: the Send circle first looks for a free place
  // higher up the right edge (obPlace) and steps out of sight only when there is none; the notepad's tab, folded, steps
  // out of sight like the keys strip. An open notepad or quest panel is the person's own doing and stays.
  const PRESS_SEL = "a[href], button, input, select, textarea, summary, label, [role=button], [data-open], .filelink, [contenteditable=true]";
  const FLOAT_SEL = ".keyshint, .keystab, aside.quest, aside.notepad";
  // 0.143.1 (T-0542): the live feed's panel on other pages and Today's feed opened over the page are panels the person
  // opened, like the notepad: the floats do not step aside from their words (the Send circle hid while the panel was open)
  const FLOAT_SKIP = ".keyshint, .keystab, aside.quest, aside.notepad, .obfab, .helppanel, .gl-card, .lightbox, .undobar, aside.feedpanel, .feedcol.open";
  // 0.143.2 (brain-viewer T-0541, measured on Today at 1400 by 900 on 12/04): words that are not shown are not words a float
  // covers. A closed fold's words still report boxes in Chromium, so the header's folded more menu (its programme content
  // and studio lying just under the header's right end) hid the Done tab on any page whose header wraps; columnWords below
  // already left a closed fold out, and wordsCross now does too, and anything the browser says is not visible.
  const hiddenWords = pe => {
    const shut = pe.closest("details:not([open])"); if (shut && !pe.closest("summary")) return true;
    try { return !!(pe.checkVisibility && !pe.checkVisibility({ visibilityProperty: true, checkVisibilityCSS: true })); } catch (e) { return false; }
  };
  // whether a point of the page holds a press or words, under whatever floats there
  // 0.136.0 (the 11/25 review of People: on an open card the Send circle lay over the end of a Profile line and the Hours
  // line): words are found by their line boxes against the whole box a float would take, not by the point sampled, so a
  // line that passes between two sample points is still found. An element met at a point has its own words and its
  // inline children's checked (once per measure, `seen`); a block taller than a few paragraphs is left to the smaller
  // ones the other points meet, so one measure never walks a whole page.
  const WORDS_MAX_H = 420, WORDS_MAX_NODES = 240;
  function wordsCross(u, box, seenEls) {
    if (seenEls) { if (seenEls.has(u)) return false; seenEls.add(u); }
    const r0 = u.getBoundingClientRect();
    if (r0.height > WORDS_MAX_H || !meets(r0, box)) return false;
    const tw = document.createTreeWalker(u, NodeFilter.SHOW_TEXT);
    let n, k = 0;
    while ((n = tw.nextNode()) && k++ < WORDS_MAX_NODES) {
      if (!/\S/.test(n.nodeValue || "")) continue;
      const pe = n.parentElement; if (pe && pe.closest(FLOAT_SKIP)) continue;
      if (pe && hiddenWords(pe)) continue;
      const rg = document.createRange(); rg.selectNodeContents(n);
      for (const q of rg.getClientRects()) if (meets(panelLine(q, pe), box)) return true;
    }
    return false;
  }
  // 0.142.0 (the 12/03 look at the call page: with a card open in the side panel the Send circle sat in a paragraph's
  // ragged right margin, over the panel's text, since no line's own box reached it): in the side panel, whose words run
  // to its right edge, a line takes its paragraph's whole width
  const PANEL_BLOCK = "p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, td, th, pre, figcaption";
  function panelLine(q, pe) {
    if (!pe || !pe.closest("aside.drawer")) return q;
    const b = pe.closest(PANEL_BLOCK); if (!b) return q;
    const r = b.getBoundingClientRect();
    return { left: q.left, right: Math.max(q.right, r.right), top: q.top, bottom: q.bottom };
  }
  // the line boxes of the words in a column of the window (the Send press's, read once a placing): every element the
  // column's points meet, top to bottom every 8 px across four points, its own words and its inline children's, those in
  // a closed fold left out (a fold's hidden words still report boxes in Chromium); a block taller than a few paragraphs is
  // left to the smaller ones met inside it
  function columnWords(self, left, right, top, bottom) {
    const out = [], seenEls = new Set(), band = { left, right, top, bottom };
    const H = window.innerHeight;
    for (let y = Math.max(1, top); y <= Math.min(H - 1, bottom); y += 8) for (const fx of [0.03, 0.35, 0.65, 0.97]) {
      const x = left + (right - left) * fx; let seen = 0;
      for (const u of document.elementsFromPoint(x, y)) {
        if (u === document.body || u === document.documentElement) break;
        if ((self && self.contains(u)) || u.closest(FLOAT_SKIP)) continue;
        if (!seenEls.has(u)) {
          seenEls.add(u);
          const r0 = u.getBoundingClientRect();
          if (r0.height <= WORDS_MAX_H && meets(r0, band)) {
            const tw = document.createTreeWalker(u, NodeFilter.SHOW_TEXT);
            let n, k = 0;
            while ((n = tw.nextNode()) && k++ < WORDS_MAX_NODES) {
              if (!/\S/.test(n.nodeValue || "")) continue;
              const pe = n.parentElement; if (!pe || pe.closest(FLOAT_SKIP)) continue;
              const shut = pe.closest("details:not([open])"); if (shut && !pe.closest("summary")) continue;
              const rg = document.createRange(); rg.selectNodeContents(n);
              for (const q0 of rg.getClientRects()) { const q = panelLine(q0, pe); if (meets(q, band)) out.push(q); }
            }
          }
        }
        if (++seen >= 3) break;                    // the page's own boxes under the topmost three hold no words here
      }
    }
    return out;
  }
  function contentAt(x, y, self, box, seenEls) {
    let seen = 0;
    for (const u of document.elementsFromPoint(x, y)) {
      if (u === document.body || u === document.documentElement) break;
      if ((self && self.contains(u)) || u.closest(FLOAT_SKIP)) continue;
      if (u.closest(PRESS_SEL)) return true;
      if (box && wordsCross(u, box, seenEls)) return true;
      for (const n of u.childNodes) {
        if (n.nodeType !== 3 || !/\S/.test(n.nodeValue || "")) continue;
        const rg = document.createRange(); rg.selectNodeContents(n);
        for (const q of rg.getClientRects()) if (x >= q.left - 1 && x <= q.right + 1 && y >= q.top - 1 && y <= q.bottom + 1) return true;
      }
      if (++seen >= 3) break;                      // the page's own boxes under the topmost three hold no words here
    }
    return false;
  }
  // 0.128.10 (the measuring of 0.128.9: at 375 by 667 the Send circle sat on the starter page's "log.py kit" press, a
  // chip the sampled points passed between): a press is found by its box, not by points. The presses showing in the
  // window, less the floats themselves, the header (it is drawn above them) and an open panel, measured once per look.
  const DODGE_SKIP = FLOAT_SKIP + ", header, #drawer";
  // 0.148.1 (brain-viewer T-0557): whether the last measure skipped a press the browser was not laying out, so the
  // placing can look once more when the layout has caught up (floatDodge)
  let pressSkipped = false;
  function pressBoxes() {
    const out = [], H = window.innerHeight, W = window.innerWidth;
    for (const p of document.querySelectorAll(PRESS_SEL)) {
      // 0.147.3: a press the browser is not laying out (in a part of the page scrolled far away, content-visibility: auto,
      // or under something not shown) is not on the screen; measuring it laid it out again, a second and more on every
      // placing once the parts tree had an area opened whole; a press with no box at all is measured as before
      if (p.checkVisibility && !p.checkVisibility({ contentVisibilityAuto: true }) && p.checkVisibility()) { pressSkipped = true; continue; }
      if (p.closest(DODGE_SKIP)) continue;
      const q = p.getBoundingClientRect();
      if (q.width < 2 || q.height < 2 || q.bottom < 0 || q.top > H || q.right < 0 || q.left > W) continue;
      out.push(q);
    }
    return out;
  }
  const meets = (q, r) => q.left < r.right - 2 && q.right > r.left + 2 && q.top < r.bottom - 2 && q.bottom > r.top + 2;
  // whether a box (a float's own, or one it would take) lies over a press (by its box) or words (points every 24 px
  // across, three down)
  function coversContent(el, box, presses) {
    const r = box || el.getBoundingClientRect(); if (!r.width || !r.height) return false;
    if ((presses || pressBoxes()).some(q => meets(q, r))) return true;
    // 0.136.0: each element's words checked once a measure, and five rows from edge to edge, closer than a line of text, so
    // a line that only clips the top or the foot of the box is met (the Education line under the circle on an open card)
    const nx = Math.max(3, Math.ceil(r.width / 24)), seenEls = new Set();
    for (let i = 0; i <= nx; i++) for (const fy of [0.03, 0.27, 0.5, 0.73, 0.97]) {
      const x = r.left + Math.min(r.width - 1, Math.max(1, r.width * i / nx)), y = r.top + r.height * fy;
      if (x < 0 || y < 0 || x > window.innerWidth || y > window.innerHeight) continue;
      if (contentAt(x, y, el, r, seenEls)) return true;
    }
    return false;
  }
  const coversPress = coversContent;               // the 0.128.7 name, kept for what reads it
  let dodgeTimer = 0, dodgeAgain = 0;
  // 0.148.1 (brain-viewer T-0557, the outside review of 0.147.3: after close all on an area opened whole, the keys strip
  // stayed over the last row and its presses until the page was scrolled): right after a big collapse the presses that
  // come into view are still marked as not laid out for a moment, so the measure skipped them, found nothing under the
  // strip, and nothing measured again. When a press was skipped, the placing runs once more two frames later, when the
  // browser has laid them out; that second look never asks for a third.
  function floatDodge(again) {
    if (typeof document === "undefined" || !document.elementsFromPoint) return;
    pressSkipped = false;
    for (const el of document.querySelectorAll(FLOAT_SEL)) {
      const open = (el.matches("aside.quest") && el.dataset.questOpen === "1") || (el.matches("aside.notepad") && el.classList.contains("open"));
      if (el.hidden || open) { el.style.visibility = ""; continue; }
      el.style.visibility = "hidden";              // measured as if it were not there, so it never finds itself
      el.style.visibility = coversContent(el) ? "hidden" : "";
    }
    if (typeof obPlaceSoon === "function") obPlaceSoon();
    if (again !== true && pressSkipped && typeof requestAnimationFrame === "function" && !dodgeAgain) {
      dodgeAgain = requestAnimationFrame(() => requestAnimationFrame(() => { dodgeAgain = 0; floatDodge(true); }));
    }
  }
  const dodgeSoon = () => { clearTimeout(dodgeTimer); dodgeTimer = setTimeout(floatDodge, 150); };
  if (typeof document !== "undefined") {
    document.addEventListener("scroll", dodgeSoon, true);
    window.addEventListener("resize", dodgeSoon);
    const dodgeWatch = () => { if (window.MutationObserver && document.body) new MutationObserver(dodgeSoon).observe(document.body, { childList: true, subtree: true }); dodgeSoon(); };
    if (document.body) dodgeWatch(); else document.addEventListener("DOMContentLoaded", dodgeWatch);
  }

  // one call for a page that just wants the lot: definitions under its text now and as it re-renders, and its keys named
  // in the corner. Every panel calls this once, at the bottom of its script.
  function glMount(page) { glScan(document.body); glWatch(); keysHint(page); return glLoad(); }
  document.addEventListener("DOMContentLoaded", () => {
    const el = document.querySelector("nav.panels");
    if (el && el.dataset.page !== "glossary") glMount(el.dataset.page || "");
  });

  // ---- the filtering rule (2026-09-09, smart filtering) ----
  // Every page opens showing only what is live right now -- waiting on the owner, changed since the last look, running -- and
  // everything else is one click away behind a fold. This is the click: one toggle per page, remembered in that browser.
  const showAllKey = page => "bv.showall." + page;
  function showAll(page) { try { return localStorage.getItem(showAllKey(page)) === "1"; } catch (e) { return false; } }
  function mountShowAll(page, onChange, opts = {}) {
    const bar = document.querySelector("header.bar"); if (!bar) return null;
    let b = bar.querySelector("button.showall");
    if (!b) { b = document.createElement("button"); b.type = "button"; b.className = "btn showall"; bar.insertBefore(b, bar.querySelector("nav.panels")); }
    const paint = () => {
      const on = showAll(page);
      b.classList.toggle("on", on);
      b.textContent = on ? (opts.allLabel || "showing everything") : (opts.liveLabel || "showing what's live");
      b.title = on ? "click to show only what is live: waiting on you, changed, running" : "click to show everything, including what is folded away";
    };
    b.onclick = () => { try { localStorage.setItem(showAllKey(page), showAll(page) ? "0" : "1"); } catch (e) {} paint(); if (onChange) onChange(showAll(page)); };
    paint(); return b;
  }

  // ---- the quest log and the timeline (2026-09-09, the straight line step 2c, ledger T-0058 + T-0059) ----
  // The design: a list of things to test and look through, each linked to its section, kept in a panel at the top
  // right of the screen like a game's quest log; and recently completed work shown as a vertical timeline that
  // expands at the bottom to older items, so the progress of the whole app can be seen, much like acquiring
  // tasks in an RPG.
  // ONE read (GET /api/quests) behind two tabs: the open #test items owned by the owner across every ledger, and the
  // timeline of everything done. Both are the ledgers read back -- nothing here is stored in the brain, and the fold,
  // the tab and how far the timeline is unrolled live in this browser only.
  const Q = { data: null, ready: null, el: null, older: 0 };
  const qGet = (k, d) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
  const qSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const QUEST_PAGE = 10;                    // entries visible before "show older", and how many each press adds

  // Where an item points. A TEST item names the page it tests in its own words ("Test projects (/projects)", "press ?
  // on /projects"), so the first /route in the text wins and its → link is the fallback. A DONE item is the other way
  // round: its → link is what it PRODUCED, which is the whole point of the timeline.
  const ROUTE_RE = /(?:^|[\s(\[])(\/[A-Za-z0-9\-_/]*(?:\?[^\s)\]]+)?)/;
  function routeIn(s) {
    const m = ROUTE_RE.exec(String(s || ""));
    if (!m) return null;
    const r = m[1].replace(/[).,;:]+$/, "");
    return r || "/";
  }
  // a route reads as the page it opens, not as a path with a query string trailing off the panel ("/" is home)
  const routeLabel = r => { const p = String(r).split("?")[0].replace(/\/$/, ""); return p === "" ? "home" : p.replace(/^\//, ""); };
  // one raw `→ link` -> something clickable, or null when nothing on this page could open it
  function questTarget(raw) {
    let t = String(raw || "").trim();
    const wl = /^\[\[(.+)\]\]$/.exec(t);
    if (wl) t = wl[1].split("|")[0].trim();
    if (!t) return null;
    if (t.startsWith("/")) return { kind: "route", href: t, label: routeLabel(t) };
    const hash = t.indexOf("#"), path = hash > 0 ? t.slice(0, hash) : t, frag = hash > 0 ? t.slice(hash + 1) : "";
    const leaf = path.split("/").filter(Boolean).pop() || path;
    if (isDoc(path)) return { kind: "doc", href: readerHref(path, frag), label: leaf, path, frag };
    if (isImage(path)) return { kind: "image", path: path, label: leaf };
    if (/\.canvas$/i.test(path)) return { kind: "route", href: forgeHref(path), label: leaf };   // a drawing opens in the Forge (2026-09-09, T-0041)
    if (/\.[a-z0-9]+$/i.test(path) || path.endsWith("/")) return { kind: "doc", href: "", label: leaf, path, frag: "" };   // 0.101.0: a page, a PDF, a folder, as itself
    return null;
  }
  // Where a TEST item points: its own → link when that link is a route, then the first /route in its words, then
  // whatever else it links. The link leads (2026-09-09, T-0070) because the route left the words when the panel began
  // rendering it as a link -- and a sentence can name another page in passing ("on /people open Tam") without that
  // being the page the item tests.
  const questTest = i => (i.links || []).map(questTarget).find(t => t && t.kind === "route")
                      || (routeIn(i.text) ? { kind: "route", href: routeIn(i.text), label: routeLabel(routeIn(i.text)) } : null)
                      || (i.links || []).map(questTarget).find(Boolean) || null;
  const questResult = i => (i.links || []).map(questTarget).find(Boolean) || null;
  // The route an item names is shown as a link beside it, so the "(/projects)" it was parsed out of is noise in the
  // sentence (2026-09-09, T-0070). Dropped from what is DRAWN wherever the quest log renders an item; the ledger line
  // itself is the ledger's business (`tasks.py retext` is how those were rewritten).
  const questText = (text, linked) => linked ? String(text || "").replace(/\s*\(\/[^)]*\)/, "") : String(text || "");
  // A test item that names several moves in one sentence reads as a wall (2026-09-10: the instructions were overwhelming).
  // Its semicolons already mark the moves, so the panel renders them as numbered steps -- the words on the ledger are
  // untouched, this is only how they are drawn (2026-09-10, T-0077).
  function stepsHTML(text) {
    const parts = String(text || "").split(";").map(x => x.trim()).filter(Boolean);
    if (parts.length < 2) return `<div class="qt">${esc(text || "")}</div>`;
    return `<ol class="qsteps">${parts.map(x => `<li>${esc(x)}</li>`).join("")}</ol>`;
  }
  function questAnchor(t, extra) {
    if (!t) return "";
    if (t.kind === "image") return `<button class="btn go" type="button" data-quest-img="${esc(t.path)}" title="${esc(t.path)}">${esc(t.label)}</button>`;
    // a document result opens beside the page like every other document link (0.53.0); a route is still followed
    if (t.kind === "doc" && t.path) return `<span class="go filelink" data-open="${esc(t.path)}"${t.frag ? ` data-frag="${esc(t.frag)}"` : ""} title="${esc(t.path)} — opens beside the page">${esc(extra || t.label)}</span>`;
    return `<a class="go" href="${esc(t.href)}" title="${esc(t.href)}">${esc(extra || t.label)}</a>`;
  }

  async function questLoad(force) {
    if (Q.ready && !force) return Q.ready;
    Q.ready = (async () => {
      try {
        const r = await fetch("/api/quests"); const j = await r.json();
        Q.data = r.ok ? j : { error: j.error || String(r.status), tests: [], done: [] };
      } catch (e) { Q.data = { error: e.message, tests: [], done: [] }; }
      return Q.data;
    })();
    return Q.ready;
  }

  // ---- the timeline: vertical, newest at the top, grouped by the day the item was closed ----
  // Every entry links to what it produced. `shown` is how far it is unrolled; the rest is one press away, which is the
  // "expandable on the bottom to show older completed tasks" half.
  function timelineHTML(rows, shown, opts = {}) {
    rows = rows || [];
    if (!rows.length) return `<p class="empty" style="padding:14px">Nothing is closed on the ledgers yet.</p>`;
    const take = rows.slice(0, shown), days = [];
    for (const r of take) {
      const d = r.done || "undated";
      if (!days.length || days[days.length - 1].day !== d) days.push({ day: d, rows: [] });
      days[days.length - 1].rows.push(r);
    }
    const trim = (s, n) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
    const body = days.map(g => `<div class="tl-day"><b>${esc(g.day)}</b><span class="meta">${g.rows.length}</span></div>` + g.rows.map(r => {
      const t = questResult(r);
      const txt = questText(r.text, !!t);
      return `<div class="tl-item"><div class="tl-h"><span class="badge">${esc(r.projectName || r.project)}</span>${t ? questAnchor(t, t.kind === "route" ? t.label : "what it built") : `<span class="meta">no result link</span>`}</div>
        <div class="tl-t" title="${esc(hideLineRefs(txt))}">${ledgerText(trim(txt, 90), r.project)}</div></div>`;
    }).join("")).join("");
    const more = rows.length - take.length;
    return body + (more > 0
      ? `<button class="btn older" type="button" data-quest-older>show older · ${more} more</button>`
      : (rows.length > QUEST_PAGE ? `<button class="btn older" type="button" data-quest-older="reset">that is all ${rows.length} · fold back</button>` : ""));
  }

  // A timeline anywhere on a page (the home's "Recently done" block uses this). It owns its own unrolling.
  function mountTimeline(el, opts = {}) {
    if (!el) return null;
    let shown = opts.shown || QUEST_PAGE;
    const paint = () => {
      const rows = (Q.data && Q.data.done) || [];
      el.innerHTML = (Q.data && Q.data.error) ? `<p class="note">could not read the ledgers: ${esc(Q.data.error)}</p>`
                                              : `<div class="timeline">${timelineHTML(rows, shown, opts)}</div>`;
      if (opts.onPaint) opts.onPaint(Q.data);
    };
    el.addEventListener("click", e => {
      const b = e.target.closest("[data-quest-older]"); if (!b) return;
      shown = b.dataset.questOlder === "reset" ? (opts.shown || QUEST_PAGE) : shown + QUEST_PAGE;
      paint();
    });
    questLoad().then(paint);
    return { paint, refresh: () => questLoad(true).then(paint) };
  }

  // ---- the panel gets out of the drawer's way (2026-09-09, T-0065) ----
  // The panel is fixed to the right edge; so is every panel's read drawer, which used to open underneath it. While a
  // drawer is open the panel DOCKS to that drawer's left edge instead; when what is left over is narrower than the
  // panel needs, it folds to its one-line tab there and unfolds again when the drawer closes. No page has to call
  // this: the panel watches the page's `aside.drawer` and reacts to it being shown or hidden.
  const QUEST_MIN_ROOM = 380;                      // the open panel is 340px + its margins
  function questDock(drawer) {
    const el = Q.el; if (!el) return;
    const r = drawer ? drawer.getBoundingClientRect() : null;
    const open = !!(drawer && !drawer.hidden && r.width > 0);
    Q.drawer = open ? drawer : null;
    if (!open) {
      el.style.right = ""; el.classList.remove("docked", "shy");
      if (Q.folded) { Q.folded = false; if (Q.setOpen) Q.setOpen(qGet("bv.quest.open", "0") === "1", false); }
      return;
    }
    const right = Math.round(Math.max(12, window.innerWidth - r.left + 12));
    el.style.right = right + "px"; el.classList.add("docked");
    const need = (parseFloat(el.style.width) || 340) + 40;   // the panel is resizable (T-0077), so the room it needs is its own width
    if (window.innerWidth - right < Math.max(QUEST_MIN_ROOM, need) && el.dataset.questOpen === "1" && Q.setOpen) { Q.folded = true; Q.setOpen(false, false); }
    // 0.128.1 (T-0494): nothing covers the panel's controls. When even the folded tab has no room left of the panel (a
    // panel dragged nearly to the window's left edge, the Files page's full preview), the tab waits out of sight until the
    // panel closes, rather than sitting on the panel or half off the window
    const tab = el.querySelector(".qtab"), tw = tab ? tab.getBoundingClientRect().width : 0;
    el.classList.toggle("shy", r.left - 24 < Math.max(tw, 90));
  }
  function questWatchDrawer() {
    const d = document.querySelector("aside.drawer"); if (!d) return;
    drawerWire(d);   // 0.128.1: the one wiring, shared with a panel drawerEl makes later; it attaches the dock once
    questDock(d);
  }

  // ---- the panel itself: folded to a one-line tab, top right, on every page ----
  function questMount() {
    if (Q.el || !document.querySelector("nav.panels")) return Q.el;
    // a page for use during a call carries no quest log (0.47.1): its boxes and its fold are nothing to act on mid-call
    if (document.body && document.body.hasAttribute("data-noquest")) return Q.el;
    const page = (document.querySelector("nav.panels") || { dataset: {} }).dataset.page || "";
    const el = document.createElement("aside");
    el.className = "quest no-gloss"; el.id = "questlog"; el.hidden = true;
    el.innerHTML = `<button class="qtab" type="button" data-quest-toggle><span class="sun"></span><span class="n">·</span><span class="w">done</span></button>
      <div class="qbody" hidden>
        <div class="qtabs"><button type="button" data-quest-tab="done">Done <span class="c"></span></button></div>
        <div class="qpane" data-pane="done"></div>
        <p class="status-line qmsg"></p>
        <details class="qtips"><summary>what this is</summary>
          <p><b>Done</b> is the timeline: everything closed across the projects, newest first, each entry linking to what it produced. <i>Show older</i> unrolls the rest, so the whole build reads back in order.</p>
          <p>The <b>stage line</b> on the home page and on a project page is the same ledgers seen the other way round: one dot per step of the build order, filled once a step is closed, with the current one marked. Hover a dot for its name, click it to keep the card open and follow the link to what that step built.</p>
          <p>The tab remembers whether it is open, per browser. <kbd>Esc</kbd> folds it, and it steps aside to the left of a drawer whenever one is open. Drag the corner at its bottom left to resize it; that size is remembered too.</p></details>
      </div>
      <div class="qgrip" data-quest-grip title="drag to resize this panel: left and right for width, up and down for height. The size is remembered in this browser"></div>`;
    document.body.appendChild(el);
    Q.el = el;
    // the panel's size, dragged from the grip at its bottom-left corner and remembered in this browser (T-0077)
    const QW = [260, 760], QH = [180, 900];
    const clamp = (v, [lo, hi]) => Math.max(lo, Math.min(hi, v));
    let qw = clamp(parseInt(qGet("bv.quest.w", "340"), 10) || 340, QW);
    let qh = clamp(parseInt(qGet("bv.quest.h", "0"), 10) || 0, QH);
    function applySize() {
      // the viewport is only a ceiling when the browser actually reports one: a window that has not been laid out yet
      // answers 0 for innerWidth, and clamping to that wrote a negative length the browser threw away
      const vw = window.innerWidth || 0, vh = window.innerHeight || 0;
      const w = vw > 320 ? Math.min(qw, vw - 24) : qw;
      const h = qh ? (vh > 300 ? Math.min(qh, vh - 90) : qh) : 0;
      el.style.width = el.dataset.questOpen === "1" ? Math.round(w) + "px" : "";
      el.querySelector(".qbody").style.maxHeight = h ? Math.round(h) + "px" : "";
    }
    // the drag listens on the window rather than on the grip: the pointer leaves a 16px corner immediately, and a
    // capture that is lost mid-drag would strand the panel at whatever size the last event set
    el.addEventListener("pointerdown", e => {
      if (!e.target.closest("[data-quest-grip]")) return;
      e.preventDefault();
      const x0 = e.clientX, y0 = e.clientY, w0 = qw, h0 = qh || el.querySelector(".qbody").getBoundingClientRect().height;
      const move = ev => { qw = clamp(w0 + (x0 - ev.clientX), QW); qh = clamp(h0 + (ev.clientY - y0), QH); applySize(); };
      const up = () => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up);
        qSet("bv.quest.w", String(Math.round(qw))); qSet("bv.quest.h", String(Math.round(qh))); questDock(Q.drawer);
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    });
    // the bar can wrap to two rows on a narrow window, so the panel is placed under whatever height it actually has
    // 0.128.7: folded, the tab sits in the header's own empty right end when the header leaves room there (its parts fill
    // from the left), so it covers nothing of the page; with no room, under the header as before, where floatDodge keeps
    // it off any press (the measuring pass, 11/17: it sat on page content on seven pages)
    const place = () => {
      const bar = document.querySelector("header.bar"), br = bar ? bar.getBoundingClientRect() : null;
      let top = (br ? br.bottom : 56) + 8;
      if (br && el.dataset.questOpen !== "1") {
        const rowEnd = Math.max(0, ...[...bar.children].concat([...bar.querySelectorAll("nav.panels > *")]).map(k => k.getBoundingClientRect())
          .filter(q => q.width && q.top < br.top + 34).map(q => q.right));
        const tabW = (el.querySelector(".qtab") || el).getBoundingClientRect().width || 110;
        if (window.innerWidth - 12 - rowEnd >= tabW + 16) top = br.top + 8;
      }
      el.style.top = top + "px"; applySize(); questDock(Q.drawer);
    };
    place(); window.addEventListener("resize", place);
    // 0.143.2 (T-0541): placed once, the folded tab kept the top it got for a one-row header (64 px) after the header
    // wrapped to two rows (74 px) and sat on the header's second row; it is placed again whenever the header's size changes
    try { const hb = document.querySelector("header.bar"); if (hb && window.ResizeObserver) new ResizeObserver(() => place()).observe(hb); } catch (e) { /* the resize listener still places it */ }
    Q.setOpen = setOpen;      // questDock folds the panel when a drawer leaves it no room
    questWatchDrawer();

    // the Reader has its own outline on the right of the text and the glossary pop-out is a narrow window: the tab is
    // there, folded, and one press opens it like anywhere else
    const startOpen = (page === "reader" || page === "glossary") ? false : qGet("bv.quest.open", "0") === "1";
    setOpen(startOpen, false);
    setTab(qGet("bv.quest.tab", "test"), false);

    el.addEventListener("click", async e => {
      if (e.target.closest("[data-quest-toggle]")) { setOpen(el.dataset.questOpen !== "1"); return; }
      const tb = e.target.closest("[data-quest-tab]"); if (tb) { setTab(tb.dataset.questTab); return; }
      const ol = e.target.closest("[data-quest-older]"); if (ol) { Q.older = ol.dataset.questOlder === "reset" ? 0 : Q.older + QUEST_PAGE; paintDone(); return; }
      const im = e.target.closest("[data-quest-img]"); if (im) { lightbox(im.dataset.questImg); return; }
      const cb = e.target.closest("input[type=checkbox][data-quest-id]");
      if (cb) {
        e.preventDefault(); cb.disabled = true;
        const msg = el.querySelector(".qmsg"); msg.textContent = "writing to the ledger…";
        const pend = pendingReply(cb);      // words still in the reply box are written before the item closes (T-0077)
        if (pend) { const r = await replyAct(pend.project, pend.id, pend.text, pend.ledger); if (r.ok) pend.form.querySelector("textarea").value = ""; }
        const res = await ledgerAct(cb.dataset.questProject, { action: "done", id: cb.dataset.questId });
        msg.textContent = res.message;
        if (res.ok) { await questLoad(true); paint(); refreshBadges(); }
        else cb.disabled = false;
      }
    });
    el.addEventListener("submit", async e => {
      const f = e.target.closest("form[data-reply]"); if (!f) return;
      e.preventDefault();
      const ta = f.querySelector("textarea"), text = ta.value.trim(); if (!text) return;
      const btn = f.querySelector("button"), msg = el.querySelector(".qmsg");
      btn.disabled = true; ta.disabled = true; msg.textContent = "writing to the ledger…";
      const res = await replyAct(f.dataset.project, f.dataset.reply, text, f.dataset.ledger);
      ta.disabled = false; btn.disabled = false;
      if (res.ok) { ta.value = ""; showNote(f, res.json && res.json.note); await questLoad(true); paint(); }
      msg.textContent = res.message;
    });
    document.addEventListener("keydown", e => { if (typing(e)) return; if (e.key === "Escape" && el.dataset.questOpen === "1") setOpen(false); });
    // hold and bring-back inside the panel, on the panel (T-0108): the page's own wiring never sees these rows
    wireHolds(el, { status: m => { const x = el.querySelector(".qmsg"); if (x) x.textContent = m; },
                    onDone: async () => { await questLoad(true); paint(); } });

    function setOpen(on, remember = true) {
      // NOT `data-open`: every panel opens a file with a delegated `[data-open]` handler, so a state attribute by that
      // name on a panel that sits over the page made every click inside the quest log open a drawer on the path "1"
      // (2026-09-09, T-0065). The handlers were narrowed to `.filelink[data-open]` as well; this is the other half.
      el.dataset.questOpen = on ? "1" : "0";
      el.classList.toggle("open", !!on);
      el.querySelector(".qbody").hidden = !on;
      applySize();
      if (remember) qSet("bv.quest.open", on ? "1" : "0");
      try { place(); } catch (e) { /* not placed yet (the first call comes before it is defined), or placed on the next resize */ }   // 0.128.7: folded in the header, open under it
    }
    function setTab(name, remember = true) {
      name = "done";   // 0.96.0: the To try tab is gone; the timeline is the one pane
      el.querySelectorAll("[data-quest-tab]").forEach(b => b.classList.toggle("on", b.dataset.questTab === name));
      el.querySelectorAll(".qpane").forEach(p => { p.hidden = p.dataset.pane !== name; });
      if (remember) qSet("bv.quest.tab", name);
      if (name === "done") paintDone();
    }
    function paintDone() {
      const rows = (Q.data && Q.data.done) || [];
      // the plain-words page above the timeline (2026-09-10, T-0093): the timeline is one line per thing closed, which is
      // the record; What's new is the same days written to be picked up later.
      el.querySelector('[data-pane="done"]').innerHTML =
        `<p class="qwn"><span class="filelink" data-open="brain-viewer-holon/brain-viewer-whats-new.md" title="what was added, day by day, in plain words: what it is, where it is, what to press · opens beside the page">what's new, in plain words →</span></p>`
        + `<div class="timeline">${timelineHTML(rows, QUEST_PAGE + Q.older)}</div>`;
    }
    function paint() {
      const d = Q.data || { tests: [], done: [] };
      const done = d.done || [];   // 0.96.0: the tests and the held list are no longer drawn here
      // a team copy that carries no test items has no quest to log: the panel stays away entirely (rules 4b, the fold is the rule everywhere else)
      if (mode().propose && !done.length) { el.hidden = true; return; }
      el.hidden = false;
      el.querySelector(".qtab .n").textContent = d.error ? "!" : done.length;
      el.querySelector(".qtab .w").textContent = d.error ? "quest log" : "done";
      el.querySelector(".qtab").title = d.error ? "the ledgers could not be read: " + d.error
        : `${done.length} done on the timeline · click to open`;
      el.querySelector('[data-quest-tab="done"] .c').textContent = done.length;
      paintDone();
    }
    Q.paint = paint;
    questLoad().then(paint);
    return el;
  }
  const questRefresh = () => questLoad(true).then(() => { if (Q.paint) Q.paint(); });
  document.addEventListener("DOMContentLoaded", questMount);

  // ---- the notepad (2026-09-10, ideas B15, ledger T-0074) ----
  // A notepad in the bottom left corner with extended capabilities: something that can be brought up to take notes,
  // with pictures as well as text.
  // Folded it is one line at the bottom left of every page, the same shape as the quest log at the top right. Open, it
  // is a box to type in, a picture can be pasted or attached, and Save writes ONE dated markdown file into
  // thoughts/notepad/ with the picture beside it (POST /api/notepad; spec section 4, decision 14). The last few notes
  // are listed under the box, each openable in the Reader and each with its path ready to paste into a chat or onto a
  // ledger, which is what "linkable" means here: the note is a real brain file with a real path.
  //
  // 2026-09-16 (ledger T-0146). Asked 9/15 in this same notepad: notes should be editable and clickable in the recent
  // list. So a note in the recent list is a BUTTON that opens it right here -- its words in the
  // box, its pictures under them, save writing the same file back (PUT /api/notepad; only the body moves, the title,
  // the **Taken:** line and the pictures stay). The note being written is kept aside while a saved one is open, so
  // opening an old note never costs the new one.
  const N = { el: null, pics: [], notes: null, editing: null, note: null, draft: "" };
  function notepadMount() {
    if (N.el || !document.querySelector("nav.panels")) return N.el;
    const page = (document.querySelector("nav.panels") || { dataset: {} }).dataset.page || "";
    const el = document.createElement("aside");
    el.className = "notepad no-gloss"; el.id = "notepad";
    el.innerHTML = `<button class="ntab" type="button" data-note-toggle><span class="pen"></span><span class="w">notepad</span></button>
      <div class="nbody" hidden>
        <button class="nx" type="button" data-note-close title="close the notepad" aria-label="close the notepad">×</button>
        <div class="nhead" hidden></div>
        <textarea class="ntext" rows="5" placeholder="a note, as you thought of it · paste a picture straight in"></textarea>
        <div class="npics"></div>
        <div class="nrow"><button class="btn" type="button" data-note-pick>picture</button>
          <button class="btn" type="button" data-note-anyfile title="add a file, kept with this page, to what you send next">${CLIP_SVG}file</button>
          <input type="file" accept="image/*" multiple hidden data-note-file>
          <span class="spacer"></span><button class="btn primary" type="button" data-note-save>save</button></div>
        <p class="status-line nmsg"></p>
        <div class="nrecent"></div>
      </div>`;
    document.body.appendChild(el);
    N.el = el;
    const ta = el.querySelector(".ntext"), msg = el.querySelector(".nmsg");
    const setOpen = (on, remember = true) => {
      el.dataset.noteOpen = on ? "1" : "0";
      el.classList.toggle("open", !!on);
      el.querySelector(".nbody").hidden = !on;
      if (remember) qSet("bv.note.open", on ? "1" : "0");
      if (on) { ta.focus(); loadNotes(); }
    };
    // a draft survives a page move: it lives in this browser until it is saved (nothing half-typed reaches the brain)
    try { ta.value = qGet("bv.note.draft", "") || ""; } catch (e) {}
    ta.addEventListener("input", () => { if (!N.editing) qSet("bv.note.draft", ta.value); });
    setOpen(qGet("bv.note.open", "0") === "1", false);

    function paintPics() {
      // an open note shows the pictures it already carries, with no × on them: an edit moves the words and nothing else
      const own = (N.editing && N.note && N.note.pictures) || null;
      el.querySelector(".npics").innerHTML = (own || N.pics).map(p => own
        ? `<span class="npic"><img src="/api/image?path=${encodeURIComponent(p)}" alt="" title="${esc(p)} — it stays with this note"></span>`
        : `<span class="npic"><img src="/api/image?path=${encodeURIComponent(p)}" alt=""><button class="btn" type="button" data-note-drop="${esc(p)}" title="leave this picture out of the note (the file stays in the brain)">×</button></span>`).join("");
    }
    // the box says which note it is holding: a new one, or one already written that save will rewrite
    function paintMode() {
      const head = el.querySelector(".nhead"), pick = el.querySelector("[data-note-pick]"), save = el.querySelector("[data-note-save]");
      if (N.editing && N.note) {
        head.hidden = false;
        head.innerHTML = `<span class="w">editing</span> <strong title="${esc(N.editing)}">${esc(N.note.title)}</strong>`
          + `<span class="meta">${esc((N.note.taken || "").slice(0, 16))}</span>`
          + `<button class="btn" type="button" data-note-new title="leave this note as it is and go back to writing a new one">new note</button>`;
        save.textContent = "save changes";
        pick.hidden = true;
        ta.placeholder = "this note, as you want it to read now";
      } else {
        head.hidden = true; head.innerHTML = "";
        save.textContent = "save";
        pick.hidden = false;
        ta.placeholder = "a note, as you thought of it · paste a picture straight in";
      }
    }
    // pressing a note in the recent list opens it HERE, in the box, with its words in it (T-0146)
    async function openNote(path) {
      if (!path) return;
      msg.textContent = "opening the note…";
      try {
        const r = await fetch("/api/note?path=" + encodeURIComponent(path));
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { msg.textContent = "could not open it: " + (j.error || r.status); return; }
        if (!N.editing) N.draft = ta.value;      // the half-written new note is kept until this one is closed
        N.editing = j.path; N.note = j; N.pics = [];
        ta.value = j.body || "";
        paintPics(); paintMode(); loadNotes();
        setOpen(true);
        ta.focus();
        msg.innerHTML = `editing <a href="${readerHref(j.path)}">${esc(j.path)}</a> · save writes this same file`;
      } catch (err) { msg.textContent = "could not open it: " + err.message; }
    }
    // back to a blank note, with whatever was half-written before the old one was opened
    function newNote() {
      N.editing = null; N.note = null; N.pics = [];
      ta.value = N.draft || ""; N.draft = "";
      qSet("bv.note.draft", ta.value);
      paintPics(); paintMode(); loadNotes();
      msg.textContent = "";
      ta.focus();
    }
    async function loadNotes() {
      try { const r = await fetch("/api/notes?limit=5"); N.notes = r.ok ? await r.json() : null; } catch (e) { N.notes = null; }
      const rows = (N.notes && N.notes.notes) || [];
      el.querySelector(".nrecent").innerHTML = !rows.length
        ? `<p class="empty" style="padding:8px 2px;text-align:left">No notes yet. What you write here is kept in <code>${esc((N.notes && N.notes.folder) || "thoughts/notepad")}</code>, one file per note.</p>`
        : `<div class="nlist"><span class="kicker">recent notes</span>${rows.map(n => `<div class="nitem"${n.path === N.editing ? ' data-note-current="1"' : ""}>
            <button class="nopen" type="button" data-note-load="${esc(n.path)}" title="${esc(n.path)} — open it here to read it and change it">${esc(n.title)}</button>
            <span class="meta">${esc((n.taken || n.mtime || "").slice(0, 16).replace("T", " "))}</span>
            <button class="btn" type="button" data-note-cite="${esc(n.path)}" title="put this note's path where you are typing, so a message or a ledger item can point at it">cite</button>
          </div>`).join("")}</div>`;
    }
    async function attach(file) {
      if (!file) return;
      if (!/^image\//.test(file.type || "")) { msg.textContent = "only a picture can be added to a note"; return; }
      msg.textContent = `keeping ${file.name || "the picture"}…`;
      try {
        const data = await new Promise((res, rej) => { const fr = new FileReader(); fr.onload = () => res(String(fr.result).split(",")[1]); fr.onerror = () => rej(new Error("could not read the file")); fr.readAsDataURL(file); });
        const r = await fetch("/api/paste", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ name: file.name || "pasted.png", type: file.type, data, kind: "note" }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { msg.textContent = "the picture was not kept: " + (j.error || r.status); return; }
        N.pics.push(j.path); paintPics();
        msg.textContent = `${j.path} · it goes with this note`;
      } catch (err) { msg.textContent = "could not add the picture: " + err.message; }
    }
    async function save() {
      const text = ta.value.trim();
      if (!text && !N.pics.length) { msg.textContent = "nothing to save yet"; return; }
      const btn = el.querySelector("[data-note-save]"); btn.disabled = true;
      if (N.editing) {
        // the same file, rewritten: the server keeps the title line, the **Taken:** line and the pictures (T-0146)
        msg.textContent = "saving the note…";
        try {
          const r = await fetch("/api/notepad", { method: "PUT", headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ path: N.editing, text }) });
          const j = await r.json().catch(() => ({}));
          if (!r.ok) { msg.textContent = "refused: " + (j.error || r.status); }
          else {
            msg.innerHTML = `saved · <a href="${readerHref(j.path)}">${esc(j.path)}</a> · ${j.bytes} bytes`;
            loadNotes();
          }
        } catch (err) { msg.textContent = "could not save the note: " + err.message; }
        btn.disabled = false;
        return;
      }
      msg.textContent = "writing the note…";
      try {
        const r = await fetch("/api/notepad", { method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ text, pictures: N.pics, page }) });
        const j = await r.json().catch(() => ({}));
        if (!r.ok) { msg.textContent = "refused: " + (j.error || r.status); }
        else if (j.proposed) { msg.textContent = proposedText(j); ta.value = ""; qSet("bv.note.draft", ""); N.pics = []; paintPics(); }
        else {
          ta.value = ""; qSet("bv.note.draft", ""); N.pics = []; paintPics();
          msg.innerHTML = `saved as <a href="${readerHref(j.path)}">${esc(j.path)}</a>`;
          loadNotes();
        }
      } catch (err) { msg.textContent = "could not write the note: " + err.message; }
      btn.disabled = false;
    }
    // "cite": the note's path goes wherever the owner is typing (a chat message, a reply box, a ledger form), so the
    // thing being written can point at the note. Nothing is auto-inserted anywhere.
    function cite(path) {
      const box = document.querySelector("#box") || document.querySelector("form.add input[name=text]") || ta;
      if (box === ta) { navigator.clipboard && navigator.clipboard.writeText(path); msg.textContent = `${path} · copied`; return; }
      box.value = (box.value ? box.value.replace(/\s*$/, "") + " " : "") + path;
      box.focus(); msg.textContent = `${path} · put where you are typing`;
    }

    el.addEventListener("click", e => {
      if (e.target.closest("[data-note-toggle]")) { setOpen(el.dataset.noteOpen !== "1"); return; }
      if (e.target.closest("[data-note-close]")) { setOpen(false); return; }   // the x in the corner, the same close as the tab
      if (e.target.closest("[data-note-pick]")) { el.querySelector("[data-note-file]").click(); return; }
      if (e.target.closest("[data-note-anyfile]")) { dropPick(); return; }      // 0.103.0 (T-0403)
      if (e.target.closest("[data-note-save]")) { save(); return; }
      const d = e.target.closest("[data-note-drop]"); if (d) { N.pics = N.pics.filter(p => p !== d.dataset.noteDrop); paintPics(); return; }
      // data-note-LOAD, never data-note-open: the strip's own fold state is data-note-open on the root, so that name
      // in a button would make every click in the notepad resolve to the root and ask for the note at path "1"
      const o = e.target.closest("[data-note-load]"); if (o) { openNote(o.dataset.noteLoad); return; }
      if (e.target.closest("[data-note-new]")) { newNote(); return; }
      const c = e.target.closest("[data-note-cite]"); if (c) { cite(c.dataset.noteCite); return; }
    });
    el.querySelector("[data-note-file]").addEventListener("change", e => { for (const f of e.target.files || []) attach(f); e.target.value = ""; });
    ta.addEventListener("paste", e => {
      const items = [...((e.clipboardData && e.clipboardData.items) || [])].filter(i => i.kind === "file" && /^image\//.test(i.type || ""));
      if (!items.length) return;
      e.preventDefault();
      for (const i of items) attach(i.getAsFile());
    });
    // a file dropped onto the notepad (the box or anywhere in the open panel) lands exactly as a paste does: POST
    // /api/paste with kind "note", the same dated name in thoughts/notepad/, the same picture going with the note
    // (2026-09-24, T-0249). Only the picture kinds the folder's .contract.json allows are sent; anything else gets one
    // plain line and nothing is written. Several files dropped at once go up one after another, in the order dropped.
    const body = el.querySelector(".nbody");
    const DROP_OK = /\.(png|jpe?g|gif|webp)$/i, DROP_TYPES = /^image\/(png|jpeg|gif|webp)$/i;
    const hasFiles = e => [...((e.dataTransfer && e.dataTransfer.types) || [])].includes("Files");
    let depth = 0;
    const dropOff = () => { depth = 0; body.classList.remove("dropping"); };
    body.addEventListener("dragenter", e => { if (!hasFiles(e)) return; e.preventDefault(); depth++; body.classList.add("dropping"); });
    body.addEventListener("dragover", e => { if (!hasFiles(e)) return; e.preventDefault(); e.dataTransfer.dropEffect = "copy"; });
    body.addEventListener("dragleave", e => { if (!hasFiles(e)) return; if (--depth <= 0) dropOff(); });
    body.addEventListener("drop", async e => {
      if (!hasFiles(e)) return;
      e.preventDefault(); dropOff();
      const files = [...((e.dataTransfer && e.dataTransfer.files) || [])];
      if (N.editing) { msg.textContent = "a picture goes with a new note; press new note first, then drop it"; return; }
      const refused = [];
      for (const f of files) {
        if (!(DROP_OK.test(f.name || "") || DROP_TYPES.test(f.type || ""))) { refused.push(f.name || "that file"); continue; }
        await attach(f);
      }
      // 0.103.0 (T-0403): what is not a picture goes to the drop panel, kept with this page, instead of being turned away
      if (refused.length) dropOffer(files.filter(f => refused.includes(f.name || "that file")));
    });
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); save(); } });
    N.open = openNote;
    paintMode();
    document.addEventListener("keydown", e => { if (typing(e)) return; if (e.key === "Escape" && el.dataset.noteOpen === "1" && document.activeElement !== ta) setOpen(false); });
    return el;
  }
  document.addEventListener("DOMContentLoaded", notepadMount);
  // BV.notepad.open(path): open a note in the box from anywhere on the page (the Reader's "edit it in the notepad")
  function notepadOpen(path) { notepadMount(); return N.open ? N.open(path) : null; }

  // ---- the stage line (2026-09-09, ledger T-0064) ----
  // The ask was an actual line on screen showing what stage the build is at out of how many, not another list. One
  // horizontal line, one dot per step, read from GET /api/stages -- which is the `Straight-line` milestone on the
  // ledgers ordered by the "Step N." token in each task's own words, so the picture cannot drift from the ledger
  // (rules 1: derived, never drawn). A done dot is filled, the first open dot is the current one and wears its name in
  // the caption, and hovering, focusing or clicking a dot names the step; a done dot also carries the link its close
  // pointed at, which is the same `→ link` the timeline reads. One component, two mounts (the home, a project page).
  const S = { data: null, ready: null };
  async function stageLoad(force) {
    if (S.ready && !force) return S.ready;
    S.ready = (async () => {
      try { const r = await fetch("/api/stages"); const j = await r.json(); S.data = r.ok ? j : { error: j.error || String(r.status), steps: [] }; }
      catch (e) { S.data = { error: e.message, steps: [] }; }
      return S.data;
    })();
    return S.ready;
  }
  function stageHTML(d, opts = {}) {
    if (!d) return "";
    if (d.error) return `<p class="note">could not read the build order: ${esc(d.error)}</p>`;
    const steps = d.steps || []; if (!steps.length) return "";
    const cur = steps.find(s => s.stage === "current") || null;
    const dots = steps.map(s => {
      const t = s.stage === "done" ? questResult(s) : null;
      const when = s.stage === "done" ? "done " + esc(s.done || "") : s.stage === "current" ? "this is where the build is now" : "not started";
      return `<li class="sdot ${s.stage}"><button type="button" data-stage="${esc(s.id)}" title="step ${esc(s.step)} · ${esc(s.short)}"><i></i></button><span class="sn">${esc(s.step)}</span>
        <div class="spop"><b>Step ${esc(s.step)}</b> ${esc(s.short)}<span class="sm">${when} · ${esc(s.projectName || s.project)}</span>${t ? questAnchor(t, "→ " + t.label) : ""}</div></li>`;
    }).join("");
    const cap = cur ? `Step ${esc(cur.step)} of ${steps.length} · ${esc(cur.short)}` : `All ${steps.length} steps done`;
    return `<div class="stageline"><ol class="sdots">${dots}</ol>
      <p class="scap">${cap}<span class="meta">· ${d.doneCount} done · ${esc(opts.label || d.milestone || "the build order")}</span></p></div>`;
  }
  // A stage line anywhere on a page. It owns its own pinned dot: hover shows a step, a click keeps it open so the
  // result link can be reached with the mouse (touch has no hover, which is the other reason the click exists).
  function mountStageLine(el, opts = {}) {
    if (!el) return null;
    const paint = () => { el.innerHTML = stageHTML(S.data, opts); if (opts.onPaint) opts.onPaint(S.data); };
    const unpin = () => el.querySelectorAll("li.sdot.pinned").forEach(x => x.classList.remove("pinned"));
    const unshy = () => el.querySelectorAll("li.sdot.shy").forEach(x => x.classList.remove("shy"));
    el.addEventListener("click", e => {
      const b = e.target.closest("[data-stage]"); if (!b) return;
      const li = b.closest("li.sdot"), was = li.classList.contains("pinned");
      unpin(); unshy();
      // a second press closes the card (2026-09-10, T-0081). Hover alone opens it, so the dot under the pointer would
      // reopen it at once: `shy` holds the card shut until the pointer leaves the line.
      if (was) li.classList.add("shy"); else li.classList.add("pinned");
    });
    el.addEventListener("mouseleave", unshy);
    document.addEventListener("click", e => { if (!e.target.closest(".stageline")) unpin(); });   // a click anywhere else closes it
    document.addEventListener("keydown", e => { if (typing(e)) return; if (e.key === "Escape") { unpin(); unshy(); } });
    stageLoad().then(paint);
    return { paint, refresh: () => stageLoad(true).then(paint) };
  }

  // ---- the bubbles: a conversation or a session drawn as a circle, its sub-agents attached (2026-09-10, T-0117 + T-0101) ----
  // 2026-09-10: in-progress chats sit in a bubble that a double-click opens to show the chat history and enter the
  // chat, and the agents page needed fuller visuals. Same circle language as the Forge -- a ring band, the glossary's glyph in the core, the name
  // under it -- and deliberately NOT a physics graph: these are laid out newest first and hold still so a name can be read.
  // One renderer, two sizes: the field on /agents and the small row in the home's Running strip.
  // Lines are drawn in one overlay for the whole field, measured off the real boxes after layout, so a wrap never breaks them.
  const BUB_KIND = { conversation: "message", session: "agent", agent: "agent" };
  const bubShort = m => String(m || "").replace(/^claude-/, "");
  const bubPlural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
  function bubWhen(iso) {
    if (!iso) return "";
    const d = new Date(iso); if (isNaN(d)) return String(iso).slice(0, 16).replace("T", " ");
    const t = d.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
    return d.toDateString() === new Date().toDateString() ? t : `${d.toLocaleDateString([], { month: "short", day: "numeric" })} ${t}`;
  }
  // one session (or one of this app's conversations) -> the group the field draws: the bubble, and its sub-agents as kids
  function bubGroup(s, opts = {}) {
    const kind = s.chat ? "conversation" : "session";
    const kids = (s.subagents || []).slice(-(opts.maxKids || 12)).map(a => ({
      id: a.toolUseId || a.agentId || a.description, kind: "agent", live: !!a.running, title: a.description || "(no description)",
      glyph: "agent", meta: [bubShort(a.model), a.type, a.running ? "running" : a.status].filter(Boolean).join(" · "),
      badge: null, sub: a,
    }));
    return {
      id: s.sessionId, kind, session: s.sessionId, chat: s.chat || null, live: !!s.active, title: s.chatTitle || s.title || "(untitled session)",
      glyph: BUB_KIND[kind], badge: s.userTurns || null, project: s.chatProject || null, adopt: s.adopt || null,
      meta: [bubShort(s.model), s.userTurns ? bubPlural(s.userTurns, "turn") : "", kids.length ? bubPlural(kids.length, "sub-agent") : "",
             s.active ? "running" : `last ${bubWhen(s.lastActive)}`].filter(Boolean).join(" · "),
      kids,
    };
  }
  // a conversation the index knows about but this machine has no transcript for (or a turn running with no session row yet)
  function bubChatGroup(c) {
    return { id: c.session_id || c.id, kind: "conversation", session: c.session_id || null, chat: c.id, live: !!c.running,
             title: c.title || "(untitled)", glyph: "message", badge: c.turns || null, project: c.project, adopt: null,
             meta: [bubShort(c.model), c.turns ? bubPlural(c.turns, "turn") : "", c.running ? "a turn is running" : `last ${bubWhen(c.last || c.created)}`].filter(Boolean).join(" · "),
             kids: [] };
  }
  function bubDisc(b, cls) {
    return `<button class="disc ${cls}" type="button" title="${esc(b.title)} — double-click for its history; drag onto another bubble to hand this reply over">
      <span class="gl">${glyph(b.glyph || "dot")}</span>${b.badge ? `<span class="n">${esc(String(b.badge))}</span>` : ""}</button>`;
  }
  function bubHTML(b, opts) {
    const acts = [];
    if (b.chat && !opts.hideEnter) acts.push(`<button class="btn tiny" type="button" data-enter="${esc(b.chat)}" title="open this conversation in the chat and keep talking to it">enter</button>`);
    if (!b.chat && b.session && opts.adopt) acts.push(b.adopt && b.adopt.ok
      ? `<button class="btn tiny" type="button" data-adopt="${esc(b.session)}" title="take this Claude Code session into the chat: the next turn resumes the same session">open in chat</button>`
      : `<button class="btn tiny" type="button" data-why="${esc((b.adopt && b.adopt.reason) || "")}" title="why this cannot be opened yet">why not</button>`);
    return `<div class="bub ${b.kind}${b.live ? " live" : ""}" data-bub="${esc(b.id)}"${b.session ? ` data-session="${esc(b.session)}"` : ""}${b.chat ? ` data-chat="${esc(b.chat)}"` : ""} tabindex="0">
      ${bubDisc(b, b.kids ? "big" : "kid")}
      <div class="cap"><b>${esc(b.title)}</b><span class="m">${esc(b.meta || "")}</span></div>
      ${acts.length ? `<div class="acts">${acts.join("")}</div>` : ""}</div>`;
  }
  function bubKidHTML(k) {
    return `<div class="bub agent${k.live ? " live" : ""}" data-bub="${esc(k.id)}" data-sub="${esc(k.id)}" tabindex="0">
      ${bubDisc(k, "kid")}<div class="cap"><b>${esc(k.title)}</b><span class="m">${esc(k.meta || "")}</span></div></div>`;
  }
  // the lines: spawns (parent -> each sub-agent) and handoffs (one conversation's reply fed to another), measured after layout
  function bubWires(el, groups, handoffs) {
    const svg = el.querySelector("svg.wires"); if (!svg) return;
    const box = el.getBoundingClientRect();
    const W = Math.max(el.scrollWidth, box.width), Hh = Math.max(el.scrollHeight, box.height);
    const at = sel => { const n = el.querySelector(sel); if (!n) return null; const r = n.getBoundingClientRect();
      return { x: r.left - box.left + el.scrollLeft + r.width / 2, y: r.top - box.top + el.scrollTop + r.height / 2, r: r.width / 2 }; };
    const parts = [];
    for (const g of groups) {
      const a = at(`[data-bub="${cssEsc(g.id)}"] > .disc`); if (!a) continue;
      for (const k of g.kids || []) {
        const b = at(`[data-bub="${cssEsc(k.id)}"] > .disc`); if (!b) continue;
        parts.push(`<path class="w spawn" d="M${a.x} ${a.y} C ${(a.x + b.x) / 2} ${a.y}, ${(a.x + b.x) / 2} ${b.y}, ${b.x} ${b.y}"/>`);
      }
    }
    for (const h of handoffs || []) {
      const a = at(`[data-chat="${cssEsc(h.from)}"] > .disc`), b = at(`[data-chat="${cssEsc(h.to)}"] > .disc`);
      if (!a || !b) continue;
      const mx = (a.x + b.x) / 2, my = (a.y + b.y) / 2 - Math.max(26, Math.abs(b.y - a.y) / 3);
      parts.push(`<path class="w hand" d="M${a.x} ${a.y} Q ${mx} ${my}, ${b.x} ${b.y}" marker-end="url(#bubarrow)"/>`);
      parts.push(`<text class="wl" x="${mx}" y="${my - 4}" text-anchor="middle">sent to</text>`);
    }
    svg.setAttribute("viewBox", `0 0 ${Math.round(W)} ${Math.round(Hh)}`);
    svg.setAttribute("width", Math.round(W)); svg.setAttribute("height", Math.round(Hh));
    svg.innerHTML = `<defs><marker id="bubarrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M0 1 L9 5 L0 9 z" fill="var(--accent)"/></marker></defs>${parts.join("")}`;
  }
  const cssEsc = s => String(s ?? "").replace(/["\\]/g, "\\$&");
  // the field itself. opts: {small, adopt, hideEnter, onHistory(b), onEnter(chatId), onAdopt(sessionId), onHandoff(from, to), onWhy(text)}
  function bubPaint(el, groups, handoffs, opts = {}) {
    if (!el) return;
    el.classList.add("bubs"); el.classList.toggle("small", !!opts.small);
    el.innerHTML = `<svg class="wires" aria-hidden="true"></svg>` + (groups.length ? groups.map(g =>
      `<section class="bgrp"${g.chat ? ` data-grpchat="${esc(g.chat)}"` : ""}>${bubHTML(g, opts)}
        ${(g.kids || []).length ? `<div class="kids">${g.kids.map(bubKidHTML).join("")}</div>` : ""}</section>`).join("")
      : `<div class="empty">${esc(opts.emptyText || "nothing to draw here yet")}</div>`);
    if (!el.dataset.wired) { bubWire(el, opts); el.dataset.wired = "1"; }
    el._bubs = { groups, handoffs, opts };
    // measured off the real boxes: once now, and once on the next frame in case a fold or a font has still to settle.
    // A hidden tab never runs a frame callback, so the first call is the one that makes a background tab correct.
    bubWires(el, groups, handoffs || []);
    requestAnimationFrame(() => bubWires(el, groups, handoffs || []));
  }
  function bubFind(el, id) { const st = el._bubs || { groups: [] };
    for (const g of st.groups) { if (String(g.id) === String(id)) return g; for (const k of g.kids || []) if (String(k.id) === String(id)) return k; }
    return null; }
  function bubWire(el, opts) {
    const O = () => (el._bubs || {}).opts || opts || {};
    el.addEventListener("click", e => {
      const en = e.target.closest("[data-enter]"); if (en) { e.stopPropagation(); const f = O().onEnter; if (f) f(en.dataset.enter); return; }
      const ad = e.target.closest("[data-adopt]"); if (ad) { e.stopPropagation(); const f = O().onAdopt; if (f) f(ad.dataset.adopt); return; }
      const wy = e.target.closest("[data-why]"); if (wy) { e.stopPropagation(); const f = O().onWhy; if (f) f(wy.dataset.why); return; }
    });
    el.addEventListener("dblclick", e => {
      const b = e.target.closest(".bub"); if (!b) return;
      const f = O().onHistory; if (f) f(bubFind(el, b.dataset.bub) || { id: b.dataset.bub, session: b.dataset.session, chat: b.dataset.chat });
    });
    el.addEventListener("keydown", e => {
      if (e.key !== "Enter" && e.key !== " ") return;
      const b = e.target.closest(".bub"); if (!b) return;
      e.preventDefault(); const f = O().onHistory; if (f) f(bubFind(el, b.dataset.bub) || { id: b.dataset.bub, session: b.dataset.session, chat: b.dataset.chat });
    });
    // the drawn form of send-to (T-0094): drag from one conversation's bubble onto another agent's bubble
    el.addEventListener("pointerdown", e => {
      const disc = e.target.closest(".disc"); if (!disc || e.button !== 0) return;
      const from = disc.closest(".bub"); if (!from || !O().onHandoff) return;
      const box = el.getBoundingClientRect(); const r = disc.getBoundingClientRect();
      const a = { x: r.left - box.left + el.scrollLeft + r.width / 2, y: r.top - box.top + el.scrollTop + r.height / 2 };
      let dragging = false, over = null;
      const svg = el.querySelector("svg.wires");
      const move = ev => {
        const d = Math.hypot(ev.clientX - (r.left + r.width / 2), ev.clientY - (r.top + r.height / 2));
        if (!dragging && d < 8) return;
        dragging = true; el.classList.add("dragging");
        const x = ev.clientX - box.left + el.scrollLeft, y = ev.clientY - box.top + el.scrollTop;
        const hit = document.elementFromPoint(ev.clientX, ev.clientY);
        const tgt = hit && hit.closest && hit.closest(".bub");
        if (over && over !== tgt) over.classList.remove("target");
        over = tgt && tgt !== from ? tgt : null;
        if (over) over.classList.add("target");
        let g = svg.querySelector("#bubdrag");
        if (!g) { svg.insertAdjacentHTML("beforeend", `<path id="bubdrag" class="w drag"/>`); g = svg.querySelector("#bubdrag"); }
        g.setAttribute("d", `M${a.x} ${a.y} L${x} ${y}`);
      };
      const up = () => {
        window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up);
        el.classList.remove("dragging");
        const g = svg.querySelector("#bubdrag"); if (g) g.remove();
        if (over) over.classList.remove("target");
        if (dragging && over) O().onHandoff(bubFind(el, from.dataset.bub) || { id: from.dataset.bub, session: from.dataset.session, chat: from.dataset.chat },
                                           bubFind(el, over.dataset.bub) || { id: over.dataset.bub, session: over.dataset.session, chat: over.dataset.chat });
      };
      window.addEventListener("pointermove", move); window.addEventListener("pointerup", up);
    });
    window.addEventListener("resize", () => { const st = el._bubs; if (st) bubWires(el, st.groups, st.handoffs || []); });
  }

  // ---- a conversation read back, read-only (2026-09-10, T-0117): the turns, the tool work folded ----
  // The same turns the chat page renders, without a composer: what a double-click on a bubble opens in the drawer.
  function histHTML(d) {
    const turns = (d && d.turns) || [], subs = (d && d.subagents) || [], head = (d && (d.session || d.chat)) || {};
    const tool = t => {
      const sa = t.name === "Agent" && subs.length ? subs.find(x => x.toolUseId === t.id) : null;
      const state = sa ? (sa.running ? "running" : sa.status) : t.done ? (t.error ? "failed" : "done") : "running";
      const cls = /^(done|completed)$/.test(state) ? "done" : /fail|error|not started/.test(state) ? "missing" : "open";
      return `<li><span class="name">${esc(t.name)}</span><span class="sum">${esc(t.summary || "")}</span><span class="badge ${cls}">${esc(state)}</span>
        ${sa && (sa.reportFull || sa.report) ? `<details class="rep"><summary>what it came back with</summary><article class="md">${md(sa.reportFull || sa.report)}</article></details>` : ""}</li>`;
    };
    const body = turns.map(t => t.role === "user"
      ? `<div class="msg user"><div class="bubble"><article class="md">${md(t.text)}</article></div><div class="m">${esc(bubWhen(t.ts))}</div></div>`
      : `<div class="msg bot"><article class="md">${md(t.text || "")}</article>
         ${(t.tools || []).length ? `<details class="work"><summary>worked · ${bubPlural((t.tools || []).length, "tool call")}</summary><ul>${t.tools.map(tool).join("")}</ul></details>` : ""}
         <div class="m">${esc(bubWhen(t.ts))}${t.model ? " · " + esc(bubShort(t.model)) : ""}</div></div>`).join("");
    const bits = [bubShort(head.model), head.userTurns || head.turns ? bubPlural(head.userTurns || head.turns, "turn") : "",
                  head.cwd ? "ran in " + esc(String(head.cwd).split(/[\\/]/).pop()) : "", head.branch ? "branch " + esc(head.branch) : ""].filter(Boolean);
    return `<div class="hist"><div class="m">${bits.join(" · ")}${d && d.note ? " · " + esc(d.note) : ""}</div>
      ${body || `<div class="empty">nothing was said in this one yet</div>`}</div>`;
  }
  async function histLoad(b) {
    const url = b.session ? `/api/session?id=${encodeURIComponent(b.session)}` : `/api/chat?id=${encodeURIComponent(b.chat)}`;
    const r = await fetch(url); const j = await r.json();
    if (!r.ok) throw new Error(j.error || ("the server answered " + r.status));
    return j;
  }

  // ---- send-to: one agent's reply handed to another (2026-09-10, T-0094) ----
  // 2026-09-10: a line drawn from a chat feeds its answer into a higher level agent. The quoted reply
  // plus a note become the next message in the target conversation -- a new one with that agent, or one already going --
  // and the line between the two is recorded on both index rows (POST /api/chat/send carries `from`).
  const ST = { el: null, state: null };
  function sendToText(src, note) {
    const who = src.projectName || (src.project === "main" ? "the main agent" : src.project) || "another agent";
    const quote = String(src.text || "").trim().split("\n").map(l => "> " + l).join("\n");
    return [`This came from another conversation in the app: ${src.title || "an answer"} (${who})${src.turn ? `, answer ${src.turn}` : ""}.`,
            note ? note.trim() : "", "The reply, as it was written:", quote].filter(Boolean).join("\n\n");
  }
  function sendToClose() { if (ST.el) { ST.el.remove(); ST.el = null; ST.state = null; } }
  function sendToOpen(cfg) {
    sendToClose();
    const src = cfg.source || {}, projects = cfg.projects || [], chats = cfg.chats || [], models = cfg.models || [{ id: "opus", label: "opus", ok: true }];
    const st = ST.state = { target: cfg.target || { project: "main" }, model: cfg.model || "opus" };
    const el = ST.el = document.createElement("div");
    el.className = "sendto";
    const targetOptions = [`<option value="main">Main — the central agent</option>`]
      .concat(projects.map(p => `<option value="${esc(p.id)}">${esc(p.name)}</option>`)).join("");
    el.innerHTML = `<div class="scrim"></div><div class="sheet card">
      <div class="sh"><b>Hand this answer to another agent</b><button class="btn" type="button" data-cancel>close</button></div>
      <div class="quote"><article class="md">${md(String(src.text || "").slice(0, 900) + (String(src.text || "").length > 900 ? "\n\n…" : ""))}</article></div>
      <label class="fl"><span class="kicker">to</span><select data-target>${targetOptions}</select></label>
      <label class="fl"><span class="kicker">conversation</span><select data-conv></select></label>
      <label class="fl"><span class="kicker">model</span><span class="models" data-models></span></label>
      <label class="fl col"><span class="kicker">note (optional)</span><textarea rows="2" data-note placeholder="what you want checked or extended"></textarea></label>
      <div class="sh end"><span class="m" data-say></span><button class="btn primary" type="button" data-go>send</button></div></div>`;
    document.body.appendChild(el);
    const sel = el.querySelector("[data-target]"), conv = el.querySelector("[data-conv]");
    const paintModels = () => { el.querySelector("[data-models]").innerHTML = models.map(m =>
      `<button class="btn tiny ${st.model === m.id ? "on" : ""}" type="button" data-m="${esc(m.id)}"${m.ok ? "" : " disabled"} title="${esc(m.ok ? (m.resolves || m.id) : (m.note || "not available"))}">${esc(m.label)}</button>`).join(""); };
    const paintConv = () => {
      const pid = sel.value;
      const rows = chats.filter(c => c.project === pid && c.id !== src.chat);
      conv.innerHTML = `<option value="">a new conversation</option>` + rows.map(c =>
        `<option value="${esc(c.id)}">${esc(c.title || c.id)} — ${esc(bubPlural(c.turns || 0, "turn"))}</option>`).join("");
      if (st.target.chat && rows.some(c => c.id === st.target.chat)) conv.value = st.target.chat;
    };
    if (st.target.chat) { const row = chats.find(c => c.id === st.target.chat); if (row) sel.value = row.project; }
    else if (st.target.project) sel.value = st.target.project;
    paintModels(); paintConv();
    el.addEventListener("click", async e => {
      if (e.target.closest("[data-cancel]") || e.target.closest(".scrim")) return sendToClose();
      const m = e.target.closest("[data-m]"); if (m && !m.disabled) { st.model = m.dataset.m; paintModels(); return; }
      if (!e.target.closest("[data-go]")) return;
      const note = el.querySelector("[data-note]").value;
      const payload = { project: sel.value, chat: conv.value || null, model: st.model,
                        text: sendToText(src, note), from: { chat: src.chat, turn: src.turn || null } };
      el.querySelector("[data-say]").textContent = "handing it over…";
      try { await cfg.onSend(payload); sendToClose(); }
      catch (err) { el.querySelector("[data-say]").textContent = err.message; }
    });
    sel.addEventListener("change", paintConv);
    el.querySelector("[data-note]").focus();
    return el;
  }
  document.addEventListener("keydown", e => { if (e.key === "Escape" && ST.el && !typing(e)) sendToClose(); });

  // ---- the look (2026-09-22, ledger T-0208): the design tokens as a file that can be edited, swapped or imported ----
  // serve.py writes looks/default.css and the member's own look into every page's head as it serves it, ahead of the
  // shared stylesheet, and window.BV_LOOK names which one that was, so the first paint is already in the right look.
  // This is the swap after that: use(name) changes the link in place, with no reload, and keeps the old one until the
  // new one has loaded so nothing flashes unstyled in between. save(name) makes it this member's look on every page.
  const LOOK = { active: window.BV_LOOK || "default" };
  (function lookBase() {
    // a page reached some other way than the server's page route still gets the base tokens, or it has no design at all
    if (document.querySelector("link[data-look-base]")) return;
    const l = document.createElement("link");
    l.rel = "stylesheet"; l.href = "/static/looks/default.css"; l.setAttribute("data-look-base", "");
    const first = document.querySelector('link[rel="stylesheet"]');
    if (first && first.parentNode) first.parentNode.insertBefore(l, first); else document.head.appendChild(l);
  })();
  function lookUse(name) {
    name = String(name || "default");
    const old = document.getElementById("bv-look");
    LOOK.active = name;
    const done = () => { try { document.dispatchEvent(new CustomEvent("bv:look", { detail: { name } })); } catch (e) {} };
    if (name === "default") { if (old) old.remove(); done(); return Promise.resolve(name); }
    return new Promise(res => {
      const l = document.createElement("link");
      l.rel = "stylesheet"; l.href = `/static/looks/${encodeURIComponent(name)}.css?t=${Date.now()}`; l.dataset.look = name;
      const fin = () => { if (old && old !== l) old.remove(); l.id = "bv-look"; done(); res(name); };
      l.onload = fin; l.onerror = fin;
      const base = document.querySelector("link[data-look-base]");
      if (old && old.parentNode) old.parentNode.insertBefore(l, old.nextSibling);
      else if (base && base.parentNode) base.parentNode.insertBefore(l, base.nextSibling);
      else document.head.appendChild(l);
    });
  }
  async function lookPost(body) {
    const r = await fetch("/api/looks", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let j = null; try { j = await r.json(); } catch (e) {}
    if (!r.ok) throw new Error((j && j.error) || ("the server answered " + r.status));
    return j;
  }
  async function lookSave(name) { const j = await lookPost({ active: name }); await lookUse(j.active); return j; }
  async function lookList() { const r = await fetch("/api/looks"); return r.json(); }
  // a .css file picked from disk becomes a look in the folder; activate makes it this member's look straight away
  async function lookImport(file, opts = {}) {
    const css = await file.text();
    const j = await lookPost({ name: opts.name || file.name, css, replace: !!opts.replace, activate: opts.activate !== false });
    if (j.activated && j.activated.ok) await lookUse(j.name);
    return j;
  }
  // the faces the active look declares, read off the page as it stands: {title, display, ui, mono} -> font stacks
  function lookFaces() {
    const cs = getComputedStyle(document.documentElement), out = {};
    for (const k of ["title", "display", "ui", "mono"]) out[k] = cs.getPropertyValue("--font-" + k).trim();
    return out;
  }

  // ---- a note on the words you highlight (0.127.7, the owner's 11/16 ask) ----
  // Words selected in a document, in the Reader or in the side panel, show a small Note press beside them. It opens a box
  // at the passage: the words quoted, a text box, and a note (kept in the notepad, POST /api/notepad, like the Reader's
  // Note) or a question for Claude (filed on a ledger, PUT /api/tasks ask, like the Reader's Ask). Both carry the passage
  // in their link, `<path>#<section>~text=<first five words>[,<last five words>]` (part_marks.py's header has the rule);
  // GET /api/marks gives a document's marks after it paints, and each passage with a note or a question on it wears a soft
  // highlight. A press on one shows what is on it, each ledger item as the task card (BV.card), so a question for the owner
  // carries its answer row. ONE implementation for both places; where they differ is the host's named option `layout`:
  //   "sections"  the Reader: each section is a section.s[data-slug] element, its heading .hd
  //   "headings"  the side panel: one flowing article, a section runs from a heading to the next (its slug is BV.slug of
  //               the heading's words, "-2" for a repeat, as the Reader cuts them)
  // Everything that does not need a real selection takes the passage's words and its section (compose), so it is tested
  // in jsdom; the press only turns a selection into those two.
  // 0.127.9 (the owner's 11/16 note): what he writes on a document stays where he wrote it and waits for Send. A note or
  // a question of his on a section (the Reader's Note and Ask) is drawn as a small block under the section's heading; on a
  // passage, its panel shows the same line (psgLineHTML): what kind it is and for whom, when, the words, and "waits for
  // Send" or "sent 11:54". Until it is sent it has edit and delete; after, a note has remove and a question shows its
  // answer once there is one. A question is filed through POST /api/marks/ask, which keeps it unsent in the viewer's own
  // store until a batch carries it (part_marks.py's header).
  const PSG = { hosts: new Map(), marks: new Map(), press: null, pressing: false, hideT: 0 };
  const PSG_SKIP = ".mctl, .ctl, .askbox, .psgbox, .psgblocks, .psgpress, mark.psg.lost, .tc, form, button, textarea, input, select, script, style, .badge, .idtag, .must";
  const PSG_BLOCK = "p, li, h1, h2, h3, h4, h5, h6, td, th, pre, blockquote, dd, dt, tr, ul, ol, table, section, article, div";
  const PSG_PLACE = "li, p, h1, h2, h3, h4, h5, h6, pre, blockquote, table, dl";
  const PSG_N = 5;                               // words at each end of a long passage
  const psgToks = s => String(s || "").replace(/[A-Z]/g, c => c.toLowerCase()).match(/[a-z0-9]+/g) || [];
  const psgClip = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : t; };
  function psgAnchor(words) {
    const t = psgToks(words); if (!t.length) return null;
    return t.length <= 2 * PSG_N ? { start: t.join("-"), end: "" } : { start: t.slice(0, PSG_N).join("-"), end: t.slice(-PSG_N).join("-") };
  }
  const psgFrag = (section, a) => `${section || "top"}~text=${a.start}${a.end ? "," + a.end : ""}`;
  function psgParse(frag) {
    const m = /^([^~]*)~text=([a-z0-9]+(?:-[a-z0-9]+)*)(?:,([a-z0-9]+(?:-[a-z0-9]+)*))?$/.exec(String(frag || "").trim());
    return m ? { section: m[1] || "top", start: m[2], end: m[3] || "" } : null;
  }
  // BV.passage.host(root, {key, path, layout, say, page}): the document a passage can be taken in; one per key
  function psgHost(root, opts) {
    const h = Object.assign({ key: "reader", layout: "sections", page: pageId() || "" }, opts || {}, { root });
    PSG.hosts.set(h.key, h);
    return h;
  }
  const psgHosts = () => [...PSG.hosts.values()].filter(h => h.root && h.root.isConnected);
  const psgHostOf = n => psgHosts().find(h => h.root.contains(n && n.nodeType === 3 ? n.parentNode : n)) || null;
  const psgSkipped = (h, n) => { const el = n && (n.nodeType === 3 ? n.parentElement : n); return !el || !h.root.contains(el) || !!(el.closest(PSG_SKIP) && h.root.contains(el.closest(PSG_SKIP))); };
  // the document's words in order: each text node with where it starts, each word with its place and its section
  function psgStream(h) {
    const segs = [], tok = [], heads = [], seen = new Map();
    let str = "", lastBlock = null, sec = "top";
    const w = document.createTreeWalker(h.root, NodeFilter.SHOW_ELEMENT | NodeFilter.SHOW_TEXT,
      { acceptNode: n => n.nodeType === 1 && n !== h.root && n.matches(PSG_SKIP) ? NodeFilter.FILTER_REJECT : NodeFilter.FILTER_ACCEPT });
    while (w.nextNode()) {
      const n = w.currentNode;
      if (n.nodeType === 1) {
        if (h.layout === "headings" && /^H[1-6]$/.test(n.tagName)) {
          let sl = slug(n.textContent) || "section";
          if (seen.has(sl)) { const k = seen.get(sl) + 1; seen.set(sl, k); sl += "-" + k; } else seen.set(sl, 1);
          sec = sl; heads.push({ el: n, slug: sl });
        }
        continue;
      }
      if (!n.nodeValue) continue;
      const blk = n.parentElement && n.parentElement.closest(PSG_BLOCK);
      if (blk !== lastBlock && str) str += "\n";
      lastBlock = blk;
      const s = h.layout === "sections" ? ((n.parentElement && n.parentElement.closest("section.s[data-slug]")) || { dataset: {} }).dataset.slug || "top" : sec;
      segs.push({ node: n, start: str.length, end: str.length + n.nodeValue.length, sec: s });
      str += n.nodeValue;
    }
    const low = str.replace(/[A-Z]/g, c => c.toLowerCase()), re = /[a-z0-9]+/g;
    let m, k = 0;
    while ((m = re.exec(low))) {
      while (k < segs.length - 1 && segs[k].end <= m.index) k++;
      tok.push({ t: m[0], a: m.index, b: m.index + m[0].length, sec: segs[k] ? segs[k].sec : "top" });
    }
    return { str, segs, tok, heads };
  }
  // the passage's place by its words: in its own section first, then anywhere; startOnly: the start words alone
  function psgFind(st, a, startOnly) {
    const S = a.start.split("-"), E = a.end && !startOnly ? a.end.split("-") : [];
    const at = (i, ws) => ws.every((x, k) => st.tok[i + k] && st.tok[i + k].t === x);
    let best = null;
    for (let i = 0; i + S.length <= st.tok.length; i++) {
      if (!at(i, S)) continue;
      if (startOnly && st.tok[i].sec !== a.section) continue;
      let j = i + S.length - 1;
      if (E.length) {
        let f = -1;
        for (let q = i + S.length; q < Math.min(st.tok.length, i + S.length + 800); q++) if (at(q, E)) { f = q; break; }
        if (f < 0) continue;
        j = f + E.length - 1;
      }
      const hit = { a: st.tok[i].a, b: st.tok[j].b, sec: st.tok[i].sec };
      if (hit.sec === a.section) return hit;
      if (!best) best = hit;
    }
    return best;
  }
  function psgHead(h, st, section) {
    if (h.layout === "sections") { const s = h.root.querySelector(`section.s[data-slug="${CSS.escape(section)}"]`); return s ? s.querySelector(":scope > .hd") || s : null; }
    const x = st.heads.find(y => y.slug === section); return x ? x.el : null;
  }
  // each text piece covered by a passage is wrapped in <mark class="psg">, overlapping passages share a piece
  function psgWrap(st, pieces) {
    const byNode = new Map();
    for (const p of pieces) for (const g of st.segs) {
      if (g.end <= p.a || g.start >= p.b) continue;
      const s = Math.max(p.a, g.start) - g.start, e = Math.min(p.b, g.end) - g.start;
      if (!byNode.has(g.node)) byNode.set(g.node, []);
      byNode.get(g.node).push({ s, e, g: p.g });
    }
    for (const [node, list] of byNode) {
      const text = node.nodeValue, cuts = [...new Set([0, text.length, ...list.flatMap(x => [x.s, x.e])])].sort((x, y) => x - y);
      const frag = document.createDocumentFragment();
      for (let c = 0; c < cuts.length - 1; c++) {
        const s = cuts[c], e = cuts[c + 1], piece = text.slice(s, e); if (e <= s) continue;
        const on = list.filter(x => x.s <= s && x.e >= e).map(x => x.g);
        if (!on.length || !piece.trim()) { frag.appendChild(document.createTextNode(piece)); continue; }
        frag.appendChild(psgMarkEl(on, piece));
      }
      node.parentNode.replaceChild(frag, node);
    }
  }
  function psgMarkEl(groups, text) {
    const m = document.createElement("mark");
    const cls = new Set(groups.flatMap(g => g.cls));
    m.className = "psg no-gloss" + [...cls].map(c => " " + c).join("");
    m.dataset.pg = groups.map(g => g.n).join(" ");
    m.tabIndex = 0; m.setAttribute("role", "button");
    m.title = groups.some(g => g.rows.some(r => r.kind !== "note")) && groups.some(g => g.rows.some(r => r.kind === "note")) ? "a note and a question are on these words: press to see them"
      : groups.some(g => g.rows.some(r => r.kind === "note")) ? "a note is on these words: press to see it" : "a question is on these words: press to see it";
    if (text != null) m.textContent = text;
    return m;
  }
  const psgCls = rows => [rows.some(r => r.open) ? "open" : "", rows.some(r => r.kind === "note") ? "note" : "",
    !rows.some(r => r.open) && !rows.some(r => r.kind === "note") ? "answered" : ""].filter(Boolean);
  function psgUnpaint(root) {
    for (const m of root.querySelectorAll("mark.psg.lost, .psgblocks")) m.remove();
    const parents = new Set();
    for (const m of root.querySelectorAll("mark.psg")) { parents.add(m.parentNode); m.replaceWith(...m.childNodes); }
    for (const p of parents) if (p && p.normalize) p.normalize();
  }
  // ---- 0.127.9: one line for a note or a question the owner wrote, the same under a section and in a passage's panel ----
  const psgClock = s => { const m = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(String(s || "")); return !m ? "" : m[1] === isoToday() ? m[2] : `${tcDay(m[1])} ${m[2]}`; };
  function psgLineHTML(r) {
    const q = r.kind !== "note", it = r.item || {};
    const said = [q ? "your question for Claude" : "your note for Claude", psgClock(r.at || r.taken),
      r.pending ? "waits for Send" : r.sent ? "sent " + psgClock(r.sent) : "sent",
      q && !r.pending ? (r.open ? "no answer yet" : "answered") : "",
      r.lost ? "its words are no longer in this section" : ""].filter(Boolean).join(" · ");
    const presses = r.pending
      ? `<button type="button" class="btn" data-psgedit title="change the words; it still waits for Send">edit</button><button type="button" class="btn" data-psgdelete title="delete it; it will not be sent">delete</button>`
      : !q ? `<button type="button" class="btn" data-psgremove="${esc(r.note)}" title="take this note off the page; it stays in your notepad">remove</button>` : "";
    const answer = q && !r.open && it.answer ? `<div class="a"><span class="meta">the answer</span> ${esc(it.answer)}</div>` : "";
    return `<li class="psgline" data-psgkey="${esc(r.key)}" data-kind="${q ? "question" : "note"}" data-state="${r.pending ? "waits" : "sent"}">`
      + `<div class="m meta">${esc(said)}</div><div class="t">${esc(r.words || "")}</div>${answer}`
      + (presses ? `<div class="press">${presses}</div>` : "") + `</li>`;
  }
  // the section-level ones, as a block under the section's heading (or at the top when the note names the whole document)
  function psgBlocks(h, rows) {
    const by = new Map(), st = h.layout === "headings" ? psgStream(h) : null;
    for (const r of rows) { const s = r.section || ""; if (!by.has(s)) by.set(s, []); by.get(s).push(r); }
    for (const [sec, list] of by) {
      const el = document.createElement("div");
      el.className = "psgblocks no-gloss"; el.dataset.section = sec;
      el.innerHTML = `<ul class="psglist">${list.map(psgLineHTML).join("")}</ul>`;
      let at = null, box = null;
      if (sec && h.layout === "sections") { box = h.root.querySelector(`section.s[data-slug="${CSS.escape(sec)}"]`); at = box && box.querySelector(":scope > .hd"); }
      else if (sec && st) { const x = st.heads.find(y => y.slug === sec); at = x ? x.el : null; }
      if (at) at.after(el);
      else if (box) { const t = box.querySelector(":scope > .mctl"); if (t) t.after(el); else box.prepend(el); }
      else h.root.prepend(el);
    }
  }
  // BV.passage.paint(host): the marks already read for its document, drawn again (the Reader calls it after each render)
  function psgPaint(h) {
    if (!h || !h.root || !h.root.isConnected) return;
    psgUnpaint(h.root);
    const all = PSG.marks.get(h.path) || [], by = new Map();
    h.rows = new Map(all.filter(r => r.mine).map(r => [r.key, r]));
    const rows = all.filter(r => r.level !== "section");
    for (const r of rows) { if (!by.has(r.frag)) by.set(r.frag, { frag: r.frag, a: { section: r.section || "top", start: r.start, end: r.end || "" }, rows: [] }); by.get(r.frag).rows.push(r); }
    h.groups = [...by.values()];
    const secs = all.filter(r => r.level === "section");
    if (secs.length) psgBlocks(h, secs);
    if (!h.groups.length) return;
    const st = psgStream(h), pieces = [];
    h.groups.forEach((g, n) => {
      g.n = n; g.cls = psgCls(g.rows);
      let hit = psgFind(st, g.a, false); g.state = "found";
      if (!hit && g.a.end) { hit = psgFind(st, g.a, true); g.state = hit ? "start" : "lost"; }
      if (!hit) g.state = "lost";
      if (hit) pieces.push({ a: hit.a, b: hit.b, g });
    });
    psgWrap(st, pieces);
    for (const g of h.groups) {
      if (g.state !== "lost") continue;
      // the words are gone: the mark sits on the section's heading (its word drawn by CSS, so the heading's words stay its own)
      const chip = psgMarkEl([g], null); chip.classList.add("lost");
      chip.dataset.word = g.rows.some(r => r.kind === "note") ? "note" : "question";
      chip.title = "on words no longer in this section: press to see what was on them";
      const hd = psgHead(h, st, g.a.section);
      if (hd) hd.appendChild(chip); else h.root.prepend(chip);
    }
  }
  // BV.passage.at(host, frag): the first mark of that passage (or its heading mark), for a link that lands on it
  function psgAt(h, frag) {
    const g = (h && h.groups || []).find(x => x.frag === frag);
    return g ? h.root.querySelector(`mark.psg[data-pg~="${g.n}"]`) : null;
  }
  // BV.passage.load(host): the document's marks read (GET /api/marks), then drawn on every place that shows it
  async function psgLoad(h) {
    if (!h || !h.path) return [];
    let j = null;
    try { const r = await fetch(`/api/marks?path=${encodeURIComponent(h.path)}`); j = r.ok ? await r.json() : null; } catch (e) { j = null; }
    if (!j) return PSG.marks.get(h.path) || [];
    PSG.marks.set(h.path, j.marks || []);
    for (const x of psgHosts()) if (x.path === h.path) psgPaint(x);
    return j.marks || [];
  }
  function psgClose() { for (const b of document.querySelectorAll(".psgbox")) b.remove(); }
  function psgPlaceBox(h, box, node) {
    psgClose();
    const el = node && (node.nodeType === 3 ? node.parentElement : node);
    let blk = el && el.closest(PSG_PLACE);
    if (blk && !h.root.contains(blk)) blk = null;
    if (blk && blk.closest(".psgbox")) blk = null;
    if (blk && blk.tagName === "LI") blk.appendChild(box);
    else if (blk) blk.after(box);
    else h.root.appendChild(box);
  }
  const psgSay = (h, m) => { if (h.say) { try { h.say(m); } catch (e) {} } const s = document.querySelector(".psgbox .psgsay"); if (s) s.textContent = m; };
  // the section's heading words and the document's title, for the note's About line
  function psgTitles(h, section) {
    const st = h.layout === "headings" ? psgStream(h) : null;
    const hd = h.layout === "sections" ? psgHead(h, null, section) : psgHead(h, st, section);
    const clean = t => String(t || "").replace(/[|\]\[]/g, " ").replace(/\s+/g, " ").trim();
    const sec = hd && /^H[1-6]$/.test(hd.tagName) ? clean(hd.textContent) : "";
    const h1 = h.root.querySelector("h1");
    const doc = clean(h1 ? h1.textContent : "") || String(h.path).split("/").pop();
    return { sec, doc };
  }
  // BV.passage.compose(host, {words, section} or {frag, quote}): the box at the passage, a note or a question on it
  function psgCompose(h, info) {
    let frag = info.frag, quote = info.quote || info.words || "";
    if (!frag) { const a = psgAnchor(info.words); if (!a) return null; frag = psgFrag(info.section, a); }
    const a = psgParse(frag); if (!a) return null;
    const st = psgStream(h), hit = psgFind(st, a, false) || psgFind(st, a, true);
    const at = hit ? (st.segs.find(g => g.start < hit.b && g.end >= hit.b) || {}).node : psgHead(h, st, a.section);
    const box = document.createElement("div");
    box.className = "psgbox no-gloss"; box.dataset.psg = "compose"; box.dataset.frag = frag;
    box.innerHTML = `<blockquote class="psgq">“${esc(psgClip(quote, 160))}”</blockquote>
      <form class="psgform">
        <div class="psgkind" role="radiogroup" aria-label="what to leave on these words">
          <label><input type="radio" name="kind" value="note" checked> note</label>
          <label><input type="radio" name="kind" value="ask"> question for Claude</label>
          <select name="project" hidden aria-label="the project it is filed on"></select>
        </div>
        <textarea name="text" rows="3" required placeholder="your note on these words…" title="Ctrl+Enter saves, Escape closes"></textarea>
        <div class="psgbtns"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-psgclose>cancel</button></div>
      </form><p class="meta psgsay" aria-live="polite"></p>`;
    psgPlaceBox(h, box, at);
    const f = box.querySelector("form"), ta = f.querySelector("textarea"), sel = f.querySelector("select");
    f._psg = { h, frag, quote, section: a.section };
    f.addEventListener("change", async e => {
      if (e.target.name !== "kind") return;
      const ask = f.querySelector("input[name=kind]:checked").value === "ask";
      ta.placeholder = ask ? "your question for Claude…" : "your note on these words…";
      sel.hidden = !ask;
      if (ask && !sel.options.length) {
        const b = await badges(), ps = (b && b.projects) || {}, ids = Object.keys(ps), def = (b && b.defaultProject) || ids[0] || "";
        sel.innerHTML = ids.map(id => `<option value="${esc(id)}"${id === def ? " selected" : ""}>${esc(ps[id].name || id)}</option>`).join("");
      }
    });
    f.addEventListener("submit", e => { e.preventDefault(); psgSave(f); });
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); psgSave(f); } });
    try { ta.focus({ preventScroll: true }); } catch (e) {}
    return box;
  }
  async function psgSave(f) {
    const { h, frag, quote, section } = f._psg, words = String(f.querySelector("textarea[name=text]").value || "").replace(/\r\n/g, "\n").trim();
    if (!words || f.dataset.busy) return;
    const kind = (f.querySelector("input[name=kind]:checked") || {}).value || "note", btn = f.querySelector("button[type=submit]");
    f.dataset.busy = "1"; btn.disabled = true;
    let ok = false, msg = "";
    if (kind === "note") {
      const t = psgTitles(h, section), label = t.sec ? `${t.sec}, in ${t.doc}` : t.doc;
      const text = `${words}\n\n> ${psgClip(quote, 600)}\n\nAbout: [[${h.path}#${frag}|${label}]]`;
      try {
        const r = await fetch("/api/notepad", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text, page: h.page || "" }) });
        const j = await r.json().catch(() => ({}));
        ok = r.ok; msg = !r.ok ? "refused: " + (j.error || r.status) : j.proposed ? proposedText(j) : "The note is kept in your notepad on these words, and waits for Send.";
      } catch (e) { msg = "could not keep the note: " + e.message; }
    } else {
      const project = f.querySelector("select[name=project]").value;
      const text = `${words.replace(/\s*\n\s*/g, " ")} (about the words “${psgClip(quote, 240)}”)`;
      const res = await psgAsk(project, text, `${h.path}#${frag}`, psgTitles(h, section).sec);
      ok = res.ok; msg = res.message;
    }
    delete f.dataset.busy; btn.disabled = false;
    if (!ok) { psgSay(h, msg); return; }
    psgClose(); psgSay(h, msg);
    outboxRefresh();
    await psgLoad(h);
  }
  // BV.passage.ask(project, text, link, section): a question from the owner to Claude written on a document (0.127.9),
  // filed through POST /api/marks/ask so it waits for Send; the Reader's Ask on a section uses it too
  async function psgAsk(project, text, link, section) {
    try {
      const r = await fetch("/api/marks/ask", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ project, text, link, section: section || "" }) });
      const j = await r.json().catch(() => ({}));
      if (j.proposed) return { ok: true, proposed: true, message: proposedText(j), json: j };
      return { ok: r.ok, message: r.ok ? (j.message || "Asked.") : "refused: " + (j.error || r.status), json: j };
    } catch (e) { return { ok: false, message: "could not ask: " + e.message }; }
  }
  // the edit and delete presses on a line (0.127.9): only while it waits for Send; each says in one line what happened
  function psgEditOpen(li) {
    const h = psgHostOf(li), r = h && h.rows && h.rows.get(li.dataset.psgkey); if (!r || li.classList.contains("editing")) return;
    li.classList.add("editing");
    const t = li.querySelector(".t"), p = li.querySelector(".press");
    t.hidden = true; if (p) p.hidden = true;
    const f = document.createElement("form"); f.className = "psgedit";
    f.innerHTML = `<textarea name="text" rows="3" required title="Ctrl+Enter saves, Escape closes"></textarea><div class="psgbtns"><button class="btn primary" type="submit">Save</button><button class="btn" type="button" data-psgeditcancel>cancel</button></div>`;
    t.after(f);
    const ta = f.querySelector("textarea"); ta.value = r.words || "";
    f.addEventListener("submit", e => { e.preventDefault(); psgEditSave(h, li, f); });
    ta.addEventListener("keydown", e => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) { e.preventDefault(); psgEditSave(h, li, f); } });
    try { ta.focus({ preventScroll: true }); } catch (e) {}
  }
  function psgEditClose(li) {
    li.classList.remove("editing");
    const f = li.querySelector("form.psgedit"); if (f) f.remove();
    for (const x of li.querySelectorAll(".t, .press")) x.hidden = false;
  }
  const psgTarget = r => r.kind === "note" ? { note: r.note } : { project: (r.item || {}).project, id: (r.item || {}).id };
  async function psgPost(url, body) {
    try {
      const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const j = await r.json().catch(() => ({}));
      return { ok: r.ok, message: r.ok ? j.message || "Done." : "refused: " + (j.error || r.status) };
    } catch (e) { return { ok: false, message: "could not reach the viewer: " + e.message }; }
  }
  async function psgEditSave(h, li, f) {
    const r = h.rows.get(li.dataset.psgkey), words = String(f.querySelector("textarea").value || "").replace(/\r\n/g, "\n").trim();
    if (!r || !words || f.dataset.busy) return;
    f.dataset.busy = "1";
    const res = await psgPost("/api/marks/edit", Object.assign(psgTarget(r), { text: words }));
    delete f.dataset.busy;
    if (!res.ok) { psgSay(h, res.message); return; }
    psgClose(); await psgLoad(h); psgSay(h, res.message);
  }
  async function psgDelete(h, li, b) {
    const r = h.rows.get(li.dataset.psgkey); if (!r) return;
    b.disabled = true;
    const res = await psgPost("/api/marks/delete", psgTarget(r));
    if (!res.ok) { b.disabled = false; psgSay(h, res.message); return; }
    psgClose(); outboxRefresh(); await psgLoad(h); psgSay(h, res.message);
  }
  // BV.passage.show(host, mark): what is on a marked passage, at the passage
  function psgShow(h, m) {
    const ns = String(m.dataset.pg || "").split(" ").map(Number), gs = (h.groups || []).filter(g => ns.includes(g.n));
    if (!gs.length) return null;
    const quote = gs[0].rows.map(r => r.quote).find(Boolean) || [...h.root.querySelectorAll(`mark.psg[data-pg~="${gs[0].n}"]`)].map(x => x.textContent).join("");
    const rows = gs.flatMap(g => g.rows);
    const item = r => {
      // 0.127.9: what the owner wrote is his line, the same as under a section; anything else on the words is its card
      if (r.mine) return psgLineHTML(Object.assign({}, r, { lost: gs[0].state === "lost" }));
      const it = r.item || {}, mine = it.kind === "question" && r.open && (it.to || OWNER) === OWNER;
      return card(it, { project: it.project, readOnly: !mine });
    };
    const box = document.createElement("div");
    box.className = "psgbox view no-gloss"; box.dataset.psg = "view"; box.dataset.frag = gs[0].frag;
    box.innerHTML = `<blockquote class="psgq">“${esc(psgClip(quote, 160))}”</blockquote>
      <ul class="asks tcs psglist">${rows.map(item).join("")}</ul>
      <div class="psgbtns"><button type="button" class="btn" data-psgadd title="leave another note or question on these words">add another</button><button type="button" class="btn" data-psgclose>close</button></div>
      <p class="meta psgsay" aria-live="polite"></p>`;
    psgPlaceBox(h, box, m);
    box._psg = { h, frag: gs[0].frag, quote };
    card.wire(box, { status: t => psgSay(h, t), after: async () => { const say = box.querySelector(".psgsay"), t = say ? say.textContent : ""; await psgLoad(h); psgClose(); if (t) psgSay(h, t); } });
    return box;
  }
  async function psgRemove(h, note) {
    let r, j;
    try { r = await fetch("/api/marks/remove", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ path: note }) }); j = await r.json().catch(() => ({})); }
    catch (e) { psgSay(h, "could not remove the note: " + e.message); return false; }
    if (!r.ok) { psgSay(h, "refused: " + (j.error || r.status)); return false; }
    psgClose(); await psgLoad(h); psgSay(h, "The note is off these words and stays in your notepad.");
    return true;
  }
  // a selection inside a host's text -> {words, section}: the whole words it touches, and the section it starts in
  function psgFromRange(h, range) {
    const st = psgStream(h); let a = -1, b = -1;
    for (const g of st.segs) {
      let hit = false; try { hit = range.intersectsNode(g.node); } catch (e) { hit = false; }
      if (!hit) continue;
      const s = g.node === range.startContainer ? range.startOffset : 0, e = g.node === range.endContainer ? range.endOffset : g.node.nodeValue.length;
      if (e <= s) continue;
      if (a < 0) a = g.start + s;
      b = g.start + e;
    }
    if (a < 0) return null;
    const ts = st.tok.filter(t => t.b > a && t.a < b); if (!ts.length) return null;
    return { words: st.str.slice(ts[0].a, ts[ts.length - 1].b).replace(/\s+/g, " ").trim(), section: ts[0].sec };
  }
  function psgPressEl() {
    if (PSG.press && PSG.press.isConnected) return PSG.press;
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn psgpress no-gloss"; b.hidden = true; b.textContent = "Note";
    b.title = "leave a note or a question on these words";
    const hold = () => { PSG.pressing = true; setTimeout(() => { PSG.pressing = false; }, 700); };
    b.addEventListener("mousedown", e => { e.preventDefault(); hold(); });   // the selection stays while it is pressed
    b.addEventListener("touchstart", hold, { passive: true });
    b.addEventListener("click", e => {
      e.preventDefault(); e.stopPropagation();
      const p = b._psg; b.hidden = true; if (!p) return;
      const info = psgFromRange(p.h, p.range);
      if (info) psgCompose(p.h, info);
    });
    document.body.appendChild(b);
    PSG.press = b;
    return b;
  }
  function psgPressHide(now) {
    clearTimeout(PSG.hideT);
    const go = () => { if (PSG.pressing) return; if (PSG.press) PSG.press.hidden = true; };
    if (now) go(); else PSG.hideT = setTimeout(go, 250);   // a touch on the press clears the selection first: the press waits for it
  }
  function psgSelCheck() {
    const sel = window.getSelection ? window.getSelection() : null;
    if (!sel || !sel.rangeCount || sel.isCollapsed || !String(sel).trim()) { psgPressHide(); return; }
    const range = sel.getRangeAt(0), h = psgHostOf(range.commonAncestorContainer);
    if (!h || psgSkipped(h, range.startContainer) || psgSkipped(h, range.endContainer) || !psgToks(String(sel)).length) { psgPressHide(true); return; }
    clearTimeout(PSG.hideT);
    const b = psgPressEl();
    let r = null; try { r = typeof range.getBoundingClientRect === "function" ? range.getBoundingClientRect() : null; } catch (e) { r = null; }
    const coarse = !!(window.matchMedia && window.matchMedia("(pointer: coarse)").matches);
    const vw = window.innerWidth || 800;
    let x = 8, y = 8;
    if (r && (r.width || r.height)) {
      x = Math.min(vw - 74, Math.max(8, r.right - 28));
      y = coarse || r.top < 60 ? r.bottom + 10 : r.top - 34;   // on a touch screen below the words, clear of the phone's own menu
    }
    b.style.left = x + "px"; b.style.top = y + "px"; b.hidden = false;
    b._psg = { h, range: range.cloneRange() };
  }
  let psgSelT = 0;
  const psgSelLater = () => { clearTimeout(psgSelT); psgSelT = setTimeout(psgSelCheck, 30); };
  document.addEventListener("selectionchange", psgSelLater);
  document.addEventListener("mouseup", psgSelLater);
  document.addEventListener("touchend", psgSelLater, { passive: true });
  document.addEventListener("keyup", e => { if (e.shiftKey || /^Arrow|^Shift/.test(e.key || "")) psgSelLater(); });
  document.addEventListener("click", e => {
    const t = e.target; if (!t || !t.closest) return;
    const li = t.closest("li.psgline");                                    // 0.127.9: a line's own presses, in a block or a panel
    if (li) {
      const lh = psgHostOf(li);
      if (t.closest("[data-psgedit]")) { e.preventDefault(); psgEditOpen(li); return; }
      if (t.closest("[data-psgeditcancel]")) { e.preventDefault(); psgEditClose(li); return; }
      const del = t.closest("[data-psgdelete]");
      if (del && lh) { e.preventDefault(); psgDelete(lh, li, del); return; }
      const rm0 = t.closest("[data-psgremove]");
      if (rm0 && lh && !li.closest(".psgbox")) { e.preventDefault(); rm0.disabled = true; psgRemove(lh, rm0.dataset.psgremove).then(ok => { if (!ok) rm0.disabled = false; }); return; }
    }
    const box = t.closest(".psgbox");
    if (box) {
      const h = (box.querySelector("form") || {})._psg ? box.querySelector("form")._psg.h : box._psg ? box._psg.h : psgHostOf(box);
      if (t.closest("[data-psgclose]")) { e.preventDefault(); psgClose(); return; }
      const rm = t.closest("[data-psgremove]");
      if (rm && h) { e.preventDefault(); rm.disabled = true; psgRemove(h, rm.dataset.psgremove).then(ok => { if (!ok) rm.disabled = false; }); return; }
      if (t.closest("[data-psgadd]") && h && box._psg) { e.preventDefault(); psgCompose(h, { frag: box._psg.frag, quote: box._psg.quote }); return; }
      return;
    }
    const m = t.closest("mark.psg"); if (!m) return;
    const h = psgHostOf(m); if (!h) return;
    const sel = window.getSelection ? window.getSelection() : null;
    if (sel && !sel.isCollapsed && String(sel).trim()) return;             // the end of a drag that selects words, not a press
    e.preventDefault(); e.stopPropagation();
    psgShow(h, m);
  }, true);
  document.addEventListener("keydown", e => {
    const ed = e.key === "Escape" && e.target && e.target.closest && e.target.closest("li.psgline.editing");
    if (ed && !ed.closest(".psgbox")) { psgEditClose(ed); return; }          // 0.127.9: Escape closes an edit under a section
    if (e.key === "Escape" && document.querySelector(".psgbox")) { psgClose(); return; }
    const m = e.target && e.target.closest && e.target.closest("mark.psg");
    if (m && (e.key === "Enter" || e.key === " ")) { const h = psgHostOf(m); if (h) { e.preventDefault(); psgShow(h, m); } }
  });
  // the side panel's document takes passages too (drawerOpen calls this once a document is painted in it)
  function psgPanel(d, path, frag) {
    const art = d && d.querySelector("article.md"); if (!art) return;
    const h = psgHost(art, { key: "panel", path, layout: "headings", page: pageId() || "",
      say: t => { const s = d.querySelector("#saveStatus"); if (s) s.textContent = t; } });
    psgPaint(h);
    psgLoad(h).then(() => {
      if (!frag || !psgParse(frag)) return;
      const el = psgAt(h, frag); if (!el || !el.isConnected) return;
      try { el.scrollIntoView({ block: "center" }); } catch (e) {}
      el.classList.add("landed"); setTimeout(() => el.classList.remove("landed"), 2600);
    });
  }

  // ---- a new project, and what it is for (0.131.0, 2026-11-20) ----
  // Reuse the drop panel layout. Start with a project name (from a task or a question,
  // its words as the start of one), Start, and the moment the project exists, one box asking what it is for. Save keeps
  // the words at once (POST /api/projects/purpose; no session needed); Later leaves the project standing with its purpose
  // missing and its purpose step open, so it comes back on Today. The same box changes a purpose on any project.
  // BV.newProject.open({from?: "<list>/<id>", name?, words?, onCreated?, onDone?})  start one
  // BV.newProject.ask({project, name, text?, onDone?})                            ask (or change) what one is for
  // BV.purpose.html(p, {project, name, href?, compact?, heading?})                the purpose block a page draws
  const NP = { el: null, busy: false, st: null };
  const npCut = (s, n) => { const t = String(s || "").replace(/\s+/g, " ").trim(); return t.length > n ? t.slice(0, n - 1).replace(/\s+\S*$/, "") + "…" : t; };
  // the name box starts with the item's first sentence only when it is a short statement; a question, or a sentence too long
  // to be a name, leaves the box empty (its words show above it), never a sentence cut in the middle (the second look, 11/20)
  const npFirst = s => { const t = String(s || "").replace(/\s+/g, " ").trim(), m = /^(.+?[.?!])(\s|$)/.exec(t), f = m ? m[1] : t;
    return /\?$/.test(f) || f.replace(/[.!]$/, "").length > 60 ? "" : f.replace(/[.!]$/, ""); };
  function npPanel() {
    if (NP.el) return NP.el;
    const el = document.createElement("div");
    el.className = "droppanel npanel no-gloss"; el.hidden = true;
    el.setAttribute("role", "dialog"); el.setAttribute("aria-label", "New project");
    document.body.appendChild(el);
    el.addEventListener("click", e => {
      const t = e.target.closest("[data-np]"); if (!t || t.disabled) return;
      e.preventDefault();
      const what = t.dataset.np;
      if (what === "close") return npClose();
      if (what === "start") return npStart();
      if (what === "save") return npSave();
      if (what === "later") return npLater();
    });
    el.addEventListener("keydown", e => {
      if (e.key === "Escape" && !NP.busy) { e.preventDefault(); npClose(); return; }
      if (e.key !== "Enter") return;
      if (e.target.matches("input[name=npname]")) { e.preventDefault(); npStart(); }
      else if (e.target.matches("textarea") && (e.ctrlKey || e.metaKey)) { e.preventDefault(); npSave(); }
    });
    NP.el = el;
    return el;
  }
  function npPaint() {
    const el = npPanel(), s = NP.st || {};
    const from = s.words ? `<p class="dp-yours"><span class="k">from</span> ${esc(npCut(s.words, 220))}</p>` : "";
    if (s.stage === "name") {
      el.innerHTML = `<button class="dpx" type="button" data-np="close" aria-label="close">×</button>
        <p class="dp-to"><span class="k">New project</span></p>${from}
        <input type="text" name="npname" class="np-name" maxlength="120" value="${esc(s.name || "")}" placeholder="what to call it" aria-label="the project's name">
        <div class="dp-row"><span class="spacer"></span><button class="btn" type="button" data-np="close">Cancel</button><button class="btn primary" type="button" data-np="start">Start</button></div>
        <p class="dp-say meta" aria-live="polite"></p>`;
      setTimeout(() => { const i = el.querySelector("input"); if (i) { i.focus(); i.select(); } }, 0);
      return;
    }
    if (s.stage === "purpose") {
      const fresh = s.created ? `<p class="dp-done">${esc(s.name)} is started.</p>` : "";
      el.innerHTML = `<button class="dpx" type="button" data-np="close" aria-label="close">×</button>${fresh}
        <p class="dp-to"><span class="k">What is it for?</span> <strong>${esc(s.name)}</strong></p>
        <textarea class="np-purpose" rows="4" maxlength="2000" placeholder="who it is for, what it should do first, how you will know it works; a rough sentence is enough" aria-label="what the project is for">${esc(s.text || "")}</textarea>
        <div class="dp-row"><span class="spacer"></span><button class="btn" type="button" data-np="later" title="${s.created ? "leave it for now: the project stays, and asking what it is for waits on Today" : "close it and keep what was there"}">${s.created ? "Later" : "Cancel"}</button><button class="btn primary" type="button" data-np="save">Save</button></div>
        <p class="dp-say meta" aria-live="polite"></p>`;
      setTimeout(() => { const t = el.querySelector("textarea"); if (t) { t.focus(); t.setSelectionRange(t.value.length, t.value.length); } }, 0);
      return;
    }
    // done: saved, or left for later
    const here = /^\/projects/.test(location.pathname) && new URLSearchParams(location.search).get("id") === s.project;
    el.innerHTML = `<button class="dpx" type="button" data-np="close" aria-label="close">×</button>
      <p class="dp-done">${s.saved ? `Kept. It goes to Claude with your next send, and Claude's check comes back on the project.` : `${esc(s.name)} has no purpose yet. Asking what it is for waits on Today until you write it.`}</p>
      ${s.saved ? `<p class="dp-yours"><span class="k">what it is for</span> ${esc(npCut(s.text, 400))}</p>` : ""}
      <div class="dp-row"><span class="spacer"></span>${here ? "" : `<a class="btn" href="/projects?id=${encodeURIComponent(s.project)}">Open the project</a>`}<button class="btn primary" type="button" data-np="close">Done</button></div>`;
  }
  const npSay = m => { const p = NP.el && NP.el.querySelector(".dp-say"); if (p) p.textContent = m || ""; };
  async function npPost(url, body) {
    const r = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
    let j = {}; try { j = await r.json(); } catch (e) {}
    if (!r.ok || j.error) throw new Error(j.error || `the server answered ${r.status}`);
    return j;
  }
  function npOpen(o = {}) {
    if (obProposeMode()) return;
    NP.st = { stage: "name", from: o.from || null, words: o.words || "", name: o.name || (o.words ? npFirst(o.words) : ""),
              onCreated: o.onCreated, onDone: o.onDone };
    npPaint(); npPanel().hidden = false;
  }
  function npAsk(o = {}) {
    if (obProposeMode() || !o.project) return;
    NP.st = { stage: "purpose", project: o.project, name: o.name || o.project, text: o.text || "", created: false, onDone: o.onDone };
    npPaint(); npPanel().hidden = false;
  }
  async function npStart() {
    const s = NP.st; if (!s || NP.busy) return;
    const inp = NP.el.querySelector("input[name=npname]"), name = inp ? inp.value.trim() : "";
    if (!name) { npSay("Give it a name first."); return; }
    const b = NP.el.querySelector('[data-np="start"]'); NP.busy = true; if (b) { b.disabled = true; b.textContent = "Starting…"; }
    try {
      const j = await npPost("/api/projects/new", { name, from: s.from || undefined });
      Object.assign(s, { stage: "purpose", project: j.project, name: j.name || name, created: true, text: "" });
      NP.busy = false; npPaint();
      if (s.onCreated) { try { await s.onCreated(j); } catch (e) {} }
      try { refreshBadges(); } catch (e) {}
    } catch (e) { NP.busy = false; if (b) { b.disabled = false; b.textContent = "Start"; } npSay(e.message); }
  }
  async function npSave() {
    const s = NP.st; if (!s || NP.busy) return;
    const ta = NP.el.querySelector("textarea"), text = ta ? ta.value.trim() : "";
    if (!text) { npSay("Write a few words, or press Later."); return; }
    const b = NP.el.querySelector('[data-np="save"]'); NP.busy = true; if (b) { b.disabled = true; b.textContent = "Saving…"; }
    try {
      const j = await npPost("/api/projects/purpose", { project: s.project, text });
      Object.assign(s, { stage: "done", saved: true, text, purpose: j.purpose });
      NP.busy = false; npPaint();
      try { outboxRefresh(); } catch (e) {}
      if (s.onDone) { try { await s.onDone({ project: s.project, saved: true, purpose: j.purpose }); } catch (e) {} }
    } catch (e) { NP.busy = false; if (b) { b.disabled = false; b.textContent = "Save"; } npSay(e.message); }
  }
  async function npLater() {
    const s = NP.st; if (!s) return;
    if (!s.created) return npClose();
    Object.assign(s, { stage: "done", saved: false }); npPaint();
    if (s.onDone) { try { await s.onDone({ project: s.project, saved: false }); } catch (e) {} }
  }
  function npClose() {
    if (!NP.el || NP.busy) return;
    const s = NP.st; NP.el.hidden = true; NP.st = null;
    if (s && s.stage === "purpose" && s.created && s.onDone) { try { s.onDone({ project: s.project, saved: false }); } catch (e) {} }
  }
  // the purpose block: the project's words, when and by whom, Claude's check, and one press to write or change it
  const CHECK_WORDS = { PASS: "it holds up", ITERATE: "a few gaps to answer" };
  function purposeHTML(pu, o = {}) {
    pu = pu || {};
    const proj = o.project || "", name = o.name || proj, hd = o.heading || "What it is for";
    const ro = obProposeMode();
    const press = ro ? "" : `<button type="button" class="btn${pu.text ? "" : " primary"}" data-purpose-edit="${esc(proj)}" data-purpose-name="${esc(name)}" title="${pu.text ? "change what it is for" : "say what it is for; a rough sentence is enough"}">${pu.text ? "change" : "write it"}</button>`;
    const where = o.href ? ` <a class="pu-proj" href="${esc(o.href)}" title="open its list on Projects">${esc(name)}</a>` : "";
    if (!pu.text) {
      return `<section class="${o.compact ? "card " : "blk "}purpose missing needs-np" data-purpose="${esc(proj)}"><div class="pu-row"><span class="pu-h">${esc(hd)}</span>${where}<span class="pu-none">not written yet</span>${press}</div></section>`;
    }
    const step = pu.step, meta = [];
    if (pu.set) meta.push(`written ${esc(tcDay(pu.set))}${pu.by && pu.by !== OWNER ? ` by ${esc(tcWho(pu.by))}` : ""}`);
    const waiting = step ? step.owner === "@claude" && step.mark !== "x" : !!(pu.check && pu.set && pu.check.mtime < pu.set);
    if (waiting) meta.push("Claude checks it next");
    else if (pu.check) meta.push(`${fileLink(`[[${pu.check.file}|Claude's check]]`)}${CHECK_WORDS[pu.check.status] ? ": " + CHECK_WORDS[pu.check.status] : ""}`);
    else if (!step) meta.push("Claude checks it with your next send");
    return `<section class="${o.compact ? "card " : "blk "}purpose needs-np" data-purpose="${esc(proj)}"><div class="pu-row"><span class="pu-h">${esc(hd)}</span>${where}</div>
      <p class="pu-text">${esc(pu.text)}</p><div class="pu-row meta">${meta.join(" · ")}${press}</div></section>`;
  }
  // The presses are drawn only where the server serving the page starts projects (GET /api/projects/new says so): a page
  // file is read from disk, so a viewer started before 0.131.0 would otherwise show presses its server cannot answer.
  // Until the answer comes, and on a no, every part marked .needs-np stays hidden (viewer-tokens.css).
  (async () => {
    try { const r = await fetch("/api/projects/new"); const j = r.ok ? await r.json() : {}; if (j.starts) document.documentElement.classList.add("bv-np"); }
    catch (e) { /* no press is the safe answer */ }
  })();
  // one handler, on every page: a purpose block's press opens the ask; a card's "make it a project" opens the panel
  document.addEventListener("click", e => {
    const ed = e.target.closest && e.target.closest("[data-purpose-edit]");
    if (ed) {
      e.preventDefault();
      const sec = ed.closest("[data-purpose]"), cur = sec && sec.querySelector(".pu-text");
      npAsk({ project: ed.dataset.purposeEdit, name: ed.dataset.purposeName, text: cur ? cur.textContent : "",
              onDone: () => document.dispatchEvent(new CustomEvent("bv:purpose", { detail: { project: ed.dataset.purposeEdit } })) });
      return;
    }
    const mk = e.target.closest && e.target.closest("[data-mkproj]");
    if (mk) {
      e.preventDefault();
      const li = mk.closest("li.tc"), words = li ? (li.querySelector(":scope > .body > .t") || {}).textContent || "" : "";
      npOpen({ from: mk.dataset.mkproj, words: words.trim(),
               onCreated: () => document.dispatchEvent(new CustomEvent("bv:project-started", { detail: { from: mk.dataset.mkproj } })),
               onDone: () => document.dispatchEvent(new CustomEvent("bv:purpose", { detail: {} })) });
    }
  });

  nav();   // the header sits above this script on every page, so the nav is painted before anything else runs

  return { esc, owner: OWNER, prefs,
           newProject: { open: npOpen, ask: npAsk, close: npClose }, purpose: { html: purposeHTML },   // 0.131.0
           look: { get active() { return LOOK.active; }, use: lookUse, save: lookSave, list: lookList, import: lookImport, faces: lookFaces }, inline, md, color, tint, soften, isImage, lightbox, mode, proposedText, teamStrip, copyDate, proposeBox, shareLine, shareItem, channel, typing,
           slug, isDoc, readerHref, readerLink, forgeHref, mapHref, openFile: drawerOpen, drawer: { open: drawerOpen, jump: drawerJump, arrow: drawerArrow, wire: drawerWire, name: drawerName, show: drawerShow },   // arrow, wire: 0.128.1; name: 0.128.6
           passage: { host: psgHost, load: psgLoad, paint: psgPaint, compose: psgCompose, show: psgShow, at: psgAt, anchor: psgAnchor, frag: psgFrag, parse: psgParse, fromRange: psgFromRange, close: psgClose,   // 0.127.7
                     ask: psgAsk, line: psgLineHTML },   // 0.127.9
           glyph: Object.assign(glyph, { GLYPH, BY_TERM: GLYPH_BY_TERM, BY_GROUP: GLYPH_BY_GROUP, svg: glyphSvg, PURPLE: GLYPH_PURPLE }),
           ownerBadge, fileLink, plainName, linksBelow, personChips, idTag, grow: growBox, ledgerAct, card, item: itemDraw, callRow: callRowHTML, categoryPick, categoryWords: CAT_WORDS, fitWords, peopleNames: () => peopleCards(), mediaWords, badges, paintNavCounts, refreshBadges, archiveSet,
           person: { open: personOpen, fill: personFill, cards: peopleCards, info: slug => PEOPLE_INFO.get(String(slug)) || null, mark: personMark, scope: prepScope }, personMark, wrote, listTools,   // info, mark, scope: 0.141.0   // 0.128.5: the person press, the row for what he wrote on no list, the list tools
           todayLink, todayHref, stateMark, actsHere,
           ledgerText, inCommand, tagChips, provLine, sourceWords, corrFill, choices, choiceButtons, choicePictures,   // inCommand 0.128.6: a path in a command stays as written
           cmdSpans, faceDedupe, faceable, slugWords, personWords, handleWords, chipName, words: WORDS,   // 0.128.9: the words a file, a path and a name read as
           undo: { onChange: undoOnChange, post: undoPost, load: undoLoad, toast: undoToast, list: undoListPaint, wire: undoListWire }, ledger: { text: ledgerText, html: doorHTML, doc: docHTML, words: ledgerWords, learn: learnLedger, prime: primeLedgers, repaint: repaintRefs, settle: settleRefs, find: findRef, face: refFace },   // words: 0.128.7
           replies: { act: replyAct, pending: pendingReply, wire: wireReplies, box: replyBox, show: showNote },
           holds: { act: holdAct, wire: wireHolds, is: heldNow, days: HOLD_DAYS },   // 0.127.0: the hold presses are the card's
           steps: { html: itemStepsHTML, complete: stepsComplete, act: stepsAct, wire: wireSteps, of: stepsOf, place: stepPlace }, noteBlock, noteFirst,   // 0.86.0; place 0.93.0
           kinds,   // 0.143.3: the kind presses of the call's live box and Today's live feed (T-0540)
           exchange: { html: exchangeHTML, fill: exchangeFill, add: exchangeAdd },   // 0.93.0: Claude's reply on the card; add 0.128.3
           noteHTML, notePictures, notePaste,   // 0.90.0 (T-0354): pictures in a note
           workLink, workHref, readSeen,   // readSeen 0.127.8: an open kept for the Reader's home
           land, rank, rankOwn,   // 10/28: where a press lands; one order for most relevant first
           survey: { is: isSurvey, href: surveyHref, press: surveyPress },   // 0.78.0
           pick: { is: isPick, href: pickHref, press: pickPress, parts: optionParts, options: optionList, back: pickReturn },   // 0.79.0
           kind: { of: kindOf, line: kindLine, words: KIND_WORDS },   // 0.81.0
           outbox: { mount: outboxMount, refresh: outboxRefresh, sweep: sweepRefresh, place: obPlace, held: holdOn, note: obNoteOpen },   // held: 0.92.0; note: 0.103.0
           drop: { offer: dropOffer, pick: dropPick, context: dropContext },   // 0.103.0 (T-0403)
           day: { model: dayModel, load: dayLoad, recentDays: DAY_RECENT_DAYS, tomorrow: () => plusDays(1), newest: byNewestDay },
           nav, showAll, mountShowAll, resizable,
           search: { mount: mountSearch, run: fsRun, close: fsClose, row: fsRowHTML, words: fsWords, page: searchPage },   // row, words, page: 0.128.8
           back: { go: goBack, on: onBack, push: trailPush, paint: paintBack, target: backTarget, to: mountBackTo, subviews: SUBVIEWS, moved: MOVED,
                   trail: () => trailRead() },   // 0.127.5: a copy of this tab's trail, read only (the Reader's thread fold reads where it came from)
           glossary: { load: glLoad, scan: glScan, mount: glMount, keysHint, open: openGlossary, data: GL },
           whatsNew: { state: wnState, unseen: wnUnseen, seen: whatsNewSeen },   // 0.91.0
           help: { load: helpLoad, open: helpOpen, close: helpClose, entry: helpEntry,
                   get extra() { return HELP.extra; }, set extra(fn) { HELP.extra = fn; } },
           quests: { load: questLoad, mount: questMount, refresh: questRefresh, timeline: mountTimeline, timelineHTML, route: routeIn, target: questTarget, result: questResult, text: questText, dock: questDock, data: Q },
           notepad: { mount: notepadMount, open: notepadOpen, data: N, isNote: p => /^thoughts\/notepad\/[^/]+\.md$/.test(p || "") },
           bubbles: { paint: bubPaint, group: bubGroup, chatGroup: bubChatGroup, wires: bubWires, when: bubWhen, shortModel: bubShort },
           history: { html: histHTML, load: histLoad },
           sendTo: { open: sendToOpen, close: sendToClose, text: sendToText },
           stages: { load: stageLoad, mount: mountStageLine, html: stageHTML, data: S } };
})();

// Local job alerts. The optional status file contains only counts, times and
// fixed messages. Other installations without the monitor have no panel.
(function brainJobAlerts() {
  if (!document.querySelector('nav[data-page="today"],nav[data-page="home"]') ||
      new URLSearchParams(location.search).get("embed") === "1") return;
  const sheet = document.querySelector("main .sheet");
  if (!sheet) return;
  const panel = document.createElement("section");
  panel.id = "brain-job-alerts";
  panel.setAttribute("role", "status");
  panel.setAttribute("aria-live", "polite");
  panel.style.cssText = "background:#fff4dc;color:#482e12;border:1px solid #c38832;border-left-width:4px;" +
    "border-radius:10px;padding:12px 16px;margin:0 0 16px;font-size:14px;line-height:1.5;overflow-wrap:anywhere";
  let installed = false, busy = false, previous = "";
  function draw(lines) {
    const signature = JSON.stringify(lines);
    if (signature === previous && panel.isConnected) return;
    previous = signature;
    if (!lines.length) { panel.remove(); return; }
    const heading = document.createElement("strong");
    heading.textContent = "Brain checks";
    panel.replaceChildren(heading);
    for (const line of lines) {
      const row = document.createElement("div");
      row.textContent = line;
      panel.append(row);
    }
    if (!panel.isConnected) sheet.prepend(panel);
  }
  async function refresh() {
    if (busy || document.hidden) return;
    busy = true;
    const control = new AbortController();
    const timeout = setTimeout(() => control.abort(), 10000);
    try {
      const res = await fetch("/api/file?path=viewer/brain-health.json", {cache:"no-store", signal:control.signal});
      if (res.status === 404 && !installed) return;
      if (!res.ok) throw Error();
      installed = true;
      const state = JSON.parse((await res.json()).text);
      if (!Number.isFinite(state.checked) || !state.issues) throw Error();
      const lines = Object.values(state.issues);
      if (Math.abs(Date.now()/1000 - state.checked) > 900)
        lines.unshift("The failure monitor has stopped updating. These are the last known results.");
      else if (state.watcher === false && state.pending === 0)
        lines.push("The answers watcher is offline. No answers are waiting.");
      draw(lines);
    } catch (_) {
      if (installed) draw(["The viewer could not read the latest failure checks."]);
    } finally {
      clearTimeout(timeout);
      busy = false;
    }
  }
  refresh();
  setInterval(refresh, 60000);
  document.addEventListener("visibilitychange", refresh);
  window.addEventListener("pageshow", refresh);
})();
