import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MINISTRY_REGISTER_URL,
  MINISTRY_FACILITY_CATEGORIES,
  extractMinistryCsvUrl,
  extractMinistryCsvUrlFromHtml,
  collectMinistryCatalog,
  parseMinistryCsv,
  parseMinistryFacilities,
} from '../src/server/ministryCatalogSync.ts';

test('Ministry register parser extracts property facts and strips markdown links', () => {
  const markdown = [
    '## Registered Facilities',
    '',
    '| Photo | Name | Location | Beds | Rooms | Operating | Operator |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    '| [photo](https://example.com/a.jpg) | [Baros Maldives](https://example.com/baros) | Kaafu. Baros | [150](#) | [75](#) | [Yes](#) | Universal Enterprises Pvt Ltd |',
    '| [photo](#) | [Baglioni Resort Maldives](#) | Dhaalu. Maagau | [206](#) | [101](#) | [Under Development](#) | Baglioni Maldives Pvt Ltd |',
  ].join('\n');

  assert.deepEqual(parseMinistryFacilities(markdown), [
    {
      name: 'Baros Maldives',
      location: 'Kaafu. Baros',
      beds: 150,
      rooms: 75,
      operatingStatus: 'Yes',
      operator: 'Universal Enterprises Pvt Ltd',
      contactPhone: null,
      contactEmail: null,
      resortPhone: null,
      resortEmail: null,
      owner: null,
      management: null,
      state: 'Yes',
      facilityType: 'resort',
      address: null,
      district: null,
      website: null,
      registrationNumber: null,
      berths: null,
    },
    {
      name: 'Baglioni Resort Maldives',
      location: 'Dhaalu. Maagau',
      beds: 206,
      rooms: 101,
      operatingStatus: 'Under Development',
      operator: 'Baglioni Maldives Pvt Ltd',
      contactPhone: null,
      contactEmail: null,
      resortPhone: null,
      resortEmail: null,
      owner: null,
      management: null,
      state: 'Under Development',
      facilityType: 'resort',
      address: null,
      district: null,
      website: null,
      registrationNumber: null,
      berths: null,
    },
  ]);
});

test('Ministry register URL is the official tourism.gov.mv directory', () => {
  assert.equal(new URL(MINISTRY_REGISTER_URL).hostname, 'www.tourism.gov.mv');
  assert.deepEqual(MINISTRY_FACILITY_CATEGORIES.map((category) => category.facilityType), [
    'resort', 'hotel', 'guesthouse', 'liveaboard', 'yacht_marina', 'bareboat', 'homestay',
  ]);
});

test('staging migration is registered in the Drizzle migration journal', () => {
  const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'));
  const migration = journal.entries.find((entry: { tag: string }) => entry.tag === '0001_ministry_catalog_staging');
  assert.ok(migration, 'Drizzle must discover the staging table migration');
  assert.equal(migration.idx, 1);
  assert.equal(migration.version, '7');
});

test('Ministry CSV parser handles full export fields and multiline quoted values', () => {
  const csv = [
    '"#","Name","Atoll","Island","Rooms","Beds","Phone","Fax","Email","Resort Phone","Resort Fax","Resort Email","Operator","Owner/Lesse","Management","State"',
    '"1","Sample Resort","Kaafu","Sample Island","20","40","123","","ops@example.com","456","","resort@example.com","Sample Pvt Ltd\r\nH. Address, 5th Floor","Owner & Co","Management ""Group""","Operating"',
    '"2","Second Resort","Baa","Other Island","12","24","","","","","","","Second Pvt Ltd","","","Under Development"',
  ].join('\r\n');

  const facilities = parseMinistryCsv(csv);
  assert.equal(facilities.length, 2);
  assert.deepEqual(facilities[0], {
    name: 'Sample Resort',
    location: 'Kaafu. Sample Island',
    beds: 40,
    rooms: 20,
    operatingStatus: 'Operating',
    operator: 'Sample Pvt Ltd H. Address, 5th Floor',
    contactPhone: '123',
    contactEmail: 'ops@example.com',
    resortPhone: '456',
    resortEmail: 'resort@example.com',
    owner: 'Owner & Co',
    management: 'Management "Group"',
    state: 'Operating',
    facilityType: 'resort',
    address: null,
    district: null,
    website: null,
    registrationNumber: null,
    berths: null,
  });
  assert.equal(facilities[1].operatingStatus, 'Under Development');
  assert.equal(facilities[1].contactEmail, null);
});

test('Ministry CSV parser accepts guesthouse address, district and website columns', () => {
  const csv = [
    '"#","Name","Address","Atoll","Island","District","Rooms","Beds","Phone","Fax","Email","Website","Operator","Owner/Lesse"',
    '"1","Island Guesthouse","H. Example, Maalhos","Baa","Maalhos","Baa","8","16","123","","stay@example.com","https://example.mv","Example Operator","Example Owner"',
  ].join('\r\n');
  const [facility] = parseMinistryCsv(csv, 'guesthouse');
  assert.equal(facility.facilityType, 'guesthouse');
  assert.equal(facility.location, 'Baa. Maalhos');
  assert.equal(facility.address, 'H. Example, Maalhos');
  assert.equal(facility.district, 'Baa');
  assert.equal(facility.website, 'https://example.mv');
  assert.equal(facility.rooms, 8);
  assert.equal(facility.beds, 16);
});

test('Ministry CSV parser preserves liveaboard registration numbers when atoll data is absent', () => {
  const csv = [
    '"#","Name","Reg Num","Rooms","Beds","Phone","Fax","Email","Operator","Owner/Lesse"',
    '"1","Blue Ocean","LB-001","8","16","123","","boat@example.com","Ocean Operator","Boat Owner"',
  ].join('\r\n');
  const [facility] = parseMinistryCsv(csv, 'liveaboard');
  assert.equal(facility.facilityType, 'liveaboard');
  assert.equal(facility.registrationNumber, 'LB-001');
  assert.equal(facility.location, 'Registration LB-001');
  assert.equal(facility.operatingStatus, 'Unknown');
});

test('Ministry CSV export links are restricted to the official tourism.gov.mv origin', () => {
  assert.equal(
    extractMinistryCsvUrl('[CSV](https://www.tourism.gov.mv/en/registered/export.csv)'),
    'https://www.tourism.gov.mv/en/registered/export.csv',
  );
  assert.throws(() => extractMinistryCsvUrl('[CSV](https://example.com/export.csv)'), /official CSV export/);
  assert.equal(
    extractMinistryCsvUrlFromHtml('<a href="/en/registered/facilities/export.csv">CSV</a>', MINISTRY_REGISTER_URL),
    'https://www.tourism.gov.mv/en/registered/facilities/export.csv',
  );
  assert.throws(
    () => extractMinistryCsvUrlFromHtml('<a href="https://example.com/export.csv">CSV</a>', MINISTRY_REGISTER_URL),
    /origin validation/,
  );
});

test('contacts migration is registered after the staging table migration', () => {
  const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'));
  const migration = journal.entries.find((entry: { tag: string }) => entry.tag === '0002_ministry_catalog_contacts');
  assert.ok(migration, 'Drizzle must discover the contacts migration');
  assert.equal(migration.idx, 2);
});

test('facility category columns migration is registered after the contacts migration', () => {
  const journal = JSON.parse(readFileSync(new URL('../drizzle/meta/_journal.json', import.meta.url), 'utf8'));
  const migration = journal.entries.find((entry: { tag: string }) => entry.tag === '0003_ministry_facility_categories');
  assert.ok(migration, 'Drizzle must discover the category metadata migration');
  assert.equal(migration.idx, 3);
});


test('Ministry CSV parser repairs malformed doubled quotes without shifting the next fields', () => {
  const csv = [
    '"#","Name","Address","Atoll","Island","Rooms","Beds","Phone","Fax","Email","Website","Operator","Owner/Lesse"',
    '"1","Noovilu Suites","""Heylhi & Hudhuhiri""","Alifu Dhaalu","Mahibadhoo","6","12","9119938","","noovilusuites@gmail.com","www.noovilusuites.com","""Hassan Mazin""",""',
  ].join('\r\n');
  const [facility] = parseMinistryCsv(csv, 'guesthouse');
  assert.equal(facility.name, 'Noovilu Suites');
  assert.equal(facility.address, '"Heylhi & Hudhuhiri"');
  assert.equal(facility.location, 'Alifu Dhaalu. Mahibadhoo');
  assert.equal(facility.rooms, 6);
  assert.equal(facility.beds, 12);
  assert.equal(facility.contactPhone, '9119938');
  assert.equal(facility.contactEmail, 'noovilusuites@gmail.com');
  assert.equal(facility.operator, '"Hassan Mazin"');
});


test('Ministry catalogue collection stages successful categories and reports a failed category', async () => {
  const requestedUrls: string[] = [];
  const resortCsv = [
    '#,Name,Atoll,Island,Rooms,Beds,Operator,State',
    '1,Test Resort,Kaafu,Thulusdhoo,20,40,Test Operator,Operating',
  ].join('\r\n');
  const fetchUrl = async (url: string): Promise<Response> => {
    requestedUrls.push(url);
    if (url === MINISTRY_REGISTER_URL) {
      return new Response('<a href="/en/registered/facilities/resorts.csv">CSV</a>', { status: 200 });
    }
    if (url.endsWith('/resorts.csv')) return new Response(resortCsv, { status: 200 });
    if (url.endsWith('/filter-t2')) return new Response('No records found', { status: 200 });
    if (url.endsWith('/filter-t3')) {
      return new Response('<table><tr><td>Guesthouse</td></tr><tr><td>Directory row</td></tr></table><a href="/en/registered/facilities/guesthouses.csv">CSV</a>', { status: 200 });
    }
    if (url.endsWith('/guesthouses.csv')) return new Response('temporary source failure', { status: 500 });
    if (/filter-t[4567]$/.test(url)) return new Response('No records found', { status: 200 });
    throw new Error('Unexpected Ministry URL: ' + url);
  };

  const result = await collectMinistryCatalog({ fetchUrl, apiKey: null, requestDelayMs: 0 });

  assert.equal(result.records.length, 1);
  assert.equal(result.records[0].facility.name, 'Test Resort');
  assert.equal(result.records[0].facility.facilityType, 'resort');
  assert.equal(result.partial, true);
  assert.deepEqual(result.failedCategories, [{ facilityType: 'guesthouse', reasonCode: 'http_500' }]);
  assert.equal(result.categoryCounts.resort, 1);
  assert.equal('guesthouse' in result.categoryCounts, false);
  assert.ok(result.skippedCategories.includes('hotel'));
  assert.equal(result.sourceCsvUrls.length, 1);
  assert.equal(result.sourceCsvUrls[0].endsWith('/resorts.csv'), true);
  assert.ok(requestedUrls.some((url) => url.endsWith('/guesthouses.csv')));
});

test('Ministry resort source failure remains fatal so an empty resort catalogue is never marked successful', async () => {
  const fetchUrl = async (): Promise<Response> => new Response('temporary source failure', { status: 500 });
  await assert.rejects(
    () => collectMinistryCatalog({ fetchUrl, apiKey: null, requestDelayMs: 0 }),
    /Ministry resort directory failed with HTTP 500/,
  );
});
