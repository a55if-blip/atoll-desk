import assert from "node:assert/strict";
import { test } from "node:test";
process.env.FIREBASE_PROJECT_ID ||= "atoll-desk-test-project";
const { requireAnyRole } = await import("../src/middleware/auth.ts");

type User = Record<string, unknown>;

function run(user: User | undefined, allowed: string[], bodyRole?: string) {
  let status = 200;
  let nextCalled = false;
  let payload: unknown;
  const req = {
    user,
    body: bodyRole ? { role: bodyRole } : {},
  } as any;
  const res = {
    status(code: number) {
      status = code;
      return this;
    },
    json(value: unknown) {
      payload = value;
      return this;
    },
  } as any;
  requireAnyRole(...(allowed as any))(req, res, (() => {
    nextCalled = true;
  }) as any);
  return { status, nextCalled, payload };
}

test("anonymous request is denied by default", () => {
  const result = run(undefined, ["finance"]);
  assert.equal(result.status, 403);
  assert.equal(result.nextCalled, false);
});

test("unverified email on allowlist is denied", () => {
  process.env.ATOLL_FINANCE_EMAILS = "finance@example.com";
  const result = run({ email: "finance@example.com", email_verified: false }, [
    "finance",
  ]);
  assert.equal(result.status, 403);
  assert.equal(result.nextCalled, false);
});

test("verified email on allowlist is granted its role", () => {
  process.env.ATOLL_FINANCE_EMAILS = "finance@example.com";
  const result = run({ email: "FINANCE@example.com", email_verified: true }, [
    "finance",
  ]);
  assert.equal(result.status, 200);
  assert.equal(result.nextCalled, true);
});

test("verified user without required role gets 403", () => {
  delete process.env.ATOLL_FINANCE_EMAILS;
  const result = run({ email: "someone@example.com", email_verified: true }, [
    "finance",
  ]);
  assert.equal(result.status, 403);
  assert.equal(result.nextCalled, false);
});

test("admin claim bypasses role restriction", () => {
  const result = run({ role: "admin", email_verified: true }, ["finance"]);
  assert.equal(result.nextCalled, true);
});

test("claim role grants only its own boundary", () => {
  const finance = run({ role: "finance", email_verified: true }, ["finance"]);
  const adminOnly = run({ role: "finance", email_verified: true }, ["admin"]);
  assert.equal(finance.nextCalled, true);
  assert.equal(adminOnly.status, 403);
  assert.equal(adminOnly.nextCalled, false);
});

test("client-supplied body role cannot grant access", () => {
  const result = run(
    { email: "attacker@example.com", email_verified: true },
    ["finance"],
    "admin",
  );
  assert.equal(result.status, 403);
  assert.equal(result.nextCalled, false);
});

test("auditor role cannot reach finance writes", () => {
  process.env.ATOLL_AUDITOR_EMAILS = "auditor@example.com";
  const readOnly = run({ email: "auditor@example.com", email_verified: true }, [
    "auditor",
  ]);
  const write = run({ email: "auditor@example.com", email_verified: true }, [
    "finance",
  ]);
  assert.equal(readOnly.nextCalled, true);
  assert.equal(write.status, 403);
});
