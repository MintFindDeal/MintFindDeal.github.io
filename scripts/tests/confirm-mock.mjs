/* A tiny in-memory stand-in for the Supabase REST API (subscribers table)
   and Brevo's send endpoint, used only by the confirmation-email tests.
   No network, no real keys. */

/** @param {any[]} rows
 * @returns {{rows: any[], brevo: any[], brevoStatus: number, failMarkTimes: number, log: string[], fetch: (input: any, init?: any) => Promise<Response>}} */
export function makeWorld(rows) {
  /** @type {any} */
  const world = { rows, brevo: [], brevoStatus: 200, failMarkTimes: 0, log: [] };

  function cond(row, key, expr) {
    const v = row[key];
    if (expr === "is.null") return v === null || v === undefined;
    const m = /^(eq|lt|gte)\.(.*)$/.exec(expr);
    if (!m) throw new Error("mock: unsupported filter " + key + "=" + expr);
    const [, op, raw] = m;
    if (op === "eq") return String(v) === raw;
    if (v === null || v === undefined) return false;
    return op === "lt" ? String(v) < raw : String(v) >= raw;
  }

  function orGroup(row, expr) {
    const inner = expr.slice(1, -1);
    // split on commas that are followed by a column name and a dot
    return inner.split(/,(?=[a-z_]+\.)/).some((part) => {
      const i = part.indexOf(".");
      return cond(row, part.slice(0, i), part.slice(i + 1));
    });
  }

  function select(params) {
    return world.rows.filter((row) => {
      for (const [key, value] of params.entries()) {
        if (["select", "order", "limit"].includes(key)) continue;
        if (key === "or") { if (!orGroup(row, value)) return false; continue; }
        if (!cond(row, key, value)) return false;
      }
      return true;
    });
  }

  world.fetch = async (input, init = {}) => {
    const url = new URL(typeof input === "string" ? input : input.url);
    const method = (init.method || "GET").toUpperCase();
    if (url.hostname === "api.brevo.com") {
      const body = JSON.parse(init.body);
      world.brevo.push({ key: init.headers["api-key"], body });
      return new Response(JSON.stringify({ messageId: "x" }), { status: world.brevoStatus });
    }
    if (!url.pathname.startsWith("/rest/v1/subscribers")) throw new Error("mock: unexpected " + url);
    let found = select(url.searchParams);
    const limit = url.searchParams.get("limit");
    if (limit) found = found.slice(0, Number(limit));
    world.log.push(method);
    if (method === "PATCH") {
      const patch = JSON.parse(init.body);
      if ("confirm_sent_at" in patch && world.failMarkTimes > 0) {
        world.failMarkTimes -= 1;
        return new Response("boom", { status: 500 });
      }
      found.forEach((r) => Object.assign(r, patch));
      const wantRows = String((init.headers || {}).Prefer || "").includes("return=representation");
      return wantRows ? new Response(JSON.stringify(found), { status: 200 }) : new Response(null, { status: 204 });
    }
    if (method === "HEAD") {
      return new Response(null, { status: 200, headers: { "content-range": "0-0/" + found.length } });
    }
    return new Response(JSON.stringify(found), { status: 200 });
  };
  return world;
}

export const ID = "11111111-1111-4111-8111-111111111111";
export const TOKEN = "22222222-2222-4222-8222-222222222222";
export const UNSUB = "33333333-3333-4333-8333-333333333333";

/** @param {Record<string, any>} [extra] */
export function pendingRow(extra = {}) {
  return {
    id: ID, email: "reader@example.com", status: "pending",
    confirm_token: TOKEN, unsubscribe_token: UNSUB,
    created_at: new Date().toISOString(), confirm_sent_at: null, confirm_claim_at: null,
    ...extra
  };
}
