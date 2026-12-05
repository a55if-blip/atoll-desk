import type { Application, RequestHandler, Response } from "express";
import type { AuthRequest } from "../middleware/auth.ts";
import { requireAuth } from "../middleware/auth.ts";
import { requireTenantAccess } from "../middleware/tenantAccess.ts";
import { pool } from "../db/index.ts";
import { MINISTRY_MARKET_SNAPSHOT } from "../data/ministryMarketSnapshot.ts";

type QueryResult = { rows: Record<string, unknown>[] };
type Query = (text: string, values?: unknown[]) => Promise<QueryResult>;

export interface MarketIntelligenceRouteDependencies {
  requireAuth?: RequestHandler;
  requireTenantAccess?: RequestHandler;
  query?: Query;
}

function isPlatformSuperuser(req: AuthRequest, res: Response): boolean {
  if (
    req.tenant?.type !== "platform" ||
    req.tenant.role !== "platform_superuser"
  ) {
    res.status(403).json({ error: "Platform owner access is required." });
    return false;
  }
  return true;
}

function text(value: unknown): string {
  return typeof value === "string"
    ? value.trim()
    : value == null
      ? ""
      : String(value).trim();
}

function numberOrNull(value: unknown): number | null {
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

const KNOWN_ATOLLS = new Set([
  "alifu alifu",
  "alifu dhaalu",
  "baa",
  "dhaalu",
  "faafu",
  "gaafu alifu",
  "gaafu dhaalu",
  "gnaviyani",
  "haa alifu",
  "haa dhaalu",
  "kaafu",
  "laamu",
  "lhaviyani",
  "meemu",
  "noonu",
  "raa",
  "seenu",
  "shaviyani",
  "thaa",
  "vaavu",
]);

function normalizeAtoll(
  location: string,
  district: string,
): { atoll: string; island: string } {
  const [rawAtoll = "", ...rest] = location.split(".");
  const candidate = rawAtoll.trim();
  if (KNOWN_ATOLLS.has(candidate.toLowerCase())) {
    return { atoll: candidate, island: rest.join(".").trim() };
  }
  const districtCandidate = district.trim();
  if (KNOWN_ATOLLS.has(districtCandidate.toLowerCase())) {
    return { atoll: districtCandidate, island: "" };
  }
  return { atoll: "Not listed", island: "" };
}

/**
 * Read-only property-level market intelligence. It deliberately reads the
 * Ministry staging register, not commercial_properties: a directory entry is
 * not a sellable property, verified rate, or partner entitlement.
 */
export function registerMarketIntelligenceRoute(
  app: Application,
  dependencies: MarketIntelligenceRouteDependencies = {},
): void {
  const auth = dependencies.requireAuth ?? requireAuth;
  const tenantAccess = dependencies.requireTenantAccess ?? requireTenantAccess;
  const query: Query =
    dependencies.query ??
    ((statement, values) => pool.query(statement, values));

  app.get(
    "/api/platform/market-intelligence",
    auth,
    tenantAccess,
    async (req: AuthRequest, res: Response) => {
      if (!isPlatformSuperuser(req, res)) return;
      try {
        const result = await query(
          `SELECT source_id, property_name, facility_type, location, address, district,
                website, registration_number, beds, rooms, berths, operating_status,
                operator, source_url, source_csv_url, source_name, first_seen_at,
                last_seen_at, review_status
           FROM ministry_catalog_staging
          ORDER BY property_name ASC, facility_type ASC
          LIMIT 10001`,
        );
        const truncated = result.rows.length > 10000;
        const properties = result.rows.slice(0, 10000).map((row) => {
          const location = text(row.location);
          const district = text(row.district);
          const { atoll, island } = normalizeAtoll(location, district);
          return {
            sourceId: text(row.source_id),
            name: text(row.property_name),
            facilityType: text(row.facility_type) || "unknown",
            location,
            atoll,
            island,
            address: text(row.address) || null,
            district: text(row.district) || null,
            website: text(row.website) || null,
            registrationNumber: text(row.registration_number) || null,
            beds: numberOrNull(row.beds),
            rooms: numberOrNull(row.rooms),
            berths: numberOrNull(row.berths),
            operatingStatus: text(row.operating_status) || "Unknown",
            operator: text(row.operator) || null,
            sourceUrl: text(row.source_url),
            sourceCsvUrl: text(row.source_csv_url) || null,
            sourceName: text(row.source_name),
            firstSeenAt: text(row.first_seen_at),
            lastSeenAt: text(row.last_seen_at),
            reviewStatus: text(row.review_status) || "pending_review",
          };
        });
        const totalBeds = properties.reduce(
          (sum, property) => sum + (property.beds ?? 0),
          0,
        );
        const totalRooms = properties.reduce(
          (sum, property) => sum + (property.rooms ?? 0),
          0,
        );
        const lastSyncedAt = properties.reduce(
          (latest, property) =>
            property.lastSeenAt > latest ? property.lastSeenAt : latest,
          "",
        );
        const typeCounts = properties.reduce<Record<string, number>>(
          (counts, property) => {
            counts[property.facilityType] =
              (counts[property.facilityType] || 0) + 1;
            return counts;
          },
          {},
        );
        const atollCount = new Set(
          properties
            .map((property) => property.atoll)
            .filter((atoll) => atoll !== "Not listed"),
        ).size;

        res.setHeader("Cache-Control", "private, no-store, max-age=0");
        res.setHeader("Pragma", "no-cache");
        return res.json({
          generatedAt: new Date().toISOString(),
          registry: {
            source: "Maldives Ministry of Tourism",
            sourceUrl: MINISTRY_MARKET_SNAPSHOT.registryUrl,
            lastSyncedAt: lastSyncedAt || null,
            totalProperties: properties.length,
            totalBeds,
            totalRooms,
            atollCount,
            typeCounts,
            truncated,
          },
          market: MINISTRY_MARKET_SNAPSHOT,
          properties,
          commercialPromotionPerformed: false,
          partnerEntitlementsChanged: false,
          individualPropertyOccupancyAvailable: false,
        });
      } catch (error) {
        console.error(
          "Market intelligence read failed:",
          error instanceof Error ? error.name : "unknown error",
        );
        return res.status(503).json({
          error: "Property market intelligence is temporarily unavailable.",
        });
      }
    },
  );
}
