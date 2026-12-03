import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const landing = readFileSync(new URL('../src/components/PublicLandingPage.tsx', import.meta.url), 'utf8');
const experience = readFileSync(new URL('../src/components/HowItWorksExperience.tsx', import.meta.url), 'utf8');
const app = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');

test('public navigation anchors resolve to actual parent sections', () => {
  for (const id of ['platform', 'features', 'how-it-works', 'workspace', 'principles', 'method']) {
    assert.ok((landing + experience).includes('id="' + id + '"'), 'missing section #' + id);
  }
  for (const id of ['platform', 'features', 'how-it-works', 'workspace', 'principles']) {
    assert.ok(landing.includes('href="#' + id + '"'), 'missing public navigation link #' + id);
  }
});

test('feature workspace links target valid App module identifiers', () => {
  const moduleBlock = app.match(/const MODULE_TITLES:[\s\S]*?= \{([\s\S]*?)\n\};/);
  assert.ok(moduleBlock, 'App module title registry exists');
  const validModules = new Set(Array.from(moduleBlock[1].matchAll(/^\s*([a-z_]+):/gm), (match) => match[1]));
  const linkedModules = Array.from(landing.matchAll(/workspaceModule: '([a-z_]+)'/g), (match) => match[1]);
  assert.equal(linkedModules.length, 4, 'all four feature areas have a workspace destination');
  for (const moduleId of linkedModules) assert.ok(validModules.has(moduleId), 'unknown workspace module: ' + moduleId);
});

test('feature and explainer tabs expose complete keyboard and screen-reader relationships', () => {
  assert.match(landing, /role="tablist"/);
  assert.match(landing, /role="tab"[^>]*tabIndex=\{active \? 0 : -1\}/);
  assert.match(landing, /aria-labelledby=\{'feature-tab-' \+ activeFeature\}/);
  assert.match(landing, /event\.key === 'Home'/);
  assert.match(experience, /role="tablist"/);
  assert.match(experience, /aria-labelledby=\{'how-tab-' \+ activeView\}/);
  assert.match(experience, /event\.key === 'End'/);
});

test('workspace deep links preserve the requested module through the App parent', () => {
  assert.ok(landing.includes('/app?module='));
  assert.match(app, /new URLSearchParams\(window\.location\.search\)\.get\('module'\)/);
  assert.match(app, /Object\.prototype\.hasOwnProperty\.call\(MODULE_TITLES, requestedModule\)/);
});

test('public workspace directory links every registered module to a rendered workspace', () => {
  const moduleBlock = app.match(/const MODULE_TITLES:[\s\S]*?= \{([\s\S]*?)\n\};/);
  assert.ok(moduleBlock, 'App module title registry exists');
  const validModules = new Set(Array.from(moduleBlock[1].matchAll(/^\s*([a-z_]+):/gm), (match) => match[1]));
  const directory = landing.match(/const workspaceGroups = \[([\s\S]*?)\n\];/);
  assert.ok(directory, 'public workspace directory is defined');
  const directoryModules = Array.from(directory[1].matchAll(/\['[^']+', '([a-z_]+)'\]/g), (match) => match[1]);
  assert.equal(directoryModules.length, validModules.size, 'every registered module appears in the public directory');
  assert.deepEqual(new Set(directoryModules), validModules, 'directory and App module registry match exactly');
  for (const moduleId of directoryModules) {
    assert.ok(app.includes("activeModule === '" + moduleId + "'"), 'module has a rendered App view: ' + moduleId);
  }
  assert.ok(landing.includes("href={'/app?module=' + moduleId}"));
});
