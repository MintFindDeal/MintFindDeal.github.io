#!/usr/bin/env node
/* Local tests for the GitHub Actions backup sender.
     node scripts/tests/test-send-confirm-email.mjs
   Uses the in-memory mock; nothing is sent and no real keys are used. */
import assert from "node:assert/strict";
import { makeWorld, pendingRow, ID, TOKEN } from "./confirm-mock.mjs";

let n = 0;
async function run(world, env = {}) {
  const realFetch = globalThis.fetch;
  const realExit = process.exit;
  const realLog = console.log, realErr = console.error;
  const out = [];
  console.log = (...a) => out.push(a.join(" "));
  console.error = (...a) => out.push(a.join(" "));
  globalThis.fetch = world.fetch;
  Object.assign(process.env, {
    MINTFIND_CONFIRM_EMAIL_ENABLED: "true", BREVO_API_KEY: "test-brevo",
    SUPABASE_URL: "http://sb.local", SUPABASE_SECRET_KEY: "test-secret", ...env
  });
  process.exit = (code) => { throw Object.assign(new Error("exit"), { exitCode: code ?? 0 }); };
  let exitCode = 0;
  try {
    await import("../send-confirm-email.mjs?case=" + n++);
  } catch (e) {
    if (e && e.message === "exit") exitCode = e.exitCode; else throw e;
  } finally {
    globalThis.fetch = realFetch; process.exit = realExit; console.log = realLog; console.error = realErr;
    delete process.env.CONFIRM_DAILY_CAP;
  }
  return { out: out.join("\n"), exitCode };
}

const old = () => new Date(Date.now() - 10 * 60000).toISOString();
let passed = 0;
async function test(name, fn) { await fn(); passed++; console.log("ok - " + name); }

await test("sends an old pending row once and marks it", async () => {
  const w = makeWorld([pendingRow({ created_at: old() })]);
  const r = await run(w);
  assert.equal(r.exitCode, 0);
  assert.equal(w.brevo.length, 1);
  assert.ok(w.rows[0].confirm_sent_at);
  assert.ok(w.brevo[0].body.htmlContent.includes("/confirm/?t=" + TOKEN));
  assert.ok(w.brevo[0].body.htmlContent.includes("MintFind, 55 Lullworth Road, Salford, M30 8WP"));
  assert.ok(w.brevo[0].body.htmlContent.includes(">Unsubscribe</a>"));
  assert.ok(w.brevo[0].body.htmlContent.includes(">Privacy policy</a>"));
  assert.ok(w.brevo[0].body.textContent.includes("MintFind, 55 Lullworth Road, Salford, M30 8WP"));
  const again = await run(w);
  assert.equal(w.brevo.length, 1, "no second email on the next run: " + again.out);
});

await test("leaves brand-new rows to the instant sender", async () => {
  const w = makeWorld([pendingRow()]);
  await run(w);
  assert.equal(w.brevo.length, 0);
});

await test("skips a row the instant sender has just claimed, picks it up once the claim is stale", async () => {
  let w = makeWorld([pendingRow({ created_at: old(), confirm_claim_at: new Date().toISOString() })]);
  await run(w);
  assert.equal(w.brevo.length, 0);
  w = makeWorld([pendingRow({ created_at: old(), confirm_claim_at: old() })]);
  await run(w);
  assert.equal(w.brevo.length, 1);
});

await test("never emails confirmed or unsubscribed rows", async () => {
  const w = makeWorld([pendingRow({ created_at: old(), status: "confirmed" }), pendingRow({ id: ID.replace("1", "5"), created_at: old(), status: "unsubscribed" })]);
  await run(w);
  assert.equal(w.brevo.length, 0);
});

await test("stops at the daily cap", async () => {
  const sent = [0, 1, 2].map((i) => pendingRow({ id: "aaaaaaaa-aaaa-4aaa-8aaa-00000000000" + i, status: "confirmed", confirm_sent_at: new Date().toISOString() }));
  const w = makeWorld([pendingRow({ created_at: old() }), ...sent]);
  const r = await run(w, { CONFIRM_DAILY_CAP: "3" });
  assert.equal(w.brevo.length, 0);
  assert.match(r.out, /Daily cap/);
});

await test("dry run sends and claims nothing", async () => {
  const w = makeWorld([pendingRow({ created_at: old() })]);
  process.argv.push("--dry-run");
  await run(w);
  process.argv.pop();
  assert.equal(w.brevo.length, 0);
  assert.equal(w.rows[0].confirm_claim_at, null);
});

await test("a Brevo failure leaves the row unsent and exits non-zero", async () => {
  const w = makeWorld([pendingRow({ created_at: old() })]);
  w.brevoStatus = 400;
  const r = await run(w);
  assert.equal(r.exitCode, 1);
  assert.equal(w.rows[0].confirm_sent_at, null);
});

console.log(passed + " passed");
