(function () {
  "use strict";
  var season = window.MINTFIND_SALES_SEASON || {};
  var heading = document.getElementById("seo-heading");
  var intro = document.getElementById("seo-intro");
  if (heading && season.heading) heading.textContent = season.heading;
  if (intro && season.intro) intro.textContent = season.intro;

  var ORDER = [
    ["clothing", "Clothing & Shoes"],
    ["home", "Home & Furniture"],
    ["electricals", "Electricals"],
    ["jewellery", "Jewellery & Watches"],
    ["outdoor", "Outdoor & Camping"],
    ["travel", "Travel"],
    ["sports", "Sports & Fitness"],
    ["beauty", "Beauty & Hair"],
    ["office", "Office"]
  ];

  function amazon(d) {
    var a = window.MintFindAffiliate;
    if (a && a.isAmazonDeal && a.isAmazonDeal(d)) return true;
    var blob = [d.retailer, d.seller, d.url, d.affiliate_url, d.image, d.image_url].join(" ").toLowerCase();
    return blob.indexOf("amazon") !== -1;
  }

  function expired(d) {
    var raw = d.expires_at || d.expires;
    if (!raw) return false;
    var t = Date.parse(raw);
    return isFinite(t) && t < Date.now();
  }

  function saving(d) {
    var live = window.MintFindLive;
    if (live && live.savingPercent) return live.savingPercent(d);
    var n = Number(d.percent_off != null ? d.percent_off : d.discount_percent);
    return isFinite(n) ? n : null;
  }

  function qualifies(d) {
    var live = window.MintFindLive;
    if (!d || !live) return false;
    if (d.published === false) return false;
    if (!live.isShowable(d)) return false;
    if (amazon(d)) return false;
    if (expired(d)) return false;
    var pct = saving(d);
    return pct != null && pct >= 15;
  }

  function money(n) {
    var v = Number(n);
    if (!isFinite(v)) return "";
    return "£" + v.toFixed(2);
  }

  function checkedText(d) {
    var a = window.MintFindAffiliate;
    var day = d.checked_at;
    if (a && a.parseDay && a.formatDay && day) {
      var parsed = a.parseDay(day);
      if (parsed) return "Price checked " + a.formatDay(parsed);
    }
    return day ? "Price checked " + day : "";
  }

  function dealHref(d) {
    return d.slug ? "/deal/?s=" + encodeURIComponent(d.slug) : "/deal/?id=" + encodeURIComponent(d.id);
  }

  function render(rows) {
    var box = document.getElementById("sales-deals");
    var status = document.getElementById("sales-status");
    box.textContent = "";
    var shown = 0;
    ORDER.forEach(function (cat) {
      var list = rows.filter(function (d) {
        var live = window.MintFindLive;
        var key = live && live.categoryKeyOf ? live.categoryKeyOf(d) : d.category_key;
        return key === cat[0] && qualifies(d);
      }).sort(function (a, b) { return (saving(b) || 0) - (saving(a) || 0); }).slice(0, 3);
      if (!list.length) return;
      shown += list.length;
      var section = document.createElement("section");
      section.className = "seo-cat";
      section.setAttribute("data-category", cat[0]);
      var h = document.createElement("h2");
      h.textContent = cat[1];
      section.appendChild(h);
      var ul = document.createElement("ul");
      ul.className = "seo-deals";
      list.forEach(function (d) {
        var li = document.createElement("li");
        var a = document.createElement("a");
        a.href = dealHref(d);
        a.textContent = d.title || "Deal";
        li.appendChild(a);
        var meta = document.createElement("p");
        var bits = [];
        if (d.retailer) bits.push(d.retailer);
        if (d.now_price_gbp != null && !d.hide_price) bits.push(money(d.now_price_gbp));
        var pct = saving(d);
        if (pct != null) bits.push(Math.round(pct) + "% off");
        var chk = checkedText(d);
        if (chk) bits.push(chk);
        meta.textContent = bits.join(" · ");
        li.appendChild(meta);
        ul.appendChild(li);
      });
      section.appendChild(ul);
      box.appendChild(section);
    });
    status.textContent = shown ? "" : "There are no qualifying deals to show right now. Please check back soon.";
  }

  var live = window.MintFindLive;
  if (!live || !live.loadAll) {
    document.getElementById("sales-status").textContent = "Deals could not be loaded just now.";
    return;
  }
  live.loadAll(300).then(render).catch(function () {
    document.getElementById("sales-status").textContent = "Deals could not be loaded just now.";
  });
})();
