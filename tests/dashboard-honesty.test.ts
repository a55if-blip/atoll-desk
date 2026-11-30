import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const overview = readFileSync(new URL("../src/components/OverviewModule.tsx", import.meta.url), "utf8");
const app = readFileSync(new URL("../src/App.tsx", import.meta.url), "utf8");

test("dashboard discloses that KPI data is seeded and not production-verified", () => {
  assert.ok(overview.includes("Candidate data notice"), "missing candidate data notice");
  assert.ok(overview.includes("not verified production state"), "missing provenance warning");
  assert.ok(overview.includes("docs/FINANCIAL_PROVENANCE_REPORT.md"), "missing provenance report link");
});

test("acceptance gate is labelled as a local precheck, not a production test run", () => {
  assert.ok(overview.includes("Acceptance Gate (Local Precheck)"), "gate still labelled as production readiness");
  assert.ok(overview.includes("not a staging or production test run"), "missing staging disclaimer");
  assert.ok(overview.includes("Run Local Acceptance Precheck"), "button still claims to run the acceptance suite");
  assert.ok(app.includes("Executed local acceptance precheck"), "audit still claims a production suite run");
  assert.ok(!app.includes("All production invariants verified green."), "stale green claim remains");
});

test("milestone evidence documents are present", () => {
  for (const name of [
    "docs/FINANCIAL_PROVENANCE_REPORT.md",
    "docs/ACCEPTANCE_INVARIANT_REGISTRY.md",
    "docs/PR17_REVIEW_STATUS.md",
  ]) {
    const content = readFileSync(new URL(`../${name}`, import.meta.url), "utf8");
    assert.ok(content.length > 200, `${name} is missing or empty`);
  }
});
