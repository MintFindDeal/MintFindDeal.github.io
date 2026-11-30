/* MintFind site configuration.
   CONTACT_EMAIL is the only place the public contact address is defined.
   SUPABASE_URL and SUPABASE_ANON_KEY point at the same public deals table the app reads.
   The anon key is public by design: it can only read the deals table (row-level security
   blocks every write). Never put the service role key, or any other secret, in this file. */
window.MINTFIND_CONFIG = {
  CONTACT_EMAIL: "hello@mintfind.co.uk",
  SUPABASE_URL: "https://lgnfmrfynbicpwgypmfm.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxnbmZtcmZ5bmJpY3B3Z3lwbWZtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4MDQ5MjQsImV4cCI6MjExMTM4MDkyNH0.BJ4kTXGS9sl8sR_yJPjz6bkMaJfj2-H95IEHmlcpHXA"
};
