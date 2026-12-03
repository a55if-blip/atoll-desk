import assert from "node:assert/strict";
import { test } from "node:test";

// Gate C tests run only against an explicitly allowlisted staging origin.
// A production-looking URL must never be targeted, even if it contains "staging".
const BASE = (process.env.STAGING_BASE_URL || "").replace(/\/$/, "");
const REQUEST_BASE = (process.env.STAGING_PROXY_URL || BASE).replace(/\/$/, "");
const IAM_PROXY = process.env.STAGING_IAM_PROXY === "true";
const ALLOWED_HOSTS = (process.env.STAGING_ALLOWED_HOSTS || "")
  .split(",")
  .map((h) => h.trim().toLowerCase())
  .filter(Boolean);
const PRODUCTION_HOSTS = new Set([
  "atolldesk.xyz",
  "www.atolldesk.xyz",
  "atoll-desk.ai.studio",
  "atoll-desk-rhiad5tcea-uw.a.run.app",
  "atoll-desk-89965565109.us-west1.run.app",
]);

function stagingOrigin(): URL | undefined {
  try {
    return BASE ? new URL(BASE) : undefined;
  } catch {
    return undefined;
  }
}

const origin = stagingOrigin();
const safeStaging =
  !!origin &&
  origin.protocol === "https:" &&
  ALLOWED_HOSTS.includes(origin.hostname.toLowerCase()) &&
  !PRODUCTION_HOSTS.has(origin.hostname.toLowerCase());
const enabled = safeStaging;

const tokens = {
  admin: process.env.STAGING_ADMIN_TOKEN,
  partnerAdmin: process.env.STAGING_PARTNER_ADMIN_TOKEN,
  finance: process.env.STAGING_FINANCE_TOKEN,
  sales: process.env.STAGING_SALES_TOKEN,
  reservations: process.env.STAGING_RESERVATIONS_TOKEN,
  auditor: process.env.STAGING_AUDITOR_TOKEN,
  unprivileged: process.env.STAGING_UNPRIVILEGED_TOKEN,
  expired: process.env.STAGING_EXPIRED_TOKEN,
  revoked: process.env.STAGING_REVOKED_TOKEN,
  userA: process.env.STAGING_USER_A_TOKEN,
  userB: process.env.STAGING_USER_B_TOKEN,
};

async function call(
  path: string,
  token?: string,
  method = "GET",
  body?: unknown,
  host?: string,
) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  // Cloud Run IAM uses this separate header so the application can still
  // receive the Firebase ID token in Authorization for its own auth layer.
  const iamToken = process.env.STAGING_IAM_TOKEN;
  if (iamToken) headers["X-Serverless-Authorization"] = `Bearer ${iamToken}`;
  if (host) headers['X-Staging-Test-Host'] = host;
  if (origin) headers.Host = origin.hostname;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${REQUEST_BASE}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  let parsed: unknown;
  try {
    parsed = await res.json();
  } catch {
    parsed = undefined;
  }
  return { status: res.status, body: parsed };
}

function requireTokens(names: (keyof typeof tokens)[]) {
  for (const name of names)
    assert.ok(tokens[name], `missing staging token: ${name}`);
}

test("staging target fails closed", () => {
  if (!BASE) return;
  assert.ok(
    safeStaging,
    `refusing to test non-allowlisted origin: ${origin?.host || BASE}`,
  );
});

test(
  "staging rejects unauthenticated requests after Cloud Run IAM succeeds",
  { skip: !enabled || (!IAM_PROXY && !process.env.STAGING_IAM_TOKEN), timeout: 15000 },
  async () => {
    for (const path of ["/api/me", "/api/tenant/context", "/api/partner/dashboard"]) {
      const res = await call(path);
      assert.equal(res.status, 401, `${path} did not require staging test authentication`);
    }
  },
);

test(
  "C1 valid tokens grant only role-appropriate access",
  { skip: !enabled || ![tokens.admin, tokens.finance, tokens.sales, tokens.reservations, tokens.auditor, tokens.unprivileged].every(Boolean), timeout: 15000 },
  async () => {
    requireTokens([
      "admin",
      "finance",
      "sales",
      "reservations",
      "auditor",
      "unprivileged",
    ]);
    for (const name of [
      "admin",
      "finance",
      "sales",
      "reservations",
      "auditor",
      "unprivileged",
    ] as const) {
      assert.equal(
        (await call("/api/me", tokens[name])).status,
        200,
        `${name} not authenticated`,
      );
    }
    assert.equal((await call("/api/finance/health")).status, 200);
    assert.equal((await call("/api/finance/state", tokens.admin)).status, 200);
    assert.equal(
      (await call("/api/finance/state", tokens.finance)).status,
      200,
    );
    assert.equal((await call("/api/finance/state", tokens.sales)).status, 403);
    assert.equal(
      (await call("/api/finance/state", tokens.reservations)).status,
      403,
    );
    assert.equal(
      (await call("/api/finance/state", tokens.auditor)).status,
      403,
    );
    assert.equal(
      (await call("/api/finance/state", tokens.unprivileged)).status,
      403,
    );
    assert.equal((await call("/api/whatsapp/intel", tokens.sales)).status, 200);
    assert.equal(
      (await call("/api/whatsapp/intel", tokens.reservations)).status,
      200,
    );
    assert.equal(
      (await call("/api/whatsapp/intel", tokens.finance)).status,
      403,
    );
  },
);

test(
  "C2 expired and revoked identities are rejected",
  { skip: !enabled || !tokens.expired || !tokens.revoked },
  async () => {
    requireTokens(["expired", "revoked"]);
    assert.equal((await call("/api/me", tokens.expired)).status, 401);
    const revoked = (await call("/api/me", tokens.revoked)).status;
    assert.ok([401, 403].includes(revoked), `revoked user returned ${revoked}`);
  },
);

test(
  "C3 WhatsApp shared inbox requires an authorized sales or reservations identity",
  { skip: !enabled || !tokens.userA || !tokens.userB || !process.env.STAGING_CHAT_KEY_A || !process.env.STAGING_CHAT_KEY_B },
  async () => {
    requireTokens(["userA", "userB"]);
    const chatA = process.env.STAGING_CHAT_KEY_A;
    const chatB = process.env.STAGING_CHAT_KEY_B;
    assert.ok(chatA && chatB, "two synthetic chat keys required");
    assert.ok([200, 503].includes((await call("/api/whatsapp/web/chats", tokens.userA)).status));
    assert.equal((await call("/api/whatsapp/web/chats", tokens.userB)).status, 403);
    const owner = await call(
      `/api/whatsapp/web/chats/${encodeURIComponent(chatA)}/messages`,
      tokens.userA,
    );
    assert.ok(
      [200, 404].includes(owner.status),
      `owner request failed: ${owner.status}`,
    );
    const other = await call(
      `/api/whatsapp/web/chats/${encodeURIComponent(chatA)}/messages`,
      tokens.userB,
    );
    assert.ok(
      other.status === 403,
      `unauthorized chat access was not denied: ${other.status}`,
    );
  },
);

test(
  "C4 unauthorized roles cannot write finance records",
  { skip: !enabled || ![tokens.sales, tokens.reservations, tokens.auditor, tokens.unprivileged].every(Boolean) },
  async () => {
    requireTokens(["sales", "reservations", "auditor", "unprivileged"]);
    const body = {
      reference: "SYNTHETIC-NOT-A-WRITE",
      memo: "authorization test",
      lines: [],
    };
    for (const name of [
      "sales",
      "reservations",
      "auditor",
      "unprivileged",
    ] as const) {
      const res = await call(
        "/api/finance/journals",
        tokens[name],
        "POST",
        body,
      );
      assert.equal(res.status, 403, `${name} could write a journal`);
    }
  },
);

test(
  "C4b authorized finance write with controlled fixture",
  { skip: !enabled || !process.env.STAGING_FINANCE_FIXTURE_JSON },
  async () => {
    requireTokens(["finance"]);
    const fixture = JSON.parse(
      process.env.STAGING_FINANCE_FIXTURE_JSON || "{}",
    );
    const res = await call(
      "/api/finance/journals",
      tokens.finance,
      "POST",
      fixture,
    );
    assert.equal(res.status, 201, "authorized finance write failed");
    const journalId = (res.body as { journalId?: string } | undefined)?.journalId;
    assert.ok(journalId, "authorized finance write returned no journal ID");

    // Keep the staging ledger net-zero and auditable after the positive write test.
    const reversal = await call(
      `/api/finance/journals/${encodeURIComponent(journalId)}/reverse`,
      tokens.finance,
      "POST",
      {},
    );
    assert.equal(reversal.status, 201, "controlled staging journal reversal failed");
    assert.ok(
      (reversal.body as { reversalId?: string } | undefined)?.reversalId,
      "controlled staging journal reversal returned no reversal ID",
    );
  },
);

test("C5 WhatsApp boundaries", { skip: !enabled || ![tokens.sales, tokens.reservations, tokens.finance, tokens.auditor, tokens.unprivileged].every(Boolean) }, async () => {
  requireTokens([
    "sales",
    "reservations",
    "finance",
    "auditor",
    "unprivileged",
  ]);
  assert.equal((await call("/api/whatsapp/intel", tokens.sales)).status, 200);
  assert.equal(
    (await call("/api/whatsapp/intel", tokens.reservations)).status,
    200,
  );
  for (const name of ["finance", "auditor", "unprivileged"] as const) {
    assert.equal((await call("/api/whatsapp/intel", tokens[name])).status, 403);
  }
  assert.equal((await call("/api/whatsapp/intel")).status, 401);
  assert.equal((await call("/api/whatsapp/web/chats")).status, 401);
  assert.equal((await call("/api/whatsapp/web/chats", tokens.finance)).status, 403);
  assert.ok([200, 503].includes((await call("/api/whatsapp/web/chats", tokens.sales)).status));
});

test(
  "C6 client-supplied role values cannot escalate",
  { skip: !enabled || !tokens.unprivileged },
  async () => {
    requireTokens(["unprivileged"]);
    for (const role of ["admin", "finance", "sales"]) {
      const res = await call(
        "/api/finance/journals",
        tokens.unprivileged,
        "POST",
        { role, reference: `CLIENT-ROLE-ESCALATION-${role}`, memo: "authorization test", lines: [] },
      );
      assert.equal(res.status, 403, `body role=${role} escalated privileges`);
    }
  },
);

test(
  "C7 sensitive asset remains blocked on staging",
  { skip: !enabled || (!IAM_PROXY && !process.env.STAGING_IAM_TOKEN) },
  async () => {
    const headers: Record<string, string> = {};
    if (process.env.STAGING_IAM_TOKEN) headers["X-Serverless-Authorization"] = `Bearer ${process.env.STAGING_IAM_TOKEN}`;
    if (origin) headers.Host = origin.hostname;
    const res = await fetch(
      `${REQUEST_BASE}/assets/aistudio/lead_interception_report_0546ca1d.json`,
      { headers },
    );
    assert.equal(res.status, 404);
    assert.match(res.headers.get("cache-control") || "", /no-store/);
    const body = await res.text();
    assert.ok(!body.includes("lead"), "customer data in staging response");
  },
);


test(
  "C8 platform and partner administrators are confined to their mapped workspaces",
  { skip: !enabled || !tokens.admin || !tokens.partnerAdmin || !process.env.STAGING_PARTNER_HOST },
  async () => {
    requireTokens(["admin", "partnerAdmin", "unprivileged"]);
    const platformHost = process.env.STAGING_PLATFORM_HOST || origin!.hostname;
    const partnerHost = process.env.STAGING_PARTNER_HOST!;
    const platform = await call("/api/tenant/context", tokens.admin, "GET", undefined, platformHost);
    assert.equal(platform.status, 200, "platform admin could not enter platform workspace");
    assert.equal((platform.body as any)?.tenant?.type, "platform");
    const partner = await call("/api/tenant/context", tokens.partnerAdmin, "GET", undefined, partnerHost);
    assert.equal(partner.status, 200, `partner admin could not enter partner workspace: ${JSON.stringify(partner.body)}`);
    assert.equal((partner.body as any)?.tenant?.type, "partner");
    assert.equal((partner.body as any)?.tenant?.slug, "reservationsandsales-staging");
    assert.equal((await call("/api/partner/dashboard", tokens.partnerAdmin, "GET", undefined, partnerHost)).status, 200);
    assert.equal((await call("/api/partner/dashboard", tokens.unprivileged, "GET", undefined, partnerHost)).status, 403);
    assert.equal((await call("/api/partner/dashboard", tokens.partnerAdmin, "GET", undefined, platformHost)).status, 403);
  },
);
