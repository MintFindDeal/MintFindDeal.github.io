#!/usr/bin/env node
/* node scripts/build-airalo-snapshot.mjs <downloaded-airalo.xml> [checked-YYYY-MM-DD]
   Source: https://www.airalo.com/products.xml?currency=GBP
   Uses Python's standard XML parser; writes only after validating the whole feed. */
import { execFileSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const [input, checked] = process.argv.slice(2);
if (!input) throw new Error("Usage: node scripts/build-airalo-snapshot.mjs <feed.xml> [YYYY-MM-DD]");
const date = checked || new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || Number.isNaN(Date.parse(date))) throw new Error("Invalid checked date");

const parser = String.raw`
import sys, json, re, xml.etree.ElementTree as ET
ns = "{http://base.google.com/ns/1.0}"
root = ET.parse(sys.argv[1]).getroot()
if root.tag != "rss": raise SystemExit("Not an RSS feed")
items = root.findall("./channel/item")
if not items: raise SystemExit("Empty feed")
countries = {}
regional = 0
unavailable = 0
seen = set()
for item in items:
    def get(k):
        el = item.find(ns + k)
        return (el.text or "").strip() if el is not None else ""
    price = re.fullmatch(r"([0-9]+(?:\.[0-9]{1,2})?) GBP", get("price"))
    if not price or (get("custom_label_1") and get("custom_label_1") != "GBP"):
        raise SystemExit("Unexpected currency or price: " + get("price"))
    if get("sale_price"):
        raise SystemExit("Unexpected sale price; review before importing")
    ident = get("id")
    if not ident or ident in seen: raise SystemExit("Missing or duplicate package id")
    seen.add(ident)
    group = get("item_group_id")
    if not group.startswith("country-"):
        regional += 1
        continue
    if get("availability") != "in_stock":
        unavailable += 1
        continue
    details = {}
    for d in item.findall(ns + "product_detail"):
        details[d.findtext(ns + "attribute_name")] = d.findtext(ns + "attribute_value")
    name = details.get("Coverage") or ""
    canonical, link = get("canonical_link"), get("link")
    prefix_match = re.fullmatch(r"https://www\.airalo\.com/([a-z0-9-]+)-esim", canonical)
    if not prefix_match or not name: raise SystemExit("Unexpected country: " + group)
    slug = prefix_match.group(1)
    link_match = re.fullmatch(re.escape(canonical) + r"/([A-Za-z0-9._+-]+)\?currency=GBP", link)
    if not link_match: raise SystemExit("Unexpected package link: " + link)
    days = re.fullmatch(r"([0-9]+) [Dd]ays?", get("custom_label_3"))
    data = get("custom_label_2")
    pence = int(round(float(price.group(1)) * 100))
    if not days or not data or pence <= 0: raise SystemExit("Incomplete package: " + ident)
    data = "Unlimited" if data.lower() in ("unlimited", "unlimited gb") else data
    c = countries.setdefault(slug, {"name": name, "plans": []})
    if c["name"] != name: raise SystemExit("Conflicting country: " + slug)
    plan = [data, int(days.group(1)), pence, link_match.group(1)]
    if "Calls" in (details.get("Plan type") or ""): plan.append(1)
    c["plans"].append(plan)
for c in countries.values():
    c["plans"].sort(key=lambda p: (p[2], -p[1], p[3]))
    c["plans"] = c["plans"][:3]
out = {
  "source": "https://www.airalo.com/products.xml?currency=GBP",
  "currency": "GBP",
  "checked": sys.argv[2],
  "feedPackageCount": len(items),
  "countryPackageCount": len(items) - regional - unavailable,
  "countries": dict(sorted(countries.items()))
}
print(json.dumps(out, ensure_ascii=False, separators=(",", ":")))
`;
const out = execFileSync("python3", ["-c", parser, input, date], { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 });
writeFileSync(fileURLToPath(new URL("../assets/airalo-esim.json", import.meta.url)), out);
const data = JSON.parse(out);
console.log(JSON.stringify({ checked: data.checked, currency: data.currency, feedPackageCount: data.feedPackageCount, countryPackageCount: data.countryPackageCount, countries: Object.keys(data.countries).length }));
