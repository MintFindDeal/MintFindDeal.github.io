/* Confirm or unsubscribe from the weekly deals email.
   The page only sends the token from the link to a public RPC. It never
   receives the address, and it does not talk to Brevo. */
(function () {
  var UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

  function path() {
    return (location.pathname || "/").replace(/\/+$/, "") || "/";
  }

  function mode() {
    var p = path();
    if (p === "/confirm") return "confirm";
    if (p === "/unsubscribe") return "unsubscribe";
    return null;
  }

  function tokenFromUrl() {
    try {
      return new URLSearchParams(location.search).get("t") || "";
    } catch (e) {
      return "";
    }
  }

  function config() {
    var c = window.MINTFIND_CONFIG || {};
    var url = String(c.SUPABASE_URL || "").replace(/\/+$/, "");
    var key = c.SUPABASE_ANON_KEY || "";
    if (!url || !key) return null;
    return { url: url, key: key };
  }

  function setCopy(titleId, bodyId, actionsId, title, body) {
    var h = document.getElementById(titleId);
    var p = document.getElementById(bodyId);
    var a = document.getElementById(actionsId);
    if (h) h.textContent = title;
    if (p) p.innerHTML = body;
    if (a) a.hidden = false;
  }

  function go(href) {
    location.replace(href);
  }

  function callRpc(name, token) {
    var cfg = config();
    if (!cfg) return Promise.reject(new Error("missing_config"));
    return fetch(cfg.url + "/rest/v1/rpc/" + name, {
      method: "POST",
      headers: {
        apikey: cfg.key,
        Authorization: "Bearer " + cfg.key,
        Accept: "application/json",
        "Content-Type": "application/json"
      },
      body: JSON.stringify({ token: token })
    }).then(function (res) {
      if (!res.ok) throw new Error("rpc_" + res.status);
      return res.json();
    });
  }

  var kind = mode();
  if (!kind) return;

  var token = tokenFromUrl();
  if (!UUID.test(token)) {
    if (kind === "confirm") {
      go("/confirm-failed/");
      return;
    }
    setCopy(
      "unsub-title",
      "unsub-body",
      "unsub-actions",
      "We couldn’t use that link.",
      "The unsubscribe link is missing or no longer valid. If you still receive the weekly email, write to <a href=\"mailto:hello@mintfind.co.uk\">hello@mintfind.co.uk</a> and we will take you off the list."
    );
    return;
  }

  if (kind === "confirm") {
    callRpc("confirm_subscription", token).then(function (result) {
      if (result === "confirmed" || result === "already") {
        go("/subscribed/");
        return;
      }
      go("/confirm-failed/");
    }).catch(function () {
      go("/confirm-failed/");
    });
    return;
  }

  callRpc("unsubscribe_subscription", token).then(function (result) {
    if (result === "unsubscribed" || result === "already") {
      setCopy(
        "unsub-title",
        "unsub-body",
        "unsub-actions",
        "You’re unsubscribed.",
        "You will not receive the weekly deals email. If you change your mind, you can sign up again on the home page."
      );
      return;
    }
    setCopy(
      "unsub-title",
      "unsub-body",
      "unsub-actions",
      "We couldn’t use that link.",
      "The unsubscribe link is missing or no longer valid. If you still receive the weekly email, write to <a href=\"mailto:hello@mintfind.co.uk\">hello@mintfind.co.uk</a> and we will take you off the list."
    );
  }).catch(function () {
    setCopy(
      "unsub-title",
      "unsub-body",
      "unsub-actions",
      "We couldn’t update that just now.",
      "Please try the link again in a little while, or write to <a href=\"mailto:hello@mintfind.co.uk\">hello@mintfind.co.uk</a> and we will take you off the list."
    );
  });
})();
