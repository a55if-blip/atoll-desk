import test from 'node:test';
import assert from 'node:assert/strict';
import { getPartnerWorkspaceSlug, resolveAtollDeskRoute } from '../src/utils/publicRouting';

test('platform apex and www root serve the public landing page', () => {
  assert.equal(resolveAtollDeskRoute('atolldesk.xyz', '/'), 'public');
  assert.equal(resolveAtollDeskRoute('www.atolldesk.xyz', '/'), 'public');
  assert.equal(resolveAtollDeskRoute('ATOLLDESK.XYZ', '/'), 'public');
});

test('private workspace routes remain behind the authentication gate', () => {
  assert.equal(resolveAtollDeskRoute('atolldesk.xyz', '/app'), 'workspace');
  assert.equal(resolveAtollDeskRoute('atolldesk.xyz', '/app/'), 'workspace');
  assert.equal(resolveAtollDeskRoute('atolldesk.xyz', '/app/readiness'), 'workspace');
});

test('partner and service hosts keep their workspace root', () => {
  assert.equal(resolveAtollDeskRoute('reservationsandsales.com', '/'), 'workspace');
  assert.equal(resolveAtollDeskRoute('reservationsandsales.atolldesk.xyz', '/'), 'workspace');
  assert.equal(resolveAtollDeskRoute('atoll-desk-rhiad5tcea-uw.a.run.app', '/'), 'workspace');
});

test('marketing-host subpages are public unless they are under /app', () => {
  assert.equal(resolveAtollDeskRoute('atolldesk.xyz', '/about'), 'public');
  assert.equal(resolveAtollDeskRoute('atolldesk.xyz', '/app/anything'), 'workspace');
});

test('partner workspace slug is parsed only from the explicit /app route', () => {
  assert.equal(getPartnerWorkspaceSlug('/app/partner/reservationsandsales'), 'reservationsandsales');
  assert.equal(getPartnerWorkspaceSlug('/app/partner/ReservationsAndSales/'), 'reservationsandsales');
  assert.equal(getPartnerWorkspaceSlug('/app/partner/reservationsandsales/extra'), null);
  assert.equal(getPartnerWorkspaceSlug('/partner/reservationsandsales'), null);
  assert.equal(getPartnerWorkspaceSlug('/app/partner/%2Fadmin'), null);
  assert.equal(getPartnerWorkspaceSlug('/app/partner/../admin'), null);
});
