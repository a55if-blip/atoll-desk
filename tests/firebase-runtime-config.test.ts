import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";

const configModule = await import("../src/lib/firebase-config.ts");
const baseConfig = JSON.parse(
  readFileSync(new URL("../firebase-applet-config.json", import.meta.url), "utf8"),
);

test("server Firebase project ID must come from explicit deployment configuration", () => {
  assert.equal(typeof configModule.resolveFirebaseProjectId, "function");
  assert.equal(
    configModule.resolveFirebaseProjectId({ FIREBASE_PROJECT_ID: " atoll-prod " }),
    "atoll-prod",
  );
  assert.throws(
    () => configModule.resolveFirebaseProjectId({}),
    /FIREBASE_PROJECT_ID/,
  );
  assert.throws(
    () => configModule.resolveFirebaseProjectId({ FIREBASE_PROJECT_ID: "SET_IN_DEPLOYMENT_ENV" }),
    /FIREBASE_PROJECT_ID/,
  );
});

test("Firebase audience defaults to the validated project ID and supports an explicit override", () => {
  assert.equal(typeof configModule.resolveFirebaseAudience, "function");
  assert.equal(
    configModule.resolveFirebaseAudience({ FIREBASE_PROJECT_ID: "atoll-prod" }),
    "atoll-prod",
  );
  assert.equal(
    configModule.resolveFirebaseAudience({
      FIREBASE_PROJECT_ID: "atoll-prod",
      FIREBASE_AUDIENCE: "custom-audience",
    }),
    "custom-audience",
  );
  assert.throws(
    () => configModule.resolveFirebaseAudience({
      FIREBASE_PROJECT_ID: "atoll-prod",
      FIREBASE_AUDIENCE: "SET_IN_DEPLOYMENT_ENV",
    }),
    /FIREBASE_AUDIENCE/,
  );
});

test("Firebase web config uses Vite deployment variables instead of repository placeholders", () => {
  assert.equal(typeof configModule.resolveFirebaseClientConfig, "function");
  const resolved = configModule.resolveFirebaseClientConfig(baseConfig, {
    VITE_FIREBASE_API_KEY: "web-api-key",
    VITE_FIREBASE_AUTH_DOMAIN: "atoll-prod.firebaseapp.com",
    VITE_FIREBASE_PROJECT_ID: "atoll-prod",
    VITE_FIREBASE_APP_ID: "web-app-id",
    VITE_FIREBASE_MESSAGING_SENDER_ID: "123456789",
  });
  assert.equal(resolved.apiKey, "web-api-key");
  assert.equal(resolved.authDomain, "atoll-prod.firebaseapp.com");
  assert.equal(resolved.projectId, "atoll-prod");
  assert.equal(resolved.appId, "web-app-id");
  assert.equal(resolved.messagingSenderId, "123456789");
  assert.equal(resolved.storageBucket, undefined);
  assert.equal("firestoreDatabaseId" in resolved, false);
  assert.throws(
    () => configModule.resolveFirebaseClientConfig(baseConfig, {}),
    /VITE_FIREBASE_/,
  );
});


test('Firebase startup configuration rejects common unresolved deployment placeholders', () => {
  for (const value of ['placeholder', 'YOUR_FIREBASE_PROJECT_ID', '${FIREBASE_PROJECT_ID}', '<project-id>']) {
    assert.throws(() => configModule.resolveFirebaseProjectId({ FIREBASE_PROJECT_ID: value }), /FIREBASE_PROJECT_ID/);
  }
  assert.throws(() => configModule.resolveFirebaseAudience({
    FIREBASE_PROJECT_ID: 'atoll-prod',
    FIREBASE_AUDIENCE: '${FIREBASE_AUDIENCE}',
  }), /FIREBASE_AUDIENCE/);
  assert.throws(() => configModule.resolveFirebaseClientConfig(baseConfig, {
    VITE_FIREBASE_API_KEY: 'placeholder',
    VITE_FIREBASE_AUTH_DOMAIN: 'atoll-prod.firebaseapp.com',
    VITE_FIREBASE_PROJECT_ID: 'atoll-prod',
    VITE_FIREBASE_APP_ID: 'web-app-id',
    VITE_FIREBASE_MESSAGING_SENDER_ID: '123456789',
  }), /VITE_FIREBASE_API_KEY/);
});
