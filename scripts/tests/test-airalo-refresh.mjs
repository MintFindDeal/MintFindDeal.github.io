#!/usr/bin/env node
/* Daily Airalo refresh: validate the whole feed before replacing the cache. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";
import { stripTypeScriptTypes } from "node:module";
import { buildSnapshot, SOURCE, londonDate } from "../../supabase/functions/airalo-prices/feed.ts";

function item(id, price = "3.50 GBP", extra = "") {
  return '<item><g:id>' + id + '</g:id><g:price>' + price + '</g:price>' +
    '<g:custom_label_1>' + price.split(" ")[1] + '</g:custom_label_1>' +
    '<g:custom_label_2>1 GB</g:custom_label_2><g:custom_label_3>3 Days</g:custom_label_3>' +
    '<g:availability>in_stock</g:availability><g:item_group_id>country-spain</g:item_group_id>' +
    '<g:canonical_link>https://www.airalo.com/spain-esim</g:canonical_link>' +
    '<g:link>https://www.airalo.com/spain-esim/plan-' + id + '?currency=GBP</g:link>' +
    '<g:description><![CDATA[<item> not a package & text ]]></g:description>' +
    '<g:product_detail><g:attribute_name>Coverage</g:attribute_name><g:attribute_value>Spain &amp; islands</g:attribute_value></g:product_detail>' +
    extra + '</item>';
}
function feed(count = 10, price = "3.50 GBP") {
  return '<?xml version="1.0"?><rss xmlns:g="http://base.google.com/ns/1.0"><channel>' +
    Array.from({ length: count }, (_, i) => item(String(i + 1), price)).join("") + '</channel></rss>';
}
function stream(text, size = 0) {
  const bytes = new TextEncoder().encode(text);
  return new ReadableStream({
    start(c) {
      const n = size || bytes.length || 1;
      for (let i = 0; i < bytes.length; i += n) c.enqueue(bytes.slice(i, i + n));
      c.close();
    }
  });
}

test("the refresh builds the same compact structure and rejects malformed or non-GBP feeds", async () => {
  const data = await buildSnapshot(stream(feed(4), 7), "2027-01-01");
  const committed = JSON.parse(readFileSync(new URL("../../assets/airalo-esim.json", import.meta.url), "utf8"));
  assert.deepEqual(Object.keys(data), Object.keys(committed));
  assert.equal(data.currency, "GBP");
  assert.equal(data.feedPackageCount, 4);
  assert.equal(data.countryPackageCount, 4);
  assert.equal(data.countries.spain.name, "Spain & islands");
  assert.deepEqual(data.countries.spain.plans, [
    ["1 GB", 3, 350, "plan-1"], ["1 GB", 3, 350, "plan-2"], ["1 GB", 3, 350, "plan-3"]
  ]);
  await assert.rejects(buildSnapshot(stream(feed(2, "3.50 USD")), "2027-01-01"), /wrong_currency/);
  await assert.rejects(buildSnapshot(stream(feed(2).replace("</rss>", "")), "2027-01-01"), /invalid_xml/);
  await assert.rejects(buildSnapshot(stream("<html>unavailable</html>"), "2027-01-01"), /invalid_xml/);
  await assert.rejects(buildSnapshot(stream(feed(1, "3.50 GBP").replace("</item>",
    item(2, "4.00 USD"))), "2027-01-01"));
});

async function runRefresh(options = {}) {
  const initial = await buildSnapshot(stream(feed(10)), londonDate());
  let stored = structuredClone(initial);
  let writes = 0, feedCalls = 0;
  const strip = p => stripTypeScriptTypes(readFileSync(new URL(p, import.meta.url), "utf8"));
  const feedModule = await import("../../supabase/functions/airalo-prices/feed.ts");
  const source = strip("../../supabase/functions/airalo-prices/index.ts")
    .replace(/^import .*feed\.ts";?.*$/m, "")
    .replace(/export /g, "");
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
  const context = {
    ...feedModule, Response, Request, AbortSignal, JSON, String, Number, Object, console: { error() {} },
    Deno: {
      serve() {},
      env: { get: name => ({ SUPABASE_URL: "https://example.supabase.co", SUPABASE_SERVICE_ROLE_KEY: "server-test-key" })[name] }
    },
    fetch: async (url, init = {}) => {
      if (url === SOURCE) {
        feedCalls++;
        if (options.networkError) throw new Error("offline");
        if (options.status) return new Response("unavailable", { status: options.status });
        return new Response(options.xml ?? feed(10));
      }
      const body = init.body ? JSON.parse(init.body) : null;
      if (url.endsWith("/rpc/airalo_prices_check_auth")) return json(body.p_token === "cron-test-secret");
      if (url.endsWith("/rpc/airalo_prices_save")) { stored = body.p_data; writes++; return json(true); }
      if (url.includes("/airalo_prices?")) return json([{ data: stored }]);
      throw new Error("Unexpected request");
    }
  };
  vm.createContext(context);
  vm.runInContext(source + "\nthis.handle = handle;", context);
  const headers = options.unauthorised ? {} : { "x-airalo-cron-secret": "cron-test-secret" };
  const response = await context.handle(new Request("https://example.supabase.co/functions/v1/airalo-prices", { method: "POST", headers }));
  return { response, writes, feedCalls, stored, initial };
}

test("authorised refresh saves valid GBP data and accepts a drop of exactly 30%", async () => {
  for (const xml of [feed(10), feed(7)]) {
    const r = await runRefresh({ xml });
    assert.equal(r.response.status, 200);
    assert.equal(r.writes, 1);
  }
  const denied = await runRefresh({ unauthorised: true });
  assert.equal(denied.response.status, 401);
  assert.equal(denied.feedCalls, 0);
  assert.equal(denied.writes, 0);
});

test("refresh never overwrites the cache after a failed fetch, wrong currency or a drop over 30%", async () => {
  for (const options of [
    { status: 503 }, { networkError: true }, { xml: feed(10, "4.00 USD") },
    { xml: feed(6) }, { xml: "<html>error</html>" }
  ]) {
    const r = await runRefresh(options);
    assert.equal(r.response.status, 502, JSON.stringify(Object.keys(options)));
    assert.equal(r.writes, 0);
    assert.deepEqual(r.stored, r.initial);
  }
});
