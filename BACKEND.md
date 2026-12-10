# How the backend works (no coding needed)

The site has two halves:

| Half | What it is | Where it lives | Cost |
| --- | --- | --- | --- |
| **The website** | The pages people see | GitHub Pages | Free |
| **The backend** | Logins, cases, groups, progress, forum | Supabase (a hosted database) | Free tier |

The website holds **no case content**. It's an empty shell until someone signs in. After sign-in it asks Supabase for the cases, and Supabase only answers people who signed in with an @ssb.scaler.com account.

---

## Where to look

Open **supabase.com → your project**. You'll mostly use three places:

1. **Table Editor** (left sidebar, grid icon): every table, like a spreadsheet. You can view, edit, add and delete rows.
2. **Authentication → Users**: everyone who has signed in.
3. **SQL Editor**: where the setup file `supabase/schema.sql` is run. You won't need it day to day.

---

## The tables

| Table | One row = | You'd use it to… |
| --- | --- | --- |
| `cases` | one case | Fix a typo, hide a case (set `status` to `rejected`), check NEW badges |
| `profiles` | one person who has signed in | See who's using it |
| `admins` | one admin's email | **Make someone an admin:** Insert row → type their @ssb.scaler.com email |
| `progress` | "person X practised case Y" | See what people practise |
| `groups` | one practice group | See or delete groups |
| `group_members` | "person X is in group Y" | Fix membership by hand |
| `group_sessions` | one planned mock ("Riya interviews Arjun on Chip-o-Tale, 14 Dec") | — |
| `group_notes` | one forum message on a case, inside a group | Remove something inappropriate |

There's also a summary view, `admin_overview`: live cases, cases waiting for review, people, groups, practice count.

### What the `status` column on `cases` means
- `live`: everyone at SSB can see it
- `pending`: a student submitted it through "Add a case" and it's waiting for an admin. Approve it on the website's **Admin** page (About → Admin), or change it to `live` here.
- `rejected`: hidden from everyone

---

## The rules, in plain words

These are enforced **by the database itself**, so nobody can get around them by tinkering with the website:

1. **Only @ssb.scaler.com can sign up.** Any other email is refused when the account is created (`block_non_ssb_signups`).
2. **Nothing is readable without an SSB login.** Every table has Row Level Security switched on (the 🔒 icon in Table Editor).
3. **Groups max out at 5 people.** Adding a 6th fails (`enforce_group_limit`).
4. **Group members must be @ssb.scaler.com** (a check on the `email` column).
5. **Group plans and forum notes are visible only to that group's members.**
6. **Progress**: you see your own and your group-mates', nobody else's.
7. **Only admins can publish, edit or delete cases.** Students can only submit (as `pending`).
8. **Only a group's owner** (its creator) can add or remove members, rename it or delete it. Anyone can leave.

You can read every rule in `supabase/schema.sql`. Each block has a comment explaining it.

---

## Signing in

People click **Continue with SSB Google account**. Google confirms the email, and Supabase double-checks the domain. Nobody has passwords to manage.

There's a backup **"Email me a link"** option. Supabase's free email service only sends a few emails per hour, so Google is the main route.

---

## Keeping cases up to date

- **Weekly, automatically**: a GitHub Action (`.github/workflows/update-cases.yml`) re-runs the importer every Monday and pushes new or changed cases straight into the `cases` table. It needs two secrets saved once in GitHub (repo → Settings → Secrets and variables → Actions): `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY`.
- **By hand**: on your laptop, run `npm run import` in this folder. Then on the website go to About → Admin → Import and choose `seed/cases.json`.

---

## Files in this folder

| File | What it does |
| --- | --- |
| `index.html`, `styles.css`, `app.js` | The website |
| `api.js` | The only file that talks to the backend. Every database action is listed there by name |
| `config.js` | Backend address and public key. Both empty = demo mode |
| `supabase/schema.sql` | The entire backend setup: tables, rules, limits |
| `tools/import-compendiumx.mjs` | The case importer |
| `seed/cases.json` | The imported cases on your laptop. Never uploaded to GitHub |

---

## Free-tier limits worth knowing

- Supabase free projects **pause after 7 days with no activity**. Open the dashboard and click "Restore" if that happens. Any normal use keeps it awake.
- 500 MB database, 50,000 monthly active users. A batch won't get close.
