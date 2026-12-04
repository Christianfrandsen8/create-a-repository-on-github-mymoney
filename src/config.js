// Supabase connection for MyMoney.
//
// Fill these in from the Supabase dashboard: Project Settings -> API.
//   SUPABASE_URL:      "Project URL", e.g. https://abcdefghijkl.supabase.co
//   SUPABASE_ANON_KEY: the "anon" / "publishable" key (NOT the service_role / secret key)
//
// The anon key is meant to be public: the database rules in supabase/schema.sql are
// what keep the data private to the emails in household_members.
//
// Leave both empty to run MyMoney without a database (data stays in this browser).
export const SUPABASE_URL = 'https://btsvtxlwgrikkoonewcg.supabase.co';
export const SUPABASE_ANON_KEY = 'sb_publishable_KCUX_5nXwEKSxrY3rarS3Q_flWpz9e4';

export function isCloudConfigured() {
  return Boolean(SUPABASE_URL && SUPABASE_ANON_KEY);
}
