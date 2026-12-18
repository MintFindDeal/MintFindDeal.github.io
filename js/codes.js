/* MintFind discount codes.
   Reads the public `discount_codes` table (Supabase, read-only anon key). The database
   only hands visitors rows that are active, not expired, at least MIN_CODE_PERCENT off,
   and checked within 7 days. If the service cannot be reached, the page falls back to
   /assets/codes/codes.json, which is kept empty until real codes exist. Nothing is invented.

   A local preview hook (window.__MINTFIND_CODE_PREVIEW__) may supply clearly labelled
   EXAMPLE rows for screenshots. It is ignored unless the page is served from localhost. */
(function (root) {
  "use strict";

  var cfg = root.MINTFIND_CONFIG || {};
  var doc = root.document;
  var MIN_CODE_PERCENT = 15;
  var UNLOCK_KEY = "mintfind.codes.unlocked";
  var PUBLIC_COLUMNS = "id,shop,shop_slug,description,percent_off,min_spend,conditions,url,expires_at,checked_at,source,active";
  var FALLBACK_URL = "/assets/codes/codes.json";
  var TIMEOUT_MS = 8000;
  var SITE_ORIGIN = "https://mintfind.co.uk";
  var gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" });

  function aff() { return root.MintFindAffiliate || null; }
  function present(v) { return v !== null && v !== undefined && v !== ""; }
  function num(v) { if (!present(v)) return null; var n = Number(v); return isFinite(n) ? n : null; }
  function text(v) { return present(v) ? String(v).trim() : ""; }
  function configured() { return !!(cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY); }

  function withTimeout(promise) {
    return new Promise(function (resolve, reject) {
      var t = setTimeout(function () { reject(new Error("timeout")); }, TIMEOUT_MS);
      promise.then(function (v) { clearTimeout(t); resolve(v); }, function (e) { clearTimeout(t); reject(e); });
    });
  }

  function slugify(name) {
    return String(name || "").toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  }

  function percent(v) {
    var n = num(v);
    if (n === null) return null;
    return Math.round(n);
  }

  function money(v) {
    var n = num(v);
    if (n === null) return null;
    if (n % 1 === 0) return "£" + n.toLocaleString("en-GB");
    return gbp.format(n);
  }

  function dayText(value) {
    var a = aff();
    var d = a ? a.parseDay(value) : null;
    if (d) return a.formatDay(d);
    if (!present(value)) return "";
    var t = new Date(value);
    if (!isFinite(t.getTime())) return "";
    return a ? a.formatDay(t) : "";
  }

  function parseWhen(value) {
    var a = aff();
    if (a && present(value)) {
      var day = a.parseDay(value);
      if (day) return day;
    }
    if (!present(value)) return null;
    var t = new Date(value);
    return isFinite(t.getTime()) ? t : null;
  }

  function isFresh(row, now) {
    var a = aff();
    var checked = parseWhen(row && (row.checked_at || row.checked));
    if (a) return a.isFreshCheck(checked, now);
    return !!checked;
  }

  function notExpired(row, now) {
    if (!row || !present(row.expires_at) && !present(row.expires)) return true;
    var end = parseWhen(row.expires_at || row.expires);
    if (!end) return true;
    now = now || new Date();
    /* Expires at the end of that London calendar day: a date-only expiry still counts that day. */
    var close = new Date(end.getFullYear(), end.getMonth(), end.getDate(), 23, 59, 59, 999);
    return close.getTime() >= now.getTime();
  }

  function qualifies(row, now) {
    if (!row) return false;
    if (row.active === false) return false;
    var off = percent(row.percent_off);
    if (off === null || off < MIN_CODE_PERCENT) return false;
    if (!text(row.shop) || !text(row.url)) return false;
    /* Locked cards omit the code on purpose. Once it has been fetched, a blank code is not listed. */
    if (row.code_hidden !== true && !text(row.code)) return false;
    if (!/^https:\/\//i.test(row.url)) return false;
    if (!notExpired(row, now)) return false;
    if (!isFresh(row, now)) return false;
    return true;
  }

  function fromRow(row) {
    if (!row || typeof row !== "object") return null;
    var d = {
      id: row.id || null,
      shop: text(row.shop),
      shop_slug: text(row.shop_slug) || slugify(row.shop),
      code: text(row.code),
      description: text(row.description),
      percent_off: percent(row.percent_off),
      min_spend: num(row.min_spend),
      conditions: text(row.conditions),
      url: text(row.url),
      expires_at: row.expires_at || row.expires || null,
      checked_at: row.checked_at || row.checked || null,
      source: text(row.source),
      active: row.active !== false,
      example: row.example === true
    };
    return d;
  }

  function isLocalHost() {
    var host = (root.location && root.location.hostname) || "";
    return host === "127.0.0.1" || host === "localhost";
  }

  /* Local screenshot preview only. Never used on the public site. */
  function previewRows() {
    if (!isLocalHost()) return null;
    var rows = root.__MINTFIND_CODE_PREVIEW__;
    return Array.isArray(rows) ? rows : null;
  }

  /* The code itself is requested only after the visitor has joined the deals email. */
  function selectColumns(includeCode) {
    return includeCode ? PUBLIC_COLUMNS + ",code" : PUBLIC_COLUMNS;
  }

  function isUnlocked() {
    try { return !!(root.localStorage && root.localStorage.getItem(UNLOCK_KEY) === "1"); } catch (e) { return false; }
  }

  function fetchLive(includeCode) {
    if (!configured()) return Promise.reject(new Error("not configured"));
    var headers = { apikey: cfg.SUPABASE_ANON_KEY, Authorization: "Bearer " + cfg.SUPABASE_ANON_KEY, Accept: "application/json" };
    var q = "select=" + selectColumns(!!includeCode) + "&active=is.true&percent_off=gte." + MIN_CODE_PERCENT + "&order=percent_off.desc,shop.asc";
    return withTimeout(fetch(cfg.SUPABASE_URL + "/rest/v1/discount_codes?" + q, { headers: headers }))
      .then(function (res) {
        if (!res.ok) throw new Error("The codes service answered " + res.status);
        return res.json();
      })
      .then(function (rows) {
        if (!Array.isArray(rows)) throw new Error("Unexpected answer");
        return rows.map(fromRow).filter(Boolean);
      });
  }

  function fetchFallback() {
    return withTimeout(fetch(FALLBACK_URL, { headers: { Accept: "application/json" } }))
      .then(function (res) { if (!res.ok) throw new Error("missing"); return res.json(); })
      .then(function (list) {
        return (Array.isArray(list) ? list : []).map(fromRow).filter(Boolean);
      });
  }

  function presentCode(row, includeCode) {
    var d = fromRow(row);
    if (!d) return null;
    if (!includeCode) { d.code = ""; d.code_hidden = true; }
    return d;
  }

  function loadRows(includeCode) {
    var preview = previewRows();
    if (preview) {
      return Promise.resolve(preview.map(function (row) { return presentCode(row, includeCode); }).filter(Boolean));
    }
    return fetchLive(includeCode).then(null, function () { return fetchFallback(); }).then(function (rows) {
      return (rows || []).map(function (row) { return presentCode(row, includeCode); }).filter(Boolean);
    });
  }

  function h(tag, attrs, kids) {
    var el = doc.createElement(tag);
    if (attrs) Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === "class") el.className = v;
      else if (k === "text") el.textContent = v;
      else if (k.slice(0, 2) === "on") el.addEventListener(k.slice(2), v);
      else el.setAttribute(k, v === true ? "" : v);
    });
    (kids || []).forEach(function (c) { if (c) el.appendChild(typeof c === "string" ? doc.createTextNode(c) : c); });
    return el;
  }

  function shareUrl(row) {
    var origin = (root.location && root.location.origin && root.location.origin !== "null") ? root.location.origin : SITE_ORIGIN;
    var q = row && row.shop_slug ? "?shop=" + encodeURIComponent(row.shop_slug) : "";
    return origin + "/codes/" + q;
  }

  function copyAndOpen(row, button) {
    var share = root.MintFindShare;
    var code = row.code;
    var opened = null;
    try { opened = root.open(row.url, "_blank", "noopener,noreferrer"); } catch (e) { opened = null; }
    if (opened) try { opened.opener = null; } catch (e2) { /* ignore */ }
    function copied() {
      if (button) {
        button.classList.add("is-copied");
        button.setAttribute("data-state", "copied");
        var label = button.querySelector(".codes-copy-feedback");
        if (label) label.textContent = "Copied";
        button.setAttribute("aria-label", "Copied " + code + ". Opening " + row.shop);
        root.setTimeout(function () {
          button.classList.remove("is-copied");
          button.removeAttribute("data-state");
          if (label) label.textContent = "Copy code";
          button.setAttribute("aria-label", "Copy code " + code + " and open " + row.shop);
        }, 2600);
      }
      if (share && share.say) share.say("Copied");
    }
    function failed() {
      if (share && share.say) share.say("Could not copy. The code is " + code, 7000);
    }
    if (share && share.copyText) {
      return share.copyText(code).then(copied, failed);
    }
    if (root.navigator && root.navigator.clipboard && root.navigator.clipboard.writeText) {
      return root.navigator.clipboard.writeText(code).then(copied, failed);
    }
    failed();
    return Promise.resolve();
  }

  function card(row) {
    var off = row.percent_off;
    var bits = [];
    if (row.min_spend != null) bits.push("Min. spend " + money(row.min_spend));
    var until = dayText(row.expires_at);
    if (until) bits.push("Expires " + until);
    var checked = dayText(row.checked_at);
    var meta = bits.join(". ");
    var btn;
    if (!state.unlocked || !row.code) {
      btn = h("button", {
        class: "codes-reveal",
        type: "button",
        "aria-label": "Reveal code for " + row.shop + ". Joining the deals email shows every code."
      }, [
        h("span", { class: "codes-reveal-mask", "aria-hidden": "true", text: "\u2022\u2022\u2022\u2022\u2022\u2022\u2022\u2022" }),
        h("span", { class: "codes-reveal-label", text: "Reveal code" })
      ]);
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        openGate();
      });
    } else {
      btn = h("button", {
        class: "codes-copy",
        type: "button",
        "aria-label": "Copy code " + row.code + " and open " + row.shop
      }, [
        h("span", { class: "codes-copy-code", text: row.code }),
        h("span", { class: "codes-copy-feedback", text: "Copy code" })
      ]);
      btn.addEventListener("click", function (e) {
        e.preventDefault();
        copyAndOpen(row, btn);
      });
    }
    var head = h("div", { class: "codes-card-head" }, [
      h("p", { class: "codes-card-shop", text: row.shop }),
      h("span", { class: "codes-card-badge", "aria-label": off + "% off", text: "\u2212" + off + "%" })
    ]);
    var shareBox = h("div", { class: "codes-card-share" });
    var share = root.MintFindShare;
    if (share && share.iconButtonForLink) {
      shareBox.appendChild(share.iconButtonForLink({
        title: row.shop + " discount code on MintFind",
        text: "Found on MintFind: " + row.shop + " — " + (row.description || (off + "% off")),
        url: shareUrl(row),
        label: "Share the " + row.shop + " discount code"
      }));
    } else if (share && share.iconButton) {
      shareBox.appendChild(share.iconButton({ title: row.shop + " discount code", slug: row.shop_slug }));
    }
    var body = [
      head,
      shareBox,
      row.description ? h("p", { class: "codes-card-desc", text: row.description }) : null,
      meta ? h("p", { class: "codes-card-meta", text: meta + "." }) : null,
      row.conditions ? h("p", { class: "codes-card-terms", text: row.conditions }) : null,
      checked ? h("p", { class: "codes-card-checked", text: "Checked " + checked }) : null,
      btn
    ];
    var el = h("article", { class: "codes-card" + (row.example ? " is-example" : ""), "data-shop": row.shop_slug }, body);
    return el;
  }

  function emptyState() {
    return h("div", { class: "state", role: "status" }, [
      h("img", { class: "state-mark", src: "/assets/mark.svg", alt: "", width: "54", height: "54" }),
      h("h2", { text: "No codes right now, check back soon" }),
      h("p", { text: "We only list a code when it gives at least " + MIN_CODE_PERCENT + "% off, and when we have checked it in the last 7 days." })
    ]);
  }

  function shopsOf(rows) {
    var map = {};
    rows.forEach(function (r) {
      var key = r.shop_slug || slugify(r.shop);
      if (!map[key]) map[key] = { slug: key, name: r.shop, count: 0, off: 0 };
      map[key].count += 1;
      if (r.percent_off > map[key].off) map[key].off = r.percent_off;
    });
    return Object.keys(map).map(function (k) { return map[k]; });
  }

  function sortShops(list, mode) {
    var copy = list.slice();
    if (mode === "popular") {
      copy.sort(function (a, b) {
        if (b.count !== a.count) return b.count - a.count;
        if (b.off !== a.off) return b.off - a.off;
        return a.name.localeCompare(b.name, "en-GB");
      });
    } else {
      copy.sort(function (a, b) { return a.name.localeCompare(b.name, "en-GB"); });
    }
    return copy;
  }

  function fillShopList(ul, shops, current, onPick) {
    while (ul.firstChild) ul.removeChild(ul.firstChild);
    if (!shops.length) {
      ul.appendChild(h("li", { class: "codes-shop-empty", text: "No codes right now, check back soon" }));
      return;
    }
    shops.forEach(function (s) {
      var on = current && current === s.slug;
      var a = h("a", {
        href: "/codes/?shop=" + encodeURIComponent(s.slug),
        class: "codes-shop-link" + (on ? " is-on" : ""),
        "aria-current": on ? "page" : null
      }, [s.name]);
      a.addEventListener("click", function (e) {
        e.preventDefault();
        onPick(on ? "" : s.slug);
      });
      ul.appendChild(h("li", null, [a]));
    });
  }

  var api = {
    MIN_CODE_PERCENT: MIN_CODE_PERCENT,
    qualifies: qualifies,
    fromRow: fromRow,
    selectColumns: selectColumns,
    UNLOCK_KEY: UNLOCK_KEY
  };
  root.MintFindCodes = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;

  /* ---- Page ---- */
  if (!doc || !doc.getElementById) return;
  var rootEl = doc.getElementById("codes-results");
  if (!rootEl) return;

  var state = { rows: [], shop: "", q: "", shopsMode: "popular", shopQ: "", drawerQ: "", unlocked: isUnlocked() };
  try {
    var params = new URLSearchParams(root.location.search);
    state.shop = text(params.get("shop"));
    state.q = text(params.get("q"));
  } catch (e) { /* ignore */ }

  var qInput = doc.getElementById("codes-q");
  var shopQ = doc.getElementById("codes-shop-q");
  var drawerQ = doc.getElementById("codes-drawer-q");
  var shopList = doc.getElementById("codes-shop-list");
  var drawerList = doc.getElementById("codes-drawer-list");
  var drawer = doc.getElementById("codes-drawer");
  var shopsBtn = doc.querySelector(".codes-shops-btn");
  var banner = doc.getElementById("codes-preview-banner");
  var lastFocus = null;

  if (qInput && state.q) qInput.value = state.q;

  function visibleRows() {
    var q = state.q.toLowerCase();
    var shopQv = state.shopQ.toLowerCase();
    return state.rows.filter(function (r) {
      if (state.shop && r.shop_slug !== state.shop) return false;
      if (q) {
        var hay = (r.shop + " " + r.code + " " + r.description + " " + r.conditions).toLowerCase();
        if (hay.indexOf(q) === -1) return false;
      }
      if (shopQv && r.shop.toLowerCase().indexOf(shopQv) === -1 && r.shop_slug.indexOf(shopQv) === -1) return false;
      return true;
    });
  }

  function filteredShops(query) {
    var list = sortShops(shopsOf(state.rows), state.shopsMode);
    var q = String(query || "").toLowerCase();
    if (!q) return list;
    return list.filter(function (s) { return s.name.toLowerCase().indexOf(q) !== -1 || s.slug.indexOf(q) !== -1; });
  }

  function setShop(slug) {
    state.shop = slug || "";
    try {
      var url = new URL(root.location.href);
      if (state.shop) url.searchParams.set("shop", state.shop);
      else url.searchParams.delete("shop");
      if (state.q) url.searchParams.set("q", state.q);
      else url.searchParams.delete("q");
      root.history.replaceState({}, "", url.pathname + url.search);
    } catch (e) { /* ignore */ }
    closeDrawer();
    render();
    if (rootEl && rootEl.scrollIntoView) rootEl.scrollIntoView({ block: "start" });
  }

  function renderLists() {
    if (shopList) fillShopList(shopList, filteredShops(state.shopQ), state.shop, setShop);
    if (drawerList) fillShopList(drawerList, filteredShops(state.drawerQ || state.shopQ), state.shop, setShop);
  }

  function render() {
    renderLists();
    while (rootEl.firstChild) rootEl.removeChild(rootEl.firstChild);
    var rows = visibleRows();
    if (!rows.length) {
      rootEl.appendChild(emptyState());
      return;
    }
    var list = h("div", { class: "codes-grid" });
    rows.forEach(function (r) { list.appendChild(card(r)); });
    rootEl.appendChild(list);
  }

  function openDrawer() {
    if (!drawer) return;
    lastFocus = doc.activeElement;
    drawer.hidden = false;
    drawer.classList.add("is-open");
    if (shopsBtn) shopsBtn.setAttribute("aria-expanded", "true");
    doc.body.classList.add("codes-drawer-lock");
    var panel = drawer.querySelector(".codes-drawer-panel");
    root.setTimeout(function () {
      if (panel) panel.focus();
    }, 10);
  }

  function closeDrawer() {
    if (!drawer || drawer.hidden) return;
    drawer.classList.remove("is-open");
    drawer.hidden = true;
    if (shopsBtn) shopsBtn.setAttribute("aria-expanded", "false");
    doc.body.classList.remove("codes-drawer-lock");
    if (lastFocus && lastFocus.focus) lastFocus.focus();
  }

  if (shopsBtn) shopsBtn.addEventListener("click", function () {
    if (drawer && !drawer.hidden) closeDrawer();
    else openDrawer();
  });
  if (drawer) {
    drawer.addEventListener("click", function (e) {
      if (e.target && e.target.getAttribute && e.target.getAttribute("data-close")) closeDrawer();
    });
    var closeBtn = drawer.querySelector(".codes-drawer-close");
    if (closeBtn) closeBtn.addEventListener("click", closeDrawer);
    var seeAll = drawer.querySelector(".codes-drawer-all");
    if (seeAll) seeAll.addEventListener("click", function (e) {
      e.preventDefault();
      setShop("");
    });
  }
  doc.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeDrawer();
  });

  doc.querySelectorAll(".codes-tab").forEach(function (tab) {
    tab.addEventListener("click", function () {
      state.shopsMode = tab.getAttribute("data-shops") === "az" ? "az" : "popular";
      doc.querySelectorAll(".codes-tab").forEach(function (t) {
        var on = t === tab;
        t.classList.toggle("is-on", on);
        t.setAttribute("aria-selected", on ? "true" : "false");
      });
      renderLists();
    });
  });

  function bindSearch(input, key) {
    if (!input) return;
    var timer = 0;
    input.addEventListener("input", function () {
      root.clearTimeout(timer);
      timer = root.setTimeout(function () {
        state[key] = text(input.value);
        if (key === "q") {
          try {
            var url = new URL(root.location.href);
            if (state.q) url.searchParams.set("q", state.q);
            else url.searchParams.delete("q");
            root.history.replaceState({}, "", url.pathname + url.search);
          } catch (err) { /* ignore */ }
        }
        render();
      }, 80);
    });
  }
  bindSearch(qInput, "q");
  bindSearch(shopQ, "shopQ");
  bindSearch(drawerQ, "drawerQ");

  function rememberUnlock() {
    state.unlocked = true;
    try { root.localStorage.setItem(UNLOCK_KEY, "1"); } catch (e) { /* private mode: unlocked for this visit */ }
  }

  function closeGate() {
    var gate = doc.getElementById("codes-gate");
    if (!gate) return;
    gate.hidden = true;
    doc.body.classList.remove("codes-gate-lock");
  }

  function openGate() {
    if (state.unlocked) return;
    var gate = doc.getElementById("codes-gate");
    if (!gate) {
      gate = h("div", { id: "codes-gate", class: "codes-gate" });
      var backdrop = h("div", { class: "codes-gate-backdrop" });
      backdrop.addEventListener("click", closeGate);
      var panel = h("div", {
        class: "codes-gate-panel",
        role: "dialog",
        "aria-modal": "true",
        "aria-labelledby": "codes-gate-title"
      });
      panel.appendChild(h("h2", { id: "codes-gate-title", text: "Reveal the codes" }));
      panel.appendChild(h("p", { text: "Join the deals email and we\u2019ll show every code. Already signed up? Enter the same email address. We won\u2019t add you twice." }));
      var news = root.MintFindNewsletter;
      var host = h("div", { class: "codes-gate-form" });
      if (news && news.formMarkup) {
        /* "home" is one of the three sources the subscribers table accepts. */
        host.innerHTML = news.formMarkup("home");
        panel.appendChild(host);
        var form = host.querySelector("form");
        if (form) {
          form.setAttribute("data-codes-unlock", "1");
          form.setAttribute("aria-describedby", "codes-gate-title");
          if (news.bind) news.bind(form);
          /* The form was just opened, so a person can submit as soon as the box is ticked. */
          form.dataset.readyAt = String(Date.now() - 5000);
          form.addEventListener("mintfind-newsletter", function (e) {
            var status = e.detail && e.detail.status;
            if (status === "created" || status === "repeat") {
              rememberUnlock();
              closeGate();
              refresh(true);
            }
          });
        }
      } else {
        panel.appendChild(h("p", { text: "The deals email isn\u2019t available just now. Please try again later." }));
      }
      var cancel = h("button", { type: "button", class: "codes-gate-cancel", text: "Not now" });
      cancel.addEventListener("click", closeGate);
      panel.appendChild(cancel);
      gate.appendChild(backdrop);
      gate.appendChild(panel);
      doc.body.appendChild(gate);
    }
    gate.hidden = false;
    doc.body.classList.add("codes-gate-lock");
    var email = gate.querySelector('input[name="email"]');
    if (email && email.focus) email.focus();
  }

  doc.addEventListener("keydown", function (e) {
    if (e.key === "Escape") closeGate();
  });

  function refresh(includeCode) {
    return loadRows(includeCode).then(function (rows) {
      var now = new Date();
      state.rows = rows.filter(function (r) { return qualifies(r, now); });
      var anyExample = state.rows.some(function (r) { return r.example; }) || (!!previewRows() && isLocalHost());
      if (banner && anyExample) banner.hidden = false;
      render();
    }, function () {
      state.rows = [];
      render();
    });
  }

  refresh(state.unlocked);
})(typeof window !== "undefined" ? window : globalThis);
