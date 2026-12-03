import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const serverSrc = readFileSync(
  new URL("../server.ts", import.meta.url),
  "utf8",
);
const tenantDashboardSrc = readFileSync(
  new URL("../src/server/tenantDashboardRoutes.ts", import.meta.url),
  "utf8",
);
const ministryCatalogAdminSrc = readFileSync(
  new URL("../src/server/ministryCatalogAdminRoute.ts", import.meta.url),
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

function tenantInventory(): Route[] {
  const pattern =
    /app\.(get|post|patch|put|delete)\(\s*(['"])([^'"]+)\2([\s\S]{0,260}?)(?:\(|=>|async)/g;
  const routes: Route[] = [];
  for (const match of tenantDashboardSrc.matchAll(pattern)) {
    routes.push({
      line: tenantDashboardSrc.slice(0, match.index).split("\n").length,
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
  "'/api/whatsapp',"
);
const whatsappGuardBlock = serverSrc.slice(
  serverSrc.lastIndexOf('app.use(', serverSrc.indexOf("'/api/whatsapp',")),
  serverSrc.indexOf('// WhatsApp Bridge'),
);
assert.match(
  whatsappGuardBlock,
  /Cache-Control[\s\S]*requireAuth[\s\S]*requireAnyRole\('admin', 'sales', 'reservations'\)/,
  'WhatsApp namespace guard must require authentication and an allowed role',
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

const tenantRoutes = tenantInventory();

test("platform and partner dashboards are registered behind Firebase and tenant authorization", () => {
  for (const [method, routePath] of [
    ["GET", "/api/platform/dashboard"],
    ["GET", "/api/partner/dashboard"],
  ]) {
    const route = tenantRoutes.find((item) => item.method === method && item.path === routePath);
    assert.ok(route, `missing tenant dashboard route: ${method} ${routePath}`);
    assert.ok(route.tail.includes("requireAuth"), `${method} ${routePath} must verify Firebase identity`);
    assert.ok(route.tail.includes("requireTenantAccess"), `${method} ${routePath} must resolve tenant from verified Host and membership`);
  }
});

test("partner invitation status and acceptance require verified Firebase identities", () => {
  for (const [method, routePath] of [
    ["GET", "/api/tenant/invitations/status"],
    ["POST", "/api/tenant/invitations/accept"],
  ]) {
    const route = tenantRoutes.find((item) => item.method === method && item.path === routePath);
    assert.ok(route, `missing invitation route: ${method} ${routePath}`);
    assert.ok(route.tail.includes("requireAuth"), `${method} ${routePath} must verify Firebase identity`);
  }
  assert.match(tenantDashboardSrc, /email_verified !== true/);
  assert.match(tenantDashboardSrc, /domain.domainVerifiedAt/);
});

test("Ministry catalogue staging is mounted before default-deny and requires platform tenant authorization", () => {
  const mountLine = serverSrc.indexOf("registerMinistryCatalogAdminRoute(app);");
  const defaultDenyComment = serverSrc.indexOf("// Default-deny tenant boundary");
  const defaultDenyLine = serverSrc.indexOf("app.use('/api',", defaultDenyComment);
  assert.ok(mountLine >= 0, "Ministry catalogue admin route is not mounted");
  assert.ok(defaultDenyComment > mountLine && defaultDenyLine > defaultDenyComment, "Ministry catalogue route must be mounted before the default-deny tenant boundary");
  assert.match(ministryCatalogAdminSrc, /app\.post\('\/api\/platform\/catalog\/ministry-sync', auth, tenantAccess/);
  assert.match(ministryCatalogAdminSrc, /req\.tenant\?\.type !== 'platform'/);
  assert.match(ministryCatalogAdminSrc, /req\.tenant\.role !== 'platform_superuser'/);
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

test("Firebase audience is explicitly validated against deployment configuration", () => {
  const configSrc = readFileSync(
    new URL("../src/lib/firebase-config.ts", import.meta.url),
    "utf8",
  );
  const authSrc = readFileSync(
    new URL("../src/middleware/auth.ts", import.meta.url),
    "utf8",
  );
  assert.match(configSrc, /FIREBASE_AUDIENCE/);
  assert.match(authSrc, /resolveFirebaseAudience/);
  assert.match(authSrc, /audiences\.includes\(expectedAudience\)/);
  assert.match(authSrc, /: EXPECTED_AUDIENCE/);
});

test("staging accepts dedicated Firebase ID tokens as well as isolated synthetic test tokens", () => {
  const authSrc = readFileSync(
    new URL("../src/middleware/auth.ts", import.meta.url),
    "utf8",
  );
  assert.ok(authSrc.includes('shouldUseStagingTestAuth('));
  assert.ok(authSrc.includes('adminAuth.verifyIdToken(token, true)'));
  assert.ok(authSrc.includes('verifyStagingTestToken'));
});

test("public finance health probe exposes only an availability boolean", () => {
  const healthHandler = serverSrc.slice(
    serverSrc.indexOf("app.get('/api/finance/health'"),
    serverSrc.indexOf("app.use('/api/finance', requireAuth"),
  );
  assert.ok(healthHandler.includes("json({ ok: health.ok })"));
  assert.ok(healthHandler.includes("res.status(503).json({ ok: false })"));
  assert.ok(!healthHandler.includes("error.message"));
  assert.ok(!healthHandler.includes("projectId"));
  assert.ok(!healthHandler.includes("region"));
  assert.ok(!serverSrc.includes("X-Cloud-SQL-Project"));
  assert.ok(!serverSrc.includes("X-Cloud-SQL-Region"));
});

test("WhatsApp audit actors use verified identity rather than hardcoded staff labels", () => {
  const whatsappSource = serverSrc.slice(
    serverSrc.indexOf("'/api/whatsapp',"),
    serverSrc.indexOf("app.get('/api/properties/media'"),
  );
  assert.ok(whatsappSource.includes("verifiedActor(req)"));
  const actorStart = serverSrc.indexOf('function verifiedActor');
  const actorEnd = serverSrc.indexOf('\n}', actorStart) + 2;
  const actorHelper = serverSrc.slice(actorStart, actorEnd);
  assert.match(actorHelper, /req\.user\?\.uid/);
  assert.doesNotMatch(actorHelper, /req\.dbUser/);
  assert.ok(!/req\.dbUser\?\.displayName\s*\|\|\s*req\.dbUser\?\.email\s*\|\|\s*'[^']+'/.test(whatsappSource));
  assert.ok(!whatsappSource.includes("Mohamed Asif ("));
  assert.ok(!whatsappSource.includes("JEV-WA-02 ("));
});


test("partner hosts default-deny every legacy API unless explicitly tenant-scoped", () => {
  const guardAt = serverSrc.indexOf("Default-deny tenant boundary for every legacy API route");
  const legacyMediaAt = serverSrc.indexOf("app.get('/api/properties/media'");
  const legacyFinanceAt = serverSrc.indexOf("app.get('/api/finance/health'");
  assert.ok(guardAt > 0, "default-deny tenant guard is missing");
  assert.ok(guardAt < legacyMediaAt, "default-deny guard must precede legacy media routes");
  assert.ok(guardAt < legacyFinanceAt, "default-deny guard must precede legacy finance routes");
  const guard = serverSrc.slice(guardAt, serverSrc.indexOf("// Authenticated profile sync", guardAt));
  assert.match(guard, /path === '\/api\/me'/);
  assert.match(guard, /path === '\/api\/tenant\/context'/);
  assert.match(guard, /path === '\/api\/tenant\/properties'/);
  assert.doesNotMatch(guard, /path\.startsWith\('\/api\/(?:tenant|platform|partner)\/'\)/);
  assert.match(guard, /blockPartnerLegacyWorkspace\(req, res, next\)/);
  const legacyHostGate = serverSrc.slice(serverSrc.indexOf('const blockPartnerLegacyWorkspace'), guardAt);
  assert.match(legacyHostGate, /if \(!domain\) return res.status\(404\)/);
  assert.match(legacyHostGate, /domain.tenantType !== 'platform'/);
  assert.match(legacyHostGate, /!domain.domainVerifiedAt/);
  assert.match(guard, /isLocalhostApiBypassAllowed\(hostname, process\.env\.NODE_ENV, process\.env\.ATOLL_ALLOW_LOCALHOST_API\)/);
});


test("all API responses receive private no-store headers before route handling", () => {
  const marker = "Customer, tenant and operational API payloads are never cacheable";
  const at = serverSrc.indexOf(marker);
  assert.ok(at > 0, "global API cache-control middleware is missing");
  const middleware = serverSrc.slice(at, serverSrc.indexOf("const blockPartnerLegacyWorkspace", at));
  assert.match(middleware, /app\.use\('\/api'/);
  assert.match(middleware, /Cache-Control', 'private, no-store, max-age=0'/);
  assert.match(middleware, /Pragma', 'no-cache'/);
  assert.match(middleware, /Expires', '0'/);
});


test("TimelinesAI webhook is registered before the legacy partner default-deny gate", () => {
  const registration = serverSrc.indexOf("registerTimelinesAiWebhook(app)");
  const guard = serverSrc.indexOf("Default-deny tenant boundary for every legacy API route");
  assert.ok(registration > 0 && guard > registration);
  assert.ok(serverSrc.includes("import { registerTimelinesAiWebhook }"));
});


test("system readiness report is authenticated, admin-only and registered after the default tenant boundary", () => {
  const route = routes.find((r) => r.method === "GET" && r.path === "/api/system/readiness");
  assert.ok(route, "missing system readiness route");
  assert.ok(route.tail.includes("requireAuth"), "readiness route must authenticate the caller");
  assert.match(serverSrc.slice(serverSrc.indexOf("app.get('/api/system/readiness'"), serverSrc.indexOf("app.get('/api/system/readiness'" ) + 180), /requireAnyRole\('admin'\)/, "readiness route must be platform-admin only");
  const defaultGate = serverSrc.indexOf("Default-deny tenant boundary for every legacy API route");
  const routeAt = serverSrc.indexOf("app.get('/api/system/readiness'");
  assert.ok(routeAt > defaultGate, "readiness route must remain behind the host boundary");
  assert.match(serverSrc.slice(routeAt, routeAt + 1800), /information_schema\.tables/);
});


test("real Firebase identity isolation verifier checks staging acceptance and production API rejection", () => {
  const verifier = readFileSync(
    new URL("../scripts/verify-firebase-identity-isolation.mjs", import.meta.url),
    "utf8",
  );
  assert.ok(verifier.includes("STAGING_PROXY_URL"));
  assert.ok(verifier.includes("PRODUCTION_PROXY_URL"));
  assert.ok(verifier.includes("staging.status !== 200"));
  assert.ok(verifier.includes("productionApi.status !== 401"));
  assert.ok(verifier.includes("productionCandidate.hostname.includes('staging')"));
  assert.ok(verifier.includes("tokenOrSecretLogged: false"));
});


test('WhatsApp playbook is served only from private storage to authorized operators', () => {
  assert.match(serverSrc, /api\/sales\/playbook', requireAuth, requireAnyRole\('admin', 'sales', 'reservations'\), blockPartnerLegacyWorkspace/);
  assert.match(serverSrc, /privateDataPath\('whatsapp_sales_playbook_7ff22e74\.json'\)/);
  assert.match(serverSrc, /ATOLL_PRIVATE_DATA_DIR/);
  assert.match(serverSrc, /Cache-Control', 'private, no-store, max-age=0'/);
  assert.doesNotMatch(serverSrc, /app\.get\(['"]\/assets\/aistudio\/whatsapp_sales_playbook/);
});
