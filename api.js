// The data layer. The website only ever talks to the backend through window.API.
// Two versions with the same functions:
//   - SupabaseAPI: the real backend (used when config.js has a URL and key)
//   - DemoAPI:     stores everything in this browser, for trying the site locally
(() => {
  "use strict";
  const CFG = window.SSB_CONFIG;
  const DOMAIN = "@" + CFG.ALLOWED_DOMAIN;
  const MAX = CFG.MAX_GROUP_SIZE;
  const isAllowed = email => typeof email === "string" && email.trim().toLowerCase().endsWith(DOMAIN);

  // database row  <->  object the site uses
  const fromRow = r => ({
    slug: r.slug, title: r.title, type: r.type, industry: r.industry, company: r.company,
    level: r.level, round: r.round, position: r.position, isNew: r.is_new, added: r.added_on,
    walkthrough: r.walkthrough || [], tree: r.tree, tables: r.tables || [],
    questions: r.questions || [], keepInMind: r.keep_in_mind || [], brownie: r.brownie || [],
    fallbackText: r.fallback_text, sourceUrl: r.source_url, status: r.status, submittedBy: r.submitted_by
  });
  const toRow = c => ({
    slug: c.slug, title: c.title, type: c.type || null, industry: c.industry || null,
    company: c.company || null, level: c.level || null, round: c.round || null,
    position: c.position ?? c.order ?? null, is_new: !!c.isNew, added_on: c.added || null,
    walkthrough: c.walkthrough || [], tree: c.tree || null, tables: c.tables || [],
    questions: c.questions || [], keep_in_mind: c.keepInMind || [], brownie: c.brownie || [],
    fallback_text: c.fallbackText || null, source_url: c.sourceUrl || c.source?.url || null,
    status: c.status || "live", submitted_by: c.submittedBy || null
  });
  const fail = msg => { throw new Error(msg); };

  // ===================================================================
  // Real backend
  // ===================================================================
  function SupabaseAPI() {
    const sb = window.supabase.createClient(CFG.SUPABASE_URL, CFG.SUPABASE_ANON_KEY);
    const check = ({ data, error }) => { if (error) fail(error.message); return data; };
    let me = null;

    const loadUser = async session => {
      const u = session?.user;
      if (!u) return (me = null);
      if (!isAllowed(u.email)) { await sb.auth.signOut(); return (me = null); }
      const { data } = await sb.from("admins").select("email").eq("email", u.email.toLowerCase()).maybeSingle();
      me = {
        email: u.email.toLowerCase(),
        name: u.user_metadata?.full_name || u.user_metadata?.name || u.email.split("@")[0],
        avatar: u.user_metadata?.avatar_url || null,
        isAdmin: !!data
      };
      return me;
    };

    return {
      mode: "live",
      async currentUser() { const { data } = await sb.auth.getSession(); return loadUser(data.session); },
      onAuthChange(cb) { sb.auth.onAuthStateChange((_e, s) => loadUser(s).then(cb)); },
      async signInWithGoogle() {
        check(await sb.auth.signInWithOAuth({
          provider: "google",
          options: { redirectTo: location.origin + location.pathname, queryParams: { hd: CFG.ALLOWED_DOMAIN, prompt: "select_account" } }
        }));
      },
      async signInWithEmail(email) {
        if (!isAllowed(email)) fail(`Use your ${DOMAIN} email`);
        check(await sb.auth.signInWithOtp({ email: email.trim().toLowerCase(), options: { emailRedirectTo: location.origin + location.pathname } }));
      },
      async signOut() { await sb.auth.signOut(); me = null; },

      // cases
      async listCases() { return check(await sb.from("cases").select("*").order("position", { nullsFirst: false })).map(fromRow); },
      async submitCase(c) { check(await sb.from("cases").insert(toRow({ ...c, status: "pending", submittedBy: me.email }))); },
      async setCaseStatus(slug, status) { check(await sb.from("cases").update({ status, updated_at: new Date().toISOString() }).eq("slug", slug)); },
      async deleteCase(slug) { check(await sb.from("cases").delete().eq("slug", slug)); },
      async importCases(list) {
        const rows = list.map(c => toRow({ ...c, status: "live" }));
        for (let i = 0; i < rows.length; i += 25) check(await sb.from("cases").upsert(rows.slice(i, i + 25), { onConflict: "slug" }));
        return rows.length;
      },
      async overview() { return check(await sb.from("admin_overview").select("*").single()); },

      // my progress
      async myProgress() { return check(await sb.from("progress").select("case_slug").eq("email", me.email)).map(r => r.case_slug); },
      async setDone(slug, on) {
        if (on) check(await sb.from("progress").upsert({ email: me.email, case_slug: slug }));
        else check(await sb.from("progress").delete().eq("email", me.email).eq("case_slug", slug));
      },

      // groups
      async myGroups() {
        const mine = check(await sb.from("group_members").select("group_id").eq("email", me.email)).map(r => r.group_id);
        if (!mine.length) return [];
        const groups = check(await sb.from("groups").select("*").in("id", mine).order("created_at"));
        const members = check(await sb.from("group_members").select("group_id,email,role").in("group_id", mine));
        return groups.map(g => ({ ...g, members: members.filter(m => m.group_id === g.id) }));
      },
      async createGroup(name, emails) {
        const list = emails.map(e => e.trim().toLowerCase()).filter(Boolean);
        const bad = list.find(e => !isAllowed(e));
        if (bad) fail(`${bad} is not an ${DOMAIN} email`);
        if (new Set([me.email, ...list]).size > MAX) fail(`A group can have at most ${MAX} people, including you`);
        return check(await sb.rpc("create_group", { group_name: name, member_emails: list }));
      },
      async getGroup(id) {
        const group = check(await sb.from("groups").select("*").eq("id", id).maybeSingle());
        if (!group) return null;
        const members = check(await sb.from("group_members").select("email,role,added_at").eq("group_id", id).order("added_at"));
        const emails = members.map(m => m.email);
        const profiles = check(await sb.from("profiles").select("email,full_name,avatar_url").in("email", emails));
        const prog = check(await sb.from("progress").select("email,case_slug,done_at").in("email", emails));
        const sessions = check(await sb.from("group_sessions").select("*").eq("group_id", id).order("scheduled_on", { nullsFirst: false }));
        return {
          group,
          members: members.map(m => { const p = profiles.find(x => x.email === m.email); return { ...m, name: p?.full_name || m.email.split("@")[0], avatar: p?.avatar_url, joined: !!p }; }),
          progress: Object.fromEntries(emails.map(e => [e, prog.filter(p => p.email === e)])),
          sessions
        };
      },
      async addMember(gid, email) {
        email = email.trim().toLowerCase();
        if (!isAllowed(email)) fail(`Only ${DOMAIN} emails can be added`);
        check(await sb.from("group_members").insert({ group_id: gid, email }));
      },
      async removeMember(gid, email) { check(await sb.from("group_members").delete().eq("group_id", gid).eq("email", email)); },
      async renameGroup(gid, name) { check(await sb.from("groups").update({ name }).eq("id", gid)); },
      async deleteGroup(gid) { check(await sb.from("groups").delete().eq("id", gid)); },
      async addSession(gid, s) { check(await sb.from("group_sessions").insert({ group_id: gid, ...s })); },
      async updateSession(id, patch) { check(await sb.from("group_sessions").update(patch).eq("id", id)); },
      async deleteSession(id) { check(await sb.from("group_sessions").delete().eq("id", id)); },
      async notes(gid, slug) { return check(await sb.from("group_notes").select("*").eq("group_id", gid).eq("case_slug", slug).order("created_at")); },
      async addNote(gid, slug, body) { check(await sb.from("group_notes").insert({ group_id: gid, case_slug: slug, body })); },
      async deleteNote(id) { check(await sb.from("group_notes").delete().eq("id", id)); }
    };
  }

  // ===================================================================
  // Demo backend (browser only). Mirrors the database rules.
  // ===================================================================
  function DemoAPI() {
    const KEY = "ssb-demo-db";
    const load = () => JSON.parse(localStorage.getItem(KEY) || '{"progress":[],"groups":[],"members":[],"sessions":[],"notes":[],"cases":[]}');
    const save = db => localStorage.setItem(KEY, JSON.stringify(db));
    const uid = () => Math.random().toString(36).slice(2, 10);
    let me = JSON.parse(localStorage.getItem("ssb-demo-user") || "null");
    let listeners = [];
    let seed = null;
    const inGroup = (db, gid) => db.members.some(m => m.group_id === gid && m.email === me.email);
    const owns = (db, gid) => db.members.some(m => m.group_id === gid && m.email === me.email && m.role === "owner");
    const setMe = u => { me = u; localStorage.setItem("ssb-demo-user", JSON.stringify(u)); listeners.forEach(f => f(u)); };

    return {
      mode: "demo",
      async currentUser() { return me; },
      onAuthChange(cb) { listeners.push(cb); },
      async signInWithGoogle() { fail("Google sign-in works once the backend is connected. In demo mode, use the email box."); },
      async signInWithEmail(email) {
        if (!isAllowed(email)) fail(`Use your ${DOMAIN} email`);
        email = email.trim().toLowerCase();
        setMe({ email, name: email.split("@")[0].replace(/[._]/g, " "), avatar: null, isAdmin: true });
        return "signed-in";
      },
      async signOut() { localStorage.removeItem("ssb-demo-user"); setMe(null); },

      async listCases() {
        if (!seed) {
          try { seed = await (await fetch("seed/cases.json", { cache: "no-store" })).json(); } catch { seed = []; }
        }
        const db = load();
        const extra = db.cases.filter(c => c.status === "live" || c.submittedBy === me.email || me.isAdmin);
        const slugs = new Set(extra.map(c => c.slug));
        return [...seed.filter(c => !slugs.has(c.slug)).map(c => ({ ...c, position: c.order, sourceUrl: c.source?.url, status: "live" })), ...extra];
      },
      async submitCase(c) { const db = load(); db.cases.push({ ...c, status: "pending", submittedBy: me.email }); save(db); },
      async setCaseStatus(slug, status) { const db = load(); const c = db.cases.find(x => x.slug === slug); if (c) c.status = status; save(db); },
      async deleteCase(slug) { const db = load(); db.cases = db.cases.filter(x => x.slug !== slug); save(db); },
      async importCases(list) { const db = load(); const s = new Set(list.map(c => c.slug)); db.cases = [...db.cases.filter(c => !s.has(c.slug)), ...list.map(c => ({ ...c, status: "live" }))]; save(db); return list.length; },
      async overview() {
        const db = load(); const cases = await this.listCases();
        return { live_cases: cases.filter(c => c.status === "live").length, cases_waiting_review: cases.filter(c => c.status === "pending").length, people_signed_up: 1, groups: db.groups.length, cases_practised: db.progress.length };
      },

      async myProgress() { return load().progress.filter(p => p.email === me.email).map(p => p.case_slug); },
      async setDone(slug, on) {
        const db = load();
        db.progress = db.progress.filter(p => !(p.email === me.email && p.case_slug === slug));
        if (on) db.progress.push({ email: me.email, case_slug: slug, done_at: new Date().toISOString() });
        save(db);
      },

      async myGroups() {
        const db = load();
        return db.groups.filter(g => inGroup(db, g.id)).map(g => ({ ...g, members: db.members.filter(m => m.group_id === g.id) }));
      },
      async createGroup(name, emails) {
        const list = [...new Set(emails.map(e => e.trim().toLowerCase()).filter(e => e && e !== me.email))];
        const bad = list.find(e => !isAllowed(e));
        if (bad) fail(`${bad} is not an ${DOMAIN} email`);
        if (list.length + 1 > MAX) fail(`A group can have at most ${MAX} people, including you`);
        if (!name.trim()) fail("Give the group a name");
        const db = load(); const id = uid();
        db.groups.push({ id, name: name.trim(), created_by: me.email, created_at: new Date().toISOString() });
        db.members.push({ group_id: id, email: me.email, role: "owner", added_at: new Date().toISOString() });
        list.forEach(e => db.members.push({ group_id: id, email: e, role: "member", added_at: new Date().toISOString() }));
        save(db); return id;
      },
      async getGroup(id) {
        const db = load();
        const group = db.groups.find(g => g.id === id);
        if (!group || !inGroup(db, id)) return null;
        const members = db.members.filter(m => m.group_id === id).map(m => ({ ...m, name: m.email.split("@")[0].replace(/[._]/g, " "), avatar: null, joined: m.email === me.email }));
        return {
          group, members,
          progress: Object.fromEntries(members.map(m => [m.email, db.progress.filter(p => p.email === m.email)])),
          sessions: db.sessions.filter(s => s.group_id === id).sort((a, b) => (a.scheduled_on || "9").localeCompare(b.scheduled_on || "9"))
        };
      },
      async addMember(gid, email) {
        email = email.trim().toLowerCase();
        const db = load();
        if (!owns(db, gid)) fail("Only the group owner can add people");
        if (!isAllowed(email)) fail(`Only ${DOMAIN} emails can be added`);
        if (db.members.some(m => m.group_id === gid && m.email === email)) fail("Already in the group");
        if (db.members.filter(m => m.group_id === gid).length >= MAX) fail(`A group can have at most ${MAX} members`);
        db.members.push({ group_id: gid, email, role: "member", added_at: new Date().toISOString() }); save(db);
      },
      async removeMember(gid, email) {
        const db = load();
        if (!owns(db, gid) && email !== me.email) fail("Only the owner can remove others");
        db.members = db.members.filter(m => !(m.group_id === gid && m.email === email)); save(db);
      },
      async renameGroup(gid, name) { const db = load(); if (!owns(db, gid)) fail("Only the owner can rename"); db.groups.find(g => g.id === gid).name = name; save(db); },
      async deleteGroup(gid) {
        const db = load(); if (!owns(db, gid)) fail("Only the owner can delete the group");
        db.groups = db.groups.filter(g => g.id !== gid); db.members = db.members.filter(m => m.group_id !== gid);
        db.sessions = db.sessions.filter(s => s.group_id !== gid); db.notes = db.notes.filter(n => n.group_id !== gid); save(db);
      },
      async addSession(gid, s) { const db = load(); db.sessions.push({ id: uid(), group_id: gid, status: "planned", created_by: me.email, created_at: new Date().toISOString(), ...s }); save(db); },
      async updateSession(id, patch) { const db = load(); Object.assign(db.sessions.find(s => s.id === id), patch); save(db); },
      async deleteSession(id) { const db = load(); db.sessions = db.sessions.filter(s => s.id !== id); save(db); },
      async notes(gid, slug) { return load().notes.filter(n => n.group_id === gid && n.case_slug === slug); },
      async addNote(gid, slug, body) { const db = load(); db.notes.push({ id: uid(), group_id: gid, case_slug: slug, author: me.email, body, created_at: new Date().toISOString() }); save(db); },
      async deleteNote(id) { const db = load(); db.notes = db.notes.filter(n => !(n.id === id && n.author === me.email)); save(db); }
    };
  }

  const live = CFG.SUPABASE_URL && CFG.SUPABASE_ANON_KEY && window.supabase;
  window.API = live ? SupabaseAPI() : DemoAPI();
  window.API.isAllowed = isAllowed;
})();
