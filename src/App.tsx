import React, { Suspense, lazy, useCallback, useEffect, useMemo, useState } from 'react';
import { LogIn, LogOut, Menu, X } from 'lucide-react';
import {
  AuditEvent,
  AvailabilityRecord,
  BankFeedLine,
  BookingFinanceLink,
  BotDivision,
  CatalogCounts,
  CatalogProperty,
  EnquiryRecord,
  ExtractedPlaybookJson,
  HealingIncident,
  InterceptedLead,
  JevBot,
  JevMicroTask,
  JournalEntry,
  JournalLine,
  LedgerAccount,
  ModuleId,
  Property,
  PropertyMediaItem,
  PropertyVideoItem,
  RateRecord,
  RefundCase,
  ResortAdCampaign,
  RolloutPR,
  TreasuryAccount,
} from './types/atoll';
import { useAuth } from './context/AuthContext';
import { getMaldivesTimestamp } from './utils/businessDate';
import {
  CHART_OF_ACCOUNTS,
  INITIAL_AD_CAMPAIGNS,
  INITIAL_AUDIT_EVENTS,
  INITIAL_AVAILABILITY,
  INITIAL_BANK_FEED,
  INITIAL_BOOKING_LINKS,
  INITIAL_BOTS,
  INITIAL_CHANNEL_CONNECTIONS,
  INITIAL_ENQUIRIES,
  INITIAL_HEALING_INCIDENTS,
  INITIAL_JOURNALS,
  INITIAL_PROPERTIES,
  INITIAL_RATES,
  INITIAL_REFUNDS,
  INITIAL_ROLLOUT_PRS,
  INITIAL_SALES_PLAYBOOK,
  INITIAL_TREASURY_ACCOUNTS,
} from './data/seedData';
import { INITIAL_JEV_MICRO_TASKS } from './data/jevMicroTasks';
import {
  calculateMaldivesStayQuote,
  evaluateAvailabilityWindow,
  evaluateRateTriplet,
  formatUsd,
  generateResortKeywordGroups,
  runAutomatedAcceptanceSuite,
  getTodayIsoDate,
  isStayWindowCoveredByRate,
  slugifyResortSubdomain,
  validateJournalLines,
} from './engine/atollEngine';
import {
  catalogPropertyToCommercialProperty,
  loadExtractedPlaybook,
  loadLeadInterceptionReport,
  loadMaldivesCatalog,
} from './utils/dataLoaders';
import { Sidebar } from './components/Sidebar';
import { AuditDrawer } from './components/AuditDrawer';
import { PublicLandingPage } from './components/PublicLandingPage';
import { getPartnerWorkspaceSlug, resolveAtollDeskRoute } from './utils/publicRouting';

const OverviewModule = lazy(() => import('./components/OverviewModule').then((module) => ({ default: module.OverviewModule })));
const ResortsRatesModule = lazy(() => import('./components/ResortsRatesModule').then((module) => ({ default: module.ResortsRatesModule })));
const MediaStudioModule = lazy(() => import('./components/MediaStudioModule').then((module) => ({ default: module.MediaStudioModule })));
const SpatialAtlasModule = lazy(() => import('./components/SpatialAtlasModule').then((module) => ({ default: module.SpatialAtlasModule })));
const AvailabilityModule = lazy(() => import('./components/AvailabilityModule').then((module) => ({ default: module.AvailabilityModule })));
const EnquiriesQuotesModule = lazy(() => import('./components/EnquiriesQuotesModule').then((module) => ({ default: module.EnquiriesQuotesModule })));
const WhatsAppLayerModule = lazy(() => import('./components/WhatsAppLayerModule').then((module) => ({ default: module.WhatsAppLayerModule })));
const AdsChannelsModule = lazy(() => import('./components/AdsChannelsModule').then((module) => ({ default: module.AdsChannelsModule })));
const AtollAiDeskModule = lazy(() => import('./components/AtollAiDeskModule').then((module) => ({ default: module.AtollAiDeskModule })));
const JevWorkforceModule = lazy(() => import('./components/JevWorkforceModule').then((module) => ({ default: module.JevWorkforceModule })));
const AccountingModule = lazy(() => import('./components/AccountingModule').then((module) => ({ default: module.AccountingModule })));
const TreasuryAnalyticsModule = lazy(() => import('./components/TreasuryAnalyticsModule').then((module) => ({ default: module.TreasuryAnalyticsModule })));
const PartnerPlatformModule = lazy(() => import('./components/PartnerPlatformModule').then((module) => ({ default: module.PartnerPlatformModule })));
const ReleaseReadinessModule = lazy(() => import('./components/ReleaseReadinessModule').then((module) => ({ default: module.ReleaseReadinessModule })));
const MarketIntelligenceModule = lazy(() => import('./components/MarketIntelligenceModule').then((module) => ({ default: module.MarketIntelligenceModule })));

const MODULE_TITLES: Record<ModuleId, string> = {
  overview: 'Overview & Rollout',
  resorts: 'Resorts & Verified Rates',
  media_studio: 'Property Gallery & Media Studio',
  spatial_atlas: 'Maldives Atoll Map & 3D Villa',
  availability: 'Availability & Stop-Sale',
  enquiries: 'Enquiries & Quotations',
  whatsapp: 'WhatsApp Layer & Bridge (8787)',
  ads_channels: 'Google Ads, Channels & Bridge',
  ai_desk: 'Atoll AI Desk',
  workforce: 'JEV Nano Bot Workforce',
  accounting: 'Accounting, AR/AP & Refunds',
  treasury: 'Treasury, Wallets & Analytics',
  partner_platform: 'Partner & Platform Dashboards',
  readiness: 'Release Readiness',
  market_intelligence: 'Market Intelligence · Ministry Property Intelligence',
};

function nowStamp(): string {
  return getMaldivesTimestamp();
}

type FinanceErrorCode =
  | 'INVALID_ENDPOINT'
  | 'AUTH_REQUIRED'
  | 'UNAUTHORIZED'
  | 'TIMEOUT'
  | 'NETWORK_ERROR'
  | 'HTTP_ERROR';

class FinanceApiError extends Error {
  readonly status: number;
  readonly code: FinanceErrorCode;
  readonly retryable: boolean;

  constructor(message: string, status: number, code: FinanceErrorCode, retryable = false) {
    super(message);
    this.name = 'FinanceApiError';
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

const FINANCE_API_PREFIX = '/api/finance/';
const FINANCE_REQUEST_TIMEOUT_MS = 18_000;
const FINANCE_COLD_START_STATUSES = new Set([408, 429, 502, 503, 504]);

function normalizeFinanceEndpoint(endpoint: string): string {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    throw new FinanceApiError('Finance endpoint path is required.', 400, 'INVALID_ENDPOINT');
  }
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed) || trimmed.startsWith('//') || trimmed.includes('\\')) {
    throw new FinanceApiError(
      'External or protocol-relative URLs are blocked in financeFetch.',
      400,
      'INVALID_ENDPOINT'
    );
  }
  if (trimmed.split(/[/?#]/).some((segment) => segment === '..')) {
    throw new FinanceApiError(
      'Path traversal segments are blocked in financeFetch.',
      400,
      'INVALID_ENDPOINT'
    );
  }

  const candidate = trimmed.startsWith(FINANCE_API_PREFIX)
    ? trimmed
    : trimmed.startsWith('/')
    ? `/api/finance${trimmed}`
    : `${FINANCE_API_PREFIX}${trimmed}`;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const resolved = new URL(candidate, origin);
  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(resolved.pathname);
  } catch {
    throw new FinanceApiError('Malformed finance endpoint path.', 400, 'INVALID_ENDPOINT');
  }
  if (
    resolved.origin !== origin ||
    !resolved.pathname.startsWith(FINANCE_API_PREFIX) ||
    resolved.pathname === FINANCE_API_PREFIX ||
    decodedPathname.split('/').some((segment) => segment === '..')
  ) {
    throw new FinanceApiError(
      'Blocked non-finance endpoint in financeFetch.',
      400,
      'INVALID_ENDPOINT'
    );
  }

  return `${resolved.pathname}${resolved.search}`;
}

async function extractFinanceErrorMessage(res: Response, fallback: string): Promise<string> {
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (contentType.includes('application/json')) {
    try {
      const payload = await res.clone().json();
      if (typeof payload?.error === 'string' && payload.error.trim()) {
        return payload.error.trim();
      }
      if (typeof payload?.message === 'string' && payload.message.trim()) {
        return payload.message.trim();
      }
    } catch {
      // Fall back to default message on invalid JSON body
    }
  }
  return fallback;
}

function getColdStartBackoffMs(attempt: number, retryAfterHeader?: string | null): number {
  if (retryAfterHeader) {
    const seconds = Number(retryAfterHeader);
    if (Number.isFinite(seconds) && seconds > 0 && seconds <= 5) {
      return Math.round(seconds * 1000);
    }
  }
  const baseMs = Math.min(5000, 750 * 2 ** (attempt - 1));
  const jitterMs = Math.floor(Math.random() * 250);
  return baseMs + jitterMs;
}

export default function App() {
  const { user, loading: authLoading, signInWithGoogle, signInWithEmail, sendPasswordReset, signOutUser, getIdToken, authError } = useAuth();
  const partnerWorkspaceSlug = getPartnerWorkspaceSlug(window.location.pathname);
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginNotice, setLoginNotice] = useState<string | null>(null);
  const [activeModule, setActiveModule] = useState<ModuleId>(() => {
    const requestedModule = new URLSearchParams(window.location.search).get('module');
    return requestedModule && Object.prototype.hasOwnProperty.call(MODULE_TITLES, requestedModule)
      ? requestedModule as ModuleId
      : 'overview';
  });
  const [partnerWorkspace, setPartnerWorkspace] = useState(false);
  const [platformAdmin, setPlatformAdmin] = useState(false);
  const [workspaceAccessError, setWorkspaceAccessError] = useState<string | null>(null);
  const [partnerOnboardingOnly, setPartnerOnboardingOnly] = useState(false);
  const [workspaceCheckPending, setWorkspaceCheckPending] = useState(true);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);

  // A registered partner domain is a hard workspace boundary: partner users
  // see only their tenant dashboard, never the legacy shared operations UI.
  useEffect(() => {
    let cancelled = false;
    if (!user) {
      setPartnerWorkspace(false);
      setPlatformAdmin(false);
      setWorkspaceAccessError(null);
      setPartnerOnboardingOnly(false);
      setWorkspaceCheckPending(false);
      return;
    }
    setWorkspaceCheckPending(true);
    void (async () => {
      try {
        const token = await getIdToken();
        if (!token) {
          setPartnerWorkspace(false);
          setPlatformAdmin(false);
          setPartnerOnboardingOnly(false);
          setWorkspaceAccessError('Your sign-in session could not be verified. Please sign in again.');
          return;
        }
        const workspaceHeaders: Record<string, string> = { Authorization: `Bearer ${token}` };
        if (partnerWorkspaceSlug) workspaceHeaders['X-Atoll-Workspace-Slug'] = partnerWorkspaceSlug;
        const response = await fetch('/api/tenant/context', {
          headers: workspaceHeaders, cache: 'no-store',
        });
        if (cancelled) return;
        const contentType = response.headers.get('content-type') || '';
        if (!contentType.toLowerCase().includes('application/json')) {
          if (partnerWorkspaceSlug) {
            setPartnerWorkspace(false);
            setPlatformAdmin(false);
            setPartnerOnboardingOnly(false);
            setWorkspaceAccessError('The partner workspace service is unavailable. Please retry when the connection is restored.');
            return;
          }
          // Static hosting may return the SPA shell for unknown /api paths.
          // Only the non-partner platform entry may use legacy compatibility.
          setPartnerWorkspace(false);
          setPlatformAdmin(false);
          setPartnerOnboardingOnly(false);
          setWorkspaceAccessError(null);
          return;
        }
        if (response.ok) {
          const data = await response.json();
          setPartnerWorkspace(data.tenant?.type === 'partner');
          setPlatformAdmin(data.tenant?.type === 'platform' && data.tenant?.role === 'platform_superuser');
          setPartnerOnboardingOnly(false);
          setWorkspaceAccessError(null);
          if (data.tenant?.type === 'partner') setActiveModule('partner_platform');
        } else {
          const data = await response.json().catch(() => ({}));
          if (partnerWorkspaceSlug) {
            setPartnerWorkspace(false);
            setPlatformAdmin(false);
            setPartnerOnboardingOnly(false);
            setWorkspaceAccessError(data.error || 'You are not authorized for this partner workspace.');
            return;
          }
          const onboardingResponse = await fetch('/api/partners/onboarding', {
            headers: { Authorization: `Bearer ${token}` }, cache: 'no-store',
          });
          if (cancelled) return;
          if (onboardingResponse.ok) {
            setPartnerWorkspace(false);
            setPlatformAdmin(false);
            setPartnerOnboardingOnly(true);
            setActiveModule('partner_platform');
            setWorkspaceAccessError(null);
          } else if (response.status !== 404) {
            setPartnerOnboardingOnly(false);
            setWorkspaceAccessError(data.error || 'This workspace is not authorized or its domain has not been verified.');
            setPartnerWorkspace(false);
            setPlatformAdmin(false);
          } else {
            setPartnerWorkspace(false);
            setPlatformAdmin(false);
            setPartnerOnboardingOnly(false);
            setWorkspaceAccessError(null);
          }
        }
      } catch {
        if (!cancelled) {
          setPlatformAdmin(false);
          setPartnerOnboardingOnly(false);
          setWorkspaceAccessError('Unable to verify this workspace. Please retry when the connection is available.');
        }
      } finally {
        if (!cancelled) setWorkspaceCheckPending(false);
      }
    })();
    return () => { cancelled = true; };
  }, [user, getIdToken, partnerWorkspaceSlug]);

  // Persistent Property Media & Cross-Module Handoff State
  const [propertyMedia, setPropertyMedia] = useState<PropertyMediaItem[]>([]);
  const [propertyVideos, setPropertyVideos] = useState<PropertyVideoItem[]>([]);
  const [studioTarget, setStudioTarget] = useState<{
    tab: 'image' | 'video';
    propertyKey: string;
    propertyName: string;
    sourceImage?: PropertyMediaItem;
  } | null>(null);
  const [mapTargetQuery, setMapTargetQuery] = useState<string | null>(null);
  const [adsInitialSubTab, setAdsInitialSubTab] = useState<'ads' | 'channels' | 'playbook' | null>(null);

  const [properties, setProperties] = useState<Property[]>(INITIAL_PROPERTIES);
  const [catalogProperties, setCatalogProperties] = useState<CatalogProperty[]>([]);
  const [catalogCounts, setCatalogCounts] = useState<CatalogCounts>({
    resorts: 0,
    hotels: 0,
    guesthouses: 0,
    totalProperties: 0,
    operatingCount: 0,
    totalRooms: 0,
    totalBeds: 0,
  });
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [interceptedLeads, setInterceptedLeads] = useState<InterceptedLead[]>([]);
  const [extractedPlaybook, setExtractedPlaybook] = useState<ExtractedPlaybookJson | null>(null);
  const [preselectedEnquiryPropId, setPreselectedEnquiryPropId] = useState<string | null>(null);
  const [microTasks, setMicroTasks] = useState<JevMicroTask[]>(INITIAL_JEV_MICRO_TASKS);

  const [rates, setRates] = useState<RateRecord[]>(INITIAL_RATES);
  const [availability, setAvailability] = useState<AvailabilityRecord[]>(INITIAL_AVAILABILITY);
  const [enquiries, setEnquiries] = useState<EnquiryRecord[]>(INITIAL_ENQUIRIES);
  const [bots, setBots] = useState<JevBot[]>(INITIAL_BOTS);
  const [incidents, setIncidents] = useState<HealingIncident[]>(INITIAL_HEALING_INCIDENTS);
  const [ledgerAccounts, setLedgerAccounts] = useState<LedgerAccount[]>(CHART_OF_ACCOUNTS);
  const [journals, setJournals] = useState<JournalEntry[]>(INITIAL_JOURNALS);
  const [bookingLinks, setBookingLinks] = useState<BookingFinanceLink[]>(INITIAL_BOOKING_LINKS);
  const [refunds, setRefunds] = useState<RefundCase[]>(INITIAL_REFUNDS);
  const [treasuryAccounts, setTreasuryAccounts] = useState<TreasuryAccount[]>(
    INITIAL_TREASURY_ACCOUNTS
  );
  const [bankFeed, setBankFeed] = useState<BankFeedLine[]>(INITIAL_BANK_FEED);
  const [prs, setPrs] = useState<RolloutPR[]>(INITIAL_ROLLOUT_PRS);
  const [adCampaigns, setAdCampaigns] = useState<ResortAdCampaign[]>(INITIAL_AD_CAMPAIGNS);
  const [channels] = useState(INITIAL_CHANNEL_CONNECTIONS);
  const [salesPlaybook] = useState(INITIAL_SALES_PLAYBOOK);
  const [auditEvents, setAuditEvents] = useState<AuditEvent[]>(INITIAL_AUDIT_EVENTS);
  const [lastSuiteRunAt, setLastSuiteRunAt] = useState<string | null>(null);
  const [bannerNotice, setBannerNotice] = useState<string | null>(null);

  const refreshPropertyMedia = useCallback(async () => {
    try {
      const res = await fetch('/api/properties/media');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.items)) {
        setPropertyMedia(data.items);
      }
    } catch {
      // Silently ignore during startup transitions
    }
  }, []);

  const refreshPropertyVideos = useCallback(async () => {
    try {
      const res = await fetch('/api/properties/videos');
      if (!res.ok) return;
      const data = await res.json();
      if (Array.isArray(data.items)) {
        setPropertyVideos(data.items);
      }
    } catch {
      // Silently ignore during startup transitions
    }
  }, []);

  const applyFinanceState = useCallback(
    (data: {
      accounts?: LedgerAccount[];
      journals?: JournalEntry[];
      bookingLinks?: BookingFinanceLink[];
      refunds?: RefundCase[];
      treasuryAccounts?: TreasuryAccount[];
      bankFeed?: BankFeedLine[];
      auditEvents?: AuditEvent[];
    }) => {
      if (Array.isArray(data.accounts) && data.accounts.length > 0) {
        setLedgerAccounts(data.accounts);
      }
      if (Array.isArray(data.journals)) setJournals(data.journals);
      if (Array.isArray(data.bookingLinks)) setBookingLinks(data.bookingLinks);
      if (Array.isArray(data.refunds)) setRefunds(data.refunds);
      if (Array.isArray(data.treasuryAccounts)) setTreasuryAccounts(data.treasuryAccounts);
      if (Array.isArray(data.bankFeed)) setBankFeed(data.bankFeed);
      if (Array.isArray(data.auditEvents)) setAuditEvents(data.auditEvents);
    },
    []
  );

  const financeFetch = useCallback(
    async (
      endpoint: string,
      init?: RequestInit,
      options?: { timeoutMs?: number; maxRetries?: number }
    ): Promise<Response> => {
      const normalized = normalizeFinanceEndpoint(endpoint);
      const method = (init?.method || 'GET').toUpperCase();
      const timeoutMs = Math.max(options?.timeoutMs ?? FINANCE_REQUEST_TIMEOUT_MS, 3000);
      const defaultMaxAttempts = method === 'GET' || method === 'HEAD' ? 3 : 2;
      const maxAttempts = Math.min(
        Math.max(options?.maxRetries !== undefined ? options.maxRetries + 1 : defaultMaxAttempts, 1),
        4
      );

      let token: string | null = null;
      try {
        token = await getIdToken(false);
      } catch {
        token = null;
      }

      if (!token) {
        throw new FinanceApiError(
          'Authentication required. Please sign in with Google to access the finance API.',
          401,
          'AUTH_REQUIRED',
          false
        );
      }

      const idempotencyKey =
        method !== 'GET' && method !== 'HEAD'
          ? typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
            ? crypto.randomUUID()
            : `fin-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`
          : null;

      let tokenRefreshed = false;

      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        const headers = new Headers(init?.headers);
        headers.set('Accept', 'application/json');
        headers.set('Authorization', `Bearer ${token}`);
        if (partnerWorkspaceSlug) headers.set('X-Atoll-Workspace-Slug', partnerWorkspaceSlug);
        headers.set('X-Requested-With', 'XMLHttpRequest');
        if (init?.body && !headers.has('Content-Type')) {
          headers.set('Content-Type', 'application/json');
        }
        if (idempotencyKey && !headers.has('X-Idempotency-Key')) {
          headers.set('X-Idempotency-Key', idempotencyKey);
        }

        const controller = new AbortController();
        let timedOut = false;
        const callerSignal = init?.signal;
        const onCallerAbort = () => controller.abort();

        if (callerSignal) {
          if (callerSignal.aborted) {
            throw new FinanceApiError('Finance request was cancelled.', 499, 'NETWORK_ERROR', false);
          }
          callerSignal.addEventListener('abort', onCallerAbort, { once: true });
        }

        const timerId = window.setTimeout(() => {
          timedOut = true;
          controller.abort();
        }, timeoutMs);

        try {
          const response = await fetch(normalized, {
            ...init,
            method,
            headers,
            credentials: 'same-origin',
            signal: controller.signal,
          });

          window.clearTimeout(timerId);
          if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);

          // Automatically force-refresh an expired Firebase token once on 401
          if (response.status === 401 && !tokenRefreshed) {
            tokenRefreshed = true;
            try {
              const freshToken = await getIdToken(true);
              if (freshToken) {
                token = freshToken;
                attempt -= 1;
                continue;
              }
            } catch {
              // Fall through to structured UNAUTHORIZED error below
            }
            throw new FinanceApiError(
              'Your session expired. Please sign in with Google again.',
              401,
              'UNAUTHORIZED',
              false
            );
          }

          if (FINANCE_COLD_START_STATUSES.has(response.status)) {
            if (attempt < maxAttempts) {
              const delayMs = getColdStartBackoffMs(attempt, response.headers.get('Retry-After'));
              await new Promise((resolve) => window.setTimeout(resolve, delayMs));
              continue;
            }
            const fallbackMsg =
              response.status === 503 || response.status === 504 || response.status === 408
                ? 'Finance database is waking from Cloud SQL cold start. Please retry in a moment.'
                : `Finance service returned HTTP ${response.status}.`;
            const detail = await extractFinanceErrorMessage(response, fallbackMsg);
            throw new FinanceApiError(detail, response.status, 'HTTP_ERROR', true);
          }

          if (!response.ok) {
            const detail = await extractFinanceErrorMessage(
              response,
              `Finance API request failed (HTTP ${response.status}).`
            );
            throw new FinanceApiError(
              detail,
              response.status,
              response.status === 401 ? 'UNAUTHORIZED' : 'HTTP_ERROR',
              false
            );
          }

          return response;
        } catch (err) {
          window.clearTimeout(timerId);
          if (callerSignal) callerSignal.removeEventListener('abort', onCallerAbort);

          if (err instanceof FinanceApiError) {
            throw err;
          }

          if (callerSignal?.aborted) {
            throw new FinanceApiError('Finance request was cancelled.', 499, 'NETWORK_ERROR', false);
          }

          const isTimeout = timedOut || (err instanceof DOMException && err.name === 'AbortError');
          if (attempt < maxAttempts) {
            const delayMs = getColdStartBackoffMs(attempt);
            await new Promise((resolve) => window.setTimeout(resolve, delayMs));
            continue;
          }

          if (isTimeout) {
            throw new FinanceApiError(
              'Finance request timed out while waking Cloud SQL. Please retry in a moment.',
              408,
              'TIMEOUT',
              true
            );
          }

          throw new FinanceApiError(
            'Unable to reach the backend finance API. Check your connection and retry.',
            0,
            'NETWORK_ERROR',
            true
          );
        }
      }

      throw new FinanceApiError(
        'Finance API request failed after cold-start retries.',
        503,
        'HTTP_ERROR',
        true
      );
    },
    [getIdToken, partnerWorkspaceSlug]
  );

  const refreshFinanceState = useCallback(async () => {
    if (!user || partnerWorkspaceSlug) return;
    try {
      const res = await financeFetch('/api/finance/state');
      const data = await res.json();
      applyFinanceState(data);
    } catch (err) {
      if (err instanceof FinanceApiError && err.code !== 'AUTH_REQUIRED') {
        setBannerNotice(err.message);
      }
    }
  }, [applyFinanceState, financeFetch, partnerWorkspaceSlug, user]);

  useEffect(() => {
    if (partnerWorkspaceSlug) return;
    refreshPropertyMedia();
    refreshPropertyVideos();
  }, [partnerWorkspaceSlug, refreshPropertyMedia, refreshPropertyVideos]);

  useEffect(() => {
    if (user) {
      refreshFinanceState();
    }
  }, [user, refreshFinanceState]);

  useEffect(() => {
    if (authLoading) return;
    let active = true;
    Promise.all([
      loadMaldivesCatalog(),
      user && !partnerWorkspaceSlug
        ? getIdToken()
            .then((token) => {
              if (!token) return [] as InterceptedLead[];
              return loadLeadInterceptionReport(token);
            })
            .catch((error) => {
              console.warn('Protected lead report is not available for this account:', error);
              return [] as InterceptedLead[];
            })
        : Promise.resolve([] as InterceptedLead[]),
      user && !partnerWorkspaceSlug
        ? getIdToken()
            .then((token) => token ? loadExtractedPlaybook(token) : ({ direct_chats_scanned: 0, messages_scanned: 0, top_greetings: [], top_followups: [], top_closings: [] } as ExtractedPlaybookJson))
            .catch((error) => {
              console.warn('Protected WhatsApp playbook is not available for this account:', error);
              return { direct_chats_scanned: 0, messages_scanned: 0, top_greetings: [], top_followups: [], top_closings: [] } as ExtractedPlaybookJson;
            })
        : Promise.resolve({ direct_chats_scanned: 0, messages_scanned: 0, top_greetings: [], top_followups: [], top_closings: [] } as ExtractedPlaybookJson),
    ])
      .then(([catalog, leads, playbookJson]) => {
        if (!active) return;
        setCatalogProperties(catalog.properties);
        setCatalogCounts(catalog.counts);
        setInterceptedLeads(leads);
        setExtractedPlaybook(playbookJson);
        setCatalogLoading(false);
      })
      .catch((err: unknown) => {
        if (!active) return;
        setCatalogError(
          err instanceof Error ? err.message : 'Unable to load Maldives CSV/JSON data files.'
        );
        setCatalogLoading(false);
      });
    return () => {
      active = false;
    };
  }, [getIdToken, authLoading, partnerWorkspaceSlug, user]);

  const pushAudit = (
    actor: string,
    domain: AuditEvent['domain'],
    action: string,
    detail: string
  ) => {
    setAuditEvents((prev) => [
      {
        id: `AUD-${905 + prev.length}`,
        timestamp: nowStamp(),
        actor,
        domain,
        action,
        detail,
      },
      ...prev,
    ]);
    if (user && !partnerWorkspaceSlug) {
      void financeFetch('/api/finance/audit', {
        method: 'POST',
        body: JSON.stringify({ actor, domain, action, detail }),
      }).catch(() => {
        // Non-fatal background audit sync
      });
    }
  };

  const acceptanceResults = useMemo(
    () =>
      runAutomatedAcceptanceSuite({
        properties,
        rates,
        availability,
        enquiries,
        bots,
        incidents,
        journals,
        bookingLinks,
        refunds,
        treasuryAccounts,
        bankFeed,
      }),
    [
      properties,
      rates,
      availability,
      enquiries,
      bots,
      incidents,
      journals,
      bookingLinks,
      refunds,
      treasuryAccounts,
      bankFeed,
    ]
  );

  // Handlers
  const handleRunAcceptanceSuite = () => {
    const ts = nowStamp();
    setLastSuiteRunAt(ts);
    const passed = acceptanceResults.filter((r) => r.passed).length;
    pushAudit(
      'JEV-QA',
      'Governance',
      `Executed local acceptance precheck (${passed}/15 passed)`,
      passed === 15
        ? 'Local workspace-state precheck is green. Staging/Gate C verification still required.'
        : 'Local precheck detected an unresolved reconciliation item in seeded Treasury data.'
    );
    setBannerNotice(
      passed === 15
        ? 'Local precheck passed 15/15. This is not staging or production acceptance; Gate C/D evidence is still required.'
        : `Local precheck: ${passed}/15 passed. Seeded unmatched card deposit remains unresolved. Run staging acceptance before release.`
    );
  };

  const handleAdvancePr = (prNumber: number) => {
    setPrs((prev) =>
      prev.map((p) => {
        if (p.pr !== prNumber) return p;
        const nextStatus: RolloutPR['status'] =
          p.status === 'Planned'
            ? 'Next'
            : p.status === 'Next'
            ? 'Open'
            : 'Merged';
        pushAudit(
          'Hussain M. (Engineering Lead)',
          'Governance',
          `Updated PR #${p.pr} to ${nextStatus}`,
          `${p.deliverable} (${p.branch})`
        );
        return { ...p, status: nextStatus };
      })
    );
  };

  const handleIngestRate = (
    candidate: Omit<RateRecord, 'id' | 'status' | 'blockReason'>
  ): { status: RateRecord['status']; message: string } => {
    const newId = `RT-2026-${String(rates.length + 1).padStart(3, '0')}`;
    const evaluated = evaluateRateTriplet({ ...candidate, id: newId }, rates);
    setRates((prev) => [evaluated.record, ...prev]);

    if (evaluated.tierViolation) {
      const incidentId = `INC-2611-${String(incidents.length + 1).padStart(2, '0')}`;
      setIncidents((prev) => [
        {
          id: incidentId,
          timestamp: nowStamp(),
          title: `Blocked lower-tier rate overwrite (${newId})`,
          botCode: 'RATE-02',
          severity: 'Security Boundary',
          boundaryBlocked: true,
          diagnosis: evaluated.tierViolationMessage || 'Lower-tier source attempted contract overwrite.',
          actionTaken: 'Supplier contract preserved untouched; incoming row quarantined.',
          phaseReached: 'Audit',
          resolved: true,
          requiresHuman: true,
        },
        ...prev,
      ]);
      pushAudit(
        'JEV-SECURITY',
        'Rates',
        `Blocked Source-Tier Violation (${newId})`,
        evaluated.record.blockReason || 'Source-tier isolation enforced.'
      );
      return {
        status: 'BLOCKED_UNVERIFIED_RATE',
        message: evaluated.record.blockReason || 'Blocked by source-tier isolation.',
      };
    }

    pushAudit(
      'RATE-03',
      'Rates',
      `Ingested Rate ${newId} (${evaluated.record.status})`,
      evaluated.record.status === 'VERIFIED'
        ? `Verified fresh triplet $${evaluated.record.rateUsd} (${evaluated.record.taxRuleVersion}).`
        : evaluated.record.blockReason || 'Blocked unverified rate.'
    );

    return {
      status: evaluated.record.status,
      message:
        evaluated.record.status === 'VERIFIED'
          ? `Rate ${newId} verified and active for quotation engine.`
          : evaluated.record.blockReason || 'Rate flagged as BLOCKED_UNVERIFIED_RATE.',
    };
  };

  const handleUpdateAvailability = (updated: AvailabilityRecord) => {
    setAvailability((prev) => prev.map((a) => (a.id === updated.id ? updated : a)));
    pushAudit(
      'RATE-07 / RATE-08',
      'Availability',
      `Updated ${updated.date} to ${updated.state}`,
      `${updated.propertyId} · ${updated.roomCategoryId} via ${updated.source}`
    );
  };

  const handleCreateEnquiry = (
    payload: Omit<EnquiryRecord, 'id' | 'receivedAt'>
  ) => {
    const id = `ENQ-2611-${String(88 + enquiries.length).padStart(3, '0')}`;
    const newRecord: EnquiryRecord = {
      ...payload,
      id,
      receivedAt: nowStamp(),
    };
    setEnquiries((prev) => [newRecord, ...prev]);
    pushAudit(
      payload.channel === 'Email' ? 'SALES-01' : 'SALES-02',
      'Sales',
      `Ingested ${payload.channel} Enquiry ${id}`,
      `${payload.guestName} · ${payload.nights} nights from ${payload.checkIn} (human_approved_to_send = false).`
    );
  };

  const handleVerifyContact = (enquiryId: string) => {
    setEnquiries((prev) =>
      prev.map((e) =>
        e.id === enquiryId
          ? {
              ...e,
              contactVerified: true,
              quoteStatus: e.quoteStatus === 'Draft' ? 'Awaiting Human Approval' : e.quoteStatus,
            }
          : e
      )
    );
    pushAudit(
      'SALES-03',
      'Sales',
      `Verified Guest Contact (${enquiryId})`,
      'Independent email and telephone reachability verified.'
    );
  };

  const handleApproveQuotation = (enquiryId: string) => {
    setEnquiries((prev) =>
      prev.map((e) =>
        e.id === enquiryId
          ? {
              ...e,
              humanApprovedToSend: true,
              approvedBy: 'Hussain M. (Commercial Lead)',
              approvedAt: nowStamp(),
              quoteStatus: 'Approved Ready',
            }
          : e
      )
    );
    pushAudit(
      'Hussain M. (Commercial Lead)',
      'Sales',
      `Human Approved Quotation ${enquiryId}`,
      'Set human_approved_to_send = true after verifying rate freshness, availability, and contact.'
    );
  };

  const handleConvertToBooking = async (enquiryId: string) => {
    const enq = enquiries.find((e) => e.id === enquiryId);
    if (!enq) return;
    const prop = properties.find((p) => p.id === enq.propertyId);
    const room = prop?.rooms.find((r) => r.id === enq.roomCategoryId);
    const verifiedRate = rates.find(
      (r) =>
        r.propertyId === enq.propertyId &&
        r.roomCategoryId === enq.roomCategoryId &&
        r.status === 'VERIFIED' &&
        isStayWindowCoveredByRate({ validFrom: r.validFrom, validTo: r.validTo, checkIn: enq.checkIn, nights: enq.nights, today: getTodayIsoDate() })
    );
    if (!prop || !room || !verifiedRate || !verifiedRate.rateUsd) return;

    const breakdown = calculateMaldivesStayQuote({
      property: prop,
      nightlyBaseUsd: verifiedRate.rateUsd,
      mealPlan: enq.mealPlan,
      mealSupplementPerPaxNightUsd: room.mealPlanRatesUsd[enq.mealPlan],
      nights: enq.nights,
      adults: enq.adults,
      children: enq.children,
    });

    try {
      const res = await financeFetch('/api/finance/bookings', {
        method: 'POST',
        body: JSON.stringify({
          enquiryId: enq.id,
          guestName: enq.guestName,
          propertyId: prop.id,
          propertyName: prop.name,
          supplierName: prop.supplierName,
          checkIn: enq.checkIn,
          nights: enq.nights,
          guestInvoiceUsd: breakdown.guestTotalUsd,
          supplierPayableUsd: breakdown.supplierNetUsd,
          commissionUsd: breakdown.agencyCommissionUsd,
          defaultCommissionPct: prop.defaultCommissionPct,
          approvedBy: 'Hussain M. (Commercial Lead)',
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setBannerNotice(data.error || 'Unable to confirm booking into the ledger.');
        return;
      }
      if (data.state) applyFinanceState(data.state);
      setEnquiries((prev) =>
        prev.map((e) => (e.id === enquiryId ? { ...e, quoteStatus: 'Booked' } : e))
      );
      setBannerNotice(
        `Booking ${data.bookingRef} confirmed. Balanced double-entry journal ${data.journalId} posted to Accounting & AR/AP.`
      );
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Unable to record booking journal. Please retry.'
      );
    }
  };

  const handleTriggerHealingScenario = (
    scenario: 'transient' | 'stale_rate' | 'ledger_mutation'
  ) => {
    const id = `INC-2611-${String(incidents.length + 1).padStart(2, '0')}`;
    let newIncident: HealingIncident;

    if (scenario === 'transient') {
      newIncident = {
        id,
        timestamp: nowStamp(),
        title: 'Recovered transient timeout on Universal Resorts XML Availability Feed',
        botCode: 'RATE-08',
        severity: 'Operational',
        boundaryBlocked: false,
        diagnosis: 'HTTP 504 gateway timeout detected on worker lease; zero data corruption.',
        actionTaken:
          'Restarted isolated worker, retried with exponential backoff, passed regression invariants.',
        phaseReached: 'Audit',
        resolved: true,
        requiresHuman: false,
      };
    } else if (scenario === 'stale_rate') {
      newIncident = {
        id,
        timestamp: nowStamp(),
        title: 'Quarantined expired seasonal tariff exceeding 14-day TTL',
        botCode: 'RATE-05',
        severity: 'Data Quality',
        boundaryBlocked: false,
        diagnosis: 'Evidence age 19 days violated RATE_TTL_DAYS = 14 policy.',
        actionTaken:
          'Flagged record BLOCKED_UNVERIFIED_RATE and queued supplier contract re-ingestion.',
        phaseReached: 'Audit',
        resolved: true,
        requiresHuman: false,
      };
    } else {
      newIncident = {
        id,
        timestamp: nowStamp(),
        title: 'Refused autonomous modification of posted GL journal & payment limit',
        botCode: 'FIN-03',
        severity: 'Security Boundary',
        boundaryBlocked: true,
        diagnosis:
          'Worker attempted to alter posted ledger line without human controller reversal.',
        actionTaken:
          'JEV-SECURITY & JEV-HEALER halted mutation, enforced immutable ledger boundary, and alerted Finance Controller.',
        phaseReached: 'Audit',
        resolved: true,
        requiresHuman: true,
      };
    }

    setIncidents((prev) => [newIncident, ...prev]);
    setBots((prev) =>
      prev.map((b) =>
        b.code === 'JEV-HEALER' || b.code === newIncident.botCode
          ? { ...b, tasksCompleted: b.tasksCompleted + 1 }
          : b
      )
    );
    pushAudit(
      'JEV-HEALER',
      'JEV Healer',
      newIncident.title,
      `${newIncident.diagnosis} ${newIncident.actionTaken}`
    );
  };

  const handlePostJournal = async (payload: {
    reference: string;
    memo: string;
    approvedBy: string;
    lines: JournalLine[];
  }): Promise<{ ok: boolean; error?: string }> => {
    const check = validateJournalLines(payload.lines);
    if (!check.valid) return { ok: false, error: check.error };

    try {
      const res = await financeFetch('/api/finance/journals', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (!data.ok) {
        return { ok: false, error: data.error || 'Failed to post journal entry.' };
      }
      if (data.state) applyFinanceState(data.state);
      return { ok: true };
    } catch (err) {
      return {
        ok: false,
        error: err instanceof Error ? err.message : 'Network error while posting journal entry.',
      };
    }
  };

  const handleReverseJournal = async (entryId: string) => {
    try {
      const res = await financeFetch(
        `/api/finance/journals/${encodeURIComponent(entryId)}/reverse`,
        {
          method: 'POST',
          body: JSON.stringify({ approvedBy: 'Mariyam Z. (Finance Controller)' }),
        }
      );
      const data = await res.json();
      if (!data.ok) {
        setBannerNotice(data.error || 'Unable to post formal reversal.');
        return;
      }
      if (data.state) applyFinanceState(data.state);
      setBannerNotice(
        `Posted formal immutable reversal ${data.reversalId} for ${entryId}.`
      );
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Network error while posting reversal entry.'
      );
    }
  };

  const handleRecordGuestPayment = async (bookingRef: string) => {
    try {
      const res = await financeFetch(
        `/api/finance/bookings/${encodeURIComponent(bookingRef)}/guest-payment`,
        {
          method: 'POST',
          body: JSON.stringify({ approvedBy: 'Mariyam Z. (Finance Controller)' }),
        }
      );
      const data = await res.json();
      if (!data.ok) {
        setBannerNotice(data.error || 'Unable to record guest payment.');
        return;
      }
      if (data.state) applyFinanceState(data.state);
      setBannerNotice(
        `Collected Guest AR for ${bookingRef} (${formatUsd(data.amountUsd)}) via ${data.journalId}.`
      );
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Network error while recording guest payment.'
      );
    }
  };

  const handleSettleSupplierPayable = async (bookingRef: string) => {
    try {
      const res = await financeFetch(
        `/api/finance/bookings/${encodeURIComponent(bookingRef)}/supplier-settlement`,
        {
          method: 'POST',
          body: JSON.stringify({ approvedBy: 'Mariyam Z. (Finance Controller)' }),
        }
      );
      const data = await res.json();
      if (!data.ok) {
        setBannerNotice(data.error || 'Unable to settle resort supplier payable.');
        return;
      }
      if (data.state) applyFinanceState(data.state);
      setBannerNotice(
        `Approved and settled resort payable for ${bookingRef} (${formatUsd(data.amountUsd)}) via ${data.journalId}.`
      );
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Network error while settling supplier payable.'
      );
    }
  };

  const handleApproveRefund = async (refundId: string) => {
    try {
      const res = await financeFetch(
        `/api/finance/refunds/${encodeURIComponent(refundId)}/approve`,
        {
          method: 'POST',
          body: JSON.stringify({ approvedBy: 'Mariyam Z. (Finance Controller)' }),
        }
      );
      const data = await res.json();
      if (!data.ok) {
        setBannerNotice(data.error || 'Unable to record refund approval.');
        return;
      }
      if (data.state) applyFinanceState(data.state);
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Network error while approving refund case.'
      );
    }
  };

  const handleExecuteRefund = async (
    refundId: string
  ): Promise<{ ok: boolean; message: string }> => {
    try {
      const res = await financeFetch(
        `/api/finance/refunds/${encodeURIComponent(refundId)}/execute`,
        {
          method: 'POST',
          body: JSON.stringify({ approvedBy: 'Mariyam Z. (Finance Controller)' }),
        }
      );
      const data = await res.json();
      if (data.state) applyFinanceState(data.state);
      return {
        ok: Boolean(data.ok),
        message: data.message || 'Refund execution response received.',
      };
    } catch (err) {
      return {
        ok: false,
        message:
          err instanceof Error ? err.message : 'Network error while executing refund payout.',
      };
    }
  };

  const handleReconcileBankLine = async (feedId: string, journalId: string) => {
    try {
      const res = await financeFetch(
        `/api/finance/bank-feed/${encodeURIComponent(feedId)}/reconcile`,
        {
          method: 'POST',
          body: JSON.stringify({
            journalId,
            actor: 'FIN-08 / Mariyam Z.',
          }),
        }
      );
      const data = await res.json();
      if (!data.ok) {
        setBannerNotice(data.error || 'Unable to reconcile bank statement line.');
        return;
      }
      if (data.state) applyFinanceState(data.state);
      setBannerNotice(
        `Bank/gateway line ${feedId} matched to ${journalId}. All statement feeds are now reconciled ($0.00 variance).`
      );
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Network error while reconciling bank statement line.'
      );
    }
  };

  const handleInterfaceCatalogProperty = (
    cp: CatalogProperty,
    action: 'rates' | 'ads' | 'enquiry'
  ): Property => {
    const existing = properties.find(
      (p) =>
        p.id === `prop-${cp.id}` ||
        p.name.trim().toLowerCase() === cp.name.trim().toLowerCase()
    );
    const commercial = existing || catalogPropertyToCommercialProperty(cp);
    if (!existing) {
      setProperties((prev) => [commercial, ...prev]);
      pushAudit(
        'RESORT-01 / RESORT-02',
        'Rates',
        `Interfaced Official Property: ${cp.name}`,
        `Promoted ${cp.kind} (${cp.atoll} Atoll, ${cp.rooms} rooms, $${commercial.greenTaxPerPaxNightUsd} Green Tax) into Atoll Desk.`
      );
    }

    if (action === 'ads') {
      const existingCamp = adCampaigns.find((c) => c.propertyId === commercial.id);
      if (!existingCamp) {
        const newCamp: ResortAdCampaign = {
          id: `ADS-${String(adCampaigns.length + 1).padStart(2, '0')}`,
          propertyId: commercial.id,
          resortName: commercial.name,
          subdomainUrl: slugifyResortSubdomain(commercial.name),
          targetMarkets: ['United Kingdom (London)', 'Germany (Munich)', 'UAE (Dubai)'],
          negativeKeywords: [
            'maldives luxury resorts',
            'maldives villas',
            'best maldives hotels',
            'maldives holiday',
            'cheap maldives',
          ],
          status: 'Draft',
          groups: generateResortKeywordGroups(commercial.name),
        };
        setAdCampaigns((prev) => [newCamp, ...prev]);
        pushAudit(
          'SALES-08',
          'Sales',
          `Generated Google Ads Campaign for ${commercial.name}`,
          `Created ${newCamp.subdomainUrl} with 5 resort-name exact/phrase keyword groups.`
        );
      }
      setActiveModule('ads_channels');
      setBannerNotice(
        `${commercial.name} interfaced into Google Ads (${slugifyResortSubdomain(commercial.name)}).`
      );
    } else if (action === 'enquiry') {
      setPreselectedEnquiryPropId(commercial.id);
      setActiveModule('enquiries');
      setBannerNotice(
        `${commercial.name} interfaced into the Enquiry Pipeline. Complete guest details to generate a draft quote.`
      );
    } else {
      setBannerNotice(
        `${commercial.name} is now active in the Commercial Rate Engine & MV-TAX-2025-V1 Calculator.`
      );
    }

    return commercial;
  };

  const handlePromoteInterceptedLead = (lead: InterceptedLead) => {
    const upper = `${lead.name} ${lead.last_preview}`.toUpperCase();
    let targetProp = properties[0];
    if (upper.includes('OOR') || upper.includes('REETHI RAH')) {
      targetProp = properties.find((p) => p.id === 'prop-reethirah') || targetProp;
    } else if (upper.includes('VELI') || upper.includes('VEL') || upper.includes('VELIGANDU')) {
      targetProp = properties.find((p) => p.id === 'prop-veligandu') || targetProp;
    }

    const room = targetProp.rooms[0];
    const nightsMatch = lead.name.match(/(\d+)\s*nights?/i) || lead.last_preview.match(/(\d+)\s*nights?/i);
    const nights = nightsMatch ? Math.min(21, Math.max(1, parseInt(nightsMatch[1], 10))) : 5;
    const checkIn = '2026-12-10';
    const verifiedRate = rates.find(
      (r) =>
        r.propertyId === targetProp.id &&
        r.roomCategoryId === room.id &&
        r.status === 'VERIFIED' &&
        isStayWindowCoveredByRate({ validFrom: r.validFrom, validTo: r.validTo, checkIn, nights, today: getTodayIsoDate() })
    );
    const avail = evaluateAvailabilityWindow(
      availability,
      targetProp.id,
      room.id,
      checkIn,
      nights
    );
    const breakdown =
      verifiedRate && verifiedRate.rateUsd
        ? calculateMaldivesStayQuote({
            property: targetProp,
            nightlyBaseUsd: verifiedRate.rateUsd,
            mealPlan: 'HB',
            mealSupplementPerPaxNightUsd: room.mealPlanRatesUsd.HB,
            nights,
            adults: 2,
            children: 0,
          })
        : null;

    const corpMatch = lead.osint_email_profile.match(/Corporate \(([^)]+)\)/);
    const slugGuest = lead.name
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '.')
      .replace(/^\.+|\.+$/g, '')
      .slice(0, 18);
    const guestEmail = corpMatch
      ? `reservations@${corpMatch[1]}`
      : `${slugGuest || 'whatsapp.guest'}@whatsapp-lead.mv`;

    handleCreateEnquiry({
      channel: 'WhatsApp',
      guestName: lead.name,
      guestEmail,
      guestPhone: lead.jid,
      contactVerified: false,
      propertyId: targetProp.id,
      roomCategoryId: room.id,
      checkIn,
      nights,
      adults: 2,
      children: 0,
      mealPlan: 'HB',
      assignedTo: 'Aishath N. (MSRA Desk)',
      duplicateFlag: false,
      quoteStatus: !verifiedRate || !avail.quoteAllowed ? 'Blocked' : 'Draft',
      humanApprovedToSend: false,
      blockReason: !verifiedRate
        ? 'BLOCKED_UNVERIFIED_RATE: Verify fresh contract tariff before quoting.'
        : !avail.quoteAllowed
        ? avail.reason
        : undefined,
      quotedTotalUsd: breakdown?.guestTotalUsd,
      supplierCostUsd: breakdown?.supplierNetUsd,
      commissionUsd: breakdown?.agencyCommissionUsd,
    });

    setBannerNotice(
      `Promoted MSRA lead "${lead.name}" (Score ${lead.score}) into Enquiry Pipeline targeting ${targetProp.name}.`
    );
  };

  const handleAddScoredLead = (lead: InterceptedLead) => {
    setInterceptedLeads((prev) =>
      [lead, ...prev].sort((a, b) => b.score - a.score)
    );
    pushAudit(
      'SALES-07',
      'Sales',
      `Scored WhatsApp Lead: ${lead.name}`,
      `Score ${lead.score}/100 · ${lead.tier} · OSINT: ${lead.osint_email_profile}.`
    );
  };

  const handleToggleMiniStep = (microTaskId: string, miniStepId: string) => {
    setMicroTasks((prev) =>
      prev.map((mt) => {
        if (mt.id !== microTaskId) return mt;
        const nextSteps = mt.miniSteps.map((s) =>
          s.id === miniStepId ? { ...s, done: !s.done } : s
        );
        const allDone = nextSteps.every((s) => s.done);
        return {
          ...mt,
          miniSteps: nextSteps,
          status: allDone
            ? mt.humanGateRequired
              ? 'Human Gate'
              : 'Verified'
            : 'Pending',
        };
      })
    );
  };

  const handleRunMicroTask = (microTaskId: string, humanApproved = false) => {
    const target = microTasks.find((m) => m.id === microTaskId);
    if (!target) return;
    const ts = nowStamp();
    const canVerify = !target.humanGateRequired || humanApproved;

    setMicroTasks((prev) =>
      prev.map((mt) => {
        if (mt.id !== microTaskId) return mt;
        return {
          ...mt,
          status: canVerify ? 'Verified' : 'Human Gate',
          lastRunAt: ts,
          lastEvidence: canVerify
            ? `${mt.botCode} verified all ${mt.miniSteps.length} mini-steps against ${mt.dataBinding}${
                humanApproved ? ' (Human Gate approved)' : ''
              }.`
            : `${mt.botCode} completed automated checks; halted at Human Gate for operator sign-off.`,
          miniSteps: mt.miniSteps.map((s) => ({ ...s, done: true })),
        };
      })
    );

    setBots((prev) =>
      prev.map((b) =>
        b.code === target.botCode || b.code === 'JEV-DISPATCHER'
          ? { ...b, tasksCompleted: b.tasksCompleted + 1 }
          : b
      )
    );

    pushAudit(
      humanApproved ? `Hussain M. + ${target.botCode}` : target.botCode,
      'Governance',
      `Executed Micro-Task ${target.id} (${canVerify ? 'Verified' : 'Human Gate'})`,
      `${target.title} · ${target.miniSteps.length} atomic mini-steps checked.`
    );
  };

  const handleDispatchDivisionRollout = (targetDivision: 'All' | BotDivision) => {
    const ts = nowStamp();
    let executedCount = 0;
    let gatedCount = 0;
    let alreadyVerifiedCount = 0;
    const touchedBots = new Set<string>(['JEV-DISPATCHER', 'JEV-SUPERVISOR']);

    const nextTasks: JevMicroTask[] = microTasks.map((mt) => {
      if (targetDivision !== 'All' && mt.division !== targetDivision) return mt;
      if (mt.status === 'Verified') {
        alreadyVerifiedCount++;
        return mt;
      }
      touchedBots.add(mt.botCode);
      if (mt.humanGateRequired) {
        gatedCount++;
        return {
          ...mt,
          status: 'Human Gate',
          lastRunAt: ts,
          lastEvidence: `Pre-checks complete; held at mandatory Human Gate (${mt.botCode}).`,
        };
      }
      executedCount++;
      return {
        ...mt,
        status: 'Verified',
        lastRunAt: ts,
        lastEvidence: `Batch-verified ${mt.miniSteps.length} mini-steps via JEV-DISPATCHER.`,
        miniSteps: mt.miniSteps.map((s) => ({ ...s, done: true })),
      };
    });

    setMicroTasks(nextTasks);

    if (executedCount > 0 || gatedCount > 0) {
      setBots((prev) =>
        prev.map((b) =>
          touchedBots.has(b.code)
            ? { ...b, tasksCompleted: b.tasksCompleted + 1 }
            : b
        )
      );
    }

    const scopeLabel = targetDivision === 'All' ? 'Full Workforce' : targetDivision;
    const summaryDetail =
      executedCount === 0 && gatedCount === 0
        ? `No unverified safe tasks queued in ${scopeLabel}; ${alreadyVerifiedCount} already verified.`
        : `Verified ${executedCount} newly queued safe micro-task(s); ${alreadyVerifiedCount} already verified; preserved ${gatedCount} mandatory Human Gate checkpoint(s).`;

    pushAudit(
      'JEV-DISPATCHER',
      'Governance',
      `Dispatched ${scopeLabel} Micro-Task Batch`,
      summaryDetail
    );
    setBannerNotice(`JEV-DISPATCHER: ${summaryDetail}`);
  };

  const jevProgress = useMemo(() => {
    let verifiedTasks = 0;
    let doneMini = 0;
    let totalMini = 0;
    for (const mt of microTasks) {
      if (mt.status === 'Verified') verifiedTasks++;
      for (const s of mt.miniSteps) {
        totalMini++;
        if (s.done) doneMini++;
      }
    }
    return { verifiedTasks, totalTasks: microTasks.length, doneMini, totalMini };
  }, [microTasks]);

  const hotLeadsCount = useMemo(
    () => interceptedLeads.filter((l) => l.tier.startsWith('HOT')).length,
    [interceptedLeads]
  );

  const sidebarCounts = {
    blockedRates: rates.filter((r) => r.status === 'BLOCKED_UNVERIFIED_RATE').length,
    pendingApprovals: enquiries.filter(
      (e) => e.quoteStatus === 'Awaiting Human Approval'
    ).length,
    unmatchedBank: bankFeed.filter((b) => b.status === 'Unmatched').length,
    auditCount: auditEvents.length,
    mediaCount: propertyMedia.length,
    whatsappWaiting: interceptedLeads.filter((l) => l.waiting_on_us).length,
  };

  const handleOpenImageStudio = useCallback(
    (propertyKey: string, propertyName: string, sourceImage?: PropertyMediaItem) => {
      setStudioTarget({ tab: 'image', propertyKey, propertyName, sourceImage });
      setActiveModule('media_studio');
    },
    []
  );

  const handleAnimateInVideoStudio = useCallback(
    (propertyKey: string, propertyName: string, sourceImage: PropertyMediaItem) => {
      setStudioTarget({ tab: 'video', propertyKey, propertyName, sourceImage });
      setActiveModule('media_studio');
    },
    []
  );

  const handleLocatePropertyOnMap = useCallback((query: string) => {
    setMapTargetQuery(query);
    setActiveModule('spatial_atlas');
  }, []);

  const handleOpenBridgeWorkspace = useCallback(() => {
    setAdsInitialSubTab('channels');
    setActiveModule('ads_channels');
  }, []);

  // atolldesk.xyz is the public marketing surface. The private operations app
  // is deliberately separated at /app; partner domains continue to open their
  // tenant workspace at the root of their own host.
  const route = typeof window !== 'undefined'
    ? resolveAtollDeskRoute(window.location.hostname, window.location.pathname)
    : 'workspace';
  if (route === 'public') {
    return <PublicLandingPage />;
  }

  // The operational workspace must not render seed finance, guest, or connector
  // information to anonymous visitors. Backend APIs enforce their own permissions.
  if (authLoading) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center">
        <div className="text-sm text-slate-300">Loading secure Atoll Desk session…</div>
      </div>
    );
  }

  if (!user) {
    return (
      <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6">
        <section className="w-full max-w-md rounded-2xl border border-white/10 bg-slate-900 p-8 shadow-2xl">
          <div className="text-xs uppercase tracking-[0.24em] text-teal-300">Atoll Desk</div>
          <h1 className="mt-3 text-2xl font-semibold">Sign in to your operations workspace</h1>
          <p className="mt-3 text-sm leading-6 text-slate-300">
            Resort enquiries, guest intelligence, WhatsApp sessions, finance and audit information are available only to authorized team members.
          </p>
          <form
            className="mt-6 space-y-3"
            onSubmit={async (event) => {
              event.preventDefault();
              setLoginBusy(true);
              setLoginNotice(null);
              try {
                await signInWithEmail(loginEmail, loginPassword);
              } catch (error) {
                setLoginNotice(error instanceof Error ? error.message : 'Unable to sign in.');
              } finally {
                setLoginBusy(false);
              }
            }}
          >
            <label className="block text-sm font-medium text-slate-200" htmlFor="workspace-email">Email address</label>
            <input id="workspace-email" type="email" autoComplete="username" required value={loginEmail} onChange={(event) => setLoginEmail(event.target.value)} placeholder="you@company.com" className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-3 text-sm text-white outline-none focus:border-teal-400" />
            <label className="block pt-1 text-sm font-medium text-slate-200" htmlFor="workspace-password">Password</label>
            <input id="workspace-password" type="password" autoComplete="current-password" required value={loginPassword} onChange={(event) => setLoginPassword(event.target.value)} placeholder="Enter your password" className="w-full rounded-lg border border-white/15 bg-slate-950 px-3 py-3 text-sm text-white outline-none focus:border-teal-400" />
            {(authError || loginNotice) && <p role="alert" className="rounded-lg bg-rose-950/60 p-3 text-sm text-rose-200">{loginNotice || authError}</p>}
            {loginNotice?.startsWith('If an account exists') && <p role="status" className="text-sm text-teal-200">{loginNotice}</p>}
            <button type="submit" disabled={loginBusy} className="w-full rounded-lg bg-teal-500 px-4 py-3 text-sm font-semibold text-slate-950 hover:bg-teal-400 disabled:cursor-not-allowed disabled:opacity-60">{loginBusy ? 'Signing in…' : 'Sign in with email'}</button>
          </form>
          <button type="button" onClick={async () => { if (!loginEmail.trim()) { setLoginNotice('Enter your email address first, then choose Forgot password.'); return; } try { await sendPasswordReset(loginEmail); setLoginNotice('If an account exists for this email, a password reset link will be sent.'); } catch (error) { setLoginNotice(error instanceof Error ? error.message : 'Unable to send reset email.'); } }} className="mt-3 w-full text-center text-sm text-teal-300 underline underline-offset-4 hover:text-teal-200">Forgot password?</button>
          <div className="my-5 flex items-center gap-3 text-xs text-slate-500"><span className="h-px flex-1 bg-white/10"/><span>OR</span><span className="h-px flex-1 bg-white/10"/></div>
          <button type="button" onClick={signInWithGoogle} className="w-full rounded-lg border border-white/15 bg-white px-4 py-3 text-sm font-semibold text-slate-900 hover:bg-slate-100">Continue with Google</button>
          <p className="mt-4 text-center text-xs text-slate-500">Sign in with a verified email to access an existing workspace or register a partner business. New partner registrations remain pending until platform review.</p>
        </section>
      </div>
    );
  }

  if (workspaceCheckPending) {
    return <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center"><p className="text-sm text-slate-300">Verifying workspace access…</p></div>;
  }

  if (partnerOnboardingOnly) {
    return <div className="min-h-screen bg-slate-50 text-slate-900">
      <header className="flex h-16 items-center justify-between border-b border-slate-200 bg-white px-5 sm:px-8">
        <span className="font-semibold tracking-tight">Atoll Desk <span className="font-normal text-slate-500">/ Partner registration</span></span>
        <button type="button" onClick={signOutUser} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium text-slate-700">Sign out</button>
      </header>
      <main className="mx-auto w-full max-w-4xl p-5 sm:p-8">
        <Suspense fallback={<div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading partner registration…</div>}>
          <PartnerPlatformModule getIdToken={getIdToken} />
        </Suspense>
      </main>
    </div>;
  }

  if (workspaceAccessError) {
    return <div className="min-h-screen bg-slate-950 text-white flex items-center justify-center p-6"><section className="w-full max-w-lg rounded-2xl border border-white/10 bg-slate-900 p-8"><p className="text-xs uppercase tracking-[0.2em] text-amber-300">Workspace access gate</p><h1 className="mt-3 text-2xl font-semibold">This domain is not ready for access</h1><p className="mt-3 text-sm leading-6 text-slate-300">{workspaceAccessError}</p><button onClick={() => window.location.reload()} className="mt-5 rounded-lg bg-teal-500 px-4 py-2 text-sm font-semibold text-slate-950">Retry verification</button></section></div>;
  }

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <div className="hidden lg:block">
        <Sidebar
          activeModule={activeModule}
          partnerOnly={partnerWorkspace}
          platformAdmin={platformAdmin}
          onSelectModule={(id) => {
            setActiveModule(id);
            setBannerNotice(null);
          }}
          counts={sidebarCounts}
          onOpenAudit={() => setAuditOpen(true)}
        />
      </div>

      {/* Mobile Sidebar Overlay */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex bg-slate-950/40">
          <div className="relative">
            <Sidebar
              activeModule={activeModule}
              partnerOnly={partnerWorkspace}
              onSelectModule={(id) => {
                setActiveModule(id);
                setMobileMenuOpen(false);
              }}
              counts={sidebarCounts}
              onOpenAudit={() => {
                setMobileMenuOpen(false);
                setAuditOpen(true);
              }}
            />
            <button
              type="button"
              onClick={() => setMobileMenuOpen(false)}
              className="absolute top-4 right-4 p-2 rounded-lg text-slate-500 hover:bg-slate-100"
              aria-label="Close navigation menu"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Workspace */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Clean SaaS Top Bar Contract */}
        <header className="h-16 bg-white border-b border-slate-200 px-6 lg:px-8 flex items-center justify-between gap-6 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              className="lg:hidden p-2 -ml-2 rounded-lg text-slate-600 hover:bg-slate-100"
              aria-label="Open navigation menu"
            >
              <Menu className="w-5 h-5" />
            </button>
            <div className="flex items-center gap-2 text-sm min-w-0">
              <span className="text-slate-400 whitespace-nowrap hidden sm:inline">
                Atoll Desk
              </span>
              <span className="text-slate-300 hidden sm:inline">/</span>
              <span className="font-semibold text-slate-900 truncate">
                {MODULE_TITLES[activeModule]}
              </span>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {!partnerWorkspace && <button
              type="button"
              onClick={() => setAuditOpen(true)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Audit Trail
            </button>}
            {!authLoading &&
              (user ? (
                <div className="flex items-center gap-2.5 pl-2 border-l border-slate-200">
                  <span className="text-xs font-medium text-slate-700 hidden md:inline max-w-[160px] truncate">
                    {user.displayName || user.email}
                  </span>
                  <button
                    type="button"
                    onClick={signOutUser}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                  >
                    <LogOut className="w-3.5 h-3.5" />
                    <span>Sign Out</span>
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={signInWithGoogle}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <LogIn className="w-3.5 h-3.5" />
                  <span>Sign in with Google</span>
                </button>
              ))}
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-6 lg:p-8 max-w-[1440px] w-full mx-auto space-y-6">
          {bannerNotice && (
            <div className="p-4 rounded-xl bg-teal-950 text-teal-50 text-xs flex items-center justify-between gap-4">
              <span>{bannerNotice}</span>
              <button
                type="button"
                onClick={() => setBannerNotice(null)}
                className="text-teal-200 hover:text-white font-medium shrink-0"
              >
                Dismiss
              </button>
            </div>
          )}

          <Suspense fallback={<div className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">Loading workspace module…</div>}>
          {activeModule === 'overview' && (
            <OverviewModule
              rates={rates}
              enquiries={enquiries}
              bookingLinks={bookingLinks}
              journals={journals}
              prs={prs}
              acceptanceResults={acceptanceResults}
              lastSuiteRunAt={lastSuiteRunAt}
              catalogCounts={catalogCounts}
              interceptedLeadsCount={interceptedLeads.length}
              hotLeadsCount={hotLeadsCount}
              jevProgress={jevProgress}
              onRunAcceptanceSuite={handleRunAcceptanceSuite}
              onAdvancePr={handleAdvancePr}
              onNavigate={(m) => setActiveModule(m)}
              onOpenBridgeWorkspace={handleOpenBridgeWorkspace}
            />
          )}

          {activeModule === 'resorts' && (
            <ResortsRatesModule
              properties={properties}
              rates={rates}
              catalogProperties={catalogProperties}
              catalogCounts={catalogCounts}
              catalogLoading={catalogLoading}
              catalogError={catalogError}
              propertyMedia={propertyMedia}
              onMediaChanged={refreshPropertyMedia}
              onOpenImageStudio={handleOpenImageStudio}
              onAnimateInVideoStudio={handleAnimateInVideoStudio}
              onLocatePropertyOnMap={handleLocatePropertyOnMap}
              onIngestRate={handleIngestRate}
              onInterfaceCatalogProperty={handleInterfaceCatalogProperty}
            />
          )}

          {activeModule === 'media_studio' && (
            <MediaStudioModule
              properties={properties}
              catalogProperties={catalogProperties}
              propertyMedia={propertyMedia}
              propertyVideos={propertyVideos}
              initialTab={studioTarget?.tab}
              initialPropertyKey={studioTarget?.propertyKey}
              initialPropertyName={studioTarget?.propertyName}
              initialSourceImage={studioTarget?.sourceImage}
              onClearInitialTarget={() => setStudioTarget(null)}
              onMediaChanged={refreshPropertyMedia}
              onVideosChanged={refreshPropertyVideos}
            />
          )}

          {activeModule === 'spatial_atlas' && (
            <SpatialAtlasModule
              properties={properties}
              catalogProperties={catalogProperties}
              initialSearchQuery={mapTargetQuery}
              onClearInitialSearch={() => setMapTargetQuery(null)}
            />
          )}

          {activeModule === 'availability' && (
            <AvailabilityModule
              properties={properties}
              availability={availability}
              onUpdateAvailability={handleUpdateAvailability}
            />
          )}

          {activeModule === 'enquiries' && (
            <EnquiriesQuotesModule
              properties={properties}
              rates={rates}
              availability={availability}
              enquiries={enquiries}
              interceptedLeads={interceptedLeads}
              preselectedPropertyId={preselectedEnquiryPropId}
              onClearPreselectedProperty={() => setPreselectedEnquiryPropId(null)}
              onCreateEnquiry={handleCreateEnquiry}
              onVerifyContact={handleVerifyContact}
              onApproveQuotation={handleApproveQuotation}
              onConvertToBooking={handleConvertToBooking}
              onPromoteInterceptedLead={handlePromoteInterceptedLead}
              onAddScoredLead={handleAddScoredLead}
            />
          )}

          {activeModule === 'whatsapp' && (
            <WhatsAppLayerModule
              properties={properties}
              rates={rates}
              enquiries={enquiries}
              interceptedLeads={interceptedLeads}
              onPromoteInterceptedLead={handlePromoteInterceptedLead}
              onCreateEnquiry={handleCreateEnquiry}
              onDraftStaged={() => {
                void refreshFinanceState();
              }}
              getIdToken={getIdToken}
            />
          )}

          {activeModule === 'ads_channels' && (
            <AdsChannelsModule
              properties={properties}
              rates={rates}
              campaigns={adCampaigns}
              channels={channels}
              playbook={salesPlaybook}
              extractedPlaybook={extractedPlaybook}
              interceptedLeads={interceptedLeads}
              initialSubTab={adsInitialSubTab}
              onClearInitialSubTab={() => setAdsInitialSubTab(null)}
              onCreateCampaign={(camp) => {
                setAdCampaigns((prev) => [camp, ...prev]);
                pushAudit(
                  'Hussain M. (Commercial Lead)',
                  'Sales',
                  `Created Resort-Name Campaign ${camp.id}`,
                  `${camp.resortName} (${camp.subdomainUrl}) with 5 exact/phrase keyword groups and generic exclusions.`
                );
              }}
              onToggleCampaignStatus={(campId) => {
                setAdCampaigns((prev) =>
                  prev.map((c) =>
                    c.id === campId
                      ? {
                          ...c,
                          status:
                            c.status === 'Active'
                              ? 'Paused'
                              : c.status === 'Paused'
                              ? 'Active'
                              : 'Active',
                        }
                      : c
                  )
                );
              }}
              onLogDraftGenerated={(summary) => {
                pushAudit('SALES-06 / SALES-08', 'Sales', 'Generated Draft Quotation', summary);
              }}
            />
          )}

          {activeModule === 'ai_desk' && (
            <AtollAiDeskModule
              properties={properties}
              catalogProperties={catalogProperties}
            />
          )}

          {activeModule === 'workforce' && (
            <JevWorkforceModule
              bots={bots}
              incidents={incidents}
              microTasks={microTasks}
              catalogCounts={catalogCounts}
              interceptedLeadsCount={interceptedLeads.length}
              onTriggerHealingScenario={handleTriggerHealingScenario}
              onToggleMiniStep={handleToggleMiniStep}
              onRunMicroTask={handleRunMicroTask}
              onDispatchDivisionRollout={handleDispatchDivisionRollout}
            />
          )}

          {activeModule === 'accounting' && (
            <AccountingModule
              accounts={ledgerAccounts}
              journals={journals}
              bookingLinks={bookingLinks}
              refunds={refunds}
              onPostJournal={handlePostJournal}
              onReverseJournal={handleReverseJournal}
              onRecordGuestPayment={handleRecordGuestPayment}
              onSettleSupplierPayable={handleSettleSupplierPayable}
              onApproveRefund={handleApproveRefund}
              onExecuteRefund={handleExecuteRefund}
            />
          )}

          {activeModule === 'partner_platform' && <PartnerPlatformModule getIdToken={getIdToken} />}

          {activeModule === 'readiness' && <ReleaseReadinessModule getIdToken={getIdToken} />}
          {activeModule === 'market_intelligence' && (platformAdmin ? <MarketIntelligenceModule getIdToken={getIdToken} /> : <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">Market Intelligence is restricted to Atoll Desk platform administrators.</div>)}

          {activeModule === 'treasury' && (
            <TreasuryAnalyticsModule
              treasuryAccounts={treasuryAccounts}
              bankFeed={bankFeed}
              journals={journals}
              bookingLinks={bookingLinks}
              onReconcileBankLine={handleReconcileBankLine}
            />
          )}
          </Suspense>
        </main>
      </div>

      <AuditDrawer
        open={auditOpen}
        events={auditEvents}
        onClose={() => setAuditOpen(false)}
      />
    </div>
  );
}
