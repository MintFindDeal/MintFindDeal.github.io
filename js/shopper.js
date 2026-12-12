/* Personal Shopper v1: a plain-English matcher that runs in the browser (no AI service, no running cost).
   Reads budget, condition, category intent and keywords from what the visitor types, and ranks only real
   live MintFind deals (js/live-deals.js loadAll, which already hides expired and stale deals). Nothing is invented.
   - 15% floor for priced deals.
   - Amazon deals have no public price, so when a budget is set they are left out (never guessed) and the visitor
     is told. With no budget they can match and show only "See today's price on Amazon".
   - Fewer than 3 matches offers "Request a deal" (email to hello@mintfind.co.uk with their exact words).
   Same rules as the app (src/lib/personal-shopper.ts). */
(function (root) {
  "use strict";
  var EMAIL = "hello@mintfind.co.uk";
  var MIN_RESULTS = 3;
  var MIN_SAVING = 15;
  var STARTER_PROMPTS = ["Gift for my dad under £50", "Waterproof hiking boots", "Noise cancelling headphones", "Used watch under £150", "Air fryer"];
  var BUDGET_PATTERNS = [
  { re: /\b(?:under|below|less than|cheaper than|lower than|sub)\s*£?\s*(\d+(?:\.\d{1,2})?)/i, inclusive: false },
  { re: /\b(?:max(?:imum)?|up ?to|no more than|at most|within)\s*(?:of\s*)?£?\s*(\d+(?:\.\d{1,2})?)/i, inclusive: true },
  { re: /<\s*£?\s*(\d+(?:\.\d{1,2})?)/, inclusive: false },
  { re: /£\s*(\d+(?:\.\d{1,2})?)\s*(?:budget|max|or less|or under|tops)?/i, inclusive: true },
  { re: /\b(\d+(?:\.\d{1,2})?)\s*(?:pounds?|quid|gbp)\b/i, inclusive: true },
  { re: /\bbudget\s*(?:of|is)?\s*£?\s*(\d+(?:\.\d{1,2})?)/i, inclusive: true },
];
  var USED = /\b(?:used|second[- ]?hand|pre[- ]?owned|pre[- ]?loved|refurb(?:ished)?|ex[- ]display)\b/i;
  var NEW = /\b(?:brand new|new only|new condition|unused|boxed new)\b|^new\b|\bnew\s+(?:not used|only)\b/i;
  var SYNONYMS = {
  gift: { categories: ['jewellery', 'beauty', 'electricals'], gift: true },
  gifts: { categories: ['jewellery', 'beauty', 'electricals'], gift: true },
  present: { categories: ['jewellery', 'beauty', 'electricals'], gift: true },
  presents: { categories: ['jewellery', 'beauty', 'electricals'], gift: true },
  birthday: { categories: ['jewellery', 'beauty', 'electricals', 'home'], gift: true },
  christmas: { categories: ['jewellery', 'beauty', 'electricals', 'home'], gift: true },
  xmas: { categories: ['jewellery', 'beauty', 'electricals', 'home'], gift: true },
  partner: { categories: ['jewellery', 'beauty', 'electricals', 'home'], gift: true, who: true },
  friend: { categories: ['jewellery', 'beauty', 'electricals', 'home'], gift: true, who: true },
  dad: { who: true, categories: ['electricals', 'outdoor', 'jewellery', 'clothing'], gift: true },
  father: { who: true, categories: ['electricals', 'outdoor', 'jewellery', 'clothing'], gift: true },
  him: { who: true, categories: ['electricals', 'outdoor', 'jewellery', 'clothing'], gift: true },
  husband: { who: true, categories: ['electricals', 'outdoor', 'jewellery', 'clothing'], gift: true },
  boyfriend: { who: true, categories: ['electricals', 'outdoor', 'jewellery', 'clothing'], gift: true },
  mum: { who: true, categories: ['jewellery', 'beauty', 'home'], gift: true },
  mother: { who: true, categories: ['jewellery', 'beauty', 'home'], gift: true },
  her: { who: true, categories: ['jewellery', 'beauty', 'home'], gift: true },
  wife: { who: true, categories: ['jewellery', 'beauty', 'home'], gift: true },
  girlfriend: { who: true, categories: ['jewellery', 'beauty', 'home'], gift: true },
  kitchen: { categories: ['home'], also: ['air fryer', 'kettle', 'toaster', 'coffee', 'blender', 'pan', 'knife', 'cook'] },
  cooking: { categories: ['home'], also: ['air fryer', 'pan', 'cook', 'knife'] },
  tech: { categories: ['electricals'] },
  gadget: { categories: ['electricals'] },
  gadgets: { categories: ['electricals'] },
  electronics: { categories: ['electricals'] },
  headphones: { categories: ['electricals'], also: ['earbuds', 'headphone'] },
  earbuds: { categories: ['electricals'], also: ['headphones'] },
  tv: { categories: ['electricals'] },
  laptop: { categories: ['electricals', 'office'] },
  camping: { categories: ['outdoor'], also: ['tent', 'sleeping bag', 'camp'] },
  hiking: { categories: ['outdoor', 'sports'], also: ['walking', 'trail', 'hike'] },
  walking: { categories: ['outdoor', 'sports'], also: ['hiking'] },
  tent: { categories: ['outdoor'] },
  holiday: { categories: ['travel'], also: ['suitcase', 'luggage', 'cabin'] },
  travel: { categories: ['travel'] },
  suitcase: { categories: ['travel'], also: ['luggage'] },
  luggage: { categories: ['travel'], also: ['suitcase'] },
  watch: { categories: ['jewellery'], also: ['watches'] },
  watches: { categories: ['jewellery'], also: ['watch'] },
  ring: { categories: ['jewellery'] },
  necklace: { categories: ['jewellery'] },
  bracelet: { categories: ['jewellery'] },
  earrings: { categories: ['jewellery'] },
  jewellery: { categories: ['jewellery'] },
  jewelry: { categories: ['jewellery'], also: ['jewellery'] },
  perfume: { categories: ['beauty'], also: ['fragrance', 'parfum', 'eau de'] },
  fragrance: { categories: ['beauty'], also: ['perfume', 'parfum'] },
  aftershave: { categories: ['beauty'], also: ['fragrance', 'cologne'] },
  makeup: { categories: ['beauty'] },
  skincare: { categories: ['beauty'] },
  hair: { categories: ['beauty'] },
  desk: { categories: ['office'] },
  office: { categories: ['office'] },
  chair: { categories: ['office', 'home'] },
  gym: { categories: ['sports'], also: ['fitness', 'dumbbell', 'weights'] },
  fitness: { categories: ['sports'], also: ['gym'] },
  running: { categories: ['sports'], also: ['run', 'trainers'] },
  yoga: { categories: ['sports'] },
  boots: { categories: ['clothing', 'outdoor'], also: ['boot'] },
  trainers: { categories: ['clothing', 'sports'], also: ['sneakers'] },
  shoes: { categories: ['clothing'], also: ['shoe'] },
  jacket: { categories: ['clothing', 'outdoor'], also: ['coat'] },
  coat: { categories: ['clothing'], also: ['jacket'] },
  sofa: { categories: ['home'] },
  bedding: { categories: ['home'] },
  furniture: { categories: ['home'] },
};
  var STOP = {};
  "a an and any are as at be best buy cheap cheapest could deal deals find for from get good great i im in is it looking me my need of on or please some something the to under below up upto max maximum budget less than pounds pound quid gbp with want would like new used second hand pre owned preowned loved refurbished refurb brand only around about which that this one ones mine our your their".split(" ").forEach(function (w) { STOP[w] = 1; });
  var INTENT_ONLY = {};
  ['gift', 'gifts', 'present', 'presents', 'dad', 'father', 'him', 'husband', 'boyfriend', 'mum', 'mother', 'her', 'wife', 'girlfriend', 'men', 'mens', 'women', 'womens', 'someone', 'christmas', 'xmas', 'birthday', 'partner', 'friend'].forEach(function (w) { INTENT_ONLY[w] = 1; });
  var CATEGORY_WORDS = {
  clothing: 'clothing clothes shoes fashion',
  home: 'home furniture kitchen',
  electricals: 'electricals electronics tech',
  jewellery: 'jewellery jewelry watches',
  outdoor: 'outdoor camping',
  travel: 'travel holiday luggage',
  sports: 'sports fitness gym',
  beauty: 'beauty hair skincare',
  office: 'office desk',
};

  function money(v) { var n = Number(v); return isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null; }

  function parse(input) {
    var raw = String(input == null ? "" : input).trim().slice(0, 140);
    var text = raw.toLowerCase().replace(/[’']/g, "");
    var maxPrice = null, inclusive = true;
    for (var i = 0; i < BUDGET_PATTERNS.length; i++) {
      var m = text.match(BUDGET_PATTERNS[i].re);
      if (m) {
        var v = money(m[1]);
        if (v != null) { maxPrice = v; inclusive = BUDGET_PATTERNS[i].inclusive; text = text.replace(m[0], " "); break; }
      }
    }
    var condition = USED.test(text) ? "used" : NEW.test(text) ? "new" : null;
    var words = text.replace(/[^a-z0-9£ -]/g, " ").replace(/-/g, " ").split(/\s+/).filter(Boolean);
    var categories = [], keywords = [], gift = false;
    /* Recipient words (dad, mum, partner...) set the category order first, so they rank ahead of the generic gift categories. */
    var ordered = words.filter(function (w) { return SYNONYMS[w] && SYNONYMS[w].who; }).concat(words.filter(function (w) { return !(SYNONYMS[w] && SYNONYMS[w].who); }));
    ordered.forEach(function (w) {
      var s = Object.prototype.hasOwnProperty.call(SYNONYMS, w) ? SYNONYMS[w] : null;
      if (s) {
        s.categories.forEach(function (c) { if (categories.indexOf(c) === -1) categories.push(c); });
        if (s.gift) gift = true;
      }
      if (INTENT_ONLY[w]) { gift = gift || (w !== "men" && w !== "women"); return; }
      if (STOP[w] || /^£?\d+$/.test(w) || w.length < 2) return;
      if (keywords.indexOf(w) === -1) keywords.push(w);
    });
    return { raw: raw, maxPrice: maxPrice, inclusive: inclusive, condition: condition, categories: categories, keywords: keywords, gift: gift };
  }

  /* Live rows carry the shop label in category ("Jewellery & Watches") and the key in category_key ("jewellery");
     the unit-test rows use the key in category. Accept either, so category intent works on real deals. */
  var LABEL_KEYS = { "clothing & shoes": "clothing", "home & furniture": "home", "electricals": "electricals", "jewellery & watches": "jewellery", "outdoor & camping": "outdoor", "travel & holiday": "travel", "sports & fitness": "sports", "beauty & hair": "beauty", "office": "office" };
  function categoryKey(d) {
    var k = String(d.category_key || "").toLowerCase();
    if (CATEGORY_WORDS[k]) return k;
    k = String(d.category || "").toLowerCase();
    if (CATEGORY_WORDS[k]) return k;
    return LABEL_KEYS[k] || "";
  }

  function wordHit(text, word) {
    var stem = word.length > 4 && word.charAt(word.length - 1) === "s" ? word.slice(0, -1) : word;
    return new RegExp("(?:^|[^a-z0-9])" + stem.replace(/[^a-z0-9 ]/g, ""), "i").test(text);
  }

  function defaultRules() {
    var aff = root.MintFindAffiliate, live = root.MintFindLive;
    return {
      isAmazon: function (d) { return !!(aff && aff.isAmazonDeal(d)) || d.hide_price === true; },
      savingPercent: function (d) { return live ? live.savingPercent(d) : (d.discount_percent != null ? Number(d.discount_percent) : null); },
      price: function (d) { return aff && aff.totalToPay ? aff.totalToPay(d) : money(d.sale_price); },
      isShowable: function (d) { return live && live.isShowable ? live.isShowable(d) : true; }
    };
  }

  function match(rows, input, opts) {
    opts = opts || {};
    var q = typeof input === "string" ? parse(input) : input;
    var r = opts.rules || defaultRules();
    var limit = opts.limit || 12;
    var required = q.keywords;
    var hasIntent = required.length > 0 || q.categories.length > 0;
    var seen = {}, scored = [], backfill = [], amazonLeftOut = 0;
    (rows || []).forEach(function (d, order) {
      if (!d || !d.id || seen[d.id] || (r.isShowable && !r.isShowable(d))) return;
      seen[d.id] = 1;
      var amazon = r.isAmazon(d);
      var pct = amazon ? null : r.savingPercent(d);
      if (!amazon && (pct == null || pct < MIN_SAVING)) return;
      if (q.condition && (d.condition || "new") !== q.condition) return;
      var title = String(d.title || "").toLowerCase();
      var brand = String(d.brand || "").toLowerCase();
      var sub = [d.subcategory, d.item_type, d.section].filter(Boolean).join(" ").toLowerCase();
      var ck = categoryKey(d);
      var cat = (String(d.category || "") + " " + (CATEGORY_WORDS[ck] || "")).toLowerCase();
      var retailer = String(d.retailer || "").toLowerCase();
      var desc = String(d.description || d.blurb || "").toLowerCase();
      var score = 0, hits = 0;
      required.forEach(function (w) {
        var variants = [w].concat(SYNONYMS[w] && SYNONYMS[w].also ? SYNONYMS[w].also : []);
        var best = 0;
        variants.forEach(function (v) {
          var k = v === w ? 1 : 0.7;
          if (wordHit(title, v)) best = Math.max(best, 6 * k);
          else if (wordHit(brand, v)) best = Math.max(best, 5 * k);
          else if (wordHit(sub, v)) best = Math.max(best, 4 * k);
          else if (wordHit(cat, v)) best = Math.max(best, 3 * k);
          else if (wordHit(retailer, v)) best = Math.max(best, 2 * k);
          else if (wordHit(desc, v)) best = Math.max(best, 1 * k);
        });
        if (best > 0) hits += 1;
        score += best;
      });
      var rank = q.categories.indexOf(ck);
      if (rank >= 0) score += Math.max(1, 4 - rank);
      /* Words must find something. Gift words (gift, dad, mum, birthday...) are only a soft category boost, never required in the title. */
      var offCategory = hasIntent && (required.length > 0 ? hits === 0 : rank < 0);
      if (offCategory && !(q.gift && required.length === 0)) return;
      if (q.maxPrice != null) {
        if (amazon) { amazonLeftOut += 1; return; }
        var p = r.price(d);
        if (p == null || (q.inclusive ? p > q.maxPrice : p >= q.maxPrice)) return;
      }
      var item = { deal: d, score: score + (hits === required.length && hits > 1 ? 4 : 0), pct: pct || 0, order: order };
      if (offCategory) backfill.push(item); else scored.push(item);
    });
    function byScore(a, b) { return b.score - a.score || b.pct - a.pct || a.order - b.order; }
    scored.sort(byScore);
    /* A gift search with only a few deals in the suggested categories is topped up (up to the minimum) with the best-saving
       other live deals inside the budget, so a real gift idea is never hidden just because of its category. */
    if (backfill.length && scored.length < MIN_RESULTS) {
      backfill.sort(byScore);
      scored = scored.concat(backfill.slice(0, MIN_RESULTS - scored.length));
    }
    var deals = scored.slice(0, limit).map(function (x) { return x.deal; });
    return { query: q, deals: deals, amazonLeftOut: amazonLeftOut, offerRequest: deals.length < MIN_RESULTS };
  }

  function requestUrl(input) {
    var text = String(input == null ? "" : input).trim().slice(0, 140) || "a deal";
    return "mailto:" + EMAIL + "?subject=" + encodeURIComponent("Deal request: " + text) + "&body=" + encodeURIComponent("Hello MintFind,\n\nPlease look out for a deal on: " + text + "\n\nThank you");
  }

  var api = { EMAIL: EMAIL, MIN_RESULTS: MIN_RESULTS, STARTER_PROMPTS: STARTER_PROMPTS, parse: parse, match: match, requestUrl: requestUrl };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  root.MintFindShopper = api;
  if (typeof document === "undefined") return;

  /* ---------- UI: gold Personal Shopper button and a dialog ---------- */
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    Object.keys(attrs || {}).forEach(function (k) {
      if (k === "text") el.textContent = attrs[k];
      else if (k === "class") el.className = attrs[k];
      else el.setAttribute(k, attrs[k]);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }

  var dialog = null, rowsPromise = null;
  function loadRows() {
    if (!rowsPromise) rowsPromise = root.MintFindLive ? root.MintFindLive.loadAll(300).catch(function () { return []; }) : Promise.resolve([]);
    return rowsPromise;
  }

  function build() {
    var input = h("input", { type: "search", class: "shopper-input", maxlength: "140", placeholder: "e.g. gift for my dad under £50", "aria-label": "Describe what you are looking for", autocomplete: "off" });
    var form = h("form", { class: "shopper-form", role: "search" }, [input, h("button", { type: "submit", class: "shopper-go", "aria-label": "Find deals" }, ["Find"])]);
    var prompts = h("div", { class: "shopper-prompts" });
    var status = h("p", { class: "shopper-status", "aria-live": "polite" });
    var results = h("ol", { class: "top-deals-list shopper-results" });
    var request = h("div", { class: "shopper-request", hidden: "" });
    var close = h("button", { type: "button", class: "shopper-close", "aria-label": "Close Personal Shopper" }, ["×"]);
    var d = h("dialog", { class: "shopper", "aria-labelledby": "shopper-title" }, [
      h("div", { class: "shopper-panel" }, [
        close,
        h("span", { class: "gold-pill mf-sheen", text: "Personal Shopper" }),
        h("h2", { id: "shopper-title", class: "shopper-title", text: "What are you looking for?" }),
        h("p", { class: "shopper-sub", text: "Tell us in your own words, with a budget if you like. We only show real deals we have checked." }),
        form, prompts, status, results, request
      ])
    ]);
    STARTER_PROMPTS.forEach(function (p) {
      var b = h("button", { type: "button", class: "chip", text: p });
      b.addEventListener("click", function () { input.value = p; run(p); });
      prompts.appendChild(b);
    });
    function run(text) {
      text = String(text || "").trim();
      if (!text) { input.focus(); return; }
      status.textContent = "Looking through today's deals…";
      loadRows().then(function (rows) {
        var res = match(rows, text);
        while (results.firstChild) results.removeChild(results.firstChild);
        var ui = root.MintFindDealsUI;
        res.deals.forEach(function (deal) { if (ui) results.appendChild(ui.compactDealItem(deal)); });
        var msg = res.deals.length ? res.deals.length + " matching deal" + (res.deals.length === 1 ? "" : "s") + "." : "No matching deals right now.";
        if (res.amazonLeftOut > 0) msg += " Amazon deals are left out when you set a budget, because we don't show Amazon prices. Remove the budget to see them.";
        status.textContent = msg;
        while (request.firstChild) request.removeChild(request.firstChild);
        if (res.offerRequest) {
          request.hidden = false;
          request.appendChild(h("p", { class: "shopper-request-title", text: "Can't see the right deal?" }));
          request.appendChild(h("a", { class: "btn", href: requestUrl(res.query.raw) }, ["Request a deal"]));
        } else request.hidden = true;
      });
    }
    form.addEventListener("submit", function (e) { e.preventDefault(); run(input.value); });
    close.addEventListener("click", function () { d.close(); });
    d.addEventListener("click", function (e) { if (e.target === d) d.close(); });
    d._input = input;
    document.body.appendChild(d);
    return d;
  }

  function open() {
    if (!dialog) dialog = build();
    loadRows();
    if (dialog.showModal) dialog.showModal(); else dialog.setAttribute("open", "");
    dialog._input.focus();
  }

  function mount() {
    var head = document.querySelector("#shortlist .section-head, .browse-head, main .section-head");
    if (!head || document.querySelector(".shopper-open")) return;
    var btn = h("button", { type: "button", class: "shopper-open", "aria-haspopup": "dialog" }, [
      h("span", { class: "shopper-open-mark", "aria-hidden": "true", text: "✦" }),
      h("span", { class: "shopper-open-label", text: "Personal Shopper" }),
      h("span", { class: "shopper-open-sub", text: "Tell us what you want, we find the deals" })
    ]);
    btn.addEventListener("click", open);
    head.appendChild(btn);
  }
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", mount); else mount();
})(typeof window !== "undefined" ? window : globalThis);
