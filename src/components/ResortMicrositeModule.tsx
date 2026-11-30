import React, { useMemo, useState } from 'react';
import type { AvailabilityRecord, EnquiryRecord, Property, RateRecord } from '../types/atoll';

/**
 * Candidate resort-subdomain microsite shell.
 *
 * Structural pattern follows oneandonlyreethirah.reservationsandsales.com:
 * home / villas / dining / experiences / rates-and-offers (Check Rates) / contact.
 *
 * DATA HONESTY: this component reads only the state passed in. Rates and availability
 * are labelled as candidate workspace data and are NOT presented as verified live
 * inventory. A verified rate source must be wired and Gate C evidence produced before
 * this may be used for quotes or guest-facing rates.
 */

export type MicrositeTab =
  | 'home'
  | 'villas'
  | 'dining'
  | 'experiences'
  | 'rates'
  | 'contact';

export interface ResortMicrositeProps {
  property: Property | null;
  rates: RateRecord[];
  availability: AvailabilityRecord[];
  enquiries: EnquiryRecord[];
  subdomainUrl?: string;
}

const TABS: { id: MicrositeTab; label: string }[] = [
  { id: 'home', label: 'Overview' },
  { id: 'villas', label: 'Villas & Residences' },
  { id: 'dining', label: 'Dining' },
  { id: 'experiences', label: 'Experiences' },
  { id: 'rates', label: 'Rates & Offers' },
  { id: 'contact', label: 'Contact' },
];

export default function ResortMicrositeModule({
  property,
  rates,
  availability,
  enquiries,
  subdomainUrl,
}: ResortMicrositeProps) {
  const [tab, setTab] = useState<MicrositeTab>('home');

  const propertyRates = useMemo(
    () => (property ? rates.filter((r) => r.propertyId === property.id) : []),
    [property, rates]
  );
  const verifiedRates = propertyRates.filter((r) => r.status === 'VERIFIED');
  const blockedRates = propertyRates.filter((r) => r.status === 'BLOCKED_UNVERIFIED_RATE');
  const propertyAvailability = useMemo(
    () => (property ? availability.filter((a) => a.propertyId === property.id) : []),
    [property, availability]
  );

  return (
    <div className="space-y-6">
      <div className="rounded-xl border border-amber-300 bg-amber-50 p-4 text-sm text-amber-900">
        <p className="font-semibold">Candidate microsite template — not a live booking site.</p>
        <p className="mt-1">
          Rates and availability shown here come from candidate workspace state. They are not verified
          live inventory and must not be used for quotations or guest commitments. See
          docs/PROPERTY_PORTFOLIO_RECONCILIATION.md and docs/FINANCIAL_PROVENANCE_REPORT.md.
        </p>
      </div>

      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <p className="text-xs uppercase tracking-[0.2em] text-teal-800">
          Independent Reservations Agent — not the official resort website
        </p>
        <h1 className="mt-3 text-3xl font-semibold text-slate-900">
          {property?.name ?? 'Select a property'}
        </h1>
        <p className="mt-2 text-sm text-slate-600">
          {property?.atoll ?? '—'} · {property?.kind ?? '—'}
        </p>
        {subdomainUrl && (
          <p className="mt-1 text-xs font-mono text-slate-500">{subdomainUrl}</p>
        )}
        <div className="mt-4 flex flex-wrap gap-4 text-sm text-slate-700">
          <span>{property?.rooms?.length ?? 0} room categories</span>
          <span>{verifiedRates.length} verified rates</span>
          <span>{blockedRates.length} blocked rates</span>
        </div>
      </section>

      <nav className="flex flex-wrap gap-2 border-b border-slate-200">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            onClick={() => setTab(t.id)}
            className={`px-4 py-2 text-sm font-medium border-b-2 -mb-px ${
              tab === t.id
                ? 'border-teal-800 text-teal-900'
                : 'border-transparent text-slate-500 hover:text-slate-800'
            }`}
          >
            {t.label}
          </button>
        ))}
      </nav>

      {tab === 'rates' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-4">
          <h2 className="text-xl font-semibold text-slate-900">Check Rates &amp; Availability</h2>
          <p className="text-sm text-slate-600">
            Candidate rate and availability view. This is an enquiry-style flow: dates and party size
            are collected for a human-prepared quote. No confirmed live inventory is asserted.
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm border-collapse">
              <thead className="text-xs text-slate-500 border-b border-slate-200">
                <tr>
                  <th className="py-2 px-3">Category</th>
                  <th className="py-2 px-3">Season</th>
                  <th className="py-2 px-3">Rate</th>
                  <th className="py-2 px-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {propertyRates.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="py-4 px-3 text-slate-500">
                      No candidate rates available for this property.
                    </td>
                  </tr>
                ) : (
                  propertyRates.map((r) => (
                    <tr key={r.id}>
                      <td className="py-2 px-3">{r.roomCategoryId}</td>
                      <td className="py-2 px-3">{r.seasonLabel}</td>
                      <td className="py-2 px-3 font-mono">
                        {r.rateUsd == null ? '—' : `$${r.rateUsd.toFixed(2)}`}
                      </td>
                      <td className="py-2 px-3">{r.status}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          <p className="text-xs text-slate-500">
            {propertyAvailability.length} candidate availability records. Stop-sale rules must be
            revalidated against a verified source before quoting.
          </p>
          <p className="text-xs text-slate-500">
            {enquiries.length} enquiries in workspace state are draft-only; no outbound message is sent
            automatically.
          </p>
        </section>
      )}

      {tab === 'villas' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-xl font-semibold text-slate-900">Villas &amp; Residences</h2>
          <ul className="mt-3 list-disc pl-5 text-sm text-slate-700">
            {(property?.rooms ?? []).map((room) => (
              <li key={room.id}>{room.name}</li>
            ))}
            {(property?.rooms ?? []).length === 0 && <li>No candidate room data.</li>}
          </ul>
        </section>
      )}

      {(tab === 'dining' || tab === 'experiences' || tab === 'contact') && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-xl font-semibold text-slate-900">
            {TABS.find((t) => t.id === tab)?.label}
          </h2>
          <p className="mt-2 text-sm text-slate-600">
            Structural placeholder. Content approved by the resort must be added before this page is
            published. Contact and enquiry flows remain draft-only pending human approval.
          </p>
        </section>
      )}

      {tab === 'home' && (
        <section className="bg-white border border-slate-200 rounded-xl p-6">
          <h2 className="text-xl font-semibold text-slate-900">A Private Island in the Maldives</h2>
          <p className="mt-2 text-sm text-slate-600">
            Resort overview, villa and dining content follows the reference microsite structure. Rates
            and Offers is the dynamic tab wired to candidate workspace state; it is not live inventory.
          </p>
        </section>
      )}
    </div>
  );
}
