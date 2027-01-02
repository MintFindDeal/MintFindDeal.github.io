/* Country eSIM pages. Add a country by copying esim/spain and adding a config entry.
   Prices: live public.airalo_prices, then assets/airalo-esim.json. Hide a list older than 3 London days. */
(function () {
  "use strict";

  var COUNTRIES = {
    spain: { name: "Spain", airaloSlug: "spain", yesimSlug: "spain" }
    /* Later: france, portugal, italy, greece, turkey, united-states (usa). */
  };

  var TP_MARKER = "832656";
  var TP_TRS = "628065";
  var PARTNERS = {
    airalo: { p: "8310", campaign_id: "541" },
    yesim: { p: "5998", campaign_id: "224" }
  };

  function tpWrap(partner, url) {
    var c = PARTNERS[partner];
    return "https://tp.media/r?campaign_id=" + encodeURIComponent(c.campaign_id) +
      "&marker=" + TP_MARKER + "&p=" + encodeURIComponent(c.p) + "&trs=" + TP_TRS +
      "&u=" + encodeURIComponent(url);
  }

  function londonToday() {
    var parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date());
    var get = function (t) { return parts.filter(function (p) { return p.type === t; })[0].value; };
    return Date.parse(get("year") + "-" + get("month") + "-" + get("day") + "T00:00:00Z");
  }

  function fresh(data) {
    if (!data || !/^\d{4}-\d{2}-\d{2}$/.test(data.checked || "")) return false;
    var date = Date.parse(data.checked + "T00:00:00Z");
    if (!isFinite(date) || new Date(date).toISOString().slice(0, 10) !== data.checked) return false;
    var age = (londonToday() - date) / 86400000;
    return age >= 0 && age <= 3;
  }

  function read(url, options, cached) {
    var ctrl = typeof AbortController === "function" ? new AbortController() : null;
    var opts = Object.assign({ credentials: "omit" }, options || {});
    if (ctrl) opts.signal = ctrl.signal;
    return new Promise(function (resolve, reject) {
      var timer = setTimeout(function () { if (ctrl) ctrl.abort(); reject(new Error("unavailable")); }, cached ? 3000 : 8000);
      Promise.resolve().then(function () { return fetch(url, opts); }).then(function (r) {
        if (!r.ok) throw new Error("unavailable");
        return r.json();
      }).then(function (body) {
        var data = cached ? (Array.isArray(body) && body[0] ? body[0].data : null) : body;
        if (!data || data.currency !== "GBP" || !data.countries || typeof data.countries !== "object" || Array.isArray(data.countries) || !fresh(data)) throw new Error("unavailable");
        clearTimeout(timer);
        resolve(data);
      }).catch(function (err) { clearTimeout(timer); reject(err); });
    });
  }

  function load() {
    var cfg = window.MINTFIND_CONFIG;
    var cached = Promise.reject(new Error("no cache"));
    cached.catch(function () {});
    if (cfg && cfg.SUPABASE_URL && cfg.SUPABASE_ANON_KEY) {
      var headers = { apikey: cfg.SUPABASE_ANON_KEY, Accept: "application/json" };
      if (String(cfg.SUPABASE_ANON_KEY).indexOf("sb_publishable_") !== 0) headers.Authorization = "Bearer " + cfg.SUPABASE_ANON_KEY;
      cached = read(String(cfg.SUPABASE_URL).replace(/\/+$/, "") + "/rest/v1/airalo_prices?id=eq.1&select=data", { headers: headers }, true);
    }
    return cached.catch(function () {
      return read("/assets/airalo-esim.json?v=20270102c", {}, false);
    });
  }

  function dateText(value) {
    var p = value.split("-");
    var months = ["January","February","March","April","May","June","July","August","September","October","November","December"];
    return Number(p[2]) + " " + months[Number(p[1]) - 1] + " " + p[0];
  }

  function money(pence) {
    return "£" + (Number(pence) / 100).toFixed(2);
  }

  function countryKey(data, slug) {
    var keys = Object.keys(data.countries);
    for (var i = 0; i < keys.length; i++) {
      if (keys[i] === slug) return keys[i];
      var name = String(data.countries[keys[i]].name || "").toLowerCase().replace(/ /g, "-");
      if (name === slug) return keys[i];
    }
    return null;
  }

  function render(country, data) {
    var box = document.getElementById("esim-plans");
    var status = document.getElementById("esim-status");
    var key = countryKey(data, country.airaloSlug);
    var entry = key && data.countries[key];
    var plans = entry && Array.isArray(entry.plans) ? entry.plans : [];
    box.textContent = "";
    if (!plans.length) {
      status.textContent = "Spain eSIM prices are not available to show just now. You can still check current plans on Airalo.";
      return;
    }
    status.textContent = "Prices checked " + dateText(data.checked) + ".";
    var list = document.createElement("ul");
    list.className = "seo-plans";
    plans.forEach(function (p) {
      var li = document.createElement("li");
      var url = "https://www.airalo.com/" + key + "-esim/" + p[3] + "?currency=GBP";
      var title = document.createElement("p");
      title.className = "seo-plan-title";
      title.textContent = p[0] + " for " + p[1] + " days, " + money(p[2]);
      var meta = document.createElement("p");
      meta.className = "seo-plan-meta";
      meta.textContent = "Checked " + dateText(data.checked);
      var a = document.createElement("a");
      a.href = tpWrap("airalo", url);
      a.rel = "sponsored noopener";
      a.target = "_blank";
      a.textContent = "See plan on Airalo ";
      var ad = document.createElement("span");
      ad.className = "ad-label";
      ad.textContent = "Ad";
      a.appendChild(ad);
      li.appendChild(title);
      li.appendChild(meta);
      li.appendChild(a);
      list.appendChild(li);
    });
    box.appendChild(list);

  }

  var page = (document.querySelector("[data-esim-country]") || {}).getAttribute ? document.querySelector("[data-esim-country]").getAttribute("data-esim-country") : "spain";
  var country = COUNTRIES[page];
  if (!country) return;
  var yesim = document.getElementById("yesim-link");
  if (yesim) yesim.href = tpWrap("yesim", "https://yesim.app/country/" + country.yesimSlug + "/");

  load().then(function (data) { render(country, data); }).catch(function () {
    var status = document.getElementById("esim-status");
    if (status) status.textContent = "Spain eSIM prices are not available to show just now. Prices older than 3 days are hidden.";
  });

  window.MintFindEsimCountries = COUNTRIES;
})();
