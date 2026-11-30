import assert from "node:assert/strict";
import { test } from "node:test";

import {
  computeDeterministicHash,
  maskEmailRef,
  maskPhoneRef,
  resolveResortCode,
} from "../src/utils/msraEnquiryParser.ts";

test("maskPhoneRef keeps only last 4 digits", () => {
  assert.equal(maskPhoneRef("+960 912 345 678"), "******5678");
  assert.equal(maskPhoneRef("123"), "******0000");
});

test("maskEmailRef never returns the full local part", () => {
  const masked = maskEmailRef("guest.name@example.com");
  assert.equal(masked, "g***@example.com");
  assert.ok(!masked.includes("guest.name"));
  assert.equal(maskEmailRef("not-an-email"), "Unverified / Pending");
});

test("computeDeterministicHash is stable and prefixable", () => {
  const a = computeDeterministicHash("guest@example.com");
  const b = computeDeterministicHash("guest@example.com");
  assert.equal(a, b);
  assert.ok(a.startsWith("wa_"));
  assert.ok(
    computeDeterministicHash("guest@example.com", "g_").startsWith("g_"),
  );
  assert.notEqual(a, computeDeterministicHash("other@example.com"));
});

test("resolveResortCode maps known resorts and falls back", () => {
  assert.equal(resolveResortCode("One&Only Reethi Rah"), "OOR");
  assert.equal(resolveResortCode("Anantara Veli Maldives"), "VELI");
  assert.equal(resolveResortCode("Unknown Island Resort"), "UIR");
});
