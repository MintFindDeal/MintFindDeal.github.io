#!/usr/bin/env node
/* Help button and panel: available on every website page, accessible, and never revealing codes. */
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join } from "node:path";
import vm from "node:vm";

const root = new URL("../../", import.meta.url).pathname;
const read = (p) => readFileSync(join(root, p), "utf8");
function htmlPages(dir = "", out = []) {
  for (const name of readdirSync(join(root, dir))) {
    if (["node_modules", ".git", "docs", "emails", "supabase", "scripts", "assets", "fonts"].includes(name)) continue;
    const rel = join(dir, name);
    if (statSync(join(root, rel)).isDirectory()) htmlPages(rel, out);
    else if (name.endsWith(".html")) out.push(rel);
  }
  return out;
}
const source = read("js/help.js");

function render() {
  let document;
  function node(tag) {
    const n = {
      tag, attrs: {}, children: [], listeners: {}, className: "", id: "", ownText: "", style: {}, open: false, hidden: false,
      setAttribute(k, v) { this.attrs[k] = String(v); if (k === "href") this.href = String(v); },
      getAttribute(k) { return k in this.attrs ? this.attrs[k] : null; },
      hasAttribute(k) { return k in this.attrs; },
      removeAttribute(k) { delete this.attrs[k]; },
      appendChild(c) { this.children.push(c); c.parent = this; return c; },
      addEventListener(k, f) { (this.listeners[k] ||= []).push(f); },
      fire(k, extra = {}) {
        const e = { key: "", target: this, button: 0, preventDefault() { this.defaultPrevented = true; }, stopPropagation() {}, ...extra };
        for (const f of this.listeners[k] || []) f(e);
        return e;
      },
      contains(other) { return all(this).includes(other); },
      closest(sel) {
        for (let c = this; c; c = c.parent) if (sel === "[hidden]" && c.hidden) return c;
        return null;
      },
      getClientRects() { return [1]; },
      querySelectorAll(sel) {
        if (sel === "nav, [role=navigation], [data-bottom-nav]") return [];
        return all(this).filter(c => c !== this && (
          (c.tag === "a" && c.href) || c.tag === "button" || c.tag === "summary"
        ));
      },
      focus() { document.activeElement = this; },
      showModal() { this.open = true; this.setAttribute("open", ""); },
      close() { this.open = false; this.removeAttribute("open"); },
      set textContent(v) { this.ownText = String(v); },
      get textContent() { return this.ownText + this.children.map(c => c.textContent).join(""); }
    };
    return n;
  }
  function all(n) { return [n, ...n.children.flatMap(all)]; }
  const body = node("body");
  body.classList = { add() {} };
  const html = node("html");
  document = {
    body, documentElement: html, readyState: "complete", activeElement: body,
    createElement: node, createElementNS: (_, tag) => node(tag),
    contains: n => all(body).includes(n),
    getElementById: id => all(body).find(n => n.id === id) || null,
    querySelectorAll: () => []
  };
  const location = { href: "https://mintfind.co.uk/", pathname: "/", search: "", origin: "https://mintfind.co.uk", hash: "" };
  const context = {
    document, URL, location, history: { replaceState() {} }, setTimeout,
    window: { innerHeight: 915, addEventListener() {} },
    getComputedStyle: () => ({})
  };
  class LocalURL extends URL {
    constructor(url, base) { super(url, base); }
  }
  context.URL = LocalURL;
  // Real anchor elements resolve href against the page; mirror that for the helper.
  const create = document.createElement;
  document.createElement = tag => {
    const n = create(tag);
    if (tag === "a") {
      let value = "";
      Object.defineProperty(n, "href", {
        get: () => value ? new URL(value, location.href).href : "",
        set: v => { value = String(v); }
      });
    }
    return n;
  };
  vm.runInNewContext(source, context);
  return { document, all: () => all(body), byId: id => document.getElementById(id) };
}

test("every website page loads the help script", () => {
  const pages = htmlPages();
  assert.equal(pages.length, 14);
  for (const p of pages) {
    const matches = read(p).match(/<script src="\/js\/help\.js\?v=[^"]+" defer>/g) || [];
    assert.equal(matches.length, 1, p);
  }
  const h = render();
  const b = h.byId("mf-help-button");
  assert.equal(b.tag, "button");
  assert.equal(b.getAttribute("aria-label"), "Help");
  assert.equal(b.getAttribute("aria-haspopup"), "dialog");
  assert.equal(b.getAttribute("aria-expanded"), "false");
  assert.equal(b.getAttribute("aria-controls"), "mf-help-dialog");
});

test("help dialog opens, traps focus, closes with Escape and returns focus", () => {
  const h = render();
  const b = h.byId("mf-help-button"), d = h.byId("mf-help-dialog");
  assert.equal(d.getAttribute("role"), "dialog");
  assert.equal(d.getAttribute("aria-modal"), "true");
  assert.equal(h.byId(d.getAttribute("aria-labelledby")).textContent, "How can we help?");
  b.focus();
  b.fire("click");
  assert.equal(d.open, true);
  assert.equal(b.getAttribute("aria-expanded"), "true");
  const close = h.all().find(n => n.getAttribute("aria-label") === "Close help");
  assert.equal(h.document.activeElement, close);

  d.fire("keydown", { key: "Tab", shiftKey: true });
  const summaries = h.all().filter(n => n.tag === "summary");
  assert.equal(summaries.length, 5);
  assert.equal(h.document.activeElement, summaries[summaries.length - 1]);
  d.fire("keydown", { key: "Tab" });
  assert.equal(h.document.activeElement, close);

  d.fire("keydown", { key: "Escape" });
  assert.equal(d.open, false);
  assert.equal(b.getAttribute("aria-expanded"), "false");
  assert.equal(h.document.activeElement, b);

  b.fire("click");
  close.fire("click");
  assert.equal(d.open, false);
  assert.equal(h.document.activeElement, b);
});

test("help links lead to existing pages and contact by email", () => {
  const h = render();
  const links = h.all().filter(n => n.tag === "a").map(n => n.href);
  assert.equal(links.length, 8);
  assert.ok(links.includes("mailto:hello@mintfind.co.uk"));
  assert.ok(links.includes("https://mintfind.co.uk/codes/"));
  assert.ok(links.includes("https://mintfind.co.uk/deals/?category=travel&tab=flights"));
  assert.ok(links.includes("https://mintfind.co.uk/deals/?category=travel&tab=car_hire"));
  for (const link of links.filter(l => l.startsWith("https:"))) {
    const u = new URL(link);
    const file = u.pathname.slice(1) + "index.html";
    assert.ok(existsSync(join(root, file)), link);
    if (u.hash) assert.ok(read(file).includes('id="' + u.hash.slice(1) + '"'), link);
  }
});

test("help contains no discount codes and makes no network requests", () => {
  const h = render();
  const text = h.byId("mf-help-dialog").textContent;
  // Upper-case promotional tokens, common code wording and code-revealing endpoints must not appear.
  assert.doesNotMatch(text, /\b(?:[A-Z]{2,}\d[A-Z0-9]*|\d+[A-Z]{2,}[A-Z0-9]*|[A-Z0-9]{3,}[-_][A-Z0-9]{2,})\b/);
  const upper = text.match(/\b[A-Z]{4,}\b/g) || [];
  assert.deepEqual([...new Set(upper)].filter(w => !["RRP", "MintFind"].includes(w)), []);
  assert.doesNotMatch(source, /\b(fetch|XMLHttpRequest|sendBeacon|WebSocket|localStorage|sessionStorage|gtag|dataLayer)\b/);
  assert.doesNotMatch(source.replace("http://www.w3.org/2000/svg", ""), /https?:\/\//);
  assert.doesNotMatch(source, /\/rest\/v1|discount_codes|codes\.js/);
  const conversation = h.byId("mf-help-conversation");
  assert.equal(conversation.hidden, true);
  assert.equal(conversation.children.length, 0);
  const body = conversation.parent;
  assert.ok(body.children.indexOf(conversation) < body.children.findIndex(n => n.className === "mf-help-links"));
});
