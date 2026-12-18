/* Same-product check for eBay-style duplicates.
   Used by scripts/import-ebay-deals.mjs before insert, and by the deal lists
   (home rails, /deals/, category pages, search) so a repeated photo or title
   is shown once even when the database still has the extra rows.

   Two listings are the same product when any of these hold:
   - token-set similarity of the normalised title is at least 0.8
   - the image URL is the same (eBay size suffixes count as the same photo)
   - they share an eBay epid or item group, when either value is present
   The cheapest price stays. At the same price, the better seller feedback stays.
   An existing published row wins a tie when feedback is missing, so a re-import
   does not swap an equal-priced listing for a new seller every run. */
(function (root, factory) {
  var api = factory();
  if (root) root.MintFindDedupe = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})(typeof window !== "undefined" ? window : (typeof globalThis !== "undefined" ? globalThis : this), function () {
  "use strict";

  var NEAR_DUPLICATE_SIMILARITY = 0.7;
  var PRODUCT_SIMILARITY = 0.8;

  var TITLE_STOP_WORDS = new Set(("a an the and or for with of to in on by from at as is it its this that new uk free " +
    "delivery postage fast p&p sale offer brand genuine original high quality premium best gift").split(" "));
  var TITLE_COLOURS = new Set(("black white grey gray silver gold golden rose pink red blue navy green beige brown cream " +
    "purple orange yellow khaki olive teal turquoise burgundy ivory charcoal multicolour multicolored multicoloured").split(" "));
  var TITLE_SIZES = new Set("xs s m l xl xxl xxxl small medium large size sizes pack pcs pc piece pieces set".split(" "));
  var GENDER_WORDS = { mens: "men", men: "men", man: "men", mans: "men", womens: "women", women: "women", woman: "women", womans: "women", ladies: "women", ladys: "women", boys: "boys", boy: "boys", girls: "girls", girl: "girls", kids: "kids", kid: "kids", childrens: "kids", children: "kids" };

  function titleTokens(title) {
    var words = String(title || "").toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .split(" ")
      .filter(Boolean)
      .filter(function (w) { return !/\d/.test(w); })
      .filter(function (w) { return !TITLE_STOP_WORDS.has(w) && !TITLE_COLOURS.has(w) && !TITLE_SIZES.has(w); })
      .map(function (w) { return GENDER_WORDS[w] || (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w); });
    return new Set(words);
  }

  function titleSimilarity(a, b) {
    if (!a.size || !b.size) return 0;
    var inter = 0;
    a.forEach(function (w) { if (b.has(w)) inter++; });
    return inter / (a.size + b.size - inter);
  }

  function isNearDuplicate(a, b) {
    if (!a.size || !b.size) return false;
    if (titleSimilarity(a, b) >= NEAR_DUPLICATE_SIMILARITY) return true;
    var small = a.size <= b.size ? a : b;
    var big = a.size <= b.size ? b : a;
    if (small.size < 3) return false;
    var allIn = true;
    small.forEach(function (w) { if (!big.has(w)) allIn = false; });
    return allIn;
  }

  function num(v) {
    if (v === null || v === undefined || v === "") return null;
    var n = Number(v);
    return isFinite(n) ? n : null;
  }

  /* eBay serves one photo at several sizes (.../s-l500.jpg and .../s-l1600.jpg). */
  function normaliseImageUrl(url) {
    var s = String(url || "").trim().toLowerCase();
    if (!s) return "";
    s = s.split("#")[0].split("?")[0];
    s = s.replace(/\/s-l\d+(\.[a-z0-9]+)$/i, "/s-l$1");
    s = s.replace(/\$_\d+(\.[a-z0-9]+)$/i, "$_$1");
    return s;
  }

  function snapshot(item) {
    var src = item && item.row ? item.row : (item || {});
    var price = num(src.sale_price);
    if (price === null) price = num(src.now_price_gbp);
    if (price === null) price = num(item && item.sale_price);
    var pct = num(item && item.feedbackPercent);
    if (pct === null) pct = num(item && item.feedback_percent);
    if (pct === null) pct = num(src.feedback_percent);
    var score = num(item && item.feedbackScore);
    if (score === null) score = num(item && item.feedback_score);
    if (score === null) score = num(src.feedback_score);
    return {
      title: String(src.title || (item && item.title) || ""),
      image: normaliseImageUrl(src.image_url || src.image || (item && (item.image_url || item.image)) || ""),
      price: price === null ? Infinity : price,
      feedbackPercent: pct || 0,
      feedbackScore: score || 0,
      epid: String((item && item.epid) || src.epid || "").trim(),
      itemGroup: String((item && (item.itemGroup || item.item_group)) || src.item_group || "").trim(),
      existing: !!(item && item.existing),
      tokens: null
    };
  }

  function tokensOf(snap) {
    if (!snap.tokens) snap.tokens = titleTokens(snap.title);
    return snap.tokens;
  }

  function sameProduct(a, b) {
    if (a.epid && b.epid && a.epid === b.epid) return true;
    if (a.itemGroup && b.itemGroup && a.itemGroup === b.itemGroup) return true;
    if (a.image && b.image && a.image === b.image) return true;
    var ta = tokensOf(a), tb = tokensOf(b);
    if (!ta.size || !tb.size) return false;
    return titleSimilarity(ta, tb) >= PRODUCT_SIMILARITY;
  }

  /* null means a tie on price and feedback: the caller keeps the earlier list index. */
  function better(a, b) {
    if (a.price !== b.price) return a.price < b.price ? a : b;
    var aKnown = a.feedbackPercent > 0 || a.feedbackScore > 0;
    var bKnown = b.feedbackPercent > 0 || b.feedbackScore > 0;
    if (aKnown && bKnown) {
      if (a.feedbackPercent !== b.feedbackPercent) return a.feedbackPercent > b.feedbackPercent ? a : b;
      if (a.feedbackScore !== b.feedbackScore) return a.feedbackScore > b.feedbackScore ? a : b;
    }
    /* A stored row has no feedback column. Don't let a new equal-priced seller replace it
       just because we can see the new seller's score. Two cards on the page can still
       prefer whichever score we actually have. */
    if (aKnown !== bKnown && a.existing === b.existing) return aKnown ? a : b;
    if (a.existing !== b.existing) return a.existing ? a : b;
    return null;
  }

  function dedupeList(list) {
    var items = Array.isArray(list) ? list : [];
    var snaps = items.map(snapshot);
    var parent = snaps.map(function (_, i) { return i; });
    function find(i) {
      while (parent[i] !== i) { parent[i] = parent[parent[i]]; i = parent[i]; }
      return i;
    }
    function unite(i, j) {
      var a = find(i), b = find(j);
      if (a !== b) parent[b] = a;
    }
    var i, j;
    for (i = 0; i < snaps.length; i++) {
      for (j = i + 1; j < snaps.length; j++) {
        if (sameProduct(snaps[i], snaps[j])) unite(i, j);
      }
    }
    function pick(left, right) {
      var w = better(snaps[left], snaps[right]);
      if (w === snaps[right]) return right;
      if (w === snaps[left]) return left;
      return left < right ? left : right;
    }
    var winner = {};
    for (i = 0; i < snaps.length; i++) {
      var root = find(i);
      winner[root] = winner[root] === undefined ? i : pick(winner[root], i);
    }
    var keep = {};
    Object.keys(winner).forEach(function (k) { keep[winner[k]] = true; });
    var kept = [], dropped = [], winnerOf = [];
    for (i = 0; i < items.length; i++) {
      var w = items[winner[find(i)]];
      winnerOf.push(w);
      (keep[i] ? kept : dropped).push(items[i]);
    }
    return { kept: kept, dropped: dropped, winnerOf: winnerOf };
  }

  /* candidates: importer deals { row, feedbackPercent, feedbackScore, epid, itemGroup }.
     existingRows: published deals already stored { id, external_id, title, image_url, sale_price }.
     A candidate with the same external_id as a stored row is a refresh of that row, not a second product. */
  function planDuplicates(candidates, existingRows) {
    var candExt = {};
    (candidates || []).forEach(function (d) {
      var id = d && d.row && d.row.external_id;
      if (id) candExt[String(id)] = d;
    });
    var pool = [];
    (candidates || []).forEach(function (d) {
      pool.push({
        existing: false,
        candidate: d,
        row: (d && d.row) || {},
        feedbackPercent: d && d.feedbackPercent,
        feedbackScore: d && d.feedbackScore,
        epid: (d && d.epid) || "",
        itemGroup: (d && d.itemGroup) || ""
      });
    });
    (existingRows || []).forEach(function (row) {
      if (!row || candExt[String(row.external_id)]) return;
      pool.push({ existing: true, candidate: null, row: row });
    });
    var result = dedupeList(pool);
    var kept = [];
    result.kept.forEach(function (item) { if (!item.existing && item.candidate) kept.push(item.candidate); });
    var losers = [];
    pool.forEach(function (item, index) {
      var winner = result.winnerOf[index];
      if (!winner || winner === item) return;
      var winnerExternalId = winner.candidate && winner.candidate.row ? String(winner.candidate.row.external_id || "") : "";
      var winnerIsExisting = !!winner.existing;
      if (item.existing && item.row && item.row.id) {
        losers.push({ id: item.row.id, winnerExternalId: winnerExternalId, winnerIsExisting: winnerIsExisting });
      } else if (item.candidate && item.row) {
        var prev = null;
        (existingRows || []).some(function (row) {
          if (row && String(row.external_id) === String(item.row.external_id)) { prev = row; return true; }
          return false;
        });
        if (prev && prev.id) losers.push({ id: prev.id, winnerExternalId: winnerExternalId, winnerIsExisting: winnerIsExisting });
      }
    });
    return { kept: kept, losers: losers };
  }

  /* Hide a stored duplicate only when its replacement is actually kept (or the
     winner is a row already in the database). A category cap must not unpublish
     the only copy and then drop the replacement. */
  function idsToUnpublish(plan, selectedExternalIds) {
    var allow = {};
    (selectedExternalIds || []).forEach(function (id) { if (id) allow[String(id)] = true; });
    var out = [], seen = {};
    ((plan && plan.losers) || []).forEach(function (l) {
      if (!l || !l.id || seen[l.id]) return;
      var keep = !!l.winnerIsExisting || !!(l.winnerExternalId && allow[l.winnerExternalId]);
      if (!keep) return;
      seen[l.id] = true;
      out.push(l.id);
    });
    return out;
  }

  return {
    NEAR_DUPLICATE_SIMILARITY: NEAR_DUPLICATE_SIMILARITY,
    PRODUCT_SIMILARITY: PRODUCT_SIMILARITY,
    titleTokens: titleTokens,
    titleSimilarity: titleSimilarity,
    isNearDuplicate: isNearDuplicate,
    normaliseImageUrl: normaliseImageUrl,
    sameProduct: sameProduct,
    snapshot: snapshot,
    dedupeList: dedupeList,
    planDuplicates: planDuplicates,
    idsToUnpublish: idsToUnpublish
  };
});
