import type { FirebaseOptions } from 'firebase/app';

export type FirebaseEnvironment = Record<string, string | undefined>;

const DEPLOYMENT_PLACEHOLDER = 'SET_IN_DEPLOYMENT_ENV';

function isUnresolvedDeploymentValue(value: string | undefined): boolean {
  const candidate = value?.trim();
  if (!candidate) return false;
  return candidate === DEPLOYMENT_PLACEHOLDER ||
    /^(?:placeholder|changeme|todo|dummy|example|your(?:[-_].*)?)$/i.test(candidate) ||
    /\$\{[^}]+\}/.test(candidate) ||
    /^<[^>]+>$/.test(candidate);
}

export function resolveFirebaseProjectId(env: FirebaseEnvironment): string {
  const projectId = env.FIREBASE_PROJECT_ID?.trim();
  if (!projectId || isUnresolvedDeploymentValue(projectId)) {
    throw new Error('FIREBASE_PROJECT_ID must be set to the verified Firebase project ID.');
  }
  return projectId;
}

export function resolveFirebaseAudience(env: FirebaseEnvironment): string {
  const audience = env.FIREBASE_AUDIENCE?.trim() || resolveFirebaseProjectId(env);
  if (!audience || isUnresolvedDeploymentValue(audience)) {
    throw new Error('FIREBASE_AUDIENCE must be a valid Firebase token audience.');
  }
  return audience;
}

export function resolveFirebaseClientConfig(
  baseConfig: FirebaseOptions,
  env: FirebaseEnvironment,
): FirebaseOptions {
  for (const [name, rawValue] of Object.entries(env)) {
    if (name.startsWith('VITE_FIREBASE_') && isUnresolvedDeploymentValue(rawValue)) {
      throw new Error(`${name} contains an unresolved deployment placeholder.`);
    }
  }
  const storageBucket = env.VITE_FIREBASE_STORAGE_BUCKET?.trim() || baseConfig.storageBucket;
  const measurementId = env.VITE_FIREBASE_MEASUREMENT_ID?.trim() || baseConfig.measurementId;
  const config: FirebaseOptions = {
    apiKey: env.VITE_FIREBASE_API_KEY?.trim() || baseConfig.apiKey,
    authDomain: env.VITE_FIREBASE_AUTH_DOMAIN?.trim() || baseConfig.authDomain,
    projectId: env.VITE_FIREBASE_PROJECT_ID?.trim() || baseConfig.projectId,
    appId: env.VITE_FIREBASE_APP_ID?.trim() || baseConfig.appId,
    messagingSenderId:
      env.VITE_FIREBASE_MESSAGING_SENDER_ID?.trim() || baseConfig.messagingSenderId,
    ...(storageBucket && storageBucket !== DEPLOYMENT_PLACEHOLDER ? { storageBucket } : {}),
    ...(measurementId && measurementId !== DEPLOYMENT_PLACEHOLDER ? { measurementId } : {}),
  };

  const required: Array<keyof FirebaseOptions> = [
    'apiKey',
    'authDomain',
    'projectId',
    'appId',
    'messagingSenderId',
  ];
  const missing = required.filter((key) => {
    const value = config[key];
    return typeof value !== 'string' || !value.trim() || isUnresolvedDeploymentValue(value);
  });

  if (missing.length) {
    const envNames = missing.map((key) => `VITE_FIREBASE_${String(key).replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase()}`);
    throw new Error(`Firebase web configuration is incomplete. Set: ${envNames.join(', ')}.`);
  }

  return config;
}
