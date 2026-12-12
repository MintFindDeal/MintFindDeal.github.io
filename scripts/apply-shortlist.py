#!/usr/bin/env python3
"""Merge live Deal Scout marketplace rows into assets/shortlist/items.json.

Data files keep plain ebay.co.uk / amazon.co.uk URLs. Tracking is added
in js/affiliate.js at display time. Existing Dunelm and Currys rows are left untouched.

Amazon now/was/percent figures are omitted from the public JSON, because
Associates rules do not license hand-copied Amazon prices. Those figures, and
the Camel price-history notes, are kept for the private deal_evidence seed
(see scripts/seed-supabase.mjs) and are never shown on the site.

Hotel, flight and holiday rows (travel_type: hotel, flight or holiday) use a
15% floor against the same seller's 30-day average price for those same dates
(usual_price / usual_source_name / usual_source_url / usual_checked_at /
usual_history_from). They are only listed after at least 30 days of recorded
checks for that seller, hotel or route, and dates. Luggage and holiday clothing
in Travel & Holiday use the standard product rule. See js/travel.js and
supabase/migrations/20261206121000_travel_deals.sql.

Amazon deals sitting exactly on the 15% line are held back: there is no
margin if the price moves. The two Google Pixel Watch 4 deals from the
5 Dec 2026 shortlist were held back for that reason, and were dropped on
7 Dec 2026 when they were no longer at least 30% off.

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

- gender: optional, who it is for: "men", "women", "boys", "girls",
  "baby", "unisex", or the legacy value "kids" (shown under both Boys
  and Girls). Leave it out unless it is obvious from the product. A
  deal without it shows under All only; unisex shows under both Men
  and Women.
- postage: optional GBP. 0 means free postage. When present, it is
  added to the used price before the discount figure is worked out.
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
AMAZON_FILE = "amazon-shortlist-2026-12-07.json"
PROTECTED_RETAILERS = {"dunelm", "currys"}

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


# Optional category overrides, used only when a later brief disagrees with Scout.
# The 7 Dec 2026 shortlist files the Ninja SLUSHi under Home & Furniture, so
# the earlier Electricals override is not applied.
AMAZON_CATEGORY_BY_ASIN = {}
# Keep the slugs already on the site, so a later import does not change deal URLs.
AMAZON_SLUG_BY_ASIN = {
    "B0CJV5HY1P": "ultrahuman-ring-air",
    "B07PRBW52M": "morphy-richards-easycharge-iron",
    "B0DKXXSTJ1": "ninja-slushi-fs301uk",
    "B0H26K8SNS": "tefal-ingenio-dual-xxl-air-fryer",
    "B09QT3TW41": "prestige-scratch-guard-frying-pans",
    "B0F3DKSDQ3": "osmo-super-ice-hair-mask",
    "B097PYFD9W": "fjallraven-mens-logo-sweatshirt",
    "B075VH42YJ": "jack-jones-glenn-slim-jeans",
    "B0B4PY8PWN": "serenelife-22l-portable-camping-toilet",
    # 11 Dec 2026 batch 1
    "B0CN41YQKQ": "amazon-fire-tv-stick-4k-select",
    "B0G2D26DYL": "ring-battery-video-doorbell-2k",
    "B0C7J4LHS5": "breville-3-in-1-ultimate-snack-maker",
    "B08F9W8MBL": "thomas-sabo-ear-climber-white-stones",
    "B07W6H7PY2": "logitech-g-pro-x-2-lightspeed-headset",
    # 11 Dec 2026 batch 2
    "B09B96TG33": "echo-dot-2022-charcoal",
    "B0FZPWV6WT": "ring-outdoor-camera-2k-plug-in",
    "B015YP7788": "beurer-po60-bluetooth-pulse-oximeter",
    "B00OP26T4K": "instant-pot-duo-5-7l-multi-cooker",
    "B084HVCPRT": "wenko-base-ironing-board",
    "B001QOJ47E": "levis-501-original-fit-jeans-30w-34l",
    "B09MXCCT1C": "levis-512-slim-taper-jeans-32w-34l",
    "B01GBAJPP8": "brandit-mens-flannel-check-shirt-3xl",
    "B07V1SKR4Y": "thomas-sabo-maze-star-pendant",
    "B07TY8MGFZ": "thomas-sabo-star-stud-earrings-h2081",
    "B01DUC2S40": "perricone-md-face-finishing-tinted-moisturiser-spf30",
    "B018IWKT2K": "it-cosmetics-bye-bye-pores-pressed-powder",
    "B07QPGYKSQ": "shimano-altus-fc-mt210-chainset",
    "B092VJWJRF": "sram-sx-eagle-12-speed-rear-derailleur",
    "B09LHX3717": "sammies-by-samsonite-happy-sammies-kids-cabin-suitcase",
    "B01ACI6C0Q": "rite-in-the-rain-weatherproof-hard-cover-notebook",
    "B0G41B64GH": "moleskine-18-month-weekly-planner-2026-2027",
    "B06XCBV4B9": "show-me-a4-mini-whiteboards-pack-of-30",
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


# The 5 Dec 2026 Scout file used status "live". Later files use "carried over"
# or "new" for deals that should be listed, and keep rejects in a separate array.
AMAZON_LISTABLE_STATUSES = {"live", "carried over", "new"}


def live_rows(data, *, amazon=False):
    if not data:
        return []
    rows = data if isinstance(data, list) else data.get("deals") or data.get("items") or []
    out = []
    for row in rows:
        if not isinstance(row, dict):
            continue
        status = str(row.get("status") or "").strip().lower()
        if amazon and status in AMAZON_LISTABLE_STATUSES:
            out.append(row)
        elif not amazon and status == "live":
            out.append(row)
    return out


def was_evidenced(row: dict) -> bool:
    if row.get("was_evidenced") is True or row.get("was_price_evidenced") is True:
        return True
    label = str(row.get("ref_label") or "").strip().lower()
    return label == "was"


def amazon_brand(title: str) -> str:
    """Brand taken from the start of the product title, nothing else."""
    t = (title or "").strip()
    if t.lower().startswith("morphy richards"):
        return t[: len("Morphy Richards")]
    if t.upper().startswith("JACK & JONES"):
        return t[: len("JACK & JONES")]
    if t.lower().startswith("thomas sabo"):
        return t[: len("Thomas Sabo")]
    if t.lower().startswith('perricone md'):
        return t[: len('perricone md')]
    if t.lower().startswith('it cosmetics'):
        return t[: len('it cosmetics')]
    if t.lower().startswith('rite in the rain'):
        return t[: len('rite in the rain')]
    if t.lower().startswith('sammies by samsonite'):
        return "Samsonite"
    return t.split()[0] if t else ""


def amazon_blurb(title: str) -> str:
    """A short line using only words already in the official title."""
    t = (title or "").lower()
    if "smart ring" in t and "no subscription" in t:
        return "A smart ring with no subscription."
    if "cordless steam iron" in t:
        return "A cordless steam iron."
    if "frozen drinks maker" in t:
        return "A frozen drinks maker."
    if "air fryer" in t:
        return "An 11L air fryer." if "11l" in t else "An air fryer."
    if "frying pan set of 2" in t:
        return "A non-stick frying pan set of 2."
    if "hair mask" in t:
        return "A brightening hair mask." if "brightening" in t else "A hair mask."
    if "logo sweatshirt" in t:
        return "A men's logo sweatshirt." if "men's" in t or "mens " in t else "A logo sweatshirt."
    if "slim fit jeans" in t:
        return "Slim fit jeans."
    if "portable camping toilet" in t:
        return "A 22L portable camping toilet." if "22l" in t else "A portable camping toilet."
    if "fire tv stick 4k select" in t:
        return "A Fire TV Stick 4K Select."
    if "battery video doorbell" in t:
        return "A battery video doorbell."
    if "3-in-1 ultimate snack maker" in t:
        return "A 3-in-1 snack maker."
    if "ear climber" in t:
        return "Sterling silver ear climber earrings." if "sterling silver" in t else "Ear climber earrings."
    if "wireless gaming headset" in t:
        return "A wireless gaming headset."
    if 'echo dot (2022' in t:
        return 'An Echo Dot smart speaker.'
    if 'outdoor camera 2k' in t:
        return 'A plug-in outdoor camera.'
    if 'pulse oximeter' in t:
        return 'A Bluetooth pulse oximeter.'
    if 'instant pot duo 5.7l' in t:
        return 'A 5.7L 7-in-1 multi cooker.'
    if 'wenko base ironing board' in t:
        return 'An ironing board.'
    if '501 original fit jeans' in t:
        return 'Original fit jeans.'
    if '512 slim taper' in t:
        return 'Slim taper jeans.'
    if 'flannel check shirt' in t:
        return 'A flannel check shirt.'
    if 'maze star' in t:
        return 'A sterling silver pendant.'
    if 'h2081' in t:
        return 'Sterling silver stud earrings.'
    if 'tinted moisturiser spf30' in t:
        return 'A tinted moisturiser with SPF30.'
    if 'bye bye pores' in t:
        return 'A pressed powder.'
    if 'fc-mt210' in t:
        return 'A 9-speed chainset.'
    if 'sx eagle' in t:
        return 'A 12-speed rear derailleur.'
    if 'happy sammies' in t:
        return "A kids' upright cabin suitcase."
    if 'rite in the rain' in t:
        return 'A weatherproof notebook.'
    if 'moleskine 18-month weekly planner' in t:
        return 'An 18-month weekly planner.'
    if 'mini whiteboards' in t:
        return 'A pack of 30 mini whiteboards.'
    return ""


def amazon_checked_at(row: dict) -> str:
    """Start of the recorded check window, as UTC. London is GMT in December."""
    raw = str(row.get("checked_at") or "")
    m = re.search(r"(\d{4})-(\d{2})-(\d{2})(?:[ T](\d{2}):(\d{2}))?", raw)
    if not m:
        return ""
    hour, minute = m.group(4), m.group(5)
    if hour is None:
        return f"{m.group(1)}-{m.group(2)}-{m.group(3)}"
    return f"{m.group(1)}-{m.group(2)}-{m.group(3)}T{hour}:{minute}:00Z"


def amazon_listable(row: dict) -> bool:
    """Listable Amazon rows strictly above 15% off. Exactly 15% is held back."""
    if str(row.get("status") or "").strip().lower() not in AMAZON_LISTABLE_STATUSES:
        return False
    pct = row.get("pct_off")
    if pct is None:
        pct = row.get("percent_off")
    try:
        return float(pct) > 15
    except (TypeError, ValueError):
        return False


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
        item["image"] = ""
        item["rrp"] = False
        asin = str(row.get("asin") or "").strip()
        if asin:
            item["asin"] = asin
            item["url"] = f"https://www.amazon.co.uk/dp/{asin}"
            if asin in AMAZON_SLUG_BY_ASIN:
                item["slug"] = AMAZON_SLUG_BY_ASIN[asin]
        if asin in AMAZON_CATEGORY_BY_ASIN:
            item["category"] = AMAZON_CATEGORY_BY_ASIN[asin]
        if not item["brand"]:
            item["brand"] = amazon_brand(title)
        blurb = amazon_blurb(title)
        if blurb:
            item["blurb"] = blurb
        checked_at = amazon_checked_at(row)
        if checked_at:
            item["checked_at"] = checked_at
        day = None
        m = re.match(r"(\d{4})-(\d{2})-(\d{2})", checked_at)
        if m:
            months = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split()
            day = f"{int(m.group(3))} {months[int(m.group(2)) - 1]} {m.group(1)}"
        item["checked"] = (
            f"We checked the 15% rule on {day}. See today's price on Amazon."
            if day
            else "We checked the 15% rule. See today's price on Amazon."
        )
        # Seller, RRP flag and prices stay out of the public Amazon row (prices go to deal_evidence).
        item.pop("seller", None)
        item.pop("rrp", None)
        return item
    item["was_price_gbp"] = row.get("was_price_gbp")
    item["now_price_gbp"] = row.get("now_price_gbp")
    item["percent_off"] = row.get("percent_off")
    # Used and refurbished rows carry a comparison with the same model new (see /how-we-price/#used).
    # postage: optional GBP; 0 means free. Included in the discount figure when present.
    # checked_at: date the used listing price was checked ("5 Dec 2026" or YYYY-MM-DD).
    # seller_type: "private" or "business" on used eBay items; missing is treated as private.
    # evidence: private record, never shown on the site (see the module docstring).
    for key in ("condition_label", "share_url", "used_compare", "postage", "checked_at", "seller_type", "evidence"):
        if row.get(key) is not None and row.get(key) != "":
            item[key] = row[key]
    gender = str(row.get("gender") or "").strip().lower()
    if gender in ("men", "women", "boys", "girls", "baby", "kids", "unisex"):
        item["gender"] = gender
    travel_type = str(row.get("travel_type") or "").strip().lower()
    if travel_type in ("hotel", "flight", "holiday"):
        item["travel_type"] = travel_type
        for key in (
            "travel_key", "destination", "stay_from", "stay_to", "nights",
            "price_per_person", "travel_total_gbp", "total_price", "party_size",
            "included", "departure_airport", "usual_price", "usual_price_gbp",
            "usual_source_name", "usual_source_url", "usual_checked_at",
            "usual_history_from",
        ):
            if row.get(key) is not None and row.get(key) != "":
                item[key] = row[key]
        usual = row.get("usual_price") if row.get("usual_price") is not None else row.get("usual_price_gbp")
        headline = row.get("price_per_person")
        if headline is None:
            headline = row.get("now_price_gbp")
        try:
            usual_n, head_n = float(usual), float(headline)
            if usual_n <= 0 or head_n >= usual_n or ((usual_n - head_n) / usual_n) * 100 < 15:
                raise ValueError("below 15%")
        except (TypeError, ValueError) as exc:
            raise SystemExit(f"{item.get('slug')}: travel deals must be at least 15% below the 30-day usual price ({exc})")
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
    amazon = live_rows(load_json(deals_dir / AMAZON_FILE), amazon=True)
    if not (deals_dir / EBAY_FILE).exists() and not (deals_dir / AMAZON_FILE).exists():
        print(f"No Deal Scout marketplace files in {deals_dir}; leaving items.json unchanged.")
        return 0

    for row in ebay:
        item = as_item(row, "eBay")
        if item["slug"] in kept_slugs:
            continue
        added.append(item)
        kept_slugs.add(item["slug"])
    amazon_kept, amazon_held = [], []
    for row in amazon:
        if not amazon_listable(row):
            amazon_held.append(row.get("asin") or row.get("title"))
            continue
        item = as_item(row, "Amazon", amazon=True)
        if item["slug"] in kept_slugs:
            continue
        added.append(item)
        amazon_kept.append(item["slug"])
        kept_slugs.add(item["slug"])

    ITEMS.write_text(json.dumps(kept + added, indent=2, ensure_ascii=False) + "\n")
    print(
        f"Wrote {ITEMS}: {len(kept)} protected, {len(added)} added "
        f"(eBay live {len(ebay)}, Amazon added {len(amazon_kept)}, held back {len(amazon_held)})."
    )
    if amazon_held:
        print("Held back (exactly 15% or not listable): " + ", ".join(str(x) for x in amazon_held))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
