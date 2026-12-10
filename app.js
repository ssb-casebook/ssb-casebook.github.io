(() => {
  "use strict";
  const API = window.API, CFG = window.SSB_CONFIG;
  const DOMAIN = "@" + CFG.ALLOWED_DOMAIN;
  const TYPES = ["Profitability", "Market Entry", "Growth", "Pricing", "Unconventional", "Guesstimate"];
  const ROMAN = ["I", "II", "III", "IV", "V", "VI", "VII", "VIII", "IX", "X"];
  const LEVELS = ["Easy", "Medium", "Hard"];
  const TRY = ["oil and gas unconventional", "fmcg profitability bain", "market entry pharma", "guesstimate easy", "aviation mckinsey", "pricing kearney"];
  const app = document.getElementById("app");

  const S = { user: null, cases: [], done: new Set(), groups: [], filters: { q: "", type: "", industry: "", company: "", level: "", recent: false } };

  // ---------- helpers ----------
  const esc = s => String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const $ = (sel, root = document) => root.querySelector(sel);
  const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  const uniq = a => [...new Set(a.filter(Boolean))].sort((x, y) => x.localeCompare(y));
  const typeOf = t => { const x = (t || "").toLowerCase(); if (x.startsWith("guess")) return "Guesstimate"; return TYPES.find(o => o.toLowerCase() === x) || t || "Other"; };
  const typeLabel = t => t === "Guesstimate" ? "Guesstimates" : t;
  const lvl = l => Math.max(0, LEVELS.indexOf(l)) + (LEVELS.includes(l) ? 1 : 0);
  const dots = l => `<span class="dots" title="${esc(l || "")}">${[1, 2, 3].map(i => `<i class="${i <= lvl(l) ? "f" : ""}"></i>`).join("")}</span>`;
  const nameOf = email => (email || "").split("@")[0].replace(/[._]/g, " ");
  const initials = s => nameOf(s).split(" ").filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join("");
  const avatar = (email, img) => `<span class="avatar" title="${esc(email)}">${img ? `<img src="${esc(img)}" alt="">` : esc(initials(email))}</span>`;
  const fmtDate = d => d ? new Date(d + (d.length === 10 ? "T00:00" : "")).toLocaleDateString("en-IN", { day: "numeric", month: "short" }) : "No date";
  const caseBy = slug => S.cases.find(c => c.slug === slug);
  function toast(msg, bad) { const t = $("#toast"); t.textContent = msg; t.className = "toast show" + (bad ? " bad" : ""); clearTimeout(toast.t); toast.t = setTimeout(() => t.className = "toast", 3200); }
  async function guard(fn, okMsg) { try { const r = await fn(); if (okMsg) toast(okMsg); return r ?? true; } catch (e) { toast(e.message || String(e), true); return false; } }
  const setNav = n => $$("[data-nav]").forEach(a => a.classList.toggle("active", a.dataset.nav === n));

  // ---------- boot ----------
  async function boot() {
    $("#demo-banner").hidden = API.mode !== "demo";
    $("#about-btn").addEventListener("click", e => { e.stopPropagation(); $("#about-drop").hidden = !$("#about-drop").hidden; });
    document.addEventListener("click", () => { $("#about-drop").hidden = true; const m = $("#acct-menu"); if (m) m.hidden = true; });
    API.onAuthChange(async u => { const was = S.user?.email; S.user = u; if ((u?.email) !== was) { await afterLogin(); route(); } });
    S.user = await API.currentUser().catch(() => null);
    await afterLogin();
    window.addEventListener("hashchange", route);
    route();
  }

  async function afterLogin() {
    drawAccount();
    if (!S.user) { S.cases = []; S.done = new Set(); S.groups = []; return; }
    const [cases, done, groups] = await Promise.all([API.listCases(), API.myProgress(), API.myGroups()]).catch(e => { toast(e.message, true); return [[], [], []]; });
    S.cases = cases.map((c, i) => ({ ...c, type: typeOf(c.type), idx: c.position ?? 1000 + i }));
    S.done = new Set(done);
    S.groups = groups;
  }
  const refreshGroups = async () => { S.groups = await API.myGroups(); };

  function drawAccount() {
    const el = $("#account");
    $("#admin-link").hidden = !S.user?.isAdmin;
    if (!S.user) { el.innerHTML = `<a class="btn-out" href="#/login">Sign in</a>`; return; }
    el.innerHTML = `<button class="acct-btn" id="acct-btn" aria-label="Account">${avatar(S.user.email, S.user.avatar)}</button>
      <div class="acct-menu" id="acct-menu" hidden>
        <div class="who" style="text-transform:capitalize">${esc(S.user.name)}</div>
        <div class="mail">${esc(S.user.email)}</div>
        <button class="btn-out" id="signout" style="width:100%;justify-content:center">Sign out</button>
      </div>`;
    $("#acct-btn").addEventListener("click", e => { e.stopPropagation(); $("#acct-menu").hidden = !$("#acct-menu").hidden; });
    $("#acct-menu").addEventListener("click", e => e.stopPropagation());
    $("#signout").addEventListener("click", async () => { await API.signOut(); S.user = null; await afterLogin(); location.hash = "#/login"; });
  }

  // ---------- router ----------
  function route() {
    const [page, arg] = location.hash.replace(/^#\/?/, "").split("/");
    window.scrollTo(0, 0);
    if (!S.user && page !== "about") return renderLogin();
    if (page === "login") { location.hash = "#/repository"; return; }
    switch (page) {
      case "case": return renderCase(decodeURIComponent(arg || ""));
      case "dashboard": return renderDashboard();
      case "practice": return renderPractice();
      case "group": return renderGroup(arg);
      case "contribute": return renderContribute();
      case "admin": return renderAdmin();
      case "about": return renderAbout();
      default: return renderRepo();
    }
  }

  // ================= LOGIN =================
  function renderLogin() {
    setNav("");
    document.title = "Sign in · SSB Case Repository";
    app.innerHTML = `
      <section class="login">
        <div class="login-art"><div class="big">Case<br>Repository</div><p>Practise the cases, together. Built for SSB.</p></div>
        <div class="login-main">
          <div class="kicker">Scaler School of Business</div>
          <h1>SSB Case <em>Repository</em></h1>
          <p class="sub">Where case prep gets <em>smarter.</em></p>
          <button class="btn-solid" id="g-btn">
            <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true"><path fill="#fff" d="M44.5 20H24v8.5h11.8C34.7 33.9 30.1 37 24 37c-7.2 0-13-5.8-13-13s5.8-13 13-13c3.1 0 5.9 1.1 8.1 2.9l6.4-6.4C34.6 4.1 29.6 2 24 2 11.8 2 2 11.8 2 24s9.8 22 22 22c11 0 21-8 21-22 0-1.3-.2-2.7-.5-4z"/></svg>
            Continue with SSB Google account
          </button>
          <div class="or">or</div>
          <form id="mail-form" class="email-row">
            <input class="inp" id="mail" type="email" placeholder="you${DOMAIN}" autocomplete="email" required>
            <button class="btn-out" type="submit">${API.mode === "demo" ? "Enter" : "Email me a link"}</button>
          </form>
          <div class="err" id="login-err" role="alert"></div>
          <p class="fine">Only <b>${DOMAIN}</b> accounts can sign in. Anyone else is turned away by the database, not just this page.</p>
        </div>
      </section>`;
    const err = m => $("#login-err").textContent = m || "";
    $("#g-btn").addEventListener("click", async () => { err(""); try { await API.signInWithGoogle(); } catch (e) { err(e.message); } });
    $("#mail-form").addEventListener("submit", async e => {
      e.preventDefault(); err("");
      const email = $("#mail").value.trim();
      if (!API.isAllowed(email)) return err(`That's not an ${DOMAIN} email.`);
      try {
        const r = await API.signInWithEmail(email);
        if (r !== "signed-in") err(""), toast("Check your SSB inbox for the login link");
      } catch (e2) { err(e2.message); }
    });
  }

  // ================= REPOSITORY =================
  function renderRepo() {
    setNav("repository");
    document.title = "Repository · SSB Case Repository";
    const F = S.filters;
    app.innerHTML = `
      <div class="wrap">
        <section class="page-head">
          <div class="eyebrow">Repository</div>
          <h1>Case Repository</h1>
          <p>Browse available cases, search and filter by type or level, and preview before practising.</p>
        </section>
        <div class="fw">
          <span class="fw-label">Frameworks</span>
          <div class="fw-pills">${TYPES.map(t => `<button class="fw-pill" data-type="${esc(t)}">${esc(t)}</button>`).join("")}</div>
        </div>
        <section class="panel">
          <label class="search">
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/></svg>
            <span class="try" id="try-lbl">TRY</span>
            <input id="q" type="search" value="${esc(F.q)}" aria-label="Search cases">
          </label>
          <div class="filterbar">
            <div class="dropdowns" id="dds"></div>
            <button class="recent ${F.recent ? "on" : ""}" id="recent">Recently added</button>
          </div>
          <div id="results"></div>
        </section>
      </div>`;

    // typewriter placeholder, like theirs
    const q = $("#q");
    let ti = 0, ci = 0, del = false, timer;
    const tick = () => {
      if (document.activeElement === q || q.value) { q.placeholder = ""; $("#try-lbl").style.visibility = q.value ? "hidden" : "visible"; timer = setTimeout(tick, 400); return; }
      $("#try-lbl").style.visibility = "visible";
      const word = TRY[ti % TRY.length];
      ci += del ? -1 : 1;
      q.placeholder = word.slice(0, ci) + " |";
      if (!del && ci === word.length) { del = true; timer = setTimeout(tick, 1400); return; }
      if (del && ci === 0) { del = false; ti++; }
      timer = setTimeout(tick, del ? 35 : 75);
    };
    tick();
    const stop = new MutationObserver(() => { if (!document.body.contains(q)) { clearTimeout(timer); stop.disconnect(); } });
    stop.observe(app, { childList: true });

    q.addEventListener("input", () => { F.q = q.value; drawRows(); });
    $("#recent").addEventListener("click", e => { F.recent = !F.recent; e.currentTarget.classList.toggle("on", F.recent); drawRows(); });
    $$(".fw-pill").forEach(b => b.addEventListener("click", () => {
      if (F.recent) { F.recent = false; $("#recent").classList.remove("on"); drawRows(); }
      const el = document.getElementById("grp-" + b.dataset.type.replace(/\s/g, "-"));
      if (el) window.scrollTo({ top: el.getBoundingClientRect().top + scrollY - 170, behavior: "smooth" });
    }));
    drawDropdowns();
    drawRows();
  }

  function drawDropdowns() {
    const F = S.filters;
    const defs = [["type", "Type", TYPES.filter(t => S.cases.some(c => c.type === t))], ["industry", "Industry", uniq(S.cases.map(c => c.industry))], ["company", "Company", uniq(S.cases.map(c => c.company))], ["level", "Level", LEVELS]];
    const box = $("#dds");
    box.innerHTML = defs.map(([k, label]) => `<div class="dd"><button class="dd-btn ${F[k] ? "set" : ""}" data-k="${k}">${esc(F[k] || label)} <span class="chev">⌄</span></button></div>`).join("");
    $$(".dd-btn", box).forEach(btn => btn.addEventListener("click", e => {
      e.stopPropagation();
      $$(".dd-menu").forEach(m => m.remove());
      const [k, label, opts] = defs.find(d => d[0] === btn.dataset.k);
      const menu = document.createElement("div");
      menu.className = "dd-menu";
      menu.innerHTML = `<button data-v="">All ${label.toLowerCase()}${label.endsWith("y") ? "" : "s"}</button>` +
        opts.map(o => `<button data-v="${esc(o)}" class="${F[k] === o ? "on" : ""}">${esc(o)} <small>${S.cases.filter(c => c[k] === o).length}</small></button>`).join("");
      btn.parentElement.appendChild(menu);
      $$("button", menu).forEach(b => b.addEventListener("click", () => { F[k] = b.dataset.v; menu.remove(); drawDropdowns(); drawRows(); }));
      document.addEventListener("click", () => menu.remove(), { once: true });
    }));
  }

  function matches(c) {
    const F = S.filters;
    if (F.type && c.type !== F.type) return false;
    if (F.industry && c.industry !== F.industry) return false;
    if (F.company && c.company !== F.company) return false;
    if (F.level && c.level !== F.level) return false;
    const words = F.q.toLowerCase().split(/\s+/).filter(Boolean);
    const hay = [c.title, c.type, c.industry, c.company, c.level, c.round].join(" ").toLowerCase();
    return words.every(w => hay.includes(w));
  }

  function drawRows() {
    const out = $("#results");
    if (!out) return;
    const F = S.filters;
    const list = S.cases.filter(matches);
    const head = `<thead><tr><th></th><th>Case</th><th class="c-ind">Industry</th><th>Level</th><th class="c-co">Company</th><th></th></tr></thead>`;
    const row = (c, n) => `<tr class="row" data-slug="${esc(c.slug)}">
        <td class="c-n">${n}</td>
        <td class="c-name">${esc(c.title)}${c.isNew ? '<span class="seal">NEW</span>' : ""}${S.done.has(c.slug) ? '<span class="done-tick" title="You practised this">✓</span>' : ""}</td>
        <td class="c-ind">${esc(c.industry || "")}</td>
        <td>${dots(c.level)}</td>
        <td class="c-co">${esc(c.company || "")}</td>
        <td class="c-act"><a class="pv" href="#/case/${encodeURIComponent(c.slug)}">Preview</a></td>
      </tr>`;
    if (!S.cases.length) { out.innerHTML = `<div class="empty"><h3>No cases yet</h3><p>${S.user?.isAdmin ? 'Import them from the <a href="#/admin">Admin</a> page.' : "An admin needs to import them."}</p></div>`; return; }
    if (!list.length) { out.innerHTML = `<div class="empty"><h3>Nothing matches</h3><p>Try a different search or clear a filter.</p></div>`; return; }

    if (F.recent) {
      const sorted = [...list].sort((a, b) => (b.isNew - a.isNew) || (b.added || "").localeCompare(a.added || "") || a.idx - b.idx);
      out.innerHTML = `<table class="cases">${head}<tbody>${sorted.map((c, i) => row(c, i + 1)).join("")}</tbody></table>`;
    } else {
      const types = [...TYPES, ...uniq(list.map(c => c.type)).filter(t => !TYPES.includes(t))];
      let g = 0;
      out.innerHTML = `<table class="cases">${head}<tbody>${types.map(t => {
        const items = list.filter(c => c.type === t).sort((a, b) => a.idx - b.idx);
        if (!items.length) return "";
        return `<tr class="grp" id="grp-${esc(t.replace(/\s/g, "-"))}" data-type="${esc(t)}"><td colspan="6"><div class="grp-row"><span class="grp-num">${ROMAN[g++]}</span><span class="grp-name">${esc(typeLabel(t))}</span><span class="grp-line"></span></div></td></tr>` +
          items.map((c, i) => row(c, i + 1)).join("");
      }).join("")}</tbody></table>`;
      spyGroups();
    }
    $$("tr.row", out).forEach(tr => tr.addEventListener("click", e => { if (!e.target.closest("a")) location.hash = "#/case/" + encodeURIComponent(tr.dataset.slug); }));
  }

  // highlight the framework pill of the section on screen
  function spyGroups() {
    const pills = $$(".fw-pill");
    const onScroll = () => {
      if (!document.body.contains(pills[0])) return removeEventListener("scroll", onScroll);
      let cur = null;
      for (const g of $$("tr.grp")) if (g.getBoundingClientRect().top < 220) cur = g.dataset.type;
      pills.forEach(p => p.classList.toggle("on", p.dataset.type === (cur || $("tr.grp")?.dataset.type)));
    };
    removeEventListener("scroll", spyGroups.h || (() => {}));
    spyGroups.h = onScroll;
    addEventListener("scroll", onScroll, { passive: true });
    onScroll();
  }

  // ================= CASE =================
  function renderCase(slug) {
    setNav("repository");
    const c = caseBy(slug);
    if (!c) { app.innerHTML = `<div class="wrap"><a class="crumb" href="#/repository">‹ Repository</a><div class="empty"><h3>Case not found</h3></div></div>`; return; }
    document.title = `${c.title} · SSB Case Repository`;
    let view = "walk", practice = false, revealed = 0;

    app.innerHTML = `
      <div class="wrap">
        <a class="crumb" href="#/repository">‹ Repository</a>
        <h1 class="case-h1">${esc(c.title)}</h1>
        <div class="casebar">
          <div class="seg"><button class="on" data-v="walk">Walkthrough</button><button data-v="drill">Drill down</button></div>
          <div class="bar-right">
            <button class="pill-btn" id="practice-btn" title="Hide the candidate's answers until you've tried">Practice mode</button>
            <button class="pill-btn ${S.done.has(c.slug) ? "on" : ""}" id="done-btn">${S.done.has(c.slug) ? "✓ Practised" : "Mark practised"}</button>
            <button class="pill-btn" id="forum-btn"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>Forum</button>
          </div>
        </div>
        <div id="case-body"></div>
      </div>`;

    const metaBox = (label, val, dark) => val ? `<div><div class="meta-h ${dark ? "dark" : ""}">${label}</div><div class="meta-v">${esc(val)}</div></div>` : "";
    const meta = `<aside><div class="metas">
        ${metaBox("Case type", c.type, true)}${metaBox("Company", c.company)}${metaBox("Round", c.round)}${metaBox("Industry", c.industry)}
        ${c.level ? `<div><div class="meta-h">Difficulty</div><div class="bars" title="${esc(c.level)}">${[1, 2, 3].map(i => `<i class="${i <= lvl(c.level) ? "f" : ""}" style="height:${12 + i * 12}px"></i>`).join("")}</div></div>` : ""}
      </div></aside>`;

    const tip = (h, items) => items?.length ? `<div class="tip"><h4>${h}</h4><ul>${items.map(x => `<li>${esc(x)}</li>`).join("")}</ul></div>` : "";
    const tables = (c.tables || []).map(t => `
      ${t.label ? `<div class="rule-label">${esc(t.label)}</div>` : ""}
      <div style="overflow-x:auto"><table class="tbl">
        ${t.columns?.length ? `<thead><tr>${t.columns.map(h => `<th>${esc(h)}</th>`).join("")}</tr></thead>` : ""}
        <tbody>${(t.rows || []).map(r => `<tr>${r.map(cell => `<td>${cell.length > 1 ? `<ul>${cell.map(x => `<li>${esc(x)}</li>`).join("")}</ul>` : esc(cell[0] || "")}</td>`).join("")}</tr>`).join("")}</tbody>
      </table></div>`).join("");
    const drillCard = () => `
      <section class="card split" style="margin-top:28px">
        <aside><div class="tips">${tip("Questions", c.questions)}${tip("Keep in mind", c.keepInMind)}${tip("Brownie points", c.brownie)}</div></aside>
        <div class="body">
          ${c.tree ? `<div class="tree-tools"><button class="link-btn" id="t-open">Expand all</button><button class="link-btn" id="t-shut">Collapse</button></div>
          <div class="tree-wrap"><ul class="org">${nodeHtml(c.tree, 0)}</ul></div>` : ""}
          ${tables}
          ${!c.tree && !tables ? `<p class="plain">No drill-down for this case.</p>` : ""}
          ${c.sourceUrl ? `<div class="source">Source: <a href="${esc(c.sourceUrl)}" target="_blank" rel="noopener">Case CompendiumX</a></div>` : ""}
        </div>
      </section>`;

    const turnHtml = (t, i, locked) => `<div class="t ${t.who === "i" ? "i" : "c"} ${locked ? "locked" : ""}" data-i="${i}">
        <p>${esc(t.text).replace(/\((.*?)\)/g, "<em>($1)</em>")}</p>
        ${(t.list || []).map((x, k) => `<div class="num"><span>${k + 1})</span><span>${esc(x)}</span></div>`).join("")}
      </div>`;

    const draw = () => {
      const body = $("#case-body");
      $("#practice-btn").style.display = view === "walk" ? "" : "none";
      if (view === "drill") { body.innerHTML = drillCard(); bindTree(body); return; }
      let talk;
      if (!c.walkthrough.length) talk = `<p class="plain">${esc(c.fallbackText || "No walkthrough for this case.")}</p>`;
      else {
        const cand = c.walkthrough.map((t, i) => t.who === "c" ? i : -1).filter(i => i >= 0);
        const stopAt = practice ? cand[revealed] : undefined;
        const shown = c.walkthrough.filter((_, i) => stopAt === undefined || i <= stopAt);
        talk = `<div class="talk">${shown.map((t, i) => turnHtml(t, i, i === stopAt)).join("")}</div>` +
          (practice ? `<div class="practice-end">${stopAt === undefined ? "That's the whole case. Compare your structure in the drill-down." : `<button class="btn-solid" id="reveal">Reveal answer</button><span>${revealed} of ${cand.length} answers revealed</span>`}<button class="link-btn" id="restart">Start over</button></div>` : "");
      }
      body.innerHTML = `<section class="card split">${meta}<div class="body">${talk}</div></section>${drillCard()}`;
      bindTree(body);
      const next = () => { revealed++; draw(); const l = $$(".t", body).pop(); l && l.scrollIntoView({ behavior: "smooth", block: "center" }); };
      $(".t.locked", body)?.addEventListener("click", next);
      $("#reveal")?.addEventListener("click", next);
      $("#restart")?.addEventListener("click", () => { revealed = 0; draw(); });
      if (!practice) veil(body);
    };

    $$(".seg button").forEach(b => b.addEventListener("click", () => { view = b.dataset.v; $$(".seg button").forEach(x => x.classList.toggle("on", x === b)); draw(); }));
    $("#practice-btn").addEventListener("click", e => { practice = !practice; revealed = 0; e.currentTarget.classList.toggle("on", practice); draw(); });
    $("#done-btn").addEventListener("click", async e => {
      const btn = e.currentTarget; // currentTarget is gone after the await below
      const on = !S.done.has(c.slug);
      if (await guard(() => API.setDone(c.slug, on))) {
        on ? S.done.add(c.slug) : S.done.delete(c.slug);
        btn.classList.toggle("on", on);
        btn.textContent = on ? "✓ Practised" : "Mark practised";
      }
    });
    $("#forum-btn").addEventListener("click", () => openForum(c));
    draw();
  }

  // lines below the fold start faded and clear as you scroll to them (their reveal effect)
  function veil(root) {
    const lines = $$(".t", root);
    const io = new IntersectionObserver(es => es.forEach(e => { if (e.isIntersecting) { e.target.classList.remove("veil"); io.unobserve(e.target); } }), { rootMargin: "0px 0px -12% 0px" });
    lines.forEach(l => { if (l.getBoundingClientRect().top > innerHeight * .88) { l.classList.add("veil"); io.observe(l); } });
  }

  function nodeHtml(n, depth) {
    const kids = n.children || [];
    const open = depth < 1;
    return `<li class="${kids.length && !open ? "shut" : ""}">
      <button type="button" class="nd ${depth === 0 ? "root" : ""} ${kids.length ? "kids" : ""} ${kids.length && open && depth ? "open" : ""}">${esc(n.label)}${kids.length ? `<span class="tg">${open ? "−" : "+"}</span>` : ""}</button>
      ${kids.length ? `<ul>${kids.map(k => nodeHtml(k, depth + 1)).join("")}</ul>` : ""}
    </li>`;
  }
  function bindTree(root) {
    const set = (li, shut) => {
      li.classList.toggle("shut", shut);
      const b = li.querySelector(":scope > .nd");
      if (!b.classList.contains("root")) b.classList.toggle("open", !shut);
      const tg = b.querySelector(".tg"); if (tg) tg.textContent = shut ? "+" : "−";
    };
    $$(".nd.kids", root).forEach(b => b.addEventListener("click", () => { const li = b.parentElement; set(li, !li.classList.contains("shut")); }));
    $("#t-open", root)?.addEventListener("click", () => $$(".org li", root).forEach(li => li.querySelector(":scope > ul") && set(li, false)));
    $("#t-shut", root)?.addEventListener("click", () => $$(".org li", root).forEach((li, i) => li.querySelector(":scope > ul") && set(li, i !== 0)));
  }

  // ================= FORUM (group discussion per case) =================
  async function openForum(c) {
    const bg = document.createElement("div"); bg.className = "drawer-bg";
    const dr = document.createElement("aside"); dr.className = "drawer";
    document.body.append(bg, dr);
    const close = () => { bg.remove(); dr.remove(); };
    bg.addEventListener("click", close);
    let gid = localStorage.getItem("ssb-group") || S.groups[0]?.id;
    if (!S.groups.some(g => g.id === gid)) gid = S.groups[0]?.id;

    const draw = async () => {
      if (!S.groups.length) {
        dr.innerHTML = `<header><div class="eyebrow">Forum</div><h3>${esc(c.title)}</h3><button class="x" aria-label="Close">×</button></header>
          <div class="msgs"><div class="empty" style="padding:30px 0"><h3>Discuss with your group</h3><p>The forum is private to your practice group. Create a group of up to ${CFG.MAX_GROUP_SIZE} to start.</p><a class="btn-solid" href="#/practice">Create a group</a></div></div>`;
        $(".x", dr).addEventListener("click", close); $("a", dr).addEventListener("click", close); return;
      }
      const notes = await API.notes(gid, c.slug).catch(e => (toast(e.message, true), []));
      dr.innerHTML = `<header><div class="eyebrow">Forum</div><h3>${esc(c.title)}</h3>
          <select class="inp" id="f-group">${S.groups.map(g => `<option value="${g.id}" ${g.id === gid ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select>
          <button class="x" aria-label="Close">×</button></header>
        <div class="msgs">${notes.length ? notes.map(n => `<div class="msg"><div class="by"><span><b style="text-transform:capitalize">${esc(nameOf(n.author))}</b> · ${new Date(n.created_at).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>${n.author === S.user.email ? `<button class="del" data-id="${n.id}">Delete</button>` : ""}</div>${esc(n.body)}</div>`).join("") : `<p class="plain">No notes yet. Share how you'd structure it, a doubt, or feedback after a mock.</p>`}</div>
        <form id="f-form"><textarea class="inp" id="f-body" rows="3" placeholder="Write to your group" required maxlength="4000"></textarea><button class="btn-solid" type="submit">Post</button></form>`;
      $(".x", dr).addEventListener("click", close);
      $("#f-group", dr).addEventListener("change", e => { gid = e.target.value; localStorage.setItem("ssb-group", gid); draw(); });
      $$(".del", dr).forEach(b => b.addEventListener("click", async () => { if (await guard(() => API.deleteNote(b.dataset.id))) draw(); }));
      $("#f-form", dr).addEventListener("submit", async e => {
        e.preventDefault();
        const body = $("#f-body", dr).value.trim(); if (!body) return;
        if (await guard(() => API.addNote(gid, c.slug, body))) draw();
      });
      const m = $(".msgs", dr); m.scrollTop = m.scrollHeight;
    };
    draw();
  }

  // ================= DASHBOARD =================
  async function renderDashboard() {
    setNav("dashboard");
    document.title = "Dashboard · SSB Case Repository";
    await refreshGroups().catch(() => {});
    const total = S.cases.length, done = S.cases.filter(c => S.done.has(c.slug));
    const pct = total ? Math.round(done.length / total * 100) : 0;
    const groupData = await Promise.all(S.groups.map(g => API.getGroup(g.id).catch(() => null)));
    const today = new Date().toISOString().slice(0, 10);
    const upcoming = groupData.filter(Boolean).flatMap(d => d.sessions.filter(s => s.status === "planned").map(s => ({ ...s, gname: d.group.name })))
      .filter(s => s.interviewer === S.user.email || s.candidate === S.user.email || !s.interviewer)
      .sort((a, b) => (a.scheduled_on || "9").localeCompare(b.scheduled_on || "9")).slice(0, 6);
    const todo = S.cases.filter(c => !S.done.has(c.slug)).sort((a, b) => lvl(a.level) - lvl(b.level) || a.idx - b.idx).slice(0, 5);

    app.innerHTML = `<div class="wrap">
      <section class="page-head"><div class="eyebrow">Dashboard</div><h1 style="text-transform:capitalize">Hi, ${esc(S.user.name.split(" ")[0])}</h1><p>Your case prep at a glance.</p></section>
      <div class="stats">
        <div class="stat"><b>${done.length}</b><span>Cases practised</span></div>
        <div class="stat"><b>${pct}%</b><span>Of the repository</span></div>
        <div class="stat"><b>${S.groups.length}</b><span>Groups</span></div>
        <div class="stat"><b>${upcoming.filter(s => s.scheduled_on && s.scheduled_on >= today).length}</b><span>Upcoming mocks</span></div>
      </div>
      <div class="grid-2">
        <div class="box"><h2>By framework</h2><p class="note">How much of each type you've covered.</p>
          ${TYPES.map(t => { const all = S.cases.filter(c => c.type === t).length; const d = done.filter(c => c.type === t).length; return all ? `<div class="typebar"><span>${esc(t)}</span><div class="track"><div class="fill" style="width:${all ? d / all * 100 : 0}%"></div></div><span class="n">${d}/${all}</span></div>` : ""; }).join("")}
        </div>
        <div class="box"><h2>Up next</h2><p class="note">Your planned group mocks.</p>
          <div class="list">${upcoming.length ? upcoming.map(s => { const cs = caseBy(s.case_slug); return `<a class="li" href="#/group/${s.group_id}"><div><div class="t1">${esc(cs?.title || s.case_slug)}</div><div class="t2">${esc(s.gname)} · ${s.interviewer ? `<span style="text-transform:capitalize">${esc(nameOf(s.interviewer))}</span> interviews <span style="text-transform:capitalize">${esc(nameOf(s.candidate))}</span>` : "Roles not set"}</div></div><span class="cap">${fmtDate(s.scheduled_on)}</span></a>`; }).join("") : `<p class="plain">Nothing planned. <a href="#/practice">Plan a mock with your group</a>.</p>`}</div>
        </div>
        <div class="box"><h2>Try next</h2><p class="note">Cases you haven't done, easiest first.</p>
          <div class="list">${todo.map(c => `<a class="li" href="#/case/${encodeURIComponent(c.slug)}"><div><div class="t1">${esc(c.title)}</div><div class="t2">${esc(c.type)} · ${esc(c.industry || "")}</div></div>${dots(c.level)}</a>`).join("") || `<p class="plain">You've done them all.</p>`}</div>
        </div>
        <div class="box"><h2>My groups</h2><p class="note">Up to ${CFG.MAX_GROUP_SIZE} people each.</p>
          <div class="list">${S.groups.map(g => `<a class="li" href="#/group/${g.id}"><div><div class="t1">${esc(g.name)}</div><div class="t2">${g.members.length}/${CFG.MAX_GROUP_SIZE} members</div></div><div class="faces">${g.members.map(m => avatar(m.email)).join("")}</div></a>`).join("") || `<p class="plain">No groups yet. <a href="#/practice">Create one</a>.</p>`}</div>
        </div>
      </div></div>`;
  }

  // ================= PRACTICE (groups) =================
  async function renderPractice() {
    setNav("practice");
    document.title = "Practice · SSB Case Repository";
    await refreshGroups().catch(e => toast(e.message, true));
    const max = CFG.MAX_GROUP_SIZE;
    app.innerHTML = `<div class="wrap">
      <section class="page-head"><div class="eyebrow">Practice</div><h1>Practice groups</h1><p>Make a group of up to ${max} batchmates. Plan mocks, track each other's progress and discuss cases in the forum.</p></section>
      <div class="grid-2">
        <div class="box"><h2>Your groups</h2><p class="note">${S.groups.length ? "Open one to plan mocks." : "You're not in a group yet."}</p>
          <div class="gcards">${S.groups.map(g => `<a class="gcard" href="#/group/${g.id}"><h3>${esc(g.name)}</h3><div class="cap" style="margin-bottom:10px">${g.members.length}/${max} members${g.members.find(m => m.email === S.user.email)?.role === "owner" ? " · You own this" : ""}</div><div class="faces">${g.members.map(m => avatar(m.email)).join("")}</div></a>`).join("")}</div>
        </div>
        <div class="box"><h2>Create a group</h2><p class="note">Only ${DOMAIN} emails. You count as one of the ${max}.</p>
          <form id="g-form" class="form-grid">
            <div class="field full"><label for="g-name">Group name</label><input id="g-name" required maxlength="60" placeholder="e.g. Section B consulting"></div>
            ${Array.from({ length: max - 1 }, (_, i) => `<div class="field full"><label for="g-m${i}">Member ${i + 2}</label><input id="g-m${i}" class="g-mail" type="email" placeholder="name${DOMAIN}"></div>`).join("")}
            <div class="full err" id="g-err"></div>
            <div class="full"><button class="btn-solid" type="submit">Create group</button></div>
          </form>
        </div>
      </div></div>`;
    $("#g-form").addEventListener("submit", async e => {
      e.preventDefault();
      const emails = $$(".g-mail").map(i => i.value.trim()).filter(Boolean);
      const bad = emails.find(m => !API.isAllowed(m));
      if (bad) return $("#g-err").textContent = `${bad} isn't an ${DOMAIN} email.`;
      const id = await guard(() => API.createGroup($("#g-name").value, emails), "Group created");
      if (id && id !== true) { await refreshGroups(); location.hash = "#/group/" + id; }
    });
  }

  async function renderGroup(id) {
    setNav("practice");
    const d = await API.getGroup(id).catch(e => (toast(e.message, true), null));
    if (!d) { app.innerHTML = `<div class="wrap"><a class="crumb" href="#/practice">‹ Practice</a><div class="empty"><h3>Group not found</h3><p>You may have been removed from it.</p></div></div>`; return; }
    localStorage.setItem("ssb-group", id);
    document.title = `${d.group.name} · SSB Case Repository`;
    const max = CFG.MAX_GROUP_SIZE;
    const iOwn = d.members.some(m => m.email === S.user.email && m.role === "owner");
    const full = d.members.length >= max;
    const opt = (v, label) => `<option value="${esc(v)}">${esc(label)}</option>`;
    const memberOpts = d.members.map(m => opt(m.email, nameOf(m.email))).join("");
    const caseOpts = TYPES.map(t => { const cs = S.cases.filter(c => c.type === t); return cs.length ? `<optgroup label="${esc(t)}">${cs.map(c => opt(c.slug, c.title + (S.done.has(c.slug) ? " ✓" : ""))).join("")}</optgroup>` : ""; }).join("");

    app.innerHTML = `<div class="wrap">
      <a class="crumb" href="#/practice">‹ Practice</a>
      <section class="page-head"><div class="eyebrow">Group · ${d.members.length}/${max}</div><h1>${esc(d.group.name)}</h1></section>
      <div class="grid-2">
        <div class="box"><h2>Practice plan</h2><p class="note">Who interviews whom, on which case, when.</p>
          <form id="s-form" class="inline-form">
            <div class="field"><label for="s-case">Case</label><select id="s-case" required>${caseOpts}</select></div>
            <div class="field"><label for="s-int">Interviewer</label><select id="s-int">${memberOpts}</select></div>
            <div class="field"><label for="s-cand">Candidate</label><select id="s-cand">${memberOpts}</select></div>
            <div class="field"><label for="s-date">Date</label><input id="s-date" type="date"></div>
            <button class="btn-solid" type="submit" style="padding:12px 18px">Add</button>
          </form>
          <div class="list" style="margin-top:12px">${d.sessions.length ? d.sessions.map(s => { const cs = caseBy(s.case_slug); return `<div class="sess ${s.status}">
              <div class="date">${fmtDate(s.scheduled_on)}<small>${s.status === "done" ? "Done" : "Planned"}</small></div>
              <div><a href="#/case/${encodeURIComponent(s.case_slug)}" style="font-weight:600">${esc(cs?.title || s.case_slug)}</a>
                <div class="t2" style="font-size:13px;color:var(--ink-soft)"><span style="text-transform:capitalize">${esc(nameOf(s.interviewer))}</span> interviews <span style="text-transform:capitalize">${esc(nameOf(s.candidate))}</span></div>
                ${s.feedback ? `<div style="margin-top:6px;font-size:14px"><b>Feedback:</b> ${esc(s.feedback)}</div>` : ""}</div>
              <div class="acts">${s.status === "planned" ? `<button class="link-btn" data-done="${s.id}">Mark done</button>` : ""}<button class="link-btn" data-fb="${s.id}">${s.feedback ? "Edit" : "Add"} feedback</button><button class="link-btn danger" data-del="${s.id}">Remove</button></div>
            </div>`; }).join("") : `<p class="plain">No mocks planned yet.</p>`}</div>
        </div>
        <div class="box"><h2>Members</h2><p class="note">${full ? `Full: ${max} of ${max}.` : `${max - d.members.length} spot${max - d.members.length === 1 ? "" : "s"} left.`}</p>
          ${d.members.map(m => `<div class="member">${avatar(m.email, m.avatar)}<div class="grow"><div class="nm">${esc(m.name)} ${m.role === "owner" ? '<span class="tag dark">Owner</span>' : ""}</div><div class="em">${esc(m.email)}${m.joined ? "" : " · hasn't signed in yet"}</div></div>
            ${m.email === S.user.email && !iOwn ? `<button class="link-btn danger" data-leave="1">Leave</button>` : ""}${iOwn && m.email !== S.user.email ? `<button class="link-btn danger" data-rm="${esc(m.email)}">Remove</button>` : ""}</div>`).join("")}
          ${iOwn && !full ? `<form id="m-form" class="email-row" style="margin-top:14px"><input class="inp" id="m-mail" type="email" placeholder="name${DOMAIN}" required><button class="btn-out" type="submit">Add</button></form>` : ""}
          ${iOwn ? `<div style="margin-top:18px;display:flex;gap:16px"><button class="link-btn" id="g-rename">Rename group</button><button class="link-btn danger" id="g-delete">Delete group</button></div>` : ""}
        </div>
        <div class="box" style="grid-column:1/-1"><h2>Progress board</h2><p class="note">Cases each member has marked practised.</p>
          <div style="overflow-x:auto"><table class="board"><thead><tr><th>Member</th>${TYPES.map(t => `<th>${esc(t)}</th>`).join("")}<th>Total</th><th>Last practised</th></tr></thead><tbody>
          ${d.members.map(m => { const p = d.progress[m.email] || []; const set = new Set(p.map(x => x.case_slug)); const last = p.sort((a, b) => (b.done_at || "").localeCompare(a.done_at || ""))[0];
            return `<tr><td style="text-transform:capitalize;font-weight:500">${esc(nameOf(m.email))}</td>${TYPES.map(t => `<td>${S.cases.filter(c => c.type === t && set.has(c.slug)).length}</td>`).join("")}<td><b>${set.size}</b></td><td>${last ? esc(caseBy(last.case_slug)?.title || last.case_slug) : "—"}</td></tr>`; }).join("")}
          </tbody></table></div>
        </div>
      </div></div>`;

    const again = () => renderGroup(id);
    if (d.members[1]) $("#s-cand").value = d.members[1].email;
    $("#s-form").addEventListener("submit", async e => {
      e.preventDefault();
      if (await guard(() => API.addSession(id, { case_slug: $("#s-case").value, interviewer: $("#s-int").value, candidate: $("#s-cand").value, scheduled_on: $("#s-date").value || null }), "Mock added")) again();
    });
    $$("[data-done]").forEach(b => b.addEventListener("click", async () => { if (await guard(() => API.updateSession(b.dataset.done, { status: "done" }))) again(); }));
    $$("[data-fb]").forEach(b => b.addEventListener("click", async () => {
      const cur = d.sessions.find(s => s.id === b.dataset.fb)?.feedback || "";
      const fb = prompt("Feedback for this mock", cur); if (fb === null) return;
      if (await guard(() => API.updateSession(b.dataset.fb, { feedback: fb.trim() || null }))) again();
    }));
    $$("[data-del]").forEach(b => b.addEventListener("click", async () => { if (confirm("Remove this mock from the plan?") && await guard(() => API.deleteSession(b.dataset.del))) again(); }));
    $$("[data-rm]").forEach(b => b.addEventListener("click", async () => { if (confirm(`Remove ${b.dataset.rm} from the group?`) && await guard(() => API.removeMember(id, b.dataset.rm), "Removed")) again(); }));
    $("[data-leave]")?.addEventListener("click", async () => { if (confirm("Leave this group?") && await guard(() => API.removeMember(id, S.user.email), "You left the group")) { await refreshGroups(); location.hash = "#/practice"; } });
    $("#m-form")?.addEventListener("submit", async e => {
      e.preventDefault();
      if (await guard(() => API.addMember(id, $("#m-mail").value), "Added")) again();
    });
    $("#g-rename")?.addEventListener("click", async () => { const n = prompt("New group name", d.group.name); if (n && n.trim() && await guard(() => API.renameGroup(id, n.trim()))) { await refreshGroups(); again(); } });
    $("#g-delete")?.addEventListener("click", async () => { if (confirm("Delete this group for everyone? Its plan and forum notes go too.") && await guard(() => API.deleteGroup(id), "Group deleted")) { await refreshGroups(); location.hash = "#/practice"; } });
  }

  // ================= CONTRIBUTE =================
  function renderContribute() {
    setNav("");
    document.title = "Add a case · SSB Case Repository";
    app.innerHTML = `<div class="wrap" style="max-width:980px">
      <section class="page-head"><div class="eyebrow">Contribute</div><h1>Add a case</h1><p>Got a case in an interview? Write it up. An admin reviews it, then it goes live for everyone at SSB.</p></section>
      <form id="c-form" class="form-grid" style="margin-top:24px">
        <div class="field"><label for="c-title">Case title *</label><input id="c-title" required maxlength="120"></div>
        <div class="field"><label for="c-type">Type</label><select id="c-type">${TYPES.map(t => `<option>${t}</option>`).join("")}</select></div>
        <div class="field"><label for="c-ind">Industry</label><input id="c-ind" placeholder="e.g. FMCG"></div>
        <div class="field"><label for="c-co">Company</label><input id="c-co" placeholder="e.g. Bain & Company"></div>
        <div class="field"><label for="c-lvl">Level</label><select id="c-lvl">${LEVELS.map(l => `<option ${l === "Medium" ? "selected" : ""}>${l}</option>`).join("")}</select></div>
        <div class="field"><label for="c-round">Round</label><input id="c-round" placeholder="e.g. Partner"></div>
        <div class="field full"><label for="c-walk">Walkthrough *</label><span class="hint">One line per turn. Start with <b>I:</b> (interviewer) or <b>C:</b> (candidate). Lines starting with <b>-</b> become numbered points.</span>
          <textarea id="c-walk" rows="10" required placeholder="I: Your client is a soap maker whose profits fell 15%...&#10;C: Is the drop across all regions?&#10;I: Only in the north.&#10;C: I'd look at three buckets:&#10;- Price&#10;- Volume&#10;- Mix"></textarea></div>
        <div class="field full"><label for="c-tree">Drill-down tree</label><span class="hint">One node per line, indent children by two spaces.</span>
          <textarea id="c-tree" rows="7" placeholder="Profits&#10;  Revenue&#10;    Price&#10;    Volume&#10;  Costs"></textarea></div>
        <div class="field"><label for="c-s">Short-term recommendations</label><textarea id="c-s" rows="4" placeholder="One per line"></textarea></div>
        <div class="field"><label for="c-l">Long-term recommendations</label><textarea id="c-l" rows="4" placeholder="One per line"></textarea></div>
        <div class="field"><label for="c-q">Questions to ask</label><textarea id="c-q" rows="4" placeholder="One per line"></textarea></div>
        <div class="field"><label for="c-k">Keep in mind</label><textarea id="c-k" rows="4" placeholder="One per line"></textarea></div>
        <div class="field full"><label for="c-b">Brownie points</label><textarea id="c-b" rows="3" placeholder="One per line"></textarea></div>
        <div class="full"><button class="btn-solid" type="submit">Submit for review</button></div>
      </form></div>`;
    $("#c-form").addEventListener("submit", async e => {
      e.preventDefault();
      const v = id => $("#" + id).value.trim();
      const lines = id => v(id).split("\n").map(s => s.trim()).filter(Boolean);
      const walkthrough = [];
      for (const line of v("c-walk").split("\n").map(s => s.trim()).filter(Boolean)) {
        const m = line.match(/^([IC])\s*:\s*(.*)$/i);
        if (m) walkthrough.push({ who: m[1].toLowerCase(), text: m[2] });
        else if (/^-\s*/.test(line) && walkthrough.length) (walkthrough.at(-1).list ||= []).push(line.replace(/^-\s*/, ""));
        else if (walkthrough.length) walkthrough.at(-1).text += " " + line;
        else walkthrough.push({ who: "i", text: line });
      }
      const s = lines("c-s"), l = lines("c-l");
      const title = v("c-title");
      const c = {
        slug: title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") + "-" + Date.now().toString(36).slice(-4),
        title, type: v("c-type"), industry: v("c-ind"), company: v("c-co"), level: v("c-lvl"), round: v("c-round"),
        added: new Date().toISOString().slice(0, 10), isNew: true, walkthrough, tree: parseTree($("#c-tree").value),
        tables: s.length || l.length ? [{ label: "Recommendations", columns: ["Short-term", "Long-term"], rows: [[s, l]] }] : [],
        questions: lines("c-q"), keepInMind: lines("c-k"), brownie: lines("c-b")
      };
      if (await guard(() => API.submitCase(c), "Submitted. An admin will review it.")) { await afterLogin(); location.hash = "#/repository"; }
    });
  }
  function parseTree(text) {
    const rows = text.split("\n").filter(l => l.trim()).map(l => ({ d: Math.floor(l.match(/^\s*/)[0].replace(/\t/g, "  ").length / 2), label: l.trim() }));
    if (!rows.length) return null;
    const root = { label: rows[0].label }, stack = [{ n: root, d: rows[0].d }];
    for (const r of rows.slice(1)) {
      while (stack.length > 1 && stack.at(-1).d >= r.d) stack.pop();
      const n = { label: r.label }; (stack.at(-1).n.children ||= []).push(n); stack.push({ n, d: r.d });
    }
    return root;
  }

  // ================= ADMIN =================
  async function renderAdmin() {
    setNav("");
    if (!S.user.isAdmin) { app.innerHTML = `<div class="wrap"><div class="empty"><h3>Admins only</h3><p>Ask an admin to add your email to the <b>admins</b> table.</p></div></div>`; return; }
    document.title = "Admin · SSB Case Repository";
    const ov = await API.overview().catch(() => ({}));
    const pending = S.cases.filter(c => c.status === "pending");
    app.innerHTML = `<div class="wrap">
      <section class="page-head"><div class="eyebrow">Admin</div><h1>Admin</h1><p>Review submitted cases and import cases. Everything else lives in the Supabase dashboard (see BACKEND.md).</p></section>
      <div class="stats">
        <div class="stat"><b>${ov.live_cases ?? "—"}</b><span>Live cases</span></div>
        <div class="stat"><b>${ov.cases_waiting_review ?? "—"}</b><span>Waiting review</span></div>
        <div class="stat"><b>${ov.people_signed_up ?? "—"}</b><span>People signed up</span></div>
        <div class="stat"><b>${ov.groups ?? "—"}</b><span>Groups</span></div>
      </div>
      <div class="grid-2">
        <div class="box"><h2>Waiting for review</h2><p class="note">Approve to publish, reject to hide.</p>
          <div class="list">${pending.length ? pending.map(c => `<div class="li"><div><a class="t1" href="#/case/${encodeURIComponent(c.slug)}">${esc(c.title)}</a><div class="t2">${esc(c.type)} · by ${esc(c.submittedBy || "")}</div></div><div style="display:flex;gap:12px"><button class="link-btn" data-ok="${esc(c.slug)}">Approve</button><button class="link-btn danger" data-no="${esc(c.slug)}">Reject</button></div></div>`).join("") : `<p class="plain">Nothing waiting.</p>`}</div>
        </div>
        <div class="box"><h2>Import cases</h2><p class="note">Pick the <b>seed/cases.json</b> file made by the importer. Existing cases are updated, new ones added.</p>
          <input type="file" id="imp-file" accept=".json,application/json" class="inp">
          <div style="margin-top:12px"><button class="btn-solid" id="imp-go">Import</button></div>
          <p class="plain" id="imp-msg" style="margin-top:10px"></p>
        </div>
      </div></div>`;
    $$("[data-ok]").forEach(b => b.addEventListener("click", async () => { if (await guard(() => API.setCaseStatus(b.dataset.ok, "live"), "Published")) { await afterLogin(); renderAdmin(); } }));
    $$("[data-no]").forEach(b => b.addEventListener("click", async () => { if (await guard(() => API.setCaseStatus(b.dataset.no, "rejected"), "Rejected")) { await afterLogin(); renderAdmin(); } }));
    $("#imp-go").addEventListener("click", async () => {
      const f = $("#imp-file").files[0]; if (!f) return toast("Choose the file first", true);
      let list; try { list = JSON.parse(await f.text()); if (!Array.isArray(list)) throw 0; } catch { return toast("That isn't a cases.json file", true); }
      $("#imp-go").disabled = true; $("#imp-msg").textContent = `Importing ${list.length} cases…`;
      const n = await guard(() => API.importCases(list.map(c => ({ ...c, position: c.order, sourceUrl: c.source?.url }))));
      $("#imp-go").disabled = false;
      if (n) { $("#imp-msg").textContent = `Done: ${n} cases imported.`; await afterLogin(); }
      else $("#imp-msg").textContent = "";
    });
  }

  // ================= ABOUT =================
  function renderAbout() {
    setNav("");
    document.title = "How it works · SSB Case Repository";
    app.innerHTML = `<div class="wrap"><section class="page-head"><div class="eyebrow">About</div><h1>How it works</h1></section>
      <div class="prose">
        <h2>Repository</h2><p>Every case has a <b>walkthrough</b> (the interview as it happened) and a <b>drill-down</b> (the structure as a tree, plus recommendations). Use <b>Practice mode</b> to hide the candidate's answers until you've tried.</p>
        <h2>Practice groups</h2><p>Make a group of up to ${CFG.MAX_GROUP_SIZE} SSB batchmates. Plan mocks (who interviews whom, on which case), leave feedback, and see each other's progress. Each case has a <b>Forum</b> that only your group can read.</p>
        <h2>Who can get in</h2><p>Only <b>${DOMAIN}</b> accounts. The database rejects any other email, and every table is locked so only signed-in SSB users can read it.</p>
        <h2>Add a case</h2><p>Use <a href="#/contribute">Add a case</a>. An admin approves it before it goes live.</p>
      </div></div>`;
  }

  boot();
})();
