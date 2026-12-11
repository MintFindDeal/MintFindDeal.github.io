/* MintFind site configuration.
   The public contact address is written directly in the HTML (hello@mintfind.co.uk).
   SUPABASE_URL and SUPABASE_ANON_KEY point at the same public project the app reads.
   The anon key is public by design. Row-level security lets it read live deals, and
   insert a pending deals-email sign-up. The confirm and unsubscribe pages may call
   the matching token RPCs; the anon key cannot read the subscriber list or change
   a deal. Never put the service role key, the Brevo key, or any other secret, in
   this file. */
window.MINTFIND_CONFIG = {
  SUPABASE_URL: "https://lgnfmrfynbicpwgypmfm.supabase.co",
  SUPABASE_ANON_KEY: "eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImxnbmZtcmZ5bmJpY3B3Z3lwbWZtIiwicm9sZSI6ImFub24iLCJpYXQiOjE3OTU4MDQ5MjQsImV4cCI6MjExMTM4MDkyNH0.BJ4kTXGS9sl8sR_yJPjz6bkMaJfj2-H95IEHmlcpHXA",
  /* App launch banner (the slim bar at the very top of the home page).
     The apps are not in the stores yet, so it stays OFF. At launch: set live to true and paste
     the real store links. Nothing is shown unless live is true and a store link is set. */
  appLaunch: {
    live: false,
    iosUrl: "",      // https://apps.apple.com/...
    androidUrl: ""   // https://play.google.com/store/apps/details?id=...
  }
};
