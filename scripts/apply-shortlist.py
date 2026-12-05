#!/usr/bin/env python3
"""Merge live Deal Scout marketplace rows into assets/shortlist/items.json.

Data files keep plain ebay.co.uk / amazon.co.uk URLs. Tracking is added
in js/affiliate.js at display time. Existing Dunelm rows are left untouched.

Amazon now/was/percent figures are omitted from the public JSON, because
Associates rules do not license hand-copied Amazon prices.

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
    for key in ("condition_label", "share_url", "used_compare"):
        if row.get(key):
            item[key] = row[key]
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
