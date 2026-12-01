import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const read = (p: string) =>
  readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

test("WhatsApp manager keeps outbound draft-only and PII/QR persistence off", () => {
  const src = read("src/server/whatsappWebManager.ts");
  for (const flag of [
    "human_approved_to_send: false",
    "raw_contact_persisted: false",
    "qr_persisted_to_db: false",
  ]) {
    assert.ok(src.includes(flag), `missing safety flag: ${flag}`);
  }
  assert.ok(!/human_approved_to_send:\s*true/.test(src));
  assert.ok(!/raw_contact_persisted:\s*true/.test(src));
  assert.ok(!/qr_persisted_to_db:\s*true/.test(src));
});

test("AdsChannelsModule keeps global ads_enabled lock PAUSED", () => {
  const src = read("src/components/AdsChannelsModule.tsx");
  assert.ok(src.includes("ads_enabled = false"));
  assert.ok(src.includes("PAUSED Lock"));
});

test("WhatsAppConnect is wired into WhatsAppLayerModule", () => {
  const module = read("src/components/WhatsAppLayerModule.tsx");
  assert.ok(module.includes("import { WhatsAppConnect }"));
  assert.ok(module.includes("<WhatsAppConnect"));
});

test("all DB repositories route through the shared db pool", () => {
  for (const f of [
    "src/db/financeRepository.ts",
    "src/db/repositories.ts",
    "src/db/users.ts",
    "src/db/whatsappIntelRepository.ts",
  ]) {
    const src = read(f);
    assert.match(
      src,
      /from\s+["']\.\/index\.ts["']/,
      `${f} does not use shared db index`,
    );
  }
  const index = read("src/db/index.ts");
  assert.ok(index.includes("from '../lib/db.ts'"));
});

test("new enquiry capture never invents a guest phone number", () => {
  const src = read("src/components/EnquiriesQuotesModule.tsx");
  assert.ok(src.includes("guestPhone: guestPhone.trim()"));
  assert.ok(!src.includes("+44 7700 900412"));
});

test("MSRA WhatsApp intake does not guess a sales property, villa, or meal plan", () => {
  const src = read("src/components/WhatsAppLayerModule.tsx");
  assert.ok(!src.includes("matchedProp = properties[0]"));
  assert.ok(!src.includes("mealPlan: 'HB',\n              assignedTo: 'Mohamed Asif"));
});


test("WhatsApp intake records server receipt time and refreshes uncached live data", () => {
  const server = read("server.ts");
  const repository = read("src/db/whatsappIntelRepository.ts");
  const module = read("src/components/WhatsAppLayerModule.tsx");
  assert.ok(server.includes("const serverReceivedAt = new Date()"));
  assert.ok(server.includes("receivedAt: serverReceivedAt"));
  assert.ok(repository.includes("createdAt: payload.receivedAt"));
  assert.ok(repository.includes("receivedAt: ex.createdAt.toISOString()"));
  assert.ok(module.includes("cache: 'no-store'"));
  assert.ok(module.includes("window.setInterval"));
  assert.ok(module.includes("timeZone: 'Indian/Maldives'"));
});


test("WhatsApp connection remains visibly disabled until OpenPGP session storage is ready", () => {
  const manager = read("src/server/whatsappWebManager.ts");
  const panel = read("src/components/WhatsAppWebQrPanel.tsx");
  assert.ok(manager.includes("openPgpSessionStoreReady: isWhatsAppOpenPgpSessionStoreConfigured()"));
  assert.ok(manager.includes("createOpenPgpWhatsAppAuthState"));
  assert.equal(manager.includes("useMultiFileAuthState"), false);
  assert.ok(panel.includes("waStatus?.guards.openPgpSessionStoreReady === true"));
  assert.ok(panel.includes("disabled={busyAction !== null || !whatsappConnectionReady}"));
  assert.ok(panel.includes("Pairing disabled — OpenPGP required"));
});

test("all WhatsApp API responses are explicitly non-cacheable", () => {
  const server = read("server.ts");
  assert.ok(server.includes("Cache-Control', 'private, no-store, max-age=0"));
  assert.ok(server.includes("Pragma', 'no-cache"));
  assert.ok(server.includes("Expires', '0"));
});

test('enquiry pipeline remains render-safe with an empty property catalog', () => {
  const source = readFileSync('src/components/EnquiriesQuotesModule.tsx', 'utf8');
  assert.ok(source.includes('const firstProperty = properties[0];'));
  assert.ok(source.includes("firstProperty?.id ?? ''"));
  assert.match(source, /selectedProp\?\.rooms/);
  assert.match(source, /selectedProp\.rooms\.length === 0/);
  assert.match(source, /no property or room will be guessed/i);
});
