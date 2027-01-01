export const SOURCE = "https://www.airalo.com/products.xml?currency=GBP";
const NS = "http://base.google.com/ns/1.0";

type Plan = (string | number)[];
type Country = { name: string; plans: Plan[] };
export type Snapshot = {
  source: string;
  currency: "GBP";
  checked: string;
  feedPackageCount: number;
  countryPackageCount: number;
  countries: Record<string, Country>;
};

export class RefreshError extends Error {
  code: string;
  constructor(code: string) { super(code); this.code = code; }
}

function decode(text: string): string {
  return text.replace(/&([^;\s]*);?/g, (whole: string, entity: string) => {
    const named: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };
    if (!whole.endsWith(";")) throw new RefreshError("invalid_xml");
    if (Object.prototype.hasOwnProperty.call(named, entity)) return named[entity];
    const n = /^#x[0-9a-f]+$/i.test(entity) ? parseInt(entity.slice(2), 16)
      : /^#[0-9]+$/.test(entity) ? parseInt(entity.slice(1), 10) : NaN;
    if (!Number.isInteger(n) || n <= 0 || n > 0x10ffff) throw new RefreshError("invalid_xml");
    return String.fromCodePoint(n);
  });
}

export function londonDate(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(now);
  const get = (t: string) => parts.find(p => p.type === t)!.value;
  return get("year") + "-" + get("month") + "-" + get("day");
}

const cmp = (a: string, b: string) => {
  // Python compares Unicode code points.
  const x = Array.from(a), y = Array.from(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) {
    const d = x[i].codePointAt(0)! - y[i].codePointAt(0)!;
    if (d) return d;
  }
  return x.length - y.length;
};

/* Incremental XML reader: the uncompressed feed is about 16 MB, so only the
   current package and the compact result are retained. */
export async function buildSnapshot(stream: ReadableStream<Uint8Array>, checked: string): Promise<Snapshot> {
  const reader = stream.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  const countries = new Map<string, Country>();
  const seen = new Set<string>();
  const stack: string[] = [];
  const keep = new Set(["id", "price", "custom_label_1", "custom_label_2", "custom_label_3", "sale_price", "availability", "item_group_id", "canonical_link", "link"]);
  let fields: Map<string, string> | null = null;
  let details = new Map<string, string>();
  let detailName = "", detailValue = "";
  let capture: { path: string; text: string } | null = null;
  let prefix = "g";
  let feedCount = 0, countryCount = 0;
  let rootSeen = false, buffer = "", bytes = 0;

  function finishItem() {
    if (!fields) throw new RefreshError("invalid_xml");
    feedCount++;
    const get = (k: string) => (fields!.get(k) || "").trim();
    const price = /^([0-9]+(?:\.[0-9]{1,2})?) GBP$/.exec(get("price"));
    if (!price || (get("custom_label_1") && get("custom_label_1") !== "GBP")) throw new RefreshError("wrong_currency_or_price");
    if (get("sale_price")) throw new RefreshError("unexpected_sale_price");
    const id = get("id");
    if (!id || seen.has(id)) throw new RefreshError("invalid_package_id");
    seen.add(id);
    const group = get("item_group_id");
    if (group.startsWith("country-") && get("availability") === "in_stock") {
      const name = details.get("Coverage") || "";
      const canonical = get("canonical_link"), link = get("link");
      const c = /^https:\/\/www\.airalo\.com\/([a-z0-9-]+)-esim$/.exec(canonical);
      if (!c || !name) throw new RefreshError("invalid_country");
      const slug = c[1];
      const start = canonical + "/", end = "?currency=GBP";
      const pkg = link.startsWith(start) && link.endsWith(end) ? link.slice(start.length, -end.length) : "";
      if (!/^[A-Za-z0-9._+-]+$/.test(pkg)) throw new RefreshError("invalid_package_link");
      const days = /^([0-9]+) [Dd]ays?$/.exec(get("custom_label_3"));
      let data = get("custom_label_2");
      const pence = Math.round(Number(price[1]) * 100);
      if (!days || !data || pence <= 0) throw new RefreshError("incomplete_package");
      if (data.toLowerCase() === "unlimited" || data.toLowerCase() === "unlimited gb") data = "Unlimited";
      let country = countries.get(slug);
      if (!country) { country = { name, plans: [] }; countries.set(slug, country); }
      if (country.name !== name) throw new RefreshError("conflicting_country");
      const plan: Plan = [data, Number(days[1]), pence, pkg];
      if ((details.get("Plan type") || "").includes("Calls")) plan.push(1);
      country.plans.push(plan);
      country.plans.sort((a, b) => (Number(a[2]) - Number(b[2])) || (Number(b[1]) - Number(a[1])) || cmp(String(a[3]), String(b[3])));
      if (country.plans.length > 3) country.plans.length = 3;
      countryCount++;
    }
    fields = null;
  }

  function text(value: string) {
    if (!stack.length) {
      if (value.trim().replace(/^\uFEFF$/, "")) throw new RefreshError("invalid_xml");
      return;
    }
    if (capture) capture.text += value;
  }

  function open(tag: string) {
    if (tag.startsWith("!")) throw new RefreshError("invalid_xml");
    const self = /\/\s*$/.test(tag);
    const body = self ? tag.replace(/\/\s*$/, "") : tag;
    const name = /^[^\s/>]+/.exec(body)?.[0];
    if (!name) throw new RefreshError("invalid_xml");
    if (!stack.length) {
      if (rootSeen || name !== "rss") throw new RefreshError("invalid_xml");
      rootSeen = true;
      const ns = /(?:^|\s)xmlns:([A-Za-z0-9_-]+)\s*=\s*["']http:\/\/base\.google\.com\/ns\/1\.0["']/.exec(body);
      if (!ns || !body.includes(NS)) throw new RefreshError("invalid_xml");
      prefix = ns[1];
    }
    stack.push(name);
    const g = prefix + ":";
    if (stack.length === 3 && stack[1] === "channel" && name === "item") {
      fields = new Map(); details = new Map();
    } else if (fields && stack.length === 4 && name.startsWith(g)) {
      const local = name.slice(g.length);
      if (keep.has(local) && !fields.has(local)) capture = { path: "field:" + local, text: "" };
      if (local === "product_detail") { detailName = ""; detailValue = ""; }
    } else if (fields && stack.length === 5 && stack[3] === g + "product_detail") {
      if (name === g + "attribute_name") capture = { path: "detail:name", text: "" };
      if (name === g + "attribute_value") capture = { path: "detail:value", text: "" };
    }
    if (self) close(name);
  }

  function close(name: string) {
    if (stack[stack.length - 1] !== name) throw new RefreshError("invalid_xml");
    const g = prefix + ":";
    if (fields) {
      if (capture && ((stack.length === 4 && capture.path.startsWith("field:")) ||
          (stack.length === 5 && capture.path.startsWith("detail:")))) {
        if (capture.path.startsWith("field:")) fields.set(capture.path.slice(6), capture.text);
        else if (capture.path === "detail:name") detailName = capture.text;
        else detailValue = capture.text;
        capture = null;
      }
      if (stack.length === 4 && name === g + "product_detail") details.set(detailName, detailValue);
      if (stack.length === 3 && name === "item") finishItem();
    }
    stack.pop();
  }

  function parse(final: boolean) {
    let i = 0;
    while (i < buffer.length) {
      const lt = buffer.indexOf("<", i);
      if (lt < 0) {
        if (final) { text(decode(buffer.slice(i))); i = buffer.length; }
        break;
      }
      if (lt > i) text(decode(buffer.slice(i, lt)));
      i = lt;
      let end = -1, size = 0, kind = "tag";
      if (buffer.startsWith("<![CDATA[", i)) { end = buffer.indexOf("]]>", i + 9); size = 3; kind = "cdata"; }
      else if (buffer.startsWith("<!--", i)) { end = buffer.indexOf("-->", i + 4); size = 3; kind = "skip"; }
      else if (buffer.startsWith("<?", i)) { end = buffer.indexOf("?>", i + 2); size = 2; kind = "skip"; }
      else {
        let quote = "";
        for (let j = i + 1; j < buffer.length; j++) {
          const ch = buffer[j];
          if (quote) { if (ch === quote) quote = ""; }
          else if (ch === '"' || ch === "'") quote = ch;
          else if (ch === ">") { end = j; size = 1; break; }
        }
      }
      if (end < 0) {
        if (final || buffer.length - i > 1024 * 1024) throw new RefreshError("invalid_xml");
        break;
      }
      if (kind === "cdata") text(buffer.slice(i + 9, end));
      else if (kind === "tag") {
        const tag = buffer.slice(i + 1, end);
        if (tag.startsWith("/")) close(tag.slice(1).trim());
        else open(tag);
      }
      i = end + size;
    }
    buffer = buffer.slice(i);
    if (buffer.length > 1024 * 1024) throw new RefreshError("invalid_xml");
  }

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 64 * 1024 * 1024) throw new RefreshError("feed_too_large");
      buffer += decoder.decode(value, { stream: true });
      parse(false);
    }
    buffer += decoder.decode();
    parse(true);
  } catch (e) {
    try { await reader.cancel(); } catch { /* already closed */ }
    throw e;
  } finally {
    reader.releaseLock();
  }
  if (!rootSeen || stack.length || !feedCount || !countryCount) throw new RefreshError("invalid_xml");
  const sorted: Record<string, Country> = Object.fromEntries(
    Array.from(countries.keys()).sort(cmp).map(key => [key, countries.get(key)!])
  );
  return {
    source: SOURCE, currency: "GBP", checked, feedPackageCount: feedCount,
    countryPackageCount: countryCount, countries: sorted
  };
}
