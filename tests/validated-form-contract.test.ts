import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const root = new URL('../src/components/', import.meta.url);
const component = readFileSync(new URL('../src/components/ValidatedForm.tsx', import.meta.url), 'utf8');

function componentFiles(dir: URL): string[] {
  const path = decodeURIComponent(dir.pathname);
  return readdirSync(path, { withFileTypes: true }).flatMap((entry) => {
    const full = join(path, entry.name);
    if (entry.isDirectory()) return componentFiles(new URL(entry.name + '/', dir));
    return entry.isFile() && entry.name.endsWith('.tsx') ? [full] : [];
  });
}

test('ValidatedForm owns native validation and provides an accessible error summary', () => {
  assert.match(component, /noValidate/);
  assert.match(component, /checkValidity\(\)/);
  assert.match(component, /querySelectorAll<HTMLElement>\(['"]:invalid['"]\)/);
  assert.match(component, /invalidFields\[0\]\?\.focus\(\)/);
  assert.match(component, /role="alert"/);
  assert.match(component, /aria-invalid/);
});

test('product modules use the canonical validated form rather than native form elements', () => {
  const files = componentFiles(root).filter((path) => !path.endsWith('/ValidatedForm.tsx'));
  for (const file of files) {
    const source = readFileSync(file, 'utf8');
    assert.doesNotMatch(source, /<form(?=\s|>)/, file + ' has a native form outside the canonical owner');
    assert.doesNotMatch(source, /<\/form>/, file + ' closes a native form outside the canonical owner');
  }
});
