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
  let expectedFound = false;
  let retiredFound = false;
  for (const file of readdirSync(distDir)) {
    if (!file.endsWith(".js")) continue;
    const source = readFileSync(join(distDir, file), "utf8");
    expectedFound ||= source.includes(expected);
    retiredFound ||= source.includes(retired);
  }
  assert.ok(expectedFound, "build-time Maps key not found in bundle");
  assert.ok(!retiredFound, "retired Maps key still embedded in bundle");
});
