import assert from "node:assert/strict";
import test from "node:test";
import type { AddressInfo } from "node:net";
import express, { type RequestHandler } from "express";
import { registerMarketIntelligenceRoute } from "../src/server/marketIntelligenceRoute.ts";

type Tenant = {
  id: string;
  slug: string;
  displayName: string;
  type: "platform" | "partner";
  role: "platform_superuser" | "partner_admin";
  platformOverride: boolean;
};
const platformTenant: Tenant = {
  id: "tenant-atolldesk-platform",
  slug: "atolldesk",
  displayName: "Atoll Desk",
  type: "platform",
  role: "platform_superuser",
  platformOverride: true,
};
const partnerTenant: Tenant = {
  id: "tenant-reservationsandsales",
  slug: "reservationsandsales",
  displayName: "Reservations & Sales",
  type: "partner",
  role: "partner_admin",
  platformOverride: false,
};

async function sendRequest(options: {
  tenant?: Tenant;
  query: (
    statement: string,
    values?: unknown[],
  ) => Promise<{ rows: Record<string, unknown>[] }>;
  authorization?: string | null;
}): Promise<Response> {
  const app = express();
  const auth: RequestHandler = (req, res, next) => {
    if (req.headers.authorization !== "Bearer test-token")
      return res.status(401).json({ error: "Unauthorized" });
    next();
  };
  const tenantAccess: RequestHandler = (req, _res, next) => {
    Object.assign(req, { tenant: options.tenant ?? platformTenant });
    next();
  };
  registerMarketIntelligenceRoute(app, {
    requireAuth: auth,
    requireTenantAccess: tenantAccess,
    query: options.query,
  });
  const server = app.listen(0);
  try {
    const address = server.address() as AddressInfo;
    const headers: Record<string, string> = {};
    if (options.authorization !== null)
      headers.authorization = options.authorization ?? "Bearer test-token";
    const response = await fetch(
      `http://127.0.0.1:${address.port}/api/platform/market-intelligence`,
      { headers },
    );
    const body = await response.arrayBuffer();
    return new Response(body, {
      status: response.status,
      statusText: response.statusText,
      headers: response.headers,
    });
  } finally {
    await new Promise<void>((resolve, reject) =>
      server.close((error) => (error ? reject(error) : resolve())),
    );
  }
}

test("platformOwnerCanReadPropertyLevelMarketIntelligenceWithoutCommercialPromotion", async () => {
  let statement = "";
  const response = await sendRequest({
    query: async (sql) => {
      statement = sql;
      return {
        rows: [
          {
            source_id: "a".repeat(64),
            property_name: "Example Island Resort",
            facility_type: "resort",
            location: "Baa. Example Island",
            beds: 120,
            rooms: 60,
            berths: null,
            operating_status: "Yes",
            operator: "Example Operator",
            review_status: "pending_review",
            source_url:
              "https://www.tourism.gov.mv/en/registered/facilities/filter-t1",
            source_name: "Maldives Ministry of Tourism",
            last_seen_at: "2026-12-03T00:00:00.000Z",
          },
        ],
      };
    },
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as any;
  assert.equal(body.properties.length, 1);
  assert.equal(body.properties[0].atoll, "Baa");
  assert.equal(body.properties[0].island, "Example Island");
  assert.equal(body.properties[0].beds, 120);
  assert.equal(body.market.national.touristArrivalsYtd, 1_937_667);
  assert.equal(body.commercialPromotionPerformed, false);
  assert.equal(body.partnerEntitlementsChanged, false);
  assert.equal(body.individualPropertyOccupancyAvailable, false);
  assert.doesNotMatch(
    statement,
    /contact_phone|contact_email|resort_phone|resort_email/i,
  );
  assert.match(statement, /FROM ministry_catalog_staging/);
});

test("partnerCannotReadPlatformMarketIntelligence", async () => {
  let queryCalls = 0;
  const response = await sendRequest({
    tenant: partnerTenant,
    query: async () => {
      queryCalls += 1;
      return { rows: [] };
    },
  });
  assert.equal(response.status, 403);
  assert.equal(queryCalls, 0);
});

test("unauthenticatedRequestCannotReadMarketIntelligence", async () => {
  let queryCalls = 0;
  const response = await sendRequest({
    authorization: null,
    query: async () => {
      queryCalls += 1;
      return { rows: [] };
    },
  });
  assert.equal(response.status, 401);
  assert.equal(queryCalls, 0);
});

test("databaseFailureReturnsSafeUnavailableResponse", async () => {
  const response = await sendRequest({
    query: async () => {
      throw new Error("private database secret");
    },
  });
  assert.equal(response.status, 503);
  const body = await response.text();
  assert.match(body, /temporarily unavailable/i);
  assert.doesNotMatch(body, /private database secret/);
});

test("catalogue cap detects truncation without exposing the sentinel row", async () => {
  const response = await sendRequest({
    query: async (statement) => {
      assert.match(statement, /LIMIT 10001/);
      return {
        rows: Array.from({ length: 10001 }, (_, index) => ({
          source_id: String(index),
          property_name: `Property ${index}`,
          facility_type: "resort",
          location: "Kaafu. Island",
          beds: 10,
          rooms: 5,
          operating_status: "Yes",
          operator: "Operator",
          source_url: "https://www.tourism.gov.mv/en/registered/facilities",
          source_name: "Maldives Ministry of Tourism",
          last_seen_at: "2026-12-03T00:00:00.000Z",
        })),
      };
    },
  });
  assert.equal(response.status, 200);
  const body = (await response.json()) as any;
  assert.equal(body.properties.length, 10000);
  assert.equal(body.registry.truncated, true);
});

test("unknown location text is not misclassified as an atoll and exact district fallback is used", async () => {
  const response = await sendRequest({
    query: async () => ({
      rows: [
        {
          property_name: "District fallback",
          facility_type: "hotel",
          location: "Male City",
          district: "Kaafu",
          beds: 20,
          operating_status: "Yes",
          operator: "Operator",
          source_url: "https://www.tourism.gov.mv/en/registered/facilities",
          source_name: "Maldives Ministry of Tourism",
        },
        {
          property_name: "Unknown location",
          facility_type: "hotel",
          location: "Registration 12345",
          district: "Central District",
          beds: 10,
          operating_status: "Yes",
          operator: "Operator",
          source_url: "https://www.tourism.gov.mv/en/registered/facilities",
          source_name: "Maldives Ministry of Tourism",
        },
      ],
    }),
  });
  const body = (await response.json()) as any;
  assert.equal(body.properties[0].atoll, "Kaafu");
  assert.equal(body.properties[0].island, "");
  assert.equal(body.properties[1].atoll, "Not listed");
});
