/* Send the deals-email confirmation message through Brevo, within seconds
   of sign-up.

   Called by the database (pg_net, from an after-insert trigger on
   public.subscribers) with { id, confirm_token }. It is deployed with
   "Verify JWT" off, so it does not trust the caller: the token in the
   request must match the row in the database, which only the database
   and the person who owns that address (through the email link) can know.

   Each row is claimed first (confirm_claim_at), so this function and the
   GitHub Actions backup (scripts/send-confirm-email.mjs) never both send
   to the same person. Only pending rows with no confirm_sent_at are ever
   emailed, so one address gets at most one confirmation from here.

   Secret needed on the function (set in the Supabase dashboard, never in
   this repository):  BREVO_API_KEY
   Supabase provides SUPABASE_URL and the service key itself.
   Without BREVO_API_KEY this function sends nothing and the GitHub Actions
   backup picks the row up later.
*/

const SITE = "https://mintfind.co.uk";
const BREVO = "https://api.brevo.com/v3/smtp/email";
const CLAIM_MINUTES = 5;
const DEFAULT_DAILY_CAP = 150; // Brevo free plan is 300 a day, shared with campaigns.
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function serviceKey(): string {
  // New projects expose SUPABASE_SECRET_KEYS (a JSON dictionary); older ones
  // expose SUPABASE_SERVICE_ROLE_KEY. Either is provided by Supabase itself.
  const dict = Deno.env.get("SUPABASE_SECRET_KEYS") || "";
  if (dict) {
    try {
      const values = Object.values(JSON.parse(dict) as Record<string, string>);
      if (values.length && values[0]) return String(values[0]);
    } catch { /* fall through */ }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

function fill(template: string, row: { confirm_token: string; unsubscribe_token: string }): { html: string; text: string } {
  const confirmUrl = SITE + "/confirm/?t=" + row.confirm_token;
  const unsubUrl = SITE + "/unsubscribe/?t=" + row.unsubscribe_token;
  const vars: Record<string, string> = {
    preheader: "Please confirm your email, then we’ll send the best deals on Mondays and Thursdays.",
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
    "You asked for a short list of the best deals, each at least 15% off, on Mondays and Thursdays. Open this link to confirm. We won't send those emails until you do:",
    confirmUrl,
    "",
    "If you didn't ask for this, you can ignore this message, or unsubscribe:",
    unsubUrl,
    "",
    "MintFind · hello@mintfind.co.uk",
    "MintFind, 55 Lullworth Road, Salford, M30 8WP",
    "Privacy: " + vars.privacy_url
  ].join("\n");
  return { html, text };
}

export async function handle(req: Request): Promise<Response> {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });

  let payload: { id?: unknown; confirm_token?: unknown; check?: unknown };
  try {
    payload = await req.json();
  } catch {
    return json(400, { error: "invalid_json" });
  }

  const apiKey = Deno.env.get("BREVO_API_KEY") || "";
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const key = serviceKey();

  // Set-up check: reports only yes/no, never a value. Sends nothing.
  if (payload.check === true) {
    let template = false;
    try {
      template = (await Deno.readTextFile(new URL("./confirm.html", import.meta.url))).includes("{{confirm_url}}");
    } catch { /* leave false */ }
    return json(200, { check: true, brevo_key: !!apiKey, service_key: !!key, supabase_url: !!supabaseUrl, template });
  }

  if (!apiKey || !supabaseUrl || !key) return json(503, { skipped: true, reason: "not_configured" });

  const id = String(payload.id || "");
  const token = String(payload.confirm_token || "");
  if (!UUID.test(id) || !UUID.test(token)) return json(400, { error: "bad_request" });

  const rest = (path: string, init: RequestInit = {}) =>
    fetch(supabaseUrl + "/rest/v1/" + path, {
      ...init,
      headers: {
        apikey: key,
        Authorization: "Bearer " + key,
        "Content-Type": "application/json",
        ...(init.headers as Record<string, string> | undefined)
      }
    });

  // 1. Daily cap, so a flood of sign-ups cannot use up the Brevo allowance.
  const cap = Number(Deno.env.get("CONFIRM_DAILY_CAP") || DEFAULT_DAILY_CAP);
  const since = new Date(Date.now() - 24 * 3600 * 1000).toISOString();
  const counted = await rest("subscribers?select=id&confirm_sent_at=gte." + encodeURIComponent(since), {
    method: "HEAD",
    headers: { Prefer: "count=exact", Range: "0-0" }
  });
  if (!counted.ok) return json(502, { error: "count_failed" });
  const total = Number((counted.headers.get("content-range") || "").split("/")[1]);
  if (Number.isFinite(total) && total >= cap) return json(200, { skipped: true, reason: "daily_cap" });

  // 2. Claim the row. The token must match; the row must still be pending
  //    and unsent; a recent claim by another sender blocks this one.
  const stale = new Date(Date.now() - CLAIM_MINUTES * 60 * 1000).toISOString();
  const claimed = await rest(
    "subscribers?id=eq." + id +
      "&confirm_token=eq." + token +
      "&status=eq.pending&confirm_sent_at=is.null" +
      "&or=(confirm_claim_at.is.null,confirm_claim_at.lt." + encodeURIComponent(stale) + ")" +
      "&select=email,confirm_token,unsubscribe_token",
    {
      method: "PATCH",
      headers: { Prefer: "return=representation" },
      body: JSON.stringify({ confirm_claim_at: new Date().toISOString() })
    }
  );
  if (!claimed.ok) return json(502, { error: "claim_failed" });
  const rows = await claimed.json();
  if (!Array.isArray(rows) || !rows.length) return json(200, { skipped: true, reason: "nothing_to_send" });
  const row = rows[0] as { email: string; confirm_token: string; unsubscribe_token: string };

  // 3. Send the same email as the GitHub Actions sender.
  const template = await Deno.readTextFile(new URL("./confirm.html", import.meta.url));
  const rendered = fill(template, row);
  const sent = await fetch(BREVO, {
    method: "POST",
    headers: { accept: "application/json", "content-type": "application/json", "api-key": apiKey },
    body: JSON.stringify({
      sender: { name: "MintFind", email: "hello@mintfind.co.uk" },
      to: [{ email: row.email }],
      subject: "Confirm your deals email",
      htmlContent: rendered.html,
      textContent: rendered.text
    })
  });
  if (!sent.ok) {
    // The claim expires after a few minutes, then the backup retries.
    console.error("brevo_send_failed", sent.status);
    return json(502, { error: "brevo_failed", status: sent.status });
  }

  // 4. Record the send. Retry briefly: if this fails the claim expires and
  //    the backup would send a second email.
  for (let attempt = 0; attempt < 3; attempt++) {
    const marked = await rest("subscribers?id=eq." + id, {
      method: "PATCH",
      headers: { Prefer: "return=minimal" },
      body: JSON.stringify({ confirm_sent_at: new Date().toISOString() })
    });
    if (marked.ok) return json(200, { ok: true });
    await new Promise((r) => setTimeout(r, 300 * (attempt + 1)));
  }
  console.error("could_not_mark_sent");
  return json(502, { error: "mark_sent_failed" });
}

Deno.serve(handle);
