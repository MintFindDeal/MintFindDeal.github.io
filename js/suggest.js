/* MintFind search suggestions.
   As the visitor types in the header search box, this lists matches from the deals that are
   actually loaded right now (js/live-deals.js: live deals, or items.json if the deals service
   is down): retailers, brands, the nine categories, the sections inside them (Garden & DIY,
   Gaming) and deal titles. Nothing is sent anywhere else and nothing is invented: a retailer
   or brand only appears if a deal on show has it. Sections are always offered, even before
   any deal is tagged, so they can be found by typing.

   Accessible combobox (ARIA 1.2 list autocomplete): the input keeps focus, the list is a
   listbox, aria-activedescendant points at the highlighted option. Arrow keys move, Enter
   picks, Escape closes. With nothing highlighted, Enter runs the ordinary search. */
(function (root) {
  "use strict";

  var doc = root.document;
  var CATEGORY_LABELS = (root.MintFindLive && root.MintFindLive.CATEGORY_LABELS) || {
    clothing: "Clothing & Shoes", home: "Home & Furniture", electricals: "Electricals", jewellery: "Jewellery & Watches",
    outdoor: "Outdoor & Camping", travel: "Travel & Holiday", sports: "Sports & Fitness", beauty: "Beauty & Hair", office: "Office"
  };
  var LABEL_TO_KEY = {};
  Object.keys(CATEGORY_LABELS).forEach(function (k) { LABEL_TO_KEY[CATEGORY_LABELS[k]] = k; });
  var SECTIONS = (root.MintFindLive && root.MintFindLive.SECTIONS) || {
    "garden-diy": { key: "garden-diy", label: "Garden & DIY", category: "home" },
    "gaming": { key: "gaming", label: "Gaming", category: "electricals" }
  };

  /* ---- Matching (pure; also used by the tests) ---- */
  function lower(s) { return String(s == null ? "" : s).toLowerCase(); }
  function isWordChar(ch) { return /[a-z0-9\u00c0-\u024f]/i.test(ch); }

  /* Where the typed text matches `text`, or null. rank 0 = starts with it, 1 = a word starts with
     it, 2 = it appears inside a word, 3 = every typed word starts a word (titles only, any order).
     ranges are [start, end) pairs in `text`, for highlighting. */
  function matchText(text, query, allowTokens) {
    var t = lower(text), q = lower(query).replace(/\s+/g, " ").trim();
    if (!q || !t || t.length !== String(text).length) return q && t ? { rank: 3, ranges: [] } : null;
    if (t.indexOf(q) === 0) return { rank: 0, ranges: [[0, q.length]] };
    var at = -1, i = t.indexOf(q);
    while (i !== -1) {
      if (at === -1) at = i;
      if (!isWordChar(t.charAt(i - 1))) return { rank: 1, ranges: [[i, i + q.length]] };
      i = t.indexOf(q, i + 1);
    }
    /* Letters in the middle of a word only count once three have been typed ("c" should not find Richards). */
    if (at !== -1 && q.length >= 3) return { rank: 2, ranges: [[at, at + q.length]] };
    if (allowTokens) {
      var tokens = q.split(" "), ranges = [];
      if (tokens.length > 1) {
        var ok = tokens.every(function (tok) {
          var j = t.indexOf(tok);
          while (j !== -1) {
            if (!isWordChar(t.charAt(j - 1))) { ranges.push([j, j + tok.length]); return true; }
            j = t.indexOf(tok, j + 1);
          }
          return false;
        });
        if (ok) return { rank: 3, ranges: ranges.sort(function (a, b) { return a[0] - b[0]; }) };
      }
    }
    return null;
  }

  /* The things that can be suggested, from the deals on show. */
  function buildIndex(deals) {
    var retailers = {}, brands = {}, cats = {}, titles = [];
    Object.keys(CATEGORY_LABELS).forEach(function (k) { cats[k] = { kind: "category", key: k, label: CATEGORY_LABELS[k], count: 0 }; });
    if (cats.travel) cats.travel.label = "Travel";
    cats.luggage = { kind: "category", key: "luggage", label: "Luggage & Travel Gear", count: 0 };
    var sections = {};
    Object.keys(SECTIONS).forEach(function (k) {
      var s = SECTIONS[k];
      sections[k] = { kind: "section", key: s.key, category: s.category, label: s.label, sub: CATEGORY_LABELS[s.category] || s.category, count: 0 };
    });
    (deals || []).forEach(function (d) {
      if (!d) return;
      var r = String(d.retailer || "").trim(), b = String(d.brand || "").trim();
      var ck = d.category_key || LABEL_TO_KEY[d.category] || "";
      if (r) { var rk = r.toLowerCase(); (retailers[rk] = retailers[rk] || { kind: "retailer", label: r, count: 0 }).count += 1; }
      if (b) { var bk = b.toLowerCase(); (brands[bk] = brands[bk] || { kind: "brand", label: b, count: 0 }).count += 1; }
      if (ck === "travel" && !d.travel_type) cats.luggage.count += 1;
      else if (ck && cats[ck]) cats[ck].count += 1;
      var sk = d.section && sections[d.section] ? d.section : "";
      if (sk) sections[sk].count += 1;
      if (d.title && (d.slug || d.id)) titles.push({ kind: "deal", label: String(d.title), slug: d.slug || "", id: d.id || "", sub: r });
    });
    /* A brand that is also a shop (Dunelm) is listed once, as the retailer. */
    Object.keys(brands).forEach(function (k) { if (retailers[k]) delete brands[k]; });
    function vals(o) { return Object.keys(o).map(function (k) { return o[k]; }); }
    return { retailers: vals(retailers), brands: vals(brands), categories: vals(cats).concat(vals(sections)), deals: titles };
  }

  function pickTop(list, query, limit, allowTokens) {
    var hits = [];
    list.forEach(function (it, order) {
      var m = matchText(it.label, query, allowTokens);
      if (m) hits.push({ item: it, m: m, order: order });
    });
    hits.sort(function (a, b) {
      return a.m.rank - b.m.rank || (b.item.count || 0) - (a.item.count || 0) || a.item.label.localeCompare(b.item.label, "en-GB") || a.order - b.order;
    });
    return hits.slice(0, limit).map(function (h) { return { item: h.item, ranges: h.m.ranges }; });
  }

  var GROUPS = [
    ["retailers", "Retailers"],
    ["brands", "Brands"],
    ["categories", "Categories"],
    ["deals", "Deals"]
  ];
  function suggest(index, query, limits) {
    var out = [];
    GROUPS.forEach(function (g) {
      var rows = pickTop(index[g[0]], query, limits[g[0]], g[0] === "deals");
      if (rows.length) out.push({ key: g[0], label: g[1], rows: rows });
    });
    return out;
  }

  var api = { matchText: matchText, buildIndex: buildIndex, suggest: suggest };
  root.MintFindSuggest = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (!doc) return;

  /* ---- The dropdown ---- */
  var form = doc.querySelector(".search");
  var input = form && form.querySelector("input");
  if (!form || !input) return;

  var small = root.matchMedia ? root.matchMedia("(max-width: 720px)") : { matches: false };
  function limits() { return small.matches ? { retailers: 2, brands: 2, categories: 2, deals: 3 } : { retailers: 3, brands: 3, categories: 3, deals: 4 }; }

  var LIST_ID = "site-suggest";
  var list = doc.createElement("div");
  list.className = "suggest";
  list.id = LIST_ID;
  list.setAttribute("role", "listbox");
  list.setAttribute("aria-label", "Search suggestions");
  list.hidden = true;
  var status = doc.createElement("p");
  status.className = "visually-hidden";
  status.setAttribute("role", "status");
  status.setAttribute("aria-live", "polite");
  form.appendChild(list);
  form.appendChild(status);

  input.setAttribute("role", "combobox");
  input.setAttribute("aria-autocomplete", "list");
  input.setAttribute("aria-haspopup", "listbox");
  input.setAttribute("aria-expanded", "false");
  input.setAttribute("aria-controls", LIST_ID);
  input.setAttribute("autocapitalize", "off");
  input.setAttribute("autocorrect", "off");
  input.setAttribute("spellcheck", "false");
  input.setAttribute("autocomplete", "off");

  var index = buildIndex([]);
  var loaded = false, loading = false;
  var options = [], active = -1;

  function ensureLoaded() {
    if (loaded || loading) return;
    var live = root.MintFindLive;
    if (!live || !live.loadAll) { loaded = true; return; }
    loading = true;
    live.loadAll().then(function (deals) { index = buildIndex(deals); }, function () { /* keep categories only */ })
      .then(function () { loaded = true; loading = false; if (doc.activeElement === input) render(); });
  }

  function el(tag, cls, text) { var e = doc.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; }
  function highlighted(parent, text, ranges) {
    var pos = 0;
    ranges.forEach(function (r) {
      if (r[0] < pos) return;
      if (r[0] > pos) parent.appendChild(doc.createTextNode(text.slice(pos, r[0])));
      parent.appendChild(el("mark", null, text.slice(r[0], r[1])));
      pos = r[1];
    });
    if (pos < text.length) parent.appendChild(doc.createTextNode(text.slice(pos)));
  }

  function setActive(n) {
    active = n;
    options.forEach(function (o, i) { o.el.setAttribute("aria-selected", i === n ? "true" : "false"); });
    if (n >= 0 && options[n]) {
      input.setAttribute("aria-activedescendant", options[n].el.id);
      if (options[n].el.scrollIntoView) options[n].el.scrollIntoView({ block: "nearest" });
    } else input.removeAttribute("aria-activedescendant");
  }

  function fit() {
    var vv = root.visualViewport;
    var top = list.getBoundingClientRect().top;
    var bottom = vv ? vv.offsetTop + vv.height : root.innerHeight;
    list.style.maxHeight = Math.max(168, Math.min(bottom - top - 12, 540)) + "px";
  }

  function close() {
    list.hidden = true;
    input.setAttribute("aria-expanded", "false");
    input.removeAttribute("aria-activedescendant");
    options = []; active = -1;
  }

  function render() {
    var q = input.value.replace(/\s+/g, " ").trim();
    if (!q) { close(); status.textContent = ""; return; }
    var groups = suggest(index, q, limits());
    while (list.firstChild) list.removeChild(list.firstChild);
    options = []; active = -1;
    if (!groups.length) { close(); status.textContent = loaded ? "No suggestions. Press Enter to search." : ""; return; }
    groups.forEach(function (g) {
      var labelId = "sg-label-" + g.key;
      var box = el("div", "suggest-group");
      box.setAttribute("role", "group");
      box.setAttribute("aria-labelledby", labelId);
      var lab = el("p", "suggest-label", g.label);
      lab.id = labelId;
      box.appendChild(lab);
      g.rows.forEach(function (row) {
        var it = row.item;
        var o = el("div", "suggest-opt suggest-" + it.kind);
        o.id = "sg-opt-" + options.length;
        o.setAttribute("role", "option");
        o.setAttribute("aria-selected", "false");
        var main = el("span", "suggest-main");
        var name = el("span", "suggest-name");
        highlighted(name, it.label, row.ranges);
        main.appendChild(name);
        if ((it.kind === "deal" || it.kind === "section") && it.sub) main.appendChild(el("span", "suggest-sub", it.sub));
        o.appendChild(main);
        if (it.kind !== "deal" && it.count > 0) o.appendChild(el("span", "suggest-hint", it.count === 1 ? "1 deal" : it.count + " deals"));
        o.addEventListener("mousedown", function (e) { e.preventDefault(); }); /* keep the keyboard open */
        o.addEventListener("click", function () { pick(it); });
        box.appendChild(o);
        options.push({ el: o, item: it });
      });
      list.appendChild(box);
    });
    list.hidden = false;
    input.setAttribute("aria-expanded", "true");
    fit();
    status.textContent = options.length + (options.length === 1 ? " suggestion" : " suggestions") + " available. Use the up and down arrows to review.";
  }

  var RESET = { category: null, subcategory: null, section: null, brand: null, retailer: null, size: null, for: null, under: null, metal: null, type: null, discount: null, q: null, saved: null };
  function pick(it) {
    close();
    if (it.kind === "deal") {
      root.location.href = "/deal/?" + (it.slug ? "s=" + encodeURIComponent(it.slug) : "id=" + encodeURIComponent(it.id));
      return;
    }
    input.blur();
    var patch = {}; Object.keys(RESET).forEach(function (k) { patch[k] = RESET[k]; });
    if (it.kind === "section") {
      patch.category = it.category;
      patch.section = it.key;
    } else if (it.kind === "category") {
      patch.category = it.key;
    } else if (it.kind === "brand") {
      patch.brand = it.label;
    } else {
      patch.retailer = it.label;
    }
    if (root.MintFindBrowse) {
      root.MintFindBrowse.go(patch);
      return;
    }
    var q = [];
    Object.keys(patch).forEach(function (k) { if (patch[k]) q.push(k + "=" + encodeURIComponent(patch[k])); });
    root.location.href = "/deals/" + (q.length ? "?" + q.join("&") : "");
  }

  input.addEventListener("focus", function () { ensureLoaded(); if (input.value.trim()) render(); });
  input.addEventListener("input", function () { ensureLoaded(); render(); });
  input.addEventListener("keydown", function (e) {
    if (e.isComposing) return;
    var open = !list.hidden;
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      if (!open) { if (!input.value.trim()) return; render(); if (list.hidden) return; }
      e.preventDefault();
      var n = options.length;
      setActive(e.key === "ArrowDown" ? (active + 1) % n : (active <= 0 ? n - 1 : active - 1));
    } else if (e.key === "Enter") {
      if (open && active >= 0) { e.preventDefault(); pick(options[active].item); }
    } else if (e.key === "Escape") {
      if (open) { e.preventDefault(); close(); status.textContent = ""; }
    } else if (e.key === "Tab") {
      close();
    }
  });
  input.addEventListener("blur", function () { root.setTimeout(function () { if (doc.activeElement !== input) close(); }, 120); });
  form.addEventListener("submit", close);
  if (root.visualViewport) {
    root.visualViewport.addEventListener("resize", function () { if (!list.hidden) fit(); });
    root.visualViewport.addEventListener("scroll", function () { if (!list.hidden) fit(); });
  }
})(typeof window !== "undefined" ? window : globalThis);
