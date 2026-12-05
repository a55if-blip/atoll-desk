import React, { useCallback, useEffect, useState } from 'react';

import { ValidatedForm } from './ValidatedForm';
import { getPartnerWorkspaceSlug } from '../utils/publicRouting';
type TokenGetter = (forceRefresh?: boolean) => Promise<string | null>;
interface Props { getIdToken: TokenGetter }
type DashboardPayload = Record<string, any>;

export function PartnerPlatformModule({ getIdToken }: Props) {
  const workspaceSlug = getPartnerWorkspaceSlug(window.location.pathname);
  const [payload, setPayload] = useState<DashboardPayload | null>(null);
  const [mode, setMode] = useState<'platform' | 'partner' | 'onboarding' | null>(null);
  const [onboarding, setOnboarding] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [hostname, setHostname] = useState('');
  const [inventoryPropertyId, setInventoryPropertyId] = useState('');
  const [requestedCount, setRequestedCount] = useState(1);
  const [businessReason, setBusinessReason] = useState('');
  const [domainChallenge, setDomainChallenge] = useState<any>(null);
  const [pendingInvite, setPendingInvite] = useState<any>(null);
  const [ministryItems, setMinistryItems] = useState<any[]>([]);
  const [ministryStatus, setMinistryStatus] = useState('pending_review');
  const [ministryLoading, setMinistryLoading] = useState(false);
  const [ministryOffset, setMinistryOffset] = useState(0);
  const [ministryHasMore, setMinistryHasMore] = useState(false);
  const [ministrySyncing, setMinistrySyncing] = useState(false);
  const [promotingSourceId, setPromotingSourceId] = useState<string | null>(null);
  const [promotionPayload, setPromotionPayload] = useState('');
  const [promotionSubmitting, setPromotionSubmitting] = useState(false);
  const [rateSourceId, setRateSourceId] = useState<string | null>(null);
  const [ratePayload, setRatePayload] = useState('');
  const [rateSubmitting, setRateSubmitting] = useState(false);
  const [entitlementPartnerId, setEntitlementPartnerId] = useState('');
  const [entitlementSubmitting, setEntitlementSubmitting] = useState<string | null>(null);

  const api = useCallback(async (path: string, method = 'GET', body?: unknown) => {
    const token = await getIdToken();
    if (!token) throw new Error('Your sign-in session has expired. Please sign in again.');
    const response = await fetch(path, {
      method,
      cache: 'no-store',
      headers: {
        Authorization: 'Bearer ' + token,
        ...(workspaceSlug ? { 'X-Atoll-Workspace-Slug': workspaceSlug } : {}),
        ...(body ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body ? JSON.stringify(body) : undefined,
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || 'Request failed (' + response.status + ').');
    return data;
  }, [getIdToken, workspaceSlug]);

  const load = useCallback(async () => {
    setLoading(true);
    setError('');
    try {
      const context = await api('/api/tenant/context');
      const nextMode = context.tenant?.type === 'platform' ? 'platform' : 'partner';
      setMode(nextMode);
      const data = await api(nextMode === 'platform' ? '/api/platform/dashboard' : '/api/partner/dashboard');
      setPayload(data);
      if (nextMode === 'platform') {
        setMinistryLoading(true);
        try {
          const review = await api('/api/platform/catalog/ministry-review?status=pending_review&limit=50&offset=0');
          setMinistryItems(review.items || []);
          setMinistryOffset(0);
          setMinistryHasMore(Boolean(review.hasMore));
        } catch (reviewError) {
          setMinistryItems([]);
          setError(reviewError instanceof Error ? reviewError.message : 'Ministry review queue is unavailable.');
        } finally { setMinistryLoading(false); }
      }
    } catch (err) {
      const contextError = err instanceof Error ? err.message : 'Unable to load dashboard.';
      try {
        const invitation = await api('/api/tenant/invitations/status');
        setPendingInvite(invitation.pending ? invitation : null);
        if (invitation.pending) {
          setError(contextError);
          return;
        }
      } catch { setPendingInvite(null); }
      try {
        const registration = await api('/api/partners/onboarding');
        setOnboarding(registration);
        setMode('onboarding');
        setPayload(null);
        setPendingInvite(null);
        setError('');
      } catch {
        setError(contextError);
      }
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => { void load(); }, [load]);

  const refreshMinistryQueue = async (status = ministryStatus, offset = ministryOffset) => {
    setMinistryLoading(true);
    try {
      const review = await api('/api/platform/catalog/ministry-review?status=' + encodeURIComponent(status) + '&limit=50&offset=' + offset);
      setMinistryItems(review.items || []);
      setMinistryOffset(offset);
      setMinistryHasMore(Boolean(review.hasMore));
    } catch (err) { setError(err instanceof Error ? err.message : 'Ministry review queue is unavailable.'); }
    finally { setMinistryLoading(false); }
  };

  const syncMinistryCatalog = async () => {
    setMinistrySyncing(true);
    try {
      const result = await api('/api/platform/catalog/ministry-sync', 'POST', {});
      setNotice('Official Ministry registry staged: ' + result.staged + ' records. Human review remains required; no rates or sellable properties changed.');
      setMinistryStatus('pending_review');
      await refreshMinistryQueue('pending_review', 0);
    } catch (err) { setError(err instanceof Error ? err.message : 'Ministry catalogue sync failed.'); }
    finally { setMinistrySyncing(false); }
  };

  const beginMinistryPromotion = (item: any) => {
    const checkedAt = new Date().toISOString();
    const fields = ['name', 'atoll', 'kind', 'starRating', 'transferType', 'transferReturnAdultUsd', 'transferReturnChildUsd', 'greenTaxPerPaxNightUsd', 'defaultCommissionPct', 'imageUrl', 'imageAlt', 'supplierName', 'rooms'];
    const template = {
      property: {
        name: item.property_name || '', atoll: '', kind: item.facility_type || 'resort', starRating: 0,
        transferType: '', transferReturnAdultUsd: 0, transferReturnChildUsd: 0,
        greenTaxPerPaxNightUsd: 0, defaultCommissionPct: 0, imageUrl: '', imageAlt: '',
        supplierName: '', rooms: [{ id: '', name: '', maxAdults: 2, maxChildren: 0, sqm: 0, mealPlanRatesUsd: { BB: 0, HB: 0, FB: 0, AI: 0 } }],
      },
      evidenceByField: Object.fromEntries(fields.map((field) => [field, { url: '', sourceName: '', checkedAt, note: '' }])),
      supplierAgreement: { reference: '', supplierName: '', validFrom: '', validTo: '', sourceUrl: '', sourceName: '', checkedAt },
    };
    setPromotingSourceId(item.source_id);
    setPromotionPayload(JSON.stringify(template, null, 2));
  };

  const submitMinistryPromotion = async (item: any) => {
    let payload: unknown;
    try { payload = JSON.parse(promotionPayload); }
    catch { setError('Promotion details must be valid JSON.'); return; }
    if (!window.confirm('Create a commercial catalogue record for ' + item.property_name + '? This does not create a rate or partner entitlement.')) return;
    setPromotionSubmitting(true);
    try {
      await api('/api/platform/catalog/ministry-review/' + encodeURIComponent(item.source_id) + '/promote', 'POST', payload);
      setNotice('Commercial catalogue record created for ' + item.property_name + '. Rates and partner entitlements remain unassigned.');
      setPromotingSourceId(null);
      setPromotionPayload('');
      await refreshMinistryQueue(ministryStatus, ministryOffset);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to promote this Ministry record.'); }
    finally { setPromotionSubmitting(false); }
  };

  const beginSupplierRate = (item: any) => {
    let rooms: any[] = [];
    let promotionEvidence: any = {};
    try { rooms = JSON.parse(item.commercial_rooms_json || '[]'); promotionEvidence = JSON.parse(item.promotion_evidence_json || '{}'); }
    catch { setError('Commercial property evidence could not be read.'); return; }
    const agreementReference = promotionEvidence.supplierAgreement?.reference || '';
    if (!agreementReference || !rooms.length) { setError('A promoted property with an active supplier agreement and room categories is required.'); return; }
    const checkedAt = new Date().toISOString();
    const template = {
      currency: 'USD',
      supplierAgreementReference: agreementReference,
      roomCategoryId: rooms[0].id || '',
      seasonLabel: '',
      validFrom: new Intl.DateTimeFormat('en-CA', { timeZone: 'Indian/Maldives', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date()),
      validTo: '',
      rateUsd: 0,
      taxRuleVersion: 'MV-TAX-2025-V1',
      offerNote: '',
      rateEvidence: { url: '', sourceName: '', checkedAt, note: '' },
      terms: {
        mealPlan: 'FB', occupancy: { adults: 2, children: 0 },
        taxes: { serviceChargePct: 0.1, tgstPct: 0.17, greenTaxPerPaxNightUsd: Number(item.commercial_green_tax_usd), included: false },
        transfer: { type: item.commercial_transfer_type, adultUsd: Number(item.commercial_transfer_adult_usd), childUsd: Number(item.commercial_transfer_child_usd), included: false },
        cancellationPolicy: '', paymentTerms: '', stopSale: false, supplyChannel: 'local_agency',
        taxResidencyEvidence: { url: '', sourceName: '', checkedAt, note: '' },
      },
      availability: { state: 'Available', checkIn: '', nights: 1, minStayNights: 1, sourceUrl: '', sourceName: '', checkedAt, note: '' },
    };
    setRateSourceId(item.source_id);
    setRatePayload(JSON.stringify(template, null, 2));
  };

  const submitSupplierRate = async (item: any) => {
    let body: unknown;
    try { body = JSON.parse(ratePayload); }
    catch { setError('Supplier rate details must be valid JSON.'); return; }
    if (!window.confirm('Save this supplier rate and the date-scoped available nights for ' + item.property_name + '?')) return;
    setRateSubmitting(true);
    try {
      const result = await api('/api/platform/catalog/commercial-properties/' + encodeURIComponent(item.commercial_property_id) + '/rates', 'POST', body);
      setNotice('Supplier rate verified and ' + result.availabilityRowsWritten + ' availability nights recorded. Partner access remains a separate approval.');
      setRateSourceId(null);
      setRatePayload('');
      await refreshMinistryQueue(ministryStatus, ministryOffset);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to verify supplier rate.'); }
    finally { setRateSubmitting(false); }
  };

  const grantPartnerProperty = async (item: any) => {
    if (!entitlementPartnerId) { setError('Select a partner before approving access.'); return; }
    if (!window.confirm('Grant this partner access to ' + item.property_name + '? A current evidence-backed supplier rate is required.')) return;
    setEntitlementSubmitting(item.source_id);
    try {
      await api('/api/platform/partners/' + encodeURIComponent(entitlementPartnerId) + '/properties/' + encodeURIComponent(item.commercial_property_id) + '/entitle', 'POST', {});
      setNotice('Partner resort entitlement approved for ' + item.property_name + '.');
      await load();
      await refreshMinistryQueue(ministryStatus, ministryOffset);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to approve partner entitlement.'); }
    finally { setEntitlementSubmitting(null); }
  };

  const decideMinistryRecord = async (sourceId: string, decision: 'approve' | 'reject', name: string) => {
    const verb = decision === 'approve' ? 'approve this record for further commercial review' : 'reject this source record';
    if (!window.confirm('Do you want to ' + verb + '? This does not create a sellable property, rate or partner entitlement.')) return;
    const note = window.prompt('Audit note (optional):', '');
    if (note === null) return;
    try {
      await api('/api/platform/catalog/ministry-review/' + encodeURIComponent(sourceId), 'PATCH', { decision, note });
      setNotice('Review decision saved for ' + name + '. No commercial property, rate or partner entitlement was created.');
      await refreshMinistryQueue();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to save Ministry review decision.'); }
  };

  const acceptInvitation = async () => {
    try {
      await api('/api/tenant/invitations/accept', 'POST', {});
      setPendingInvite(null);
      setNotice('Partner invitation accepted. Your workspace access is now active.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to accept invitation.'); }
  };

  const registerPartner = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form).entries());
    try {
      const result = await api('/api/partners/register', 'POST', body);
      setOnboarding(result);
      setMode('onboarding');
      setNotice('Your partner workspace registration has been submitted. It remains pending until Atoll Desk completes its separate review.');
      form.reset();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to register partner workspace.');
    }
  };

  const updatePendingPartnerProfile = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError('');
    setNotice('');
    const body = Object.fromEntries(new FormData(event.currentTarget).entries());
    try {
      const result = await api('/api/partners/onboarding', 'PATCH', body);
      setOnboarding(result);
      setNotice('Your pending partner profile has been updated. Workspace activation remains a separate platform review.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to update partner profile.');
    }
  };

  const addInventory = async () => {
    setNotice('');
    try {
      await api('/api/platform/subdomains', 'POST', { hostname, propertyId: inventoryPropertyId });
      setHostname('');
      setInventoryPropertyId('');
      setNotice('Subdomain added to the available inventory.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to add subdomain.'); }
  };

  const createDomainChallenge = async (domainId: string) => {
    try {
      const challenge = await api('/api/platform/domains/' + encodeURIComponent(domainId) + '/challenge', 'POST', {});
      setDomainChallenge({ id: domainId, ...challenge });
      setNotice('Publish the TXT record shown below, then verify DNS ownership.');
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to create DNS challenge.'); }
  };
  const verifyDomain = async (domainId: string) => {
    try {
      await api('/api/platform/domains/' + encodeURIComponent(domainId) + '/verify', 'POST', {});
      setDomainChallenge(null);
      setNotice('Domain ownership verified.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'DNS verification failed.'); }
  };

  const createPartner = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const formElement = event.currentTarget;
    const body = Object.fromEntries(form.entries());
    try {
      await api('/api/platform/partners', 'POST', body);
      setNotice('Partner account created. Domain ownership and admin identity still require verification/invitation completion.');
      formElement.reset();
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to create partner.'); }
  };

  const entitleProperty = async (partnerId: string, event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const propertyId = String(new FormData(event.currentTarget).get('propertyId') || '');
    if (!propertyId) return;
    try {
      await api('/api/platform/partners/' + encodeURIComponent(partnerId) + '/properties/' + encodeURIComponent(propertyId) + '/entitle', 'POST', {});
      setNotice('Selected resort entitlement granted and audited.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to grant resort entitlement.'); }
  };

  const approveRequest = async (request: any) => {
    const partner = (payload?.partners || []).find((item: any) => item.pendingSubdomainRequests?.some((entry: any) => entry.id === request.id));
    const entitledPropertyIds = new Set((partner?.selectedProperties || []).filter((item: any) => item.status === 'active').map((item: any) => item.propertyId));
    const available = (payload?.subdomainInventory || []).filter((item: any) => item.status === 'available' && item.propertyId && entitledPropertyIds.has(item.propertyId));
    const selected = available.slice(0, Number(request.requestedCount));
    if (selected.length !== Number(request.requestedCount)) {
      setError('Not enough available subdomains to fulfil this request.');
      return;
    }
    if (!window.confirm('Approve and allocate ' + selected.length + ' subdomain(s) to this partner?')) return;
    try {
      await api('/api/platform/subdomain-requests/' + encodeURIComponent(request.id) + '/approve', 'POST', {
        subdomainIds: selected.map((item: any) => item.id),
        decisionNote: 'Approved by platform owner after performance and inventory review.',
      });
      setNotice('Subdomains allocated and the decision recorded in the audit log.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to approve request.'); }
  };

  const inviteMember = async (path: string, event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const formElement = event.currentTarget;
    const values = new FormData(formElement);
    try {
      await api(path, 'POST', { email: values.get('email'), role: values.get('role') });
      formElement.reset();
      setNotice('Workspace membership invitation recorded as pending.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to invite member.'); }
  };




  const revokeMember = async (url: string, email: string) => {
    if (!window.confirm('Suspend workspace access for ' + email + '?')) return;
    try {
      await api(url, 'POST', {});
      setNotice('Workspace membership suspended and audit event recorded.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to suspend membership.'); }
  };

  const verifyBooking = async (partnerId: string, event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const leadId = String(values.get('leadId') || '');
    const bookingRef = String(values.get('bookingRef') || '');
    if (!leadId || !bookingRef) return;
    try {
      await api('/api/platform/partners/' + encodeURIComponent(partnerId) + '/leads/' + encodeURIComponent(leadId) + '/verify-booking', 'POST', { bookingRef });
      setNotice('Booking attribution verified from reconciled finance evidence; partner performance and profit shares updated.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to verify booking attribution.'); }
  };

  const saveCommissionTerms = async (partnerId: string, event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    try {
      await api('/api/platform/partners/' + encodeURIComponent(partnerId) + '/commission-terms', 'POST', {
        partnerSharePct: Number(values.get('partnerSharePct')),
        platformSharePct: Number(values.get('platformSharePct')),
        contractReference: String(values.get('contractReference') || ''),
      });
      setNotice('New effective-dated profit-margin terms saved and audited.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to update commission terms.'); }
  };

  const revokeProperty = async (partnerId: string, propertyId: string, propertyName: string) => {
    if (!window.confirm('Revoke ' + propertyName + ' and return any allocated resort subdomain to inventory?')) return;
    try {
      await api('/api/platform/partners/' + encodeURIComponent(partnerId) + '/properties/' + encodeURIComponent(propertyId) + '/revoke', 'POST', {
        decisionNote: 'Revoked by platform owner after portfolio review.',
      });
      setNotice('Property entitlement and associated subdomain allocations revoked and audited.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to revoke property.'); }
  };

  const revokeSubdomain = async (allocationId: string, hostname: string) => {
    if (!window.confirm('Revoke ' + hostname + ' and return it to available inventory?')) return;
    try {
      await api('/api/platform/subdomain-allocations/' + encodeURIComponent(allocationId) + '/revoke', 'POST', {
        decisionNote: 'Revoked by platform owner after portfolio review.',
      });
      setNotice('Subdomain allocation revoked and returned to inventory.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to revoke subdomain.'); }
  };


  const reviewPerformanceSnapshot = async (partnerId: string, event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const verificationNote = String(values.get('verificationNote') || '').trim();
    try {
      await api('/api/platform/partners/' + encodeURIComponent(partnerId) + '/performance-snapshots/review', 'POST', { verificationNote });
      setNotice('Owner-reviewed performance snapshot saved. It will become stale automatically if lead or booking metrics change.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to review partner performance.'); }
  };

  const saveGrowthPolicy = async (partnerId: string, event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const criteria = {
      minLeadCount: Number(values.get('minLeadCount')),
      minQualifiedLeadCount: Number(values.get('minQualifiedLeadCount')),
      minBookingCount: Number(values.get('minBookingCount')),
      minConversionPct: Number(values.get('minConversionPct')),
      minResponseSlaPct: Number(values.get('minResponseSlaPct')),
    };
    const additionalDomainsPerReview = Number(values.get('additionalDomainsPerReview'));
    try {
      await api('/api/platform/growth-policies/' + encodeURIComponent(partnerId), 'POST', { criteria, additionalDomainsPerReview });
      setNotice('Performance release criteria saved. Future approvals will enforce these thresholds.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to save growth policy.'); }
  };

  const requestDomains = async () => {
    try {
      await api('/api/partner/subdomain-requests', 'POST', { requestedCount, businessReason });
      setBusinessReason('');
      setNotice('Your request has been submitted for platform-owner review.');
      await load();
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to submit request.'); }
  };

  if (loading) return <div className="rounded-xl border border-slate-200 bg-white p-8 text-sm text-slate-500">Loading secured partner workspace…</div>;
  if (mode === 'onboarding' && onboarding) return <div className="mx-auto max-w-3xl space-y-5">
    <section className="rounded-2xl border border-slate-200 bg-white p-6 shadow-sm sm:p-8">
      <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">Atoll Desk partner network</p>
      <h1 className="mt-2 text-2xl font-semibold text-slate-950">Partner workspace registration</h1>
      <p className="mt-3 text-sm leading-6 text-slate-600">Register your business and choose its workspace address. Your signed-in, verified email becomes the first partner administrator. Atoll Desk will review the workspace separately before activation.</p>
      {notice && <p role="status" className="mt-4 rounded-lg border border-teal-200 bg-teal-50 p-3 text-sm text-teal-900">{notice}</p>}
      {error && <p role="alert" className="mt-4 rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{error}</p>}
      {!onboarding.registered ? <ValidatedForm onSubmit={(event) => void registerPartner(event)} className="mt-6 grid gap-4 sm:grid-cols-2">
        <label className="text-sm font-medium text-slate-700 sm:col-span-2">Business name<input name="displayName" required minLength={2} maxLength={120} placeholder="Island Travel Partners" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label>
        <label className="text-sm font-medium text-slate-700">Preferred workspace slug<input name="slug" required minLength={3} maxLength={50} pattern="[a-z0-9][a-z0-9-]{1,48}[a-z0-9]" placeholder="island-travel" autoCapitalize="none" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /><span className="mt-1 block text-xs font-normal text-slate-500">Lowercase letters, numbers and hyphens only. Atoll Desk generates the hostname.</span></label>
        <label className="text-sm font-medium text-slate-700">WhatsApp business number<input name="whatsappE164" required pattern="\+[1-9][0-9]{7,14}" placeholder="+9607000000" inputMode="tel" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /><span className="mt-1 block text-xs font-normal text-slate-500">Include the international country code.</span></label>
        <div className="sm:col-span-2"><button type="submit" className="rounded-lg bg-teal-900 px-5 py-3 text-sm font-semibold text-white hover:bg-teal-800">Register partner workspace</button></div>
      </ValidatedForm> : <div className="mt-6 space-y-5">
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-amber-800">Workspace status</p>
          <p className="mt-1 text-lg font-semibold text-amber-950">{onboarding.tenant?.status === 'pending_setup' ? 'Pending setup and platform review' : onboarding.tenant?.status || 'Registration received'}</p>
          <p className="mt-2 text-sm text-amber-900">{onboarding.tenant?.status === 'pending_setup' ? 'Your registration is saved. Operational access is not active until the platform completes domain, commercial and inventory checks.' : onboarding.tenant?.status === 'active' ? 'Your workspace has been activated. Use its approved hostname to continue to partner operations.' : 'This workspace is not currently active. Contact the Atoll Desk platform administrator for the next step.'}</p>
        </div>
        <div className="rounded-xl border border-slate-200 p-4">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-slate-500">Requested workspace address</p>
          <p className="mt-1 break-all font-mono text-sm font-semibold text-slate-900">{onboarding.workspace?.hostname || 'Awaiting hostname reservation'}</p>
        </div>
        {onboarding.tenant?.status === 'active' && onboarding.workspace?.verifiedAt && onboarding.workspace?.hostname && <a href={`https://${onboarding.workspace.hostname}/app`} className="inline-flex rounded-lg bg-teal-900 px-4 py-2.5 text-sm font-semibold text-white">Open partner workspace</a>}
        {onboarding.tenant?.status === 'pending_setup' && <><div><h2 className="text-sm font-semibold text-slate-900">Remaining setup steps</h2><div className="mt-2 grid gap-2 sm:grid-cols-2">{(onboarding.nextSteps || []).map((step: any) => <div key={step.id} className="flex items-center justify-between gap-3 rounded-lg border border-slate-200 p-3 text-sm"><span className="capitalize text-slate-700">{String(step.id).replace(/-/g, ' ')}</span><span className="text-xs font-medium text-amber-700">{step.status === 'complete' ? 'Complete' : step.status === 'available_after_activation' ? 'After activation' : 'Pending review'}</span></div>)}</div></div>
        <ValidatedForm onSubmit={(event) => void updatePendingPartnerProfile(event)} className="grid gap-4 border-t border-slate-200 pt-5 sm:grid-cols-2">
          <h2 className="text-sm font-semibold text-slate-900 sm:col-span-2">Update business profile</h2>
          <label className="text-sm font-medium text-slate-700">Business name<input name="displayName" required minLength={2} maxLength={120} defaultValue={onboarding.tenant?.displayName || ''} className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label>
          <label className="text-sm font-medium text-slate-700">WhatsApp business number<input name="whatsappE164" required pattern="\+[1-9][0-9]{7,14}" defaultValue={onboarding.contact?.whatsappE164 || ''} inputMode="tel" className="mt-1.5 w-full rounded-lg border border-slate-300 px-3 py-2.5 text-sm" /></label>
          <div className="sm:col-span-2"><button type="submit" className="rounded-lg border border-slate-300 px-4 py-2.5 text-sm font-semibold text-slate-800">Save profile changes</button></div>
        </ValidatedForm></>}
      </div>}
      <p className="mt-6 border-t border-slate-200 pt-4 text-xs leading-5 text-slate-500">Registration does not activate your workspace, sign a contract, approve a commission split, grant resort inventory, connect WhatsApp or advertising accounts, create live rates, or activate DNS. These steps require separate verification and platform approval.</p>
    </section>
  </div>;

  if (error && !payload) return <div className="rounded-xl border border-amber-200 bg-amber-50 p-6"><h2 className="font-semibold text-amber-950">Workspace access unavailable</h2><p className="mt-2 text-sm text-amber-900">{error}</p>{pendingInvite && <div className="mt-4 rounded-lg border border-amber-300 bg-white p-4"><p className="text-sm font-semibold">You have a pending {pendingInvite.role} invitation</p><p className="mt-1 text-xs text-slate-600">Accept this invitation to activate access for your verified email on {pendingInvite.workspace}.</p><button className="mt-3 rounded-lg bg-teal-900 px-4 py-2 text-sm font-semibold text-white" onClick={() => void acceptInvitation()}>Accept partner invitation</button></div>}<button className="mt-4 rounded-lg bg-slate-900 px-4 py-2 text-sm text-white" onClick={() => void load()}>Retry</button></div>;
  if (!payload) return null;

  const Stat = ({ label, value, detail }: { label: string; value: string; detail?: string }) => (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <p className="text-xs font-medium uppercase tracking-wide text-slate-500">{label}</p>
      <p className="mt-2 text-2xl font-semibold text-slate-900">{value}</p>
      {detail && <p className="mt-1 text-xs text-slate-500">{detail}</p>}
    </div>
  );

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.18em] text-teal-700">{mode === 'platform' ? 'Platform control plane' : 'Partner workspace'}</p>
          <h1 className="mt-1 text-2xl font-semibold text-slate-950">{mode === 'platform' ? 'Partner portfolio & performance' : payload.tenant?.displayName || 'Partner dashboard'}</h1>
          <p className="mt-2 max-w-3xl text-sm text-slate-600">{mode === 'platform' ? 'Review every partner, control domain allocation, inspect verified commercial performance and retain a traceable release decision.' : 'Manage your approved portfolio, monitor verified performance and request additional resort subdomains as your business grows.'}</p>
        </div>
        <button onClick={() => void load()} className="rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50">Refresh live data</button>
      </div>
      {notice && <div className="rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">{notice}</div>}
      {error && <div className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-900">{error}</div>}
      {domainChallenge && mode === 'platform' && <div className="rounded-lg border border-slate-300 bg-white p-4 text-sm"><p className="font-semibold">DNS ownership challenge · {domainChallenge.hostname}</p><p className="mt-2 text-xs text-slate-500">Add this TXT record at your DNS provider. It expires in 24 hours.</p><p className="mt-2 break-all"><strong>Host:</strong> {domainChallenge.txtName}</p><p className="mt-1 break-all"><strong>Value:</strong> {domainChallenge.txtValue}</p><button onClick={() => void verifyDomain(domainChallenge.id)} className="mt-3 rounded-lg bg-teal-900 px-3 py-2 text-xs font-semibold text-white">Check DNS record</button></div>}

      {mode === 'platform' ? (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Partner accounts" value={String(payload.partners?.length || 0)} detail="Registered partner tenants" />
            <Stat label="Allocated subdomains" value={String((payload.partners || []).reduce((n: number, p: any) => n + (p.activeSubdomains?.length || 0), 0))} detail="Active approved allocations" />
            <Stat label="Pending release requests" value={String((payload.partners || []).reduce((n: number, p: any) => n + (p.pendingSubdomainRequests?.length || 0), 0))} detail="Awaiting owner decision" />
            <Stat label="Verified performance" value={String((payload.partners || []).filter((p: any) => p.performanceStatus === 'verified').length)} detail="Partners with verified snapshots" />
          </div>
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div><h2 className="font-semibold">Ministry of Tourism · facility review</h2><p className="mt-1 max-w-3xl text-xs text-slate-500">Official registry facts only. Approval marks a record as ready for separate commercial verification; it does not add it to the sellable portfolio or verify rates, availability, taxes or transfers.</p></div>
              <button onClick={() => void syncMinistryCatalog()} disabled={ministrySyncing} className="rounded-lg bg-teal-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{ministrySyncing ? 'Syncing…' : 'Sync official registry'}</button>
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2">
              <label className="text-xs text-slate-600">Review status<select value={ministryStatus} onChange={(event) => { setMinistryStatus(event.target.value); void refreshMinistryQueue(event.target.value, 0); }} className="ml-2 rounded-lg border border-slate-300 px-2 py-2 text-xs"><option value="pending_review">Pending review</option><option value="approved">Approved for commercial review</option><option value="rejected">Rejected</option><option value="promoted">Promoted</option><option value="all">All records</option></select></label>
              <button onClick={() => void refreshMinistryQueue()} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">Refresh queue</button>
              <span className="text-xs text-slate-500">{ministryLoading ? 'Loading records…' : (ministryItems.length ? 'Showing ' + (ministryOffset + 1) + '–' + (ministryOffset + ministryItems.length) : 'No records') + ' · maximum 50 per page'}</span>
            </div>
            <div className="mt-4 space-y-3">
              {ministryItems.map((item: any) => <article key={item.source_id} className="rounded-lg border border-slate-200 p-3">
                <div className="flex flex-wrap items-start justify-between gap-3"><div className="min-w-0"><h3 className="font-medium text-slate-900">{item.property_name}</h3><p className="mt-1 text-xs text-slate-500">{item.facility_type} · {item.location} · {item.operating_status}</p><p className="mt-1 text-xs text-slate-500">{item.rooms == null ? 'Rooms not listed' : item.rooms + ' rooms'} · {item.beds == null ? 'Beds not listed' : item.beds + ' beds'} · {item.berths == null ? 'Berths not listed' : item.berths + ' berths'}</p><p className="mt-1 text-xs text-slate-500">{item.operator || 'Operator not listed'}{item.registration_number ? ' · Registration ' + item.registration_number : ''}</p></div><span className="rounded-full bg-slate-100 px-2 py-1 text-[11px] text-slate-700">{item.review_status}</span></div>
                <div className="mt-2 flex flex-wrap gap-3 text-xs">{item.website && <a href={item.website} target="_blank" rel="noreferrer" className="text-teal-800 underline">Facility website</a>}<a href={item.source_url} target="_blank" rel="noreferrer" className="text-teal-800 underline">Ministry source</a>{item.source_csv_url && <a href={item.source_csv_url} target="_blank" rel="noreferrer" className="text-teal-800 underline">Source CSV</a>}</div>
                {item.review_status === 'pending_review' && <div className="mt-3 flex flex-wrap gap-2"><button onClick={() => void decideMinistryRecord(item.source_id, 'approve', item.property_name)} className="rounded-lg bg-teal-900 px-3 py-2 text-xs font-semibold text-white">Approve for commercial review</button><button onClick={() => void decideMinistryRecord(item.source_id, 'reject', item.property_name)} className="rounded-lg border border-rose-300 px-3 py-2 text-xs font-semibold text-rose-800">Reject record</button></div>}
                {item.review_status === 'approved' && <div className="mt-3"><button onClick={() => beginMinistryPromotion(item)} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white">Prepare commercial promotion</button></div>}
                {item.review_status === 'promoted' && <div className="mt-3 space-y-3"><p className="text-xs text-slate-600">Commercial property: {item.commercial_property_id || 'linked'} · current evidence-backed rates: {Number(item.verified_rate_count || 0)}. Availability is date-scoped; no partner access is automatic.</p><div className="flex flex-wrap items-center gap-2"><button onClick={() => beginSupplierRate(item)} className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white">Prepare current supplier rate</button><select value={entitlementPartnerId} onChange={(event) => setEntitlementPartnerId(event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs"><option value="">Select partner</option>{(payload.partners || []).map((partner: any) => <option key={partner.id} value={partner.id}>{partner.displayName || partner.name || partner.slug}</option>)}</select><button onClick={() => void grantPartnerProperty(item)} disabled={!Number(item.verified_rate_count || 0) || !entitlementPartnerId || entitlementSubmitting === item.source_id} className="rounded-lg border border-teal-700 px-3 py-2 text-xs font-semibold text-teal-900 disabled:opacity-40">{entitlementSubmitting === item.source_id ? 'Approving…' : 'Approve partner entitlement'}</button></div></div>}
                {rateSourceId === item.source_id && <div className="mt-4 rounded-lg border border-slate-300 bg-slate-50 p-3"><p className="text-xs text-slate-600">Use a supplier rate confirmed within 24 hours, an active signed supplier agreement, matching property tax/transfer terms, and a date-specific availability confirmation. The tax rule must match the active engine rule. Stop-sale and unknown availability are rejected.</p><textarea rows={18} value={ratePayload} onChange={(event) => setRatePayload(event.target.value)} className="mt-3 w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-[11px]" spellCheck={false} /><div className="mt-3 flex flex-wrap gap-2"><button onClick={() => void submitSupplierRate(item)} disabled={rateSubmitting} className="rounded-lg bg-teal-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{rateSubmitting ? 'Verifying…' : 'Validate supplier rate & availability'}</button><button onClick={() => { setRateSourceId(null); setRatePayload(''); }} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">Cancel</button></div></div>}
                {promotingSourceId === item.source_id && <div className="mt-4 rounded-lg border border-slate-300 bg-slate-50 p-3"><p className="text-xs text-slate-600">Complete the JSON with commercial facts and a recent HTTPS source for every field. An active supplier agreement is mandatory. Promotion creates a catalogue record only; rate records and partner access are separate approvals.</p><textarea rows={18} value={promotionPayload} onChange={(event) => setPromotionPayload(event.target.value)} className="mt-3 w-full rounded-lg border border-slate-300 bg-white p-3 font-mono text-[11px]" spellCheck={false} /><div className="mt-3 flex flex-wrap gap-2"><button onClick={() => void submitMinistryPromotion(item)} disabled={promotionSubmitting} className="rounded-lg bg-teal-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-50">{promotionSubmitting ? 'Promoting…' : 'Validate evidence & promote'}</button><button onClick={() => { setPromotingSourceId(null); setPromotionPayload(''); }} className="rounded-lg border border-slate-300 px-3 py-2 text-xs">Cancel</button></div></div>}
              </article>)}
              {!ministryLoading && !ministryItems.length && <p className="rounded-lg bg-slate-50 p-4 text-sm text-slate-500">No records in this review filter. Run the official registry sync to stage the latest Ministry data.</p>}
            </div>
            <div className="mt-4 flex items-center justify-between gap-3"><button onClick={() => void refreshMinistryQueue(ministryStatus, Math.max(0, ministryOffset - 50))} disabled={ministryLoading || ministryOffset === 0} className="rounded-lg border border-slate-300 px-3 py-2 text-xs disabled:opacity-40">Previous</button><button onClick={() => void refreshMinistryQueue(ministryStatus, ministryOffset + 50)} disabled={ministryLoading || !ministryHasMore} className="rounded-lg border border-slate-300 px-3 py-2 text-xs disabled:opacity-40">Next</button></div>
            <p className="mt-3 text-[11px] text-slate-500">Every decision is audit-logged. No supplier rate, availability or partner entitlement is created by this review action.</p>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Platform domain verification</h2><p className="mt-1 text-xs text-slate-500">The platform owner can bootstrap the root domain using a DNS TXT challenge. Partner domains must be verified separately.</p>{(payload.platformDomains || []).map((domain: any) => <div key={domain.id} className="mt-3 flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">{domain.hostname}</p><p className="text-xs text-slate-500">{domain.verifiedAt ? 'Verified' : 'Ownership verification pending'}</p></div>{!domain.verifiedAt && <button onClick={() => void createDomainChallenge(domain.id)} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium">Create TXT challenge</button>}</div>)}</section>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Manual exception: partner provisioning</h2><p className="mt-1 text-xs text-slate-500">New partners should register themselves using the public partner registration flow. This legacy platform-led path is reserved for recovery and approved migrations; it creates an active tenant and commercial terms, so use it only when the underlying agreement and access evidence have already been verified.</p><ValidatedForm onSubmit={(event) => void createPartner(event)} className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3"><label className="text-xs text-slate-600">Partner name<input name="displayName" required minLength={2} maxLength={120} placeholder="Island Travel Partners" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs text-slate-600">Partner slug<input name="slug" required pattern="[a-z0-9][a-z0-9-]{1,48}[a-z0-9]" placeholder="island-travel" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs text-slate-600">Primary domain<input name="hostname" required placeholder="agency.example.com" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs text-slate-600">Partner admin email<input name="adminEmail" type="email" required placeholder="admin@agency.com" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs text-slate-600">WhatsApp number (E.164)<input name="whatsappE164" required pattern="\+[1-9][0-9]{7,14}" placeholder="+960…" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs text-slate-600">Contract reference<input name="contractReference" required minLength={8} placeholder="Signed agreement / reference" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs text-slate-600">Partner share %<input name="partnerSharePct" type="number" min="0" max="100" step="0.1" defaultValue="50" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs text-slate-600">Platform share % (max 60)<input name="platformSharePct" type="number" min="0" max="60" step="0.1" defaultValue="50" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><div className="flex items-end"><button type="submit" className="w-full rounded-lg bg-teal-900 px-4 py-2.5 text-sm font-semibold text-white">Create partner workspace</button></div></ValidatedForm></section>
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Partner portfolio</h2><p className="mt-1 text-xs text-slate-500">Unverified or unavailable performance is never estimated from seed data.</p></div><span className="text-xs text-slate-500">Owner visibility · all partners</span></div>
            <div className="mt-4 space-y-3">
              {(payload.partners || []).map((partner: any) => (
                <div key={partner.id} className="rounded-lg border border-slate-200 p-4">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div><h3 className="font-semibold">{partner.displayName}</h3><p className="text-xs text-slate-500">{partner.slug} · {partner.status}</p></div>
                    <span className={'rounded-full px-2.5 py-1 text-xs ' + (partner.performanceStatus === 'live' ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-800')}>{partner.performanceStatus === 'verified' ? 'Owner-reviewed performance snapshot is current' : partner.performanceStatus === 'stale' ? 'Performance snapshot is stale — review again' : partner.performanceStatus === 'live' ? 'Live lead metrics — owner review pending' : 'No captured leads yet'}</span>
                  </div>
                  <div className="mt-3 grid gap-3 text-sm sm:grid-cols-3">
                    <div><p className="text-xs text-slate-500">Domains</p>{(partner.domains || []).map((d: any) => <div key={d.hostname} className="mt-1"><p className="break-all">{d.hostname} {d.verifiedAt ? '· verified' : '· pending verification'}</p>{!d.verifiedAt && <button onClick={() => void createDomainChallenge(d.id)} className="mr-2 mt-1 text-xs font-medium text-teal-800 underline">Create DNS challenge</button>}{!d.verifiedAt && domainChallenge?.id === d.id && <button onClick={() => void verifyDomain(d.id)} className="mt-1 text-xs font-medium text-teal-800 underline">Verify DNS now</button>}</div>)}</div>
                    <div><p className="text-xs text-slate-500">Partner contact channels</p>{(partner.contacts || []).map((contact: any) => <p key={contact.channel + contact.identifier} className="mt-1 break-all text-xs text-slate-700">{contact.channel}: {contact.identifier}{contact.isPrimary ? ' · primary' : ''}{contact.verifiedAt ? ' · verified' : ''}</p>)}</div>
                    <div><p className="text-xs text-slate-500">Approved resort portfolio</p>{(partner.selectedProperties || []).filter((item: any) => item.status === 'active').map((item: any) => <div key={item.propertyId} className="mt-1 flex items-center justify-between gap-2"><p className="text-sm">{item.propertyName}</p><button onClick={() => void revokeProperty(partner.id, item.propertyId, item.propertyName)} className="text-[11px] text-rose-700 underline">Revoke</button></div>)}{!partner.selectedProperties?.some((item: any) => item.status === 'active') && <p className="mt-1 text-amber-800">No resorts selected</p>}<ValidatedForm onSubmit={(event) => void entitleProperty(partner.id, event)} className="mt-2 flex gap-1"><select name="propertyId" required defaultValue="" className="min-w-0 flex-1 rounded border border-slate-300 px-2 py-1 text-xs"><option value="" disabled>Grant resort…</option>{(payload.propertyCatalog || []).filter((property: any) => !(partner.selectedProperties || []).some((item: any) => item.propertyId === property.id && item.status === 'active')).map((property: any) => <option key={property.id} value={property.id}>{property.name} · {property.atoll}</option>)}</select><button className="rounded bg-slate-900 px-2 py-1 text-xs text-white" type="submit">Grant</button></ValidatedForm></div>
                    <div><p className="text-xs text-slate-500">Allocated resort subdomains</p><p className="mt-1">{partner.activeSubdomains?.length || 0}</p>{(partner.activeSubdomains || []).map((d: any) => <div key={d.id} className="flex items-center justify-between gap-2"><p className="break-all text-xs text-slate-700">{d.hostname}</p><button onClick={() => void revokeSubdomain(d.id, d.hostname)} className="shrink-0 text-[11px] text-rose-700 underline">Revoke</button></div>)}</div>
                    <div><p className="text-xs text-slate-500">Tenant-scoped performance</p><p className="mt-1">{partner.liveMetrics?.leadCount ?? 0} leads · {partner.liveMetrics?.bookingCount ?? 0} verified bookings</p><p className="text-xs text-slate-500">Qualified {partner.liveMetrics?.qualifiedLeadCount ?? 0} · Conversion {partner.liveMetrics?.conversionPct == null ? '—' : Number(partner.liveMetrics.conversionPct).toFixed(1) + '%'} · Response SLA {partner.liveMetrics?.responseSlaPct == null ? '—' : Number(partner.liveMetrics.responseSlaPct).toFixed(1) + '%'}</p><p className="text-xs text-slate-500">Margin USD {Number(partner.liveMetrics?.bookingProfitMarginUsd || 0).toFixed(2)} · Partner share USD {Number(partner.liveMetrics?.partnerShareUsd || 0).toFixed(2)} · Platform share USD {Number(partner.liveMetrics?.platformShareUsd || 0).toFixed(2)}</p></div>
                  </div>
                  <details className="mt-3 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-medium">Workspace members</summary><div className="mt-2 space-y-1">{(partner.memberships || []).map((member: any) => <div key={member.id} className="flex items-center justify-between gap-2 text-xs text-slate-600"><span>{member.email} · {member.role} · {member.status}</span>{member.status !== 'suspended' && <button type="button" onClick={() => void revokeMember('/api/platform/partners/' + encodeURIComponent(partner.id) + '/memberships/' + encodeURIComponent(member.id) + '/revoke', member.email)} className="shrink-0 text-rose-700 underline">Suspend</button>}</div>)}</div><ValidatedForm onSubmit={(event) => void inviteMember('/api/platform/partners/' + encodeURIComponent(partner.id) + '/memberships', event)} className="mt-3 flex flex-wrap gap-2"><input type="email" name="email" required placeholder="new.member@agency.com" className="min-w-[180px] flex-1 rounded border border-slate-300 px-2 py-2 text-xs" /><select name="role" className="rounded border border-slate-300 px-2 py-2 text-xs"><option value="sales">Sales</option><option value="reservations">Reservations</option><option value="partner_admin">Partner admin</option><option value="finance">Finance</option><option value="auditor">Auditor</option></select><button type="submit" className="rounded bg-slate-900 px-3 py-2 text-xs text-white">Invite</button></ValidatedForm></details>
                  {partner.commissionTerms && <p className="mt-3 text-xs text-slate-600">Profit-margin split: {partner.commissionTerms.partnerSharePct}% partner / {partner.commissionTerms.platformSharePct}% platform</p>}
                  <details className="mt-3 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-medium">Verify a settled booking against a partner lead</summary><p className="mt-1 text-xs text-slate-500">Only bookings already marked paid and settled are listed. The server still requires reconciled bank-feed evidence and matching resort/check-in details.</p><ValidatedForm onSubmit={(event) => void verifyBooking(partner.id, event)} className="mt-2 grid gap-2 sm:grid-cols-3"><label className="text-xs text-slate-600">Unattributed partner lead<select name="leadId" required defaultValue="" className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm"><option value="" disabled>Select lead</option>{(partner.verificationLeads || []).map((lead: any) => <option key={lead.id} value={lead.id}>{lead.resortName} · {lead.villaType} · {lead.checkIn}</option>)}</select></label><label className="text-xs text-slate-600">Paid/settled booking<select name="bookingRef" required defaultValue="" className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm"><option value="" disabled>Select booking</option>{(partner.financeBookings || []).map((booking: any) => <option key={booking.bookingRef} value={booking.bookingRef}>{booking.bookingRef} · {booking.propertyName} · {booking.checkIn}</option>)}</select></label><div className="flex items-end"><button type="submit" disabled={!partner.verificationLeads?.length || !partner.financeBookings?.length} className="w-full rounded bg-teal-900 px-3 py-2 text-xs font-semibold text-white disabled:opacity-40">Verify & attribute</button></div></ValidatedForm><p className="mt-2 text-[11px] text-slate-500">{partner.verificationLeads?.length || 0} unconfirmed leads · {partner.financeBookings?.length || 0} paid/settled finance records</p></details>
                  <details className="mt-3 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-medium">Update profit-margin commission terms</summary><p className="mt-1 text-xs text-slate-500">New terms apply prospectively from now. Platform share is capped at 60%; prior verified booking splits remain unchanged.</p><ValidatedForm onSubmit={(event) => void saveCommissionTerms(partner.id, event)} className="mt-2 grid gap-2 sm:grid-cols-3"><label className="text-xs text-slate-600">Partner share %<input name="partnerSharePct" type="number" min="0" max="100" step="0.01" required defaultValue={partner.commissionTerms?.partnerSharePct ?? 50} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label><label className="text-xs text-slate-600">Platform share % (max 60)<input name="platformSharePct" type="number" min="0" max="60" step="0.01" required defaultValue={partner.commissionTerms?.platformSharePct ?? 50} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label><label className="text-xs text-slate-600">Contract reference<input name="contractReference" minLength={8} maxLength={240} required defaultValue={partner.commissionTerms?.contractReference ?? ''} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label><div className="sm:col-span-3"><button type="submit" className="rounded bg-slate-900 px-3 py-2 text-xs text-white">Save new terms</button></div></ValidatedForm></details>
                  <details className="mt-3 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-medium">Review and verify current partner performance</summary><p className="mt-1 text-xs text-slate-500">This records a platform-owner review of tenant-scoped leads and finance-reconciled booking attributions. Response SLA includes operator-attested first-response timestamps, so review those records before verification.</p>{partner.latestVerifiedPerformance && <p className="mt-2 text-xs text-teal-800">Latest snapshot: {new Date(partner.latestVerifiedPerformance.verifiedAt).toLocaleString('en-MV', { timeZone: 'Indian/Maldives' })} · {partner.latestVerifiedPerformance.leadCount} leads · {partner.latestVerifiedPerformance.bookingCount} verified bookings</p>}<ValidatedForm onSubmit={(event) => void reviewPerformanceSnapshot(partner.id, event)} className="mt-2 space-y-2"><textarea name="verificationNote" minLength={20} maxLength={1000} required rows={2} placeholder="Record what you reviewed (lead quality, response attestations and reconciled booking evidence)…" className="w-full rounded border border-slate-300 px-3 py-2 text-xs resize-none" /><button type="submit" className="rounded bg-teal-900 px-3 py-2 text-xs font-semibold text-white">Create owner-reviewed snapshot</button></ValidatedForm></details>
                  <details className="mt-3 rounded-lg border border-slate-200 p-3"><summary className="cursor-pointer text-sm font-medium">Configure performance-based release gate</summary><ValidatedForm className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-6" onSubmit={(event) => void saveGrowthPolicy(partner.id, event)}>{(() => { const current = (payload.growthPolicies || []).find((item: any) => item.tenantId === partner.id); let criteria: any = {}; try { criteria = current ? JSON.parse(current.criteriaJson) : {}; } catch { criteria = {}; } return <><label className="text-xs text-slate-600">Minimum leads<input name="minLeadCount" type="number" min="1" required defaultValue={criteria.minLeadCount ?? ''} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label><label className="text-xs text-slate-600">Minimum qualified leads<input name="minQualifiedLeadCount" type="number" min="0" max={criteria.minLeadCount || 999999} required defaultValue={criteria.minQualifiedLeadCount ?? ''} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label><label className="text-xs text-slate-600">Minimum bookings<input name="minBookingCount" type="number" min="0" required defaultValue={criteria.minBookingCount ?? ''} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label><label className="text-xs text-slate-600">Minimum conversion %<input name="minConversionPct" type="number" min="0" max="100" step="0.1" required defaultValue={criteria.minConversionPct ?? ''} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label><label className="text-xs text-slate-600">Minimum response SLA %<input name="minResponseSlaPct" type="number" min="0" max="100" step="0.1" required defaultValue={criteria.minResponseSlaPct ?? ''} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label><label className="text-xs text-slate-600">Max domains per review<input name="additionalDomainsPerReview" type="number" min="1" max="20" required defaultValue={current?.additionalDomainsPerReview ?? 1} className="mt-1 w-full rounded border border-slate-300 px-2 py-2 text-sm" /></label></>; })()}<div className="sm:col-span-2 lg:col-span-6"><button type="submit" className="rounded-lg bg-slate-900 px-3 py-2 text-xs font-semibold text-white">Save release criteria</button><p className="mt-1 text-[11px] text-slate-500">All thresholds must be met using partner-scoped lead records and verified booking outcomes. Platform approval remains mandatory.</p></div></ValidatedForm></details>
                  {(partner.pendingSubdomainRequests || []).map((request: any) => <div key={request.id} className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 p-3"><div className="text-sm"><strong>{request.requestedCount} additional subdomain(s) requested</strong><p className="text-xs text-slate-500">Pending platform review</p></div><button onClick={() => void approveRequest(request)} className="rounded-lg bg-teal-900 px-3 py-2 text-xs font-semibold text-white">Review & allocate</button></div>)}
                </div>
              ))}
              {!payload.partners?.length && <p className="text-sm text-slate-500">No partner accounts are registered.</p>}
            </div>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="font-semibold">Subdomain inventory</h2><p className="mt-1 text-xs text-slate-500">Only domains in this inventory can be allocated. DNS and TLS configuration remain separate release steps.</p>
            <div className="mt-3 grid gap-2 sm:grid-cols-[1fr_1fr_auto]"><input value={hostname} onChange={(e) => setHostname(e.target.value)} placeholder="resort-name.atolldesk.xyz" className="min-w-[220px] rounded-lg border border-slate-300 px-3 py-2 text-sm" /><select value={inventoryPropertyId} onChange={(e) => setInventoryPropertyId(e.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="">Select resort/property</option>{(payload.propertyCatalog || []).map((property: any) => <option key={property.id} value={property.id}>{property.name} · {property.atoll}</option>)}</select><button onClick={() => void addInventory()} disabled={!hostname.trim() || !inventoryPropertyId} className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-white disabled:opacity-40">Add to inventory</button></div>
            <div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(payload.subdomainInventory || []).map((item: any) => <div key={item.id} className="rounded-lg border border-slate-200 p-3"><p className="break-all text-sm font-medium">{item.hostname}</p><p className="mt-1 text-xs text-slate-600">{item.propertyName || 'Property not linked'}</p><p className="mt-1 text-xs uppercase text-slate-500">{item.status}</p></div>)}</div>
          </section>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Growth policy</h2><p className="mt-1 text-sm text-slate-600">Additional domain releases require partner-specific performance thresholds, available inventory, an approved resort entitlement and an explicit platform-owner decision. There is no automatic allocation or self-service domain assignment.</p></section>
        </>
      ) : (
        <>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            <Stat label="Approved resorts" value={String(payload.approvedProperties?.length || 0)} detail="Platform-approved property entitlements" />
            <Stat label="Allocated subdomains" value={String(payload.allocatedSubdomains?.length || 0)} detail="Currently assigned to your partner" />
            <Stat label="Captured leads" value={String(payload.liveMetrics?.leadCount ?? 0)} detail="Partner-scoped intake records" />
            <Stat label="Verified bookings" value={String(payload.liveMetrics?.bookingCount ?? 0)} detail="Requires confirmed booking records" />
          </div>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Your approved resort subdomains</h2><p className="mt-1 text-xs text-slate-500">Subdomains are released by Atoll Desk; partner accounts cannot self-assign or transfer them.</p><div className="mt-4 grid gap-2 sm:grid-cols-2 lg:grid-cols-3">{(payload.allocatedSubdomains || []).map((item: any) => <div key={item.hostname} className="rounded-lg border border-slate-200 p-3"><p className="break-all text-sm font-medium">{item.hostname}</p><p className="mt-1 text-xs text-slate-500">Allocated {new Date(item.approvedAt).toLocaleDateString()}</p></div>)}{!payload.allocatedSubdomains?.length && <p className="text-sm text-slate-500">No resort subdomains have been allocated yet.</p>}</div></section>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Performance & growth</h2><div className="mt-3 grid gap-3 sm:grid-cols-3"><Stat label="Qualified leads" value={String(payload.liveMetrics?.qualifiedLeadCount ?? 0)} /><Stat label="Response SLA" value={payload.liveMetrics?.responseSlaPct == null ? '—' : Number(payload.liveMetrics.responseSlaPct).toFixed(1) + '%'} detail="First response within 15 minutes" /><Stat label="Verified booking margin" value={payload.liveMetrics?.bookingProfitMarginUsd == null ? '—' : 'USD ' + Number(payload.liveMetrics.bookingProfitMarginUsd).toFixed(2)} /><Stat label="Partner share" value={'USD ' + Number(payload.liveMetrics?.partnerShareUsd || 0).toFixed(2)} /><Stat label="Atoll Desk share" value={'USD ' + Number(payload.liveMetrics?.platformShareUsd || 0).toFixed(2)} /></div><p className="mt-3 text-xs text-slate-500">Metrics use tenant-scoped leads and finance-reconciled booking attributions. A platform-owner-reviewed snapshot is required before any additional subdomain release.</p>{payload.growthPolicy && <p className="mt-3 text-xs text-slate-500">Growth policy version {payload.growthPolicy.policyVersion}; each review may consider up to {payload.growthPolicy.additionalDomainsPerReview} additional domain(s). Platform approval is {payload.growthPolicy.requiresPlatformApproval ? 'required' : 'not required'}.</p>}</section>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex flex-wrap items-center justify-between gap-3"><div><h2 className="font-semibold">Recent lead pipeline</h2><p className="mt-1 text-xs text-slate-500">Latest 100 leads belonging only to this partner workspace. Only masked contact hints are shown; raw phone/email are not stored.</p></div><span className="text-xs text-slate-500">{payload.leads?.length || 0} shown</span></div><div className="mt-4 space-y-2">{(payload.leads || []).map((lead: any) => <div key={lead.id} className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-200 p-3"><div className="min-w-[180px] flex-1"><p className="text-sm font-medium">{lead.resortName} · {lead.villaType}</p><p className="mt-1 text-xs text-slate-500">{lead.checkIn} to {lead.checkOut} · Received {new Date(lead.receivedAt).toLocaleString('en-MV', { timeZone: 'Indian/Maldives' })}{lead.providerReceivedAt ? ' · WhatsApp timestamp ' + new Date(lead.providerReceivedAt).toLocaleString('en-MV', { timeZone: 'Indian/Maldives' }) : ''}</p><p className="mt-1 text-xs text-slate-500">{[lead.contactPhone || lead.maskedPhone, lead.contactEmail || lead.maskedEmail, lead.country].filter(Boolean).join(' · ') || 'Contact details not available'}{!payload.contactAccessAvailable && <span className="ml-2 text-amber-700"> · Secure contact key unavailable</span>} </p><p className="mt-1 text-xs text-slate-500">{lead.qualified ? 'Qualified' : 'Needs information'} · {lead.bookingStatus}</p>{(() => { try { const missing = JSON.parse(lead.missingFieldsJson || '[]'); return missing.length ? <p className="mt-1 text-[11px] text-amber-800">Follow-up: {missing.slice(0, 3).join(' · ')}</p> : null; } catch { return null; } })()}</div>{lead.firstRespondedAt ? <span className="text-xs text-emerald-700">Responded {new Date(lead.firstRespondedAt).toLocaleString()}</span> : <button onClick={async () => { try { await api('/api/partner/leads/' + encodeURIComponent(lead.id) + '/responded', 'POST'); setNotice('First response timestamp recorded.'); await load(); } catch (err) { setError(err instanceof Error ? err.message : 'Unable to update lead.'); } }} className="rounded-lg border border-slate-300 px-3 py-2 text-xs font-medium">Mark first response</button>}</div>)}{!payload.leads?.length && <p className="text-sm text-slate-500">No partner-scoped leads have been captured yet.</p>}</div></section>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><div className="flex items-center justify-between gap-3"><h2 className="font-semibold">Verified booking ledger</h2><span className="text-xs text-slate-500">{payload.bookingAttributions?.length || 0} records</span></div><p className="mt-1 text-xs text-slate-500">Only finance-reconciled booking margin and the approved profit split are shown. Guest and supplier invoice details remain private.</p><div className="mt-3 space-y-2">{(payload.bookingAttributions || []).map((booking: any) => <div key={booking.bookingRef} className="grid gap-2 rounded-lg border border-slate-200 p-3 sm:grid-cols-4"><div><p className="text-xs text-slate-500">Booking reference</p><p className="text-sm font-medium">{booking.bookingRef}</p></div><div><p className="text-xs text-slate-500">Verified profit margin</p><p className="text-sm">USD {Number(booking.profitMarginUsd).toFixed(2)}</p></div><div><p className="text-xs text-slate-500">Your share ({booking.partnerSharePct}%)</p><p className="text-sm font-medium">USD {Number(booking.partnerShareUsd).toFixed(2)}</p></div><div><p className="text-xs text-slate-500">Atoll Desk share ({booking.platformSharePct}%)</p><p className="text-sm">USD {Number(booking.platformShareUsd).toFixed(2)}</p></div><p className="sm:col-span-4 text-[11px] text-slate-500">Verified {new Date(booking.verifiedAt).toLocaleString('en-MV', { timeZone: 'Indian/Maldives' })}</p></div>)}{!payload.bookingAttributions?.length && <p className="text-sm text-slate-500">No finance-reconciled bookings have been attributed yet.</p>}</div></section>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Request additional subdomains</h2><p className="mt-1 text-sm text-slate-600">Explain the commercial need. Atoll Desk will review the request against verified performance and available inventory.</p><div className="mt-3 grid gap-3 sm:grid-cols-[140px_1fr]"><label className="text-xs text-slate-600">Number requested<input type="number" min="1" max="20" value={requestedCount} onChange={(e) => setRequestedCount(Math.max(1, Math.min(20, Number(e.target.value))))} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm" /></label><label className="text-xs text-slate-600">Business reason<textarea value={businessReason} onChange={(e) => setBusinessReason(e.target.value)} rows={3} maxLength={1000} placeholder="Explain the demand, conversion results and operational capacity…" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 text-sm resize-none" /></label></div><button onClick={() => void requestDomains()} disabled={businessReason.trim().length < 12} className="mt-3 rounded-lg bg-teal-900 px-4 py-2 text-sm font-semibold text-white disabled:opacity-40">Submit release request</button><div className="mt-4 space-y-2">{(payload.subdomainRequests || []).map((item: any) => <div key={item.id} className="rounded-lg bg-slate-50 p-3 text-sm"><div className="flex justify-between gap-3"><strong>{item.requestedCount} subdomain(s)</strong><span className="text-xs uppercase text-slate-500">{item.status}</span></div><p className="mt-1 text-xs text-slate-600">{item.businessReason}</p>{item.decisionNote && <p className="mt-1 text-xs text-slate-500">Decision: {item.decisionNote}</p>}</div>)}</div></section>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Your workspace team</h2><div className="mt-3 space-y-2">{(payload.memberships || []).map((member: any) => <div key={member.id} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 p-3 text-sm"><span>{member.email}</span><span className="flex items-center gap-2 text-xs text-slate-500">{member.role} · {member.status}{member.status !== 'suspended' && member.email.toLowerCase() !== payload.currentUserEmail && <button type="button" onClick={() => void revokeMember('/api/partner/memberships/' + encodeURIComponent(member.id) + '/revoke', member.email)} className="text-rose-700 underline">Suspend</button>}</span></div>)}</div><ValidatedForm onSubmit={(event) => void inviteMember('/api/partner/memberships', event)} className="mt-4 grid gap-2 sm:grid-cols-[1fr_180px_auto]"><input type="email" name="email" required placeholder="colleague@agency.com" className="rounded-lg border border-slate-300 px-3 py-2 text-sm" /><select name="role" className="rounded-lg border border-slate-300 px-3 py-2 text-sm"><option value="sales">Sales</option><option value="reservations">Reservations</option><option value="auditor">Auditor</option></select><button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">Invite member</button></ValidatedForm><p className="mt-2 text-xs text-slate-500">Invitations are recorded as pending. Email delivery is not connected; invitees must sign in with the exact invited, verified email and accept on the verified partner domain.</p></section>
          <section className="rounded-xl border border-slate-200 bg-white p-5"><h2 className="font-semibold">Commercial terms</h2>{payload.commissionTerms ? <p className="mt-2 text-sm text-slate-700">{payload.commissionTerms.partnerSharePct}% partner / {payload.commissionTerms.platformSharePct}% platform, calculated on booking profit margin. Contract: {payload.commissionTerms.contractReference}</p> : <p className="mt-2 text-sm text-amber-800">No active commission terms are available.</p>}</section>
        </>
      )}
    </div>
  );
}
