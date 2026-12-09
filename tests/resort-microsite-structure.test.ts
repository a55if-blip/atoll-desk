import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const component = readFileSync(
  new URL("../src/components/ResortMicrositeModule.tsx", import.meta.url),
  "utf8"
);
const doc = readFileSync(
  new URL("../docs/RESORT_SUBDOMAIN_MICROSITE.md", import.meta.url),
  "utf8"
);

test("candidate microsite has the reference structural tabs", () => {
  for (const label of ["Overview", "Villas & Residences", "Dining", "Experiences", "Rates & Offers", "Contact"]) {
    assert.ok(component.includes(label), `missing tab: ${label}`);
  }
});

test("Rates & Offers tab is explicitly not presented as live inventory", () => {
  assert.ok(component.includes("Candidate microsite template"), "missing candidate banner");
  assert.ok(
    component.includes("must not be used for quotations or guest commitments"),
    "missing live-data disclaimer"
  );
  assert.ok(component.includes("draft-only") || component.includes("human-prepared quote"), "missing draft-only note");
  assert.ok(!component.includes("Confirmed live inventory"), "must not claim confirmed live inventory");
});

test("documentation records the reference site's actual enquiry-only behaviour", () => {
  assert.ok(doc.includes("enquiry form"), "reference behaviour not recorded");
  assert.ok(doc.includes("does **not** expose live rates"), "correction not recorded");
  assert.ok(doc.includes("No DNS"), "infra restriction not recorded");
});
