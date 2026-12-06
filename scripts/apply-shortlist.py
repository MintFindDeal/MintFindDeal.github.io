#!/usr/bin/env python3
"""Merge live Deal Scout marketplace rows into assets/shortlist/items.json.

Data files keep plain ebay.co.uk / amazon.co.uk URLs. Tracking is added
in js/affiliate.js at display time. Existing Dunelm rows are left untouched.

Amazon now/was/percent figures are omitted from the public JSON, because
Associates rules do not license hand-copied Amazon prices.

Used and refurbished rows (condition: "used") are only listed when a
used_compare object holds, as checked in js/affiliate.js:

  used_compare: {
    "new_price_gbp": 249.99,
    "retailer": "Currys",
    "url": "https://...",
    "checked": "5 Dec 2026",
    "delivery": 0
  }

- new_price_gbp: cheapest new price for the same model, in stock, same
  specification (for example the same storage or size). Never an RRP,
  and never Amazon or eBay.
- retailer / url: a UK retailer we can link to, and the https URL of
  that exact product page.
- checked: date the new price was checked ("5 Dec 2026" or YYYY-MM-DD).
- delivery: optional GBP. Omit this if the new price already includes
  delivery. 0 means free or included.

Also accepted on the used row itself:

- gender: optional, who it is for: "men", "women", "kids" or "unisex".
  Leave it out unless it is obvious from the product. A deal without it
  shows under All only; unisex shows under both Men and Women.
- postage: optional GBP. 0 means free postage. When present, it is
  added to the used price before the 30% figure is worked out.
- seller_type: on used eBay items, "private" or "business". Used eBay
  items from private sellers have an eBay Buyer Protection fee added
  to the used total (item price only, not postage): £0.10 plus 7% of
  the price up to £20, 4% of the portion from £20 to £300, and 2% of
  the portion from £300 to £4,000, with nothing on the amount above
  £4,000. If seller_type is missing on a used eBay item, it is treated
  as private. Business sellers are not charged this fee. The fee is
  worked out in js/affiliate.js (ebayBuyerProtectionFee).
- checked_at: date the used listing price was checked. If it is
  missing, a date is read from the checked sentence where possible.
  If either check date is more than 7 days old, the deal is hidden.
- condition_label: seller's grade, for example "Good - Refurbished".
  A hyphen with spaces is shown as an en dash (Good – Refurbished).
- evidence: a dated record for our files, never shown on the site.
  Suggested fields: checked_at, used_price_seen, new_price_seen, and
  an optional screenshot path. Example:

    "evidence": {
      "checked_at": "2026-12-05",
      "used_price_seen": 139.99,
      "new_price_seen": 249.99,
      "screenshot": "evidence/2026-12-05-example.jpg"
    }

The saving is (new total minus used total) / new total. Used total is
now_price_gbp, plus postage when postage is present, plus any eBay
Buyer Protection fee. New total is new_price_gbp plus
used_compare.delivery when delivery is present.

Usage:
  python3 scripts/apply-shortlist.py
  python3 scripts/apply-shortlist.py /path/to/mintfind-deals
"""

from __future__ import annotations

import json
import re
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parents[1]
ITEMS = SITE / "assets" / "shortlist" / "items.json"
DEFAULT_DEALS = Path("/workspace/mintfind-deals")
EBAY_FILE = "ebay-shortlist-2026-12-05.json"
AMAZON_FILE = "amazon-shortlist-2026-12-05.json"
PROTECTED_RETAILERS = {"dunelm"}

CATEGORIES = {
    "clothing and shoes": "Clothing & Shoes",
    "clothing & shoes": "Clothing & Shoes",
    "clothing": "Clothing & Shoes",
    "home and furniture": "Home & Furniture",
    "home & furniture": "Home & Furniture",
    "electricals": "Electricals",
    "jewellery and watches": "Jewellery & Watches",
    "jewellery & watches": "Jewellery & Watches",
    "jewelry and watches": "Jewellery & Watches",
    "outdoor and camping": "Outdoor & Camping",
    "outdoor & camping": "Outdoor & Camping",
    "travel and holiday": "Travel & Holiday",
    "travel & holiday": "Travel & Holiday",
    "sports and fitness": "Sports & Fitness",
    "sports & fitness": "Sports & Fitness",
    "beauty and hair": "Beauty & Hair",
    "beauty & hair": "Beauty & Hair",
    "office": "Office",
}


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "-", (text or "").lower()).strip("-")
    return s or "deal"


def locked_category(value: str) -> str:
    raw = (value or "").strip()
    return CATEGORIES.get(raw.lower(), raw)


def load_json(path: Path):
    if not path.exists():
        return None
    return json.loads(path.read_text())


def live_rows(data):
    if not data:
        return []
    rows = data if isinstance(data, list) else data.get("deals") or data.get("items") or []
    out = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        status = str(row.get("status") or "").strip().lower()
        if status == "live":
            out.append(row)
    return out


def was_evidenced(row: dict) -> bool:
    if row.get("was_evidenced") is True or row.get("was_price_evidenced") is True:
        return True
    label = str(row.get("ref_label") or "").strip().lower()
    return label == "was"


def as_item(row: dict, retailer: str, *, amazon: bool = False) -> dict:
    title = (row.get("title") or "").strip()
    brand = (row.get("brand") or "").strip()
    slug = (row.get("slug") or slugify(f"{brand} {title}" if brand else title)).strip()
    url = (row.get("url") or row.get("item_url") or row.get("listing_url") or "").strip()
    if amazon:
        asin = (row.get("asin") or "").strip()
        if asin and not url:
            url = f"https://www.amazon.co.uk/dp/{asin}"
    checked = row.get("checked") or row.get("checked_europe_london")
    if checked and "Prices checked" not in str(checked) and "may have changed" not in str(checked):
        # Keep Scout's own timestamp phrase if it is already a sentence; otherwise wrap it.
        checked = f"Checked {checked}, may have changed."
    item = {
        "slug": slug,
        "brand": brand,
        "title": title,
        "retailer": retailer,
        "url": url,
        "category": locked_category(row.get("category") or ""),
        "condition": (row.get("condition") or "new").strip().lower(),
        "image": "" if amazon else (row.get("image") or row.get("image_url") or ""),
        "rrp": False,
        "checked": checked or "Checked when listed, may have changed.",
        "affiliate": True,
    }
    seller = (row.get("seller") or row.get("seller_name") or "").strip()
    if seller:
        item["seller"] = seller
    if amazon:
        item["hide_price"] = True
        if row.get("asin"):
            item["asin"] = str(row["asin"]).strip()
        return item
    item["was_price_gbp"] = row.get("was_price_gbp")
    item["now_price_gbp"] = row.get("now_price_gbp")
    item["percent_off"] = row.get("percent_off")
    # Used and refurbished rows carry a comparison with the same model new (see /how-we-price/#used).
    # postage: optional GBP; 0 means free. Included in the 30% figure when present.
    # checked_at: date the used listing price was checked ("5 Dec 2026" or YYYY-MM-DD).
    # seller_type: "private" or "business" on used eBay items; missing is treated as private.
    # evidence: private record, never shown on the site (see the module docstring).
    for key in ("condition_label", "share_url", "used_compare", "postage", "checked_at", "seller_type", "evidence"):
        if row.get(key) is not None and row.get(key) != "":
            item[key] = row[key]
    gender = str(row.get("gender") or "").strip().lower()
    if gender in ("men", "women", "kids", "unisex"):
        item["gender"] = gender
    if was_evidenced(row):
        item["ref_label"] = "Was"
        if row.get("ref_caption"):
            item["ref_caption"] = row["ref_caption"]
    else:
        item["ref_label"] = "Previously"
        if row.get("ref_caption"):
            item["ref_caption"] = row["ref_caption"]
    return item


def main() -> int:
    deals_dir = Path(sys.argv[1]) if len(sys.argv) > 1 else DEFAULT_DEALS
    current = load_json(ITEMS) or []
    kept = [row for row in current if str(row.get("retailer") or "").strip().lower() in PROTECTED_RETAILERS]
    kept_slugs = {row.get("slug") for row in kept}

    added = []
    ebay = live_rows(load_json(deals_dir / EBAY_FILE))
    amazon = live_rows(load_json(deals_dir / AMAZON_FILE))
    if not (deals_dir / EBAY_FILE).exists() and not (deals_dir / AMAZON_FILE).exists():
        print(f"No Deal Scout marketplace files in {deals_dir}; leaving items.json unchanged.")
        return 0

    for row in ebay:
        item = as_item(row, "eBay")
        if item["slug"] in kept_slugs:
            continue
        added.append(item)
        kept_slugs.add(item["slug"])
    for row in amazon:
        item = as_item(row, "Amazon", amazon=True)
        if item["slug"] in kept_slugs:
            continue
        added.append(item)
        kept_slugs.add(item["slug"])

    ITEMS.write_text(json.dumps(kept + added, indent=2, ensure_ascii=False) + "\n")
    print(f"Wrote {ITEMS}: {len(kept)} protected, {len(added)} added (eBay live {len(ebay)}, Amazon live {len(amazon)}).")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
