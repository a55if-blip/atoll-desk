import type { Application, RequestHandler } from 'express';
import type { AuthRequest } from '../middleware/auth.ts';
import { requireAuth } from '../middleware/auth.ts';
import { normalizeRequestHostname } from './tenantPolicy.ts';
import {
  createPartnerRegistration,
  getPartnerRegistration,
  updatePartnerRegistration,
  validatePartnerProfileUpdate,
  validatePartnerRegistration,
  type PartnerProfileUpdateInput,
  type PartnerRegistrationIdentity,
  type ValidatedPartnerRegistration,
} from './partnerRegistration.ts';

interface RegistrationSummary {
  tenant: { id: string; slug: string; displayName: string; status: string };
  workspace: { hostname: string | null; verifiedAt: Date | null };
  contact: { whatsappE164: string | null };
  nextSteps: Array<{ id: string; status: string }>;
}

export interface PartnerRegistrationRouteDependencies {
  requireAuth?: RequestHandler;
  createRegistration?: (input: { registration: ValidatedPartnerRegistration; identity: PartnerRegistrationIdentity }) => Promise<RegistrationSummary | null>;
  getRegistration?: (identity: PartnerRegistrationIdentity) => Promise<RegistrationSummary | null>;
  updateRegistration?: (identity: PartnerRegistrationIdentity, update: PartnerProfileUpdateInput) => Promise<RegistrationSummary | null>;
  baseDomain?: string;
  registrationHosts?: string;
  isRegistrationHost?: (host: string) => boolean;
}

function verifiedIdentity(req: AuthRequest): PartnerRegistrationIdentity | null {
  const uid = String(req.user?.uid || '').trim();
  const email = String(req.user?.email || '').trim().toLowerCase();
  const userId = req.dbUser?.id;
  if (req.user?.email_verified !== true || !uid || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !Number.isInteger(userId) || !userId) {
    return null;
  }
  return { uid, email, userId };
}

function isAllowedRegistrationHost(host: string, configuredHosts: string): boolean {
  const hostname = normalizeRequestHostname(host);
  if (!hostname) return false;
  const allowed = configuredHosts.split(',').map((value) => normalizeRequestHostname(value)).filter(Boolean);
  return allowed.includes(hostname);
}

function isUniqueViolation(error: unknown): boolean {
  const seen = new Set<object>();
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current && typeof current === 'object'; depth += 1) {
    if (seen.has(current)) break;
    seen.add(current);
    const record = current as Record<string, unknown>;
    if (record.code === '23505') return true;
    current = record.cause;
  }
  return false;
}

function isValidationError(error: unknown): boolean {
  return error instanceof Error && error.message.startsWith('INVALID_PARTNER_');
}

export function registerPartnerRegistrationRoutes(
  app: Application,
  dependencies: PartnerRegistrationRouteDependencies = {},
): void {
  const auth = dependencies.requireAuth ?? requireAuth;
  const createRegistration = dependencies.createRegistration ?? createPartnerRegistration;
  const getRegistration = dependencies.getRegistration ?? getPartnerRegistration;
  const updateRegistration = dependencies.updateRegistration ?? updatePartnerRegistration;
  const baseDomain = dependencies.baseDomain ?? process.env.ATOLL_PARTNER_BASE_DOMAIN ?? 'atolldesk.xyz';
  const registrationHosts = dependencies.registrationHosts ?? process.env.ATOLL_PARTNER_REGISTRATION_HOSTS ?? process.env.ATOLL_PLATFORM_HOSTS ?? 'atolldesk.xyz';
  const isRegistrationHost = dependencies.isRegistrationHost ?? ((host: string) => isAllowedRegistrationHost(host, registrationHosts));

  app.get('/api/partners/onboarding', auth, async (req: AuthRequest, res) => {
    if (!isRegistrationHost(String(req.headers.host || ''))) return res.status(403).json({ error: 'Partner registration is available only on the Atoll Desk platform domain.' });
    const identity = verifiedIdentity(req);
    if (!identity) return res.status(403).json({ error: 'A verified email account is required to manage partner onboarding.' });
    try {
      const registration = await getRegistration(identity);
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      res.setHeader('Pragma', 'no-cache');
      return res.json(registration ? { registered: true, ...registration } : { registered: false });
    } catch (error) {
      console.error('Partner onboarding lookup failed:', error instanceof Error ? error.name : 'unknown error');
      return res.status(503).json({ error: 'Partner onboarding status is temporarily unavailable.' });
    }
  });

  app.post('/api/partners/register', auth, async (req: AuthRequest, res) => {
    if (!isRegistrationHost(String(req.headers.host || ''))) return res.status(403).json({ error: 'Partner registration is available only on the Atoll Desk platform domain.' });
    const identity = verifiedIdentity(req);
    if (!identity) return res.status(403).json({ error: 'A verified email account is required to register a partner workspace.' });
    try {
      const registration = validatePartnerRegistration({
        displayName: req.body?.displayName,
        slug: req.body?.slug,
        whatsappE164: req.body?.whatsappE164,
      }, baseDomain);
      const created = await createRegistration({ registration, identity });
      if (!created) return res.status(503).json({ error: 'Partner workspace registration could not be completed.' });
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.status(201).json({ registered: true, ...created });
    } catch (error) {
      if (isValidationError(error)) return res.status(400).json({ error: 'Check the business name, workspace address and WhatsApp number.' });
      if (isUniqueViolation(error)) return res.status(409).json({ error: 'A workspace registration or contact with these details already exists. Existing workspace details are unavailable.' });
      console.error('Partner self-registration failed:', error instanceof Error ? error.name : 'unknown error');
      return res.status(503).json({ error: 'Partner workspace registration is temporarily unavailable.' });
    }
  });

  app.patch('/api/partners/onboarding', auth, async (req: AuthRequest, res) => {
    if (!isRegistrationHost(String(req.headers.host || ''))) return res.status(403).json({ error: 'Partner registration is available only on the Atoll Desk platform domain.' });
    const identity = verifiedIdentity(req);
    if (!identity) return res.status(403).json({ error: 'A verified email account is required to manage partner onboarding.' });
    try {
      const update = validatePartnerProfileUpdate(req.body);
      const updated = await updateRegistration(identity, update);
      if (!updated) return res.status(404).json({ error: 'A pending workspace owned by this verified identity was not found.' });
      res.setHeader('Cache-Control', 'private, no-store, max-age=0');
      return res.json({ registered: true, ...updated });
    } catch (error) {
      if (isValidationError(error)) return res.status(400).json({ error: 'Provide a valid business name or E.164 WhatsApp number to update.' });
      if (isUniqueViolation(error)) return res.status(409).json({ error: 'That contact is already associated with another workspace.' });
      console.error('Partner onboarding profile update failed:', error instanceof Error ? error.name : 'unknown error');
      return res.status(503).json({ error: 'Partner onboarding profile could not be updated.' });
    }
  });
}
