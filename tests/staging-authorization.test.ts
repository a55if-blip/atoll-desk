import assert from "node:assert/strict";
import { test } from "node:test";

// These tests execute only when a staging environment is explicitly configured.
// Never point STAGING_BASE_URL at the production service.
const BASE = (process.env.STAGING_BASE_URL || "").replace(/\/$/, "");
const enabled = BASE.length > 0 && BASE.includes("staging");

const tokens = {
  admin: process.env.STAGING_ADMIN_TOKEN,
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
) {
  const headers: Record<string, string> = {};
  if (token) headers.Authorization = `Bearer ${token}`;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(`${BASE}${path}`, {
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
  for (const name of names) {
    assert.ok(tokens[name], `missing staging token: ${name}`);
  }
}

test(
  "C1 valid tokens grant only role-appropriate access",
  { skip: !enabled },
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
      const me = await call("/api/me", tokens[name]);
      assert.equal(me.status, 200, `${name} was not authenticated`);
    }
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
  { skip: !enabled },
  async () => {
    requireTokens(["expired", "revoked"]);
    assert.equal((await call("/api/me", tokens.expired)).status, 401);
    const revoked = (await call("/api/me", tokens.revoked)).status;
    assert.ok([401, 403].includes(revoked), `revoked user returned ${revoked}`);
  },
);

test("C3 cross-user record access is denied", { skip: !enabled }, async () => {
  requireTokens(["userA", "userB"]);
  const recordA = process.env.STAGING_RECORD_A_ID;
  const recordB = process.env.STAGING_RECORD_B_ID;
  assert.ok(recordA && recordB, "synthetic record IDs required");
  const paths = [
    `/api/chat/history?recordId=${recordA}`,
    `/api/whatsapp/web/chats/${encodeURIComponent(recordB)}/messages`,
  ];
  for (const path of paths) {
    const a = await call(path, tokens.userA);
    const b = await call(path, tokens.userB);
    assert.ok(
      a.status === 200 || a.status === 404,
      `owner request failed: ${path}`,
    );
    assert.ok(
      [403, 404].includes(b.status),
      `cross-user access allowed: ${path} -> ${b.status}`,
    );
  }
});

test("C4 finance write boundaries", { skip: !enabled }, async () => {
  requireTokens([
    "finance",
    "sales",
    "reservations",
    "auditor",
    "unprivileged",
  ]);
  const body = { lines: [], approvedBy: "attacker@example.com" };
  assert.equal(
    (await call("/api/finance/journals", tokens.finance, "POST", body)).status,
    200,
  );
  for (const name of [
    "sales",
    "reservations",
    "auditor",
    "unprivileged",
  ] as const) {
    const res = await call("/api/finance/journals", tokens[name], "POST", body);
    assert.equal(res.status, 403, `${name} could write a journal`);
  }
});

test("C5 WhatsApp boundaries", { skip: !enabled }, async () => {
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
});

test(
  "C6 client-supplied role values cannot escalate",
  { skip: !enabled },
  async () => {
    requireTokens(["unprivileged"]);
    for (const role of ["admin", "finance", "sales"]) {
      const res = await call(
        "/api/finance/state",
        tokens.unprivileged,
        "POST",
        { role },
      );
      assert.equal(res.status, 403, `body role=${role} escalated privileges`);
    }
  },
);

test(
  "C7 sensitive asset remains blocked on staging",
  { skip: !enabled },
  async () => {
    const res = await fetch(
      `${BASE}/assets/aistudio/lead_interception_report_0546ca1d.json`,
    );
    assert.equal(res.status, 404);
    assert.match(res.headers.get("cache-control") || "", /no-store/);
    const body = await res.text();
    assert.ok(!body.includes("lead"), "customer data in staging response");
  },
);
