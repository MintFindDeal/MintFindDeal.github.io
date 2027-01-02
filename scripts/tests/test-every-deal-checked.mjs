import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { join } from "node:path";

const root = new URL("../../", import.meta.url).pathname;

test("the site has no claims that deals are manually checked or selected by hand", () => {
  const files = execFileSync("git", ["ls-files", "-co", "--exclude-standard", "-z"], { cwd: root, encoding: "utf8" })
    .split("\0").filter(Boolean);
  assert.ok(files.includes("index.html"));
  assert.ok(files.includes("site.webmanifest"));
  const banned = /hand[\s\-‐‑–—_]*(?:checked|picked)/i;
  for (const file of new Set(files)) {
    if (file.startsWith("supabase/")) continue;
    let buf;
    try { buf = readFileSync(join(root, file)); } catch (e) { if (e.code === "ENOENT") continue; throw e; }
    if (buf.includes(0)) continue;
    assert.ok(!banned.test(buf.toString("utf8")), file + " contains old wording");
  }
});
