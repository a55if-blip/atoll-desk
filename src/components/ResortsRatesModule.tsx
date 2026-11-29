import React, { useEffect, useMemo, useState } from 'react';
import {
  Plus,
  Calculator,
  ShieldAlert,
  CheckCircle2,
  X,
  Search,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  ArrowUpRight,
  Building2,
  Images,
  MapPin,
} from 'lucide-react';
import {
  CatalogCounts,
  CatalogProperty,
  MealPlan,
  Property,
  PropertyKind,
  PropertyMediaItem,
  RateRecord,
  SourceTier,
} from '../types/atoll';
import {
  ACTIVE_TAX_RULE_VERSION,
  RATE_TTL_DAYS,
  calculateMaldivesStayQuote,
  daysBetween,
  formatSourceTier,
  formatUsd,
  getTodayIsoDate,
} from '../engine/atollEngine';
import { PropertyGalleryPanel } from './PropertyGalleryPanel';

interface ResortsRatesModuleProps {
  properties: Property[];
  rates: RateRecord[];
  catalogProperties: CatalogProperty[];
  catalogCounts: CatalogCounts;
  catalogLoading: boolean;
  catalogError: string | null;
  propertyMedia: PropertyMediaItem[];
  onMediaChanged: () => Promise<void>;
  onOpenImageStudio: (propertyKey: string, propertyName: string, sourceImage?: PropertyMediaItem) => void;
  onAnimateInVideoStudio: (propertyKey: string, propertyName: string, sourceImage: PropertyMediaItem) => void;
  onLocatePropertyOnMap: (query: string) => void;
  onIngestRate: (candidate: Omit<RateRecord, 'id' | 'status' | 'blockReason'>) =>
    | Promise<{
        status: RateRecord['status'];
        message: string;
      }>
    | {
        status: RateRecord['status'];
        message: string;
      };
  onInterfaceCatalogProperty: (
    cp: CatalogProperty,
    action: 'rates' | 'ads' | 'enquiry'
  ) => Property;
}

const PAGE_SIZE = 25;

function kindLabel(kind: PropertyKind): string {
  if (kind === 'resort') return 'Resort';
  if (kind === 'hotel') return 'Hotel';
  return 'Guesthouse';
}

export function ResortsRatesModule({
  properties,
  rates,
  catalogProperties,
  catalogCounts,
  catalogLoading,
  catalogError,
  propertyMedia,
  onMediaChanged,
  onOpenImageStudio,
  onAnimateInVideoStudio,
  onLocatePropertyOnMap,
  onIngestRate,
  onInterfaceCatalogProperty,
}: ResortsRatesModuleProps) {
  const [viewMode, setViewMode] = useState<'register' | 'commercial'>('register');
  const [galleryModalProp, setGalleryModalProp] = useState<Property | null>(null);

  // Official Maldives Register Filters & Selection
  const [searchQuery, setSearchQuery] = useState('');
  const [registerKind, setRegisterKind] = useState<'all' | PropertyKind>('all');
  const [registerAtoll, setRegisterAtoll] = useState<string>('all');
  const [registerState, setRegisterState] = useState<'all' | 'Operating' | 'Not Operating'>('all');
  const [page, setPage] = useState(1);
  const [selectedCatalogId, setSelectedCatalogId] = useState<string | null>(null);

  // Commercial Rate Engine State
  const [kindFilter, setKindFilter] = useState<'all' | PropertyKind>('all');
  const [showIngestForm, setShowIngestForm] = useState(false);
  const [ingestFeedback, setIngestFeedback] = useState<{
    tone: 'ok' | 'blocked';
    text: string;
  } | null>(null);

  // Ingest Rate Form State
  const [formPropId, setFormPropId] = useState(properties[0].id);
  const selectedFormProp =
    properties.find((p) => p.id === formPropId) || properties[0];
  const [formRoomId, setFormRoomId] = useState(selectedFormProp.rooms[0].id);
  const [formSeason, setFormSeason] = useState('Festive Peak 2026/27');
  const [formRateUsd, setFormRateUsd] = useState('1550');
  const [formTier, setFormTier] = useState<SourceTier>('supplier_contract');
  const [formUrl, setFormUrl] = useState('https://rates.maldives-dmc.mv/contract-2026');
  const [formCollectedAt, setFormCollectedAt] = useState(() => getTodayIsoDate());
  const [formTaxVer, setFormTaxVer] = useState(ACTIVE_TAX_RULE_VERSION);

  // MV-TAX-2025-V1 Live Calculator State
  const [calcPropId, setCalcPropId] = useState(properties[0].id);
  const calcProp = properties.find((p) => p.id === calcPropId) || properties[0];
  const [calcRoomId, setCalcRoomId] = useState(calcProp.rooms[0].id);
  const calcRoom =
    calcProp.rooms.find((r) => r.id === calcRoomId) || calcProp.rooms[0];
  const [calcNights, setCalcNights] = useState(5);
  const [calcAdults, setCalcAdults] = useState(2);
  const [calcChildren, setCalcChildren] = useState(0);
  const [calcMealPlan, setCalcMealPlan] = useState<MealPlan>('HB');

  // Unique Atolls from loaded CSVs
  const atollOptions = useMemo(() => {
    const set = new Set<string>();
    for (const p of catalogProperties) {
      if (p.atoll) set.add(p.atoll);
    }
    return Array.from(set).sort((a, b) => a.localeCompare(b));
  }, [catalogProperties]);

  // Filtered official catalog
  const filteredCatalog = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return catalogProperties.filter((p) => {
      if (registerKind !== 'all' && p.kind !== registerKind) return false;
      if (registerAtoll !== 'all' && p.atoll !== registerAtoll) return false;
      if (registerState !== 'all' && p.state !== registerState) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.island.toLowerCase().includes(q) ||
        p.atoll.toLowerCase().includes(q) ||
        p.operator.toLowerCase().includes(q) ||
        (p.management && p.management.toLowerCase().includes(q)) ||
        p.email.toLowerCase().includes(q) ||
        (p.resortEmail && p.resortEmail.toLowerCase().includes(q))
      );
    });
  }, [catalogProperties, searchQuery, registerKind, registerAtoll, registerState]);

  const totalPages = Math.max(1, Math.ceil(filteredCatalog.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages);
  const paginatedCatalog = useMemo(() => {
    const start = (safePage - 1) * PAGE_SIZE;
    return filteredCatalog.slice(start, start + PAGE_SIZE);
  }, [filteredCatalog, safePage]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery, registerKind, registerAtoll, registerState]);

  const selectedCatalogProp = useMemo(() => {
    if (selectedCatalogId) {
      const found = catalogProperties.find((p) => p.id === selectedCatalogId);
      if (found) return found;
    }
    return paginatedCatalog[0] || catalogProperties[0] || null;
  }, [selectedCatalogId, catalogProperties, paginatedCatalog]);

  // Fast lookup of already interfaced properties by normalized name or id
  const interfacedNameSet = useMemo(() => {
    const s = new Set<string>();
    for (const p of properties) {
      s.add(p.name.trim().toLowerCase());
      s.add(p.id);
    }
    return s;
  }, [properties]);

  const activeVerifiedRate = useMemo(() => {
    const match = rates.find(
      (r) =>
        r.propertyId === calcProp.id &&
        r.roomCategoryId === calcRoom.id &&
        r.status === 'VERIFIED'
    );
    return match || null;
  }, [rates, calcProp.id, calcRoom.id]);

  const quoteBreakdown = useMemo(() => {
    if (!activeVerifiedRate || !activeVerifiedRate.rateUsd) return null;
    return calculateMaldivesStayQuote({
      property: calcProp,
      nightlyBaseUsd: activeVerifiedRate.rateUsd,
      mealPlan: calcMealPlan,
      mealSupplementPerPaxNightUsd: calcRoom.mealPlanRatesUsd[calcMealPlan],
      nights: calcNights,
      adults: calcAdults,
      children: calcChildren,
    });
  }, [
    activeVerifiedRate,
    calcProp,
    calcRoom,
    calcMealPlan,
    calcNights,
    calcAdults,
    calcChildren,
  ]);

  const filteredProperties = properties.filter((p) =>
    kindFilter === 'all' ? true : p.kind === kindFilter
  );

  const handlePropChangeInForm = (newPropId: string) => {
    setFormPropId(newPropId);
    const p = properties.find((x) => x.id === newPropId);
    if (p && p.rooms[0]) setFormRoomId(p.rooms[0].id);
  };

  const handleCalcPropChange = (newPropId: string) => {
    setCalcPropId(newPropId);
    const p = properties.find((x) => x.id === newPropId);
    if (p && p.rooms[0]) setCalcRoomId(p.rooms[0].id);
  };

  const handlePromoteToRateEngine = (cp: CatalogProperty) => {
    const commercial = onInterfaceCatalogProperty(cp, 'rates');
    setFormPropId(commercial.id);
    if (commercial.rooms[0]) {
      setFormRoomId(commercial.rooms[0].id);
      setCalcRoomId(commercial.rooms[0].id);
    }
    setCalcPropId(commercial.id);
    if (cp.website && cp.website.startsWith('http')) {
      setFormUrl(cp.website);
    } else {
      setFormUrl(
        `https://contracts.reservationsandsales.com/${cp.id}`
      );
    }
    setFormRateUsd(cp.kind === 'guesthouse' ? '145' : cp.kind === 'hotel' ? '320' : '1150');
    setViewMode('commercial');
    setShowIngestForm(true);
    setIngestFeedback(null);
  };

  const handleSubmitRate = async (e: React.FormEvent) => {
    e.preventDefault();
    const numeric = parseFloat(formRateUsd);
    try {
      const result = await onIngestRate({
        propertyId: formPropId,
        roomCategoryId: formRoomId,
        seasonLabel: formSeason,
        validFrom: '2026-12-01',
        validTo: '2027-01-31',
        rateUsd: Number.isNaN(numeric) ? null : numeric,
        sourceTier: formTier,
        sourceUrl: formUrl,
        collectedAt: formCollectedAt,
        taxRuleVersion: formTaxVer,
      });
      setIngestFeedback({
        tone: result.status === 'VERIFIED' ? 'ok' : 'blocked',
        text: result.message,
      });
    } catch (err) {
      setIngestFeedback({
        tone: 'blocked',
        text: err instanceof Error ? err.message : 'Unable to ingest rate triplet.',
      });
    }
  };

  return (
    <div className="space-y-6">
      {/* Top Mode Switcher */}
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
          <button
            type="button"
            onClick={() => setViewMode('register')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'register'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Official Maldives Register ({catalogCounts.totalProperties.toLocaleString()})
          </button>
          <button
            type="button"
            onClick={() => setViewMode('commercial')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
              viewMode === 'commercial'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            Commercial Rate Engine & Tax ({properties.length} Active)
          </button>
        </div>

        {viewMode === 'commercial' && (
          <button
            type="button"
            onClick={() => setShowIngestForm((v) => !v)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4" />
            <span>Ingest Rate Row</span>
          </button>
        )}
      </div>

      {/* MODE 1: OFFICIAL MALDIVES PROPERTY REGISTER (1,044 PROPERTIES) */}
      {viewMode === 'register' && (
        <div className="space-y-6">
          {/* 4-Column Inventory KPI Strip */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Official Resorts</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {catalogCounts.resorts.toLocaleString()}
              </p>
              <p className="text-xs text-slate-500">
                Green Tax $12/pax/night · MV-TAX-2025-V1
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Licensed Hotels</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {catalogCounts.hotels.toLocaleString()}
              </p>
              <p className="text-xs text-slate-500">
                Green Tax $12/pax/night · City & Island
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Licensed Guesthouses</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {catalogCounts.guesthouses.toLocaleString()}
              </p>
              <p className="text-xs text-slate-500">
                Green Tax $6/pax/night · Local Islands
              </p>
            </div>
            <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-1">
              <p className="text-xs font-medium text-slate-500">Total Maldives Capacity</p>
              <p className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                {catalogCounts.totalRooms.toLocaleString()}{' '}
                <span className="text-sm font-normal text-slate-500">rooms</span>
              </p>
              <p className="text-xs text-slate-500 font-mono tabular-nums">
                {catalogCounts.totalBeds.toLocaleString()} beds · {catalogCounts.operatingCount.toLocaleString()} operating
              </p>
            </div>
          </section>

          {catalogError && (
            <div className="p-4 rounded-xl bg-red-50 border border-red-200 text-xs text-red-900">
              {catalogError}
            </div>
          )}

          {/* Filter Bar */}
          <section className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center gap-3">
            <div className="relative flex-1 min-w-[240px]">
              <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Search 1,044 properties by name, island, atoll, operator, or email..."
                aria-label="Search Maldives property register"
                className="w-full h-10 pl-9 pr-3 rounded-lg border border-slate-300 text-sm text-slate-900 placeholder:text-slate-400"
              />
            </div>

            <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
              {(
                [
                  ['all', 'All'],
                  ['resort', 'Resorts'],
                  ['hotel', 'Hotels'],
                  ['guesthouse', 'Guesthouses'],
                ] as const
              ).map(([k, label]) => (
                <button
                  key={k}
                  type="button"
                  onClick={() => setRegisterKind(k)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                    registerKind === k
                      ? 'bg-white text-slate-900 shadow-xs'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              value={registerAtoll}
              onChange={(e) => setRegisterAtoll(e.target.value)}
              aria-label="Filter by Atoll"
              className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="all">All Atolls ({atollOptions.length})</option>
              {atollOptions.map((atoll) => (
                <option key={atoll} value={atoll}>
                  {atoll} Atoll
                </option>
              ))}
            </select>

            <select
              value={registerState}
              onChange={(e) =>
                setRegisterState(e.target.value as 'all' | 'Operating' | 'Not Operating')
              }
              aria-label="Filter by Operating State"
              className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-xs text-slate-800"
            >
              <option value="all">All States</option>
              <option value="Operating">Operating</option>
              <option value="Not Operating">Not Operating</option>
            </select>
          </section>

          {/* Split Catalog Table + Property Interface Inspector */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="px-5 py-4 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Maldives Ministry of Tourism Property Directory
                  </h2>
                  <p className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                    Showing {filteredCatalog.length.toLocaleString()} matching properties · Page {safePage} of {totalPages}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={safePage <= 1}
                    onClick={() => setPage((p) => Math.max(1, p - 1))}
                    className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    aria-label="Previous page"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <span className="text-xs font-mono tabular-nums text-slate-600 px-1">
                    {safePage} / {totalPages}
                  </span>
                  <button
                    type="button"
                    disabled={safePage >= totalPages}
                    onClick={() => setPage((p) => Math.min(totalPages, p + 1))}
                    className="p-1.5 rounded-lg border border-slate-300 text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                    aria-label="Next page"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {catalogLoading ? (
                <div className="p-8 space-y-3">
                  <div className="h-4 w-56 bg-slate-100 rounded animate-pulse" />
                  <div className="h-4 w-full bg-slate-100 rounded animate-pulse" />
                  <div className="h-4 w-5/6 bg-slate-100 rounded animate-pulse" />
                </div>
              ) : paginatedCatalog.length === 0 ? (
                <div className="p-10 text-center space-y-2">
                  <p className="text-sm font-medium text-slate-900">
                    No properties match the active filters
                  </p>
                  <p className="text-xs text-slate-500">
                    Clear your search text or reset Atoll / Category filters to view all{' '}
                    {catalogCounts.totalProperties.toLocaleString()} properties.
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                        <th className="py-3 px-5">Property & Category</th>
                        <th className="py-3 px-3">Atoll & Island</th>
                        <th className="py-3 px-3 text-right">Rooms / Beds</th>
                        <th className="py-3 px-3">Operator & Contact</th>
                        <th className="py-3 px-5 text-right">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100 text-sm">
                      {paginatedCatalog.map((cp) => {
                        const isSelected = selectedCatalogProp?.id === cp.id;
                        const isInterfaced =
                          interfacedNameSet.has(cp.name.trim().toLowerCase()) ||
                          interfacedNameSet.has(`prop-${cp.id}`);
                        return (
                          <tr
                            key={cp.id}
                            onClick={() => setSelectedCatalogId(cp.id)}
                            className={`cursor-pointer transition-colors ${
                              isSelected ? 'bg-teal-50/70' : 'hover:bg-slate-50/80'
                            }`}
                          >
                            <td className="py-3 px-5 align-top">
                              <p className="font-medium text-slate-900">{cp.name}</p>
                              <p className="text-xs text-slate-500 mt-0.5">
                                {kindLabel(cp.kind)} · #{cp.index}
                                {isInterfaced && (
                                  <span className="text-teal-800 font-medium">
                                    {' '}
                                    · Interfaced
                                  </span>
                                )}
                              </p>
                            </td>
                            <td className="py-3 px-3 align-top">
                              <p className="text-xs font-medium text-slate-800">{cp.atoll}</p>
                              <p className="text-xs text-slate-500">{cp.island}</p>
                            </td>
                            <td className="py-3 px-3 text-right font-mono tabular-nums text-xs align-top whitespace-nowrap">
                              <span className="font-semibold text-slate-900">{cp.rooms}</span>
                              <span className="text-slate-400"> / {cp.beds}</span>
                            </td>
                            <td className="py-3 px-3 align-top max-w-[230px]">
                              <p className="text-xs text-slate-800 truncate">{cp.operator}</p>
                              <p className="font-mono text-[11px] text-slate-500 truncate mt-0.5">
                                {cp.resortEmail || cp.email || cp.resortPhone || cp.phone || '—'}
                              </p>
                            </td>
                            <td className="py-3 px-5 text-right align-top whitespace-nowrap">
                              <span
                                className={`text-xs font-medium ${
                                  cp.state === 'Operating'
                                    ? 'text-emerald-700'
                                    : 'text-amber-700'
                                }`}
                              >
                                {cp.state}
                              </span>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>

            {/* Right-Hand Property Interface Inspector */}
            <aside className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5 xl:sticky xl:top-24">
              {selectedCatalogProp ? (
                <>
                  <div className="space-y-1.5 border-b border-slate-200 pb-4">
                    <div className="flex items-center justify-between gap-2 text-xs">
                      <span className="font-mono text-teal-800 font-medium">
                        {kindLabel(selectedCatalogProp.kind).toUpperCase()} · #
                        {selectedCatalogProp.index}
                      </span>
                      <span
                        className={
                          selectedCatalogProp.state === 'Operating'
                            ? 'text-emerald-700 font-medium'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {selectedCatalogProp.state}
                      </span>
                    </div>
                    <h3 className="text-lg font-semibold text-slate-900">
                      {selectedCatalogProp.name}
                    </h3>
                    <p className="text-xs text-slate-500">
                      {selectedCatalogProp.atoll} Atoll · {selectedCatalogProp.island}
                      {selectedCatalogProp.district ? ` (${selectedCatalogProp.district})` : ''}
                    </p>
                  </div>

                  {/* Capacity & Tax Summary */}
                  <div className="grid grid-cols-3 gap-3 text-xs border-b border-slate-100 pb-4">
                    <div>
                      <p className="text-slate-500">Rooms</p>
                      <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
                        {selectedCatalogProp.rooms}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Beds</p>
                      <p className="font-mono tabular-nums text-base font-semibold text-slate-900 mt-0.5">
                        {selectedCatalogProp.beds}
                      </p>
                    </div>
                    <div>
                      <p className="text-slate-500">Green Tax</p>
                      <p className="font-mono tabular-nums text-base font-semibold text-teal-900 mt-0.5">
                        ${selectedCatalogProp.kind === 'guesthouse' ? 6 : 12}/n
                      </p>
                    </div>
                  </div>

                  {/* Contact & Governance Metadata */}
                  <dl className="space-y-2.5 text-xs">
                    {selectedCatalogProp.address && (
                      <div>
                        <dt className="text-slate-500">Registered Address</dt>
                        <dd className="text-slate-800 mt-0.5">{selectedCatalogProp.address}</dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-slate-500">Operator</dt>
                      <dd className="text-slate-900 font-medium mt-0.5">
                        {selectedCatalogProp.operator}
                      </dd>
                    </div>
                    {selectedCatalogProp.management && (
                      <div>
                        <dt className="text-slate-500">Management Group</dt>
                        <dd className="text-slate-800 mt-0.5">
                          {selectedCatalogProp.management}
                        </dd>
                      </div>
                    )}
                    <div>
                      <dt className="text-slate-500">Owner / Lessee</dt>
                      <dd className="text-slate-800 mt-0.5">{selectedCatalogProp.ownerLessee}</dd>
                    </div>
                    <div className="grid grid-cols-2 gap-3 pt-1">
                      <div>
                        <dt className="text-slate-500">Office Phone</dt>
                        <dd className="font-mono text-slate-800 mt-0.5">
                          {selectedCatalogProp.phone || '—'}
                        </dd>
                      </div>
                      <div>
                        <dt className="text-slate-500">Resort Phone</dt>
                        <dd className="font-mono text-slate-800 mt-0.5">
                          {selectedCatalogProp.resortPhone || '—'}
                        </dd>
                      </div>
                    </div>
                    <div>
                      <dt className="text-slate-500">Email</dt>
                      <dd className="font-mono text-slate-800 break-all mt-0.5">
                        {selectedCatalogProp.resortEmail || selectedCatalogProp.email || '—'}
                      </dd>
                    </div>
                    {selectedCatalogProp.website && (
                      <div>
                        <dt className="text-slate-500">Website</dt>
                        <dd className="mt-0.5">
                          <a
                            href={
                              selectedCatalogProp.website.startsWith('http')
                                ? selectedCatalogProp.website
                                : `https://${selectedCatalogProp.website}`
                            }
                            target="_blank"
                            rel="noreferrer"
                            className="inline-flex items-center gap-1 font-mono text-teal-800 hover:underline break-all"
                          >
                            <span>{selectedCatalogProp.website}</span>
                            <ExternalLink className="w-3 h-3 shrink-0" />
                          </a>
                        </dd>
                      </div>
                    )}
                  </dl>

                  {/* Per-Property Photo Gallery & Ingestion (Official Register Property) */}
                  <div className="pt-4 border-t border-slate-200">
                    <PropertyGalleryPanel
                      propertyKey={selectedCatalogProp.id}
                      propertyName={selectedCatalogProp.name}
                      mediaItems={propertyMedia}
                      compact
                      onMediaChanged={onMediaChanged}
                      onOpenImageStudio={onOpenImageStudio}
                      onAnimateInVideoStudio={onAnimateInVideoStudio}
                    />
                  </div>

                  {/* Interface Actions */}
                  <div className="pt-4 border-t border-slate-200 space-y-2.5">
                    <p className="text-xs font-medium text-slate-700">
                      Interface Property into Atoll Desk
                    </p>
                    <button
                      type="button"
                      onClick={() => handlePromoteToRateEngine(selectedCatalogProp)}
                      className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors"
                    >
                      <Building2 className="w-3.5 h-3.5" />
                      <span>Interface to Rate & Tax Engine</span>
                    </button>
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() =>
                          onInterfaceCatalogProperty(selectedCatalogProp, 'ads')
                        }
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                      >
                        <span>Ads</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onInterfaceCatalogProperty(selectedCatalogProp, 'enquiry')
                        }
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                      >
                        <span>Enquiry</span>
                        <ArrowUpRight className="w-3 h-3" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onLocatePropertyOnMap(
                            `${selectedCatalogProp.name} ${selectedCatalogProp.atoll} Maldives`
                          )
                        }
                        className="inline-flex items-center justify-center gap-1 px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                      >
                        <MapPin className="w-3 h-3 text-teal-800" />
                        <span>Map</span>
                      </button>
                    </div>
                  </div>
                </>
              ) : (
                <p className="text-xs text-slate-500">
                  Select a property from the directory to inspect details and interface it with Atoll Desk.
                </p>
              )}
            </aside>
          </div>
        </div>
      )}

      {/* MODE 2: COMMERCIAL RATE ENGINE & TAX CALCULATOR */}
      {viewMode === 'commercial' && (
        <div className="space-y-8">
          {/* Portfolio Header & Filter */}
          <section className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div>
                <h2 className="text-lg font-semibold text-slate-900">
                  Active Commercial Properties
                </h2>
                <p className="text-xs text-slate-500">
                  Contracted and interfaced properties connected to Rate Triplets, MV-TAX-2025-V1, and Reservations
                </p>
              </div>
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg">
                {(
                  [
                    ['all', 'All Active'],
                    ['resort', 'Resorts'],
                    ['hotel', 'Hotels'],
                    ['guesthouse', 'Guesthouses'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setKindFilter(key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                      kindFilter === key
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {/* Property Grid */}
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-5">
              {filteredProperties.map((prop) => {
                const propVerified = rates.filter(
                  (r) => r.propertyId === prop.id && r.status === 'VERIFIED'
                ).length;
                const propGallery = propertyMedia.filter((m) => m.propertyKey === prop.id);
                const customHero =
                  propGallery.find((m) => m.isHero) || propGallery[0] || null;
                const displayImageUrl = customHero ? customHero.imageUrl : prop.imageUrl;

                return (
                  <article
                    key={prop.id}
                    className="bg-white border border-slate-200 rounded-xl overflow-hidden flex flex-col"
                  >
                    <div className="aspect-[4/3] bg-slate-100 relative overflow-hidden">
                      <img
                        src={displayImageUrl}
                        alt={prop.imageAlt}
                        referrerPolicy="no-referrer"
                        className="w-full h-full object-cover"
                      />
                    </div>
                    <div className="p-5 flex-1 flex flex-col justify-between gap-4">
                      <div className="space-y-1.5">
                        <p className="text-xs text-slate-500">
                          {prop.atoll} · {kindLabel(prop.kind)}
                          {propGallery.length > 0 && (
                            <span className="font-mono text-teal-800">
                              {' '}
                              · {propGallery.length} {propGallery.length === 1 ? 'photo' : 'photos'}
                            </span>
                          )}
                        </p>
                        <h3 className="text-base font-semibold text-slate-900">{prop.name}</h3>
                        <p className="text-xs text-slate-600 truncate">{prop.supplierName}</p>
                      </div>

                      <div className="space-y-3">
                        <div className="pt-3 border-t border-slate-100 space-y-1 text-xs text-slate-600">
                          <div className="flex justify-between">
                            <span>Transfer ({prop.transferType})</span>
                            <span className="font-mono tabular-nums text-slate-900">
                              {formatUsd(prop.transferReturnAdultUsd)} / adt
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span>Green Tax / Commission</span>
                            <span className="font-mono tabular-nums text-slate-900">
                              ${prop.greenTaxPerPaxNightUsd} · {prop.defaultCommissionPct}%
                            </span>
                          </div>
                          <div className="flex justify-between">
                            <span>Verified Tariffs</span>
                            <span
                              className={`font-mono tabular-nums font-medium ${
                                propVerified > 0 ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {propVerified} active
                            </span>
                          </div>
                        </div>

                        <div className="grid grid-cols-2 gap-2 pt-2 border-t border-slate-100">
                          <button
                            type="button"
                            onClick={() => setGalleryModalProp(prop)}
                            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                          >
                            <Images className="w-3.5 h-3.5 text-teal-800" />
                            <span>Gallery</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              onLocatePropertyOnMap(`${prop.name} ${prop.atoll} Maldives`)
                            }
                            className="inline-flex items-center justify-center gap-1.5 px-2.5 py-2 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-800 hover:bg-slate-50 transition-colors"
                          >
                            <MapPin className="w-3.5 h-3.5 text-teal-800" />
                            <span>Map</span>
                          </button>
                        </div>
                      </div>
                    </div>
                  </article>
                );
              })}
            </div>

            {/* Active Property Gallery Modal */}
            {galleryModalProp && (
              <div
                className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
                onClick={() => setGalleryModalProp(null)}
              >
                <div
                  className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[88vh] overflow-y-auto p-6 space-y-4"
                  onClick={(e) => e.stopPropagation()}
                >
                  <div className="flex items-start justify-between gap-3 border-b border-slate-200 pb-3">
                    <div>
                      <p className="text-xs text-teal-800 font-medium">
                        {galleryModalProp.atoll} · {kindLabel(galleryModalProp.kind)}
                      </p>
                      <h3 className="text-base font-semibold text-slate-900">
                        {galleryModalProp.name} — Photo Gallery
                      </h3>
                    </div>
                    <button
                      type="button"
                      onClick={() => setGalleryModalProp(null)}
                      className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100"
                      aria-label="Close gallery modal"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>
                  <PropertyGalleryPanel
                    propertyKey={galleryModalProp.id}
                    propertyName={galleryModalProp.name}
                    fallbackHeroUrl={galleryModalProp.imageUrl}
                    mediaItems={propertyMedia}
                    onMediaChanged={onMediaChanged}
                    onOpenImageStudio={(k, n, img) => {
                      setGalleryModalProp(null);
                      onOpenImageStudio(k, n, img);
                    }}
                    onAnimateInVideoStudio={(k, n, img) => {
                      setGalleryModalProp(null);
                      onAnimateInVideoStudio(k, n, img);
                    }}
                  />
                </div>
              </div>
            )}
          </section>

          {/* Interactive Rate Triplet Ingestion Drawer */}
          {showIngestForm && (
            <section className="bg-white border border-slate-300 rounded-xl p-6 space-y-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Verified Rate Triplet Ingestor (PR #17 & #21 Guard)
                  </h3>
                  <p className="text-xs text-slate-500 mt-0.5">
                    Tests source-tier isolation (Supplier Contract cannot be overwritten by Public BAR), 14-day TTL, and MV-TAX-2025-V1 compliance.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowIngestForm(false)}
                  className="p-1.5 text-slate-400 hover:text-slate-700 rounded-md"
                  aria-label="Close ingest form"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <form onSubmit={handleSubmitRate} className="grid grid-cols-1 md:grid-cols-4 gap-4">
                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">Property</span>
                  <select
                    value={formPropId}
                    onChange={(e) => handlePropChangeInForm(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">Room Category</span>
                  <select
                    value={formRoomId}
                    onChange={(e) => setFormRoomId(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    {selectedFormProp.rooms.map((r) => (
                      <option key={r.id} value={r.id}>
                        {r.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">Source Tier</span>
                  <select
                    value={formTier}
                    onChange={(e) => setFormTier(e.target.value as SourceTier)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    <option value="supplier_contract">Supplier Contract (Tier 4)</option>
                    <option value="authorized_partner">Authorized Partner (Tier 3)</option>
                    <option value="public_bar">Public BAR (Tier 2)</option>
                    <option value="ota_scrape">OTA Public Feed (Tier 1)</option>
                  </select>
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">Nightly Base Rate (USD)</span>
                  <input
                    type="number"
                    step="0.01"
                    value={formRateUsd}
                    onChange={(e) => setFormRateUsd(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono tabular-nums text-slate-900"
                  />
                </label>

                <label className="space-y-1 text-xs md:col-span-2">
                  <span className="font-medium text-slate-700">Provenance Source URL</span>
                  <input
                    type="text"
                    value={formUrl}
                    onChange={(e) => setFormUrl(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">Collected Date (TTL 14d)</span>
                  <input
                    type="date"
                    value={formCollectedAt}
                    onChange={(e) => setFormCollectedAt(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900"
                  />
                </label>

                <label className="space-y-1 text-xs">
                  <span className="font-medium text-slate-700">Tax Rule Version</span>
                  <input
                    type="text"
                    value={formTaxVer}
                    onChange={(e) => setFormTaxVer(e.target.value)}
                    className="w-full h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm font-mono text-slate-900"
                  />
                </label>

                <div className="md:col-span-4 flex flex-wrap items-center justify-between gap-3 pt-2">
                  <input
                    type="text"
                    value={formSeason}
                    onChange={(e) => setFormSeason(e.target.value)}
                    placeholder="Season label"
                    aria-label="Season label"
                    className="h-10 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900 w-72"
                  />
                  <div className="flex items-center gap-3">
                    <button
                      type="button"
                      onClick={() => {
                        setFormTier('public_bar');
                        setFormCollectedAt('2026-10-15');
                      }}
                      className="px-3 py-2 text-xs font-medium text-slate-600 hover:text-slate-900"
                    >
                      Load Stale Test Case
                    </button>
                    <button
                      type="submit"
                      className="px-4 py-2 rounded-lg bg-teal-900 text-white text-xs font-medium hover:bg-teal-800 transition-colors"
                    >
                      Validate & Ingest Rate
                    </button>
                  </div>
                </div>
              </form>

              {ingestFeedback && (
                <div
                  className={`p-3.5 rounded-lg border text-xs flex items-center gap-2 ${
                    ingestFeedback.tone === 'ok'
                      ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                      : 'bg-red-50/70 border-red-200 text-red-900'
                  }`}
                >
                  {ingestFeedback.tone === 'ok' ? (
                    <CheckCircle2 className="w-4 h-4 shrink-0 text-emerald-700" />
                  ) : (
                    <ShieldAlert className="w-4 h-4 shrink-0 text-red-700" />
                  )}
                  <span>{ingestFeedback.text}</span>
                </div>
              )}
            </section>
          )}

          {/* Two-column Verified Rate Registry & Live Tax Calculator */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-6 items-start">
            <section className="xl:col-span-8 bg-white border border-slate-200 rounded-xl">
              <div className="p-6 border-b border-slate-200">
                <h2 className="text-base font-semibold text-slate-900">
                  Verified Rate Triplet Ledger
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  Enforcing RATE_TTL_DAYS = {RATE_TTL_DAYS}, {ACTIVE_TAX_RULE_VERSION}, and supplier-contract source isolation
                </p>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 text-xs font-medium text-slate-500">
                      <th className="py-3 px-5">Property & Room</th>
                      <th className="py-3 px-3">Source Tier & Provenance</th>
                      <th className="py-3 px-3 text-right">Base USD</th>
                      <th className="py-3 px-3">Age</th>
                      <th className="py-3 px-5">Verification</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-sm">
                    {rates.map((r) => {
                      const prop = properties.find((p) => p.id === r.propertyId);
                      const room = prop?.rooms.find((rm) => rm.id === r.roomCategoryId);
                      const age = daysBetween(r.collectedAt, getTodayIsoDate());
                      return (
                        <tr key={r.id} className="hover:bg-slate-50/70">
                          <td className="py-3.5 px-5 align-top">
                            <p className="font-medium text-slate-900">{prop?.name}</p>
                            <p className="text-xs text-slate-600">{room?.name}</p>
                            <p className="font-mono text-[11px] text-slate-400 mt-0.5">
                              {r.id} · {r.validFrom} to {r.validTo}
                            </p>
                          </td>
                          <td className="py-3.5 px-3 align-top">
                            <p className="text-xs font-medium text-slate-800">
                              {formatSourceTier(r.sourceTier)}
                            </p>
                            <p className="font-mono text-[11px] text-slate-500 truncate max-w-[240px]">
                              {r.sourceUrl}
                            </p>
                            {r.offerNote && (
                              <p className="text-xs text-teal-800 mt-0.5">{r.offerNote}</p>
                            )}
                          </td>
                          <td className="py-3.5 px-3 text-right font-mono tabular-nums font-semibold text-slate-900 align-top whitespace-nowrap">
                            {r.rateUsd !== null ? formatUsd(r.rateUsd) : '—'}
                          </td>
                          <td className="py-3.5 px-3 font-mono tabular-nums text-xs align-top whitespace-nowrap">
                            <span
                              className={
                                age > RATE_TTL_DAYS
                                  ? 'text-red-700 font-semibold'
                                  : 'text-slate-600'
                              }
                            >
                              {age}d
                            </span>
                            <div className="text-[11px] text-slate-400">{r.collectedAt}</div>
                          </td>
                          <td className="py-3.5 px-5 align-top">
                            <p
                              className={`font-mono text-xs font-semibold ${
                                r.status === 'VERIFIED' ? 'text-emerald-700' : 'text-red-700'
                              }`}
                            >
                              {r.status}
                            </p>
                            {r.blockReason && (
                              <p className="text-xs text-red-700/90 mt-0.5 max-w-[220px]">
                                {r.blockReason}
                              </p>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </section>

            {/* Live MV-TAX-2025-V1 Quote Calculator */}
            <section className="xl:col-span-4 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
              <div className="flex items-center gap-2">
                <Calculator className="w-4 h-4 text-teal-800" />
                <div>
                  <h2 className="text-base font-semibold text-slate-900">
                    Tax-Inclusive Rate Calculator
                  </h2>
                  <p className="text-xs text-slate-500 font-mono">
                    {ACTIVE_TAX_RULE_VERSION}
                  </p>
                </div>
              </div>

              <div className="space-y-3 text-xs">
                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Property</span>
                  <select
                    value={calcPropId}
                    onChange={(e) => handleCalcPropChange(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    {properties.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="font-medium text-slate-700">Room Category</span>
                  <select
                    value={calcRoomId}
                    onChange={(e) => setCalcRoomId(e.target.value)}
                    className="w-full h-9 px-3 rounded-lg border border-slate-300 bg-white text-sm text-slate-900"
                  >
                    {calcProp.rooms.map((rm) => (
                      <option key={rm.id} value={rm.id}>
                        {rm.name}
                      </option>
                    ))}
                  </select>
                </label>

                <div className="grid grid-cols-3 gap-2">
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Nights</span>
                    <input
                      type="number"
                      min={1}
                      max={30}
                      value={calcNights}
                      onChange={(e) => setCalcNights(Math.max(1, Number(e.target.value)))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Adults</span>
                    <input
                      type="number"
                      min={1}
                      max={6}
                      value={calcAdults}
                      onChange={(e) => setCalcAdults(Math.max(1, Number(e.target.value)))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums text-sm"
                    />
                  </label>
                  <label className="space-y-1">
                    <span className="font-medium text-slate-700">Children</span>
                    <input
                      type="number"
                      min={0}
                      max={4}
                      value={calcChildren}
                      onChange={(e) => setCalcChildren(Math.max(0, Number(e.target.value)))}
                      className="w-full h-9 px-2.5 rounded-lg border border-slate-300 font-mono tabular-nums text-sm"
                    />
                  </label>
                </div>

                <div className="space-y-1">
                  <span className="font-medium text-slate-700 block">Meal Plan</span>
                  <div className="grid grid-cols-4 gap-1 p-1 bg-slate-100 rounded-lg">
                    {(['BB', 'HB', 'FB', 'AI'] as MealPlan[]).map((mp) => (
                      <button
                        key={mp}
                        type="button"
                        onClick={() => setCalcMealPlan(mp)}
                        className={`py-1.5 rounded-md text-xs font-medium transition-colors ${
                          calcMealPlan === mp
                            ? 'bg-white text-slate-900 shadow-xs'
                            : 'text-slate-600 hover:text-slate-900'
                        }`}
                      >
                        {mp}
                      </button>
                    ))}
                  </div>
                </div>
              </div>

              {quoteBreakdown ? (
                <div className="pt-4 border-t border-slate-200 space-y-2 text-xs">
                  <div className="flex justify-between text-slate-600">
                    <span>Accommodation ({calcNights} nights)</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatUsd(quoteBreakdown.baseRoomSubtotalUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Meal Plan ({calcMealPlan})</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatUsd(quoteBreakdown.mealPlanSubtotalUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Service Charge (10%)</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatUsd(quoteBreakdown.serviceChargeUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Maldives TGST (17%)</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatUsd(quoteBreakdown.tgstUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Green Tax (${calcProp.greenTaxPerPaxNightUsd}/pax/night)</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatUsd(quoteBreakdown.greenTaxUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between text-slate-600">
                    <span>Return {calcProp.transferType}</span>
                    <span className="font-mono tabular-nums text-slate-900">
                      {formatUsd(quoteBreakdown.transfersUsd)}
                    </span>
                  </div>

                  <div className="pt-3 mt-2 border-t border-slate-200 flex justify-between text-sm font-semibold text-slate-900">
                    <span>Guest Total (Tax-Inclusive)</span>
                    <span className="font-mono tabular-nums">
                      {formatUsd(quoteBreakdown.guestTotalUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-emerald-700 pt-1">
                    <span>Agency Commission ({calcProp.defaultCommissionPct}%)</span>
                    <span className="font-mono tabular-nums font-medium">
                      {formatUsd(quoteBreakdown.agencyCommissionUsd)}
                    </span>
                  </div>
                  <div className="flex justify-between text-xs text-slate-500">
                    <span>Net Supplier Payable</span>
                    <span className="font-mono tabular-nums">
                      {formatUsd(quoteBreakdown.supplierNetUsd)}
                    </span>
                  </div>
                </div>
              ) : (
                <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-900 space-y-1">
                  <p className="font-mono font-semibold">BLOCKED_UNVERIFIED_RATE</p>
                  <p>
                    No fresh verified rate triplet exists for {calcProp.name} — {calcRoom.name}.
                    Ingest a fresh supplier contract or authorized rate within 14 days to compute quotes.
                  </p>
                </div>
              )}
            </section>
          </div>
        </div>
      )}
    </div>
  );
}
