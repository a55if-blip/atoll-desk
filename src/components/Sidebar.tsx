import React from 'react';
import {
  LayoutDashboard,
  Building2,
  Images,
  Compass,
  CalendarCheck2,
  MailCheck,
  MessageSquare,
  Megaphone,
  Sparkles,
  Cpu,
  BookOpenCheck,
  Landmark,
  FileText,
  Network,
  ShieldCheck,
  ChartNoAxesCombined,
} from 'lucide-react';
import { ModuleId } from '../types/atoll';

interface SidebarProps {
  activeModule: ModuleId;
  partnerOnly?: boolean;
  platformAdmin?: boolean;
  onSelectModule: (id: ModuleId) => void;
  counts: {
    blockedRates: number;
    pendingApprovals: number;
    unmatchedBank: number;
    auditCount: number;
    mediaCount?: number;
    whatsappWaiting?: number;
  };
  onOpenAudit: () => void;
}

const NAV_ITEMS: {
  id: ModuleId;
  label: string;
  section: string;
  icon: React.ComponentType<{ className?: string }>;
}[] = [
  { id: 'overview', label: 'Overview & Rollout', section: 'Control Plane', icon: LayoutDashboard },
  { id: 'partner_platform', label: 'Partners & Platform', section: 'Control Plane', icon: Network },
  { id: 'readiness', label: 'Release Readiness', section: 'Control Plane', icon: ShieldCheck },
  { id: 'resorts', label: 'Resorts & Rates', section: 'Commercial Core', icon: Building2 },
  { id: 'market_intelligence', label: 'Market Intelligence', section: 'Commercial Core', icon: ChartNoAxesCombined },
  { id: 'media_studio', label: 'Property Gallery & Studio', section: 'Commercial Core', icon: Images },
  { id: 'spatial_atlas', label: 'Atoll Map & 3D Villa', section: 'Commercial Core', icon: Compass },
  { id: 'availability', label: 'Availability & Stop-Sale', section: 'Commercial Core', icon: CalendarCheck2 },
  { id: 'enquiries', label: 'Enquiries & Quotes', section: 'Commercial Core', icon: MailCheck },
  { id: 'whatsapp', label: 'WhatsApp Layer', section: 'Commercial Core', icon: MessageSquare },
  { id: 'ads_channels', label: 'Ads, Channels & Bridge', section: 'Commercial Core', icon: Megaphone },
  { id: 'ai_desk', label: 'Atoll AI Desk', section: 'Orchestration', icon: Sparkles },
  { id: 'workforce', label: 'JEV Nano Workforce', section: 'Orchestration', icon: Cpu },
  { id: 'accounting', label: 'Accounting & AR/AP', section: 'Financial Ledger', icon: BookOpenCheck },
  { id: 'treasury', label: 'Treasury & Analytics', section: 'Financial Ledger', icon: Landmark },
];

export function Sidebar({
  activeModule,
  partnerOnly = false,
  platformAdmin = false,
  onSelectModule,
  counts,
  onOpenAudit,
}: SidebarProps) {
  const sections = ['Control Plane', 'Commercial Core', 'Orchestration', 'Financial Ledger'];

  const getCounter = (id: ModuleId): string | null => {
    if (id === 'resorts' && counts.blockedRates > 0) return `${counts.blockedRates} blocked`;
    if (id === 'media_studio' && counts.mediaCount && counts.mediaCount > 0) return `${counts.mediaCount}`;
    if (id === 'enquiries' && counts.pendingApprovals > 0) return `${counts.pendingApprovals} pending`;
    if (id === 'whatsapp' && counts.whatsappWaiting && counts.whatsappWaiting > 0)
      return `${counts.whatsappWaiting} waiting`;
    if (id === 'treasury' && counts.unmatchedBank > 0) return `${counts.unmatchedBank} unmatched`;
    return null;
  };

  return (
    <aside className="w-64 shrink-0 bg-white border-r border-slate-200 flex flex-col justify-between min-h-screen sticky top-0 h-screen overflow-y-auto">
      <div>
        <div className="h-16 px-6 flex items-center border-b border-slate-200">
          <span className="font-display text-lg font-bold tracking-tight text-slate-900 whitespace-nowrap">
            Atoll Desk
          </span>
        </div>

        <nav className="p-4 space-y-6" aria-label="Primary modules">
          {sections.filter((section) => !partnerOnly || section === 'Control Plane').map((section) => {
            const items = NAV_ITEMS.filter((i) => i.section === section && (!partnerOnly || i.id === 'partner_platform') && (i.id !== 'readiness' || platformAdmin) && (i.id !== 'market_intelligence' || platformAdmin) && (i.id !== 'partner_platform' || partnerOnly || platformAdmin));
            return (
              <div key={section}>
                <p className="px-3 mb-2 text-xs font-medium text-slate-400">
                  {section}
                </p>
                <div className="space-y-0.5">
                  {items.map((item) => {
                    const Icon = item.icon;
                    const active = activeModule === item.id;
                    const counter = getCounter(item.id);
                    return (
                      <button
                        key={item.id}
                        type="button"
                        onClick={() => onSelectModule(item.id)}
                        className={`w-full flex items-center justify-between gap-2 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors text-left ${
                          active
                            ? 'bg-teal-900 text-white'
                            : 'text-slate-700 hover:bg-slate-100 hover:text-slate-900'
                        }`}
                      >
                        <span className="flex items-center gap-2.5 min-w-0">
                          <Icon
                            className={`w-4 h-4 shrink-0 ${
                              active ? 'text-teal-200' : 'text-slate-400'
                            }`}
                          />
                          <span className="truncate">{item.label}</span>
                        </span>
                        {counter && (
                          <span
                            className={`text-[11px] font-mono tabular-nums shrink-0 ${
                              active ? 'text-teal-200' : 'text-amber-700'
                            }`}
                          >
                            {counter}
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </nav>
      </div>

      <div className="p-4 border-t border-slate-200 space-y-3">
        {!partnerOnly && <button
          type="button"
          onClick={onOpenAudit}
          className="w-full flex items-center justify-between px-3 py-2 rounded-lg text-xs font-medium text-slate-700 hover:bg-slate-100 transition-colors border border-slate-200"
        >
          <span className="flex items-center gap-2">
            <FileText className="w-3.5 h-3.5 text-slate-500" />
            <span>Audit Trail</span>
          </span>
          <span className="font-mono tabular-nums text-slate-500">
            {counts.auditCount}
          </span>
        </button>}

        <div className="px-3 text-xs text-slate-500 space-y-0.5">
          <p className="font-medium text-slate-700">Malé Operations Desk</p>
          <p className="font-mono text-[11px] text-slate-500">
            MV-TAX-2025-V1 · TTL 14d
          </p>
        </div>
      </div>
    </aside>
  );
}
