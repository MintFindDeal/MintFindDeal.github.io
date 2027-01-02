import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { renderDigest } from "../deals-digest.mjs";

const root = new URL("../../", import.meta.url);

test("deals email uses checked wording without old selection or checking claims", () => {
  const files = [
    "scripts/deals-digest.mjs", "scripts/send-deals-email.mjs",
    "scripts/build-weekly-email.mjs", "scripts/send-confirm-email.mjs",
    "scripts/build-confirm-email.mjs", "emails/digest.template.html",
    "emails/weekly.html", "emails/weekly.template.html",
    "emails/confirm.html", "emails/confirm.preview.html"
  ];
  for (const file of files) {
    assert.doesNotMatch(readFileSync(new URL(file, root), "utf8"), /hand[\s-]*(?:picked|checked)/i, file);
  }
  const deal = {
    id: "test", title: "Test item", retailer: "Test shop", category: "home",
    amazon: false, price: "£10.00", pct: 20, href: "https://example.com/",
    pageUrl: "https://mintfind.co.uk/deals/"
  };
  const many = renderDigest([deal, { ...deal, id: "test-2" }], { now: new Date("2027-01-01T12:00:00Z"), categories: [] });
  assert.ok(many.html.includes("2 UK deals, every one checked, starting at 15% off."));
  const one = renderDigest([deal], { now: new Date("2027-01-01T12:00:00Z"), categories: [] });
  assert.ok(one.html.includes("1 checked UK deal, starting at 15% off."));
});
