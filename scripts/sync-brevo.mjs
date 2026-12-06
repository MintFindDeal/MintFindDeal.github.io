#!/usr/bin/env node
/* Copy confirmed deals-email subscribers from Supabase to a Brevo list.
   This is the server-side half of sign-up. The website never sees a Brevo key.

   Switched off until all of these are set:
     MINTFIND_BREVO_SYNC_ENABLED=true
     BREVO_API_KEY          (Brevo API key; never commit this)
     BREVO_LIST_ID          (optional; defaults to 3; the list is still named Weekly deals)
     SUPABASE_URL
     SUPABASE_SECRET_KEY    (the secret or service_role key, never the anon key)

   Usage (from the repository root, on GitHub Actions or a trusted machine):
     node scripts/sync-brevo.mjs              No-op unless the flag is on
     node scripts/sync-brevo.mjs --dry-run    Report what would be sent, send nothing

   Only rows with status = confirmed and no brevo_synced_at are sent.
   Pending rows stay in Supabase until the subscriber has confirmed
   (double opt-in). This script does not send the deals email itself.

   Optional category picks are copied to the CATEGORIES contact attribute
   (multiple-choice, slug values) when the array is not empty. An empty
   array means all deals, and the attribute is omitted. Create that
   attribute in Brevo before the first sync of someone who ticked boxes.
*/

import process from "node:process";

const ENABLED = String(process.env.MINTFIND_BREVO_SYNC_ENABLED || "").toLowerCase() === "true";
const DRY = process.argv.includes("--dry-run");
const API_KEY = process.env.BREVO_API_KEY || "";
const LIST_ID = Number(process.env.BREVO_LIST_ID || "3");
const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_SECRET = process.env.SUPABASE_SECRET_KEY || "";
const BREVO = "https://api.brevo.com/v3";

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!ENABLED) {
  console.log("Brevo sync is off. Nothing was sent. To switch it on later, set MINTFIND_BREVO_SYNC_ENABLED=true and provide BREVO_API_KEY, SUPABASE_URL and SUPABASE_SECRET_KEY. BREVO_LIST_ID defaults to 3 (the list is still named Weekly deals) if unset. Do not put the Brevo key in the website or in this repository.");
  process.exit(0);
}

if (!API_KEY) fail("BREVO_API_KEY is missing. Add it as a GitHub or Supabase secret, not in a file.");
if (!Number.isInteger(LIST_ID) || LIST_ID <= 0) fail("BREVO_LIST_ID must be the numeric id of the deals-email list in Brevo.");
if (!SUPABASE_URL || !SUPABASE_SECRET) fail("SUPABASE_URL and SUPABASE_SECRET_KEY are required.");


const KNOWN_CATEGORIES = [
  "clothing", "home", "electricals", "jewellery", "outdoor",
  "travel", "sports", "beauty", "office"
];


function contactAttributes(row) {
  const attributes = {
    SIGNUP_SOURCE: row.source || "",
    CONSENT_AT: row.consent_at || ""
  };
  const categories = categoriesAttr(row);
  if (categories.length) attributes.CATEGORIES = categories;
  return attributes;
}

function categoriesAttr(row) {
  const raw = Array.isArray(row && row.categories) ? row.categories : [];
  return KNOWN_CATEGORIES.filter((slug) => raw.indexOf(slug) !== -1);
}

async function supabase(path, options) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + path, {
    ...options,
    headers: {
      apikey: SUPABASE_SECRET,
      Authorization: "Bearer " + SUPABASE_SECRET,
      Accept: "application/json",
      "Content-Type": "application/json",
      Prefer: "return=representation",
      ...(options && options.headers)
    }
  });
  if (!res.ok) {
    const body = await res.text();
    throw new Error("Supabase " + res.status + " on " + path + (body ? " (" + body.slice(0, 200) + ")" : ""));
  }
  if (res.status === 204) return null;
  return res.json();
}

async function brevo(method, path, body) {
  const res = await fetch(BREVO + path, {
    method,
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": API_KEY
    },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data = null;
  if (text) {
    try { data = JSON.parse(text); } catch (e) { data = { raw: text.slice(0, 200) }; }
  }
  if (!res.ok) {
    const msg = data && (data.message || data.error) ? String(data.message || data.error) : text.slice(0, 200);
    throw new Error("Brevo " + res.status + " on " + path + ": " + msg);
  }
  return data;
}

const rows = await supabase(
  "subscribers?status=eq.confirmed&brevo_synced_at=is.null&select=id,email,source,consent_at,categories&order=consent_at.asc&limit=100"
);

if (!Array.isArray(rows) || !rows.length) {
  console.log("No confirmed subscribers waiting to be copied to Brevo.");
  process.exit(0);
}

console.log((DRY ? "Would copy " : "Copying ") + rows.length + " confirmed subscriber(s) to Brevo list " + LIST_ID + ".");

let ok = 0;
let failed = 0;
for (const row of rows) {
  if (DRY) {
    ok += 1;
    continue;
  }
  try {
    const created = await brevo("POST", "/contacts", {
      email: row.email,
      listIds: [LIST_ID],
      updateEnabled: true,
      attributes: contactAttributes(row)
    });
    /* Brevo returns { id } on create, or a smaller payload on update. */
    const brevoId = created && created.id != null ? String(created.id) : null;
    const patch = {
      brevo_synced_at: new Date().toISOString()
    };
    if (brevoId) patch.brevo_id = brevoId;
    await supabase("subscribers?id=eq." + encodeURIComponent(row.id), {
      method: "PATCH",
      body: JSON.stringify(patch)
    });
    ok += 1;
  } catch (err) {
    failed += 1;
    console.error("Could not sync one subscriber: " + err.message);
  }
}

console.log("Done. Synced " + ok + (DRY ? " (dry run, nothing sent)" : "") + (failed ? ", failed " + failed : "") + ".");
if (failed) process.exit(1);
