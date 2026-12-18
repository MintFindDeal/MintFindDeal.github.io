/* In-memory stand-ins for Supabase REST and the Brevo API, for the deals
   email tests. Nothing here touches the network. */

export const NOW = new Date("2026-12-14T08:00:00Z"); // a Monday
export const SB = "http://sb.local";

const DAY = 86400000;
export const daysAgo = (n) => new Date(NOW.getTime() - n * DAY).toISOString();
export const hoursAgo = (n) => new Date(NOW.getTime() - n * 3600000).toISOString();

export function dealRow(over = {}) {
  return {
    id: "d-" + Math.random().toString(36).slice(2, 10),
    title: "Test deal", brand: "Brand", category: "home", condition: "new",
    original_price: "100.00", sale_price: "60.00", discount_percent: "40.00",
    retailer: "Dunelm", image_url: "https://mintfind.co.uk/assets/shortlist/x.jpg",
    affiliate_url: "https://www.dunelm.com/product/x-1", source: "manual", slug: "test-deal",
    published: true, checked_at: daysAgo(1), expires_at: null, asin: null, hide_price: false, affiliate: null,
    rrp: false, ref_label: null, ...over
  };
}
export const amazonRow = (asin, over = {}) => dealRow({
  title: "Amazon thing " + asin, retailer: "Amazon", asin, slug: "amazon-" + asin.toLowerCase(),
  affiliate_url: "https://www.amazon.co.uk/dp/" + asin, hide_price: true, affiliate: true,
  original_price: null, sale_price: null, discount_percent: null, image_url: null, ...over
});
export const ebayRow = (over = {}) => dealRow({
  title: "eBay kettle", retailer: "eBay", slug: "ebay-kettle", category: "electricals", source: "ebay",
  affiliate_url: "https://www.ebay.co.uk/itm/1234567890", affiliate: true, checked_at: hoursAgo(2), ...over
});

export function subRow(n, over = {}) {
  return {
    id: "00000000-0000-4000-8000-" + String(n).padStart(12, "0"),
    email: "person" + n + "@example.org", status: "confirmed",
    consent_at: daysAgo(30 - (n % 20)), confirmed_at: daysAgo(29), unsubscribed_at: null,
    unsubscribe_token: "11111111-1111-4111-8111-" + String(n).padStart(12, "0"),
    categories: [], confirm_sent_at: daysAgo(29), ...over
  };
}

export function makeWorld({ deals = [], subs = [], brevoContacts = "auto", ledger = [] } = {}) {
  const w = {
    deals, subs, ledger: ledger.slice(), sent: [], calls: [], noLedger: false,
    failBrevoList: false, sendStatus: null, sendNetworkError: false, brevoUnsubscribed: new Set(), brevoBlocked: new Set()
  };
  w.contacts = () => (brevoContacts === "auto"
    ? w.subs.map((s) => ({
        email: s.email, id: 1, listIds: [3],
        emailBlacklisted: w.brevoBlocked.has(s.email),
        listUnsubscribed: w.brevoUnsubscribed.has(s.email) ? [3] : []
      }))
    : brevoContacts);
  const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
  w.fetch = async (url, opts = {}) => {
    const u = new URL(url);
    const method = (opts.method || "GET").toUpperCase();
    w.calls.push(method + " " + u.pathname);
    const q = u.searchParams;
    if (u.origin === SB) {
      const table = u.pathname.replace("/rest/v1/", "");
      if (table === "deals") return json(w.deals.filter((d) => d.published && d.source !== "seed"));
      if (table === "subscribers" && method === "GET") {
        if (q.get("confirm_sent_at") && q.get("confirm_sent_at").startsWith("gte.")) {
          const since = q.get("confirm_sent_at").slice(4);
          return json(w.subs.filter((s) => s.confirm_sent_at && s.confirm_sent_at >= since).map((s) => ({ id: s.id })));
        }
        const live = w.subs.filter((s) => s.status === "confirmed" && s.confirmed_at && !s.unsubscribed_at);
        const off = Number(q.get("offset") || 0), lim = Number(q.get("limit") || 1000);
        return json(live.slice(off, off + lim));
      }
      if (table === "digest_sends") {
        if (w.noLedger) return json({ code: "PGRST205", message: "Could not find the table 'public.digest_sends'" }, 404);
        if (method === "GET") return json(w.ledger);
        if (method === "POST") {
          const body = JSON.parse(opts.body);
          if (w.ledger.some((r) => r.subscriber_id === body.subscriber_id && r.send_date === body.send_date)) return json([]);
          const row = { ...body, claimed_at: NOW.toISOString(), sent_at: null };
          w.ledger.push(row);
          return json([row], 201);
        }
        const sid = (q.get("subscriber_id") || "").replace("eq.", "");
        const date = (q.get("send_date") || "").replace("eq.", "");
        if (method === "PATCH") {
          const row = w.ledger.find((r) => r.subscriber_id === sid && r.send_date === date);
          if (row) Object.assign(row, JSON.parse(opts.body));
          return json(row ? [row] : []);
        }
        if (method === "DELETE") {
          w.ledger = w.ledger.filter((r) => !(r.subscriber_id === sid && r.send_date === date));
          return json([]);
        }
      }
      return json({ message: "unmocked " + table }, 500);
    }
    if (u.origin === "https://api.brevo.com") {
      if (u.pathname === "/v3/contacts/lists/3/contacts") {
        if (w.failBrevoList) return json({ message: "boom" }, 500);
        const off = Number(q.get("offset") || 0), lim = Number(q.get("limit") || 50);
        return json({ contacts: w.contacts().slice(off, off + lim), count: w.contacts().length });
      }
      if (u.pathname === "/v3/smtp/email" && method === "POST") {
        if (w.sendNetworkError) throw new TypeError("network down");
        if (w.sendStatus) return json({ message: "refused" }, w.sendStatus);
        const body = JSON.parse(opts.body);
        w.sent.push(body);
        return json({ messageId: "<m" + w.sent.length + ">" }, 201);
      }
    }
    return json({ message: "unmocked " + url }, 500);
  };
  return w;
}

export const ENV = {
  MINTFIND_DIGEST_ENABLED: "true", BREVO_API_KEY: "test-brevo-key", SUPABASE_URL: SB, SUPABASE_SECRET_KEY: "test-secret"
};
