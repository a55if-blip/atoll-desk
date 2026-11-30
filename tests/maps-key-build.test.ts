import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { test } from "node:test";

const expected = process.env.VITE_GOOGLE_MAPS_API_KEY || "";
const retired = process.env.RETIRED_MAPS_KEY || "";
const distDir = new URL("../dist/assets/", import.meta.url).pathname;

test("frontend bundle embeds the build-time Maps key and not the retired key", () => {
  assert.ok(
    expected,
    "VITE_GOOGLE_MAPS_API_KEY must be set for this verification",
  );
  assert.ok(retired, "RETIRED_MAPS_KEY must be set for this verification");
  const keyPattern = /AIza[0-9A-Za-z_-]{20,}/g;
  const found = new Set<string>();
  for (const file of readdirSync(distDir)) {
    if (!file.endsWith(".js")) continue;
    const source = readFileSync(join(distDir, file), "utf8");
    for (const match of source.matchAll(keyPattern)) found.add(match[0]);
  }
  assert.ok(found.has(expected), "build-time Maps key not found in bundle");
  assert.ok(!found.has(retired), "retired Maps key still embedded in bundle");
});
