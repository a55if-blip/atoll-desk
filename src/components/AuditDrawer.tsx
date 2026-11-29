import React from 'react';
import { X } from 'lucide-react';
import { AuditEvent } from '../types/atoll';

interface AuditDrawerProps {
  open: boolean;
  events: AuditEvent[];
  onClose: () => void;
}

export function AuditDrawer({ open, events, onClose }: AuditDrawerProps) {
  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-slate-950/35"
      role="dialog"
      aria-modal="true"
      aria-label="Immutable Audit Trail"
    >
      <div className="w-full max-w-lg bg-white h-full border-l border-slate-200 flex flex-col">
        <div className="h-16 px-6 border-b border-slate-200 flex items-center justify-between shrink-0">
          <div>
            <h2 className="text-base font-semibold text-slate-900">
              Immutable Audit Trail
            </h2>
            <p className="text-xs text-slate-500">
              Append-only operational, rate, and financial provenance log
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 hover:text-slate-900"
            aria-label="Close audit trail"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100">
          {events.map((ev) => (
            <div key={ev.id} className="px-6 py-4 space-y-1 text-xs">
              <div className="flex items-center justify-between gap-2 text-slate-500 font-mono">
                <span>
                  {ev.id} · {ev.domain}
                </span>
                <span>{ev.timestamp}</span>
              </div>
              <p className="text-sm font-medium text-slate-900">{ev.action}</p>
              <p className="text-slate-600 leading-relaxed">{ev.detail}</p>
              <p className="text-slate-400 pt-0.5">Actor: {ev.actor}</p>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
