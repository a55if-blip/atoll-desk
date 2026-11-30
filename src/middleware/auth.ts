import type { NextFunction, Request, Response } from 'express';
import type { DecodedIdToken } from 'firebase-admin/auth';
import { adminAuth } from '../lib/firebase-admin.ts';
import { getOrCreateUser } from '../db/users.ts';
import firebaseConfig from '../../firebase-applet-config.json' with { type: 'json' };

const configuredAudience = (process.env.FIREBASE_AUDIENCE || firebaseConfig.projectId).trim();
// Fail closed when config still contains the repo placeholder.
const EXPECTED_AUDIENCE = configuredAudience === 'SET_IN_DEPLOYMENT_ENV' ? '' : configuredAudience;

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
    return res.status(401).json({ error: 'Sign in with Google to save or generate media.' });
  }

  const token = authHeader.split('Bearer ')[1];
  try {
    const decodedToken = await adminAuth.verifyIdToken(token, true);
    const audiences = Array.isArray(decodedToken.aud) ? decodedToken.aud : [decodedToken.aud];
    if (!EXPECTED_AUDIENCE || !audiences.includes(EXPECTED_AUDIENCE)) {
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
    console.error('Error verifying Firebase ID token:', error);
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
