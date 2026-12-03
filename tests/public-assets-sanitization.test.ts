import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const assetDir = new URL('../public/assets/aistudio/', import.meta.url);
const contactHeaders = new Set(['phone', 'fax', 'email', 'resort phone', 'resort fax', 'resort email', 'operator', 'owner/lesse', 'management']);

test('public property catalogue CSVs exclude direct contact and owner/operator fields', () => {
  const files = readdirSync(assetDir).filter((name) => name.endsWith('.csv'));
  assert.ok(files.length >= 3);
  for (const file of files) {
    const header = readFileSync(new URL(file, assetDir), 'utf8').split(/\r?\n/, 1)[0];
    const columns = header.split(',').map((value) => value.trim().toLowerCase());
    for (const forbidden of contactHeaders) assert.ok(!columns.includes(forbidden), `${file} exposes ${forbidden}`);
  }
});

test('WhatsApp playbook and project handoff notes are absent from the public asset tree', () => {
  const files = readdirSync(assetDir);
  assert.ok(!files.some((name) => /whatsapp|playbook|handoff|project/i.test(name)));
});

test('production build output does not contain private playbook artifacts', () => {
  const distDir = new URL('../dist/', import.meta.url);
  if (!existsSync(distDir)) return;
  const scan = (directory: URL): string[] => readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = new URL(entry.name + (entry.isDirectory() ? '/' : ''), directory);
    return entry.isDirectory() ? scan(path) : [entry.name];
  });
  const names = scan(distDir).join('\n');
  assert.ok(!/whatsapp_sales_playbook|project_handoff_note|playbook/i.test(names));
});
