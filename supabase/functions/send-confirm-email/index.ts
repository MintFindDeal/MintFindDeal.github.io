/* Send the deals-email confirmation message through Brevo.
   Invoked by a Supabase database webhook on insert into public.subscribers.
   The browser never holds the Brevo key.

   Switched off until MINTFIND_CONFIRM_EMAIL_ENABLED=true and the secrets
   are set on the function (BREVO_API_KEY, SUPABASE_URL, SUPABASE_SECRET_KEY,
   CONFIRM_WEBHOOK_SECRET). Do not deploy or enable this until Steven has
   approved sending. Nothing in this file sends mail unless that flag is on.
*/

const SITE = "https://mintfind.co.uk";
const BREVO = "https://api.brevo.com/v3/smtp/email";

function enabled(): boolean {
  return String(Deno.env.get("MINTFIND_CONFIRM_EMAIL_ENABLED") || "").toLowerCase() === "true";
}

function json(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function authorised(req: Request): boolean {
  const expected = Deno.env.get("CONFIRM_WEBHOOK_SECRET") || "";
  if (!expected) return false;
  const got = req.headers.get("x-webhook-secret") || "";
  return got === expected;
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
    "You asked for a short list of the best deals, each at least 30% off, on Mondays and Thursdays. Open this link to confirm. We won't send those emails until you do:",
    confirmUrl,
    "",
    "If you didn't ask for this, you can ignore this message, or unsubscribe:",
    unsubUrl,
    "",
    "MintFind · hello@mintfind.co.uk",
    "Privacy: " + vars.privacy_url
  ].join("\n");
  return { html, text };
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return json(405, { error: "method_not_allowed" });
  if (!enabled()) return json(200, { skipped: true, reason: "disabled" });
  if (!authorised(req)) return json(401, { error: "unauthorised" });

  const apiKey = Deno.env.get("BREVO_API_KEY") || "";
  const supabaseUrl = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const supabaseSecret = Deno.env.get("SUPABASE_SECRET_KEY") || "";
  if (!apiKey || !supabaseUrl || !supabaseSecret) {
    return json(500, { error: "missing_secrets" });
  }

  let payload: { type?: string; table?: string; record?: Record<string, unknown> };
  try {
    payload = await req.json();
  } catch {
    return json(400, { error: "invalid_json" });
  }

  const row = payload.record || {};
  if (payload.type && payload.type !== "INSERT") return json(200, { skipped: true, reason: "not_insert" });
  if (payload.table && payload.table !== "subscribers") return json(200, { skipped: true, reason: "wrong_table" });
  if (row.status && row.status !== "pending") return json(200, { skipped: true, reason: "not_pending" });
  if (row.confirm_sent_at) return json(200, { skipped: true, reason: "already_sent" });
  if (!row.id || !row.email || !row.confirm_token || !row.unsubscribe_token) {
    return json(400, { error: "incomplete_row" });
  }

  const template = await Deno.readTextFile(new URL("./confirm.html", import.meta.url));
  const rendered = fill(template, {
    confirm_token: String(row.confirm_token),
    unsubscribe_token: String(row.unsubscribe_token)
  });

  const sent = await fetch(BREVO, {
    method: "POST",
    headers: {
      accept: "application/json",
      "content-type": "application/json",
      "api-key": apiKey
    },
    body: JSON.stringify({
      sender: { name: "MintFind", email: "hello@mintfind.co.uk" },
      to: [{ email: String(row.email) }],
      subject: "Confirm your deals email",
      htmlContent: rendered.html,
      textContent: rendered.text
    })
  });
  if (!sent.ok) {
    const body = await sent.text();
    console.error("brevo_send_failed", sent.status);
    return json(502, { error: "brevo_failed", status: sent.status, detail: body.slice(0, 200) });
  }

  const marked = await fetch(
    supabaseUrl + "/rest/v1/subscribers?id=eq." + encodeURIComponent(String(row.id)),
    {
      method: "PATCH",
      headers: {
        apikey: supabaseSecret,
        Authorization: "Bearer " + supabaseSecret,
        "Content-Type": "application/json",
        Prefer: "return=minimal"
      },
      body: JSON.stringify({ confirm_sent_at: new Date().toISOString() })
    }
  );
  if (!marked.ok) {
    console.error("could_not_mark_sent", marked.status);
    return json(502, { error: "mark_sent_failed" });
  }

  return json(200, { ok: true });
});
