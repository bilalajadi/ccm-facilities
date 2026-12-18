// Supabase connection. The publishable (anon) key is meant to be public: the database's
// row-level security rules in supabase/setup.sql decide what each signed-in person can do.
// When moving to CCM's own Supabase account, change these two values and run setup.sql there.
window.CCM_CONFIG = {
  supabaseUrl: 'https://qbhspyjeliqhvwipzfkj.supabase.co',
  supabaseKey: 'sb_publishable_kEvrjTa9rDsW2TkdQucGIQ_aSkBKNrD',
};
