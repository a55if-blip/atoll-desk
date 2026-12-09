import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const serverSrc = readFileSync(
  new URL("../server.ts", import.meta.url),
  "utf8",
);

interface Route {
  line: number;
  method: string;
  path: string;
  tail: string;
}

function inventory(): Route[] {
  const pattern =
    /app\.(get|post|patch|put|delete)\(\s*(['"])([^'"]+)\2([\s\S]{0,260}?)(?:\(|=>|async)/g;
  const routes: Route[] = [];
  for (const match of serverSrc.matchAll(pattern)) {
    routes.push({
      line: serverSrc.slice(0, match.index).split("\n").length,
      method: match[1].toUpperCase(),
      path: match[3],
      tail: match[4].replace(/\s+/g, " "),
    });
  }
  return routes;
}

function middlewareLine(fragment: string): number {
  const idx = serverSrc.indexOf(fragment);
  assert.ok(idx >= 0, `middleware not found: ${fragment}`);
  return serverSrc.slice(0, idx).split("\n").length;
}

const financeGuardLine = middlewareLine(
  "app.use('/api/finance', requireAuth, requireAnyRole('admin', 'finance'));",
);
const whatsappGuardLine = middlewareLine(
  "app.use('/api/whatsapp', requireAuth, requireAnyRole('admin', 'sales', 'reservations'));",
);
const routes = inventory();

test("route inventory is complete and non-empty", () => {
  assert.ok(
    routes.length >= 40,
    `expected >=40 routes, found ${routes.length}`,
  );
  const keys = routes.map((r) => `${r.method} ${r.path}`);
  assert.equal(new Set(keys).size, keys.length, "duplicate method/path entries in inventory");
});

test("optionalAuth is not used anywhere in the API", () => {
  assert.ok(!serverSrc.includes("optionalAuth"), "optionalAuth still present");
});

test("all finance routes except the health probe are behind admin/finance guard", () => {
  const finance = routes.filter((r) => r.path.startsWith("/api/finance"));
  assert.ok(finance.length >= 10, "finance route inventory is incomplete");
  for (const route of finance) {
    if (route.path === "/api/finance/health") {
      assert.ok(
        route.line < financeGuardLine,
        "health probe must remain public",
      );
      continue;
    }
    assert.ok(
      financeGuardLine < route.line,
      `${route.method} ${route.path} at line ${route.line} is registered before the finance guard`,
    );
  }
});

test("all WhatsApp routes are behind admin/sales/reservations guard", () => {
  const whatsapp = routes.filter((r) => r.path.startsWith("/api/whatsapp"));
  assert.ok(whatsapp.length >= 15, "WhatsApp route inventory is incomplete");
  for (const route of whatsapp) {
    assert.ok(
      whatsappGuardLine < route.line,
      `${route.method} ${route.path} at line ${route.line} is registered before the WhatsApp guard`,
    );
  }
});

test("standalone protected routes declare requireAuth directly", () => {
  const protectedPaths = [
    "/api/me",
    "/api/leads/interception-report",
    "/api/intel/ground",
    "/api/chat",
    "/api/chat/history",
  ];
  for (const path of protectedPaths) {
    const found = routes.filter((r) => r.path === path);
    assert.ok(found.length > 0, `missing route: ${path}`);
    for (const route of found) {
      assert.ok(
        route.tail.includes("requireAuth"),
        `${route.method} ${path} does not declare requireAuth`,
      );
    }
  }
});

test("media write routes require auth while reads remain public", () => {
  const writes = routes.filter(
    (r) =>
      (r.path.startsWith("/api/properties/media") ||
        r.path.startsWith("/api/media/")) &&
      ["POST", "PATCH", "PUT", "DELETE"].includes(r.method),
  );
  assert.ok(writes.length >= 5, "media write inventory is incomplete");
  for (const route of writes) {
    assert.ok(
      route.tail.includes("requireAuth"),
      `${route.method} ${route.path} unguarded`,
    );
  }
  const reads = routes.filter(
    (r) =>
      (r.path === "/api/properties/media" ||
        r.path === "/api/properties/videos" ||
        r.path.startsWith("/api/media/video-file/")) &&
      r.method === "GET",
  );
  for (const route of reads) {
    assert.ok(
      !route.tail.includes("requireAuth"),
      `${route.path} unexpectedly gated`,
    );
  }
});

test("audit write actor is server-derived, not caller-supplied", () => {
  const auditHandler = serverSrc.slice(
    serverSrc.indexOf("app.post('/api/finance/audit'"),
    serverSrc.indexOf("app.post('/api/finance/audit'") + 900,
  );
  assert.ok(
    auditHandler.includes("verifiedActor(req)"),
    "audit actor is not derived from verified identity",
  );
  assert.ok(
    !/const\s+actor\s*=\s*req\.body/.test(auditHandler),
    "audit accepts actor from body",
  );
});

test("Firebase audience is explicitly validated", () => {
  const authSrc = readFileSync(
    new URL("../src/middleware/auth.ts", import.meta.url),
    "utf8",
  );
  assert.match(authSrc, /resolveFirebaseAudience/);
  assert.match(authSrc, /decodedToken\.aud/);
});
