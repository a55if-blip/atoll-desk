import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  CircleHelp,
  Clock3,
  LoaderCircle,
  LockKeyhole,
  RefreshCw,
  ShieldAlert,
} from 'lucide-react';

type ReadinessStatus = 'passed' | 'blocked' | 'needs_owner' | 'not_configured' | 'warning';
type ReadinessCategory = 'platform' | 'security' | 'integrations' | 'commercial' | 'advertising';
interface ReadinessCheck {
  id: string;
  category: ReadinessCategory;
  title: string;
  status: ReadinessStatus;
  detail: string;
  action: string;
}
interface ReadinessSnapshot {
  generatedAt: string;
  checks: ReadinessCheck[];
}
interface ReleaseReadinessModuleProps {
  getIdToken: () => Promise<string | null>;
}

const CATEGORY_LABELS: Record<ReadinessCategory, string> = {
  platform: 'Platform foundation',
  security: 'Identity & data protection',
  integrations: 'Guest communication',
  commercial: 'Commercial inventory',
  advertising: 'Advertising governance',
};

const STATUS_LABELS: Record<ReadinessStatus, string> = {
  passed: 'Passed',
  blocked: 'Blocked',
  needs_owner: 'Needs verification',
  not_configured: 'Not configured',
  warning: 'Warning',
};

const STATUS_STYLES: Record<ReadinessStatus, string> = {
  passed: 'border-emerald-200 bg-emerald-50 text-emerald-800',
  blocked: 'border-rose-200 bg-rose-50 text-rose-800',
  needs_owner: 'border-amber-200 bg-amber-50 text-amber-900',
  not_configured: 'border-slate-200 bg-slate-100 text-slate-700',
  warning: 'border-orange-200 bg-orange-50 text-orange-900',
};

function formatTimestamp(value: string): string {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Timestamp unavailable';
  return new Intl.DateTimeFormat('en-MV', {
    dateStyle: 'medium',
    timeStyle: 'short',
    timeZone: 'Indian/Maldives',
  }).format(date);
}

function StatusIcon({ status }: { status: ReadinessStatus }) {
  if (status === 'passed') return <CheckCircle2 className="h-4 w-4" aria-hidden="true" />;
  if (status === 'blocked') return <ShieldAlert className="h-4 w-4" aria-hidden="true" />;
  if (status === 'warning' || status === 'needs_owner') return <AlertCircle className="h-4 w-4" aria-hidden="true" />;
  return <CircleHelp className="h-4 w-4" aria-hidden="true" />;
}

export function ReleaseReadinessModule({ getIdToken }: ReleaseReadinessModuleProps) {
  const [snapshot, setSnapshot] = useState<ReadinessSnapshot | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async (signal?: AbortSignal) => {
    setError(null);
    setLoading(true);
    setRefreshing(true);
    try {
      const token = await getIdToken();
      if (!token) throw new Error('Your sign-in session is unavailable. Sign in again and retry.');
      const response = await fetch('/api/system/readiness', {
        headers: { Authorization: 'Bearer ' + token, Accept: 'application/json' },
        cache: 'no-store',
        signal,
      });
      if (response.status === 401) throw new Error('Your session has expired. Sign in again to inspect release readiness.');
      if (response.status === 403) throw new Error('This report is restricted to Atoll Desk platform administrators.');
      if (!response.ok) throw new Error('Readiness could not be checked. Retry when the service is available.');
      const payload = await response.json() as ReadinessSnapshot;
      if (!payload || !Array.isArray(payload.checks) || typeof payload.generatedAt !== 'string') {
        throw new Error('The readiness service returned an unexpected response.');
      }
      if (!signal?.aborted) setSnapshot(payload);
    } catch (cause) {
      if (!signal?.aborted) setError(cause instanceof Error ? cause.message : 'Readiness check failed.');
    } finally {
      if (!signal?.aborted) {
        setLoading(false);
        setRefreshing(false);
      }
    }
  }, [getIdToken]);

  useEffect(() => {
    const controller = new AbortController();
    void load(controller.signal);
    return () => controller.abort();
  }, [load]);

  const checks = useMemo(() => {
    const source = snapshot?.checks || [];
    const mapsKey = String(import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '').trim();
    const mapsConfigured = mapsKey.length > 20 && !/placeholder|replace.?me|your.?key/i.test(mapsKey);
    return [
      ...source,
      {
        id: 'maps-browser-key',
        category: 'integrations' as const,
        title: 'Google Maps browser key',
        status: (mapsConfigured ? 'needs_owner' : 'not_configured') as ReadinessStatus,
        detail: mapsConfigured
          ? 'A build-time browser key is present; Maps API restrictions and live map rendering still need verification.'
          : 'The current frontend build does not contain a usable Google Maps browser key.',
        action: 'Build with the restricted browser key, allow only the required Maps APIs and production domains, then test the map on desktop and mobile.',
      },
    ];
  }, [snapshot]);

  const summary = useMemo(() => ({
    passed: checks.filter((item) => item.status === 'passed').length,
    blocked: checks.filter((item) => item.status === 'blocked').length,
    pending: checks.filter((item) => item.status === 'needs_owner' || item.status === 'not_configured' || item.status === 'warning').length,
  }), [checks]);

  const groups = useMemo(() => (Object.keys(CATEGORY_LABELS) as ReadinessCategory[]).map((category) => ({
    category,
    items: checks.filter((item) => item.category === category),
  })).filter((group) => group.items.length > 0), [checks]);

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-2xl bg-slate-950 p-6 text-white lg:p-8">
        <div className="pointer-events-none absolute inset-y-0 right-0 w-1/2 opacity-20" aria-hidden="true">
          <div className="absolute -right-24 -top-40 h-96 w-96 rounded-full border border-teal-300" />
          <div className="absolute -right-8 -top-24 h-80 w-80 rounded-full border border-teal-300" />
          <div className="absolute right-8 -top-8 h-64 w-64 rounded-full border border-teal-300" />
        </div>
        <div className="relative flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between">
          <div className="max-w-2xl space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.18em] text-teal-300">
              <LockKeyhole className="h-4 w-4" />
              Platform administrator · live checks
            </div>
            <h1 className="font-display text-2xl font-semibold tracking-tight sm:text-3xl">Release readiness</h1>
            <p className="max-w-xl text-sm leading-6 text-slate-300">
              A live view of the production database schema, security configuration and connected services.
              A configured credential is not counted as a verified provider connection.
            </p>
            {snapshot?.generatedAt && (
              <p className="flex items-center gap-2 text-xs text-slate-400">
                <Clock3 className="h-3.5 w-3.5" />
                Checked {formatTimestamp(snapshot.generatedAt)}
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={() => void load()}
            disabled={refreshing || loading}
            className="inline-flex min-h-11 shrink-0 items-center justify-center gap-2 rounded-lg border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-white/15 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-teal-300 disabled:cursor-not-allowed disabled:opacity-60"
          >
            {refreshing || loading ? <LoaderCircle className="h-4 w-4 animate-spin" /> : <RefreshCw className="h-4 w-4" />}
            {refreshing || loading ? 'Checking…' : 'Refresh checks'}
          </button>
        </div>
      </section>

      {error && (
        <div role="alert" className="flex flex-col gap-3 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900 sm:flex-row sm:items-center sm:justify-between">
          <p>{error}{snapshot ? ' The last successful result is still shown and may be stale.' : ''}</p>
          <button type="button" onClick={() => void load()} className="shrink-0 rounded-lg border border-rose-300 bg-white px-3 py-2 text-xs font-semibold hover:bg-rose-100 focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-rose-600">
            Retry
          </button>
        </div>
      )}

      {!snapshot && loading && (
        <div role="status" className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">
          <LoaderCircle className="mx-auto mb-3 h-6 w-6 animate-spin text-teal-800" />
          Checking the production readiness signals…
        </div>
      )}

      {snapshot && (
        <>
          <section aria-label="Readiness summary" className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-xl border border-emerald-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Passed checks</p>
              <p className="mt-1 font-mono text-3xl font-semibold tabular-nums text-emerald-800">{summary.passed}</p>
            </div>
            <div className="rounded-xl border border-rose-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Blocked</p>
              <p className="mt-1 font-mono text-3xl font-semibold tabular-nums text-rose-800">{summary.blocked}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-white p-4">
              <p className="text-xs font-medium text-slate-500">Needs setup or verification</p>
              <p className="mt-1 font-mono text-3xl font-semibold tabular-nums text-amber-800">{summary.pending}</p>
            </div>
          </section>

          <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm leading-6 text-slate-700">
            <strong className="text-slate-900">How to read this report:</strong> Passed means the check was verified by this application.
            Needs verification means configuration exists but a live owner/provider check remains. Blocked means a required implementation,
            schema or safety control is missing. Nothing here automatically migrates a database or changes an external account.
          </div>

          <div className="space-y-6">
            {groups.map((group) => (
              <section key={group.category} aria-labelledby={'readiness-' + group.category} className="space-y-3">
                <div className="flex items-center justify-between gap-3">
                  <h2 id={'readiness-' + group.category} className="font-display text-base font-semibold text-slate-900">{CATEGORY_LABELS[group.category]}</h2>
                  <span className="text-xs text-slate-500">{group.items.length} checks</span>
                </div>
                <div className="grid gap-3 xl:grid-cols-2">
                  {group.items.map((item) => (
                    <article key={item.id} className="rounded-xl border border-slate-200 bg-white p-4 transition-colors hover:border-slate-300">
                      <div className="flex items-start justify-between gap-3">
                        <h3 className="text-sm font-semibold leading-5 text-slate-900">{item.title}</h3>
                        <span className={'inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[11px] font-semibold ' + STATUS_STYLES[item.status]}>
                          <StatusIcon status={item.status} />
                          {STATUS_LABELS[item.status]}
                        </span>
                      </div>
                      <p className="mt-3 text-sm leading-6 text-slate-600">{item.detail}</p>
                      <div className="mt-3 border-t border-slate-100 pt-3">
                        <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Next action</p>
                        <p className="mt-1 text-xs leading-5 text-slate-700">{item.action}</p>
                      </div>
                    </article>
                  ))}
                </div>
              </section>
            ))}
          </div>
        </>
      )}
    </div>
  );
}
