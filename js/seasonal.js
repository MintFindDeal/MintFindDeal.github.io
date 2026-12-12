/* Seasonal Picks: a small shelf that follows the UK retail calendar (Europe/London date).
   January: January Sales. February: Late Winter Picks. March to April: Spring & Easter Picks.
   May to August: Summer & Holiday Picks. September to October: Autumn Picks.
   November: Black Friday Picks. December: Winter & Christmas Picks.
   Curated only from real live deals: seasonal keywords first, then the season's categories, then any live deal,
   so the shelf is never empty while deals exist. Priced deals must be 15% off or more. Amazon deals pass through
   untouched and are shown the Amazon way (no price, no %, no photo). Same rules as the app (src/lib/seasonal-picks.ts). */
(function (root) {
  "use strict";
  var MIN_SAVING = 15;

  var SEASONS = [
    { key: "january-sales", label: "January Sales", subtitle: "The best of the New Year reductions", months: [1],
      categories: ["clothing", "home", "electricals", "sports"],
      keywords: ["sale", "fitness", "gym", "yoga", "dumbbell", "treadmill", "running", "storage", "organis", "organiz", "planner", "coat", "jacket", "boots", "bedding", "duvet"] },
    { key: "late-winter", label: "Late Winter Picks", subtitle: "Warm layers and little luxuries", months: [2],
      categories: ["clothing", "home", "jewellery", "beauty"],
      keywords: ["coat", "jacket", "puffer", "boots", "knit", "jumper", "cardigan", "wool", "cashmere", "scarf", "throw", "blanket", "heater", "perfume", "fragrance", "necklace", "bracelet", "ring", "valentine"] },
    { key: "spring-easter", label: "Spring & Easter Picks", subtitle: "Fresh starts for home, garden and wardrobe", months: [3, 4],
      categories: ["home", "outdoor", "clothing", "sports"],
      keywords: ["garden", "spring", "easter", "planter", "patio", "hose", "mower", "trainers", "sneaker", "cleaning", "vacuum", "cordless", "bike", "cycling", "walking", "hiking", "rain jacket", "chocolate"] },
    { key: "summer-holiday", label: "Summer & Holiday Picks", subtitle: "Ready for getaways, garden days and long evenings", months: [5, 6, 7, 8],
      categories: ["travel", "outdoor", "sports", "clothing"],
      keywords: ["luggage", "suitcase", "cabin", "holdall", "travel", "swim", "bikini", "sun", "sunglasses", "spf", "tent", "camping", "sleeping bag", "bbq", "barbecue", "cool box", "cooler", "fan", "sandals", "shorts", "linen", "paddle", "picnic"] },
    { key: "autumn", label: "Autumn Picks", subtitle: "Back to routine, cosy nights in", months: [9, 10],
      categories: ["office", "clothing", "home", "electricals"],
      keywords: ["school", "laptop", "backpack", "rucksack", "desk", "office", "notebook", "monitor", "keyboard", "coat", "jacket", "boots", "knit", "jumper", "candle", "throw", "blanket", "slow cooker", "heater", "halloween"] },
    { key: "black-friday", label: "Black Friday Picks", subtitle: "The standout reductions of the year", months: [11],
      categories: ["electricals", "home", "beauty", "jewellery"],
      keywords: ["black friday", "tv", "headphones", "earbuds", "speaker", "soundbar", "air fryer", "coffee", "vacuum", "dyson", "ninja", "echo", "fire tv", "kindle", "console", "watch", "perfume", "fragrance", "gift"] },
    { key: "winter-christmas", label: "Winter & Christmas Picks", subtitle: "Considered gifts and winter comforts", months: [12],
      categories: ["jewellery", "beauty", "electricals", "home", "clothing"],
      keywords: ["gift", "christmas", "xmas", "advent", "stocking", "coat", "jacket", "puffer", "jumper", "knit", "cashmere", "scarf", "gloves", "boots", "slippers", "pyjama", "dressing gown", "perfume", "fragrance", "aftershave", "watch", "necklace", "bracelet", "earrings", "candle", "throw", "blanket", "echo", "fire tv", "lego", "headphones"] }
  ];

  function ukMonth(date) {
    date = date || new Date();
    try {
      var m = Number(new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", month: "numeric" }).format(date));
      if (m >= 1 && m <= 12) return m;
    } catch (e) { /* no time zone data: UTC is at most an hour behind UK time */ }
    return date.getUTCMonth() + 1;
  }
  function seasonForMonth(month) {
    for (var i = 0; i < SEASONS.length; i++) if (SEASONS[i].months.indexOf(month) !== -1) return SEASONS[i];
    return SEASONS[SEASONS.length - 1];
  }
  function seasonFor(date) { return seasonForMonth(ukMonth(date)); }

  var cache = {};
  function pattern(k) {
    if (!cache[k]) cache[k] = new RegExp("(?:^|[^a-z0-9])" + k.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "i");
    return cache[k];
  }
  function keywordHits(d, season) {
    var text = [d.title, d.brand, d.subcategory, d.item_type].filter(Boolean).join(" ").toLowerCase();
    var hits = 0;
    season.keywords.forEach(function (k) { if (pattern(k).test(text)) hits += 1; });
    return hits;
  }
  function score(d, season) {
    var rank = season.categories.indexOf(d.category || "");
    return Math.min(keywordHits(d, season), 3) * 10 + (rank < 0 ? 0 : (season.categories.length - rank) * 2);
  }
  /* opts.isAmazon(d) and opts.savingPercent(d) come from the site's own Amazon and saving rules. */
  function passesFloor(d, opts) {
    if (opts.isAmazon(d) || d.hide_price === true) return true;
    var pct = opts.savingPercent(d);
    return pct != null && pct >= MIN_SAVING;
  }
  function addedAt(d) { var t = Date.parse(d.created_at || d.updated_at || ""); return isFinite(t) ? t : 0; }

  function curate(rows, season, opts) {
    opts = opts || {};
    var limit = opts.limit || 6;
    var perCategory = opts.perCategory || 2;
    var exclude = {};
    (opts.excludeIds || []).forEach(function (id) { exclude[id] = 1; });
    var rules = { isAmazon: opts.isAmazon || function () { return false; }, savingPercent: opts.savingPercent || function (d) { return d.discount_percent != null ? Number(d.discount_percent) : null; } };
    var seen = {};
    var items = [];
    (rows || []).forEach(function (d) {
      if (!d || !d.id || seen[d.id] || !passesFloor(d, rules)) return;
      seen[d.id] = 1;
      items.push({ deal: d, order: items.length, hits: keywordHits(d, season), score: score(d, season), inSeason: season.categories.indexOf(d.category || "") !== -1, added: addedAt(d), excluded: !!exclude[d.id] });
    });
    function by(a, b) { return b.score - a.score || b.added - a.added || a.order - b.order; }
    var tiers = [
      items.filter(function (x) { return !x.excluded && x.hits > 0; }).sort(by),
      items.filter(function (x) { return !x.excluded && x.hits === 0 && x.inSeason; }).sort(by),
      items.filter(function (x) { return !x.excluded && x.hits === 0 && !x.inSeason; }).sort(by),
      items.filter(function (x) { return x.excluded; }).sort(by)
    ];
    var picked = [], perCat = {};
    [true, false].forEach(function (capped) {
      (capped ? tiers.slice(0, 3) : tiers).forEach(function (tier) {
        tier.forEach(function (x) {
          if (picked.length >= limit || picked.indexOf(x) !== -1) return;
          var c = x.deal.category || "";
          if (capped && (perCat[c] || 0) >= perCategory) return;
          picked.push(x);
          perCat[c] = (perCat[c] || 0) + 1;
        });
      });
    });
    return picked.map(function (x) { return x.deal; });
  }

  var api = { SEASONS: SEASONS, MIN_SAVING: MIN_SAVING, ukMonth: ukMonth, seasonForMonth: seasonForMonth, seasonFor: seasonFor, keywordHits: keywordHits, passesFloor: passesFloor, curate: curate };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MintFindSeasonal = api;
})(typeof window !== "undefined" ? window : globalThis);
