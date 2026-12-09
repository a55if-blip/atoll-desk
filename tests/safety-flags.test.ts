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
