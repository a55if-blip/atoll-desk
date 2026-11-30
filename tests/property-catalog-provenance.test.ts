import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseCsv } from "../src/utils/dataLoaders.ts";

// These are counts of records in shipped asset files, NOT verified live registry counts.
const assets = [
  { file: "resorts_bcee1d0d.csv", min: 100 },
  { file: "hotels_36926d9b.csv", min: 10 },
  { file: "guesthouses_ed8d8882.csv", min: 100 },
];

test("shipped property CSVs are reachable on disk and parse to non-empty record sets", () => {
  let total = 0;
  for (const { file, min } of assets) {
    const text = readFileSync(
      new URL(`../public/assets/aistudio/${file}`, import.meta.url),
      "utf8"
    );
    const rows = parseCsv(text);
    assert.ok(rows.length >= min, `${file} parsed only ${rows.length} records (expected >= ${min})`);
    total += rows.length;
  }
  assert.ok(total > 1000, `total parsed records ${total} is unexpectedly low`);
});

test("portfolio reconciliation document records the unresolved count dispute", () => {
  const doc = readFileSync(
    new URL("../docs/PROPERTY_PORTFOLIO_RECONCILIATION.md", import.meta.url),
    "utf8"
  );
  assert.ok(doc.includes("849"), "guesthouse CSV count not recorded");
  assert.ok(doc.includes("886"), "disputed portfolio figure not recorded");
  assert.ok(doc.includes("Do not declare 849 or 886 correct"), "reconciliation caveat missing");
});
