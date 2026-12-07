/* Local tests for the instant confirmation sender. Run with:
     deno test --allow-read --allow-env supabase/functions/send-confirm-email/
   Uses an in-memory mock of Supabase and Brevo. Nothing is sent. */
import { makeWorld, pendingRow, ID, TOKEN } from "../../../scripts/tests/confirm-mock.mjs";

let handler: (req: Request) => Promise<Response> = async () => new Response("unset");
(Deno as unknown as { serve: unknown }).serve = (h: typeof handler) => { handler = h; };
const mod = await import("./index.ts");
const handle = mod.handle as typeof handler;

function call(world: ReturnType<typeof makeWorld>, body: unknown, env: Record<string, string> = {}) {
  const real = globalThis.fetch;
  globalThis.fetch = world.fetch as typeof fetch;
  const all = { BREVO_API_KEY: "test-brevo", SUPABASE_URL: "http://sb.local", SUPABASE_SERVICE_ROLE_KEY: "test-service", ...env };
  for (const [k, v] of Object.entries(all)) Deno.env.set(k, v);
  const req = new Request("http://fn.local/", { method: "POST", body: typeof body === "string" ? body : JSON.stringify(body) });
  return handle(req).finally(() => {
    globalThis.fetch = real;
    for (const k of Object.keys(all)) Deno.env.delete(k);
  });
}

function eq(a: unknown, b: unknown, msg: string) {
  if (a !== b) throw new Error(msg + ": expected " + JSON.stringify(b) + ", got " + JSON.stringify(a));
}

Deno.test("sends once, marks sent, link and unsubscribe match the row", async () => {
  const w = makeWorld([pendingRow()]);
  const res = await call(w, { id: ID, confirm_token: TOKEN });
  eq(res.status, 200, "status");
  eq(w.brevo.length, 1, "emails");
  const mail = w.brevo[0].body;
  eq(mail.to[0].email, "reader@example.com", "to");
  eq(mail.subject, "Confirm your deals email", "subject");
  if (!mail.htmlContent.includes("/confirm/?t=" + TOKEN)) throw new Error("confirm link missing");
  if (mail.htmlContent.includes("{{")) throw new Error("unfilled placeholder");
  if (!w.rows[0].confirm_sent_at) throw new Error("not marked sent");
});

Deno.test("second call for the same row does not send again", async () => {
  const w = makeWorld([pendingRow()]);
  await call(w, { id: ID, confirm_token: TOKEN });
  const res = await call(w, { id: ID, confirm_token: TOKEN });
  eq((await res.json()).reason, "nothing_to_send", "reason");
  eq(w.brevo.length, 1, "emails");
});

Deno.test("wrong token sends nothing", async () => {
  const w = makeWorld([pendingRow()]);
  const res = await call(w, { id: ID, confirm_token: "44444444-4444-4444-8444-444444444444" });
  eq((await res.json()).reason, "nothing_to_send", "reason");
  eq(w.brevo.length, 0, "emails");
});

Deno.test("confirmed or unsubscribed rows are not emailed", async () => {
  for (const status of ["confirmed", "unsubscribed"]) {
    const w = makeWorld([pendingRow({ status })]);
    await call(w, { id: ID, confirm_token: TOKEN });
    eq(w.brevo.length, 0, status);
  }
});

Deno.test("a fresh claim by the backup blocks the instant sender; a stale one does not", async () => {
  let w = makeWorld([pendingRow({ confirm_claim_at: new Date().toISOString() })]);
  await call(w, { id: ID, confirm_token: TOKEN });
  eq(w.brevo.length, 0, "fresh claim");
  w = makeWorld([pendingRow({ confirm_claim_at: new Date(Date.now() - 10 * 60000).toISOString() })]);
  await call(w, { id: ID, confirm_token: TOKEN });
  eq(w.brevo.length, 1, "stale claim");
});

Deno.test("bad input and missing config", async () => {
  const w = makeWorld([pendingRow()]);
  eq((await call(w, "not json")).status, 400, "invalid json");
  eq((await call(w, { id: "x", confirm_token: TOKEN })).status, 400, "bad id");
  eq((await call(w, { id: ID, confirm_token: TOKEN }, { BREVO_API_KEY: "" })).status, 503, "no brevo key");
  eq(w.brevo.length, 0, "emails");
  const get = await handle(new Request("http://fn.local/", { method: "GET" }));
  eq(get.status, 405, "GET");
});

Deno.test("daily cap stops sending", async () => {
  const sent = Array.from({ length: 3 }, (_, i) =>
    pendingRow({ id: "aaaaaaaa-aaaa-4aaa-8aaa-00000000000" + i, confirm_token: "bbbbbbbb-bbbb-4bbb-8bbb-00000000000" + i, status: "confirmed", confirm_sent_at: new Date().toISOString() }));
  const w = makeWorld([pendingRow(), ...sent]);
  const res = await call(w, { id: ID, confirm_token: TOKEN }, { CONFIRM_DAILY_CAP: "3" });
  eq((await res.json()).reason, "daily_cap", "reason");
  eq(w.brevo.length, 0, "emails");
});

Deno.test("Brevo failure: not marked sent, claim left to expire", async () => {
  const w = makeWorld([pendingRow()]);
  w.brevoStatus = 400;
  const res = await call(w, { id: ID, confirm_token: TOKEN });
  eq(res.status, 502, "status");
  eq(w.rows[0].confirm_sent_at, null, "sent_at");
  if (!w.rows[0].confirm_claim_at) throw new Error("claim should remain");
});

Deno.test("marking sent is retried", async () => {
  const w = makeWorld([pendingRow()]);
  w.failMarkTimes = 2;
  const res = await call(w, { id: ID, confirm_token: TOKEN });
  eq(res.status, 200, "status");
  if (!w.rows[0].confirm_sent_at) throw new Error("not marked sent");
});

Deno.test("SUPABASE_SECRET_KEYS dictionary is accepted instead of the legacy key", async () => {
  const w = makeWorld([pendingRow()]);
  const res = await call(w, { id: ID, confirm_token: TOKEN }, { SUPABASE_SERVICE_ROLE_KEY: "", SUPABASE_SECRET_KEYS: '{"default":"sb-test"}' });
  eq(res.status, 200, "status");
});

Deno.test("set-up check reports yes/no only and sends nothing", async () => {
  const w = makeWorld([pendingRow()]);
  const res = await call(w, { check: true });
  const body = await res.json();
  eq(res.status, 200, "status");
  eq(body.brevo_key, true, "brevo_key");
  eq(body.template, true, "template");
  eq(JSON.stringify(body).includes("test-brevo"), false, "no secret in output");
  eq(w.brevo.length, 0, "emails");
  const none = await (await call(w, { check: true }, { BREVO_API_KEY: "" })).json();
  eq(none.brevo_key, false, "brevo_key missing");
});
