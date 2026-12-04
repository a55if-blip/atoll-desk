import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  Activity,
  ArrowDownRight,
  ArrowUpRight,
  BarChart3,
  BedDouble,
  Building2,
  CalendarDays,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  Download,
  ExternalLink,
  Filter,
  Globe2,
  Hotel,
  LoaderCircle,
  MapPin,
  RefreshCw,
  Search,
  ShieldCheck,
  Sparkles,
  Users,
} from "lucide-react";
import { MINISTRY_MARKET_SNAPSHOT } from "../data/ministryMarketSnapshot";

type Snapshot = typeof MINISTRY_MARKET_SNAPSHOT;
type FacilityType =
  | "resort"
  | "hotel"
  | "guesthouse"
  | "liveaboard"
  | "yacht_marina"
  | "bareboat"
  | "homestay"
  | "unknown";
interface MarketProperty {
  sourceId: string;
  name: string;
  facilityType: FacilityType;
  location: string;
  atoll: string;
  island: string;
  address: string | null;
  district: string | null;
  website: string | null;
  registrationNumber: string | null;
  beds: number | null;
  rooms: number | null;
  berths: number | null;
  operatingStatus: string;
  operator: string | null;
  sourceUrl: string;
  sourceCsvUrl: string | null;
  sourceName: string;
  firstSeenAt: string;
  lastSeenAt: string;
  reviewStatus: string;
}
interface Payload {
  generatedAt: string;
  registry: {
    source: string;
    sourceUrl: string;
    lastSyncedAt: string | null;
    totalProperties: number;
    totalBeds: number;
    totalRooms: number;
    atollCount: number;
    typeCounts: Record<string, number>;
    truncated: boolean;
  };
  market: Snapshot;
  properties: MarketProperty[];
  commercialPromotionPerformed: false;
  partnerEntitlementsChanged: false;
  individualPropertyOccupancyAvailable: false;
}
interface Props {
  getIdToken: (forceRefresh?: boolean) => Promise<string | null>;
}

const PAGE_SIZE = 40;
const TYPE_LABELS: Record<FacilityType, string> = {
  resort: "Resort",
  hotel: "Hotel",
  guesthouse: "Guesthouse",
  liveaboard: "Liveaboard",
  yacht_marina: "Yacht marina",
  bareboat: "Bareboat",
  homestay: "Homestay",
  unknown: "Other",
};
const fmt = (value: number) => new Intl.NumberFormat("en-US").format(value);
const pct = (value: number) => `${value > 0 ? "+" : ""}${value.toFixed(1)}%`;

function dateLabel(value: string | null | undefined): string {
  if (!value) return "Not synced yet";
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? value
    : new Intl.DateTimeFormat("en-MV", {
        dateStyle: "medium",
        timeZone: "Indian/Maldives",
      }).format(date);
}
function isOperating(status: string): boolean {
  return /^(yes|operating|operational|active)$/i.test(status.trim());
}
function statusLabel(status: string): string {
  if (isOperating(status)) return "Operating";
  if (/development|construction/i.test(status)) return "Under development";
  if (/no|closed|suspend/i.test(status)) return "Not operating";
  return status || "Unknown";
}
function statusClass(status: string): string {
  if (isOperating(status))
    return "border-emerald-200 bg-emerald-50 text-emerald-800";
  if (/development|construction/i.test(status))
    return "border-amber-200 bg-amber-50 text-amber-800";
  return "border-slate-200 bg-slate-100 text-slate-600";
}
function reviewLabel(status: string): string {
  if (status === "approved") return "Reviewed";
  if (status === "rejected") return "Rejected";
  return "Pending review";
}
function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  accent = "teal",
}: {
  label: string;
  value: string;
  detail: string;
  icon: React.ComponentType<{ className?: string }>;
  accent?: "teal" | "blue" | "amber" | "violet";
}) {
  const styles = {
    teal: "bg-teal-50 text-teal-800",
    blue: "bg-blue-50 text-blue-800",
    amber: "bg-amber-50 text-amber-800",
    violet: "bg-violet-50 text-violet-800",
  };
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-medium text-slate-500">{label}</p>
          <p className="mt-2 font-display text-2xl font-semibold tracking-tight text-slate-950">
            {value}
          </p>
          <p className="mt-1 text-xs text-slate-500">{detail}</p>
        </div>
        <span className={"rounded-xl p-2.5 " + styles[accent]}>
          <Icon className="h-5 w-5" />
        </span>
      </div>
    </div>
  );
}

export function MarketIntelligenceModule({ getIdToken }: Props) {
  const [payload, setPayload] = useState<Payload | null>(null);
  const [loading, setLoading] = useState(true);
  const [syncing, setSyncing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [atollFilter, setAtollFilter] = useState("all");
  const [statusFilter, setStatusFilter] = useState("all");
  const [page, setPage] = useState(0);
  const [selectedId, setSelectedId] = useState("");

  const api = useCallback(
    async (path: string, method = "GET") => {
      const token = await getIdToken();
      if (!token)
        throw new Error(
          "Your sign-in session has expired. Sign in again to continue.",
        );
      const response = await fetch(path, {
        method,
        cache: "no-store",
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/json",
        },
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 401)
        throw new Error("Your session has expired. Sign in again.");
      if (response.status === 403)
        throw new Error(
          "Market Intelligence is restricted to Atoll Desk platform administrators.",
        );
      if (!response.ok)
        throw new Error(
          data.error ||
            "Market intelligence request failed (" + response.status + ").",
        );
      return data;
    },
    [getIdToken],
  );

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const data = (await api("/api/platform/market-intelligence")) as Payload;
      if (!Array.isArray(data.properties) || !data.registry || !data.market)
        throw new Error(
          "The market intelligence service returned an unexpected response.",
        );
      setPayload(data);
      setSelectedId((current) =>
        current && data.properties.some((item) => item.sourceId === current)
          ? current
          : data.properties[0]?.sourceId || "",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Market intelligence could not be loaded.",
      );
    } finally {
      setLoading(false);
    }
  }, [api]);

  useEffect(() => {
    void load();
  }, [load]);

  const syncRegistry = async () => {
    setSyncing(true);
    setError("");
    setNotice("");
    try {
      const result = await api("/api/platform/catalog/ministry-sync", "POST");
      setNotice(
        `Ministry register refresh staged ${fmt(Number(result.staged || 0))} records. Records remain in the review layer; no sellable inventory, rates or partner access were changed.`,
      );
      await load();
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Ministry register refresh failed.",
      );
    } finally {
      setSyncing(false);
    }
  };

  const properties = payload?.properties || [];
  const atolls = useMemo(
    () =>
      [
        ...new Set(
          properties
            .map((item) => item.atoll)
            .filter((item) => item && item !== "Not listed"),
        ),
      ].sort(),
    [properties],
  );
  const filtered = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return properties.filter((item) => {
      const matchesSearch =
        !needle ||
        [
          item.name,
          item.atoll,
          item.island,
          item.operator,
          item.registrationNumber,
        ].some((value) =>
          String(value || "")
            .toLowerCase()
            .includes(needle),
        );
      const matchesType =
        typeFilter === "all" || item.facilityType === typeFilter;
      const matchesAtoll = atollFilter === "all" || item.atoll === atollFilter;
      const matchesStatus =
        statusFilter === "all" ||
        (statusFilter === "operating"
          ? isOperating(item.operatingStatus)
          : !isOperating(item.operatingStatus));
      return matchesSearch && matchesType && matchesAtoll && matchesStatus;
    });
  }, [properties, search, typeFilter, atollFilter, statusFilter]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const pageItems = filtered.slice(page * PAGE_SIZE, (page + 1) * PAGE_SIZE);
  const selected =
    properties.find((item) => item.sourceId === selectedId) ||
    pageItems[0] ||
    null;
  const market = payload?.market;
  const atollShareTotal =
    market?.atolls.reduce((sum, item) => sum + item.sharePct, 0) ?? 0;
  const atollReportedBeds =
    market?.atollCapacity.reduce((sum, item) => sum + item.beds, 0) ?? 0;
  const selectedAtoll = selected
    ? market?.atolls.find(
        (item) => item.name.toLowerCase() === selected.atoll.toLowerCase(),
      )
    : undefined;
  const greaterMale = Boolean(
    selected && /^(male|mal[e']|hulhumal[e']?)$/i.test(selected.island),
  );
  const capacityName = greaterMale ? "Greater Male" : selected?.atoll;
  const selectedCapacity = capacityName
    ? market?.atollCapacity.find(
        (item) => item.name.toLowerCase() === capacityName.toLowerCase(),
      )
    : undefined;
  const peers = selected
    ? properties.filter(
        (item) =>
          item.atoll === selected.atoll &&
          item.facilityType === selected.facilityType &&
          item.sourceId !== selected.sourceId,
      )
    : [];
  const sameAtoll = selected
    ? properties.filter((item) => item.atoll === selected.atoll)
    : [];
  const sameAtollBeds = sameAtoll.reduce(
    (sum, item) => sum + (item.beds || 0),
    0,
  );
  const sameAtollRooms = sameAtoll.reduce(
    (sum, item) => sum + (item.rooms || 0),
    0,
  );

  useEffect(() => {
    setPage(0);
  }, [search, typeFilter, atollFilter, statusFilter]);

  const exportCsv = () => {
    const header = [
      "Property",
      "Facility type",
      "Atoll",
      "Island",
      "Beds",
      "Rooms",
      "Berths",
      "Operating status",
      "Operator",
      "Ministry review status",
      "Ministry last seen",
    ];
    const rows = filtered.map((item) => [
      item.name,
      item.facilityType,
      item.atoll,
      item.island,
      item.beds ?? "",
      item.rooms ?? "",
      item.berths ?? "",
      item.operatingStatus,
      item.operator || "",
      item.reviewStatus,
      item.lastSeenAt,
    ]);
    const csv = [header, ...rows]
      .map((row) =>
        row
          .map((cell) => '"' + String(cell).replace(/"/g, '""') + '"')
          .join(","),
      )
      .join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "atoll-desk-ministry-property-intelligence.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="space-y-6">
      <section className="relative overflow-hidden rounded-3xl bg-slate-950 p-6 text-white lg:p-8">
        <div className="pointer-events-none absolute -right-24 -top-32 h-96 w-96 rounded-full border border-teal-300/20" />
        <div className="pointer-events-none absolute -right-8 -top-16 h-72 w-72 rounded-full border border-teal-300/20" />
        <div className="relative flex flex-col gap-6 xl:flex-row xl:items-end xl:justify-between">
          <div className="max-w-3xl space-y-3">
            <div className="flex items-center gap-2 text-xs font-semibold uppercase tracking-[0.2em] text-teal-300">
              <Activity className="h-4 w-4" /> Atoll Desk · market intelligence
            </div>
            <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">
              Every island. Every property. One market view.
            </h1>
            <p className="max-w-2xl text-sm leading-6 text-slate-300">
              A property-by-property intelligence layer built on the Ministry of
              Tourism register, national source-market trends, atoll visitor
              distribution and operating capacity. Each signal carries its
              source and reporting level.
            </p>
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2 pt-1 text-xs text-slate-400">
              <span className="inline-flex items-center gap-1.5">
                <ShieldCheck className="h-3.5 w-3.5 text-teal-300" /> Official
                source-led
              </span>
              <span className="inline-flex items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5" /> Market period: October
                2026
              </span>
              <span className="inline-flex items-center gap-1.5">
                <Clock3 className="h-3.5 w-3.5" /> Registry last sync:{" "}
                {dateLabel(payload?.registry.lastSyncedAt)}
              </span>
            </div>
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            <button
              type="button"
              onClick={() => void load()}
              disabled={loading || syncing}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl border border-white/20 bg-white/10 px-4 py-2.5 text-sm font-semibold text-white hover:bg-white/15 disabled:opacity-50"
            >
              <RefreshCw
                className={"h-4 w-4 " + (loading ? "animate-spin" : "")}
              />{" "}
              Refresh view
            </button>
            <button
              type="button"
              onClick={() => void syncRegistry()}
              disabled={syncing || loading}
              className="inline-flex min-h-11 items-center gap-2 rounded-xl bg-teal-400 px-4 py-2.5 text-sm font-semibold text-slate-950 hover:bg-teal-300 disabled:opacity-50"
            >
              {syncing ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Globe2 className="h-4 w-4" />
              )}
              {syncing ? "Syncing Ministry…" : "Sync Ministry register"}
            </button>
          </div>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}

      {loading && !payload && (
        <div
          role="status"
          className="rounded-2xl border border-slate-200 bg-white p-10 text-center text-sm text-slate-500"
        >
          <LoaderCircle className="mx-auto mb-3 h-6 w-6 animate-spin text-teal-800" />
          Loading the Ministry property register and market snapshot…
        </div>
      )}

      {payload && market && (
        <>
          <section
            className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4"
            aria-label="Ministry register summary"
          >
            <MetricCard
              label="Registered facilities"
              value={fmt(payload.registry.totalProperties)}
              detail={`${payload.registry.atollCount} atolls · ${fmt(payload.registry.totalRooms)} rooms in directory`}
              icon={Building2}
            />
            <MetricCard
              label="Registered beds"
              value={fmt(payload.registry.totalBeds)}
              detail="Summed from Ministry facility records"
              icon={BedDouble}
              accent="blue"
            />
            <MetricCard
              label="Tourist arrivals · YTD"
              value={fmt(market.national.touristArrivalsYtd)}
              detail={`${pct(market.national.touristArrivalsYoyPct)} vs same period 2025`}
              icon={Users}
              accent="violet"
            />
            <MetricCard
              label="Resort occupancy · October"
              value={`${market.national.octoberResortOccupancyPct.toFixed(1)}%`}
              detail={`National resort average · ${(market.national.octoberResortOccupancyPct - market.national.octoberResortOccupancy2025Pct).toFixed(1)} pts vs Oct 2025`}
              icon={Hotel}
              accent="amber"
            />
          </section>

          <section className="grid gap-4 xl:grid-cols-[1.4fr_1fr]">
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-800">
                    National demand pulse
                  </p>
                  <h2 className="mt-1 font-display text-lg font-semibold text-slate-950">
                    Visitor demand & accommodation
                  </h2>
                </div>
                <span className="rounded-full border border-slate-200 bg-slate-50 px-3 py-1 text-[11px] font-medium text-slate-600">
                  Ministry · {market.period}
                </span>
              </div>
              <div className="mt-5 grid gap-4 sm:grid-cols-3">
                <div>
                  <p className="text-xs text-slate-500">
                    {market.national.latestPeriodLabel} arrivals
                  </p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-slate-950">
                    {fmt(market.national.latestPeriodArrivals)}
                  </p>
                  <p
                    className={
                      "mt-1 inline-flex items-center gap-1 text-xs " +
                      (market.national.latestPeriodYoyPct >= 0
                        ? "text-emerald-700"
                        : "text-rose-700")
                    }
                  >
                    {market.national.latestPeriodYoyPct >= 0 ? (
                      <ArrowUpRight className="h-3.5 w-3.5" />
                    ) : (
                      <ArrowDownRight className="h-3.5 w-3.5" />
                    )}
                    {pct(market.national.latestPeriodYoyPct)} year on year
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">
                    Resort share of tourist stays
                  </p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-slate-950">
                    {market.national.resortGuestSharePct.toFixed(1)}%
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    {fmt(market.national.resortGuestCount)} resort guests YTD
                  </p>
                </div>
                <div>
                  <p className="text-xs text-slate-500">Average stay · YTD</p>
                  <p className="mt-1 font-mono text-2xl font-semibold text-slate-950">
                    {market.national.averageStayDaysYtd.toFixed(1)} days
                  </p>
                  <p className="mt-1 text-xs text-slate-500">
                    National estimate
                  </p>
                </div>
              </div>
              <div className="mt-5 border-t border-slate-100 pt-4">
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="font-medium text-slate-600">
                    October occupancy · national by accommodation type
                  </span>
                  <span className="text-slate-400">Not property-specific</span>
                </div>
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <div className="rounded-xl bg-teal-50 p-3">
                    <p className="text-xs text-teal-800">Resorts</p>
                    <p className="mt-1 font-mono text-xl font-semibold text-teal-950">
                      {market.national.octoberResortOccupancyPct.toFixed(1)}%
                    </p>
                  </div>
                  <div className="rounded-xl bg-slate-100 p-3">
                    <p className="text-xs text-slate-600">All accommodation</p>
                    <p className="mt-1 font-mono text-xl font-semibold text-slate-950">
                      {market.national.octoberAllAccommodationOccupancyPct.toFixed(
                        1,
                      )}
                      %
                    </p>
                  </div>
                </div>
              </div>
            </article>
            <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-800">
                    Demand geography
                  </p>
                  <h2 className="mt-1 font-display text-lg font-semibold text-slate-950">
                    Atoll visitor distribution
                  </h2>
                </div>
                <MapPin className="h-5 w-5 text-teal-700" />
              </div>
              <p className="mt-1 text-xs text-slate-500">
                January–October visitors to resorts, hotels and guesthouses ·
                IMUGA estimates
              </p>
              <div className="mt-4 space-y-3">
                {[...market.atolls]
                  .sort((a, b) => b.sharePct - a.sharePct)
                  .slice(0, 6)
                  .map((item) => (
                    <div key={item.name}>
                      <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                        <span className="font-medium text-slate-700">
                          {item.name}
                        </span>
                        <span className="font-mono text-slate-600">
                          {fmt(item.arrivals)} · {item.sharePct.toFixed(1)}%
                        </span>
                      </div>
                      <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                        <div
                          className="h-full rounded-full bg-teal-700"
                          style={{
                            width: `${Math.max(1, (item.sharePct / 45.3) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
              </div>
              <p className="mt-4 rounded-lg bg-amber-50 p-3 text-[11px] leading-5 text-amber-900">
                Source reconciliation note: atoll visitor shares total{" "}
                {atollShareTotal.toFixed(1)}%, and the atoll capacity table
                totals {fmt(atollReportedBeds)} beds versus{" "}
                {fmt(market.national.operationalTotalBeds)} beds in the national
                daily update. The October atoll report and November national
                update are separate source scopes; these subtotals are not a
                complete national reconciliation.
              </p>
            </article>
          </section>

          <section className="overflow-hidden rounded-2xl border border-slate-200 bg-white shadow-sm">
            <div className="border-b border-slate-200 p-5">
              <div className="flex flex-col gap-3 xl:flex-row xl:items-end xl:justify-between">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-[0.16em] text-teal-800">
                    Property intelligence index
                  </p>
                  <h2 className="mt-1 font-display text-xl font-semibold text-slate-950">
                    Ministry-registered property universe
                  </h2>
                  <p className="mt-1 text-sm text-slate-500">
                    Select any facility to inspect its official registration
                    facts and local competitive context.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={exportCsv}
                    disabled={!filtered.length}
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-40"
                  >
                    <Download className="h-3.5 w-3.5" /> Export filtered CSV
                  </button>
                  <a
                    href={market.registryUrl}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    Ministry register <ExternalLink className="h-3.5 w-3.5" />
                  </a>
                </div>
              </div>
              <div className="mt-4 grid gap-2 md:grid-cols-2 xl:grid-cols-[minmax(220px,1.5fr)_repeat(3,minmax(130px,1fr))]">
                <label className="relative block">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search property, island, operator…"
                    className="h-10 w-full rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm outline-none focus:border-teal-700 focus:ring-2 focus:ring-teal-100"
                  />
                </label>
                <label className="relative">
                  <Filter className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400" />
                  <select
                    value={typeFilter}
                    onChange={(event) => setTypeFilter(event.target.value)}
                    className="h-10 w-full appearance-none rounded-lg border border-slate-200 bg-white pl-9 pr-3 text-sm text-slate-700 outline-none focus:border-teal-700"
                  >
                    <option value="all">All facility types</option>
                    {Object.entries(TYPE_LABELS)
                      .filter(([key]) => key !== "unknown")
                      .map(([key, label]) => (
                        <option key={key} value={key}>
                          {label}
                        </option>
                      ))}
                  </select>
                </label>
                <select
                  value={atollFilter}
                  onChange={(event) => setAtollFilter(event.target.value)}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-teal-700"
                >
                  <option value="all">All atolls</option>
                  {atolls.map((atoll) => (
                    <option key={atoll} value={atoll}>
                      {atoll}
                    </option>
                  ))}
                </select>
                <select
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  className="h-10 rounded-lg border border-slate-200 bg-white px-3 text-sm text-slate-700 outline-none focus:border-teal-700"
                >
                  <option value="all">All operating states</option>
                  <option value="operating">Operating</option>
                  <option value="other">Not operating / unknown</option>
                </select>
              </div>
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                <span>
                  {fmt(filtered.length)} matching facilities ·{" "}
                  {fmt(properties.length)} Ministry records loaded
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <span className="h-2 w-2 rounded-full bg-emerald-500" />{" "}
                  Directory data · last seen{" "}
                  {dateLabel(payload.registry.lastSyncedAt)}
                </span>
              </div>
            </div>
            {filtered.length === 0 ? (
              <div className="p-10 text-center">
                <Building2 className="mx-auto h-8 w-8 text-slate-300" />
                <p className="mt-3 text-sm font-medium text-slate-700">
                  No matching Ministry properties
                </p>
                <p className="mt-1 text-xs text-slate-500">
                  Change the filters or sync the official directory.
                </p>
              </div>
            ) : (
              <div className="grid xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,0.7fr)]">
                <div className="min-w-0 overflow-x-auto">
                  <table className="w-full min-w-[660px] text-left text-sm">
                    <thead className="bg-slate-50 text-[11px] uppercase tracking-wide text-slate-500">
                      <tr>
                        <th className="px-5 py-3 font-semibold">Property</th>
                        <th className="px-3 py-3 font-semibold">Location</th>
                        <th className="px-3 py-3 text-right font-semibold">
                          Rooms / beds
                        </th>
                        <th className="px-5 py-3 font-semibold">Status</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {pageItems.map((item) => (
                        <tr
                          key={item.sourceId}
                          className={
                            selected?.sourceId === item.sourceId
                              ? "bg-teal-50/70"
                              : "hover:bg-slate-50"
                          }
                        >
                          <td className="px-5 py-3">
                            <button
                              type="button"
                              onClick={() => setSelectedId(item.sourceId)}
                              className="text-left"
                            >
                              <span className="block font-semibold text-slate-900 hover:text-teal-800">
                                {item.name}
                              </span>
                              <span className="mt-0.5 block text-[11px] text-slate-500">
                                {TYPE_LABELS[item.facilityType] ||
                                  item.facilityType}{" "}
                                · {reviewLabel(item.reviewStatus)}
                              </span>
                            </button>
                          </td>
                          <td className="px-3 py-3">
                            <span className="block text-xs font-medium text-slate-700">
                              {item.atoll}
                            </span>
                            <span className="block max-w-44 truncate text-[11px] text-slate-500">
                              {item.island ||
                                item.district ||
                                "Island not listed"}
                            </span>
                          </td>
                          <td className="px-3 py-3 text-right font-mono text-xs tabular-nums text-slate-700">
                            {item.rooms === null ? "—" : fmt(item.rooms)} /{" "}
                            {item.beds === null ? "—" : fmt(item.beds)}
                          </td>
                          <td className="px-5 py-3">
                            <span
                              className={
                                "inline-flex rounded-full border px-2 py-1 text-[10px] font-semibold " +
                                statusClass(item.operatingStatus)
                              }
                            >
                              {statusLabel(item.operatingStatus)}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                  <div className="flex items-center justify-between border-t border-slate-100 px-5 py-3">
                    <span className="text-xs text-slate-500">
                      Page {page + 1} of {pages}
                    </span>
                    <div className="flex gap-1">
                      <button
                        type="button"
                        disabled={page === 0}
                        onClick={() =>
                          setPage((current) => Math.max(0, current - 1))
                        }
                        className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                        aria-label="Previous page"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <button
                        type="button"
                        disabled={page >= pages - 1}
                        onClick={() =>
                          setPage((current) => Math.min(pages - 1, current + 1))
                        }
                        className="rounded-lg border border-slate-200 p-2 text-slate-600 hover:bg-slate-50 disabled:opacity-30"
                        aria-label="Next page"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                </div>
                <aside
                  className="border-t border-slate-200 bg-slate-50/70 p-5 xl:border-l xl:border-t-0"
                  aria-label="Selected property intelligence"
                >
                  {selected && (
                    <div className="space-y-5">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="rounded-full bg-teal-100 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wide text-teal-900">
                            Property profile
                          </span>
                          <span
                            className={
                              "rounded-full border px-2 py-1 text-[10px] font-semibold " +
                              statusClass(selected.operatingStatus)
                            }
                          >
                            {statusLabel(selected.operatingStatus)}
                          </span>
                        </div>
                        <h3 className="mt-3 font-display text-xl font-semibold leading-tight text-slate-950">
                          {selected.name}
                        </h3>
                        <p className="mt-2 flex items-center gap-1.5 text-xs text-slate-600">
                          <MapPin className="h-3.5 w-3.5 text-teal-700" />
                          {selected.island ? `${selected.island}, ` : ""}
                          {selected.atoll} Atoll
                        </p>
                        <p className="mt-1 text-xs text-slate-500">
                          {TYPE_LABELS[selected.facilityType] ||
                            selected.facilityType}{" "}
                          · Ministry record{" "}
                          {selected.registrationNumber ||
                            "registration number not supplied"}
                        </p>
                      </div>
                      <div className="grid grid-cols-3 gap-2">
                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                          <p className="text-[10px] text-slate-500">Rooms</p>
                          <p className="mt-1 font-mono text-lg font-semibold text-slate-950">
                            {selected.rooms === null
                              ? "—"
                              : fmt(selected.rooms)}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                          <p className="text-[10px] text-slate-500">Beds</p>
                          <p className="mt-1 font-mono text-lg font-semibold text-slate-950">
                            {selected.beds === null ? "—" : fmt(selected.beds)}
                          </p>
                        </div>
                        <div className="rounded-xl border border-slate-200 bg-white p-3">
                          <p className="text-[10px] text-slate-500">Berths</p>
                          <p className="mt-1 font-mono text-lg font-semibold text-slate-950">
                            {selected.berths === null
                              ? "—"
                              : fmt(selected.berths)}
                          </p>
                        </div>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <div className="flex items-center justify-between gap-3">
                          <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                            Local competitive landscape
                          </h4>
                          <Sparkles className="h-4 w-4 text-teal-700" />
                        </div>
                        <div className="mt-3 grid grid-cols-2 gap-3">
                          <div>
                            <p className="text-[11px] text-slate-500">
                              Same-type peers in atoll
                            </p>
                            <p className="mt-1 font-mono text-xl font-semibold text-slate-950">
                              {fmt(peers.length)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">
                              Other directory facilities
                            </p>
                            <p className="mt-1 font-mono text-xl font-semibold text-slate-950">
                              {fmt(Math.max(0, sameAtoll.length - 1))}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">
                              Register beds in atoll
                            </p>
                            <p className="mt-1 font-mono text-lg font-semibold text-slate-950">
                              {fmt(sameAtollBeds)}
                            </p>
                          </div>
                          <div>
                            <p className="text-[11px] text-slate-500">
                              Register rooms in atoll
                            </p>
                            <p className="mt-1 font-mono text-lg font-semibold text-slate-950">
                              {fmt(sameAtollRooms)}
                            </p>
                          </div>
                        </div>
                        <p className="mt-3 border-t border-slate-100 pt-3 text-[11px] leading-5 text-slate-500">
                          Peer counts and capacity are calculated from the
                          Ministry staging register currently loaded in Atoll
                          Desk. They are not market share or sales-performance
                          measures.
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                          Atoll demand context
                        </h4>
                        {selectedAtoll ? (
                          <>
                            <div className="mt-3 flex items-end justify-between gap-3">
                              <div>
                                <p className="text-[11px] text-slate-500">
                                  January–October visitors to the atoll
                                </p>
                                <p className="mt-1 font-mono text-2xl font-semibold text-slate-950">
                                  {fmt(selectedAtoll.arrivals)}
                                </p>
                              </div>
                              <div className="text-right">
                                <p className="text-[11px] text-slate-500">
                                  National share
                                </p>
                                <p className="mt-1 font-mono text-xl font-semibold text-teal-800">
                                  {selectedAtoll.sharePct.toFixed(1)}%
                                </p>
                              </div>
                            </div>
                            <p className="mt-2 text-[11px] text-slate-500">
                              Ministry estimate for resorts, hotels and
                              guesthouses; not visitors assigned to this
                              property.
                            </p>
                          </>
                        ) : (
                          <p className="mt-3 text-xs leading-5 text-slate-500">
                            No atoll-level visitor distribution is published for
                            this location in the selected report.
                          </p>
                        )}
                        {selectedCapacity && (
                          <div className="mt-3 border-t border-slate-100 pt-3">
                            <p className="text-[11px] font-medium text-slate-600">
                              Official operational capacity ·{" "}
                              {selectedCapacity.name === "Greater Male"
                                ? "Greater Malé (reported separately)"
                                : selectedCapacity.name}
                            </p>
                            <div className="mt-2 grid grid-cols-2 gap-2 text-xs">
                              <span className="text-slate-500">
                                Resorts / beds
                              </span>
                              <strong className="text-right font-mono text-slate-800">
                                {fmt(selectedCapacity.resorts)} /{" "}
                                {fmt(selectedCapacity.resortBeds)}
                              </strong>
                              <span className="text-slate-500">
                                Guesthouses / beds
                              </span>
                              <strong className="text-right font-mono text-slate-800">
                                {fmt(selectedCapacity.guesthouses)} /{" "}
                                {fmt(selectedCapacity.guesthouseBeds)}
                              </strong>
                              <span className="text-slate-500">
                                Hotels / beds
                              </span>
                              <strong className="text-right font-mono text-slate-800">
                                {fmt(selectedCapacity.hotels)} /{" "}
                                {fmt(selectedCapacity.hotelBeds)}
                              </strong>
                            </div>
                          </div>
                        )}
                      </div>
                      <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                        <div className="flex items-center gap-2 text-amber-900">
                          <BarChart3 className="h-4 w-4" />
                          <h4 className="text-xs font-semibold uppercase tracking-wide">
                            Property performance data
                          </h4>
                        </div>
                        <p className="mt-2 text-xs leading-5 text-amber-900">
                          Individual occupancy, ADR, RevPAR, bookings and guest
                          source-market mix are not published in the Ministry
                          register. This profile does not infer or fabricate
                          them.
                        </p>
                        <p className="mt-2 text-[11px] leading-5 text-amber-800">
                          National resort occupancy for October:{" "}
                          {market.national.octoberResortOccupancyPct.toFixed(1)}
                          % — context only, not this property's occupancy.
                        </p>
                      </div>
                      <div className="rounded-xl border border-slate-200 bg-white p-4">
                        <h4 className="text-xs font-semibold uppercase tracking-wide text-slate-700">
                          Source markets · national signals
                        </h4>
                        <p className="mt-1 text-[11px] text-slate-500">
                          Largest visitor markets; accommodation preference is
                          national, not property-specific.
                        </p>
                        <div className="mt-3 space-y-2">
                          {market.sourceMarkets.slice(0, 5).map((item) => (
                            <div
                              key={item.country}
                              className="flex items-center justify-between gap-3 text-xs"
                            >
                              <span className="font-medium text-slate-700">
                                {item.country}
                              </span>
                              <span className="text-right font-mono text-slate-600">
                                {fmt(item.arrivals)} ·{" "}
                                {item.sharePct.toFixed(1)}%
                                {item.resortPreferencePct === null
                                  ? ""
                                  : ` · ${item.resortPreferencePct.toFixed(1)}% resort preference`}
                              </span>
                            </div>
                          ))}
                        </div>
                      </div>
                      <div className="space-y-2 border-t border-slate-200 pt-4 text-[11px] text-slate-500">
                        <p>
                          Ministry record last seen:{" "}
                          {dateLabel(selected.lastSeenAt)}
                        </p>
                        <p>
                          Catalogue review: {reviewLabel(selected.reviewStatus)}{" "}
                          · not automatically promoted into commercial inventory
                        </p>
                        <div className="flex flex-wrap gap-3">
                          {selected.sourceUrl && (
                            <a
                              href={selected.sourceUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:underline"
                            >
                              Property source{" "}
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                          {selected.website && (
                            <a
                              href={
                                selected.website.startsWith("http")
                                  ? selected.website
                                  : "https://" + selected.website
                              }
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 font-semibold text-teal-800 hover:underline"
                            >
                              Website <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    </div>
                  )}
                </aside>
              </div>
            )}
          </section>

          <section className="grid gap-4 lg:grid-cols-[1.1fr_0.9fr]">
            <article className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2">
                <Globe2 className="h-4 w-4 text-teal-700" />
                <h2 className="font-display text-base font-semibold text-slate-950">
                  Source-market momentum
                </h2>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                Top nationalities as of 29 November 2026. The daily update does
                not publish country-level year-on-year changes.
              </p>
              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                {market.sourceMarkets.slice(0, 8).map((item) => (
                  <div
                    key={item.country}
                    className="flex items-center justify-between gap-3 rounded-xl bg-slate-50 px-3 py-2.5"
                  >
                    <div>
                      <p className="text-xs font-semibold text-slate-800">
                        {item.country}
                      </p>
                      <p className="mt-0.5 text-[11px] text-slate-500">
                        {fmt(item.arrivals)} visitors ·{" "}
                        {item.sharePct.toFixed(1)}% share
                      </p>
                    </div>
                    <span className="shrink-0 text-right text-[10px] text-slate-500">
                      {item.resortPreferencePct === null
                        ? "Preference n/a"
                        : `${item.resortPreferencePct.toFixed(1)}% resort preference · Oct`}
                    </span>
                  </div>
                ))}
              </div>
            </article>
            <article className="rounded-2xl border border-slate-200 bg-white p-5">
              <div className="flex items-center gap-2">
                <ShieldCheck className="h-4 w-4 text-teal-700" />
                <h2 className="font-display text-base font-semibold text-slate-950">
                  Source and confidence rules
                </h2>
              </div>
              <div className="mt-4 space-y-3">
                {market.caveats.map((item, index) => (
                  <div
                    key={index}
                    className="flex gap-2 text-xs leading-5 text-slate-600"
                  >
                    <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal-700" />
                    <span>{item}</span>
                  </div>
                ))}
              </div>
              <a
                href={market.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-teal-800 hover:underline"
              >
                Open official 30 November daily update{" "}
                <ExternalLink className="h-3.5 w-3.5" />
              </a>
            </article>
          </section>
          {payload.registry.truncated && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-900">
              The API returned the first 10,000 records. The Ministry directory
              may contain additional facilities; extend the server paging limit
              before claiming full national coverage.
            </p>
          )}
        </>
      )}
    </div>
  );
}
