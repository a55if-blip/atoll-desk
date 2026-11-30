import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const config = JSON.parse(
  readFileSync(new URL("../firebase-applet-config.json", import.meta.url), "utf8")
);

test("firebase-applet-config.json carries no embedded credentials or project identifiers", () => {
  const credentialKeys = [
    "projectId",
    "appId",
    "apiKey",
    "authDomain",
    "firestoreDatabaseId",
    "storageBucket",
    "messagingSenderId",
    "oAuthClientId",
  ];
  for (const key of credentialKeys) {
    const value = String(config[key] ?? "");
    assert.ok(
      value === "SET_IN_DEPLOYMENT_ENV" || value === "",
      `${key} contains an embedded value: ${value.slice(0, 12)}...`
    );
  }
  assert.ok(!String(config.apiKey ?? "").startsWith("AIzaSy"), "apiKey still looks like a live key");
});
