import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { after, before, test } from "node:test";

const PORT = 3199;
const BASE = `http://127.0.0.1:${PORT}`;
let child: ChildProcess | undefined;

const protectedGet = [
  "/api/me",
  "/api/system/readiness",
  "/api/finance/state",
  "/api/whatsapp/intel",
  "/api/whatsapp/bridge-status",
  "/api/whatsapp/web/chats",
  "/api/whatsapp/web/chats/%E100%40lid/messages",
  "/api/leads/interception-report",
  "/api/sales/playbook",
  "/api/chat/history",
];
const protectedPost = [
  "/api/finance/journals",
  "/api/finance/refunds/1/approve",
  "/api/chat",
  "/api/intel/ground",
];

before(async () => {
  const env = {
    ...process.env,
    NODE_ENV: "production",
    ATOLL_ALLOW_LOCALHOST_API: "true",
    FIREBASE_PROJECT_ID: "atoll-desk-test-project",
    FIREBASE_AUDIENCE: "atoll-desk-test-project",
    PORT: String(PORT),
    APP_URL: BASE,
    SQL_DB_NAME: "placeholder",
    WHATSAPP_BRIDGE_PORT: "8787",
    CLOUD_SQL_PROJECT_ID: "maldivesagent-72de7-492913",
    CLOUD_SQL_REGION: "us-west1",
    SQL_HOST: "/tmp/no-socket",
    SQL_USER: "placeholder",
    SQL_PASSWORD: "placeholder",
    GEMINI_API_KEY: "placeholder",
    VITE_GOOGLE_MAPS_API_KEY: "placeholder",
    ATOLL_ADMIN_EMAILS: "",
    ATOLL_FINANCE_EMAILS: "",
    ATOLL_SALES_EMAILS: "",
    ATOLL_RESERVATIONS_EMAILS: "",
  };
  child = spawn(process.execPath, ["--import", "tsx", "server.ts"], {
    cwd: new URL("..", import.meta.url).pathname,
    env,
    stdio: ["ignore", "pipe", "pipe"],
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error("server did not start in 25s")),
      25000,
    );
    const onData = (chunk: Buffer) => {
      if (chunk.toString().includes("listening")) {
        clearTimeout(timer);
        resolve();
      }
    };
    child?.stdout?.on("data", onData);
    child?.on("exit", (code) => {
      clearTimeout(timer);
      reject(new Error(`server exited early with ${code}`));
    });
  });
});

after(() => {
  child?.kill("SIGTERM");
});

test("anonymous GET requests to protected routes return 401", async () => {
  for (const path of protectedGet) {
    const res = await fetch(`${BASE}${path}`);
    assert.equal(res.status, 401, `GET ${path} returned ${res.status}`);
    assert.match(res.headers.get("cache-control") || "", /no-store/, "GET " + path + " must not be cached");
  }
});

test("anonymous POST requests to protected routes return 401", async () => {
  for (const path of protectedPost) {
    const res = await fetch(`${BASE}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: "{}",
    });
    assert.equal(res.status, 401, `POST ${path} returned ${res.status}`);
  }
});

test("invalid bearer token is rejected on a representative protected route", async () => {
  const res = await fetch(`${BASE}/api/finance/state`, {
    headers: { Authorization: "Bearer invalid.token.value" },
  });
  assert.equal(res.status, 401);
});

test("public homepage and static assets remain reachable", async () => {
  const home = await fetch(`${BASE}/`);
  assert.equal(home.status, 200);
  const asset = await fetch(`${BASE}/assets/aistudio/hotels_36926d9b.csv`);
  assert.equal(asset.status, 200);
});

test("lead export path returns 404 with no-store headers", async () => {
  const res = await fetch(
    `${BASE}/assets/aistudio/lead_interception_report_0546ca1d.json`,
  );
  assert.equal(res.status, 404);
  assert.match(res.headers.get("cache-control") || "", /no-store/);
  const body = await res.text();
  assert.ok(!body.includes("Ahmed"), "lead data leaked in response");
});


test("public finance health probe does not disclose infrastructure metadata", async () => {
  const res = await fetch(BASE + "/api/finance/health");
  assert.ok([200, 503].includes(res.status));
  assert.equal(res.headers.get("x-cloud-sql-project"), null);
  assert.equal(res.headers.get("x-cloud-sql-region"), null);
  const body = await res.json();
  assert.deepEqual(Object.keys(body).sort(), ["ok"]);
  assert.equal(typeof body.ok, "boolean");
});
