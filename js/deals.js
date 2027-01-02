/* MintFind deals: reads the same public `deals` table as the app (Supabase, read-only anon key)
   and draws the home-page strip and the browse page. Nothing is invented: with no rows,
   it shows an empty state. Rows with source "seed" are developer test data and are never shown. */
(function () {
  "use strict";

  var cfg = window.MINTFIND_CONFIG || {};
  var favs = window.MintFindFavs;
  var PAGE_SIZE = 24;

  /* ---- Departments, mirrored from the app (src/lib/departments.ts) ---- */
  var DEPARTMENTS = [
    { key: "travel", label: "Travel", subs: ["Hotels", "Flights", "Holidays"] },
    { key: "clothing", label: "Clothing & Shoes", subs: [] },
    { key: "home", label: "Home & Furniture", subs: ["Furniture", "Beds & Mattresses", "Sofas & Chairs", "Bedding", "Curtains & Blinds", "Rugs & Flooring", "Lighting", "Kitchen & Dining", "Bathroom", "Storage", "Garden & Outdoor", "DIY & Tools", "Decor"] },
    { key: "electricals", label: "Electricals", subs: ["Phones", "Laptops & Tablets", "TV & Audio", "Gaming", "Kitchen Appliances", "Smart Home", "Phone Accessories"] },
    { key: "jewellery", label: "Jewellery & Watches", subs: ["Rings", "Necklaces", "Earrings", "Bracelets", "Watches", "Men's Jewellery"] },
    { key: "outdoor", label: "Outdoor & Camping", subs: ["Tents", "Sleeping Bags & Mats", "Backpacks", "Camping Cooking", "Hiking Gear", "Torches & Lanterns", "Camping Furniture", "Outdoor Clothing & Footwear"] },
    /* Display-only category: the same deals remain stored under category "travel". */
    { key: "luggage", label: "Luggage & Travel Gear", subs: ["Suitcases", "Cabin Bags", "Travel Accessories", "Swimwear", "Beachwear", "Holiday Clothing"] },
    { key: "sports", label: "Sports & Fitness", subs: ["Gym & Fitness", "Bikes & Cycling", "Football", "Golf", "Racket Sports", "Running", "Swimming", "Water Sports", "Sportswear"] },
    { key: "beauty", label: "Beauty & Hair", subs: ["Hair Dryers", "Straighteners & Curlers", "Clippers & Trimmers", "Shavers", "Hair Care", "Skincare", "Makeup", "Fragrance"] },
    { key: "office", label: "Office", subs: ["Office Chairs", "Desks", "Printers & Ink", "Monitors", "Keyboards & Mice", "Stationery", "Filing & Storage", "Shredders"] }
  ];
  var FURNITURE_TYPES = ["Bedside Tables", "Dining Tables", "Coffee Tables", "Side Tables", "Desks", "Wardrobes", "Chests of Drawers", "Shelving & Bookcases", "TV Units"];
  var WATCH_TYPES = ["Smart", "Analogue", "Digital"];
  var PHONE_ACC_TYPES = ["Chargers", "Cables & Leads", "Cases", "Screen Protectors", "Power Banks", "Headphones & Earbuds"];
  var TRAVEL_APPAREL = ["Swimwear", "Beachwear", "Holiday Clothing"];
  var TRAVEL_LUGGAGE = ["Suitcases", "Cabin Bags"];
  /* Who it's for. Unisex appears under both Men and Women. The legacy value kids appears
     under both Boys and Girls. A Kids chip is not shown; older ?for=kids links still work. */
  var AUDIENCE = [["men", "Men"], ["women", "Women"], ["boys", "Boys"], ["girls", "Girls"], ["baby", "Baby"]];
  var ALWAYS_FOR = { clothing: 1, sports: 1, beauty: 1, jewellery: 1 };
  function audienceLabel(v) {
    if (v === "kids") return "Kids";
    var a = AUDIENCE.filter(function (x) { return x[0] === v; })[0];
    return a ? a[1] : "";
  }
  function audienceOf(d) { var live = window.MintFindLive; return live ? live.audienceOf(d) : ""; }
  function audienceMatch(d, v) {
    var g = audienceOf(d);
    if (!g) return false;
    if (v === "men") return g === "men" || g === "unisex";
    if (v === "women") return g === "women" || g === "unisex";
    if (v === "boys") return g === "boys" || g === "kids";
    if (v === "girls") return g === "girls" || g === "kids";
    if (v === "baby") return g === "baby";
    if (v === "kids") return g === "kids" || g === "boys" || g === "girls";
    return false;
  }
  function audienceQuery(v) {
    if (v === "men") return "gender=in.(men,unisex)";
    if (v === "women") return "gender=in.(women,unisex)";
    if (v === "boys") return "gender=in.(boys,kids)";
    if (v === "girls") return "gender=in.(girls,kids)";
    if (v === "baby") return "gender=eq.baby";
    if (v === "kids") return "gender=in.(kids,boys,girls)";
    return "gender=eq." + enc(v);
  }
  var METALS = [["gold", "Gold"], ["silver", "Silver"], ["platinum", "Platinum"], ["other", "Other"]];
  var DISCOUNTS = [15, 30, 50, 70];
  /* One price filter: Under £10 / £20 / £30 / £40 / £50, kept in ?under=. It uses the total
     you pay (price + postage + any Buyer Protection fee). Amazon cards have no price and are never matched.
     The old Filters-panel bands (Under £50 / £100 / £250 / £500, ?price=) are no longer used. */
  var UNDER = [10, 20, 30, 40, 50];
  function totalOf(d) { var a = window.MintFindAffiliate; return a && a.totalToPay ? a.totalToPay(d) : null; }
  function underMatch(d, n) { var t = totalOf(d); return t !== null && t < n; }
  function travelApi() { return window.MintFindTravel; }
  function travelOf(d) {
    var t = travelApi();
    return t && t.isTravelDeal(d) ? t.travelCompare(d) : null;
  }
  function atLeast30() { var t = travelApi(); return t ? t.COPY.atLeast : "starting at 15% off"; }
  var SORTS = [
    ["newest", "Newest", "created_at.desc,id.desc"],
    ["discount", "Biggest discount", "discount_percent.desc.nullslast,id.desc"],
    ["price-asc", "Price: low to high", "sale_price.asc.nullslast,id.desc"],
    ["price-desc", "Price: high to low", "sale_price.desc.nullslast,id.desc"]
  ];

  function dept(key) { return DEPARTMENTS.filter(function (d) { return d.key === key; })[0] || null; }
  function inList(list, v) { return !!v && list.indexOf(v) !== -1; }
  function sizeMode(cat, sub) {
    if (cat === "luggage") cat = "travel";
    if (cat === "clothing") return "apparel";
    if (cat === "travel" && inList(TRAVEL_APPAREL, sub)) return "apparel";
    if (cat === "travel" && inList(TRAVEL_LUGGAGE, sub)) return "luggage";
    if (cat === "sports" && sub === "Sportswear") return "apparel";
    return null;
  }
  function typeOptions(cat, sub) {
    if (cat === "home" && sub === "Furniture") return FURNITURE_TYPES;
    if (cat === "electricals" && sub === "Phone Accessories") return PHONE_ACC_TYPES;
    if (cat === "jewellery" && sub === "Watches") return WATCH_TYPES;
    return null;
  }

  /* ---- Formatting (src/lib/format.ts) ---- */
  var gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });
  function amount(v) { if (v === null || v === undefined || v === "") return null; var n = Number(v); return isFinite(n) ? n : null; }
  function price(v) { var n = amount(v); return n === null ? null : gbp.format(n); }
  function mark(v) {
    var n = amount(v);
    if (n === null || n <= 0) return null;
    var pct = Math.round(n);
    return { text: "\u2212" + pct + "%", label: pct + "% off" };
  }
  function badgeEl(spec) {
    if (!spec) return null;
    return h("span", { class: "deal-badge", "aria-label": spec.label, text: spec.text });
  }
  function extrasEl(uc) {
    if (!uc) return null;
    var bits = [];
    if (uc.postage != null) bits.push(h("span", { class: "deal-postage", text: uc.postage === 0 ? "Free postage" : "+ " + price(uc.postage) + " postage" }));
    if (uc.buyerFee) bits.push(h("span", { class: "deal-postage", text: "+ " + price(uc.buyerFee) + " eBay Buyer Protection fee" }));
    if (!bits.length) return null;
    return bits.length === 1 ? bits[0] : h("span", { class: "deal-extras" }, bits);
  }
  function usedRefEl(d, uc) {
    var line = "New: " + price(uc.newPrice);
    if (uc.newDelivery != null && uc.newDelivery > 0) line += " + " + price(uc.newDelivery) + " delivery";
    var who = String((d && d.retailer) || "Seller").trim() || "Seller";
    return h("p", { class: "deal-newref" }, [
      line + " at ",
      h("a", { href: uc.url, target: "_blank", rel: "noopener noreferrer", "aria-label": "See the new price at " + uc.retailer + ". Opens in a new tab." }, [uc.retailer]),
      ", checked " + uc.checked + ". " + who + " price checked " + uc.usedChecked + "."
    ]);
  }
  function safeUrl(u) { try { var x = new URL(u); return x.protocol === "https:" || x.protocol === "http:"; } catch (e) { return false; } }
  function isTestUrl(u) { try { var h = new URL(u).hostname; return /(^|\.)example\.(com|org|net)$/.test(h); } catch (e) { return false; } }
  /* data: images are only for local Example previews, never for live deals. */
  function localPreviewHost() { return typeof location !== "undefined" && /^(localhost|127\.0\.0\.1)$/.test(location.hostname); }
  function showableImage(u, deal) {
    if (!u) return false;
    if (String(u).charAt(0) === "/" || safeUrl(u)) return true;
    return !!(deal && deal.example && localPreviewHost() && /^data:image\//.test(String(u)));
  }
  function sortSizes(list) {
    var L = ["xxs", "xs", "s", "m", "l", "xl", "xxl", "3xl"];
    function rank(s) {
      var k = String(s).trim().toLowerCase().replace(/[-_]+/g, " ").replace(/\s+/g, " ");
      if (k === "one size" || k === "onesize") return [0, 0];
      var c = k.replace(/\s/g, ""), i = L.indexOf(c);
      if (i >= 0) return [1, i];
      var m = k.match(/^uk\s*(\d+(?:\.\d+)?)$/);
      if (m) return [2, Number(m[1])];
      return [3, 0];
    }
    return list.slice().sort(function (a, b) {
      var x = rank(a), y = rank(b);
      return x[0] - y[0] || x[1] - y[1] || a.localeCompare(b, "en-GB");
    });
  }
  function ago(iso) {
    var t = new Date(iso).getTime();
    if (!isFinite(t)) return null;
    var m = Math.max(0, Math.round((Date.now() - t) / 60000));
    if (m < 2) return "Price checked just now";
    if (m < 60) return "Price checked " + m + " minutes ago";
    var h = Math.round(m / 60);
    if (h < 24) return h === 1 ? "Price checked 1 hour ago" : "Price checked " + h + " hours ago";
    var d = Math.round(h / 24);
    return d === 1 ? "Price checked 1 day ago" : "Price checked " + d + " days ago";
  }

  /* ---- DOM helper (text only: nothing from the database is ever parsed as HTML) ---- */
  function h(tag, attrs, kids) {
    var el = document.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === "string" ? document.createTextNode(c) : c); });
    return el;
  }
  var SVG = "http://www.w3.org/2000/svg";
  function heartSvg() {
    var s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24"); s.setAttribute("aria-hidden", "true"); s.setAttribute("focusable", "false");
    var p = document.createElementNS(SVG, "path");
    p.setAttribute("d", "M20.84 4.61a5.5 5.5 0 0 0-7.78 0L12 5.67l-1.06-1.06a5.5 5.5 0 0 0-7.78 7.78l1.06 1.06L12 21.23l7.78-7.78 1.06-1.06a5.5 5.5 0 0 0 0-7.78z");
    s.appendChild(p);
    return s;
  }
  function saveButton(deal, onSaveChange) {
    var title = deal.title || "Deal";
    var saved = favs && favs.has(deal.id);
    var heart = h("button", { class: "heart", type: "button", "aria-pressed": saved ? "true" : "false", "aria-label": (saved ? "Remove from saved: " : "Save: ") + title }, [heartSvg()]);
    heart.addEventListener("click", function (e) {
      e.preventDefault();
      e.stopPropagation();
      if (!favs) return;
      var now = favs.toggle(deal.id);
      heart.setAttribute("aria-pressed", now ? "true" : "false");
      heart.setAttribute("aria-label", (now ? "Remove from saved: " : "Save: ") + title);
      if (onSaveChange) onSaveChange(deal.id, now);
    });
    return heart;
  }
  function chevronSvg(left) {
    var s = document.createElementNS(SVG, "svg");
    s.setAttribute("viewBox", "0 0 24 24");
    s.setAttribute("aria-hidden", "true");
    s.setAttribute("focusable", "false");
    var p = document.createElementNS(SVG, "path");
    p.setAttribute("d", left ? "M14.5 5.5 8 12l6.5 6.5" : "M9.5 5.5 16 12l-6.5 6.5");
    p.setAttribute("fill", "none");
    p.setAttribute("stroke", "currentColor");
    p.setAttribute("stroke-width", "1.6");
    p.setAttribute("stroke-linecap", "round");
    p.setAttribute("stroke-linejoin", "round");
    s.appendChild(p);
    return s;
  }
  /* One card, then a pause. Top deals starts 1.5s after Seasonal picks so the two rails never jump together. */
  var RAIL_AUTO_MS = 4500;
  var RAIL_COOL_MS = 9000;
  function prefersReducedMotion() {
    return !!(window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  }
  /* Next resting place for an auto-slide. A rail that only overflows a little still moves; one that does not stays put. */
  function nextRailOffset(left, max, stride) {
    if (!(max > 8)) return left || 0;
    var at = left || 0;
    if (at >= max - 4) return 0;
    var step = stride > 0 ? stride : max;
    return Math.min(max, at + step);
  }
  /* Prev/next sit on the rail for a mouse. Touch just swipes. Hidden when there is nothing more to scroll.
     Auto-advance is a gentle slide, and it stops the moment a person touches, hovers, focuses or wheels. */
  function bindRail(list, noun, startOffset) {
    var prev = h("button", { type: "button", class: "deal-rail-btn deal-rail-prev", "aria-label": "Previous " + noun });
    var next = h("button", { type: "button", class: "deal-rail-btn deal-rail-next", "aria-label": "Next " + noun });
    prev.appendChild(chevronSvg(true));
    next.appendChild(chevronSvg(false));
    var hovering = false, focused = false, pointing = false, inView = false;
    var coolUntil = 0, timer = null, programmed = false, progTimer = null, usedFirst = false, lastLeft = 0;
    var lastPointer = "mouse", slideRaf = 0, slideToken = 0;
    var firstDelay = RAIL_AUTO_MS + (startOffset || 0);
    var canHover = !!(window.matchMedia && window.matchMedia("(hover: hover) and (pointer: fine)").matches);
    function stride() {
      var card = list.querySelector(".top-deals-item");
      var styles = window.getComputedStyle(list);
      var gap = parseFloat(styles.columnGap || styles.gap);
      if (!isFinite(gap)) gap = 10;
      return card ? card.getBoundingClientRect().width + gap : Math.round(list.clientWidth * 0.8);
    }
    function overflows() { return list.scrollWidth > list.clientWidth + 2; }
    function step(dir) {
      var max = Math.max(0, list.scrollWidth - list.clientWidth);
      var target = dir < 0 ? Math.max(0, list.scrollLeft - stride()) : nextRailOffset(list.scrollLeft, max, stride());
      slideTo(target);
    }
    function sync() {
      var max = list.scrollWidth - list.clientWidth;
      var overflow = max > 8;
      prev.classList.toggle("is-on", overflow && list.scrollLeft > 4);
      next.classList.toggle("is-on", overflow && list.scrollLeft < max - 4);
    }
    function markProgrammed() {
      programmed = true;
      clearTimeout(progTimer);
      progTimer = setTimeout(function () { programmed = false; }, 900);
    }
    /* Move the rail ourselves. A browser smooth scroll on a snap row is dropped on Android Chrome
       while the category circles are also scrolling, so scrollLeft never changes. */
    function slideTo(target) {
      var from = list.scrollLeft;
      var dist = target - from;
      markProgrammed();
      slideToken += 1;
      var token = slideToken;
      cancelAnimationFrame(slideRaf);
      if (Math.abs(dist) < 1 || prefersReducedMotion()) {
        list.scrollLeft = target;
        list.classList.remove("is-autoscrolling");
        return;
      }
      list.classList.add("is-autoscrolling");
      var t0 = 0;
      var dur = 700;
      function frame(now) {
        if (token !== slideToken || !list.isConnected) {
          list.classList.remove("is-autoscrolling");
          return;
        }
        if (!t0) t0 = now;
        var p = Math.min(1, (now - t0) / dur);
        var e = 1 - Math.pow(1 - p, 3);
        list.scrollLeft = from + dist * e;
        if (p < 1) slideRaf = requestAnimationFrame(frame);
        else list.classList.remove("is-autoscrolling");
      }
      slideRaf = requestAnimationFrame(frame);
    }
    /* Freeze an in-flight auto slide where it is, so a thumb swipe is not dragged along. */
    function cancelMotion() {
      if (!programmed && !list.classList.contains("is-autoscrolling")) return;
      slideToken += 1;
      cancelAnimationFrame(slideRaf);
      var x = list.scrollLeft;
      list.scrollLeft = x;
      list.classList.remove("is-autoscrolling");
      clearTimeout(progTimer);
      progTimer = setTimeout(function () { programmed = false; }, 80);
    }
    function hold() { coolUntil = Date.now() + RAIL_COOL_MS; }
    function arm() {
      clearTimeout(timer);
      timer = null;
      if (prefersReducedMotion() || hovering || focused || pointing || document.hidden || !inView) return;
      var wait = usedFirst ? RAIL_AUTO_MS : firstDelay;
      var cool = coolUntil - Date.now();
      if (cool > wait) wait = cool;
      timer = setTimeout(advance, wait);
    }
    function ensure() { if (!timer) arm(); }
    function advance() {
      timer = null;
      if (prefersReducedMotion() || hovering || focused || pointing || document.hidden || !inView || !list.isConnected) return;
      if (Date.now() < coolUntil || !overflows()) { arm(); return; }
      usedFirst = true;
      var max = list.scrollWidth - list.clientWidth;
      slideTo(nextRailOffset(list.scrollLeft, max, stride()));
      arm();
    }
    function pauseForPerson() {
      cancelMotion();
      clearTimeout(timer);
      timer = null;
    }
    prev.addEventListener("click", function () { step(-1); });
    next.addEventListener("click", function () { step(1); });
    list.addEventListener("scroll", function () {
      sync();
      var left = list.scrollLeft;
      var moved = Math.abs(left - lastLeft) > 1;
      lastLeft = left;
      if (programmed || !moved) {
        if (programmed) {
          clearTimeout(progTimer);
          progTimer = setTimeout(function () { programmed = false; }, 400);
        }
        return;
      }
      hold();
      arm();
    }, { passive: true });
    list.addEventListener("keydown", function (e) {
      if (e.altKey || e.metaKey || e.ctrlKey) return;
      if (e.key !== "ArrowRight" && e.key !== "ArrowLeft") return;
      e.preventDefault();
      hold();
      step(e.key === "ArrowRight" ? 1 : -1);
      arm();
    });
    var frame = h("div", { class: "deal-rail-frame" }, [prev, list, next]);
    function beginPoint(e) {
      lastPointer = (e && e.pointerType) || "touch";
      pointing = true;
      pauseForPerson();
      hold();
    }
    function endPoint() {
      if (!pointing) return;
      pointing = false;
      hold();
      arm();
    }
    frame.addEventListener("pointerdown", beginPoint);
    frame.addEventListener("touchstart", beginPoint, { passive: true });
    if (canHover) {
      frame.addEventListener("pointerenter", function (e) {
        if (e.pointerType && e.pointerType !== "mouse") return;
        hovering = true;
        pauseForPerson();
      });
      frame.addEventListener("pointerleave", function (e) {
        if (e.pointerType && e.pointerType !== "mouse") return;
        hovering = false;
        arm();
      });
    }
    frame.addEventListener("focusin", function () {
      if (pointing || lastPointer === "touch") return;
      focused = true;
      pauseForPerson();
    });
    frame.addEventListener("focusout", function (e) {
      if (e.relatedTarget && frame.contains(e.relatedTarget)) return;
      focused = false;
      arm();
    });
    frame.addEventListener("wheel", function () { pauseForPerson(); hold(); arm(); }, { passive: true });
    window.addEventListener("pointerup", endPoint);
    window.addEventListener("pointercancel", endPoint);
    window.addEventListener("touchend", endPoint, { passive: true });
    window.addEventListener("touchcancel", endPoint, { passive: true });
    document.addEventListener("visibilitychange", function () {
      if (document.hidden) pauseForPerson();
      else arm();
    });
    if (window.matchMedia) {
      var mq = window.matchMedia("(prefers-reduced-motion: reduce)");
      var onMotion = function () { if (mq.matches) pauseForPerson(); else arm(); };
      if (mq.addEventListener) mq.addEventListener("change", onMotion);
      else if (mq.addListener) mq.addListener(onMotion);
    }
    if (window.IntersectionObserver) {
      var io = new IntersectionObserver(function (entries) {
        var was = inView;
        inView = false;
        for (var i = 0; i < entries.length; i++) if (entries[i].isIntersecting) inView = true;
        if (inView && !was) arm();
        if (!inView) pauseForPerson();
      }, { threshold: 0.35 });
      io.observe(list);
    } else {
      inView = true;
      arm();
    }
    window.addEventListener("resize", function () { sync(); ensure(); });
    if (window.ResizeObserver) {
      var ro = new ResizeObserver(function () { sync(); ensure(); });
      ro.observe(list);
    }
    requestAnimationFrame(sync);
    return frame;
  }

  /* ---- Data layer (PostgREST, read-only) ---- */
  var configured = !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY);
  function api(query, extra) {
    var headers = { apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY, Accept: "application/json" };
    Object.keys(extra || {}).forEach(function (k) { headers[k] = extra[k]; });
    return fetch(cfg.SUPABASE_URL + "/rest/v1/deals?" + query, { headers: headers }).then(function (res) {
      if (!res.ok) throw new Error("The deals service answered " + res.status);
      var range = res.headers.get("Content-Range") || "";
      var total = parseInt(range.split("/")[1], 10);
      return res.json().then(function (rows) { return { rows: rows, total: isFinite(total) ? total : null }; });
    });
  }
  function enc(v) { return encodeURIComponent(v); }
  function cleanTerm(t) { return String(t || "").replace(/[^\p{L}\p{N} &'-]/gu, " ").replace(/'/g, "").replace(/\s+/g, " ").trim().slice(0, 60); }
  /* Rows are shaped like items.json entries (js/live-deals.js), so the used-versus-new
     totals, Amazon rules and the 7-day check work the same everywhere. */
  function realOnly(rows) {
    var live = window.MintFindLive;
    var out = rows.map(function (d) { return live ? live.fromRow(d) : d; }).filter(function (d) {
      if (!d || d.source === "seed") return false;
      if (d.affiliate_url && isTestUrl(d.affiliate_url)) return false;
      if (live) return live.isShowable(d);
      if (window.MintFindAffiliate && !window.MintFindAffiliate.isListable(d)) return false;
      return true;
    });
    if (live && live.dedupeShowable) return live.dedupeShowable(out);
    var dup = window.MintFindDedupe;
    return dup && dup.dedupeList ? dup.dedupeList(out).kept : out;
  }
  function buildQuery(s, page, opts) {
    opts = opts || {};
    var q = ["select=*", "source=neq.seed"];
    if (s.category) q.push("category=eq." + enc(s.category === "luggage" ? "travel" : s.category));
    if (s.subcategory) q.push("subcategory=eq." + enc(s.subcategory));
    if (s.brand) q.push("brand=eq." + enc(s.brand));
    if (s.retailer) q.push("retailer=eq." + enc(s.retailer));
    if (s.for && !opts.skipAudience) q.push(audienceQuery(s.for));
    if (s.metal) q.push("metal=eq." + enc(s.metal));
    if (s.type) q.push("item_type=eq." + enc(s.type));
    if (s.size) q.push("sizes=cs." + enc("{" + JSON.stringify(s.size) + "}"));
    if (s.discount) q.push("discount_percent=gte." + Number(s.discount));
    var term = cleanTerm(s.q);
    if (term) {
      var like = "*" + term + "*";
      q.push("or=" + enc("(title.ilike." + like + ",brand.ilike." + like + ",retailer.ilike." + like + ")"));
    }
    if (s.saved) q.push("id=in." + enc("(" + favs.all().join(",") + ")"));
    var sort = SORTS.filter(function (x) { return x[0] === s.sort; })[0] || SORTS[0];
    q.push("order=" + sort[2]);
    if (opts.noPaging) return { qs: q.join("&") + "&limit=1000" };
    return { qs: q.join("&"), range: (page * PAGE_SIZE) + "-" + (page * PAGE_SIZE + PAGE_SIZE - 1) };
  }
  function fetchPage(s, page) {
    /* Price and section filters are applied here, not in the database query: the total
       you pay is not stored, and the section column is only added after Publish. */
    if (s.under || s.section || s.travel || s.category === "luggage") {
      return fetchView(s).then(function (rows) {
        var all = applyQuick(rows, s), slice = all.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
        return { rows: slice, total: all.length, raw: slice.length };
      });
    }
    var b = buildQuery(s, page);
    return api(b.qs, { Range: b.range, "Range-Unit": "items", Prefer: "count=exact" }).then(function (r) {
      return { rows: realOnly(r.rows), total: r.total, raw: r.rows.length };
    });
  }
  /* Every deal in the current view, with every filter applied except "who it's for" and the quick
     price chips (those two are worked out here, from the same rows and rules as the cards, because
     the total you pay includes postage and fees the database does not hold). Cached per view. */
  var viewCache = {};
  function fetchView(s) {
    var qs = buildQuery(s, 0, { skipAudience: true, noPaging: true }).qs;
    if (!viewCache[qs]) {
      viewCache[qs] = api(qs).then(function (r) { return realOnly(r.rows); }).catch(function (e) { delete viewCache[qs]; throw e; });
    }
    return viewCache[qs];
  }
  function sectionOf(d) { var live = window.MintFindLive; return live ? live.sectionOf(d) : ""; }
  function sectionsFor(cat) { var live = window.MintFindLive; return live && live.sectionsFor ? live.sectionsFor(cat) : []; }
  function sectionMeta(key) {
    var live = window.MintFindLive;
    return live && live.SECTIONS && live.SECTIONS[key] ? live.SECTIONS[key] : null;
  }
  /* Travel & Holiday sub-type chips. One nullable tag per deal, deals.travel_subtype
     (flights, stays, car_hire, tours, luggage). Kept separate from deals.travel_type, which
     marks travel bookings. Anything else, or blank, is untagged and shows under All only. */
  var TRAVEL_TYPES = [
    ["flights", "Flights"],
    ["stays", "Stays"],
    ["car_hire", "Car Hire"],
    ["tours", "Tours & Trips"],
    ["luggage", "Luggage"]
  ];
  function travelTypeOf(d) {
    var t = String(d && d.travel_subtype || "").trim().toLowerCase();
    return TRAVEL_TYPES.some(function (x) { return x[0] === t; }) ? t : "";
  }
  function travelTypeLabel(key) {
    var hit = TRAVEL_TYPES.filter(function (x) { return x[0] === key; })[0];
    return hit ? hit[1] : key;
  }
  function applyQuick(rows, s, skip) {
    return rows.filter(function (d) {
      if (s.for && skip !== "for" && !audienceMatch(d, s.for)) return false;
      if (s.under && skip !== "under" && !underMatch(d, Number(s.under))) return false;
      if (s.section && skip !== "section" && sectionOf(d) !== s.section) return false;
      if (s.category === "luggage" && travelOf(d)) return false;
      if (s.travel && skip !== "travel" && travelTypeOf(d) !== s.travel) return false;
      return true;
    });
  }
  function quickCounts(rows, s) {
    var c = { all: 0, audience: {}, under: {}, section: {}, travel: {}, travelAll: 0 };
    AUDIENCE.forEach(function (a) { c.audience[a[0]] = 0; });
    UNDER.forEach(function (n) { c.under[n] = 0; });
    var forAudience = applyQuick(rows, s, "for");
    c.all = forAudience.length;
    forAudience.forEach(function (d) { AUDIENCE.forEach(function (a) { if (audienceMatch(d, a[0])) c.audience[a[0]] += 1; }); });
    applyQuick(rows, s, "under").forEach(function (d) { UNDER.forEach(function (n) { if (underMatch(d, n)) c.under[n] += 1; }); });
    applyQuick(rows, s, "section").forEach(function (d) {
      var sec = sectionOf(d);
      if (sec) c.section[sec] = (c.section[sec] || 0) + 1;
    });
    var forTravel = applyQuick(rows, s, "travel");
    c.travelAll = forTravel.length;
    forTravel.forEach(function (d) {
      var tt = travelTypeOf(d);
      if (tt) c.travel[tt] = (c.travel[tt] || 0) + 1;
    });
    return c;
  }
  var optionCache = {};
  function fetchOptions(category) {
    var key = category || "*";
    if (optionCache[key]) return optionCache[key];
    var qs = "select=brand,retailer,sizes&source=neq.seed&limit=1000" + (category ? "&category=eq." + enc(category === "luggage" ? "travel" : category) : "");
    optionCache[key] = api(qs).then(function (r) {
      function distinct(list) {
        var seen = {}, out = [];
        list.forEach(function (v) { v = (v || "").trim(); if (v && !seen[v.toLowerCase()]) { seen[v.toLowerCase()] = 1; out.push(v); } });
        return out.sort(function (a, b) { return a.localeCompare(b, "en-GB"); });
      }
      var sizes = [];
      r.rows.forEach(function (d) { (d.sizes || []).forEach(function (z) { sizes.push(z); }); });
      return { brands: distinct(r.rows.map(function (d) { return d.brand; })), retailers: distinct(r.rows.map(function (d) { return d.retailer; })), sizes: sortSizes(distinct(sizes)) };
    }).catch(function () { return { brands: [], retailers: [], sizes: [] }; });
    return optionCache[key];
  }

  /* ---- Cards ---- */
  function brandLabel(d) {
    var aff = window.MintFindAffiliate;
    return aff && aff.displayBrand ? aff.displayBrand(d) : String(d && d.brand || "");
  }
  function amazonPlaceholder(d, retailer) {
    var brand = brandLabel(d);
    return h("span", { class: "deal-placeholder deal-placeholder-amazon" }, [
      h("span", { class: "ph-shop", text: retailer || "Amazon" }),
      brand ? h("span", { class: "ph-brand", lang: "en-GB", text: brand }) : null,
      d.category ? h("span", { class: "ph-cat", text: d.category }) : null
    ]);
  }
  function amazonNotes(d, retailer) {
    var aff = window.MintFindAffiliate;
    var blurb = aff && aff.amazonBlurb ? aff.amazonBlurb(d) : (d.blurb || "");
    var meta = [retailer, d.category].filter(Boolean);
    return [
      blurb ? h("p", { class: "deal-blurb", text: blurb }) : null,
      h("p", { class: "deal-price-note", text: "The live price is on Amazon." }),
      meta.length ? h("p", { class: "deal-meta", text: meta.join("  \u00b7  ") }) : null
    ];
  }

  function ebayCheckedLine(d) {
    var live = window.MintFindLive;
    var text = live && live.ebayCheckedLabel ? live.ebayCheckedLabel(d) : "";
    return text ? h("p", { class: "deal-checked", text: text }) : null;
  }
  function outbound(attrs, kids, affiliate) {
    attrs = attrs || {};
    attrs.rel = affiliate === false ? "noopener noreferrer" : "sponsored nofollow noopener noreferrer";
    attrs.target = "_blank";
    return h("a", attrs, kids);
  }
  function card(deal, onSaveChange) {
    var aff = window.MintFindAffiliate;
    var travel = travelApi();
    var amazon = !!(aff && aff.isAmazonDeal(deal));
    var href = aff ? aff.trackedUrl(deal) : (deal.affiliate_url || deal.url || "");
    var sale = amazon ? null : price(deal.now_price_gbp != null ? deal.now_price_gbp : deal.sale_price);
    var orig = amazon ? null : price(deal.was_price_gbp != null ? deal.was_price_gbp : deal.original_price);
    var badge = amazon ? null : mark(deal.percent_off != null ? deal.percent_off : deal.discount_percent);
    var linkOk = href && safeUrl(href);
    /* "ebay" here is a listing-source value on a row, used only to pick the comparison-price label. It is not shown to visitors and is not a network claim. */
    var origLabel = deal.source === "ebay" ? "Seller's original price" : "Retailer's original price";
    var previously = String(deal.ref_label || "").toLowerCase() === "previously";
    var image = aff ? aff.imageUrl(deal) : (deal.image || deal.image_url);
    var retailer = aff ? aff.displayRetailer(deal) : (deal.retailer || "");
    var ctaText = aff ? aff.ctaLabel(deal) : "View deal";
    var uc = aff && deal.condition === "used" ? aff.usedCompare(deal) : null;
    var tv = !amazon && !uc ? travelOf(deal) : null;
    if (uc) badge = { text: "\u2212" + uc.pct + "% vs new", label: uc.pct + "% off versus new" };
    if (tv) badge = { text: travel.COPY.badgeText(tv.pct), label: travel.COPY.badgeLabel(tv.pct) };

    var media = h("div", { class: "deal-media" });
    media.appendChild(amazon ? amazonPlaceholder(deal, retailer) : h("span", { class: "deal-fallback", "aria-hidden": "true", text: String(deal.brand || deal.destination || deal.title || "M").slice(0, 1).toUpperCase() }));
    if (!amazon && image && showableImage(image, deal)) {
      var img = h("img", { src: image, alt: deal.title, loading: "lazy", decoding: "async", referrerpolicy: "no-referrer", width: "600", height: "800" });
      img.addEventListener("error", function () { img.remove(); });
      media.appendChild(img);
    }
    var cardFlags = h("div", { class: "deal-flags" });
    if (badge) cardFlags.appendChild(badgeEl(badge));
    if (deal.example) cardFlags.appendChild(h("span", { class: "deal-cond deal-example", text: travel ? travel.COPY.exampleBadge : "Example" }));
    else if (!tv && (deal.condition === "new" || deal.condition === "used")) cardFlags.appendChild(h("span", { class: "deal-cond", text: aff && aff.conditionLabel(deal) ? aff.conditionLabel(deal) : (deal.condition === "new" ? "New" : "Used") }));
    if (cardFlags.childNodes.length) media.appendChild(cardFlags);

    var heart = saveButton(deal, onSaveChange);

    var metaBits = [];
    if (retailer && !tv) metaBits.push(retailer);
    if (deal.sizes && deal.sizes.length) metaBits.push(sortSizes(deal.sizes).slice(0, 6).join(" · "));

    var amazonBits = amazon ? amazonNotes(deal, retailer) : null;
    var prices = amazon
      ? amazonBits[1]
      : tv
      ? travel.pricesEl(h, tv)
      : uc
      ? h("div", { class: "deal-used" }, [
          h("p", { class: "deal-prices" }, [
            h("span", { class: "deal-now" }, [sale || "—"]),
            extrasEl(uc),
            h("span", { class: "deal-save", text: "Save " + uc.pct + "% vs new" })
          ])
        ])
      : h("p", { class: "deal-prices" }, [
          h("span", { class: "deal-now" }, [sale || "—"]),
          orig && orig !== sale
            ? (previously
                ? h("span", { class: "deal-prev", text: "Previously " + orig })
                : h("s", { class: "deal-was", title: origLabel }, [h("span", { class: "visually-hidden", text: origLabel + " " }), orig]))
            : null
        ]);
    var detailHref = deal.slug ? "/deal/?s=" + encodeURIComponent(deal.slug) : "/deal/?id=" + encodeURIComponent(deal.id);
    var isAd = aff ? aff.isAffiliateDeal(deal) : true;
    var cta = linkOk
      ? outbound({ href: href, class: "view-deal" + (amazon ? " view-deal-wide" : ""), "aria-label": (isAd ? "Ad. " : "") + (amazon ? ctaText + ": " + deal.title + ". Opens in a new tab." : ctaText + " on the seller's site: " + deal.title + ". Opens in a new tab.") }, [ctaText], isAd)
      : h("span", { class: "view-deal", "aria-disabled": "true" }, ["Unavailable"]);

    var headingName = (tv && tv.destination) ? tv.destination : deal.brand;
    var heading = h("div", { class: "deal-copy" }, [
      headingName ? h("span", { class: "deal-brand", text: headingName }) : null,
      h("h3", { class: "deal-title" }, [deal.title])
    ]);
    var detailsKids = [prices].concat(tv ? travel.travelFactsEls(h, tv) : []).concat([
      uc ? usedRefEl(deal, uc) : null,
      tv ? travel.usualRefEl(h, tv) : null,
      metaBits.length ? h("p", { class: "deal-meta", text: metaBits.join("  ·  ") }) : null,
      ebayCheckedLine(deal)
    ]);
    var details = h("div", { class: (uc || tv) ? "deal-copy deal-copy-under" : "deal-copy" }, detailsKids);
    var amazonCopy = amazon ? [brandLabel(deal) ? h("span", { class: "deal-brand", text: brandLabel(deal) }) : null, h("h3", { class: "deal-title" }, [deal.title])].concat(amazonBits) : null;
    var hit = h("a", { class: "deal-hit", href: detailHref }, (uc || tv)
      ? [media, heading]
      : [media, h("div", { class: "deal-copy" }, amazonCopy || [
          deal.brand ? h("span", { class: "deal-brand", text: deal.brand }) : null,
          h("h3", { class: "deal-title" }, [deal.title]),
          prices,
          metaBits.length ? h("p", { class: "deal-meta", text: metaBits.join("  ·  ") }) : null,
          ebayCheckedLine(deal)
        ])]);

    var shareBtn = window.MintFindShare ? window.MintFindShare.iconButton(deal, false) : null;
    return h("li", { class: "deal-card" + (tv ? " deal-card-travel" : "") + (deal.example ? " deal-card-example" : "") }, [
      hit, heart, shareBtn,
      (uc || tv) ? details : null,
      h("div", { class: "deal-cta" }, [cta, linkOk && isAd ? h("span", { class: "ad-tag", title: "Affiliate link. We may earn a commission from some retailers if you buy." }, ["Ad"]) : null])
    ]);
  }

  function adNote() {
    return h("p", { class: "ad-note" }, [
      h("span", { class: "ad-tag" }, ["Ad"]),
      "We may earn a commission from some retailers if you buy. That costs you nothing extra and does not change the price. Where a price is shown, it is the last refreshed figure and can change before you buy, so check the seller's page. Amazon cards do not show a fixed price; see today's price on Amazon. ",
      h("a", { href: "/affiliate-disclosure/" }, ["Read more"]), "."
    ]);
  }
  function emptyState(opts) {
    var kids = [
      h("img", { class: "state-mark", src: "/assets/mark.svg", alt: "", width: "54", height: "54" }),
      h(opts.tag || "h3", { text: opts.title }),
      h("p", { text: opts.body })
    ];
    (opts.actions || []).forEach(function (a) {
      kids.push(a.href ? h("a", { class: "btn" + (a.ghost ? " ghost" : ""), href: a.href }, [a.label]) : h("button", { class: "btn" + (a.ghost ? " ghost" : ""), type: "button", onclick: a.onclick }, [a.label]));
    });
    return h("li", { class: "state", role: opts.role || null }, kids);
  }
  /* Loading placeholders shaped like real cards: photo, brand, two-line title, price and shop.
     The dark-gold shimmer is CSS only and sits still under prefers-reduced-motion. */
  function skeletons(n) {
    var out = [];
    for (var i = 0; i < n; i++) {
      out.push(h("li", { class: "deal-card deal-card-skeleton", "aria-hidden": "true" }, [
        h("div", { class: "skeleton skeleton-media" }),
        h("div", { class: "skeleton-copy" }, [
          h("span", { class: "skeleton skeleton-line skeleton-w40" }),
          h("span", { class: "skeleton skeleton-line skeleton-title skeleton-w90" }),
          h("span", { class: "skeleton skeleton-line skeleton-title skeleton-w70" }),
          h("span", { class: "skeleton skeleton-line skeleton-w50" })
        ])
      ]));
    }
    return out;
  }
  function clear(el) { while (el.firstChild) el.removeChild(el.firstChild); }

  /* ================= Home: shortlist cards =================
     Plain URLs are stored; tracking is applied at display time (js/affiliate.js). */
  function shortlistCard(d) {
    var aff = window.MintFindAffiliate;
    var travel = travelApi();
    var amazon = !!(aff && aff.isAmazonDeal(d));
    var affiliate = aff ? aff.isAffiliateDeal(d) : false;
    var href = aff ? aff.trackedUrl(d) : (d.url || "");
    var linkOk = href && safeUrl(href);
    var sale = amazon ? null : price(d.now_price_gbp);
    var orig = amazon ? null : price(d.was_price_gbp);
    var badge = amazon ? null : mark(d.percent_off);
    var rrp = !!d.rrp;
    var previously = String(d.ref_label || (rrp ? "RRP" : "Was")).toLowerCase() === "previously";
    var image = aff ? aff.imageUrl(d) : String(d.image || "").trim();
    var retailer = aff ? aff.displayRetailer(d) : (d.retailer || "");
    var title = d.title || "Deal";
    var ctaText = aff ? aff.ctaLabel(d) : "View deal";
    var uc = aff && d.condition === "used" ? aff.usedCompare(d) : null;
    var tv = !amazon && !uc ? travelOf(d) : null;
    var showCond = !tv && !!(aff && (aff.isEbayDeal(d) || amazon || uc) && (d.condition === "new" || d.condition === "used"));
    if (uc) badge = { text: "\u2212" + uc.pct + "% vs new", label: uc.pct + "% off versus new" };
    if (tv) badge = { text: travel.COPY.badgeText(tv.pct), label: travel.COPY.badgeLabel(tv.pct) };

    var media = h("div", { class: "deal-media" });
    media.appendChild(amazon ? amazonPlaceholder(d, retailer) : h("span", { class: "deal-placeholder", text: (tv && tv.destination) || retailer || "MintFind" }));
    if (!amazon && image && showableImage(image, d)) {
      var img = h("img", { src: image, alt: title, width: "580", height: "580", loading: "lazy", decoding: "async" });
      img.addEventListener("error", function () { img.remove(); });
      media.appendChild(img);
    }
    var listFlags = h("div", { class: "deal-flags" });
    if (badge) listFlags.appendChild(badgeEl(badge));
    if (d.example) listFlags.appendChild(h("span", { class: "deal-cond deal-example", text: travel ? travel.COPY.exampleBadge : "Example" }));
    else if (showCond) listFlags.appendChild(h("span", { class: "deal-cond", text: aff.conditionLabel(d) }));
    if (listFlags.childNodes.length) media.appendChild(listFlags);

    var amazonBits = amazon ? amazonNotes(d, retailer) : null;
    var priceEl = amazon
      ? amazonBits[1]
      : tv
      ? travel.pricesEl(h, tv)
      : uc
      ? h("div", { class: "deal-used" }, [
          h("p", { class: "deal-prices" }, [
            h("span", { class: "deal-now" }, [sale || "—"]),
            extrasEl(uc),
            h("span", { class: "deal-save", text: "Save " + uc.pct + "% vs new" })
          ])
        ])
      : h("p", { class: "deal-prices" }, [
          h("span", { class: "deal-now" }, [sale || "—"]),
          orig && orig !== sale
            ? (rrp
                ? h("span", { class: "deal-rrp", text: "RRP " + orig })
                : previously
                  ? h("span", { class: "deal-prev", text: "Previously " + orig })
                  : h("s", { class: "deal-was" }, [h("span", { class: "visually-hidden", text: "Previous price " }), "Was " + orig]))
            : null
        ]);

    var cta = linkOk
      ? h("a", {
          class: "view-deal" + (amazon ? " view-deal-wide" : ""),
          href: href,
          rel: affiliate ? "sponsored nofollow noopener noreferrer" : "noopener noreferrer",
          target: "_blank",
          "aria-label": (affiliate ? "Ad. " : "") + (amazon ? ctaText + ": " + title + ". Opens in a new tab." : ctaText + " on the seller's site: " + title + ". Opens in a new tab.")
        }, [ctaText])
      : h("span", { class: "view-deal", "aria-disabled": "true" }, ["Unavailable"]);

    /* A used or travel card has a seller link in the comparison line, so that line cannot
       sit inside deal-hit. The image and title still lead to the deal page. */
    var headingName = (tv && tv.destination) ? tv.destination : d.brand;
    var heading = h("div", { class: "deal-copy" }, [
      headingName ? h("span", { class: "deal-brand", text: headingName }) : null,
      h("h3", { class: "deal-title" }, [title])
    ]);
    var detailsKids = [priceEl].concat(tv ? travel.travelFactsEls(h, tv) : []).concat([
      uc ? usedRefEl(d, uc) : null,
      tv ? travel.usualRefEl(h, tv) : null,
      !tv && retailer ? h("p", { class: "deal-meta", text: retailer }) : null,
      ebayCheckedLine(d)
    ]);
    var details = h("div", { class: (uc || tv) ? "deal-copy deal-copy-under" : "deal-copy" }, detailsKids);
    var amazonCopy = amazon ? [brandLabel(d) ? h("span", { class: "deal-brand", text: brandLabel(d) }) : null, h("h3", { class: "deal-title" }, [title])].concat(amazonBits) : null;
    var hitKids = (uc || tv) ? [media, heading] : [media, h("div", { class: "deal-copy" }, amazonCopy || [
      d.brand ? h("span", { class: "deal-brand", text: d.brand }) : null,
      h("h3", { class: "deal-title" }, [title]),
      priceEl,
      retailer ? h("p", { class: "deal-meta", text: retailer }) : null,
      ebayCheckedLine(d)
    ])];

    var shareBtn = window.MintFindShare ? window.MintFindShare.iconButton(d, false) : null;
    return h("li", { class: "deal-card" + (tv ? " deal-card-travel" : "") + (d.example ? " deal-card-example" : "") }, [
      h("a", { class: "deal-hit", href: d.slug ? "/deal/?s=" + encodeURIComponent(d.slug) : "/deal/?id=" + encodeURIComponent(d.id) }, hitKids),
      shareBtn,
      saveButton(d),
      (uc || tv) ? details : null,
      h("div", { class: "deal-cta" }, [
        cta,
        affiliate ? h("span", { class: "ad-tag", title: "Affiliate link. We may earn a commission from some retailers if you buy." }, ["Ad"]) : null
      ])
    ]);
  }

  /* Top deals: three fresh deals across all retailers, in a compact gold panel.
     Selection lives in js/live-deals.js (topDeals): newest deals, one per category,
     with one slot kept for the strongest priced deal of £15 or more.
     Amazon rows follow the Amazon rules: no price, no %, no product image. */
  function topDealPrice(d) {
    var aff = window.MintFindAffiliate;
    if (aff && aff.isAmazonDeal(d)) return null;
    var uc = aff && aff.usedCompare ? aff.usedCompare(d) : null;
    if (uc) return price(uc.usedTotal);
    return price(d.now_price_gbp != null ? d.now_price_gbp : d.sale_price);
  }
  /* One compact row (thumb, name, price or the Amazon line). Shared by Top deals and Seasonal Picks. */
  function compactDealItem(d) {
        var aff = window.MintFindAffiliate;
        var amazon = !!(aff && aff.isAmazonDeal(d));
        var href = d.slug ? "/deal/?s=" + encodeURIComponent(d.slug) : "/deal/?id=" + encodeURIComponent(d.id);
        var title = String(d.title || "Deal");
        var thumb, metaKids = [], badge = null;
        if (amazon) {
          /* Gold monogram tile instead of a product photo. */
          thumb = h("span", { class: "top-deals-thumb top-deals-thumb-amazon" }, [
            h("img", { src: "/assets/mark.svg", alt: "", width: "40", height: "40", loading: "lazy", decoding: "async", "aria-hidden": "true" })
          ]);
          metaKids.push(h("span", { class: "top-deals-amazon-cta", text: aff && aff.ctaLabel ? aff.ctaLabel(d) : "See today's price on Amazon" }));
          badge = h("span", { class: "top-deals-shop" }, [
            h("span", { text: "Amazon" }),
            h("span", { class: "ad-tag", title: "Affiliate link. We may earn a commission from some retailers if you buy." }, ["Ad"])
          ]);
        } else {
          var now = topDealPrice(d);
          var pct = window.MintFindLive.savingPercent(d);
          var src = aff && aff.imageUrl ? aff.imageUrl(d) : d.image;
          var img = src ? h("img", { src: src, alt: "", width: "72", height: "72", loading: "lazy", decoding: "async" }) : null;
          thumb = h("span", { class: "top-deals-thumb" + (img ? "" : " is-empty") }, [img]);
          var railFlags = h("div", { class: "deal-flags" });
          if (pct != null && !(aff && aff.isAmazonDeal && aff.isAmazonDeal(d))) railFlags.appendChild(h("span", { class: "deal-badge", text: "\u2212" + Math.round(pct) + "%" }));
          if (aff && (d.condition === "new" || d.condition === "used") && aff.conditionLabel) railFlags.appendChild(h("span", { class: "deal-cond", text: aff.conditionLabel(d) }));
          if (railFlags.childNodes.length) thumb.appendChild(railFlags);
          if (now) metaKids.push(h("span", { class: "top-deals-price", text: now }));
          if (pct != null) metaKids.push(h("span", { class: "top-deals-save", text: "−" + Math.round(pct) + "%" }));
          var checked = window.MintFindLive && window.MintFindLive.ebayCheckedLabel ? window.MintFindLive.ebayCheckedLabel(d) : "";
          if (checked) metaKids.push(h("span", { class: "top-deals-checked", text: checked }));
        }
        if (amazon && aff && aff.conditionLabel && (d.condition === "new" || d.condition === "used")) {
          thumb.appendChild(h("div", { class: "deal-flags" }, [h("span", { class: "deal-cond", text: aff.conditionLabel(d) })]));
        }
        if (window.MintFindShare) thumb.appendChild(window.MintFindShare.iconButton(d, false));
        thumb.appendChild(saveButton(d));
        return h("li", { class: "top-deals-item" + (amazon ? " top-deals-item-amazon" : "") }, [
          h("a", { class: "top-deals-hit", href: href }, [
            thumb,
            h("span", { class: "top-deals-copy" }, [
              badge,
              h("span", { class: "top-deals-name", text: title }),
              metaKids.length ? h("span", { class: "top-deals-meta" }, metaKids) : null
            ])
          ])
        ]);
  }
  window.MintFindDealsUI = { compactDealItem: compactDealItem };
  function renderTopDeals(category) {
    var el = document.getElementById("top-deals");
    if (!el || !window.MintFindLive) return;
    /* Saved deals view: show only the visitor's saved items, no Top deals or Seasonal picks above them. */
    if (/(^|[?&])saved=1(&|$)/.test(window.location.search)) {
      el.hidden = true;
      var sp = document.getElementById("seasonal-picks");
      if (sp) sp.hidden = true;
      return;
    }
    var cat = category || "";
    window.MintFindLive.loadAll().then(function (rows) {
      var top = window.MintFindLive.topDeals(rows, cat ? { limit: 8, category: cat, min: 3 } : { limit: 3 });
      clear(el);
      if (!top.length) { el.hidden = true; renderSeasonalPicks(rows, [], cat); return; }
      el.hidden = false;
      el.className = "top-deals" + (cat ? " is-compact" : "");
      el.appendChild(h("div", { class: "top-deals-head" }, [
        h("p", { class: "top-deals-eyebrow", id: "top-deals-title" }, [h("span", { class: "gold-pill mf-sheen", text: "Top deals" })]),
        h("a", { class: "top-deals-more", href: cat ? "/deals/?category=" + encodeURIComponent(cat) + "&sort=discount" : "/deals/?sort=discount" }, ["See more"])
      ]));
      el.setAttribute("role", "region");
      el.setAttribute("aria-labelledby", "top-deals-title");
      var list = h("ol", { class: "top-deals-list deal-rail", tabindex: "0", "aria-label": "Top deals" });
      top.forEach(function (d) { list.appendChild(compactDealItem(d)); });
      el.appendChild(bindRail(list, "deals", 1500));
      renderSeasonalPicks(rows, top, cat);
    }, function () { el.hidden = true; });
  }

  /* Seasonal Picks (js/seasonal.js): the UK retail season for today's London date, curated from the same
     real live deals as Top deals, preferring deals not already shown there. Hidden when there is nothing to show. */
  function renderSeasonalPicks(rows, top, category) {
    var el = document.getElementById("seasonal-picks");
    var S = window.MintFindSeasonal;
    if (!el || !S || !window.MintFindLive) return;
    el.classList.toggle("is-compact", !!category);
    var aff = window.MintFindAffiliate;
    var season = S.seasonFor(new Date());
    var pool = rows || [];
    if (category) {
      pool = pool.filter(function (d) { return window.MintFindLive.categoryKeyOf(d) === category; });
    }
    var picks = S.curate(pool, season, {
      limit: 6,
      excludeIds: (top || []).map(function (d) { return d.id; }),
      isAmazon: function (d) { return !!(aff && aff.isAmazonDeal(d)); },
      savingPercent: function (d) { return window.MintFindLive.savingPercent(d); }
    });
    if (category && picks.length < 3) picks = [];
    clear(el);
    if (!picks.length) { el.hidden = true; return; }
    el.hidden = false;
    el.setAttribute("aria-labelledby", "seasonal-title");
    el.appendChild(h("div", { class: "seasonal-head" }, [
      h("span", { class: "gold-pill mf-sheen", text: "Seasonal picks" }),
      h("h2", { class: "seasonal-title", id: "seasonal-title", text: season.label }),
      h("p", { class: "seasonal-sub", text: season.subtitle })
    ]));
    var list = h("ol", { class: "top-deals-list seasonal-list deal-rail", tabindex: "0", "aria-label": season.label });
    picks.forEach(function (d) { list.appendChild(compactDealItem(d)); });
    el.appendChild(bindRail(list, "picks", 0));
  }
  renderTopDeals((function () {
    if (!document.getElementById("browse")) return "";
    try { return new URLSearchParams(location.search).get("category") || ""; } catch (e) { return ""; }
  })());

  /* The home shortlist comes only from the live deals list (js/live-deals.js, Supabase).
     The HTML holds shimmer skeletons and no deal links, so nothing stale can be tapped
     before, or without, the live list. If the live list cannot be loaded, a neutral
     message links to the deals page instead of showing old deal cards. */
  function renderShortlist() {
    var grid = document.querySelector(".shortlist-grid");
    if (!grid) return;
    function showUnavailable() {
      grid.setAttribute("data-source", "unavailable");
      grid.removeAttribute("aria-busy");
      clear(grid);
      grid.appendChild(emptyState({
        title: "Deals could not be loaded",
        body: "Check your connection, then try again. You can also open the deals page.",
        actions: [
          { label: "Try again", onclick: function () { renderShortlist(); } },
          { label: "Browse all deals", href: "/deals/", ghost: true }
        ]
      }));
    }
    if (!window.MintFindLive || !window.MintFindLive.loadHomeShortlist) { showUnavailable(); return; }
    clear(grid);
    skeletons(6).forEach(function (sk) { grid.appendChild(sk); });
    grid.setAttribute("aria-busy", "true");
    window.MintFindLive.loadHomeShortlist(60).then(function (r) {
      grid.setAttribute("data-source", r.from);
      grid.removeAttribute("aria-busy");
      clear(grid);
      if (!r.rows.length) {
        grid.appendChild(emptyState({
          title: "New deals are on their way",
          body: "Every deal here has its price checked within the last 7 days. Nothing has passed that check just now, and we do not invent deals to fill a gap.",
          actions: [{ label: "How we price", href: "/how-we-price/", ghost: true }]
        }));
        return;
      }
      r.rows.forEach(function (d) { grid.appendChild(shortlistCard(d)); });
      if (window.MintFindNewsletter && window.MintFindNewsletter.placeInfeed) window.MintFindNewsletter.placeInfeed(grid);
    }, showUnavailable);
  }
  renderShortlist();


  /* ================= Browse page ================= */
  var root = document.getElementById("browse");
  if (!root) return;

  var els = {
    title: document.getElementById("browse-title"),
    lede: document.getElementById("browse-lede"),
    note: document.getElementById("browse-note"),
    crumb: document.getElementById("browse-crumb"),
    filters: document.getElementById("filters-body"),
    filtersWrap: document.getElementById("filters"),
    toolbarCount: document.getElementById("count"),
    sort: document.getElementById("sort"),
    active: document.getElementById("active-filters"),
    grid: document.getElementById("grid"),
    more: document.getElementById("load-more"),
    live: document.getElementById("live-status"),
    ad: document.getElementById("ad-slot")
  };

  var state = {}, page = 0, generation = 0, options = { brands: [], retailers: [], sizes: [] };
  var KEYS = ["category", "q", "sort", "subcategory", "section", "travel", "brand", "retailer", "size", "for", "under", "metal", "type", "discount", "saved"];

  function readUrl() {
    var p = new URLSearchParams(location.search), s = {};
    KEYS.forEach(function (k) { var v = p.get(k); if (v) s[k] = v; });
    if (s.category && !dept(s.category)) delete s.category;
    /* ?section=garden-diy is enough on its own: the parent category is filled in.
       A section that does not belong to the chosen category is dropped. */
    if (s.section) {
      var sec = sectionMeta(s.section);
      if (!sec) delete s.section;
      else if (!s.category) s.category = sec.category;
      else if (s.category !== sec.category) delete s.section;
    }
    /* Older links to luggage or holiday clothing now open Luggage & Travel Gear. */
    if (s.category === "travel" && (s.travel === "luggage" || dept("luggage").subs.indexOf(s.subcategory) !== -1)) s.category = "luggage";
    if (s.travel && (s.category !== "luggage" || s.travel !== "luggage")) delete s.travel;
    if (s.category === "travel") { delete s.subcategory; delete s.retailer; }
    if (s.saved && s.saved !== "1") delete s.saved;
    if (s.saved) s.saved = "1";
    var legacy = p.get("gender"); /* older ?gender= links */
    if (!s.for && legacy && audienceLabel(legacy)) s.for = legacy;
    if (s.for && !audienceLabel(s.for)) delete s.for;
    /* Older ?price= links: 10–50 become ?under=; 100, 250 and 500 (and anything else) fall back to All. */
    var legacyPrice = p.get("price");
    if (!s.under && legacyPrice && UNDER.indexOf(Number(legacyPrice)) !== -1) s.under = String(Number(legacyPrice));
    if (s.under && UNDER.indexOf(Number(s.under)) === -1) delete s.under;
    if (s.discount && DISCOUNTS.indexOf(Number(s.discount)) === -1) delete s.discount;
    if (s.sort && !SORTS.some(function (x) { return x[0] === s.sort; })) delete s.sort;
    if (s.q) s.q = cleanTerm(s.q);
    if (!s.q) delete s.q;
    return s;
  }
  function urlFor(s) {
    var p = new URLSearchParams();
    KEYS.forEach(function (k) { if (s[k]) p.set(k, s[k]); });
    var qs = p.toString();
    return location.pathname + (qs ? "?" + qs : "");
  }
  function go(patch, opts) {
    var next = {};
    KEYS.forEach(function (k) { if (state[k]) next[k] = state[k]; });
    Object.keys(patch).forEach(function (k) { if (patch[k] === null || patch[k] === "") delete next[k]; else next[k] = patch[k]; });
    if (patch.category !== undefined || patch.subcategory !== undefined) {
      /* Filters that only make sense inside one department or shelf reset when it changes. */
      var dropped = patch.category !== undefined ? ["subcategory", "section", "travel", "brand", "size", "for", "metal", "type", "retailer"] : ["size", "type"];
      dropped.forEach(function (k) { if (patch[k] === undefined) delete next[k]; });
    }
    state = next;
    history.pushState(null, "", urlFor(state));
    render(true);
  }

  /* Category photo heroes reuse the Travel hero element, layers and styles. */
  var CATEGORY_HEROES = {
    "all": {"file": "all", "sub": "Browse every category of new and used items.", "credit": "Photo: Robert Grant / Pexels"},
    "luggage": {"file": "luggage", "sub": "Suitcases, bags and holiday essentials.", "credit": "Photo: Daka / Pexels"},
    "clothing": {"file": "clothing", "sub": "Everyday clothes, outerwear and shoes.", "credit": "Photo: MART PRODUCTION / Pexels"},
    "home": {"file": "home", "sub": "Furniture, lighting and things for your home.", "credit": "Photo: Sharath G. / Pexels"},
    "electricals": {"file": "electricals", "sub": "Audio, phones, computers and home appliances.", "credit": "Photo: Daniel Reche / Pexels"},
    "jewellery": {"file": "jewellery", "sub": "Rings, necklaces, earrings and watches.", "credit": "Photo: Jacob Yavin / Pexels"},
    "outdoor": {"file": "outdoor", "sub": "Camping equipment and gear for the outdoors.", "credit": "Photo: Lukas Seitz / Pexels"},
    "sports": {"file": "sports", "sub": "Training equipment, sportswear and sports gear.", "credit": "Photo: Arbiansyah Sulud / Pexels"},
    "beauty": {"file": "beauty", "sub": "Fragrance, skincare, makeup and hair care.", "credit": "Photo: hani almuzaini / Pexels"},
    "office": {"file": "office", "sub": "Furniture, equipment and stationery for your desk.", "credit": "Photo: Hilal Cavus / Pexels"}
  };
  function categoryHeroKey() {
    if (state.saved || state.category === "travel") return null;
    if (!state.category) return "all";
    return Object.prototype.hasOwnProperty.call(CATEGORY_HEROES, state.category) ? state.category : null;
  }
  function clearCategoryHero() {
    var head = document.querySelector(".browse-head");
    if (!head || !head.classList.contains("is-category-hero")) return;
    head.classList.remove("is-category-hero");
    head.classList.remove("is-travel-hero");
    var hero = document.getElementById("travel-hero");
    if (hero) { clear(hero); hero.hidden = true; }
    var credit = document.getElementById("footer-photo-credit");
    if (credit) credit.hidden = true;
    els.lede.hidden = false;
  }
  function setCategoryHero() {
    var key = categoryHeroKey();
    var head = document.querySelector(".browse-head");
    var hero = document.getElementById("travel-hero");
    if (!head || !hero) return;
    if (!key) { clearCategoryHero(); return; }
    var ph = CATEGORY_HEROES[key];
    var tag = "category_" + key;
    head.classList.add("is-travel-hero");
    head.classList.add("is-category-hero");
    els.title.classList.remove("travel-hero-title");
    hero.setAttribute("data-photo", tag);
    var existing = hero.querySelector(".travel-hero-layer");
    var layers = hero.querySelectorAll(".travel-hero-layer");
    if (!existing || layers.length !== 1 || existing.getAttribute("data-photo") !== tag) {
      clear(hero);
      var pic = h("picture", { class: "travel-hero-layer is-on", "data-photo": tag });
      var source = document.createElement("source");
      source.type = "image/webp";
      source.srcset = "/assets/category-heroes/" + ph.file + ".webp";
      pic.appendChild(source);
      pic.appendChild(h("img", { src: "/assets/category-heroes/" + ph.file + ".jpg", alt: "", width: "1000", height: "600", fetchpriority: "high", decoding: "async" }));
      /* Append the picture after its source and image are together, so the browser picks WebP first. */
      hero.appendChild(pic);
    }
    hero.hidden = false;
    els.lede.textContent = state.q ? "Showing matches for “" + state.q + "”." : ph.sub;
    els.lede.hidden = false;
    var credit = document.getElementById("footer-photo-credit");
    if (credit) { credit.textContent = ph.credit; credit.hidden = false; }
  }

  function setHead() {
    var d = state.category ? dept(state.category) : null;
    var sec = state.section ? sectionMeta(state.section) : null;
    var name = state.saved ? "Saved" : sec ? sec.label : d ? d.label : state.q ? "Search results" : "All deals";
    els.title.textContent = name;
    var base = "Every deal checked: UK deals " + atLeast30();
    els.lede.textContent = state.saved ? "Deals you have saved. They stay on this device, not in an account."
      : state.q ? "Showing matches for “" + state.q + "”. " + base + "."
      : sec && d ? base + ". " + d.label + ", " + sec.label + "."
      : d && d.key === "travel" ? "Book flights, car hire, trips and travel extras."
      : d && d.key === "luggage" ? "Luggage, travel accessories and holiday clothing. " + base + "."
      : d ? base + ". " + d.label + "." : base + ", across nine categories.";
    if (els.note) {
      var travel = travelApi();
      if (d && d.key === "travel" && travel) {
        els.note.hidden = false;
        clear(els.note);
        /* Short line only. The full travel pricing explanation stays on /how-we-price/. */
        els.note.appendChild(h("span", { class: "travel-note-lead", text: "Book flights, car hire, trips and travel extras. " }));
        els.note.appendChild(h("a", { href: "/how-we-price/", text: "How we price travel" }));
      } else {
        els.note.hidden = true;
        els.note.textContent = "";
      }
    }
    clear(els.crumb);
    els.crumb.appendChild(h("li", null, [h("a", { href: "/" }, ["Home"])]));
    if (sec && d) {
      els.crumb.appendChild(h("li", null, [h("a", { href: "/deals/?category=" + d.key }, [d.label])]));
    }
    els.crumb.appendChild(h("li", { "aria-current": "page" }, [name]));
    document.title = name + " — MintFind";
    document.querySelectorAll(".cats a").forEach(function (a) {
      var on = !!(d && a.getAttribute("data-cat") === d.key);
      a.setAttribute("aria-current", on ? "true" : "false");
    });
    setCategoryHero();
  }

  /* Quick filters above the results: Under £10 / £20 / £30 / £40 / £50 (total you pay) and "Shop for"
     All / Men / Women / Kids. Each chip shows how many deals it would give. Chips with no
     deals are left out, and a group with none is left out; a chip chosen through a shared
     link stays visible so it can be switched off. */
  var quickEl = document.getElementById("quick-filters");
  var travelEl = document.getElementById("travel-chips");
  var quickToken = 0;

  var travelTab = "flights";
  var travelExtra = "transfers";
  var TRAVEL_TABS = [
    ["flights", "Flights", "M3 13.5 21 8l-5.2 9.2-2.2-4.2-4.6 1.6 1.2-2.6z"],
    ["car_hire", "Car Hire", "M4 15v-3l2-5h12l2 5v3M4 15h16M7 15v2M17 15v2M6.5 12h11"],
    ["tours", "Tours & Trips", "M12 21s-6-5.2-6-10a6 6 0 0 1 12 0c0 4.8-6 10-6 10zM12 11.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z"],
    ["extras", "Travel extras", "M4 4h6v6H4zM14 4h6v6h-6zM4 14h6v6H4zM14 14h6v6h-6z"],
  ];
  var TRAVEL_PARTNER_NAMES = {
    kiwi: "Kiwi.com", discovercars: "DiscoverCars", economybookings: "Economybookings", getrentacar: "GetRentacar",
    tiqets: "Tiqets", klook: "Klook", kiwitaxi: "Kiwitaxi", airhelp: "AirHelp", yesim: "Yesim", airalo: "Airalo"
  };
  var TRAVEL_CHOICES = {
    car_hire: ["discovercars", "economybookings", "getrentacar"],
    tours: ["tiqets", "klook"],
    esims: ["yesim", "airalo"]
  };
  /* Flights is the only shipped mode. Hotels and packages have no partner yet. */
  var TRAVEL_MODES = {
    flights: { enabled: true, partners: ["kiwi"] },
    hotels: { enabled: false, partners: [] },
    package: { enabled: false, partners: [] }
  };
  var TRAVEL_MODE_NAMES = { flights: "Flights", hotels: "Hotels", package: "Flight + Hotel" };
  var travelMode = "flights";
  var travelGuests = { hotels: 2, package: 2 };
  var travelHotelDatesSet = false;
  function travelModesPreview() {
    /* Dev-only preview on a local copy of the website. Ignored on every public host. */
    try {
      var loc = window.location;
      return !!loc && ["localhost", "127.0.0.1", "[::1]"].indexOf(loc.hostname) !== -1 &&
        /[?&]preview-modes=1(?:&|$)/.test(loc.search || "");
    } catch (e) { return false; }
  }
  function travelEnabledModes() {
    var preview = travelModesPreview();
    return Object.keys(TRAVEL_MODES).filter(function (mode) {
      return preview || (TRAVEL_MODES[mode] && TRAVEL_MODES[mode].enabled === true);
    });
  }
  var travelPartnerChoice = { car_hire: "discovercars", tours: "tiqets", esims: "yesim" };
  var TRAVEL_EXTRAS = [["transfers", "Transfers"], ["esims", "eSIMs"], ["claims", "Delay claims"]];

  /* What the visitor typed. Kept while they move between tabs. */
  var travelValues = { from: "", to: "", out: "", back: "", pickup: "", destination: "", country: "", hotelTo: "", checkIn: "", checkOut: "" };
  var travelDefaultsSet = false;
  function travelIso(d) {
    return d.getFullYear() + "-" + ("0" + (d.getMonth() + 1)).slice(-2) + "-" + ("0" + d.getDate()).slice(-2);
  }
  function travelDefaults() {
    if (travelDefaultsSet) return;
    travelDefaultsSet = true;
    /* Next Saturday, and the Saturday after, so most people only change what they need. */
    var today = new Date();
    var out = new Date(today.getFullYear(), today.getMonth(), today.getDate());
    out.setDate(out.getDate() + (((6 - out.getDay()) + 7) % 7 || 7));
    var back = new Date(out.getFullYear(), out.getMonth(), out.getDate() + 7);
    travelValues.out = travelIso(out);
    travelValues.back = travelIso(back);
  }

  /* ---- Partner search URLs (website only) ----
     Kiwi.com: documented by Travelpayouts, https://www.kiwi.com/deep?from=IATA&to=IATA&departure=YYYY-MM-DD&return=YYYY-MM-DD
     Economybookings: documented by Travelpayouts, https://www.economybookings.com/en?idpick=CITY (or idpickval=IATA for an airport). No date parameter is documented.
     Tiqets: the homepage search form submits GET /en/search?q=... (checked 30 Dec 2026).
     Yesim and Airalo: country pages https://yesim.app/country/{country}/ and https://www.airalo.com/{country}-esim (checked 30 Dec 2026).
     GetRentacar, Klook, Kiwitaxi and AirHelp: no reliable public search URL, so a plain partner link.
     DiscoverCars: only the verified destination pages listed below, keeping MintFind's direct affiliate code. */
  /* UK and Crown Dependency airports, then popular destinations. Checked against Kiwi.com on 30 Dec 2026.
     Kiwi supports metro codes such as LON (all London airports). Colonsay and Penzance did not resolve on Kiwi,
     and closed airports such as Doncaster Sheffield are not listed. */
  var KIWI_PLACE_DATA = [
    "London=LON|London (all airports)|London all airports;London Heathrow=LHR|Heathrow;London Gatwick=LGW|Gatwick;London Stansted=STN|Stansted;London Luton=LTN|Luton;London City=LCY|City of London",
    "London Southend=SEN|Southend|Southend-on-Sea;Manchester=MAN|Manchester Ringway;Birmingham=BHX;Edinburgh=EDI;Glasgow=GLA;Glasgow Prestwick=PIK|Prestwick",
    "Bristol=BRS;Newcastle=NCL|Newcastle upon Tyne|Newcastle Airport;Leeds Bradford=LBA|Leeds|Bradford;Liverpool=LPL|Liverpool John Lennon;East Midlands=EMA|Nottingham|Leicester|Derby;Belfast=BFS|Belfast International",
    "Belfast City=BHD|George Best Belfast City;Aberdeen=ABZ;Inverness=INV;Cardiff=CWL|Cardiff Wales;Southampton=SOU;Exeter=EXT",
    "Newquay=NQY|Cornwall|Cornwall Airport Newquay;Bournemouth=BOH;Norwich=NWI;Teesside=MME|Durham Tees Valley|Middlesbrough;Humberside=HUY;Dundee=DND",
    "Derry=LDY|City of Derry|Londonderry;Isles of Scilly=ISC|Scilly|St Mary's|St Marys;Land's End=LEQ;Stornoway=SYY|Isle of Lewis|Lewis;Barra=BRR;Benbecula=BEB",
    "Kirkwall=KOI|Orkney;Shetland=LSI|Sumburgh|Lerwick;Tingwall=LWK|Lerwick Tingwall;Islay=ILY|Isle of Islay;Tiree=TRE;Coll=COL",
    "Campbeltown=CAL;Oban=OBN;Wick=WIC|Wick John O'Groats;Eday=EOI;Fair Isle=FIE;Foula=FOA",
    "Sanday=NDY;North Ronaldsay=NRL;Papa Westray=PPW;Stronsay=SOY;Westray=WRY;Jersey=JER",
    "Guernsey=GCI;Alderney=ACI;Isle of Man=IOM;Dublin=DUB;Cork=ORK;Shannon=SNN",
    "Knock=NOC|Ireland West;Paris=PAR|Paris (all airports);Paris Charles de Gaulle=CDG|Charles de Gaulle;Paris Orly=ORY|Orly;Nice=NCE;Lyon=LYS",
    "Marseille=MRS;Toulouse=TLS;Bordeaux=BOD;Nantes=NTE;Montpellier=MPL;Biarritz=BIQ",
    "Grenoble=GNB;Chambery=CMF;Geneva=GVA;Zurich=ZRH;Basel=BSL;Madrid=MAD",
    "Barcelona=BCN;Girona=GRO;Reus=REU;Malaga=AGP|Málaga|Costa del Sol|Marbella;Alicante=ALC|Benidorm|Costa Blanca;Murcia=RMU",
    "Valencia=VLC;Seville=SVQ|Sevilla;Bilbao=BIO;Granada=GRX;Almeria=LEI;Jerez=XRY",
    "Santander=SDR;Santiago de Compostela=SCQ;Palma=PMI|Palma de Mallorca|Mallorca|Majorca;Ibiza=IBZ;Menorca=MAH|Minorca|Mahon;Tenerife=TCI|Tenerife (all airports)",
    "Tenerife South=TFS;Tenerife North=TFN;Gran Canaria=LPA|Las Palmas;Lanzarote=ACE;Fuerteventura=FUE;La Palma=SPC",
    "Faro=FAO|Algarve;Lisbon=LIS;Porto=OPO|Oporto;Madeira=FNC|Funchal;Azores=PDL|Ponta Delgada;Athens=ATH",
    "Crete=HER|Heraklion;Chania=CHQ;Rhodes=RHO;Corfu=CFU;Zakynthos=ZTH|Zante;Kefalonia=EFL|Cephalonia",
    "Kos=KGS;Santorini=JTR;Mykonos=JMK;Skiathos=JSI;Preveza=PVK;Thessaloniki=SKG",
    "Samos=SMI;Lemnos=LXS;Lesbos=MJT|Mytilene;Rome=ROM|Roma;Rome Fiumicino=FCO|Fiumicino;Rome Ciampino=CIA",
    "Milan=MIL|Milano;Milan Malpensa=MXP|Malpensa;Milan Linate=LIN;Bergamo=BGY|Milan Bergamo;Venice=VCE;Treviso=TSF",
    "Naples=NAP;Florence=FLR|Firenze;Pisa=PSA;Bologna=BLQ;Verona=VRN;Turin=TRN",
    "Bari=BRI;Brindisi=BDS;Catania=CTA|Sicily;Palermo=PMO;Olbia=OLB|Sardinia;Cagliari=CAG",
    "Genoa=GOA;Istanbul=ISL|Istanbul Airport;Antalya=AYT;Dalaman=DLM|Fethiye|Marmaris;Bodrum=BJV;Izmir=ADB",
    "Ankara=ESB;Larnaca=LCA|Cyprus;Paphos=PFO;Malta=MLA|Valletta;Dubrovnik=DBV;Split=SPU",
    "Zagreb=ZAG;Zadar=ZAD;Pula=PUY;Amsterdam=AMS;Eindhoven=EIN;Rotterdam=RTM",
    "Brussels=BRU;Charleroi=CRL|Brussels South;Luxembourg=LUX;Berlin=BER;Munich=MUC;Frankfurt=FRA",
    "Dusseldorf=DUS;Cologne=CGN|Cologne Bonn;Hamburg=HAM;Stuttgart=STR;Nuremberg=NUE;Hannover=HAJ",
    "Salzburg=SZG;Vienna=VIE;Innsbruck=INN;Prague=PRG;Budapest=BUD;Warsaw=WAW",
    "Krakow=KRK|Cracow;Gdansk=GDN;Wroclaw=WRO;Copenhagen=CPH;Stockholm=STO;Stockholm Arlanda=ARN|Arlanda",
    "Gothenburg=GOT;Oslo=OSL;Bergen=BGO;Tromso=TOS;Trondheim=TRD;Helsinki=HEL",
    "Rovaniemi=RVN|Lapland;Reykjavik=REK;Tallinn=TLL;Riga=RIX;Vilnius=VNO;Bratislava=BTS",
    "Ljubljana=LJU;Sofia=SOF;Burgas=BOJ;Varna=VAR;Bucharest=BUH;Belgrade=BEG",
    "Podgorica=TGD;Tivat=TIV;Tirana=TIA;Sarajevo=SJJ;Skopje=SKP;Gibraltar=GIB",
    "Dubai=DXB;Abu Dhabi=AUH;Doha=DOH;Muscat=MCT;Sharm el Sheikh=SSH|Sharm El-Sheikh;Hurghada=HRG|Hurghada Egypt",
    "Cairo=CAI;Marrakech=RAK|Marrakesh;Agadir=AGA;Casablanca=CMN;Tunis=TUN;Amman=AMM",
    "Tel Aviv=TLV;Jeddah=JED;Riyadh=RUH;New York=NYC;New York JFK=JFK|JFK New York;Newark=EWR|New York Newark",
    "Orlando=MCO|Orlando International;Orlando Sanford=SFB;Las Vegas=LAS;Miami=MIA;Los Angeles=LAX;San Francisco=SFO",
    "Chicago=CHI;Boston=BOS;Washington=WAS|Washington DC;Seattle=SEA;Tampa=TPA;Houston=IAH",
    "Atlanta=ATL;Dallas=DFW;Honolulu=HNL|Hawaii;Toronto=YTO;Vancouver=YVR;Montreal=YMQ",
    "Calgary=YYC;Ottawa=YOW;Cancun=CUN;Mexico City=MEX;Barbados=BGI|Bridgetown;Antigua=ANU",
    "Jamaica=MBJ|Montego Bay;Kingston=KIN;St Lucia=UVF|Saint Lucia;Bahamas=NAS|Nassau;Aruba=AUA;Punta Cana=PUJ",
    "Rio de Janeiro=RIO;Sao Paulo=SAO;Buenos Aires=BUE;Lima=LIM;Bangkok=BKK;Phuket=HKT",
    "Krabi=KBV;Bali=DPS|Denpasar;Singapore=SIN;Kuala Lumpur=KUL;Hong Kong=HKG;Tokyo=TYO",
    "Tokyo Haneda=HND;Tokyo Narita=NRT;Osaka=OSA;Seoul=SEL;Beijing=BJS;Shanghai=PVG",
    "Delhi=DEL|New Delhi;Mumbai=BOM;Goa=GOI;Maldives=MLE|Malé;Sri Lanka=CMB|Colombo;Mauritius=MRU",
    "Seychelles=SEZ;Sydney=SYD;Melbourne=MEL;Brisbane=BNE;Perth=PER;Auckland=AKL",
    "Christchurch=CHC;Cape Town=CPT;Johannesburg=JNB;Nairobi=NBO;Zanzibar=ZNZ;Gambia=BJL|Banjul",
    "Accra=ACC;Lagos=LOS;Cape Verde=SID|Sal;Boa Vista=BVC;Anywhere=anywhere"
  ].join(";");
  var KIWI_AIRPORTS = Object.create(null);
  var KIWI_PLACE_NAMES = [];
  function kiwiNormalise(value) {
    var v = String(value || "").toLowerCase();
    if (v.normalize) v = v.normalize("NFD").replace(/[\u0300-\u036f]/g, "");
    return v.replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
  }
  KIWI_PLACE_DATA.split(";").forEach(function (entry) {
    var at = entry.indexOf("="), name = entry.slice(0, at), parts = entry.slice(at + 1).split("|");
    KIWI_PLACE_NAMES.push(name);
    [name].concat(parts.slice(1)).forEach(function (alias) { KIWI_AIRPORTS[kiwiNormalise(alias)] = parts[0]; });
  });
  function kiwiPlace(value) {
    var v = String(value || "").trim();
    if (!v) return "";
    var key = kiwiNormalise(v);
    if (KIWI_AIRPORTS[key]) return KIWI_AIRPORTS[key];
    if (/^[A-Za-z]{3}$/.test(v)) return v.toUpperCase();
    var bare = key.replace(/ (international )?airport$/, "").replace(/ airport$/, "");
    return KIWI_AIRPORTS[bare] || "";
  }
  function travelDate(value) {
    return /^\d{4}-\d{2}-\d{2}$/.test(String(value || "")) ? value : "";
  }

  /* ---- Place autocomplete (Travelpayouts places API, with the built-in list as offline fallback) ----
     Request: https://autocomplete.travelpayouts.com/places2?term=<typed>&locale=en&types[]=city&types[]=airport
     Only the typed term is sent. */
  var PLACES_API = "https://autocomplete.travelpayouts.com/places2";
  var PLACES_DEBOUNCE = 200;
  var PLACES_TIMEOUT = 2500;
  var placesCache = Object.create(null);
  var travelPicked = { from: null, to: null, pickup: null, destination: null };
  var travelAuto = { from: null, to: null, pickup: null, destination: null };

  function placesUrl(term) {
    return PLACES_API + "?term=" + encodeURIComponent(term) + "&locale=en&types[]=city&types[]=airport";
  }
  function placesNormaliseResults(data) {
    if (!Array.isArray(data)) return [];
    return data.filter(function (x) {
      return x && (x.type === "city" || x.type === "airport") && /^[A-Za-z]{3}$/.test(String(x.code || "")) && x.name;
    }).map(function (x) {
      return {
        type: x.type, code: String(x.code).toUpperCase(), name: String(x.name),
        country: String(x.country_name || ""), cityCode: x.city_code ? String(x.city_code).toUpperCase() : "",
        cityName: x.city_name ? String(x.city_name) : "", mainAirport: x.main_airport_name ? String(x.main_airport_name) : "",
        source: "api"
      };
    });
  }
  function placesRelevant(term, p, index) {
    if (index === 0) return true;
    var key = kiwiNormalise(term);
    if (!key) return false;
    var bits = [p.name, p.cityName, p.mainAirport, p.code, p.cityCode].map(kiwiNormalise).filter(Boolean);
    for (var i = 0; i < bits.length; i++) {
      if (bits[i].indexOf(key) !== -1) return true;
      if (key.length >= 5 && bits[i].charAt(0) === key.charAt(0) && placesEditDistance(key, bits[i]) <= 1) return true;
      var words = bits[i].split(" ");
      for (var w = 0; w < words.length; w++) {
        if (key.length >= 5 && words[w].charAt(0) === key.charAt(0) && placesEditDistance(key, words[w]) <= 1) return true;
      }
    }
    return false;
  }
  function placesKeepRelevant(term, results) {
    return results.filter(function (p, i) { return placesRelevant(term, p, i); });
  }

  /* Resolves { ok, results }. ok=false means the API failed or took longer than 2.5s. */
  function placesFetch(term, ctrl) {
    var key = kiwiNormalise(term);
    if (placesCache[key]) return Promise.resolve(placesCache[key]);
    if (typeof fetch !== "function") return { ok: false, results: [] };
    return new Promise(function (resolve) {
      var done = false;
      var timer = setTimeout(function () {
        if (done) return;
        done = true;
        if (ctrl && ctrl.abort) ctrl.abort();
        resolve({ ok: false, results: [], timeout: true });
      }, PLACES_TIMEOUT);
      var opts = { credentials: "omit", referrerPolicy: "no-referrer" };
      if (ctrl) opts.signal = ctrl.signal;
      fetch(placesUrl(String(term).trim()), opts).then(function (res) {
        if (!res.ok) throw new Error("places " + res.status);
        return res.json();
      }).then(function (data) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        var out = { ok: true, results: placesKeepRelevant(term, placesNormaliseResults(data)) };
        placesCache[key] = out;
        resolve(out);
      }).catch(function (err) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve({ ok: false, results: [], aborted: !!(err && err.name === "AbortError") });
      });
    });
  }
  function placesBuiltin(term, kind, fuzzy) {
    return kind === "car" ? builtinCarPlaces(term) : builtinFlightPlaces(term, fuzzy);
  }
  /* If neither the API nor the built-in list finds "London, UK", retry with "London". */
  function placesFetchWithComma(term, ctrl, kind) {
    var first = placesFetch(term, ctrl);
    var text = String(term || "");
    var comma = text.indexOf(",");
    var prefix = comma >= 0 ? text.slice(0, comma).trim() : "";
    if (prefix.length < 2) return first;
    function retry(res) {
      if (ctrl && ctrl.signal && ctrl.signal.aborted && res.aborted) return res;
      if ((res.ok && res.results.length) || placesBuiltin(term, kind, true).length) return res;
      function finish(second) {
        var results = second.ok ? second.results : [];
        if (!results.length) results = placesBuiltin(prefix, kind, true);
        if (!results.length) return res;
        return { ok: true, results: results };
      }
      var second = placesFetch(prefix, ctrl && ctrl.signal && ctrl.signal.aborted ? (typeof AbortController === "function" ? new AbortController() : null) : ctrl);
      return second && typeof second.then === "function" ? second.then(finish) : finish(second);
    }
    return first && typeof first.then === "function" ? first.then(retry) : retry(first);
  }

  function placesEditDistance(a, b) {
    var m = a.length, n = b.length, prev = [], cur = [], i, j;
    for (j = 0; j <= n; j++) prev[j] = j;
    for (i = 1; i <= m; i++) {
      cur[0] = i;
      for (j = 1; j <= n; j++) {
        cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a.charAt(i - 1) === b.charAt(j - 1) ? 0 : 1));
      }
      for (j = 0; j <= n; j++) prev[j] = cur[j];
    }
    return prev[n];
  }
  /* Built-in list: prefix matches first, then a close spelling match for typos. */
  function builtinFlightPlaces(term, fuzzy) {
    var key = kiwiNormalise(term);
    if (!key) return [];
    var out = [], seen = Object.create(null);
    KIWI_PLACE_NAMES.forEach(function (name) {
      var k = kiwiNormalise(name);
      if (k.indexOf(key) === 0 && !seen[k]) {
        seen[k] = true;
        out.push({ type: "city", code: KIWI_AIRPORTS[k], name: name, country: "", source: "builtin" });
      }
    });
    if (!out.length && fuzzy && key.length >= 4) {
      var best = null, bestD = 99;
      KIWI_PLACE_NAMES.forEach(function (name) {
        var k = kiwiNormalise(name);
        var d = placesEditDistance(key, k);
        if (d < bestD) { bestD = d; best = name; }
      });
      if (best && bestD <= (key.length >= 6 ? 2 : 1)) {
        out.push({ type: "city", code: KIWI_AIRPORTS[kiwiNormalise(best)], name: best, country: "", source: "builtin" });
      }
    }
    return out.slice(0, 6);
  }
  function builtinCarPlaces(term) {
    return discoverCarsSuggestions(term).map(function (d) {
      return { type: d.code ? "airport" : "city", code: d.code || "", name: d.name, country: d.country, source: "builtin", dest: d };
    });
  }
  function placeLabel(p) {
    return p.name;
  }
  function placeDetail(p) {
    if (p.type === "airport" && p.cityName && kiwiNormalise(p.cityName) !== kiwiNormalise(p.name)) return p.cityName + (p.country ? ", " + p.country : "");
    return p.country || "";
  }
  /* The place a field resolves to: a tapped suggestion, else the automatic top result for the same text. */
  function travelResolvedPlace(key) {
    var text = kiwiNormalise(travelValues[key]);
    if (!text) return null;
    var pick = travelPicked[key];
    if (pick && pick.text === text) return pick.place;
    var auto = travelAuto[key];
    if (auto && auto.text === text) return auto.place;
    return null;
  }
  function travelAutoState(key) {
    var text = kiwiNormalise(travelValues[key]);
    var auto = travelAuto[key];
    return auto && auto.text === text ? auto : null;
  }
  function kiwiResolvedCode(key) {
    var v = String(travelValues[key] || "").trim();
    if (!v) return "";
    var p = travelResolvedPlace(key);
    if (p && p.code && /^[A-Z]{3}$/.test(p.code)) return p.code;
    var local = kiwiPlace(v);
    if (local) return local;
    var auto = travelAutoState(key);
    if (!auto || !auto.ok || !auto.results.length) {
      var fuzzy = builtinFlightPlaces(v, true)[0];
      if (fuzzy && fuzzy.code && (!auto || !auto.ok || auto.results.length === 0)) {
        /* Only use a spelling correction once the API has answered with nothing, or failed. */
        if (auto) return fuzzy.code;
      }
    }
    return "";
  }
  function kiwiUnresolved(key) {
    var v = String(travelValues[key] || "").trim();
    if (!v) return false;
    if (kiwiResolvedCode(key)) return false;
    var auto = travelAutoState(key);
    if (!auto) return kiwiNormalise(v).length < 2 ? !builtinFlightPlaces(v, true).length : false;
    return true;
  }

  function kiwiDeepUrl(v) {
    var saved = travelValues;
    travelValues = v || travelValues;
    var from = kiwiResolvedCode("from"), to = kiwiResolvedCode("to");
    travelValues = saved;
    if (!from || !to) return "https://www.kiwi.com/en/";
    var q = ["from=" + from, "to=" + to];
    var dep = travelDate(v.out), ret = travelDate(v.back);
    if (dep) q.push("departure=" + dep);
    if (dep && ret && ret >= dep) q.push("return=" + ret);
    return "https://www.kiwi.com/deep?" + q.join("&");
  }
  function economybookingsUrl(v) {
    var saved = travelValues;
    travelValues = v || travelValues;
    var place = String(travelValues.pickup || "").trim();
    var p = travelResolvedPlace("pickup");
    travelValues = saved;
    if (!place) return "https://www.economybookings.com/en";
    if (/^[A-Za-z]{3}$/.test(place)) return "https://www.economybookings.com/en?idpickval=" + place.toLowerCase();
    if (p && p.type === "airport" && p.code) return "https://www.economybookings.com/en?idpickval=" + p.code.toLowerCase();
    if (p && p.type === "city" && p.name) place = p.cityName || p.name;
    if (/^[A-Za-z]{3}$/.test(place)) return "https://www.economybookings.com/en?idpickval=" + place.toLowerCase();
    return "https://www.economybookings.com/en?idpick=" + encodeURIComponent(place);
  }
  function klookUrl(v) {
    var saved = travelValues;
    travelValues = v || travelValues;
    var q = String(travelValues.destination || "").trim();
    var place = travelResolvedPlace("destination");
    travelValues = saved;
    if (place) q = place.type === "airport" && place.cityName ? place.cityName : place.name;
    return q ? "https://www.klook.com/en-GB/search/result/?q=" + encodeURIComponent(q) : "https://www.klook.com/en-GB/";
  }
  function tiqetsUrl(v) {
    var saved = travelValues;
    travelValues = v || travelValues;
    var q = String(travelValues.destination || "").trim();
    var p = travelResolvedPlace("destination");
    travelValues = saved;
    if (p) q = p.type === "airport" && p.cityName ? p.cityName : p.name;
    return q ? "https://www.tiqets.com/en/search?q=" + encodeURIComponent(q) : "https://www.tiqets.com/en/";
  }
  var COUNTRY_ALIASES = {
    "uk": "united kingdom", "great britain": "united kingdom", "britain": "united kingdom", "england": "united kingdom",
    "scotland": "united kingdom", "wales": "united kingdom", "northern ireland": "united kingdom",
    "usa": "united states", "us": "united states", "america": "united states", "united states of america": "united states",
    "uae": "united arab emirates", "holland": "netherlands", "czechia": "czech republic"
  };
  function countrySlug(value) {
    var v = String(value || "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/&/g, " and ").trim();
    v = v.replace(/[^a-z ]+/g, " ").replace(/\s+/g, " ").trim();
    if (COUNTRY_ALIASES[v]) v = COUNTRY_ALIASES[v];
    return v.replace(/ /g, "-");
  }
  function yesimUrl(v) {
    var slug = countrySlug(v.country);
    return slug ? "https://yesim.app/country/" + slug + "/" : "https://yesim.app/";
  }
  function airaloUrl(v) {
    var slug = countrySlug(v.country);
    return slug ? "https://www.airalo.com/" + slug + "-esim" : "https://www.airalo.com/";
  }
  /* Verified DiscoverCars destination pages. Use these URLs exactly as supplied. */
  var DISCOVERCARS_DESTINATIONS = [
    ["Malaga","Spain","","https://www.discovercars.com/uk/spain/malaga?a_aid=Mintfind&currency=gbp",["Malaga, Spain","Malaga Costa del Sol"]],
    ["Malaga Airport","Spain","AGP","https://www.discovercars.com/uk/spain/malaga/agp?a_aid=Mintfind&currency=gbp",["Malaga Airport Costa del Sol","Malaga Airport, Spain","malaga AGP","Malaga Airport (AGP)","AGP Airport"]],
    ["Alicante","Spain","","https://www.discovercars.com/uk/spain/alicante?a_aid=Mintfind&currency=gbp",["Alicante, Spain"]],
    ["Alicante Airport","Spain","ALC","https://www.discovercars.com/uk/spain/alicante/alc?a_aid=Mintfind&currency=gbp",["Alicante Airport, Spain","alicante ALC","Alicante Airport (ALC)","ALC Airport"]],
    ["Barcelona","Spain","","https://www.discovercars.com/uk/spain/barcelona?a_aid=Mintfind&currency=gbp",["Barcelona, Spain"]],
    ["Barcelona Airport","Spain","BCN","https://www.discovercars.com/uk/spain/barcelona/bcn?a_aid=Mintfind&currency=gbp",["Barcelona Airport, Spain","barcelona BCN","Barcelona Airport (BCN)","BCN Airport"]],
    ["Madrid","Spain","","https://www.discovercars.com/uk/spain/madrid?a_aid=Mintfind&currency=gbp",["Madrid, Spain"]],
    ["Madrid Airport","Spain","MAD","https://www.discovercars.com/uk/spain/madrid/mad?a_aid=Mintfind&currency=gbp",["Madrid Airport, Spain","madrid MAD","Madrid Airport (MAD)","MAD Airport"]],
    ["Seville","Spain","","https://www.discovercars.com/uk/spain/seville?a_aid=Mintfind&currency=gbp",["Sevilla","Seville, Spain"]],
    ["Valencia","Spain","","https://www.discovercars.com/uk/spain/valencia?a_aid=Mintfind&currency=gbp",["Valencia, Spain"]],
    ["Bilbao","Spain","","https://www.discovercars.com/uk/spain/bilbao?a_aid=Mintfind&currency=gbp",["Bilbao, Spain"]],
    ["Tenerife","Canary Islands, Spain","","https://www.discovercars.com/uk/spain-canary-islands/tenerife?a_aid=Mintfind&currency=gbp",["Tenerife, Spain"]],
    ["Tenerife Airport South","Canary Islands, Spain","TFS","https://www.discovercars.com/uk/spain-canary-islands/tenerife/tfs?a_aid=Mintfind&currency=gbp",["Tenerife South","Tenerife South Airport","Tenerife Airport South, Spain","tenerife TFS","Tenerife Airport South (TFS)","TFS Airport"]],
    ["Tenerife Airport North","Canary Islands, Spain","TFN","https://www.discovercars.com/uk/spain-canary-islands/tenerife/tfn?a_aid=Mintfind&currency=gbp",["Tenerife North","Tenerife North Airport","Tenerife Airport North, Spain","tenerife TFN","Tenerife Airport North (TFN)","TFN Airport"]],
    ["Gran Canaria","Canary Islands, Spain","","https://www.discovercars.com/uk/spain-canary-islands/gran-canaria?a_aid=Mintfind&currency=gbp",["Las Palmas","Gran Canaria, Spain"]],
    ["Lanzarote","Canary Islands, Spain","","https://www.discovercars.com/uk/spain-canary-islands/lanzarote?a_aid=Mintfind&currency=gbp",["Lanzarote, Spain"]],
    ["Fuerteventura","Canary Islands, Spain","","https://www.discovercars.com/uk/spain-canary-islands/fuerteventura?a_aid=Mintfind&currency=gbp",["Fuerteventura, Spain"]],
    ["Majorca","Balearic Islands, Spain","","https://www.discovercars.com/uk/spain-balearic-islands/mallorca?a_aid=Mintfind&currency=gbp",["Mallorca","Majorca","Palma","Palma de Mallorca","Majorca, Spain"]],
    ["Ibiza","Balearic Islands, Spain","","https://www.discovercars.com/uk/spain-balearic-islands/ibiza?a_aid=Mintfind&currency=gbp",["Ibiza, Spain","Eivissa"]],
    ["Menorca","Balearic Islands, Spain","","https://www.discovercars.com/uk/spain-balearic-islands/menorca?a_aid=Mintfind&currency=gbp",["Minorca","Mahon","Menorca, Spain"]],
    ["Lisbon","Portugal","","https://www.discovercars.com/uk/portugal/lisbon?a_aid=Mintfind&currency=gbp",["Lisboa","Lisbon, Portugal"]],
    ["Lisbon Airport","Portugal","LIS","https://www.discovercars.com/uk/portugal/lisbon/lis?a_aid=Mintfind&currency=gbp",["Lisbon Airport, Portugal","lisbon LIS","Lisbon Airport (LIS)","LIS Airport"]],
    ["Faro","Portugal","","https://www.discovercars.com/uk/portugal/faro?a_aid=Mintfind&currency=gbp",["Faro, Portugal"]],
    ["Faro Airport","Portugal","FAO","https://www.discovercars.com/uk/portugal/faro/fao?a_aid=Mintfind&currency=gbp",["Faro Airport, Portugal","faro FAO","Faro Airport (FAO)","FAO Airport"]],
    ["Porto","Portugal","","https://www.discovercars.com/uk/portugal/porto?a_aid=Mintfind&currency=gbp",["Oporto","Porto, Portugal"]],
    ["Madeira","Portugal","","https://www.discovercars.com/uk/portugal/madeira?a_aid=Mintfind&currency=gbp",["Funchal","Madeira, Portugal"]],
    ["Paris","France","","https://www.discovercars.com/uk/france/paris?a_aid=Mintfind&currency=gbp",["Paris, France"]],
    ["Paris Charles de Gaulle Airport","France","CDG","https://www.discovercars.com/uk/france/paris/cdg?a_aid=Mintfind&currency=gbp",["Charles de Gaulle","Charles de Gaulle Airport","Paris CDG","Paris Charles de Gaulle Airport, France","paris CDG","Paris Charles de Gaulle","Paris Charles de Gaulle Airport (CDG)","CDG Airport"]],
    ["Nice","France","","https://www.discovercars.com/uk/france/nice?a_aid=Mintfind&currency=gbp",["Nice, France"]],
    ["Nice Airport","France","NCE","https://www.discovercars.com/uk/france/nice/nce?a_aid=Mintfind&currency=gbp",["Nice Airport, France","nice NCE","Nice Airport (NCE)","NCE Airport"]],
    ["Lyon","France","","https://www.discovercars.com/uk/france/lyon?a_aid=Mintfind&currency=gbp",["Lyon, France"]],
    ["Marseille","France","","https://www.discovercars.com/uk/france/marseille?a_aid=Mintfind&currency=gbp",["Marseilles","Marseille, France"]],
    ["Athens","Greece","","https://www.discovercars.com/uk/greece/athens?a_aid=Mintfind&currency=gbp",["Athens, Greece","Athina"]],
    ["Athens Airport","Greece","ATH","https://www.discovercars.com/uk/greece/athens/ath?a_aid=Mintfind&currency=gbp",["Athens Airport, Greece","athens ATH","Athens Airport (ATH)","ATH Airport"]],
    ["Rhodes","Greece","","https://www.discovercars.com/uk/greece/rhodes?a_aid=Mintfind&currency=gbp",["Rhodes, Greece","Rodos"]],
    ["Corfu","Greece","","https://www.discovercars.com/uk/greece/corfu?a_aid=Mintfind&currency=gbp",["Corfu, Greece","Kerkyra"]],
    ["Santorini","Greece","","https://www.discovercars.com/uk/greece/santorini?a_aid=Mintfind&currency=gbp",["Santorini, Greece"]],
    ["Zakynthos","Greece","","https://www.discovercars.com/uk/greece/zakynthos?a_aid=Mintfind&currency=gbp",["Zante","Zakynthos, Greece"]],
    ["Dublin","Ireland","","https://www.discovercars.com/uk/ireland/dublin?a_aid=Mintfind&currency=gbp",["Dublin, Ireland"]],
    ["Dublin Airport","Ireland","DUB","https://www.discovercars.com/uk/ireland/dublin/dub?a_aid=Mintfind&currency=gbp",["Dublin Airport, Ireland","dublin DUB","Dublin Airport (DUB)","DUB Airport"]],
    ["Cork","Ireland","","https://www.discovercars.com/uk/ireland/cork?a_aid=Mintfind&currency=gbp",["Cork, Ireland"]],
    ["Shannon","Ireland","","https://www.discovercars.com/uk/ireland/shannon?a_aid=Mintfind&currency=gbp",["Shannon, Ireland"]],
    ["Amsterdam","Netherlands","","https://www.discovercars.com/uk/netherlands/amsterdam?a_aid=Mintfind&currency=gbp",["Amsterdam, Netherlands"]],
    ["Amsterdam Schiphol Airport","Netherlands","AMS","https://www.discovercars.com/uk/netherlands/amsterdam/ams?a_aid=Mintfind&currency=gbp",["Schiphol","Schiphol Airport","Amsterdam Schiphol","Amsterdam Schiphol Airport, Netherlands","amsterdam AMS","Amsterdam Schiphol Airport (AMS)","AMS Airport"]],
    ["Berlin","Germany","","https://www.discovercars.com/uk/germany/berlin?a_aid=Mintfind&currency=gbp",["Berlin, Germany"]],
    ["Munich","Germany","","https://www.discovercars.com/uk/germany/munich?a_aid=Mintfind&currency=gbp",["Munich, Germany","München"]],
    ["Frankfurt","Germany","","https://www.discovercars.com/uk/germany/frankfurt?a_aid=Mintfind&currency=gbp",["Frankfurt, Germany"]],
    ["Geneva","Switzerland","","https://www.discovercars.com/uk/switzerland/geneva?a_aid=Mintfind&currency=gbp",["Geneva, Switzerland","Genève"]],
    ["Zurich","Switzerland","","https://www.discovercars.com/uk/switzerland/zurich?a_aid=Mintfind&currency=gbp",["Zurich, Switzerland"]],
    ["Vienna","Austria","","https://www.discovercars.com/uk/austria/vienna?a_aid=Mintfind&currency=gbp",["Vienna, Austria","Wien"]],
    ["Brussels","Belgium","","https://www.discovercars.com/uk/belgium/brussels?a_aid=Mintfind&currency=gbp",["Brussels, Belgium","Bruxelles"]],
    ["Copenhagen","Denmark","","https://www.discovercars.com/uk/denmark/copenhagen?a_aid=Mintfind&currency=gbp",["Copenhagen, Denmark","København"]],
    ["Split","Croatia","","https://www.discovercars.com/uk/croatia/split?a_aid=Mintfind&currency=gbp",["Split, Croatia"]],
    ["Dubrovnik","Croatia","","https://www.discovercars.com/uk/croatia/dubrovnik?a_aid=Mintfind&currency=gbp",["Dubrovnik, Croatia"]],
    ["Zagreb","Croatia","","https://www.discovercars.com/uk/croatia/zagreb?a_aid=Mintfind&currency=gbp",["Zagreb, Croatia"]],
    ["Larnaca","Cyprus","","https://www.discovercars.com/uk/cyprus/larnaca?a_aid=Mintfind&currency=gbp",["Larnaca, Cyprus"]],
    ["Paphos","Cyprus","","https://www.discovercars.com/uk/cyprus/paphos?a_aid=Mintfind&currency=gbp",["Paphos, Cyprus"]],
    ["Antalya","Turkey","","https://www.discovercars.com/uk/turkey/antalya?a_aid=Mintfind&currency=gbp",["Antalya, Turkey"]],
    ["Dalaman","Turkey","","https://www.discovercars.com/uk/turkey/dalaman?a_aid=Mintfind&currency=gbp",["Dalaman, Turkey"]],
    ["Istanbul","Turkey","","https://www.discovercars.com/uk/turkey/istanbul?a_aid=Mintfind&currency=gbp",["Istanbul, Turkey"]],
    ["Reykjavik","Iceland","","https://www.discovercars.com/uk/iceland/reykjavik?a_aid=Mintfind&currency=gbp",["Reykjavík","Reykjavik, Iceland"]],
    ["Dubai","United Arab Emirates","","https://www.discovercars.com/uk/united-arab-emirates/dubai?a_aid=Mintfind&currency=gbp",["Dubai, United Arab Emirates","Dubai, UAE"]],
    ["London","United Kingdom","","https://www.discovercars.com/uk/united-kingdom/london?a_aid=Mintfind&currency=gbp",["London, United Kingdom","London, UK"]],
    ["Edinburgh","United Kingdom","","https://www.discovercars.com/uk/united-kingdom/edinburgh?a_aid=Mintfind&currency=gbp",["Edinburgh, United Kingdom","Edinburgh, UK"]],
    ["Manchester","United Kingdom","","https://www.discovercars.com/uk/united-kingdom/manchester?a_aid=Mintfind&currency=gbp",["Manchester, United Kingdom","Manchester, UK"]]
  ].map(function (d) { return { name: d[0], country: d[1], code: d[2], url: d[3], aliases: d[4] }; });
  var DISCOVERCARS_INDEX = Object.create(null);
  DISCOVERCARS_DESTINATIONS.forEach(function (d) {
    d.terms = [d.name].concat(d.code ? [d.code] : [], d.aliases).map(kiwiNormalise);
    d.terms.forEach(function (term) {
      if (term && !DISCOVERCARS_INDEX[term]) DISCOVERCARS_INDEX[term] = d;
    });
  });
  function discoverCarsMatch(value) {
    var key = kiwiNormalise(value);
    return key ? DISCOVERCARS_INDEX[key] || null : null;
  }
  function discoverCarsSuggestions(value) {
    var key = kiwiNormalise(value);
    if (!key) return DISCOVERCARS_DESTINATIONS.slice(0, 4);
    return DISCOVERCARS_DESTINATIONS.map(function (d, i) {
      var rank = 9;
      d.terms.forEach(function (term) {
        if (term === key) rank = Math.min(rank, 0);
        else if (term.indexOf(key) === 0) rank = Math.min(rank, 1);
        else if ((" " + term).indexOf(" " + key) !== -1) rank = Math.min(rank, 2);
        else if (key.length > 2 && term.indexOf(key) !== -1) rank = Math.min(rank, 3);
      });
      if (rank === 9 && key.length > 2 && kiwiNormalise(d.country).indexOf(key) === 0) rank = 4;
      return { d: d, rank: rank, i: i };
    }).filter(function (x) { return x.rank < 9; })
      .sort(function (a, b) { return a.rank - b.rank || a.i - b.i; })
      .slice(0, 4).map(function (x) { return x.d; });
  }

  var DISCOVERCARS_BY_CODE = {
    ACE: "Lanzarote", PMI: "Majorca", TCI: "Tenerife", LPA: "Gran Canaria", FUE: "Fuerteventura",
    IBZ: "Ibiza", MAH: "Menorca", FNC: "Madeira", RHO: "Rhodes", CFU: "Corfu", JTR: "Santorini",
    ZTH: "Zakynthos", SVQ: "Seville", VLC: "Valencia", BIO: "Bilbao", OPO: "Porto", LYS: "Lyon",
    MRS: "Marseille", ORK: "Cork", SNN: "Shannon", BER: "Berlin", MUC: "Munich", FRA: "Frankfurt",
    GVA: "Geneva", ZRH: "Zurich", VIE: "Vienna", BRU: "Brussels", CPH: "Copenhagen", SPU: "Split",
    DBV: "Dubrovnik", ZAG: "Zagreb", LCA: "Larnaca", PFO: "Paphos", AYT: "Antalya", DLM: "Dalaman",
    IST: "Istanbul", SAW: "Istanbul", KEF: "Reykjavik", DXB: "Dubai", LON: "London", LHR: "London",
    LGW: "London", STN: "London", LTN: "London", LCY: "London", EDI: "Edinburgh", MAN: "Manchester",
    AGP: "Malaga", ALC: "Alicante", BCN: "Barcelona", MAD: "Madrid", TFS: "Tenerife", TFN: "Tenerife",
    LIS: "Lisbon", FAO: "Faro", CDG: "Paris", ORY: "Paris", NCE: "Nice", ATH: "Athens", DUB: "Dublin", AMS: "Amsterdam"
  };
  function discoverCarsByName(name) {
    return name ? discoverCarsMatch(name) : null;
  }
  function discoverCarsFromPlace(p) {
    if (!p) return null;
    if (p.dest) return p.dest;
    if (p.type === "airport" && p.code) {
      var airport = DISCOVERCARS_DESTINATIONS.filter(function (d) { return d.code === p.code; })[0];
      if (airport) return airport;
    }
    var names = [p.name, p.cityName, p.mainAirport, DISCOVERCARS_BY_CODE[p.code], DISCOVERCARS_BY_CODE[p.cityCode]];
    for (var i = 0; i < names.length; i++) {
      var n = names[i];
      if (!n) continue;
      var hit = discoverCarsByName(n) || discoverCarsByName(String(n).replace(/ airport.*$/i, ""));
      if (hit) {
        if (p.type === "city" && hit.code) {
          var city = DISCOVERCARS_DESTINATIONS.filter(function (d) { return !d.code && kiwiNormalise(d.name) === kiwiNormalise(hit.name.replace(/ airport.*$/i, "")); })[0];
          if (city) return city;
        }
        return hit;
      }
    }
    return null;
  }
  function discoverCarsResolved(v) {
    var saved = travelValues;
    travelValues = v || travelValues;
    var typed = discoverCarsMatch(travelValues.pickup);
    var p = travelResolvedPlace("pickup");
    var mapped = discoverCarsFromPlace(p);
    travelValues = saved;
    return mapped || typed;
  }

  function discoverCarsUrl(v) {
    var match = discoverCarsResolved(v);
    return match ? match.url : "https://www.discovercars.com/?a_aid=Mintfind";
  }
  var TRAVEL_PLAIN_URLS = {
    discovercars: "https://www.discovercars.com/?a_aid=Mintfind",
    getrentacar: "https://getrentacar.com/",
    klook: "https://www.klook.com/en-GB/",
    kiwitaxi: "https://kiwitaxi.com/en",
    airhelp: "https://www.airhelp.com/en/"
  };
  function travelPartnerUrl(partner, v) {
    v = v || travelValues;
    if (partner === "kiwi") return kiwiDeepUrl(v);
    if (partner === "discovercars") return discoverCarsUrl(v);
    if (partner === "economybookings") return economybookingsUrl(v);
    if (partner === "tiqets") return tiqetsUrl(v);
    if (partner === "klook") return klookUrl(v);
    if (partner === "yesim") return yesimUrl(v);
    if (partner === "airalo") return airaloUrl(v);
    return TRAVEL_PLAIN_URLS[partner];
  }
  /* Travelpayouts tracking for MintFind's project.
     Kiwi.com uses its verified manual c111 link. Website only; Kiwi.com terms forbid use in the app.
     DiscoverCars uses its own direct affiliate code.
     Kiwi.com parameters follow the verified order, with trs last. */
  var TP_MARKER = "832656";
  var TP_TRS = "628065";
  var TP_PARTNERS = {
    economybookings: { p: "2018", campaign_id: "10" },
    getrentacar: { p: "5996", campaign_id: "222" },
    tiqets: { p: "2074", campaign_id: "89" },
    klook: { p: "4110", campaign_id: "137" },
    kiwitaxi: { p: "647", campaign_id: "1" },
    airhelp: { p: "9139", campaign_id: "120" },
    yesim: { p: "5998", campaign_id: "224" },
    airalo: { p: "8310", campaign_id: "541" }
  };
  function tpWrap(partner, url) {
    if (partner === "kiwi") {
      return "https://c111.travelpayouts.com/click?shmarker=" + TP_MARKER + "&promo_id=3791&source_type=customlink&type=click&custom_url=" + encodeURIComponent(url) + "&trs=" + TP_TRS;
    }
    var config = Object.prototype.hasOwnProperty.call(TP_PARTNERS, partner) ? TP_PARTNERS[partner] : null;
    if (partner !== "discovercars" && config && config.p && config.campaign_id) {
      return "https://tp.media/r?campaign_id=" + encodeURIComponent(config.campaign_id) +
        "&marker=" + TP_MARKER + "&p=" + encodeURIComponent(config.p) + "&trs=" + TP_TRS +
        "&u=" + encodeURIComponent(url);
    }
    return url;
  }
  function travelSearchHref(partner) {
    return tpWrap(partner, travelPartnerUrl(partner, travelValues));
  }

  function travelIcon(d) {
    var svg = document.createElementNS(SVG, "svg");
    svg.setAttribute("viewBox", "0 0 24 24"); svg.setAttribute("aria-hidden", "true"); svg.setAttribute("focusable", "false");
    svg.setAttribute("fill", "none"); svg.setAttribute("stroke", "currentColor"); svg.setAttribute("stroke-width", "1.7");
    svg.setAttribute("stroke-linecap", "round"); svg.setAttribute("stroke-linejoin", "round");
    var path = document.createElementNS(SVG, "path");
    path.setAttribute("d", d);
    svg.appendChild(path);
    return svg;
  }
  var travelFieldSeq = 0;
  var ICON_PIN = "M12 21s-6-5.2-6-10a6 6 0 0 1 12 0c0 4.8-6 10-6 10zM12 11.5a1.8 1.8 0 1 0 0-3.6 1.8 1.8 0 0 0 0 3.6z";
  var ICON_CAL = "M4 6h16v14H4zM4 10h16M8 3v4M16 3v4";
  var ICON_PLANE = "M3 13.5 21 8l-5.2 9.2-2.2-4.2-4.6 1.6 1.2-2.6z";
  var ICON_CAR = "M4 15v-3l2-5h12l2 5v3M4 15h16M7 15v2M17 15v2";
  var ICON_GLOBE = "M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9S14.5 18.4 12 21c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z";
  function ukDateText(iso) {
    var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(iso || ""));
    return m ? m[3] + "/" + m[2] + "/" + m[1] : "dd/mm/yyyy";
  }
  function travelField(label, icon, key, opts) {
    opts = opts || {};
    var id = "ts-field-" + (++travelFieldSeq);
    var isDate = opts.type === "date";
    var input = h("input", { class: "ts-input" + (isDate ? " ts-date-uk" : ""), id: id, type: opts.type || "text", autocomplete: "off",
      lang: isDate ? "en-GB" : null,
      value: travelValues[key] || null, placeholder: opts.placeholder || null, min: opts.min || null, list: opts.list || null });
    input.value = travelValues[key] || "";
    function save() { travelValues[key] = input.value; travelRefreshLinks(); if (key === "destination") refreshTourResults(); if (isDate) paintUkDate(); }
    input.addEventListener("input", save);
    input.addEventListener("change", save);
    var shown = null;
    function paintUkDate() {
      if (!shown) return;
      shown.textContent = ukDateText(input.value);
      if (String(input.value || "")) shown.removeAttribute("data-empty");
      else shown.setAttribute("data-empty", "true");
    }
    if (isDate) {
      shown = h("span", { class: "ts-date-shown", "aria-hidden": "true" });
      paintUkDate();
    }
    return h("div", { class: "ts-field" + (isDate ? " ts-field-date" : "") }, [
      h("label", { class: "ts-label", for: id }, [travelIcon(icon), h("span", { text: label })]),
      isDate ? h("div", { class: "ts-date-control" }, [input, shown]) : input
    ]);
  }
  function travelPair(a, b) { return h("div", { class: "ts-pair" }, [a, b]); }
  function travelAirportList() {
    return h("datalist", { id: "ts-airports" }, KIWI_PLACE_NAMES.map(function (n) { return h("option", { value: n }); }));
  }
  var travelChoiceOpen = {};
  /* Small "Search with" choice: radio pills, the first partner preselected. */
  function travelChoice(group, label) {
    var keys = TRAVEL_CHOICES[group];
    var row = h("div", { class: "ts-pills" + (keys.length === 3 ? " ts-pills-stack" : ""), role: "radiogroup", "aria-labelledby": "ts-choice-" + group });
    keys.forEach(function (key) {
      var on = travelPartnerChoice[group] === key;
      var b = h("button", { class: "ts-pill", type: "button", role: "radio", id: "ts-pick-" + key, "aria-checked": on ? "true" : "false",
        tabindex: on ? "0" : "-1", "data-choice": key }, [h("span", { text: TRAVEL_PARTNER_NAMES[key] })]);
      function pick() { travelPartnerChoice[group] = key; travelChoiceOpen[group] = false; redrawTravel(null, "ts-change-" + group); }
      b.addEventListener("click", pick);
      b.addEventListener("keydown", function (e) {
        var i = keys.indexOf(travelPartnerChoice[group]), next = null;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (i + 1) % keys.length;
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (i + keys.length - 1) % keys.length;
        if (next === null) return;
        e.preventDefault();
        travelPartnerChoice[group] = keys[next];
        redrawTravel(null, "ts-pick-" + keys[next]);
      });
      row.appendChild(b);
    });
    /* Compact picker: "Search with X" and a Change button. The partner pills stay in the page and open on Change. */
    var chosen = travelPartnerChoice[group];
    var open = !!travelChoiceOpen[group];
    row.hidden = !open;
    row.className += " ts-pills-compact";
    row.id = "ts-choice-list-" + group;
    var change = h("button", { class: "ts-change", type: "button", id: "ts-change-" + group,
      "aria-expanded": open ? "true" : "false", "aria-controls": row.id,
      "aria-label": "Change who you search with. Currently " + TRAVEL_PARTNER_NAMES[chosen] }, ["Change"]);
    change.addEventListener("click", function () {
      travelChoiceOpen[group] = !open;
      redrawTravel(null, travelChoiceOpen[group] ? "ts-pick-" + chosen : "ts-change-" + group);
    });
    return h("div", { class: "ts-choice" }, [
      h("div", { class: "ts-choice-head" }, [
        h("p", { class: "ts-choice-label", id: "ts-choice-" + group }, [
          label + " ", h("strong", { text: TRAVEL_PARTNER_NAMES[chosen] })
        ]),
        change
      ]),
      row,
      group === "esims" ? airaloHint : null
    ]);
  }
  function travelExtrasChoice() {
    var row = h("div", { class: "ts-pills ts-pills-extras", role: "radiogroup", "aria-label": "Travel extras" });
    TRAVEL_EXTRAS.forEach(function (x) {
      var on = travelExtra === x[0];
      var b = h("button", { class: "ts-pill", type: "button", role: "radio", id: "ts-extra-" + x[0], "aria-checked": on ? "true" : "false", tabindex: on ? "0" : "-1" }, [h("span", { text: x[1] })]);
      b.addEventListener("click", function () { travelExtra = x[0]; redrawTravel(null, "ts-extra-" + x[0]); });
      b.addEventListener("keydown", function (e) {
        var keys = TRAVEL_EXTRAS.map(function (y) { return y[0]; }), i = keys.indexOf(travelExtra), next = null;
        if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (i + 1) % keys.length;
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (i + keys.length - 1) % keys.length;
        if (next === null) return;
        e.preventDefault();
        travelExtra = keys[next];
        redrawTravel(null, "ts-extra-" + keys[next]);
      });
      row.appendChild(b);
    });
    return row;
  }
  /* The one gold Search link for the chosen partner, with its Ad label when there is no "Search with" choice. */
  function travelSearchLink(partner, opts) {
    opts = opts || {};
    var name = TRAVEL_PARTNER_NAMES[partner];
    var text = opts.text || ("Search on " + name);
    return h("a", { class: "ts-search", href: travelSearchHref(partner), "data-partner": partner, target: "_blank", rel: "sponsored noopener" }, [
      h("span", { class: "ts-search-text", text: text }),
      opts.ad === false ? null : h("span", { class: "ts-ad ts-ad-on-gold", text: "Ad" }),
      h("span", { class: "visually-hidden", text: " (opens in a new tab)" })
    ]);
  }
  /* Describe only what the current partner URL carries through. */
  function travelHelperText(partner, v) {
    var name = TRAVEL_PARTNER_NAMES[partner];
    var plain = "Opens " + name + ". Search there.";
    if (partner === "discovercars") {
      var match = discoverCarsResolved(v);
      return match ? "Opens DiscoverCars car hire for " + match.name + ". Choose your dates there." : plain;
    }
    if (partner === "economybookings") {
      var place = String(v.pickup || "").trim();
      if (!place) return plain;
      if (/^[A-Za-z]{3}$/.test(place)) place = place.toUpperCase();
      return "Opens Economybookings car hire for " + place + ". Choose your dates there.";
    }
    if (partner === "tiqets" || partner === "klook") {
      var destination = String(v.destination || "").trim();
      return destination ? "Opens " + name + " search results for " + destination + "." : plain;
    }
    if (partner === "yesim" || partner === "airalo") {
      var slug = countrySlug(v.country);
      if (!slug) return plain;
      var country = slug.replace(/-/g, " ").replace(/\b[a-z]/g, function (c) { return c.toUpperCase(); }).replace(/ And /g, " and ");
      return "Opens " + name + "'s eSIMs for " + country + ".";
    }
    if (partner === "kiwi") {
      var savedValues = travelValues;
      travelValues = v || travelValues;
      var from = kiwiResolvedCode("from"), to = kiwiResolvedCode("to");
      travelValues = savedValues;
      if (!from || !to) return "Opens Kiwi.com without your search details. Search there.";
      var dep = travelDate(v.out), ret = travelDate(v.back);
      var places = to === "anywhere" ? "departure place" : "airports";
      var text;
      if (dep && ret && ret >= dep) text = "Opens Kiwi.com with your " + places + " and dates filled in";
      else if (dep) text = "Opens Kiwi.com with your " + places + " and departure date filled in";
      else text = "Opens Kiwi.com with your " + places + " filled in";
      if (to === "anywhere") text += ", showing flights to anywhere";
      text += ".";
      if (!dep) text += " Check the dates there.";
      else if (!ret || ret < dep) text += " Shows one-way flights.";
      return text;
    }
    return plain;
  }
  function travelRefreshLinks() {
    if (!travelEl || !travelEl.querySelectorAll) return;
    Array.prototype.forEach.call(travelEl.querySelectorAll("a.ts-search[data-partner]"), function (a) {
      a.setAttribute("href", travelSearchHref(a.getAttribute("data-partner")));
    });
    Array.prototype.forEach.call(travelEl.querySelectorAll(".ts-hint[data-helper]"), function (el) {
      el.textContent = travelHelperText(el.getAttribute("data-helper"), travelValues);
    });
    if (airaloCurrent && travelTab === "extras" && travelExtra === "esims") airaloCurrent();
  }
  function travelHint(partner) {
    return h("p", { class: "ts-hint", "data-helper": partner, text: travelHelperText(partner, travelValues) });
  }
  function travelFlightField(label, icon, key, placeholder, sharedUpdate) {
    var field = travelField(label, icon, key, { placeholder: placeholder });
    var input = field.children[1];
    input.setAttribute("aria-describedby", "ts-flight-note");
    travelPlaceCombo(field, key, { kind: "flight", onChange: function () { sharedUpdate(); } });
    input.addEventListener("change", function () { sharedUpdate(); });
    return field;
  }

  /* Keep inline suggestions in place until an outside click or tap has finished.
     Closing them on blur moves the control under the pointer and loses the click. */
  var travelPointerUntil = 0;
  var travelDeferredClose = [];
  var travelFlushClosed = function () {};
  var travelDeferClose = function (fn) {
    fn();
  };
  if (typeof document !== "undefined" && document.addEventListener && typeof window !== "undefined" && window.addEventListener) {
    var travelCloseTimer = null;
    travelFlushClosed = function () {
      if (travelCloseTimer) { clearTimeout(travelCloseTimer); travelCloseTimer = null; }
      travelPointerUntil = 0;
      var pending = travelDeferredClose;
      travelDeferredClose = [];
      pending.forEach(function (fn) { fn(); });
    };
    var travelScheduleClose = function (ms) {
      if (travelCloseTimer) clearTimeout(travelCloseTimer);
      travelCloseTimer = setTimeout(travelFlushClosed, ms);
    };
    travelDeferClose = function (fn) {
      if (travelPointerUntil > Date.now()) {
        travelDeferredClose.push(fn);
        if (!travelCloseTimer) travelScheduleClose(1500);
      } else fn();
    };
    var travelPointerStart = function () {
      travelPointerUntil = Date.now() + 1500;
    };
    document.addEventListener("pointerdown", travelPointerStart, true);
    document.addEventListener("mousedown", travelPointerStart, true);
    document.addEventListener("pointerup", function () {
      if (travelPointerUntil) travelPointerUntil = Date.now() + 1500;
    }, true);
    window.addEventListener("click", function () {
      travelPointerUntil = 0;
      if (travelDeferredClose.length) travelScheduleClose(0);
    }, true);
    document.addEventListener("pointercancel", function () {
      travelPointerUntil = 0;
      if (travelDeferredClose.length) travelScheduleClose(0);
    }, true);
    document.addEventListener("keydown", function () {
      travelPointerUntil = 0;
      if (travelDeferredClose.length) travelFlushClosed();
    }, true);
  }

  function tourCitiesOnly(results) {
    var seen = Object.create(null), out = [];
    (results || []).forEach(function (p) {
      if (!p || p.type === "airport") return;
      var key = kiwiNormalise(p.name);
      if (!key || seen[key]) return;
      seen[key] = true;
      out.push(p);
    });
    return out;
  }
  function travelPlaceCombo(field, key, opts) {
    opts = opts || {};
    var input = field.children[1];
    if (input.removeAttribute) input.removeAttribute("list");
    var combo = h("div", { class: "ts-combo" });
    var listId = "ts-suggest-" + key;
    var list = h("div", { class: "ts-suggestions", id: listId, role: "listbox", "aria-label": "Suggested places" });
    var count = h("span", { class: "visually-hidden", role: "status", "aria-live": "polite" });
    var current = [], active = -1, timer = null, ctrl = null, seq = 0, opened = false;
    input.setAttribute("role", "combobox");
    input.setAttribute("aria-autocomplete", "list");
    input.setAttribute("aria-controls", listId);
    input.setAttribute("aria-expanded", "false");
    input.setAttribute("autocomplete", "off");
    input.setAttribute("autocorrect", "off");
    input.setAttribute("autocapitalize", "none");
    input.setAttribute("spellcheck", "false");
    field.replaceChild(combo, input);
    combo.appendChild(input);
    combo.appendChild(list);
    field.appendChild(count);

    function close() {
      opened = false;
      list.hidden = true;
      active = -1;
      input.setAttribute("aria-expanded", "false");
      input.removeAttribute("aria-activedescendant");
    }
    function activate(index) {
      active = index;
      Array.prototype.forEach.call(list.children, function (option, i) {
        option.setAttribute("aria-selected", i === active ? "true" : "false");
      });
      if (active >= 0) input.setAttribute("aria-activedescendant", listId + "-" + active);
    }
    function render(results) {
      current = results.slice(0, 6);
      list.textContent = "";
      active = -1;
      input.removeAttribute("aria-activedescendant");
      current.forEach(function (p, i) {
        var detail = placeDetail(p);
        var option = h("div", { class: "ts-suggestion", id: listId + "-" + i, role: "option", "aria-selected": "false" }, [
          h("span", { class: "ts-suggestion-name", text: p.name + (detail ? ", " + detail : "") }),
          h("span", { class: "ts-suggestion-detail", text: opts.kind === "tour" ? "" : (p.code || "") })
        ]);
        option.addEventListener("mousedown", function (e) { if (e.preventDefault) e.preventDefault(); });
        option.addEventListener("click", function () { choose(p); });
        list.appendChild(option);
      });
      var show = opened && current.length > 0;
      list.hidden = !show;
      input.setAttribute("aria-expanded", show ? "true" : "false");
      count.textContent = current.length ? current.length + (current.length === 1 ? " suggestion available." : " suggestions available.") : "";
    }
    function choose(p) {
      input.value = placeLabel(p);
      travelValues[key] = input.value;
      travelPicked[key] = { text: kiwiNormalise(input.value), place: p };
      close();
      travelRefreshLinks();
      if (key === "destination") refreshTourResults();
      if (opts.onChange) opts.onChange();
      if (input.focus) input.focus({ preventScroll: true });
    }
    function applyResults(term, res) {
      var text = kiwiNormalise(term);
      if (kiwiNormalise(input.value) !== text) return;
      var results = res.ok ? res.results : [];
      if (!results.length) results = opts.kind === "car" ? builtinCarPlaces(term) : builtinFlightPlaces(term, !res.ok || !res.results.length);
      if (opts.kind === "tour" && !res.ok) results = builtinFlightPlaces(term, true);
      if (opts.kind === "tour") {
        results = tourCitiesOnly(results);
        if (!results.length) results = tourCitiesOnly(builtinFlightPlaces(term, true));
      }
      travelAuto[key] = { text: text, ok: res.ok, results: res.results, place: results[0] || null };
      if (opened) render(results);
      travelRefreshLinks();
      if (opts.onChange) opts.onChange();
    }
    function lookup(immediate) {
      var term = String(input.value || "").trim();
      if (timer) { clearTimeout(timer); timer = null; }
      if (ctrl && ctrl.abort) ctrl.abort();
      ctrl = null;
      var my = ++seq;
      if (term.length < 2) {
        if (opened) render(opts.kind === "car" && !term ? builtinCarPlaces("") : []);
        return;
      }
      function run() {
        timer = null;
        if (typeof AbortController === "function") ctrl = new AbortController();
        var pending = placesFetchWithComma(term, ctrl, opts.kind);
        if (pending && typeof pending.then === "function") {
          pending.then(function (res) {
            if (my !== seq) return;
            applyResults(term, res);
          });
        } else if (my === seq) applyResults(term, pending);
      }
      if (typeof setTimeout !== "function" || typeof fetch !== "function") run();
      else timer = setTimeout(run, immediate ? 0 : PLACES_DEBOUNCE);
    }
    input.addEventListener("input", function () {
      var pick = travelPicked[key];
      if (pick && pick.text !== kiwiNormalise(input.value)) travelPicked[key] = null;
      opened = true;
      lookup(false);
      if (opts.onChange) opts.onChange();
    });
    var travelBlurVersion = 0;
    var deferFieldClose = function () {
      var version = ++travelBlurVersion;
      travelDeferClose(function () {
        if (version === travelBlurVersion) close();
      });
    };
    list.travelDeferClose = deferFieldClose;
    input.addEventListener("focus", function () {
      travelBlurVersion++;
      if (document.querySelectorAll) {
        Array.prototype.forEach.call(document.querySelectorAll(".ts-suggestions"), function (other) {
          if (other !== list && !other.hidden) {
            if (travelPointerUntil > Date.now() && other.travelDeferClose) {
              other.travelDeferClose();
              return;
            }
            other.hidden = true;
            var owner = other.parentNode && other.parentNode.querySelector ? other.parentNode.querySelector("[role=combobox]") : null;
            if (owner) { owner.setAttribute("aria-expanded", "false"); owner.removeAttribute("aria-activedescendant"); }
          }
        });
      }
      opened = true;
      if (String(input.value || "").trim().length >= 2) lookup(true);
      else if (opts.kind === "car") render(builtinCarPlaces(""));
    });
    input.addEventListener("keydown", function (e) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        if (e.preventDefault) e.preventDefault();
        if (list.hidden) { opened = true; render(current); }
        if (!current.length || list.hidden) return;
        if (e.key === "ArrowDown") activate((active + 1) % current.length);
        else activate(active <= 0 ? current.length - 1 : active - 1);
      } else if (e.key === "Enter") {
        if (!list.hidden && active >= 0) {
          if (e.preventDefault) e.preventDefault();
          choose(current[active]);
        } else close();
      } else if (e.key === "Escape") {
        close();
      }
    });
    field.addEventListener("focusout", function (e) {
      if (!e.relatedTarget || !field.contains(e.relatedTarget)) deferFieldClose();
    });
    list.hidden = true;
    return field;
  }

  /* Before opening a partner, resolve any typed place that has not been picked or looked up yet. */
  function travelResolvePending(partner) {
    var keys = [];
    if (partner === "kiwi") keys = ["from", "to"];
    else if (partner === "discovercars" || partner === "economybookings") keys = ["pickup"];
    else if (partner === "tiqets" || partner === "klook") keys = ["destination"];
    var jobs = keys.filter(function (key) {
      var v = String(travelValues[key] || "").trim();
      if (v.length < 2) return false;
      if (travelResolvedPlace(key)) return false;
      return !travelAutoState(key);
    }).map(function (key) {
      var term = String(travelValues[key] || "").trim();
      return placesFetchWithComma(term, typeof AbortController === "function" ? new AbortController() : null, key === "pickup" ? "car" : "flight").then(function (res) {
        var kind = key === "pickup" ? "car" : "flight";
        var results = res.ok ? res.results : [];
        if (!results.length) results = kind === "car" ? builtinCarPlaces(term) : builtinFlightPlaces(term, true);
        if (kiwiNormalise(travelValues[key]) === kiwiNormalise(term) && !travelResolvedPlace(key)) {
          travelAuto[key] = { text: kiwiNormalise(term), ok: res.ok, results: res.results, place: results[0] || null };
        }
      });
    });
    return Promise.all(jobs);
  }

  function travelDiscoverCarsField() {
    var field = travelField("Pick-up location", ICON_PIN, "pickup", { placeholder: "City, island or airport" });
    var note = h("p", { class: "ts-note", id: "ts-note-discovercars", role: "status", "aria-live": "polite" });
    var input = field.children[1];
    input.setAttribute("aria-describedby", "ts-note-discovercars");
    function updateNote() {
      var v = String(travelValues.pickup || "").trim();
      var auto = travelAutoState("pickup");
      var show = !!v && !discoverCarsResolved(travelValues) && !!auto;
      if (show && !auto.ok && builtinCarPlaces(v).length) show = false;
      note.textContent = show ? "We couldn't match that place, so this will open DiscoverCars for you to choose it." : "";
      note.hidden = !show;
    }
    travelPlaceCombo(field, "pickup", { kind: "car", onChange: updateNote });
    field.appendChild(note);
    updateNote();
    return field;
  }

  function travelModeSwitch(enabled) {
    var row = h("div", { class: "ts-modes", role: "radiogroup", "aria-label": "What would you like to book?" });
    enabled.forEach(function (mode) {
      var on = travelMode === mode;
      var b = h("button", { class: "ts-mode", type: "button", role: "radio", id: "ts-mode-" + mode,
        "data-mode": mode, "aria-checked": on ? "true" : "false", tabindex: on ? "0" : "-1", text: TRAVEL_MODE_NAMES[mode] });
      b.addEventListener("click", function () {
        if (travelEnabledModes().indexOf(mode) === -1) return;
        travelMode = mode;
        redrawTravel(null, "ts-mode-" + mode);
      });
      b.addEventListener("keydown", function (e) {
        var next = null, i = enabled.indexOf(mode);
        if (e.key === "ArrowRight" || e.key === "ArrowDown") next = (i + 1) % enabled.length;
        else if (e.key === "ArrowLeft" || e.key === "ArrowUp") next = (i - 1 + enabled.length) % enabled.length;
        if (next === null) return;
        e.preventDefault();
        travelMode = enabled[next];
        redrawTravel(null, "ts-mode-" + travelMode);
      });
      row.appendChild(b);
    });
    return row;
  }
  function travelGuestsField(mode) {
    var count = h("span", { class: "ts-guests-count", role: "status", "aria-live": "polite", "aria-atomic": "true" });
    var minus = h("button", { class: "ts-step", type: "button", id: "ts-guests-minus", "aria-label": "Remove one adult", text: "−" });
    var plus = h("button", { class: "ts-step", type: "button", id: "ts-guests-plus", "aria-label": "Add one adult", text: "+" });
    function update() {
      var n = travelGuests[mode];
      count.textContent = n + (n === 1 ? " adult" : " adults");
      minus.setAttribute("aria-disabled", n <= 1 ? "true" : "false");
      plus.setAttribute("aria-disabled", n >= 9 ? "true" : "false");
    }
    minus.addEventListener("click", function () { if (travelGuests[mode] > 1) { travelGuests[mode]--; update(); } });
    plus.addEventListener("click", function () { if (travelGuests[mode] < 9) { travelGuests[mode]++; update(); } });
    update();
    return h("div", { class: "ts-guests", role: "group", "aria-labelledby": "ts-guests-label", "data-guests": mode }, [
      h("span", { class: "ts-label", id: "ts-guests-label", text: "Guests" }),
      h("div", { class: "ts-stepper" }, [minus, count, plus])
    ]);
  }

  /* Approved MintFind picks. Only the selected partner's tip is shown. */
  var TRAVEL_PICKS = {
    "kiwi": "Start with Kiwi.com if your journey involves several airlines or you're not finding a convenient route. Some trips combine separate tickets, so check whether you'll need to collect and recheck your luggage between flights.",
    "discovercars": "Choose DiscoverCars if you want the option to add cover for the excess you'd pay if the car is damaged. Its Full Coverage is optional and reimburses eligible costs after you've paid the rental company, so you'll still need to leave a deposit.",
    "economybookings": "Try Economybookings if you'd like to compare local car hire companies with their customer ratings and rental conditions. Some cars let you pay part of the cost when you book and the rest at pick-up.",
    "getrentacar": "Look at GetRentacar if you're happy to hire from a local vehicle owner as well as a rental company. It also lists motorcycles, so it's worth checking if you're considering two wheels.",
    "tiqets": "Start with Tiqets if you mainly need tickets for museums and attractions. It focuses on these visits and offers mobile tickets, including last-minute bookings.",
    "klook": "Try Klook if you want to book local transport as well as things to do. It also sells train and bus tickets, including airport trains and buses.",
    "kiwitaxi": "Pre-book with Kiwitaxi if you'd rather have a driver waiting when you land. Your private driver meets you holding a sign with your name.",
    "airhelp": "Consider AirHelp if your flight has been delayed or cancelled and you don't want to handle the compensation claim yourself. It only takes a fee if it wins your claim, and that fee comes out of your compensation.",
    "yesim": "Consider Yesim if you expect to use a lot of mobile data and want an unlimited plan. Unlimited plans are available for many destinations, but check the speed and fair-use conditions of the plan you choose.",
    "airalo": "Start with Airalo if you want to choose a set amount of data for one country or for a trip across several countries. It offers local, regional and global eSIM plans."
  };
  function travelPick(partner) {
    if (!partner || !Object.prototype.hasOwnProperty.call(TRAVEL_PICKS, partner)) return null;
    return h("p", { class: "ts-pick-tip", "data-mintfind-pick": partner, id: "ts-pick-tip" }, [
      h("strong", { text: "MintFind pick: " }), TRAVEL_PICKS[partner]
    ]);
  }

  /* Dated snapshot of Airalo's public GBP feed. Plans: [data, days, pence, package path, calls]. */
  var airaloPromise = null;
  var airaloCurrent = null;
  function airaloFresh(data) {
    if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data.checked || "")) return false;
    var date = Date.parse(data.checked + "T00:00:00Z");
    if (!isFinite(date) || new Date(date).toISOString().slice(0, 10) !== data.checked) return false;
    var parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    var get = function (t) { return parts.filter(function (p) { return p.type === t; })[0].value; };
    var today = Date.parse(get("year") + "-" + get("month") + "-" + get("day") + "T00:00:00Z");
    var age = (today - date) / 86400000;
    return age >= 0 && age <= 3;
  }
  function airaloRead(url, options, cached) {
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var opts = Object.assign({ credentials: "omit" }, options || {});
    if (ctrl) opts.signal = ctrl.signal;
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () {
        if (ctrl) ctrl.abort();
        reject(new Error("Prices unavailable"));
      }, cached ? 3000 : 8000);
      Promise.resolve().then(function () { return fetch(url, opts); }).then(function (r) {
        if (!r.ok) throw new Error("Prices unavailable");
        return r.json();
      }).then(function (body) {
        var data = cached ? (Array.isArray(body) && body[0] ? body[0].data : null) : body;
        if (!data || data.currency !== "GBP" || !data.countries || typeof data.countries !== "object" ||
            Array.isArray(data.countries) || !airaloFresh(data)) throw new Error("Prices unavailable");
        clearTimeout(timer);
        resolve(data);
      }).catch(function (err) { clearTimeout(timer); reject(err); });
    });
  }
  var airaloLoaded = null;
  function loadAiralo() {
    if (airaloLoaded && !airaloFresh(airaloLoaded)) {
      airaloLoaded = null;
      airaloPromise = null;
    }
    if (typeof fetch !== "function") return Promise.reject(new Error("Prices unavailable"));
    if (!airaloPromise) {
      var cfg = typeof window !== "undefined" && window && window.MINTFIND_CONFIG;
      var cached = Promise.reject(new Error("Cache not configured"));
      cached.catch(function () {});
      if (cfg && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
        var headers = { apikey: cfg.SUPABASE_ANON_KEY, Accept: "application/json" };
        if (String(cfg.SUPABASE_ANON_KEY).indexOf("sb_publishable_") !== 0) headers.Authorization = "Bearer " + cfg.SUPABASE_ANON_KEY;
        cached = airaloRead(String(cfg.SUPABASE_URL).replace(/\/+$/, "") + "/rest/v1/airalo_prices?id=eq.1&select=data",
          { headers: headers }, true);
      }
      var pending = cached.catch(function () {
        return airaloRead("/assets/airalo-esim.json?v=20270102c", {}, false);
      });
      airaloPromise = pending;
      pending.then(function (data) { if (airaloPromise === pending) airaloLoaded = data; }, function () {});
      pending.catch(function () { if (airaloPromise === pending) airaloPromise = null; });
    }
    return airaloPromise;
  }
  function airaloCountry(data, value) {
    var slug = countrySlug(value);
    if (!slug) return null;
    var keys = Object.keys(data.countries);
    for (var i = 0; i < keys.length; i++) {
      if (countrySlug(data.countries[keys[i]].name) === slug) return keys[i];
    }
    for (var j = 0; j < keys.length; j++) {
      if (countrySlug(keys[j]) === slug) return keys[j];
    }
    return null;
  }
  function airaloDate(value) {
    var p = value.split("-");
    var months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    return Number(p[2]) + " " + months[Number(p[1]) - 1] + " " + p[0];
  }
  function airaloName(name) { return name.replace(/\bAnd\b/g, "and"); }
  var airaloHint = null;
  var airaloExpiryTimer = null;
  function airaloExpiryCheck() {
    if (airaloCurrent) airaloCurrent();
  }
  function airaloPrices(field) {
    var input = field.children[1];
    var list = h("datalist", { id: "ts-airalo-countries" });
    input.setAttribute("list", "ts-airalo-countries");
    input.setAttribute("placeholder", "Type or choose a country");
    field.appendChild(list);
    var showPrices = travelPartnerChoice.esims === "airalo";
    var box = h("section", { class: "ts-esim", "aria-live": "polite", "aria-label": "Airalo plan prices", hidden: true });
    var hint = h("p", { class: "ts-esim-note ts-esim-availability", hidden: true });
    airaloHint = hint;
    var previous = null;
    function visible(el, on) {
      el.hidden = !on;
      if (on) el.removeAttribute("hidden"); else el.setAttribute("hidden", "");
    }
    function clearPrices() {
      box.textContent = "";
      hint.textContent = "";
      visible(box, false);
      visible(hint, false);
    }
    function populate(data) {
      if (!list.children.length) {
        Object.keys(data.countries).map(function (k) { return airaloName(data.countries[k].name); })
          .sort(function (a, b) { return a.localeCompare(b, "en-GB"); })
          .forEach(function (name) { list.appendChild(h("option", { value: name })); });
      }
    }
    function update() {
      var value = String(travelValues.country || "").trim();
      if (!value) {
        previous = "";
        clearPrices();
        return;
      }
      if (previous === value) {
        if (box.getAttribute("data-checked") && !airaloFresh({ checked: box.getAttribute("data-checked") })) {
          clearPrices();
          box.removeAttribute("data-checked");
          previous = null;
          update();
        }
        return;
      }
      previous = value;
      clearPrices();
      box.removeAttribute("data-checked");
      loadAiralo().then(function (data) {
        if (previous !== value) return;
        populate(data);
        clearPrices();
        if (!airaloFresh(data)) {
          previous = null;
          return;
        }
        var key = airaloCountry(data, value);
        if (!key) return;
        var country = data.countries[key];
        var plans = (country.plans || []).filter(function (p) {
          return Array.isArray(p) && typeof p[0] === "string" && p[1] > 0 && Number.isInteger(p[2]) && p[2] > 0 && /^[A-Za-z0-9._+-]+$/.test(p[3]);
        }).slice().sort(function (a, b) { return a[2] - b[2]; }).slice(0, 3);
        if (!plans.length) return;
        box.setAttribute("data-checked", data.checked);
        hint.textContent = showPrices ? "Airalo shows plans and prices for " + airaloName(country.name) + "." :
          "Choose Airalo to see its plans and prices for " + airaloName(country.name) + ".";
        visible(hint, true);
        if (!showPrices) return;
        box.appendChild(h("h3", { class: "ts-subheading", text: "Airalo plans for " + airaloName(country.name) }));
        var ul = h("ul", { class: "ts-esim-list" });
        plans.forEach(function (p) {
          var url = "https://www.airalo.com/" + key + "-esim/" + p[3] + "?currency=GBP";
          ul.appendChild(h("li", {}, [
            h("a", { class: "ts-esim-plan", href: tpWrap("airalo", url), target: "_blank", rel: "sponsored noopener" }, [
              h("span", { class: "ts-esim-info" }, [
                h("strong", { text: p[0] === "Unlimited" ? "Unlimited data" : p[0] }),
                h("span", { class: "ts-esim-days", text: p[1] + (p[1] === 1 ? " day" : " days") + (p[4] ? " · data, calls and texts" : "") })
              ]),
              h("span", { class: "ts-esim-buy" }, [
                h("strong", { class: "ts-esim-price", text: "£" + (p[2] / 100).toFixed(2) }),
                h("span", { class: "ts-ad", text: "Ad" })
              ]),
              h("span", { class: "visually-hidden", text: " View on Airalo (opens in a new tab)" })
            ])
          ]));
        });
        box.appendChild(ul);
        box.appendChild(h("p", { class: "ts-esim-note" }, ["Prices from Airalo, checked ", h("time", { datetime: data.checked, text: airaloDate(data.checked) })]));
        box.appendChild(h("p", { class: "ts-esim-note", text: "Check your phone supports eSIM and is unlocked. Prices may change before you buy." }));
        visible(box, true);
      }).catch(function () {
        if (previous !== value) return;
        clearPrices();
      });
    }
    airaloCurrent = update;
    if (!airaloExpiryTimer && typeof window !== "undefined" && window && typeof window.setInterval === "function") {
      airaloExpiryTimer = window.setInterval(airaloExpiryCheck, 60000);
      if (window.addEventListener) window.addEventListener("pageshow", airaloExpiryCheck);
      if (typeof document !== "undefined" && document.addEventListener) {
        document.addEventListener("visibilitychange", function () { if (!document.hidden) airaloExpiryCheck(); });
      }
    }
    if (typeof fetch === "function") loadAiralo().then(populate, function () {});
    update();
    return box;
  }

  function travelDeals() {
    var now = new Date();
    var today;
    try {
      var parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(now);
      var get = function (t) { return parts.filter(function (p) { return p.type === t; })[0].value; };
      today = get("year") + "-" + get("month") + "-" + get("day");
    } catch (e) {
      today = now.getFullYear() + "-" + String(now.getMonth() + 1).padStart(2, "0") + "-" + String(now.getDate()).padStart(2, "0");
    }
    var offers = [
      { name: "Yesim", text: "25% off a student's first eSIM purchase, through Student Beans.", url: "https://yesim.app/student-discount/", action: "Visit Yesim's student discount page" },
      { name: "Klook", text: "18% off tours and activities, excluding Japan, for verified students, through Student Beans, until 31 May 2027.", url: "https://www.studentbeans.com/student-discount/uk/klook", action: "View the Klook offer on Student Beans", until: "2027-05-31" }
    ].filter(function (o) { return !o.until || today <= o.until; });
    if (!offers.length) return null;
    return h("section", { class: "ts ts-deals", id: "travel-deals", "aria-labelledby": "travel-deals-heading" }, [
      h("h2", { class: "ts-heading", id: "travel-deals-heading", text: "Travel deals for students" }),
      h("ul", { class: "ts-deals-list" }, offers.map(function (o) {
        return h("li", { class: "ts-deal" }, [
          h("div", { class: "ts-deal-head" }, [
            h("h3", { class: "ts-subheading", text: o.name }),
            h("span", { class: "ts-ad", text: "Ad" })
          ]),
          h("p", { text: o.text }),
          h("p", { class: "ts-deal-how", text: "Get the code through Student Beans." }),
          h("a", { class: "ts-deal-link", href: o.url, target: "_blank", rel: "sponsored noopener" }, [
            o.action, h("span", { class: "visually-hidden", text: " (opens in a new tab)" })
          ])
        ]);
      }))
    ]);
  }


  /* Tiqets city IDs from Travelpayouts' "Tiqets product and venue IDs" sheet, Cities tab.
     The widget's locale parameter is this city ID (data-city-id). Duplicate names are omitted. */
  var TIQETS_CITY_IDS = {
    "aarhus": "65338",
    "abu dhabi": "60013",
    "akureyri": "71389",
    "albufeira": "76558",
    "alicante": "66088",
    "alphen aan den rijn": "75064",
    "amboise": "97582",
    "amneville": "97579",
    "amsterdam": "75061",
    "angers": "67158",
    "antalya": "78987",
    "antigua guatemala": "68016",
    "antwerp": "60863",
    "aosta": "72022",
    "apeldoorn": "75059",
    "arequipa": "75334",
    "arnhem": "75058",
    "astorga": "95315",
    "athens": "99239",
    "atlanta": "79980",
    "auburn hills": "80986",
    "avignon": "184100",
    "ayutthaya": "78545",
    "bakewell": "186855",
    "balchik": "85333",
    "baltimore": "80176",
    "banff": "87579",
    "bangkok": "78586",
    "barcelona": "66342",
    "bari": "210005",
    "bariloche": "60331",
    "bath": "67623",
    "belfast": "67614",
    "benalmadena": "66061",
    "benidorm": "66059",
    "bergamo": "71991",
    "berlin": "65144",
    "bethlehem": "76477",
    "bilbao": "66335",
    "birmingham": "67597",
    "blackpool": "67591",
    "blankenberge": "60852",
    "bodrum": "78967",
    "bogota": "81",
    "bologna": "71986",
    "bordeaux": "67101",
    "boston": "80874",
    "boulogne sur mer": "67098",
    "bournemouth": "67582",
    "braga": "76598",
    "brampton": "98490",
    "bran": "115866",
    "brasov": "260938",
    "brescia": "71978",
    "brighton": "67570",
    "bruges": "60844",
    "brussels": "60843",
    "bucharest": "76753",
    "budapest": "68199",
    "buenos aires": "60189",
    "burgas": "60950",
    "caen": "67081",
    "cagliari": "71473",
    "cairns": "60466",
    "calgary": "62338",
    "canakkale": "183",
    "cancun": "24",
    "capri": "105984",
    "carcassonne": "67073",
    "cardiff": "67545",
    "caserta": "105064",
    "castel di lama": "106390",
    "catania": "71461",
    "cesky krumlov": "90598",
    "chamonix mont blanc": "97278",
    "champs sur marne": "67054",
    "chantilly": "97268",
    "charleston": "80045",
    "charlotte": "80353",
    "chaumont sur loire": "182857",
    "cherbourg en cotentin": "67038",
    "chicago": "80816",
    "chichen itza": "74049",
    "chinon": "97220",
    "clermont": "79784",
    "cluny": "182711",
    "coevorden": "111536",
    "coimbra": "76595",
    "cologne": "64765",
    "como": "71894",
    "constanta": "260939",
    "copenhagen": "113",
    "cordoba": "27",
    "cork": "1841",
    "cozumel": "370",
    "cusco": "75323",
    "dachau": "65070",
    "dallas": "80608",
    "de panne": "85055",
    "delft": "75020",
    "delhi": "70505",
    "denpasar": "68506",
    "derinkuyu": "120725",
    "derry": "199867",
    "dorgali": "105708",
    "dortmund": "65045",
    "dresden": "65042",
    "dubai": "60005",
    "dublin": "68616",
    "durham": "126",
    "dusseldorf": "65037",
    "edinburgh": "21",
    "eindhoven": "75003",
    "eisenstadt": "83806",
    "el calafate": "83553",
    "emmen": "74999",
    "enkhuizen": "74998",
    "essen": "64998",
    "fairbanks": "82344",
    "fatima": "114807",
    "ferney voltaire": "97034",
    "figueres": "66292",
    "florence": "71854",
    "flores": "67993",
    "flu ir": "261005",
    "fort lauderdale": "79817",
    "frankfurt": "64980",
    "funchal": "76533",
    "genk": "60815",
    "genoa": "71831",
    "ghent": "60814",
    "girona": "66285",
    "giverny": "276",
    "glasgow": "5",
    "goreme": "120668",
    "gothenburg": "78108",
    "granada": "66003",
    "graz": "60360",
    "grindavik": "203923",
    "grosseto": "71818",
    "guadalajara": "74270",
    "guatemala city": "68006",
    "gurgaon": "70285",
    "ha loch": "64872",
    "haarlem": "74982",
    "haines": "258507",
    "hamburg": "64886",
    "harderwijk": "74980",
    "hasselt": "60807",
    "healy": "258629",
    "helsinki": "66544",
    "hofn": "203903",
    "hong kong": "34",
    "honolulu": "82342",
    "houston": "80638",
    "huelva": "65996",
    "husafell": "260972",
    "husavik": "203902",
    "innsbruck": "60358",
    "interlaken": "88270",
    "inverness": "29",
    "istanbul": "79079",
    "izmir": "1343",
    "jasper": "322",
    "jerusalem": "68627",
    "kaatsheuvel": "952",
    "kahului": "82330",
    "kansas city": "80090",
    "katoomba": "60435",
    "kauai island": "1246",
    "kayenta": "125517",
    "kearny": "81190",
    "key west": "79844",
    "kiel": "64775",
    "kissimmee": "79846",
    "klaipeda": "73367",
    "ko samui": "78483",
    "koflach": "83755",
    "krakow": "46",
    "kuala lumpur": "74416",
    "kusadas": "78863",
    "kutna hora": "64187",
    "kyoto": "72420",
    "la fleche": "66907",
    "la rochelle": "66897",
    "langkawi": "772",
    "laren": "111406",
    "las vegas": "82073",
    "lausanne": "62666",
    "lauterbrunnen": "137907",
    "le mont saint michel": "260936",
    "leeuwarden": "74943",
    "leiden": "74942",
    "leipzig": "64715",
    "lelystad": "74940",
    "les diablerets": "261269",
    "les epesses": "180481",
    "les sables d olonne": "66864",
    "leticia": "63843",
    "liberia": "63976",
    "lido di jesolo": "71809",
    "lille": "66858",
    "lima": "75306",
    "lisbon": "76528",
    "lisse": "260931",
    "liverpool": "67463",
    "livorno": "71786",
    "ljubljana": "78133",
    "london": "67458",
    "los angeles": "81810",
    "loxahatchee": "248469",
    "lucca": "71784",
    "lyon": "66838",
    "maastricht": "74931",
    "macau": "47",
    "madrid": "66254",
    "malaga": "32",
    "mallorca": "471",
    "manchester": "67441",
    "manta": "207794",
    "marmaris": "78854",
    "marseille": "66825",
    "matera": "71760",
    "mechelen": "60769",
    "medellin": "63829",
    "melaka": "74395",
    "melbourne": "60426",
    "memphis": "80554",
    "metz": "66814",
    "mexico city": "74040",
    "miami": "79868",
    "milan": "71749",
    "minneapolis": "81094",
    "modena": "71744",
    "monaco": "73505",
    "monterosso al mare": "207409",
    "monteux": "96478",
    "montevideo": "82413",
    "montpellier": "66788",
    "montreal": "25",
    "moscow": "77231",
    "munich": "31",
    "muscat": "75189",
    "myrtle beach": "80512",
    "naantali": "95595",
    "nantes": "66776",
    "naples": "71720",
    "nara": "72353",
    "nashville": "82353",
    "nerja": "65926",
    "nevsehir": "78844",
    "new orleans": "80162",
    "new york": "260932",
    "newcastle": "185710",
    "niagara on the lake": "982",
    "nice": "66770",
    "nijmegen": "74919",
    "nuenen": "74916",
    "nusajaya": "194489",
    "ocho rios": "106481",
    "oludeniz": "245910",
    "oostende": "60750",
    "orlando": "79889",
    "orvieto": "71696",
    "osaka": "28",
    "oslo": "75084",
    "ottawa": "62431",
    "oxford": "67381",
    "padua": "138",
    "padula": "105173",
    "palermo": "71428",
    "palm springs": "79898",
    "parabiago": "71684",
    "paris": "66746",
    "pattaya": "48",
    "peaugres": "179024",
    "perugia": "71679",
    "philadelphia": "80492",
    "phoenix": "81637",
    "pigeon forge": "124347",
    "pisa": "260935",
    "playa del carmen": "73927",
    "poitiers": "66735",
    "poole": "67363",
    "portland": "80975",
    "portsmouth": "67358",
    "potsdam": "64529",
    "pozza di fassa": "206622",
    "prague": "64162",
    "puerto iguazu": "30",
    "puerto vallarta": "74201",
    "puno": "75296",
    "quimbaya": "63796",
    "quito": "65652",
    "reykholt": "1320",
    "reykjavik": "22",
    "riga": "73383",
    "rimini": "71634",
    "rio de janeiro": "61535",
    "rome": "71631",
    "ronda": "65896",
    "rotterdam": "74895",
    "rovaniemi": "66502",
    "s hertogenbosch": "74887",
    "saint augustine": "122690",
    "saint emilion": "177951",
    "saint petersburg": "77061",
    "sainte mere l eglise": "177952",
    "salisbury": "67309",
    "salta": "60240",
    "salzburg": "60346",
    "samut songkhram": "78528",
    "san antonio": "248671",
    "san clemente del tuyu": "83245",
    "san diego": "81920",
    "san francisco": "1772",
    "san giovanni la punta": "71409",
    "san jose": "81926",
    "san sebastian": "66172",
    "santa cruz": "898",
    "santander": "66168",
    "sapanta": "232513",
    "sau arkrokur": "104177",
    "savannah": "80026",
    "seattle": "82304",
    "segovia": "66160",
    "seoul": "73067",
    "sevenum": "784",
    "seville": "65870",
    "sezana": "119195",
    "sharjah": "60007",
    "siem reap": "72961",
    "siena": "71558",
    "sighisoara": "76778",
    "sinaia": "115342",
    "singapore": "78125",
    "sintra": "76496",
    "siracusa": "71400",
    "skagway": "292",
    "slagharen": "839",
    "sliema": "108895",
    "sliven": "60916",
    "sofia": "60914",
    "somersby": "261071",
    "sonoma": "126046",
    "sorrento": "71552",
    "south kuta": "261236",
    "split": "68069",
    "squamish": "301",
    "stavelot": "84775",
    "stockholm": "1638",
    "stoke on trent": "67269",
    "stratford upon avon": "97844",
    "sydney": "60400",
    "taipei": "79181",
    "tallinn": "65702",
    "tampa": "79946",
    "tarragona": "66154",
    "tel aviv": "68635",
    "teruel": "66150",
    "the hague": "74889",
    "tilburg": "74872",
    "tivoli": "71537",
    "tokyo": "72181",
    "toledo": "170113",
    "toronto": "62492",
    "torquay": "83942",
    "toulouse": "66619",
    "tours": "66615",
    "tredozio": "205342",
    "treviso": "71524",
    "tulum": "109113",
    "turin": "71534",
    "ubud": "68270",
    "ungersheim": "176560",
    "urbino": "71518",
    "ushuaia": "60210",
    "utrecht": "74866",
    "valencia": "65847",
    "valletta": "73787",
    "vancouver": "62496",
    "vantaa": "66489",
    "varenna": "205179",
    "varese": "71514",
    "varna": "60906",
    "venice": "71510",
    "veracruz": "73840",
    "verbania": "72048",
    "verona": "71506",
    "victoria": "62501",
    "vienna": "60335",
    "vik": "71390",
    "vilnius": "73352",
    "viterbo": "71494",
    "volendam": "74851",
    "wailuku": "82338",
    "waimanalo": "1036",
    "wangetti": "261137",
    "warsaw": "485",
    "washington d c": "79751",
    "waterford": "68596",
    "wattens": "83662",
    "weymouth": "67236",
    "williamsburg": "260937",
    "windermere": "97691",
    "windsor": "67223",
    "wolfsburg": "64249",
    "yonkers": "81390",
    "yorba linda": "82014",
    "york": "67204",
    "zaandam": "74827",
    "zator": "228605",
    "zundert": "74819"
  };
  function tiqetsCityId(destination) {
    var text = String(destination || "").trim();
    if (!text) return "";
    var comma = text.indexOf(",");
    if (comma >= 0) text = text.slice(0, comma).trim();
    var key = kiwiNormalise(text);
    if (!key || !Object.prototype.hasOwnProperty.call(TIQETS_CITY_IDS, key)) return "";
    return TIQETS_CITY_IDS[key];
  }
  function tiqetsWidgetUrl(cityId, layout, cards) {
    if (!cityId) return "";
    return "https://tpwidg.com/content?currency=GBP&trs=628065&shmarker=832656&language=en&locale=" +
      encodeURIComponent(cityId) + "&layout=" + encodeURIComponent(layout || "horizontal") +
      "&cards=" + encodeURIComponent(String(cards || 4)) +
      "&powered_by=true&campaign_id=89&promo_id=3947";
  }
  var tiqetsWidgetSeq = 0;
  var tiqetsActive = null;
  var tiqetsInFlight = null;
  var tiqetsObserver = null;
  var TIQETS_PARTS = 'script[src*="tpwidg.com/content"], script[src*="widgets.tiqets.com/loader.js"], iframe[src*="tiqets.com/widgets"], [data-tiqets-widget], [id^="powered_by_3947_"], [id^="tiqets_widget_wrapper"], .tp_powered_by';

  function tiqetsDrop(node) {
    if (node && node.parentNode) node.parentNode.removeChild(node);
  }
  function tiqetsEmpty(node) {
    if (!node) return;
    while (node.firstChild) node.removeChild(node.firstChild);
  }
  function tiqetsContains(parent, node) {
    for (var n = node; n; n = n.parentNode) if (n === parent) return true;
    return false;
  }
  function tiqetsQuery() {
    if (!document.querySelectorAll) return [];
    return Array.prototype.slice.call(document.querySelectorAll(TIQETS_PARTS + ", .ts-tiqets-widget"));
  }
  /* Travelpayouts adds a separate credit, and repeated loads can add more than one. */
  function tidyTiqets() {
    var current = tiqetsActive && tiqetsWidgetSeq === tiqetsActive.token ? tiqetsActive : null;
    var credits = 0, iframes = 0, widgets = 0;
    tiqetsQuery().forEach(function (node) {
      if (!node.parentNode) return;
      if (!current || !tiqetsContains(current.box, node)) {
        tiqetsDrop(node);
        return;
      }
      if (node.className === "tp_powered_by") {
        if (credits++) tiqetsDrop(node);
      } else if (node.tagName === "IFRAME" || node.tag === "iframe") {
        if (iframes++) tiqetsDrop(node);
      } else if (node.getAttribute("data-tiqets-widget")) {
        if (widgets++) tiqetsDrop(node);
      }
    });
  }
  function destroyTiqetsWidget() {
    tiqetsWidgetSeq++;
    var old = tiqetsActive;
    tiqetsActive = null;
    if (old) {
      /* Do not let any remaining uninitialised script claim a later widget. */
      if (!old.settled) old.script.setAttribute("script-initialized", "true");
      tiqetsEmpty(old.slot);
      tiqetsDrop(old.script);
      tiqetsDrop(old.box);
    }
    tiqetsQuery().forEach(tiqetsDrop);
  }
  function startTiqetsWidget() {
    var item = tiqetsActive;
    if (!item || item.started || tiqetsInFlight || item.token !== tiqetsWidgetSeq) return;
    item.started = true;
    tiqetsInFlight = item;
    function finish(e) {
      if (item.settled) return;
      item.settled = true;
      item.failed = !!(e && e.type === "error");
      if (tiqetsInFlight === item) tiqetsInFlight = null;
      if (tiqetsActive !== item || item.token !== tiqetsWidgetSeq) {
        tiqetsEmpty(item.slot);
        tiqetsDrop(item.script);
        tiqetsDrop(item.box);
        tidyTiqets();
      } else {
        tidyTiqets();
      }
      startTiqetsWidget();
    }
    item.script.addEventListener("load", finish);
    item.script.addEventListener("error", finish);
    /* A cancelled first script still reads this setting when it arrives. */
    if (typeof window !== "undefined") {
      if (!window.TP_POWERED_BY_SETTINGS) window.TP_POWERED_BY_SETTINGS = {};
      if (!window.TP_POWERED_BY_SETTINGS["3947"]) {
        window.TP_POWERED_BY_SETTINGS["3947"] = { marker: "832656", show: "true", locale: "", idIndex: 0 };
      }
    }
    item.slot.appendChild(item.script);
  }
  function mountTiqetsWidget(host, cityId) {
    if (!host || !cityId || typeof document === "undefined") return;
    if (tiqetsActive && tiqetsActive.cityId === cityId && !tiqetsActive.failed) {
      if (tiqetsActive.box.parentNode !== host) host.appendChild(tiqetsActive.box);
      tiqetsActive.host = host;
      return;
    }
    destroyTiqetsWidget();
    tiqetsEmpty(host);
    var token = ++tiqetsWidgetSeq;
    var box = h("section", { class: "ts-tiqets-widget", "aria-label": "Popular tours from Tiqets", "data-tiqets-token": String(token) }, [
      h("p", { class: "ts-tiqets-widget-label" }, [
        h("span", { class: "ts-ad", text: "Ad" }),
        h("span", { text: " Prices shown by Tiqets in £. Prices may change." })
      ])
    ]);
    var slot = h("div", { class: "ts-tiqets-widget-slot" });
    box.appendChild(slot);
    host.appendChild(box);
    var script = document.createElement("script");
    script.async = true;
    script.charset = "utf-8";
    script.src = tiqetsWidgetUrl(cityId, "horizontal", 4);
    script.setAttribute("data-tiqets-loader", String(token));
    tiqetsActive = { token: token, cityId: cityId, host: host, box: box, slot: slot, script: script, started: false, settled: false, failed: false };
    if (!tiqetsObserver && typeof MutationObserver === "function" && document.body) {
      tiqetsObserver = new MutationObserver(function (records) {
        var relevant = records.some(function (record) {
          return Array.prototype.some.call(record.addedNodes, function (node) {
            return node.nodeType === 1 && (node.matches(TIQETS_PARTS + ", .ts-tiqets-widget") ||
              (tiqetsActive && tiqetsContains(tiqetsActive.box, node)) || !!node.querySelector(TIQETS_PARTS));
          });
        });
        if (relevant) tidyTiqets();
      });
      tiqetsObserver.observe(document.body, { childList: true, subtree: true });
    }
    /* A removed script still executes when it arrives. The next script waits for it,
       because Travelpayouts initialises whichever widget script it finds first. */
    startTiqetsWidget();
  }
  var TOUR_CHIPS = ["Paris", "Barcelona", "Rome", "Amsterdam", "London", "Edinburgh", "Dublin", "New York"];
  function tourChips() {
    var row = h("div", { class: "ts-tour-chips", role: "group", "aria-label": "Popular destinations" });
    TOUR_CHIPS.forEach(function (name) {
      var b = h("button", { class: "ts-tour-chip", type: "button" }, [h("span", { text: name })]);
      b.addEventListener("click", function () {
        travelValues.destination = name;
        travelPicked.destination = null;
        redrawTravel(null);
      });
      row.appendChild(b);
    });
    return h("div", { class: "ts-tour-popular" }, [
      h("p", { class: "ts-choice-label", text: "Popular with UK travellers" }),
      row
    ]);
  }
  function tourSearchLink(partner, label) {
    var a = travelSearchLink(partner, { text: label });
    a.setAttribute("aria-describedby", "ts-helper-" + partner);
    a.addEventListener("click", function (e) {
      var v = String(travelValues.destination || "").trim();
      if (v.length < 2 || travelResolvedPlace("destination") || travelAutoState("destination")) return;
      if (e.preventDefault) e.preventDefault();
      var win = null;
      try { win = window.open("", "_blank"); } catch (err) { win = null; }
      travelResolvePending(partner).then(function () {
        travelRefreshLinks();
        var href = travelSearchHref(partner);
        a.setAttribute("href", href);
        if (win) win.location = href;
        else window.open(href, "_blank", "noopener");
      });
    });
    return a;
  }
  function tourFallback() {
    var dest = String(travelValues.destination || "").trim();
    return h("div", { class: "ts-tour-fallbacks" }, [
      h("p", { class: "ts-choice-label ts-tour-fallback-label", text: dest ? "Search this destination with our partners" : "Or search a partner directly" }),
      h("div", { class: "ts-tour-fallback-row" }, [
        tourSearchLink("tiqets", "Search on Tiqets"),
        tourSearchLink("klook", "Search on Klook")
      ]),
      h("p", { class: "ts-hint", id: "ts-helper-tiqets", "data-helper": "tiqets", text: travelHelperText("tiqets", travelValues) }),
      h("p", { class: "ts-hint", id: "ts-helper-klook", "data-helper": "klook", text: travelHelperText("klook", travelValues) })
    ]);
  }
  var tourResultsHost = null;
  function fillTourResults(host) {
    if (!host) return;
    var dest = String(travelValues.destination || "").trim();
    var cityId = dest ? tiqetsCityId(dest) : "";
    if (cityId && tiqetsActive && tiqetsActive.cityId === cityId && !tiqetsActive.failed &&
        tiqetsActive.host === host && tiqetsActive.box.parentNode === host) return;
    if (tiqetsActive && (!cityId || tiqetsActive.cityId !== cityId || tiqetsActive.failed)) destroyTiqetsWidget();
    while (host.firstChild) host.removeChild(host.firstChild);
    if (!dest) host.appendChild(tourChips());
    else {
      if (cityId) mountTiqetsWidget(host, cityId);
      else host.appendChild(h("p", { class: "ts-note", text: "Activity prices are not available here yet. Search Tiqets or Klook for " + dest + "." }));
    }
  }
  function refreshTourResults() {
    if (travelTab !== "tours" || !tourResultsHost) return;
    fillTourResults(tourResultsHost);
    var label = tourResultsHost.parentNode && tourResultsHost.parentNode.querySelector
      ? tourResultsHost.parentNode.querySelector(".ts-tour-fallback-label") : null;
    if (label) {
      var dest = String(travelValues.destination || "").trim();
      label.textContent = dest ? "Search this destination with our partners" : "Or search a partner directly";
    }
  }
  function tourPanelBits(body) {
    tourResultsHost = h("div", { class: "ts-tour-results", "aria-live": "polite" });
    fillTourResults(tourResultsHost);
    body.appendChild(tourResultsHost);
    body.appendChild(tourFallback());
    body.appendChild(h("p", { class: "ts-partner", text: "You book directly with the partner. MintFind may earn a commission." }));
    body.appendChild(travelPick("tiqets"));
    body.appendChild(travelPick("klook"));
  }

  function travelPanel(c) {
    travelDefaults();
    travelFieldSeq = 0;
    var enabledModes = travelEnabledModes();
    if (enabledModes.indexOf(travelMode) === -1) travelMode = enabledModes[0] || "";
    var wrap = h("div", { class: "ts" });
    var tabs = h("div", { class: "ts-tabs", role: "tablist", "aria-label": "Travel search" });
    TRAVEL_TABS.forEach(function (t) {
      var on = travelTab === t[0];
      var b = h("button", { class: "ts-tab ts-accent-" + t[0] + (on ? " is-on" : ""), type: "button", role: "tab", id: "ts-tab-" + t[0],
        "aria-selected": on ? "true" : "false", "aria-controls": "ts-panel", tabindex: on ? "0" : "-1" }, [
        h("span", { class: "ts-tab-icon" }, [travelIcon(t[2])]),
        h("span", { class: "ts-tab-label", text: t[1] })
      ]);
      b.addEventListener("click", function () { travelTab = t[0]; redrawTravel(t[0]); });
      b.addEventListener("keydown", function (e) {
        var i = TRAVEL_TABS.map(function (x) { return x[0]; }).indexOf(travelTab), n = TRAVEL_TABS.length, next = null;
        if (e.key === "ArrowRight") next = (i + 1) % n;
        else if (e.key === "ArrowLeft") next = (i + n - 1) % n;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = n - 1;
        if (next === null) return;
        e.preventDefault();
        travelTab = TRAVEL_TABS[next][0];
        redrawTravel(travelTab);
      });
      tabs.appendChild(b);
    });
    wrap.appendChild(tabs);
    /* ONE shared panel for every tab, sized to fit its content. */
    var panel = h("div", { class: "ts-panel", role: "tabpanel", id: "ts-panel", "aria-labelledby": "ts-tab-" + travelTab });
    var content = h("div", { class: "ts-form" });
    var body = h("div", { class: "ts-body" });
    var foot = h("div", { class: "ts-foot" });
    var today = travelIso(new Date());
    {
      var partner;
      airaloCurrent = null;
      airaloHint = null;
      if (travelTab === "flights") {
        if (enabledModes.length > 1) body.appendChild(travelModeSwitch(enabledModes));
        else if (travelMode) body.appendChild(h("h2", { class: "ts-heading", text: TRAVEL_MODE_NAMES[travelMode] }));
        if (travelMode) {
          var hotel = travelMode === "hotels";
          var startKey = hotel ? "checkIn" : "out", endKey = hotel ? "checkOut" : "back";
          if (hotel) {
            if (!travelHotelDatesSet) {
              travelHotelDatesSet = true;
              travelValues.checkIn = travelValues.out;
              travelValues.checkOut = travelValues.back;
            }
            body.appendChild(travelField("Where are you going?", ICON_PIN, "hotelTo", { placeholder: "City or hotel" }));
          } else {
            var updateSharedFlightNote = function () {};
            body.appendChild(travelFlightField(travelMode === "package" ? "From" : "Where from?", ICON_PLANE, "from", "City, airport or airport code", function () { updateSharedFlightNote(); }));
            body.appendChild(travelFlightField(travelMode === "package" ? "To" : "Where are you going?", ICON_PIN, "to", "City, airport or airport code", function () { updateSharedFlightNote(); }));
          }
          var outField = travelField(hotel ? "Check-in" : "Out", ICON_CAL, startKey, { type: "date", min: today });
          var backField = travelField(hotel ? "Check-out" : "Back", ICON_CAL, endKey, { type: "date", min: today });
          body.appendChild(travelPair(outField, backField));
          if (travelMode !== "flights") body.appendChild(travelGuestsField(travelMode));
          var dateNote = h("p", { class: "ts-note", id: hotel ? "ts-date-note" : "ts-flight-note", role: "status", "aria-live": "polite" });
          outField.children[1].children[0].setAttribute("aria-describedby", dateNote.getAttribute("id"));
          backField.children[1].children[0].setAttribute("aria-describedby", dateNote.getAttribute("id"));
          var updateDates = function () {
            var msg = "";
            var unmatchedFrom = !hotel && kiwiUnresolved("from");
            var unmatchedTo = !hotel && kiwiUnresolved("to");
            var places = unmatchedFrom && unmatchedTo ? "those places" : "that place";
            if (travelMode === "flights") {
              if (travelValues.back && !travelValues.out) {
                msg = unmatchedFrom || unmatchedTo
                  ? "We couldn't match " + places + ", and no departure date is set. This will open Kiwi.com for you to finish the search."
                  : "Choose your departure date too, or your return date won't be sent to Kiwi.com.";
              } else if (travelValues.back && travelValues.out && travelValues.back < travelValues.out) {
                msg = unmatchedFrom || unmatchedTo
                  ? "We couldn't match " + places + ", and your return date is before your departure date. This will open Kiwi.com for you to finish the search."
                  : "Your return date is before your departure date. This return date won't be sent to Kiwi.com. Choose a later return date.";
              }
            } else if (travelValues[startKey] && travelValues[endKey] && travelValues[endKey] <= travelValues[startKey]) {
              msg = hotel ? "Choose a check-out date after your check-in date." : "Choose a return date after your departure date.";
            }
            if ((unmatchedFrom || unmatchedTo) && travelMode === "flights" && !msg) {
              msg = "We couldn't match " + places + ", so this will open Kiwi.com for you to finish the search.";
            } else if (unmatchedFrom || unmatchedTo) {
              if (travelMode === "package") {
                var placeMsg = "We couldn't recognise " + places + ".";
                msg = placeMsg + (msg ? " " + msg : "");
              }
            }
            dateNote.textContent = msg;
            dateNote.hidden = !msg;
          };
          if (!hotel) updateSharedFlightNote = updateDates;
          [outField, backField].forEach(function (field) {
            field.children[1].children[0].addEventListener("input", updateDates);
            field.children[1].children[0].addEventListener("change", updateDates);
          });
          updateDates();
          body.appendChild(dateNote);
          if (travelMode === "flights" && TRAVEL_MODES.flights.partners.indexOf("kiwi") !== -1) partner = "kiwi";
        }
      } else if (travelTab === "car_hire") {
        body.appendChild(h("h2", { class: "ts-heading", text: "Car Hire" }));
        partner = travelPartnerChoice.car_hire;
        if (partner === "discovercars") {
          body.appendChild(travelDiscoverCarsField());
        } else if (partner === "economybookings") {
          var ebField = travelField("Pick-up location", ICON_CAR, "pickup", { placeholder: "Town, city or airport" });
          travelPlaceCombo(ebField, "pickup", { kind: "flight" });
          body.appendChild(ebField);
        }
        body.appendChild(travelChoice("car_hire", "Search with"));
      } else if (travelTab === "tours") {
        body.appendChild(h("h2", { class: "ts-heading", text: "Tours & Trips" }));
        body.appendChild(h("p", { class: "ts-note", text: "Tell us where you're going and we'll help you find things to do." }));
        var tqField = travelField("Where are you going?", ICON_PIN, "destination", { placeholder: "City or attraction" });
        travelPlaceCombo(tqField, "destination", { kind: "tour" });
        body.appendChild(tqField);
        tourPanelBits(body);
        partner = null;
      } else {
        body.appendChild(h("h2", { class: "ts-heading", text: "Travel extras" }));
        body.appendChild(travelExtrasChoice());
        if (travelExtra === "transfers") {
          partner = "kiwitaxi";
        } else if (travelExtra === "esims") {
          var countryField = travelField("Which country are you visiting?", ICON_GLOBE, "country", { placeholder: "Country" });
          body.appendChild(countryField);
          var esimPrices = airaloPrices(countryField);
          body.appendChild(travelChoice("esims", "Search with"));
          if (travelPartnerChoice.esims === "airalo") body.appendChild(esimPrices);
          partner = travelPartnerChoice.esims;
        } else {
          partner = "airhelp";
        }
      }
      if (partner) {
        var partnerLink = travelSearchLink(partner, {
          text: partner === "airhelp" ? "Check your flight on AirHelp" : null
        });
        var partnerHint = travelHint(partner);
        partnerHint.setAttribute("id", "ts-helper");
        partnerLink.setAttribute("aria-describedby", "ts-helper");
        partnerLink.addEventListener("click", function (e) {
          var keys = partner === "kiwi" ? ["from", "to"] : (partner === "discovercars" || partner === "economybookings") ? ["pickup"] : partner === "tiqets" ? ["destination"] : [];
          var needs = keys.some(function (key) {
            var v = String(travelValues[key] || "").trim();
            return v.length >= 2 && !travelResolvedPlace(key) && !travelAutoState(key);
          });
          if (!needs) return;
          if (e.preventDefault) e.preventDefault();
          var win = null;
          try { win = window.open("", "_blank"); } catch (err) { win = null; }
          travelResolvePending(partner).then(function () {
            travelRefreshLinks();
            var href = travelSearchHref(partner);
            partnerLink.setAttribute("href", href);
            if (win) win.location = href;
            else window.open(href, "_blank", "noopener");
          });
        });
        body.appendChild(partnerLink);
        body.appendChild(partnerHint);
        var disclosure = travelTab === "extras"
          ? "You go directly to the partner. MintFind may earn a commission."
          : "You book directly with the partner. MintFind may earn a commission.";
        foot.appendChild(h("p", { class: "ts-partner", text: disclosure }));
        foot.appendChild(travelPick(partner));
      } else if (travelTab === "flights") {
        body.appendChild(h("p", { class: "ts-note", text: "No booking partner is available for this search." }));
      }
    }
    if (travelTab !== "tours" && tiqetsActive) destroyTiqetsWidget();
    content.appendChild(body);
    content.appendChild(foot);
    panel.appendChild(content);
    wrap.appendChild(panel);
    return wrap;
  }
  var TRAVEL_HERO_PHOTOS = {
    flights: { webp: "/assets/travel/flights-sunset.webp", jpg: "/assets/travel/flights-sunset.jpg", w: 1000, h: 600, credit: "Photo: Garrison Gao / Pexels" },
    car_hire: { webp: "/assets/travel/coastal-road.webp", jpg: "/assets/travel/coastal-road.jpg", w: 1000, h: 866, credit: "Photo: Vaibhav Sahu / Pexels" },
    tours: { webp: "/assets/travel/tours-colosseum.webp", jpg: "/assets/travel/tours-colosseum.jpg", w: 1000, h: 573, credit: "Photo: Gammel Knecht / Pexels" },
    extras: { webp: "/assets/travel/extras-luggage.webp", jpg: "/assets/travel/extras-luggage.jpg", w: 1000, h: 810, credit: "Photo: Arturo A / Pexels" }
  };
  var travelHeroPreloaded = false;
  function travelHeroLayer(tab, on) {
    var ph = TRAVEL_HERO_PHOTOS[tab];
    var pic = h("picture", { class: "travel-hero-layer" + (on ? " is-on" : ""), "data-photo": tab });
    var src = document.createElement("source");
    src.type = "image/webp";
    src.srcset = ph.webp;
    var img = h("img", { src: ph.jpg, alt: "", width: String(ph.w), height: String(ph.h), decoding: "async" });
    pic.appendChild(src);
    pic.appendChild(img);
    return pic;
  }
  function preloadTravelHeroes() {
    if (travelHeroPreloaded) return;
    travelHeroPreloaded = true;
    var hero = document.getElementById("travel-hero");
    if (!hero || hero.hidden) return;
    Object.keys(TRAVEL_HERO_PHOTOS).forEach(function (tab) {
      if (hero.querySelector('[data-photo="' + tab + '"]')) return;
      hero.appendChild(travelHeroLayer(tab, false));
    });
  }
  function scheduleTravelHeroPreload() {
    if (travelHeroPreloaded) return;
    var run = function () { preloadTravelHeroes(); };
    if (window.requestIdleCallback) window.requestIdleCallback(run, { timeout: 1800 });
    else window.setTimeout(run, 400);
  }
  function setTravelHeroPhoto(tab) {
    var hero = document.getElementById("travel-hero");
    if (!hero || !TRAVEL_HERO_PHOTOS[tab]) return;
    hero.setAttribute("data-photo", tab);
    if (!hero.querySelector('[data-photo="' + tab + '"]')) hero.appendChild(travelHeroLayer(tab, false));
    var layers = hero.querySelectorAll(".travel-hero-layer");
    for (var j = 0; j < layers.length; j++) {
      layers[j].classList.toggle("is-on", layers[j].getAttribute("data-photo") === tab);
    }
    var credit = document.getElementById("footer-photo-credit");
    if (credit) credit.textContent = TRAVEL_HERO_PHOTOS[tab].credit;
  }
  /* Photo hero (variant A): shown only on the Travel & Holiday page. */
  function setTravelHero(on) {
    var head = document.querySelector(".browse-head");
    if (!head) return;
    if (!on && categoryHeroKey()) { setCategoryHero(); return; }
    if (on) clearCategoryHero();
    head.classList.toggle("is-travel-hero", !!on);
    var hero = document.getElementById("travel-hero");
    if (hero) hero.hidden = !on;
    if (on) { setTravelHeroPhoto(travelTab); scheduleTravelHeroPreload(); }
    var credit = document.getElementById("footer-photo-credit");
    if (credit) credit.hidden = !on;
    var title = document.getElementById("browse-title");
    var lede = document.getElementById("browse-lede");
    if (!title) return;
    if (on) {
      if (!title.classList.contains("travel-hero-title")) {
        title.classList.add("travel-hero-title");
        clear(title);
        title.appendChild(document.createTextNode("Where will you "));
        title.appendChild(document.createElement("br"));
        title.appendChild(h("em", { text: "go next?" }));
      }
      if (lede) lede.hidden = true;
    } else if (title.classList.contains("travel-hero-title")) {
      title.classList.remove("travel-hero-title");
      if (lede) lede.hidden = false;
      setHead();
    }
  }

  function appendTravelExtras() {
    var deals = travelDeals();
    if (deals) travelEl.appendChild(deals);
    travelEl.appendChild(h("p", { class: "travel-gear-link" }, [
      "Packing for your trip? ",
      h("a", { href: "/deals/?category=luggage", text: "Shop luggage and travel gear" })
    ]));
    travelEl.appendChild(h("p", { class: "travel-guide-links" }, [
      h("a", { href: "/esim/spain/", text: "Cheap eSIM for Spain" }),
      " · ",
      h("a", { href: "/car-hire-spain-portugal/", text: "Car hire in Spain and Portugal: tips" })
    ]));
  }
  var travelCounts = null;
  function redrawTravel(focusKey, focusId) {
    if (!travelEl || !travelCounts) return;
    clear(travelEl);
    var wrap = travelPanel(travelCounts);
    var content = wrap.querySelector(".ts-form");
    if (content) content.className += " ts-fade";
    travelEl.appendChild(wrap);
    if (state.category === "travel" && !state.saved) { appendTravelExtras(); setTravelHeroPhoto(travelTab); }
    travelEl.hidden = false;
    var t = focusId ? document.getElementById(focusId) : focusKey && document.getElementById("ts-tab-" + focusKey);
    if (t && focusId && (focusId.indexOf("ts-pick-") === 0 || focusId.indexOf("ts-mode-") === 0 || focusId.indexOf("ts-change-") === 0)) t.focus({ preventScroll: true });
    else if (t) { t.focus(); if (t.scrollIntoView) t.scrollIntoView({ block: "nearest", inline: "nearest" }); }
  }

  function quickGroup(id, title, chips, note) {
    var row = h("div", { class: "quick-row" });
    chips.forEach(function (c) {
      var b = h("button", { class: "chip quick-chip" + (c.empty ? " is-empty" : ""), type: "button", "aria-pressed": c.on ? "true" : "false", "aria-label": c.aria }, [
        h("span", { text: c.label }), c.n === null ? null : h("span", { class: "chip-n", "aria-hidden": "true", text: String(c.n) })
      ]);
      b.addEventListener("click", c.click);
      row.appendChild(b);
    });
    var g = h("div", { class: "quick-group", role: "group", "aria-labelledby": id }, [h("p", { class: "quick-title", id: id, text: title }), row]);
    if (note) g.appendChild(h("p", { class: "quick-note", text: note }));
    return g;
  }
  function plural(n) { return n + (n === 1 ? " deal" : " deals"); }
  function drawQuick() {
    if (!quickEl) return;
    var token = ++quickToken;
    if (state.category === "travel" && !state.saved) {
      quickEl.hidden = true;
      clear(quickEl);
      if (travelEl) {
        travelCounts = { travel: {} };
        clear(travelEl);
        travelEl.appendChild(travelPanel(travelCounts));
        appendTravelExtras();
        travelEl.hidden = false;
        setTravelHero(true);
      }
      return;
    }
    if (!configured || state.saved && !favs.all().length) { quickEl.hidden = true; if (travelEl) { clear(travelEl); travelEl.hidden = true; } setTravelHero(false); return; }
    fetchView(state).then(function (rows) {
      if (token !== quickToken) return;
      var c = quickCounts(rows, state);
      travelCounts = c;
      clear(quickEl);
      if (travelEl) { clear(travelEl); travelEl.hidden = true; }
      setTravelHero(false);
      var under = UNDER.filter(function (n) { return c.under[n] > 0 || Number(state.under) === n; });
      var forceWho = !!(state.category && ALWAYS_FOR[state.category]);
      var who = forceWho ? AUDIENCE.slice() : AUDIENCE.filter(function (a) { return c.audience[a[0]] > 0 || state.for === a[0]; });
      /* Sections are always shown on their parent category page, like Shop for on clothing.
         A section with no deals yet is muted, not hidden. */
      var sectionList = state.category ? sectionsFor(state.category) : [];
      if (sectionList.length) {
        var sectionAll = applyQuick(rows, state, "section").length;
        var sectionChips = [{ label: "All", n: sectionAll, on: !state.section, empty: false, aria: "All, " + plural(sectionAll), click: function () { go({ section: null }); } }];
        sectionList.forEach(function (sec) {
          var on = state.section === sec.key;
          var n = c.section[sec.key] || 0;
          sectionChips.push({ label: sec.label, n: n, on: on, empty: n === 0, aria: sec.label + ", " + plural(n), click: function () { go({ section: on ? null : sec.key }); } });
        });
        quickEl.appendChild(quickGroup("quick-section-title", "Section", sectionChips));
      }
      if (state.category === "luggage" && !state.saved) {
        var luggageCount = c.travel.luggage || 0;
        if (luggageCount > 0 || state.travel === "luggage") {
          quickEl.appendChild(quickGroup("quick-luggage-title", "Show", [
            { label: "All", n: c.travelAll, on: !state.travel, empty: false, aria: "All, " + plural(c.travelAll), click: function () { go({ travel: null }); } },
            { label: "Luggage", n: luggageCount, on: state.travel === "luggage", empty: luggageCount === 0, aria: "Luggage, " + plural(luggageCount), click: function () { go({ travel: state.travel === "luggage" ? null : "luggage" }); } }
          ]));
        }
      }
      if (under.length) {
        quickEl.appendChild(quickGroup("quick-under-title", "Price", under.map(function (n) {
          var on = Number(state.under) === n;
          return { label: "Under £" + n, n: c.under[n], on: on, empty: c.under[n] === 0, aria: "Under £" + n + " in total, " + plural(c.under[n]), click: function () { go({ under: on ? null : String(n) }); } };
        }), "Total you pay: price, postage and any eBay Buyer Protection fee. Amazon deals aren't included in price filters."));
      }
      if (who.length) {
        var chips = [{ label: "All", n: c.all, on: !state.for, empty: false, aria: "All, " + plural(c.all), click: function () { go({ for: null }); } }];
        who.forEach(function (a) {
          var on = state.for === a[0];
          var n = c.audience[a[0]] || 0;
          chips.push({ label: a[1], n: n, on: on, empty: n === 0, aria: a[1] + ", " + plural(n), click: function () { go({ for: on ? null : a[0] }); } });
        });
        quickEl.appendChild(quickGroup("quick-for-title", "Shop for", chips));
      }
      quickEl.hidden = !quickEl.firstChild;
    }, function () { if (token === quickToken) { quickEl.hidden = true; if (travelEl) travelEl.hidden = true; } });
  }

  function chipRow(title, items, selected, onPick) {
    var g = h("div", { class: "f-group", role: "group", "aria-label": title }, [h("p", { class: "f-title", text: title })]);
    var row = h("div", { class: "chips" });
    items.forEach(function (it) {
      var on = String(it[0]) === String(selected || "");
      var b = h("button", { class: "chip", type: "button", "aria-pressed": on ? "true" : "false" }, [it[1]]);
      b.addEventListener("click", function () { onPick(on && it[0] !== "" ? null : it[0]); });
      row.appendChild(b);
    });
    g.appendChild(row);
    return g;
  }
  function selectRow(title, id, values, selected, any, onPick) {
    var sel = h("select", { class: "f-select", id: id }, [h("option", { value: "" }, [any])].concat(values.map(function (v) { return h("option", { value: v }, [v]); })));
    sel.value = selected && values.indexOf(selected) !== -1 ? selected : "";
    sel.addEventListener("change", function () { onPick(sel.value || null); });
    var g = h("div", { class: "f-group" }, [h("label", { class: "f-title", for: id, text: title, style: "display:block" }), sel]);
    return g;
  }
  function drawFilters() {
    clear(els.filters);
    var cat = state.category || null, sub = state.subcategory || null, d = cat ? dept(cat) : null;
    if (d && d.subs.length && cat !== "travel") {
      els.filters.appendChild(chipRow("Shelf", [["", "All"]].concat(d.subs.map(function (s) { return [s, s]; })), sub || "", function (v) { go({ subcategory: v || null }); }));
    }
    els.filters.appendChild(chipRow("Minimum discount", [["", "All"]].concat(DISCOUNTS.map(function (n) { return [String(n), n + "%"]; })), state.discount || "", function (v) { go({ discount: v || null }); }));
    if (options.brands.length) els.filters.appendChild(selectRow("Brand", "f-brand", options.brands, state.brand, "Any brand", function (v) { go({ brand: v }); }));
    if (options.retailers.length && cat !== "travel") els.filters.appendChild(selectRow("Retailer", "f-retailer", options.retailers, state.retailer, "Any retailer", function (v) { go({ retailer: v }); }));
    var mode = sizeMode(cat, sub);
    if (mode) {
      var sizes = mode === "luggage" ? ["Cabin", "Medium", "Large"] : options.sizes;
      if (sizes.length) els.filters.appendChild(chipRow("Size", sizes.map(function (z) { return [z, z]; }), state.size || "", function (v) { go({ size: v }); }));
    }
    if (cat === "jewellery") els.filters.appendChild(chipRow("Metal", METALS, state.metal || "", function (v) { go({ metal: v }); }));
    var types = typeOptions(cat, sub);
    if (types) els.filters.appendChild(chipRow("Type", types.map(function (t) { return [t, t]; }), state.type || "", function (v) { go({ type: v }); }));
  }
  function drawActive() {
    clear(els.active);
    var labels = { subcategory: "Shelf", brand: "Brand", retailer: "Retailer", size: "Size", metal: "Metal", type: "Type" };
    var items = [];
    Object.keys(labels).forEach(function (k) { if (state[k]) items.push([k, labels[k] + ": " + state[k]]); });
    if (state.section) {
      var sm = sectionMeta(state.section);
      items.push(["section", "Section: " + (sm ? sm.label : state.section)]);
    }
    if (state.travel) items.push(["travel", "Travel: " + travelTypeLabel(state.travel)]);
    if (state.for) items.push(["for", "For: " + audienceLabel(state.for)]);
    if (state.under) items.push(["under", "Under £" + state.under + " in total"]);
    if (state.discount) items.push(["discount", state.discount + "%+ off"]);
    if (state.q) items.push(["q", "Search: " + state.q]);
    items.forEach(function (it) {
      var b = h("button", { class: "tag-x", type: "button", "aria-label": "Remove filter: " + it[1] }, [it[1], h("span", { "aria-hidden": "true" }, ["×"])]);
      b.addEventListener("click", function () { var p = {}; p[it[0]] = null; go(p); });
      els.active.appendChild(b);
    });
    if (items.length > 1) {
      els.active.appendChild(h("button", { class: "clear-link", type: "button", onclick: function () { go({ subcategory: null, section: null, travel: null, brand: null, retailer: null, size: null, for: null, under: null, metal: null, type: null, discount: null, q: null }); } }, ["Clear all"]));
    }
  }
  function hasFilters() { return ["subcategory", "section", "travel", "brand", "retailer", "size", "for", "under", "metal", "type", "discount", "q"].some(function (k) { return state[k]; }); }

  function announce(msg) { if (els.live) els.live.textContent = msg; }

  function drawResults(result, append, token) {
    if (token !== generation) return;
    if (!append) clear(els.grid);
    els.more.hidden = true;
    var rows = result.rows;
    if (!append && state.category === "travel") {
      var extra = travelApi() ? travelApi().localExampleTravel() : [];
      if (extra.length) {
        rows = extra.concat(rows);
        if (result.total !== null) result = { rows: rows, total: result.total + extra.length, raw: result.raw };
      }
    }
    if (!append && !rows.length) {
      var d = state.category ? dept(state.category) : null;
      var empty;
      if (state.saved && !favs.all().length) {
        empty = emptyState({ title: "Nothing saved", body: "Tap the heart on a deal to keep it here. Saved deals stay on this device.", actions: [{ label: "Browse all deals", href: "/deals/" }] });
      } else if (hasFilters()) {
        empty = emptyState({ title: "No matches", body: "Nothing fits those filters. Try loosening them.", actions: [{ label: "Clear filters", onclick: function () { go({ subcategory: null, section: null, travel: null, brand: null, retailer: null, size: null, for: null, under: null, metal: null, type: null, discount: null, q: null }); } }] });
      } else {
        empty = emptyState({ title: "Shortlist coming soon", body: (d ? d.label + " has no live deals yet. " : "") + "We only list items " + atLeast30() + ", and we do not invent deals to fill a gap. See the current shortlist on the home page.", actions: [{ label: "Current shortlist", href: "/#shortlist" }, { label: "How we price", href: "/how-we-price/", ghost: true }] });
      }
      els.grid.appendChild(empty);
      els.toolbarCount.textContent = "";
      announce("No deals to show.");
      els.ad.hidden = true;
      return;
    }
    rows.forEach(function (d) {
      els.grid.appendChild(card(d, function (id, nowSaved) {
        if (state.saved && !nowSaved) { page = 0; load(false); }
      }));
    });
    if (window.MintFindNewsletter && window.MintFindNewsletter.placeInfeed) window.MintFindNewsletter.placeInfeed(els.grid);
    var shown = els.grid.querySelectorAll(".deal-card").length;
    var total = result.total;
    els.toolbarCount.textContent = total !== null ? (total === 1 ? "1 deal" : total.toLocaleString("en-GB") + " deals") : shown + " deals";
    announce(els.toolbarCount.textContent + " shown.");
    els.ad.hidden = false;
    var more = result.raw === PAGE_SIZE && (total === null || shown < total);
    els.more.hidden = !more;
  }

  function load(append) {
    var token = ++generation;
    if (!append) {
      page = 0;
      clear(els.grid);
      skeletons(8).forEach(function (s) { els.grid.appendChild(s); });
      els.toolbarCount.textContent = "Loading…";
    }
    if (!configured) { drawResults({ rows: [], total: 0, raw: 0 }, false, token); return; }
    if (state.saved && !favs.all().length) { drawResults({ rows: [], total: 0, raw: 0 }, false, token); return; }
    fetchPage(state, page).then(function (r) { drawResults(r, append, token); }, function () {
      if (token !== generation) return;
      if (!append) clear(els.grid);
      els.toolbarCount.textContent = "";
      els.grid.appendChild(emptyState({ title: "Could not load deals", body: "Check your connection, then try again.", actions: [{ label: "Try again", onclick: function () { load(false); } }], role: "alert" }));
    });
  }

  var lastOptionsKey = null;
  function render(reload) {
    setHead();
    var booking = state.category === "travel" && !state.saved;
    var wasBooking = root.hidden;
    root.hidden = booking;
    var seasonal = document.getElementById("seasonal-picks");
    if (booking && seasonal) seasonal.hidden = true;
    els.sort.value = state.sort || "newest";
    document.querySelectorAll(".search input").forEach(function (i) { i.value = state.q || ""; });
    drawActive();
    drawFilters();
    drawQuick();
    var key = state.category || "*";
    if (key !== lastOptionsKey) {
      lastOptionsKey = key;
      if (configured) fetchOptions(state.category || null).then(function (o) { if ((state.category || "*") === key) { options = o; drawFilters(); } });
    }
    if (booking) {
      ++generation;
      return;
    }
    if (reload || wasBooking) load(false);
    renderTopDeals(state.category || "");
  }

  /* Sort control */
  SORTS.forEach(function (s) { els.sort.appendChild(h("option", { value: s[0] }, [s[1]])); });
  els.sort.addEventListener("change", function () { go({ sort: els.sort.value === "newest" ? null : els.sort.value }); });
  els.more.querySelector("button").addEventListener("click", function () { page += 1; load(true); });

  /* The header search box filters this page without a reload. */
  var searchForm = document.querySelector(".search");
  if (searchForm) searchForm.addEventListener("submit", function (e) {
    e.preventDefault();
    var term = cleanTerm(searchForm.querySelector("input").value);
    if (state.category === "travel" && term) go({ q: term, category: null, saved: null });
    else go({ q: term || null, saved: null });
  });
  /* Header category links also filter in place. */
  document.querySelectorAll(".cats a[data-cat]").forEach(function (a) {
    a.addEventListener("click", function (e) {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.button) return;
      var key = a.getAttribute("data-cat");
      /* All is a real link to the homepage, so Back returns to the category. */
      if (key === "all") return;
      e.preventDefault();
      go({ category: key, saved: null });
      window.scrollTo({ top: 0 });
    });
  });
  var savedLink = document.querySelector(".saved-link");
  if (savedLink) savedLink.addEventListener("click", function (e) { e.preventDefault(); go({ saved: "1", category: null }); window.scrollTo({ top: 0 }); });
  window.addEventListener("popstate", function () { state = readUrl(); render(true); });
  /* Desktop shows the filters open; mobile starts them closed behind a button. */
  var mq = window.matchMedia("(min-width: 961px)");
  function syncFilters() { els.filtersWrap.open = mq.matches; }
  syncFilters();
  if (mq.addEventListener) mq.addEventListener("change", syncFilters);
  /* On phones and tablets the Price (and Shop for) pills sit inside the Filters drawer, so the
     deals start straight under the sort bar. On desktop they stay in the main column. */
  var quickBox = document.getElementById("quick-filters");
  var quickHome = quickBox ? quickBox.parentNode : null, quickNext = quickBox ? quickBox.nextSibling : null;
  function placeQuick() {
    if (!quickBox || !els.filtersWrap || !els.filters) return;
    if (mq.matches) { if (quickBox.parentNode !== quickHome) quickHome.insertBefore(quickBox, quickNext); }
    else if (quickBox.parentNode !== els.filtersWrap) els.filtersWrap.insertBefore(quickBox, els.filters);
  }
  placeQuick();
  if (mq.addEventListener) mq.addEventListener("change", placeQuick);

  /* Lets the search suggestions (js/suggest.js) open a filtered view without a page load. */
  window.MintFindBrowse = { go: function (patch) { go(patch); window.scrollTo({ top: 0 }); } };

  state = readUrl();
  /* Help shortcuts can open a particular travel tab: ?category=travel&tab=car_hire */
  var requestedTab = new URLSearchParams(location.search).get("tab");
  if (state.category === "travel" && TRAVEL_TABS.some(function (t) { return t[0] === requestedTab; })) {
    travelTab = requestedTab;
  }
  if (state.category === "luggage" && new URLSearchParams(location.search).get("category") === "travel") {
    history.replaceState(null, "", urlFor(state));
  }
  render(true);
})();
