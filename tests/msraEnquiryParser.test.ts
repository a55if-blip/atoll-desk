import assert from "node:assert/strict";
import { test } from "node:test";

import {
  computeDeterministicHash,
  maskEmailRef,
  maskPhoneRef,
  resolveResortCode,
  parseMsraEnquiryBatch,
  buildMsraFollowUpPrompts,
} from "../src/utils/msraEnquiryParser.ts";

test("maskPhoneRef keeps only last 4 digits", () => {
  assert.equal(maskPhoneRef("+960 912 345 678"), "******5678");
  assert.equal(maskPhoneRef("123"), "Unverified / Pending");
  assert.equal(maskPhoneRef(""), "Unverified / Pending");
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


test('parseMsraEnquiryBatch captures numbered compact MSRA WhatsApp lead batches', () => {
  const batch = [
    'NEW RATE INQUIRIES — batch 4',
    '31) One&Only Reethi Rah — Ludovico Torri (Italy) | +39 333 123 4567 | ludovico@example.com | 27 Dec 2026–3 Jan 2027 | Beach Villa | 4 adults, 1 infant',
    '32) Veligandu — Sarah Kerr (UK) | +44 7700 900123 | sarah@example.com | 26 Feb–7 Mar 2028 | Sunset Ocean Villa | 2 adults',
    '33) Anantara Veli — Anna (Russia) | +7 999 123 4567 | anna@example.com | 11–18 Jan 2027 | Deluxe Over Water Pool Villa | 2 adults, 3 children',
  ].join('\n');
  const leads = parseMsraEnquiryBatch(batch);
  assert.equal(leads.length, 3);
  assert.equal(leads[0].resortCode, 'OOR');
  assert.equal(leads[0].fullName, 'Ludovico Torri');
  assert.equal(leads[0].country, 'Italy');
  assert.equal(leads[0].rawPhone, '+39 333 123 4567');
  assert.equal(leads[0].maskedPhone, '******4567');
  assert.equal(leads[0].checkIn, '2026-12-27');
  assert.equal(leads[0].checkOut, '2027-01-03');
  assert.equal(leads[0].nights, 7);
  assert.equal(leads[0].infants, 1);
  assert.equal(leads[1].checkIn, '2028-02-26');
  assert.equal(leads[1].checkOut, '2028-03-07');
  assert.equal(leads[2].checkIn, '2027-01-11');
  assert.equal(leads[2].checkOut, '2027-01-18');
  assert.equal(leads[2].children, 3);
  assert.ok(!leads[2].missingFields.includes('Preferred meal plan (BB/HB/FB/AI)'));
  assert.ok(leads[1].missingFields.includes('Preferred meal plan (BB/HB/FB/AI)'));
  assert.ok(!leads[0].missingFields.includes('Exact check-in & check-out dates'));
});


test('MSRA follow-up sequence is capped at four and asks child ages without asking meal plan', () => {
  const enquiry = parseMsraEnquiryBatch([
    '1) One&Only Reethi Rah — Guest Name (Italy) | +393331234567 | guest@example.com | 27 Dec 2026–3 Jan 2027 | Grand Beach Villa with Pool | 2 adults, 2 children',
  ].join('\n'))[0];
  const prompts = buildMsraFollowUpPrompts(enquiry);
  assert.equal(prompts.length, 4);
  assert.deepEqual(prompts.map((item) => item.step), ['Fact sheet & map', 'Official villa details', 'Villa confirmation', 'Children ages']);
  assert.ok(prompts[3].text.includes('2 children'));
  assert.ok(!prompts.some((item) => /meal plan/i.test(item.text)));
  const withoutChildren = buildMsraFollowUpPrompts({ ...enquiry, children: 0 });
  assert.equal(withoutChildren.length, 3);
  const linked = buildMsraFollowUpPrompts(enquiry, { factSheetUrl: 'https://example.test/fact-sheet', mapUrl: 'https://example.test/map', officialVillaUrl: 'https://example.test/villa' });
  assert.ok(linked[0].text.includes('https://example.test/fact-sheet'));
  assert.ok(linked[1].text.includes('https://example.test/villa'));
  const unsafe = buildMsraFollowUpPrompts(enquiry, { factSheetUrl: 'javascript:alert(1)', mapUrl: 'https://example.test/map', officialVillaUrl: 'http://example.test/villa' });
  assert.ok(!unsafe[0].text.includes('javascript:'));
  assert.ok(!unsafe[1].text.includes('http://example.test/villa'));
  const agesKnown = buildMsraFollowUpPrompts({ ...enquiry, notes: 'Children ages: 4 and 7 years' });
  assert.equal(agesKnown.length, 3);
});
