// Site settings. The only file you need to touch to connect the backend.
//
// Supabase → Project Settings → API:
//   SUPABASE_URL      = "Project URL"
//   SUPABASE_ANON_KEY = the "anon" / "publishable" key (this one is meant to be public;
//                       the database rules in supabase/schema.sql are what protect the data)
//
// Leave both empty to run in DEMO MODE: everything works, but data is stored only in
// your own browser and cases come from seed/cases.json on your computer.
window.SSB_CONFIG = {
  SUPABASE_URL: "https://ikqeqmiwsskzpgqwjcsj.supabase.co",
  SUPABASE_ANON_KEY: "sb_publishable_SsGpHcxD33almglFcVZ2Sw_V_8aSbSH",
  ALLOWED_DOMAIN: "ssb.scaler.com",
  MAX_GROUP_SIZE: 5
};
