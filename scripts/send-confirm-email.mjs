#!/usr/bin/env node
/* Send confirmation emails for pending deals-email sign-ups, through
   Brevo's transactional API. This runs only on a trusted machine
   (Supabase Edge Function or, as a backup, GitHub Actions). The website
   never sees the Brevo key.

   Switched off until all of these are set:
     MINTFIND_CONFIRM_EMAIL_ENABLED=true
     BREVO_API_KEY
     SUPABASE_URL
     SUPABASE_SECRET_KEY

   Usage:
     node scripts/send-confirm-email.mjs           No-op unless the flag is on
     node scripts/send-confirm-email.mjs --dry-run Report only, send nothing

   It only emails pending rows with no confirm_sent_at. It does not add
   anyone to the Brevo list. That happens later, after they confirm, via
   scripts/sync-brevo.mjs.
*/

import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import process from "node:process";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SITE = "https://mintfind.co.uk";
const ENABLED = String(process.env.MINTFIND_CONFIRM_EMAIL_ENABLED || "").toLowerCase() === "true";
const DRY = process.argv.includes("--dry-run");
const API_KEY = process.env.BREVO_API_KEY || "";
const SUPABASE_URL = String(process.env.SUPABASE_URL || "").replace(/\/+$/, "");
const SUPABASE_SECRET = process.env.SUPABASE_SECRET_KEY || "";
const BREVO = "https://api.brevo.com/v3";

function fail(message) {
  console.error(message);
  process.exit(1);
}

if (!ENABLED) {
  console.log("Confirm emails are off. Nothing was sent. To switch them on after Publish, set MINTFIND_CONFIRM_EMAIL_ENABLED=true and provide BREVO_API_KEY, SUPABASE_URL and SUPABASE_SECRET_KEY. Do not put the Brevo key in the website or in this repository.");
  process.exit(0);
}

if (!API_KEY) fail("BREVO_API_KEY is missing. Add it as a secret, not in a file.");
if (!SUPABASE_URL || !SUPABASE_SECRET) fail("SUPABASE_URL and SUPABASE_SECRET_KEY are required.");

function fillTemplate(row) {
  const template = readFileSync(path.join(ROOT, "emails", "confirm.html"), "utf8");
  const confirmUrl = SITE + "/confirm/?t=" + row.confirm_token;
  const unsubUrl = SITE + "/unsubscribe/?t=" + row.unsubscribe_token;
  const vars = {
    preheader: "Please confirm your email, then we\u2019ll send the best deals on Mondays and Thursdays.",
    logo_url: SITE + "/assets/logo.png",
    confirm_url: confirmUrl,
    unsubscribe_url: unsubUrl,
    privacy_url: SITE + "/privacy/#newsletter"
  };
  let html = template;
  for (const [key, value] of Object.entries(vars)) html = html.split("{{" + key + "}}").join(value);
  const text = [
    "Please confirm your email.",
    "",
    "You asked for a short list of the best deals, each at least 30% off, on Mondays and Thursdays. Open this link to confirm. We won't send those emails until you do:",
    confirmUrl,
    "",
    "If you didn't ask for this, you can ignore this message, or unsubscribe:",
    unsubUrl,
    "",
    "MintFind · hello@mintfind.co.uk",
    "Privacy: " + vars.privacy_url
  ].join("\n");
  return { html, text, confirmUrl };
}

async function supabase(pathName, options) {
  const res = await fetch(SUPABASE_URL + "/rest/v1/" + pathName, {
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
    throw new Error("Supabase " + res.status + " on " + pathName + (body ? " (" + body.slice(0, 200) + ")" : ""));
  }
  if (res.status === 204) return null;
  return res.json();
}

async function sendBrevo(row, rendered) {
  const res = await fetch(BREVO + "/smtp/email", {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": API_KEY
    },
    body: JSON.stringify({
      sender: { name: "MintFind", email: "hello@mintfind.co.uk" },
      to: [{ email: row.email }],
      subject: "Confirm your deals email",
      htmlContent: rendered.html,
      textContent: rendered.text
    })
  });
  const text = await res.text();
  if (!res.ok) throw new Error("Brevo " + res.status + (text ? ": " + text.slice(0, 200) : ""));
}

const rows = await supabase(
  "subscribers?status=eq.pending&confirm_sent_at=is.null&select=id,email,confirm_token,unsubscribe_token&order=created_at.asc&limit=50"
);

if (!Array.isArray(rows) || !rows.length) {
  console.log("No pending confirmation emails to send.");
  process.exit(0);
}

console.log((DRY ? "Would send " : "Sending ") + rows.length + " confirmation email(s).");

let ok = 0;
let failed = 0;
for (const row of rows) {
  if (DRY) {
    ok += 1;
    continue;
  }
  try {
    const rendered = fillTemplate(row);
    await sendBrevo(row, rendered);
    await supabase("subscribers?id=eq." + encodeURIComponent(row.id), {
      method: "PATCH",
      body: JSON.stringify({ confirm_sent_at: new Date().toISOString() })
    });
    ok += 1;
  } catch (err) {
    failed += 1;
    console.error("Could not send one confirmation email: " + err.message);
  }
}

console.log("Done. Sent " + ok + (DRY ? " (dry run, nothing sent)" : "") + (failed ? ", failed " + failed : "") + ".");
if (failed) process.exit(1);
