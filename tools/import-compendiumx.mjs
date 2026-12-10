// Imports cases from casecompendiumx.in into seed/cases.json
// Run from the project folder:  npm run import
// Options:  --only=chip-o-tale,dry-hard   import just these slugs
//           --limit=5                     import the first N cases
//           --upload                      also push the result into Supabase
//                                         (needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY
//                                          in the environment; used by the weekly GitHub Action)
//
// The site loads each case in the browser from Firebase, so this drives a real
// browser (Edge or Chrome already on the machine) and reads the rendered page.
//
// seed/cases.json is NOT published with the website (it's in .gitignore). Cases reach
// the live site only through the database, where only @ssb.scaler.com logins can read them.

import { chromium } from "playwright-core";
import { writeFile, readFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = path.join(ROOT, "seed", "cases.json");
const BASE = "https://www.casecompendiumx.in";
const args = Object.fromEntries(process.argv.slice(2).map(a => a.replace(/^--/, "").split("=")));
const only = args.only ? args.only.split(",") : null;
const limit = args.limit ? Number(args.limit) : Infinity;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function launch() {
  const channels = process.env.CI ? [undefined] : ["msedge", "chrome", undefined];
  for (const channel of channels) {
    try { return await chromium.launch({ channel, headless: true }); } catch (e) { /* try next */ }
  }
  throw new Error("No browser found. Install Edge or Chrome, or run: npx playwright install chromium");
}

// Keep the first-seen date of each case across runs, so NEW badges and "Recently added" work.
async function previousDates() {
  if (!existsSync(OUT)) return {};
  try {
    const arr = JSON.parse(await readFile(OUT, "utf8"));
    return Object.fromEntries(arr.map(c => [c.slug, c.added]));
  } catch { return {}; }
}

// Push cases into the Supabase "cases" table (insert new, update existing by slug)
async function upload(cases) {
  const url = process.env.SUPABASE_URL, key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) throw new Error("--upload needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY");
  const rows = cases.map(toRow);
  const res = await fetch(`${url}/rest/v1/cases?on_conflict=slug`, {
    method: "POST",
    headers: { apikey: key, Authorization: `Bearer ${key}`, "Content-Type": "application/json", Prefer: "resolution=merge-duplicates,return=minimal" },
    body: JSON.stringify(rows)
  });
  if (!res.ok) throw new Error(`Upload failed: ${res.status} ${await res.text()}`);
  console.log(`Uploaded ${rows.length} cases to Supabase`);
}

// Same mapping the website's admin "Import" button uses
export function toRow(c) {
  return {
    slug: c.slug, title: c.title, type: c.type || null, industry: c.industry || null,
    company: c.company || null, level: c.level || null, round: c.round || null,
    position: c.order ?? null, is_new: !!c.isNew, added_on: c.added || null,
    walkthrough: c.walkthrough || [], tree: c.tree || null, tables: c.tables || [],
    questions: c.questions || [], keep_in_mind: c.keepInMind || [], brownie: c.brownie || [],
    fallback_text: c.fallbackText || null, source_url: c.source?.url || null,
    status: "live"
  };
}

async function listCases(page) {
  await page.goto(`${BASE}/repository`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector('a[href*="/case/"]', { timeout: 30000 });
  return page.evaluate(() => {
    const seen = new Set();
    const out = [];
    let order = 0;
    for (const a of document.querySelectorAll('a[href*="/case/"]')) {
      const slug = a.getAttribute("href").split("/case/")[1].replace(/\/$/, "");
      if (!slug || seen.has(slug)) continue;
      seen.add(slug);
      // climb to the largest ancestor that still holds only this one case link: that's the row
      let row = a;
      while (row.parentElement && row.parentElement.querySelectorAll('a[href*="/case/"]').length === 1) row = row.parentElement;
      const isNew = [...row.querySelectorAll("*")].some(el => el.children.length === 0 && el.textContent.trim() === "NEW");
      out.push({ slug, isNew, order: order++ });
    }
    return out;
  });
}

async function readCase(page, slug) {
  await page.goto(`${BASE}/case/${slug}`, { waitUntil: "domcontentloaded" });
  await page.waitForSelector("h1", { timeout: 30000 });
  await page.waitForFunction(() => document.querySelectorAll("main p").length > 3, null, { timeout: 30000 }).catch(() => {});
  await sleep(800);

  return page.evaluate(() => {
    const txt = el => (el ? el.innerText.replace(/\s+\n/g, "\n").trim() : "");
    const main = document.querySelector("main") || document.body;
    const c = { title: txt(main.querySelector("h1")) };

    // Tags: label span followed by a value span (Type, Industry, Level, Company, Round)
    const keys = { type: "type", industry: "industry", level: "level", company: "company", round: "round" };
    for (const s of main.querySelectorAll("span")) {
      const k = keys[s.textContent.trim().toLowerCase()];
      if (k && !c[k] && s.nextElementSibling) c[k] = txt(s.nextElementSibling);
    }

    // Walkthrough: pick the visible copy (desktop and mobile both exist in the DOM)
    const visible = el => el && el.offsetParent !== null;
    const scroller = [...main.querySelectorAll(".custom-scrollbar")].find(visible) || main.querySelector(".custom-scrollbar");
    const turns = [];
    if (scroller) {
      for (const p of scroller.querySelectorAll("p")) {
        const numbered = p.parentElement && p.parentElement.querySelector(":scope > span");
        if (numbered && /^\d+\)$/.test(numbered.textContent.trim())) {
          const last = turns[turns.length - 1];
          if (last) (last.list ||= []).push(txt(p));
          continue;
        }
        const cls = p.className || "";
        const who = cls.includes("font-semibold") ? "i" : "c";
        const t = txt(p);
        if (t) turns.push({ who, text: t });
      }
    }
    c.walkthrough = turns;

    // Tips: Questions / Keep In Mind / Brownie Points
    const tip = label => {
      const head = [...main.querySelectorAll("p")].find(p => p.textContent.trim().toLowerCase() === label);
      const ul = head && (head.nextElementSibling?.tagName === "UL" ? head.nextElementSibling : head.parentElement.querySelector("ul"));
      return ul ? [...ul.querySelectorAll("li")].map(txt).filter(Boolean) : [];
    };
    c.questions = tip("questions");
    c.keepInMind = tip("keep in mind");
    c.brownie = tip("brownie points");

    // Drill-down tree: nodes are absolutely positioned in pre-order; row (top) gives depth
    const nodes = [...main.querySelectorAll("div.absolute.z-20")]
      .map(d => ({ d, btn: d.querySelector("button"), top: parseFloat(d.style.top) }))
      .filter(n => n.btn && !isNaN(n.top));
    if (nodes.length) {
      const rows = [...new Set(nodes.map(n => n.top))].sort((a, b) => a - b);
      // only the first tree on the page (desktop); stop when the root row repeats
      const rootTop = rows[0];
      const firstTree = [];
      for (const n of nodes) { if (n.top === rootTop && firstTree.length) break; firstTree.push(n); }
      const stack = [];
      let root = null;
      for (const n of firstTree) {
        const depth = rows.indexOf(n.top);
        const node = { label: txt(n.btn) };
        while (stack.length > depth) stack.pop();
        if (!stack.length) root = node;
        else (stack[stack.length - 1].children ||= []).push(node);
        stack.push(node);
      }
      c.tree = root;
    }

    // Tables (recommendations, or calculation tables in guesstimates).
    // Each cell is a list of lines: bullet items if it has them, else its text.
    const tables = [...main.querySelectorAll("table")];
    const firstOf = new Map();
    c.tables = [];
    for (const table of tables) {
      const columns = [...table.querySelectorAll("thead th")].map(txt);
      const rows = [...table.querySelectorAll("tbody tr")].map(tr =>
        [...tr.querySelectorAll("td")].map(td => {
          const lis = [...td.querySelectorAll("li")].map(txt).filter(Boolean);
          return lis.length ? lis : txt(td).split("\n").filter(Boolean);
        })
      );
      // label shown above the table, e.g. "Recommendations"
      let label = "";
      for (let el = table; el && el !== main && !label; el = el.parentElement) {
        const prev = el.previousElementSibling;
        if (prev && prev.textContent && prev.textContent.trim().length < 60) label = prev.textContent.trim();
      }
      // the desktop and mobile layouts both hold a copy: keep one
      const key = (columns.join("|") + JSON.stringify(rows)).toLowerCase();
      if (firstOf.has(key)) continue;
      firstOf.set(key, true);
      c.tables.push({ label, columns, rows });
    }

    // Anything we could not structure (e.g. guesstimate maths) is kept as plain text
    if (!turns.length) c.fallbackText = txt(main).slice(0, 20000);
    return c;
  });
}

const run = async () => {
  const browser = await launch();
  const page = await browser.newPage({ viewport: { width: 1440, height: 1000 } });
  const prior = await previousDates();
  const today = new Date().toISOString().slice(0, 10);

  let list = await listCases(page);
  if (only) list = list.filter(x => only.includes(x.slug));
  list = list.slice(0, limit);
  console.log(`Found ${list.length} cases`);

  const out = [];
  for (const item of list) {
    try {
      const c = await readCase(page, item.slug);
      out.push({
        slug: item.slug,
        ...c,
        added: prior[item.slug] || today,
        isNew: item.isNew,
        order: item.order,
        source: { name: "Case CompendiumX", url: `${BASE}/case/${item.slug}` }
      });
      console.log(`  ok   ${item.slug}  (${c.walkthrough.length} turns${c.tree ? ", tree" : ""})`);
    } catch (e) {
      console.log(`  FAIL ${item.slug}: ${e.message.split("\n")[0]}`);
    }
    await sleep(1000);
  }
  await browser.close();

  // On a partial run (--only / --limit), keep cases already imported
  if ((only || limit !== Infinity) && existsSync(OUT)) {
    try {
      const old = JSON.parse(await readFile(OUT, "utf8"));
      const got = new Set(out.map(c => c.slug));
      out.push(...old.filter(c => !got.has(c.slug)));
      out.sort((a, b) => a.order - b.order);
    } catch { /* overwrite */ }
  }

  await mkdir(path.dirname(OUT), { recursive: true });
  await writeFile(OUT, JSON.stringify(out, null, 1), "utf8");
  console.log(`Wrote ${out.length} cases to seed/cases.json`);
  if ("upload" in args) await upload(out);
};

run().catch(e => { console.error(e); process.exit(1); });
