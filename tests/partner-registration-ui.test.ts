import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const moduleSource = readFileSync(new URL('../src/components/PartnerPlatformModule.tsx', import.meta.url), 'utf8');
const appSource = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
const landingSource = readFileSync(new URL('../src/components/PublicLandingPage.tsx', import.meta.url), 'utf8');

test('partner platform module provides a verified first-time registration form', () => {
  assert.match(moduleSource, /Partner workspace registration/);
  assert.match(moduleSource, /name="displayName"/);
  assert.match(moduleSource, /name="slug"/);
  assert.match(moduleSource, /name="whatsappE164"/);
  assert.match(moduleSource, /api\('\/api\/partners\/register', 'POST'/);
  assert.match(moduleSource, /pending_setup/);
});

test('pending partner setup displays the requested hostname and platform-controlled next steps', () => {
  assert.match(moduleSource, /onboarding\.workspace\?\.hostname/);
  assert.match(moduleSource, /onboarding\.nextSteps/);
  assert.match(moduleSource, /api\('\/api\/partners\/onboarding', 'PATCH'/);
  assert.match(moduleSource, /does not activate/i);
  assert.match(moduleSource, /Open partner workspace/);
});

test('first-time registration is available only in an isolated onboarding view after sign-in', () => {
  assert.match(appSource, /partnerOnboardingOnly/);
  assert.match(appSource, /\/api\/partners\/onboarding/);
  assert.match(appSource, /PartnerPlatformModule getIdToken/);
  assert.match(appSource, /Your sign-in session could not be verified/);
  assert.ok(appSource.indexOf('if (partnerOnboardingOnly)') < appSource.indexOf('/* Desktop Sidebar */'));
  assert.match(landingSource, /\/app\?module=partner_platform/);
});

test('platform dashboard directs new partners to self-registration and labels legacy creation as an exception', () => {
  assert.match(moduleSource, /Manual exception: partner provisioning/);
  assert.match(moduleSource, /New partners should register themselves/);
  assert.match(appSource, /register a partner business/);
});
