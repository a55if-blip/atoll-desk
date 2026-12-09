import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';
import { resolveFirebaseAudience } from '../lib/firebase-config.ts';
import { shouldUseStagingTestAuth, verifyStagingTestToken } from '../lib/stagingTestAuth.ts';

function resolveExpectedAudience(): string {
  return resolveFirebaseAudience(process.env);
}

export interface AuthRequest extends Request {
  user?: DecodedIdToken;
  dbUser?: {
    id: number;
    uid: string;
    email: string;
    displayName: string | null;
    photoUrl: string | null;
  };
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Sign in with your Atoll Desk account to continue.' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    // Only the dedicated synthetic issuer is routed to the HMAC verifier on
    // the exact staging service. Real staging Firebase ID tokens still pass
    // through Firebase Admin with revocation checks against the isolated project.
    const useStagingTestAuth = shouldUseStagingTestAuth(
      token,
      process.env.K_SERVICE,
      process.env.STAGING_TEST_AUTH_ENABLED,
    );
    const expectedAudience = useStagingTestAuth
      ? (process.env.STAGING_TEST_AUTH_AUDIENCE || 'atoll-desk-staging')
      : resolveExpectedAudience();
    const decodedToken = useStagingTestAuth
      ? verifyStagingTestToken(
          token,
          process.env.STAGING_TEST_AUTH_SECRET || '',
          expectedAudience,
          (process.env.STAGING_TEST_REVOKED_JTIS || '').split(',').map((value) => value.trim()).filter(Boolean),
        )
      : await adminAuth.verifyIdToken(token, true);
    const audiences = Array.isArray(decodedToken.aud) ? decodedToken.aud : [decodedToken.aud];
    if (!expectedAudience || !audiences.includes(expectedAudience)) {
      return res.status(401).json({ error: 'Unauthorized: token audience is not accepted.' });
    }
    req.user = decodedToken;
    const dbUser = await getOrCreateUser(
      decodedToken.uid,
      decodedToken.email || `${decodedToken.uid}@atolldesk.local`,
      decodedToken.name || null,
      decodedToken.picture || null
    );
    req.dbUser = dbUser;
    next();
  } catch (error) {
    console.error('Error verifying authenticated request token:', error instanceof Error ? error.message : 'unknown error');
    return res.status(401).json({ error: 'Unauthorized: Please sign in again.' });
  }
};

export type AtollRole = 'admin' | 'finance' | 'sales' | 'reservations' | 'auditor';

function configuredEmails(variable: string): Set<string> {
  return new Set(
    (process.env[variable] || '')
      .split(',')
      .map((email) => email.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Authorization is deny-by-default. Roles may come from verified Firebase custom
 * claims or explicit, deployment-managed email allowlists. Never trust a role,
 * approver name, or permission supplied in the request body.
 */
export function requireAnyRole(...allowedRoles: AtollRole[]) {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    const email = String(req.user?.email || '').trim().toLowerCase();
    const verified = req.user?.email_verified === true;
    const claimRole = req.user?.role;
    const claimRoles = Array.isArray(req.user?.roles) ? req.user.roles : [];
    const roles = new Set<string>([
      ...(typeof claimRole === 'string' ? [claimRole] : []),
      ...claimRoles.filter((role: unknown): role is string => typeof role === 'string'),
    ]);

    if (verified && configuredEmails('ATOLL_ADMIN_EMAILS').has(email)) {
      roles.add('admin');
    }
    if (verified && configuredEmails('ATOLL_FINANCE_EMAILS').has(email)) {
      roles.add('finance');
    }
    if (verified && configuredEmails('ATOLL_SALES_EMAILS').has(email)) {
      roles.add('sales');
    }
    if (verified && configuredEmails('ATOLL_RESERVATIONS_EMAILS').has(email)) {
      roles.add('reservations');
    }
    if (verified && configuredEmails('ATOLL_AUDITOR_EMAILS').has(email)) {
      roles.add('auditor');
    }

    const authorized = roles.has('admin') || allowedRoles.some((role) => roles.has(role));
    if (!authorized) {
      return res.status(403).json({ error: 'You do not have permission to access this Atoll Desk operation.' });
    }
    next();
  };
}
