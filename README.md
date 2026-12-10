# SSB Case Repository

The case repository for SSB, behind an @ssb.scaler.com login. It has practice groups of up to 5 people with a mock plan, a progress board and a per-case forum.

- **How the backend works (plain English):** [BACKEND.md](BACKEND.md)
- **Backend setup, in one file:** [supabase/schema.sql](supabase/schema.sql)

## Try it on your laptop (demo mode)

```
npm install
npm run serve
```

Open http://localhost:8080 and sign in with any @ssb.scaler.com address. In demo mode nothing leaves your browser.

## Import or refresh cases

```
npm run import
```

That writes `seed/cases.json` (88 cases, about 3 minutes). Upload it on the live site at About → Admin → Import.

## Going live

1. Supabase: create a project, run `supabase/schema.sql` in the SQL Editor, turn on Google sign-in, and add your email to the `admins` table.
2. Put the Project URL and the public (anon) key into `config.js`.
3. GitHub: push this folder to a repo, then Settings → Pages → deploy from `main`.
4. In Supabase → Authentication → URL Configuration, set the Site URL to the GitHub Pages address.
