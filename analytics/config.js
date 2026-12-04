/* Analytics settings — fill these two values from Supabase:
   Project Settings → API → Project URL and the "anon public" key.
   The anon key is meant to be public: the database only lets it ADD events,
   never read them (see analytics/schema.sql). */
window.IK_ANALYTICS = {
  supabaseUrl: '',      // e.g. 'https://abcd1234.supabase.co'
  supabaseAnonKey: '',  // e.g. 'eyJhbGciOi...'
  // Ask visitors before tracking (recommended for visitors from the EU).
  // Set to false to track everyone without a banner.
  requireConsent: true
};
