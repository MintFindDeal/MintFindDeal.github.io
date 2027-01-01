// Daily Airalo GBP price refresh, called only by the scheduled database job.
// Deploy: supabase functions deploy airalo-prices --project-ref lgnfmrfynbicpwgypmfm --no-verify-jwt
import { buildSnapshot, londonDate, RefreshError, SOURCE } from "./feed.ts";

declare const Deno: {
  env: { get(name: string): string | undefined };
  serve(handler: (req: Request) => Response | Promise<Response>): unknown;
};

type PlanData = { currency?: unknown; feedPackageCount?: unknown; countryPackageCount?: unknown; checked?: unknown };

function reply(status: number, body: Record<string, unknown>): Response {
  return new Response(JSON.stringify(body), {
    status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" }
  });
}

function serviceKey(): string {
  const dict = Deno.env.get("SUPABASE_SECRET_KEYS") || "";
  if (dict) {
    try {
      const parsed = JSON.parse(dict) as Record<string, string>;
      const value = parsed.default || Object.values(parsed)[0];
      if (value) return value;
    } catch { /* use the legacy key */ }
  }
  return Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") || "";
}

export function checkReplacement(next: PlanData, previous: PlanData): void {
  if (next.currency !== "GBP") throw new RefreshError("wrong_currency_or_price");
  const n = Number(next.feedPackageCount), p = Number(previous.feedPackageCount);
  const nc = Number(next.countryPackageCount), pc = Number(previous.countryPackageCount);
  if (![n, p, nc, pc].every(v => Number.isInteger(v) && v > 0)) throw new RefreshError("invalid_package_count");
  // Exactly 30% is allowed; more than 30% is refused.
  if (n * 10 < p * 7 || nc * 10 < pc * 7) throw new RefreshError("package_count_drop");
  if (String(next.checked) < String(previous.checked)) throw new RefreshError("older_snapshot");
}

export async function handle(req: Request): Promise<Response> {
  if (req.method !== "POST") return reply(405, { error: "method_not_allowed" });
  const token = req.headers.get("x-airalo-cron-secret") || "";
  if (!token || token.length > 256) return reply(401, { error: "unauthorised" });
  const base = String(Deno.env.get("SUPABASE_URL") || "").replace(/\/+$/, "");
  const key = serviceKey();
  if (!base || !key) return reply(503, { error: "not_configured" });
  const headers: Record<string, string> = { apikey: key, "Content-Type": "application/json" };
  if (!key.startsWith("sb_secret_")) headers.Authorization = "Bearer " + key;

  async function db(path: string, init: RequestInit = {}): Promise<unknown> {
    const res = await fetch(base + "/rest/v1/" + path, { ...init, headers, signal: AbortSignal.timeout(15000) });
    if (!res.ok) throw new RefreshError("database_error");
    return await res.json();
  }
  const rpc = (name: string, body: Record<string, unknown>) =>
    db("rpc/" + name, { method: "POST", body: JSON.stringify(body) });

  try {
    const authorised = await rpc("airalo_prices_check_auth", { p_token: token });
    if (authorised !== true) return reply(401, { error: "unauthorised" });

    const checked = londonDate();
    const response = await fetch(SOURCE, {
      headers: { Accept: "application/xml, text/xml" },
      signal: AbortSignal.timeout(90000)
    });
    if (!response.ok || !response.body) throw new RefreshError("feed_fetch_failed");
    const next = await buildSnapshot(response.body, checked);
    const rows = await db("airalo_prices?id=eq.1&select=data") as { data: PlanData }[];
    if (!rows.length) throw new RefreshError("cache_missing");
    checkReplacement(next, rows[0].data);
    // The database locks the row and repeats these checks before writing.
    await rpc("airalo_prices_save", { p_token: token, p_data: next });
    return reply(200, { ok: true, checked: next.checked, feedPackageCount: next.feedPackageCount, countryPackageCount: next.countryPackageCount });
  } catch (e) {
    const code = e instanceof RefreshError ? e.code : "refresh_failed";
    console.error("Airalo prices refresh failed:", code);
    return reply(502, { error: code });
  }
}

Deno.serve(handle);
