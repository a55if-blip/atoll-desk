import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { parseCsv, assignCatalogSubdomains, RESERVATIONS_DOMAIN } from "../src/utils/dataLoaders.ts";
import type { CatalogProperty } from "../src/types/atoll.ts";

function loadCatalog(): CatalogProperty[] {
  const base = new URL("../public/assets/aistudio/", import.meta.url);
  const groups: [string, "resort" | "hotel" | "guesthouse"][] = [
    ["resorts_bcee1d0d.csv", "resort"],
    ["hotels_36926d9b.csv", "hotel"],
    ["guesthouses_ed8d8882.csv", "guesthouse"],
  ];
  const all: CatalogProperty[] = [];
  // Minimal local mapping mirroring mapCsvToCatalog's required fields for the URL test.
  for (const [file, kind] of groups) {
    const rows = parseCsv(readFileSync(new URL(file, base), "utf8"));
    for (const r of rows) {
      const name = String(r["Name"] ?? "").trim();
      if (!name) continue;
      all.push({
        id: `${kind}-${String(r["#"] ?? "").trim()}`,
        index: Number(r["#"]) || 0,
        name,
        kind,
        atoll: String(r["Atoll"] ?? "Unspecified").trim(),
        island: String(r["Island"] ?? "—").trim(),
        rooms: Number(r["Rooms"]) || 0,
        beds: Number(r["Beds"]) || 0,
        phone: String(r["Phone"] ?? "").trim(),
        email: String(r["Email"] ?? "").trim(),
        operator: "",
        ownerLessee: "",
        state: "Operating",
        subdomainUrl: "",
      });
    }
  }
  return all;
}

test("every catalog record carries a unique subdomain on the registered company domain", () => {
  const catalog = loadCatalog();
  assert.equal(catalog.length, 1044, "expected 1,044 parsed records");
  const assigned = assignCatalogSubdomains(catalog);
  const urls = assigned.map((p) => p.subdomainUrl);
  assert.equal(new Set(urls).size, urls.length, "subdomain URLs must be unique");
  for (const url of urls) {
    assert.ok(url.startsWith("https://"), `not https: ${url}`);
    assert.ok(url.endsWith(`.${RESERVATIONS_DOMAIN}`), `wrong domain: ${url}`);
  }
  assert.equal(RESERVATIONS_DOMAIN, "reservationsandsales.com");
});

test("subdomain assignment is deterministic", () => {
  const first = assignCatalogSubdomains(loadCatalog()).map((p) => p.subdomainUrl);
  const second = assignCatalogSubdomains(loadCatalog()).map((p) => p.subdomainUrl);
  assert.deepEqual(first, second);
});

test('resort microsite hostnames are explicitly separate from tenant identity routing', () => {
  const policy = readFileSync(new URL('../docs/DOMAIN_ROUTING_POLICY.md', import.meta.url), 'utf8');
  assert.ok(policy.includes('platform-owned tenant namespace is `atolldesk.xyz`'));
  assert.ok(policy.includes('`reservationsandsales.com` remains the agency marketing domain'));
  assert.ok(policy.includes('do not establish tenant identity'));
});
