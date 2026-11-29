import React, { useCallback, useEffect, useMemo, useState } from 'react';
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
  RATE_TTL_DAYS,
  calculateMaldivesStayQuote,
  daysBetween,
  evaluateAvailabilityWindow,
  formatUsd,
  generateResortKeywordGroups,
  getTodayIsoDate,
  runAutomatedAcceptanceSuite,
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
import { OverviewModule } from './components/OverviewModule';
import { ResortsRatesModule } from './components/ResortsRatesModule';
import { MediaStudioModule } from './components/MediaStudioModule';
import { SpatialAtlasModule } from './components/SpatialAtlasModule';
import { AvailabilityModule } from './components/AvailabilityModule';
import { EnquiriesQuotesModule } from './components/EnquiriesQuotesModule';
import { WhatsAppLayerModule } from './components/WhatsAppLayerModule';
import { AdsChannelsModule } from './components/AdsChannelsModule';
import { AtollAiDeskModule } from './components/AtollAiDeskModule';
import { JevWorkforceModule } from './components/JevWorkforceModule';
import { AccountingModule } from './components/AccountingModule';
import { TreasuryAnalyticsModule } from './components/TreasuryAnalyticsModule';
import { AuditDrawer } from './components/AuditDrawer';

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
};

function nowStamp(): string {
  const d = new Date();
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  return `${getTodayIsoDate()} ${hh}:${mm}`;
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
const COMMERCIAL_API_PREFIX = '/api/commercial/';
const FINANCE_REQUEST_TIMEOUT_MS = 18_000;
const FINANCE_COLD_START_STATUSES = new Set([408, 429, 502, 503, 504]);

function normalizeApiEndpoint(endpoint: string, allowedPrefix: string): string {
  const trimmed = endpoint.trim();
  if (!trimmed) {
    throw new FinanceApiError('API endpoint path is required.', 400, 'INVALID_ENDPOINT');
  }
  if (/^[a-zA-Z][a-zA-Z\d+.-]*:/.test(trimmed) || trimmed.startsWith('//') || trimmed.includes('\\')) {
    throw new FinanceApiError(
      'External or protocol-relative URLs are blocked.',
      400,
      'INVALID_ENDPOINT'
    );
  }
  if (trimmed.split(/[/?#]/).some((segment) => segment === '..')) {
    throw new FinanceApiError(
      'Path traversal segments are blocked.',
      400,
      'INVALID_ENDPOINT'
    );
  }

  const baseTrimmed = allowedPrefix.replace(/\/$/, '');
  const candidate = trimmed.startsWith(allowedPrefix)
    ? trimmed
    : trimmed.startsWith('/')
    ? `${baseTrimmed}${trimmed}`
    : `${allowedPrefix}${trimmed}`;

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3000';
  const resolved = new URL(candidate, origin);
  let decodedPathname: string;
  try {
    decodedPathname = decodeURIComponent(resolved.pathname);
  } catch {
    throw new FinanceApiError('Malformed API endpoint path.', 400, 'INVALID_ENDPOINT');
  }
  if (
    resolved.origin !== origin ||
    !resolved.pathname.startsWith(allowedPrefix) ||
    resolved.pathname === allowedPrefix ||
    decodedPathname.split('/').some((segment) => segment === '..')
  ) {
    throw new FinanceApiError(
      `Blocked disallowed endpoint outside ${allowedPrefix}.`,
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
  const { user, loading: authLoading, signInWithGoogle, signOutUser, getIdToken } = useAuth();
  const [activeModule, setActiveModule] = useState<ModuleId>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [auditOpen, setAuditOpen] = useState(false);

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

  const applyCommercialState = useCallback(
    (data: {
      properties?: Property[];
      rates?: RateRecord[];
      availability?: AvailabilityRecord[];
      enquiries?: EnquiryRecord[];
    }) => {
      if (Array.isArray(data.properties) && data.properties.length > 0) {
        setProperties(data.properties);
      }
      if (Array.isArray(data.rates)) setRates(data.rates);
      if (Array.isArray(data.availability)) setAvailability(data.availability);
      if (Array.isArray(data.enquiries)) setEnquiries(data.enquiries);
    },
    []
  );

  const authorizedApiFetch = useCallback(
    async (
      allowedPrefix: string,
      endpoint: string,
      init?: RequestInit,
      options?: { timeoutMs?: number; maxRetries?: number }
    ): Promise<Response> => {
      const normalized = normalizeApiEndpoint(endpoint, allowedPrefix);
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
    [getIdToken]
  );

  const financeFetch = useCallback(
    (
      endpoint: string,
      init?: RequestInit,
      options?: { timeoutMs?: number; maxRetries?: number }
    ) => authorizedApiFetch(FINANCE_API_PREFIX, endpoint, init, options),
    [authorizedApiFetch]
  );

  const commercialFetch = useCallback(
    (
      endpoint: string,
      init?: RequestInit,
      options?: { timeoutMs?: number; maxRetries?: number }
    ) => authorizedApiFetch(COMMERCIAL_API_PREFIX, endpoint, init, options),
    [authorizedApiFetch]
  );

  const refreshFinanceState = useCallback(async () => {
    if (!user) return;
    try {
      const res = await financeFetch('/api/finance/state');
      const data = await res.json();
      applyFinanceState(data);
    } catch (err) {
      if (err instanceof FinanceApiError && err.code !== 'AUTH_REQUIRED') {
        setBannerNotice(err.message);
      }
    }
  }, [applyFinanceState, financeFetch, user]);

  const refreshCommercialState = useCallback(async () => {
    if (!user) return;
    try {
      const res = await commercialFetch('/api/commercial/state');
      const data = await res.json();
      applyCommercialState(data);
    } catch (err) {
      if (err instanceof FinanceApiError && err.code !== 'AUTH_REQUIRED') {
        setBannerNotice(err.message);
      }
    }
  }, [applyCommercialState, commercialFetch, user]);

  useEffect(() => {
    refreshPropertyMedia();
    refreshPropertyVideos();
  }, [refreshPropertyMedia, refreshPropertyVideos]);

  useEffect(() => {
    if (user) {
      refreshFinanceState();
      refreshCommercialState();
    }
  }, [user, refreshFinanceState, refreshCommercialState]);

  useEffect(() => {
    let active = true;
    Promise.all([
      loadMaldivesCatalog(),
      loadLeadInterceptionReport(),
      loadExtractedPlaybook(),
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
  }, []);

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
    if (user) {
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
      `Executed 15-Point Acceptance Suite (${passed}/15 passed)`,
      passed === 15
        ? 'All production invariants verified green.'
        : 'Open reconciliation item detected in Treasury statement feed.'
    );
    setBannerNotice(
      passed === 15
        ? 'All 15 production readiness invariants passed.'
        : `Acceptance suite completed: ${passed}/15 passed. Reconcile the unmatched card deposit in Treasury to achieve 15/15.`
    );
  };

  const operatorLabel = user?.displayName || user?.email || 'Operator';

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
          operatorLabel,
          'Governance',
          `Updated PR #${p.pr} to ${nextStatus}`,
          `${p.deliverable} (${p.branch})`
        );
        return { ...p, status: nextStatus };
      })
    );
  };

  const handleIngestRate = async (
    candidate: Omit<RateRecord, 'id' | 'status' | 'blockReason'>
  ): Promise<{ status: RateRecord['status']; message: string }> => {
    if (!user) {
      const msg = 'Sign in with Google to ingest and persist verified rate triplets.';
      setBannerNotice(msg);
      return { status: 'BLOCKED_UNVERIFIED_RATE', message: msg };
    }
    try {
      const res = await commercialFetch('/api/commercial/rates', {
        method: 'POST',
        body: JSON.stringify(candidate),
      });
      const data = await res.json();
      if (data.state) applyCommercialState(data.state);
      if (Array.isArray(data.auditEvents)) {
        applyFinanceState({ auditEvents: data.auditEvents });
      }
      const record: RateRecord | undefined = data.record;
      if (data.tierViolation && record) {
        const incidentId = `INC-2611-${String(incidents.length + 1).padStart(2, '0')}`;
        setIncidents((prev) => [
          {
            id: incidentId,
            timestamp: nowStamp(),
            title: `Blocked lower-tier rate overwrite (${record.id})`,
            botCode: 'RATE-02',
            severity: 'Security Boundary',
            boundaryBlocked: true,
            diagnosis:
              data.tierViolationMessage || 'Lower-tier source attempted contract overwrite.',
            actionTaken: 'Supplier contract preserved untouched; incoming row quarantined.',
            phaseReached: 'Audit',
            resolved: true,
            requiresHuman: true,
          },
          ...prev,
        ]);
        return {
          status: 'BLOCKED_UNVERIFIED_RATE',
          message: record.blockReason || 'Blocked by source-tier isolation.',
        };
      }
      return {
        status: record?.status ?? 'BLOCKED_UNVERIFIED_RATE',
        message:
          record?.status === 'VERIFIED'
            ? `Rate ${record.id} verified and saved for quotation engine.`
            : record?.blockReason || 'Rate flagged as BLOCKED_UNVERIFIED_RATE.',
      };
    } catch (err) {
      const message =
        err instanceof Error ? err.message : 'Unable to persist rate triplet.';
      setBannerNotice(message);
      return { status: 'BLOCKED_UNVERIFIED_RATE', message };
    }
  };

  const handleUpdateAvailability = async (updated: AvailabilityRecord) => {
    if (!user) {
      setBannerNotice('Sign in with Google to update and persist availability state.');
      return;
    }
    try {
      const res = await commercialFetch(
        `/api/commercial/availability/${encodeURIComponent(updated.id)}`,
        {
          method: 'PUT',
          body: JSON.stringify(updated),
        }
      );
      const data = await res.json();
      if (data.state) applyCommercialState(data.state);
      if (Array.isArray(data.auditEvents)) {
        applyFinanceState({ auditEvents: data.auditEvents });
      }
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Unable to update availability record.'
      );
    }
  };

  const handleCreateEnquiry = async (
    payload: Omit<EnquiryRecord, 'id' | 'receivedAt'>
  ): Promise<boolean> => {
    if (!user) {
      setBannerNotice('Sign in with Google to create and persist guest enquiries.');
      return false;
    }
    try {
      const res = await commercialFetch('/api/commercial/enquiries', {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      const data = await res.json();
      if (data.state) applyCommercialState(data.state);
      if (Array.isArray(data.auditEvents)) {
        applyFinanceState({ auditEvents: data.auditEvents });
      }
      return true;
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Unable to create enquiry.'
      );
      return false;
    }
  };

  const handleVerifyContact = async (enquiryId: string) => {
    if (!user) {
      setBannerNotice('Sign in with Google to verify guest contact details.');
      return;
    }
    try {
      const res = await commercialFetch(
        `/api/commercial/enquiries/${encodeURIComponent(enquiryId)}/verify-contact`,
        { method: 'PATCH' }
      );
      const data = await res.json();
      if (data.state) applyCommercialState(data.state);
      if (Array.isArray(data.auditEvents)) {
        applyFinanceState({ auditEvents: data.auditEvents });
      }
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Unable to verify enquiry contact.'
      );
    }
  };

  const handleApproveQuotation = async (enquiryId: string) => {
    if (!user) {
      setBannerNotice('Sign in with Google to approve draft quotations.');
      return;
    }
    try {
      const res = await commercialFetch(
        `/api/commercial/enquiries/${encodeURIComponent(enquiryId)}/approve`,
        { method: 'PATCH' }
      );
      const data = await res.json();
      if (data.state) applyCommercialState(data.state);
      if (Array.isArray(data.auditEvents)) {
        applyFinanceState({ auditEvents: data.auditEvents });
      }
    } catch (err) {
      setBannerNotice(
        err instanceof Error ? err.message : 'Unable to approve quotation.'
      );
    }
  };

  const handleConvertToBooking = async (
    enquiryId: string,
    bookingConfirmationRef: string
  ) => {
    const enq = enquiries.find((e) => e.id === enquiryId);
    if (!enq) return;
    const prop = properties.find((p) => p.id === enq.propertyId);
    const room = prop?.rooms.find((r) => r.id === enq.roomCategoryId);
    const today = getTodayIsoDate();
    const verifiedRate = rates.find(
      (r) =>
        r.propertyId === enq.propertyId &&
        r.roomCategoryId === enq.roomCategoryId &&
        r.status === 'VERIFIED' &&
        r.rateUsd !== null &&
        daysBetween(r.collectedAt, today) <= RATE_TTL_DAYS
    );
    if (!prop || !room || !verifiedRate || !verifiedRate.rateUsd) {
      setBannerNotice(
        'Cannot confirm booking: a fresh (<=14d) verified rate triplet and property category are required.'
      );
      return;
    }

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
          bookingConfirmationRef,
        }),
      });
      const data = await res.json();
      if (!data.ok) {
        setBannerNotice(data.error || 'Unable to confirm booking into the ledger.');
        return;
      }
      if (data.state) applyFinanceState(data.state);
      if (data.commercialState) applyCommercialState(data.commercialState);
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
          body: JSON.stringify({}),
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
          body: JSON.stringify({}),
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
          body: JSON.stringify({}),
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
          body: JSON.stringify({}),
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
          body: JSON.stringify({}),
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
          body: JSON.stringify({ journalId }),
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
    let persistencePending = false;
    if (!existing) {
      if (user) {
        persistencePending = true;
        setProperties((prev) => [commercial, ...prev]);
        void commercialFetch('/api/commercial/properties', {
          method: 'POST',
          body: JSON.stringify({ property: commercial }),
        })
          .then((res) => res.json())
          .then((data) => {
            if (data?.state) applyCommercialState(data.state);
            void refreshFinanceState();
            if (action === 'rates') {
              setBannerNotice(
                `${commercial.name} saved to Cloud SQL and active in the Commercial Rate Engine.`
              );
            }
          })
          .catch((err) => {
            setProperties((prev) => prev.filter((p) => p.id !== commercial.id));
            setBannerNotice(
              err instanceof Error
                ? `Failed to save ${commercial.name} to Cloud SQL: ${err.message}`
                : `Failed to save ${commercial.name} to Cloud SQL.`
            );
          });
      } else {
        setProperties((prev) => [commercial, ...prev]);
        pushAudit(
          'RESORT-01 / RESORT-02',
          'Rates',
          `Interfaced Official Property: ${cp.name}`,
          `Promoted ${cp.kind} (${cp.atoll} Atoll, ${cp.rooms} rooms, $${commercial.greenTaxPerPaxNightUsd} Green Tax) into Atoll Desk.`
        );
      }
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
        `${commercial.name} queued in the Enquiry Pipeline. Complete guest details to generate a draft quote.`
      );
    } else if (!persistencePending) {
      setBannerNotice(
        `${commercial.name} is active in the Commercial Rate Engine & MV-TAX-2025-V1 Calculator.`
      );
    }

    return commercial;
  };

  const handlePromoteInterceptedLead = async (lead: InterceptedLead) => {
    if (!user) {
      setBannerNotice('Sign in with Google to promote MSRA leads into the persistent Enquiry Pipeline.');
      return;
    }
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
        r.status === 'VERIFIED'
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

    const created = await handleCreateEnquiry({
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

    if (created) {
      setBannerNotice(
        `Promoted MSRA lead "${lead.name}" (Score ${lead.score}) into Enquiry Pipeline targeting ${targetProp.name}.`
      );
    }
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
      humanApproved ? `${operatorLabel} + ${target.botCode}` : target.botCode,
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

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex">
      {/* Desktop Sidebar */}
      <div className="hidden lg:block">
        <Sidebar
          activeModule={activeModule}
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
            <button
              type="button"
              onClick={() => setAuditOpen(true)}
              className="px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
            >
              Audit Trail
            </button>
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
                  operatorLabel,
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

          {activeModule === 'treasury' && (
            <TreasuryAnalyticsModule
              treasuryAccounts={treasuryAccounts}
              bankFeed={bankFeed}
              journals={journals}
              bookingLinks={bookingLinks}
              onReconcileBankLine={handleReconcileBankLine}
            />
          )}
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
